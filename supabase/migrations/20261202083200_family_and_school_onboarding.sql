alter table public.profiles drop constraint profiles_account_kind_check;
alter table public.profiles add constraint profiles_account_kind_check
 check (account_kind in ('teacher','review','family') and (account_kind='family')=(role='parent'));

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path='' as $$
declare selected jsonb:=coalesce(new.raw_user_meta_data->'grade_levels','[]');
 g smallint; admin_invitation boolean; review private.review_account_provisioning;
 display_name text;
 signup_role text; school_id text; school text;
begin
 perform pg_advisory_xact_lock(85943201);
 select exists(select 1 from private.initial_administrator_invitation i
  where lower(i.email)=lower(new.email) and i.claimed_by is null and i.expires_at>now())
 into admin_invitation;
 select * into review from private.review_account_provisioning
  where email=lower(new.email) and expires_at>now() and consumed_at is null for update;
 display_name:=btrim(regexp_replace(coalesce(new.raw_user_meta_data->>'name',
  new.raw_user_meta_data->>'full_name'),'[[:space:]]+',' ','g'));
 if admin_invitation then
  insert into public.profiles(id,email,name,role,grade_levels,created_at)
  values(new.id,new.email,coalesce(nullif(display_name,''),'Administrator'),'educator','{}',coalesce(new.created_at,now()));
 elsif review.email is not null then
  insert into public.profiles(id,email,name,role,school_name,grade_levels,account_kind,teacher_approved_at,teacher_approved_by,created_at)
  values(new.id,new.email,coalesce(nullif(display_name,''),'LinguaKids Reviewer'),
   'educator','Review / demonstration',array[1,2,3,4,5,6]::smallint[],'review',now(),review.authorized_by,coalesce(new.created_at,now()));
  update private.review_account_provisioning set consumed_at=now() where email=review.email;
 elsif new.raw_app_meta_data->>'provider'='google' then
  -- The verified user chooses their grade once on the onboarding screen.
  return new;
 else
  if jsonb_typeof(selected) is distinct from 'array' then
   raise exception 'Choose exactly one permanent grade' using errcode='22023';end if;
  if jsonb_array_length(selected)<>1 or coalesce(selected->>0,'')!~'^[1-6]$' then
   raise exception 'Choose exactly one permanent grade from 1 to 6' using errcode='22023';end if;
  if (case when new.raw_user_meta_data ? 'name' then jsonb_typeof(new.raw_user_meta_data->'name')
       else jsonb_typeof(new.raw_user_meta_data->'full_name') end) is distinct from 'string'
     or display_name is null or char_length(display_name) not between 1 and 160 then
   raise exception 'Enter your full name (1 to 160 characters)' using errcode='22023';end if;
  if new.email is null or char_length(new.email)>320
     or new.email!~'^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
   raise exception 'Enter your own working email address' using errcode='22023';end if;
  g:=(selected->>0)::smallint;
  signup_role:=coalesce(new.raw_user_meta_data->>'signup_role','educator');
  school_id:=new.raw_user_meta_data->>'deped_school_id';
  if school_id is null and not (coalesce(new.raw_user_meta_data,'{}'::jsonb) ? 'signup_role') then
   school_id:='110361'; -- Compatibility with the earlier educator registration page.
  end if;
  select name into school from private.elementary_school_directory where id=school_id;
  if signup_role not in ('educator','parent') or school is null then
   raise exception 'Choose an account type and elementary school from the directory' using errcode='22023';
  end if;
  insert into public.profiles(id,email,name,role,school_name,deped_school_id,grade_levels,registered_grade,account_kind,teacher_approved_at,created_at)
  values(new.id,new.email,display_name,signup_role::public.account_role,school,school_id,array[g]::smallint[],g,
    case when signup_role='parent' then 'family' else 'teacher' end,
    case when signup_role='educator' then now() end,coalesce(new.created_at,now()));
  if signup_role='parent' then return new; end if;
 end if;
 insert into public.educator_preferences(educator_id) values(new.id);
 return new;
end $$;
revoke all on function private.handle_new_user() from public,anon,authenticated;

