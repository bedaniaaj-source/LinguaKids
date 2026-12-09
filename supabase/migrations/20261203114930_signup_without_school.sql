-- Leave new accounts unassigned to a school when registration omits the directory ID.
-- Existing profiles and older clients that send a valid directory ID retain their school.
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
  if signup_role not in ('educator','parent') then
   raise exception 'Choose Parent or Educator' using errcode='22023';
  end if;
  if school_id is not null then
   select name into school from private.elementary_school_directory where id=school_id;
   if school is null then
    raise exception 'Unknown elementary school' using errcode='22023';
   end if;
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

create or replace function private.finish_google_school_signup(p_full_name text, p_grade smallint, p_role text, p_school_id text)
returns void language plpgsql security definer set search_path='' as $$
declare account auth.users; display_name text; school text;
begin
 select * into account from auth.users where id=auth.uid() and deleted_at is null for update;
 if account.email_confirmed_at is null or account.raw_app_meta_data->>'provider' is distinct from 'google' then
  raise exception 'Sign in with a verified Google account first' using errcode='42501';
 end if;
 if p_role='educator' and coalesce(account.encrypted_password,'')='' then
  raise exception 'Set a classroom password first' using errcode='42501';
 end if;
 if exists(select 1 from public.profiles where id=account.id) then
  raise exception 'This profile has already been set up' using errcode='23505';
 end if;
 display_name:=btrim(regexp_replace(p_full_name,'[[:space:]]+',' ','g'));
 if p_grade is null or p_grade not between 1 and 6 or coalesce(char_length(display_name),0) not between 1 and 160
   or p_role is null or p_role not in ('educator','parent') then
  raise exception 'Enter your name, account type and grade from 1 to 6' using errcode='22023';
 end if;
 if p_school_id is not null then
  select name into school from private.elementary_school_directory where id=p_school_id;
  if school is null then
   raise exception 'Unknown elementary school' using errcode='22023';
  end if;
 end if;
 insert into public.profiles(id,email,name,role,school_name,deped_school_id,grade_levels,registered_grade,account_kind,teacher_approved_at,created_at)
   values(account.id,account.email,display_name,p_role::public.account_role,school,p_school_id,array[p_grade],p_grade,
     case when p_role='parent' then 'family' else 'teacher' end,
     case when p_role='educator' then now() end,coalesce(account.created_at,now()));
 if p_role='educator' then
  insert into public.educator_preferences(educator_id) values(account.id);
 end if;
end $$;

notify pgrst,'reload schema';
