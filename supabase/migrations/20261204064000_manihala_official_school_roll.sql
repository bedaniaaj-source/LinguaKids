create table if not exists private.manihala_school_roll (
  id uuid primary key default gen_random_uuid(),
  grade_level smallint not null references private.manihala_adviser_directory(grade_level),
  position smallint not null check (position between 1 and 100),
  surname text not null check (length(btrim(surname)) between 1 and 80),
  given_names text not null check (length(btrim(given_names)) between 1 and 100),
  middle_name text not null default '',
  assessment_alias text,
  unique (grade_level, position)
);
alter table private.manihala_school_roll enable row level security;
revoke all on table private.manihala_school_roll from public, anon, authenticated;

create or replace function private.manihala_roll_name_key(p_name text)
returns text language sql immutable set search_path='' as $$
  select btrim(regexp_replace(lower(p_name), '[^[:alnum:]]+', ' ', 'g'))
$$;
revoke all on function private.manihala_roll_name_key(text) from public, anon, authenticated;

create or replace function private.manihala_official_reading_workspace()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb := private.manihala_educator_reading_workspace(); grade smallint;
begin
  if result is null then return null; end if;
  if result ? 'advisers' then
    return jsonb_set(result, '{advisers}', coalesce((
      select jsonb_agg(entry || jsonb_build_object('school_roll_count', (
        select count(*) from private.manihala_school_roll r where r.grade_level = (entry->>'grade_level')::smallint
      )) order by (entry->>'grade_level')::smallint)
      from jsonb_array_elements(result->'advisers') entry
    ), '[]'::jsonb));
  end if;
  grade := (result->>'grade_level')::smallint;
  if not exists (select 1 from private.manihala_school_roll r where r.grade_level=grade) then return result; end if;
  return result || (
    with roll as (
      select * from private.manihala_school_roll r where r.grade_level=grade
    ), source as (
      select pupil_key, min(private.manihala_roll_name_key(pupil_name)) as name_key
      from private.manihala_reading_roster r where r.grade_level=grade group by pupil_key
    ), candidates as (
      select r.id, s.pupil_key,
        count(*) over (partition by r.id) as pupil_matches,
        count(*) over (partition by s.pupil_key) as source_matches
      from roll r join source s on (
        case when r.assessment_alias is not null then
          s.name_key = private.manihala_roll_name_key(r.assessment_alias)
        else starts_with(s.name_key || ' ', private.manihala_roll_name_key(r.surname || ' ' || r.given_names) || ' ')
          or starts_with(s.name_key || ' ', private.manihala_roll_name_key(r.given_names || ' ' || r.surname) || ' ')
        end
      )
    )
    select jsonb_build_object(
      'roster_source', 'school_list',
      'children', (select jsonb_agg(jsonb_build_object(
        'id', id, 'nickname', given_names || case when middle_name <> '' then ' ' || middle_name else '' end || ' ' || surname,
        'grade_level', grade, 'active', true
      ) order by surname, given_names, position) from roll),
      'records', coalesce((
        select jsonb_agg(jsonb_build_object('id', a.id, 'kind','school_reading_profile', 'data',jsonb_build_object(
          'child_id', c.id, 'grade_level', a.grade_level, 'language', a.language,
          'reading_profile', a.reading_profile, 'source_title', a.source_title
        )))
        from candidates c join private.manihala_reading_roster a on a.pupil_key=c.pupil_key and a.grade_level=grade
        where c.pupil_matches=1 and c.source_matches=1
      ), '[]'::jsonb)
    )
  );
end $$;

create or replace function public.manihala_educator_reading_workspace()
returns jsonb language sql stable security invoker set search_path='' as $$
  select private.manihala_official_reading_workspace()
$$;
revoke all on function private.manihala_official_reading_workspace() from public, anon, authenticated;
grant execute on function private.manihala_official_reading_workspace() to authenticated;
