create function private.normalized_parent_student_name(p_name text) returns text
language plpgsql immutable set search_path='' as $$
declare nickname text:=btrim(regexp_replace(p_name,'[[:space:]]+',' ','g'));
begin
  if nickname is null or char_length(nickname) not between 1 and 40 then
    raise exception 'Enter your child’s name (up to 40 characters).' using errcode='22023';
  end if;
  return nickname;
end $$;

revoke all on function private.normalized_parent_student_name(text) from public,anon,authenticated,service_role;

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
  if signup_role='parent' then
    -- Old signup clients use the existing fallback when opening the first home session.
    if new.raw_user_meta_data ? 'student_name' then
      if jsonb_typeof(new.raw_user_meta_data->'student_name') is distinct from 'string' then
        raise exception 'Enter your child’s name (up to 40 characters).' using errcode='22023';
      end if;
      insert into public.child_profiles(adult_id,nickname,avatar_key,grade_level,learning_level)
        values(new.id,private.normalized_parent_student_name(new.raw_user_meta_data->>'student_name'),'tarsier',g,'beginner');
    end if;
    return new;
  end if;
 end if;
 insert into public.educator_preferences(educator_id) values(new.id);
 return new;
end $$;

-- The existing Google setup routine verifies the signed-in account and grade.
-- The five-argument form also creates the named home learner in the same transaction.
create function private.finish_google_school_signup(p_full_name text,p_grade smallint,p_role text,p_school_id text,p_student_name text)
returns void language plpgsql security definer set search_path='' as $$
declare nickname text;
begin
  if p_role is distinct from 'parent' then
    raise exception 'Use parent registration to create a home learner' using errcode='42501';
  end if;
  nickname:=private.normalized_parent_student_name(p_student_name);
  perform private.finish_google_school_signup(p_full_name,p_grade,p_role,p_school_id);
  insert into public.child_profiles(adult_id,nickname,avatar_key,grade_level,learning_level)
    values(auth.uid(),nickname,'tarsier',p_grade,'beginner');
end $$;

create function public.finish_google_school_signup(p_full_name text,p_grade smallint,p_role text,p_school_id text,p_student_name text)
returns void language sql security invoker set search_path='' as $$
  select private.finish_google_school_signup(p_full_name,p_grade,p_role,p_school_id,p_student_name)
$$;

revoke all on function public.finish_google_school_signup(text,smallint,text,text,text),
  private.finish_google_school_signup(text,smallint,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.finish_google_school_signup(text,smallint,text,text,text),
  private.finish_google_school_signup(text,smallint,text,text,text) to authenticated;

notify pgrst,'reload schema';
