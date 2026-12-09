-- Add a full-name compatibility alias without splitting existing name storage.
-- Clients read full_name or name and update name; Auth remains the email authority.
alter table public.profiles add column full_name text generated always as (name) stored;
comment on column public.profiles.full_name is
  'Read-only alias of name. Edit the name column; grade, role, email and timestamps are server controlled.';

-- Column privileges supplement existing owner/admin RLS. Administrative RPCs
-- run with their existing trusted database role and remain available.
revoke insert,update,delete on public.profiles from public,anon,authenticated;
grant update(name,school_name) on public.profiles to authenticated;

create function private.validate_profile_display_fields() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 new.name:=btrim(regexp_replace(new.name,'[[:space:]]+',' ','g'));
 if new.name is null or char_length(new.name) not between 1 and 160 then
  raise exception 'Enter your full name (1 to 160 characters)' using errcode='22023';end if;
 new.school_name:=nullif(btrim(regexp_replace(new.school_name,'[[:space:]]+',' ','g')),'');
 if char_length(new.school_name)>200 then
  raise exception 'Enter a school name of at most 200 characters' using errcode='22023';end if;
 return new;
end $$;
revoke all on function private.validate_profile_display_fields() from public,anon,authenticated;
create trigger validate_profile_display_fields before insert or update of name,school_name on public.profiles
 for each row execute function private.validate_profile_display_fields();

-- Keep historical registration time intact even during trusted nested updates.
create function private.preserve_profile_created_at() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 new.created_at:=old.created_at;
 return new;
end $$;
revoke all on function private.preserve_profile_created_at() from public,anon,authenticated;
create trigger preserve_profile_created_at before update of created_at on public.profiles
 for each row execute function private.preserve_profile_created_at();

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path='' as $$
declare selected jsonb:=coalesce(new.raw_user_meta_data->'grade_levels','[]');
 g smallint; admin_invitation boolean; review private.review_account_provisioning;
 display_name text; school text;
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
 else
  if jsonb_typeof(selected) is distinct from 'array' then
   raise exception 'Choose exactly one permanent grade' using errcode='22023';end if;
  if jsonb_array_length(selected)<>1 or coalesce(selected->>0,'')!~'^[1-6]$' then
   raise exception 'Choose exactly one permanent grade from 1 to 6' using errcode='22023';end if;
  if (case when new.raw_user_meta_data ? 'name' then jsonb_typeof(new.raw_user_meta_data->'name')
       else jsonb_typeof(new.raw_user_meta_data->'full_name') end) is distinct from 'string'
     or display_name is null or char_length(display_name) not between 1 and 160 then
   raise exception 'Enter your full name (1 to 160 characters)' using errcode='22023';end if;
  school:=btrim(regexp_replace(new.raw_user_meta_data->>'school_name','[[:space:]]+',' ','g'));
  if jsonb_typeof(new.raw_user_meta_data->'school_name') is distinct from 'string'
     or school is null or char_length(school) not between 1 and 200 then
   raise exception 'Enter your school name (1 to 200 characters)' using errcode='22023';end if;
  if new.email is null or char_length(new.email)>320
     or new.email!~'^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
   raise exception 'Enter your own working email address' using errcode='22023';end if;
  g:=(selected->>0)::smallint;
  insert into public.profiles(id,email,name,role,school_name,grade_levels,registered_grade,teacher_approved_at,created_at)
  values(new.id,new.email,display_name,'educator',school,array[g]::smallint[],g,now(),coalesce(new.created_at,now()));
 end if;
 insert into public.educator_preferences(educator_id) values(new.id);
 return new;
end $$;
revoke all on function private.handle_new_user() from public,anon,authenticated;

-- Auth changes its email column after the email-change flow. Never use editable
-- metadata for the mirrored address, role, grade or account kind.
create function private.sync_confirmed_profile_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.email_confirmed_at is not null and new.deleted_at is null
    and new.email is not null and btrim(new.email)<>'' then
  update public.profiles set email=new.email,updated_at=now()
   where id=new.id and email is distinct from new.email;
 end if;
 return new;
end $$;
revoke all on function private.sync_confirmed_profile_email() from public,anon,authenticated;
create trigger sync_confirmed_profile_email after update of email,email_confirmed_at on auth.users
 for each row execute function private.sync_confirmed_profile_email();

notify pgrst,'reload schema';
