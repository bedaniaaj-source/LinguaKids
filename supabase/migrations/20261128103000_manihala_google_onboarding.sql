create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path='' as $$
declare selected jsonb:=coalesce(new.raw_user_meta_data->'grade_levels','[]');
 g smallint; admin_invitation boolean; review private.review_account_provisioning;
 display_name text;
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
  insert into public.profiles(id,email,name,role,school_name,grade_levels,registered_grade,teacher_approved_at,created_at)
  values(new.id,new.email,display_name,'educator','Manihala Elementary School',array[g]::smallint[],g,now(),coalesce(new.created_at,now()));
 end if;
 insert into public.educator_preferences(educator_id) values(new.id);
 return new;
end $$;
revoke all on function private.handle_new_user() from public,anon,authenticated;


create function private.finish_google_educator_signup(p_full_name text,p_grade smallint)
returns void language plpgsql security definer set search_path='' as $$
declare account auth.users; display_name text;
begin
 select * into account from auth.users where id=auth.uid() and deleted_at is null for update;
 if account.email_confirmed_at is null or account.raw_app_meta_data->>'provider' is distinct from 'google'
   or coalesce(account.encrypted_password,'')='' then
  raise exception 'Sign in with Google and set a classroom password first' using errcode='42501';
 end if;
 if exists(select 1 from public.profiles where id=account.id) then
  raise exception 'This profile has already been set up' using errcode='23505';
 end if;
 display_name:=btrim(regexp_replace(p_full_name,'[[:space:]]+',' ','g'));
 if p_grade is null or p_grade not between 1 and 6 or coalesce(char_length(display_name),0) not between 1 and 160 then
  raise exception 'Enter your full name and choose a grade from 1 to 6' using errcode='22023';
 end if;
 insert into public.profiles(id,email,name,role,school_name,grade_levels,registered_grade,teacher_approved_at,created_at)
   values(account.id,account.email,display_name,'educator','Manihala Elementary School',
     array[p_grade],p_grade,now(),coalesce(account.created_at,now()));
 insert into public.educator_preferences(educator_id) values(account.id);
end $$;

create function public.finish_google_educator_signup(p_full_name text,p_grade smallint)
returns void language sql security invoker set search_path='' as $$
 select private.finish_google_educator_signup(p_full_name,p_grade)
$$;
revoke all on function private.finish_google_educator_signup(text,smallint),public.finish_google_educator_signup(text,smallint) from public,anon,authenticated;
grant execute on function private.finish_google_educator_signup(text,smallint),public.finish_google_educator_signup(text,smallint) to authenticated;
notify pgrst,'reload schema';
