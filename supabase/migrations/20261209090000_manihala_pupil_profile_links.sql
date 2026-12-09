create table private.manihala_pupil_profile_links (
  roster_pupil_id uuid primary key references private.manihala_school_roll(id) on delete cascade,
  child_id uuid not null unique references public.child_profiles(id) on delete cascade,
  confirmed_by uuid not null,
  confirmed_at timestamptz not null default now()
);
alter table private.manihala_pupil_profile_links enable row level security;
revoke all on private.manihala_pupil_profile_links from public, anon, authenticated;

create function public.resolve_manihala_pupil_profile(
  p_adviser_id uuid, p_pupil_id uuid, p_legacy_child_id uuid, p_create boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pupil private.manihala_school_roll%rowtype;
  child public.child_profiles%rowtype;
  linked_id uuid;
begin
  select r.* into pupil
  from private.manihala_school_roll r
  join private.manihala_adviser_directory d on d.grade_level = r.grade_level
  join auth.users u on lower(u.email) = d.expected_email
  join public.profiles p on p.id = u.id
  where r.id = p_pupil_id and u.id = p_adviser_id
    and u.email_confirmed_at is not null and u.deleted_at is null
    and p.status = 'active' and p.role = 'educator' and p.account_kind = 'teacher' and p.retired_at is null
    and p.registered_grade = d.grade_level and d.grade_level = any(p.grade_levels)
  for update of r;
  if not found then
    raise exception 'Pupil outside the assigned roster' using errcode = '42501';
  end if;
  if p_create and p_legacy_child_id is not null then
    raise exception 'Choose one profile action' using errcode = '22023';
  end if;

  select l.child_id into linked_id
  from private.manihala_pupil_profile_links l where l.roster_pupil_id = p_pupil_id;
  select c.* into child from public.child_profiles c
  where c.id = coalesce(linked_id, p_pupil_id) for update;
  if found then
    if child.adult_id is distinct from p_adviser_id
      or child.grade_level is distinct from pupil.grade_level or child.is_demo or not child.active
      or (p_legacy_child_id is not null and p_legacy_child_id <> child.id)
      or (p_create and child.id <> p_pupil_id) then
      raise exception 'Pupil profile requires review' using errcode = '23505';
    end if;
    return jsonb_build_object('child_id', child.id);
  end if;

  if p_legacy_child_id is not null then
    select c.* into child from public.child_profiles c where c.id = p_legacy_child_id for update;
    if not found or child.adult_id is distinct from p_adviser_id
      or child.grade_level is distinct from pupil.grade_level or child.is_demo or not child.active
      or exists (select 1 from private.manihala_school_roll r where r.id = child.id) then
      raise exception 'Saved profile is unavailable for linking' using errcode = '23505';
    end if;
    insert into private.manihala_pupil_profile_links (roster_pupil_id, child_id, confirmed_by)
    values (p_pupil_id, child.id, p_adviser_id);
    return jsonb_build_object('child_id', child.id);
  end if;

  if p_create then
    insert into public.child_profiles (id, adult_id, grade_level, nickname, avatar_key, learning_level)
    values (p_pupil_id, p_adviser_id, pupil.grade_level,
      rtrim(left(concat_ws(' ', pupil.given_names, nullif(pupil.middle_name, ''), pupil.surname), 40)),
      'owl', 'beginner');
    return jsonb_build_object('child_id', p_pupil_id);
  end if;

  return jsonb_build_object(
    'nickname', concat_ws(' ', pupil.given_names, nullif(pupil.middle_name, ''), pupil.surname),
    'candidates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'nickname', c.nickname, 'active', c.active, 'created_at', c.created_at
      ) order by c.active desc, c.created_at desc, c.id)
      from public.child_profiles c
      where c.adult_id = p_adviser_id and c.grade_level = pupil.grade_level and not c.is_demo
        and not exists (select 1 from private.manihala_school_roll r where r.id = c.id)
        and not exists (select 1 from private.manihala_pupil_profile_links l where l.child_id = c.id)
    ), '[]'::jsonb)
  );
end
$$;

revoke all on function public.resolve_manihala_pupil_profile(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.resolve_manihala_pupil_profile(uuid, uuid, uuid, boolean) to service_role;
