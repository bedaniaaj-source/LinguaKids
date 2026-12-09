create table if not exists private.manihala_adviser_directory (
  grade_level smallint primary key check (grade_level between 1 and 6),
  expected_email text not null unique,
  display_name text not null
);
alter table private.manihala_adviser_directory enable row level security;
revoke all on table private.manihala_adviser_directory from public, anon, authenticated;

create or replace function private.manihala_educator_reading_workspace()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare adviser private.manihala_adviser_directory;
begin
  if private.is_active_administrator() then
    return jsonb_build_object('advisers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'grade_level', d.grade_level, 'name', d.display_name, 'profile_id', account.id,
        'status', account.status, 'verified', coalesce(account.verified, false)
      ) order by d.grade_level)
      from private.manihala_adviser_directory d
      left join lateral (
        select p.id, p.status, u.email_confirmed_at is not null as verified
        from public.profiles p join auth.users u on u.id = p.id
        where p.role = 'educator' and p.account_kind = 'teacher' and p.retired_at is null
          and u.deleted_at is null and lower(u.email) = d.expected_email
          and p.registered_grade = d.grade_level
        limit 1
      ) account on true
    ), '[]'::jsonb));
  end if;

  select d.* into adviser
  from private.manihala_adviser_directory d
  join auth.users u on lower(u.email) = d.expected_email
  join public.profiles p on p.id = u.id
  where u.id = auth.uid() and u.email_confirmed_at is not null and u.deleted_at is null
    and p.status = 'active' and p.role = 'educator' and p.account_kind = 'teacher' and p.retired_at is null
    and p.registered_grade = d.grade_level and d.grade_level = any(p.grade_levels);
  if not found then return null; end if;

  return (
    with assessments as (
      select * from private.manihala_reading_roster where grade_level = adviser.grade_level
    ),
    source_pupils as (
      select pupil_key, min(pupil_name) as nickname, min(id::text) as id
      from assessments group by pupil_key
    ),
    classroom_pupils as (
      select c.id::text as id, c.nickname
      from public.child_profiles c join public.profiles owner on owner.id = c.adult_id
      where c.active and not c.is_demo and c.grade_level = adviser.grade_level
        and (owner.id = auth.uid() or (private.is_manihala_teacher(owner) and owner.status = 'suspended'
          and owner.registered_grade is null))
        and not exists (select 1 from assessments)
    ),
    roster as (
      select id, nickname from source_pupils
      union all select id, nickname from classroom_pupils
    ),
    reading_records as (
      select jsonb_build_object('id', a.id, 'kind', 'school_reading_profile', 'data', jsonb_build_object(
        'child_id', p.id, 'grade_level', a.grade_level, 'language', a.language,
        'reading_profile', a.reading_profile, 'source_title', a.source_title
      )) as record
      from assessments a join source_pupils p using (pupil_key)
    )
    select jsonb_build_object(
      'grade_level', adviser.grade_level, 'name', adviser.display_name,
      'roster_source', case when exists (select 1 from assessments) then 'school_assessments' else 'classroom_profiles' end,
      'children', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'nickname', nickname, 'grade_level', adviser.grade_level, 'active', true
      ) order by nickname, id) from roster), '[]'::jsonb),
      'records', coalesce((select jsonb_agg(record) from reading_records), '[]'::jsonb)
    )
  );
end $$;

create or replace function public.manihala_educator_reading_workspace()
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.manihala_educator_reading_workspace()
$$;
revoke all on function private.manihala_educator_reading_workspace(),
  public.manihala_educator_reading_workspace() from public, anon, authenticated;
grant execute on function private.manihala_educator_reading_workspace(),
  public.manihala_educator_reading_workspace() to authenticated;