-- Existing teacher and administrator policies use this function as an adult workspace gate.
create or replace function private.current_account_role() returns public.account_role
language sql stable security definer set search_path='' as $$
 select p.role from public.profiles p join auth.users u on u.id=p.id
 where p.id=(select auth.uid()) and p.status='active' and p.retired_at is null
  and u.deleted_at is null and u.email_confirmed_at is not null
  and (p.role='administrator' or
    (p.role='educator' and (p.account_kind='review' or p.registered_grade is not null)))
$$;

create function private.finish_google_school_signup(p_full_name text, p_grade smallint, p_role text, p_school_id text)
returns void language plpgsql security definer set search_path='' as $$
declare account auth.users; display_name text; school text;
begin
 select * into account from auth.users where id=auth.uid() and deleted_at is null for update;
 if account.email_confirmed_at is null or account.raw_app_meta_data->>'provider' is distinct from 'google'
   or coalesce(account.encrypted_password,'')='' then
  raise exception 'Sign in with Google and set a password first' using errcode='42501';
 end if;
 if exists(select 1 from public.profiles where id=account.id) then
  raise exception 'This profile has already been set up' using errcode='23505';
 end if;
 display_name:=btrim(regexp_replace(p_full_name,'[[:space:]]+',' ','g'));
 select name into school from private.elementary_school_directory where id=p_school_id;
 if p_grade is null or p_grade not between 1 and 6 or coalesce(char_length(display_name),0) not between 1 and 160
   or p_role is null or p_role not in ('educator','parent') or school is null then
  raise exception 'Enter your name, account type, school and grade from 1 to 6' using errcode='22023';
 end if;
 insert into public.profiles(id,email,name,role,school_name,deped_school_id,grade_levels,registered_grade,account_kind,teacher_approved_at,created_at)
   values(account.id,account.email,display_name,p_role::public.account_role,school,p_school_id,array[p_grade],p_grade,
     case when p_role='parent' then 'family' else 'teacher' end,
     case when p_role='educator' then now() end,coalesce(account.created_at,now()));
 if p_role='educator' then
  insert into public.educator_preferences(educator_id) values(account.id);
 end if;
end $$;

create function public.finish_google_school_signup(p_full_name text, p_grade smallint, p_role text, p_school_id text)
returns void language sql security invoker set search_path='' as $$
 select private.finish_google_school_signup(p_full_name,p_grade,p_role,p_school_id)
$$;

create or replace function private.finish_google_educator_signup(p_full_name text,p_grade smallint)
returns void language sql security definer set search_path='' as $$
 select private.finish_google_school_signup(p_full_name,p_grade,'educator','110361')
$$;

-- The signed-in parent can open only their own grade-specific home learning profile.
create function private.open_parent_learning_session()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 family public.profiles;
 learner public.child_profiles;
 token text:=encode(extensions.gen_random_bytes(32),'hex');
begin
 select p.* into family from public.profiles p join auth.users u on u.id=p.id
 where p.id=auth.uid() and p.role='parent' and p.status='active' and p.retired_at is null
   and u.email_confirmed_at is not null and u.deleted_at is null for update of p;
 if family.registered_grade is null then
  raise exception 'A verified parent account is required' using errcode='42501';
 end if;
 select * into learner from public.child_profiles
 where adult_id=family.id and active and grade_level=family.registered_grade
 order by created_at,id limit 1 for share;
 if learner.id is null then
  insert into public.child_profiles(adult_id,nickname,avatar_key,grade_level,learning_level)
   values(family.id,'Explorer','tarsier',family.registered_grade,'beginner')
   returning * into learner;
 end if;
 insert into private.child_learning_sessions(child_id,token_hash)
  values(learner.id,encode(extensions.digest(token,'sha256'),'hex'));
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(family.id,'student_session_opened','child_profile',learner.id,'{}');
 return jsonb_build_object('token',token,'child',to_jsonb(learner)-'adult_id'-'created_at'-'updated_at'-'gender','expires_in',7200);
end $$;

create function public.open_parent_learning_session()
returns jsonb language sql security invoker set search_path='' as $$
 select private.open_parent_learning_session()
