-- Google supplies the parent credential. Only educator handoff requires a local password.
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
