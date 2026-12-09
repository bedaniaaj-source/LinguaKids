-- Google can link to a registered user, but cannot create a new Auth user.
create function private.require_registered_google_login() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.raw_app_meta_data->>'provider' = 'google' then
    raise exception 'Register with email before using Google sign-in' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.require_registered_google_login() from public, anon, authenticated, service_role;

create trigger require_registered_google_login
before insert on auth.users
for each row execute function private.require_registered_google_login();

-- Pending Google accounts from the previous flow cannot self-provision a profile.
revoke execute on function
  public.finish_google_educator_signup(text,smallint),
  private.finish_google_educator_signup(text,smallint),
  public.finish_google_school_signup(text,smallint,text,text),
  private.finish_google_school_signup(text,smallint,text,text),
  public.finish_google_school_signup(text,smallint,text,text,text),
  private.finish_google_school_signup(text,smallint,text,text,text)
from public, anon, authenticated;

notify pgrst, 'reload schema';