$$;

revoke all on function private.finish_google_school_signup(text,smallint,text,text),
 public.finish_google_school_signup(text,smallint,text,text),
 private.open_parent_learning_session(),public.open_parent_learning_session()
 from public,anon,authenticated;
grant execute on function private.finish_google_school_signup(text,smallint,text,text),
 public.finish_google_school_signup(text,smallint,text,text),
 private.open_parent_learning_session(),public.open_parent_learning_session()
 to authenticated;


-- School reports exclude home practice learners.
create or replace function private.admin_grade_roster_accounts() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_active_administrator() then
  raise exception 'Administrator required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
  'grade_level',g,'profile_id',p.id,'name',p.name,'email',p.email,'status',p.status,
  'email_confirmed',u.email_confirmed_at is not null,'registration_created_at',p.created_at,
  'registration_open',true,
  'student_count',(select count(*) from public.child_profiles c join public.profiles owner on owner.id=c.adult_id where c.grade_level=g and not c.is_demo and owner.role<>'parent'),
  'owned_student_count',(select count(*) from public.child_profiles c where c.adult_id=p.id),
  'owned_attempt_count',(select count(*) from public.learning_attempts a join public.child_profiles c
   on c.id=a.child_id where c.adult_id=p.id)
 ) order by g,p.created_at,p.id) from generate_series(1,6) g
 left join public.profiles p on p.registered_grade=g and p.retired_at is null and p.role='educator'
 left join auth.users u on u.id=p.id),'[]'::jsonb);
end $$;

CREATE OR REPLACE FUNCTION private.workspace_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb; admin boolean:=private.is_active_administrator();
begin
  if private.current_account_role() is null then raise exception 'Active adult account required' using errcode='42501';end if;
  result:=private.workspace_snapshot_core();
  result:=result||jsonb_build_object(
    'favorites',coalesce((select jsonb_agg(material_id) from public.material_favorites where educator_id=auth.uid()),'[]'::jsonb),
    'reviews',coalesce((select jsonb_agg(to_jsonb(r) order by reviewed_at desc) from public.learning_material_reviews r
      join public.learning_materials m on m.id=r.material_id where admin or m.owner_id=auth.uid()),'[]'::jsonb),
    'model_evaluations',case when admin then coalesce((select jsonb_agg(to_jsonb(e)) from public.model_evaluations e),'[]'::jsonb) else '[]'::jsonb end,
    'model_activations',case when admin then coalesce((select jsonb_agg(to_jsonb(a) order by activated_at desc) from public.model_activations a),'[]'::jsonb) else '[]'::jsonb end);
  if admin then result:=jsonb_set(result,'{educators}',coalesce((select jsonb_agg(jsonb_build_object(
    'id',id,'name',name,'email',email,'role',role,'status',status,'grade_levels',grade_levels,'account_kind',account_kind,'teacher_approved_at',teacher_approved_at,'created_at',created_at))
    from public.profiles where role<>'parent' and exists (select 1 from auth.users u where u.id=profiles.id and u.deleted_at is null)),'[]'::jsonb));end if;
  if admin then
    result:=result||jsonb_build_object('demo_students_hidden',(select count(*) from public.child_profiles where is_demo),
      'children',coalesce((select jsonb_agg(c) from jsonb_array_elements(result->'children') c join public.profiles owner on owner.id=(c->>'adult_id')::uuid where not coalesce((c->>'is_demo')::boolean,false) and owner.role<>'parent'),'[]'::jsonb),
      'attempts',coalesce((select jsonb_agg(a) from jsonb_array_elements(result->'attempts') a join public.child_profiles c on c.id=(a->>'child_id')::uuid join public.profiles owner on owner.id=c.adult_id where not c.is_demo and owner.role<>'parent'),'[]'::jsonb),
      'records',coalesce((select jsonb_agg(r) from jsonb_array_elements(result->'records') r join public.profiles p on p.id=(r->>'owner_id')::uuid where p.account_kind='teacher'),'[]'::jsonb));
  end if;
  return result;
end $function$;




notify pgrst,'reload schema';
