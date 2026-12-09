-- Daily translation tracks practice participation. This transfer does not
-- create quiz scores, learning attempts, stars or mission awards.
create function public.transfer_daily_translation(p_owner uuid, p_history jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  educator_grades smallint[];
  matched_learners integer;
  start_count integer;
  day_count integer;
  incompatible_count integer;
  school_day date := (statement_timestamp() at time zone 'Asia/Manila')::date;
begin
  if jsonb_typeof(p_history) is distinct from 'object' then
    raise exception 'Invalid daily translation transfer' using errcode = '22023';
  end if;

  select educator.grade_levels into educator_grades
  from public.profiles as educator
  where educator.id = p_owner and educator.role = 'educator'
    and educator.status = 'active' and educator.retired_at is null
  for share;
  if not found then
    raise exception 'Active educator required' using errcode = '42501';
  end if;

  -- Lock the profile scope against concurrent classroom reassignment.
  perform learner.id
  from jsonb_object_keys(p_history) as entry(id)
  join public.child_profiles as learner on learner.id = entry.id::uuid
  where learner.adult_id = p_owner and learner.grade_level = any(educator_grades)
  order by learner.id
  for share of learner;
  get diagnostics matched_learners = row_count;
  if matched_learners <> (select count(*) from jsonb_object_keys(p_history)) then
    raise exception 'Daily translation history belongs to another classroom' using errcode = '42501';
  end if;

  if exists (
    select 1
    from jsonb_each(p_history) as learner(id, entry)
    where (learner.entry->>'first_day')::date > school_day
      or exists (
        select 1
        from jsonb_each(learner.entry->'days') as practice(day, progress)
        where practice.day::date > school_day
          or practice.day::date < (learner.entry->>'first_day')::date
          or (practice.progress->>'exercise_sequence_start_day')::date > practice.day::date
      )
  ) then
    raise exception 'Invalid daily translation dates' using errcode = '22023';
  end if;

  insert into private.daily_translation_starts as saved(child_id, first_day, legacy_sequence)
  select learner.id::uuid, (learner.entry->>'first_day')::date,
    (learner.entry->>'legacy_sequence')::boolean
  from jsonb_each(p_history) as learner(id, entry)
  order by learner.id
  on conflict (child_id) do update
    set first_day = excluded.first_day, legacy_sequence = excluded.legacy_sequence
    where excluded.first_day < saved.first_day
      or (excluded.first_day = saved.first_day
        and excluded.legacy_sequence and not saved.legacy_sequence);
  get diagnostics start_count = row_count;

  insert into private.daily_translation_progress as saved
    (child_id, practice_day, grade_level, completed, exercise_version, exercise_sequence_start_day)
  select learner.id::uuid, practice.day::date, (practice.progress->>'grade_level')::smallint,
    (practice.progress->>'completed')::smallint, (practice.progress->>'exercise_version')::smallint,
    (practice.progress->>'exercise_sequence_start_day')::date
  from jsonb_each(p_history) as learner(id, entry)
  cross join lateral jsonb_each(learner.entry->'days') as practice(day, progress)
  order by learner.id, practice.day
  on conflict (child_id, practice_day) do update
    set completed = excluded.completed, grade_level = excluded.grade_level,
      exercise_version = excluded.exercise_version,
      exercise_sequence_start_day = excluded.exercise_sequence_start_day
    where excluded.completed > saved.completed
      and (excluded.completed = 10 or (
        excluded.exercise_version = saved.exercise_version and excluded.grade_level = saved.grade_level
        and excluded.exercise_sequence_start_day is not distinct from saved.exercise_sequence_start_day
      ));
  get diagnostics day_count = row_count;

  select count(*) into incompatible_count
  from jsonb_each(p_history) as learner(id, entry)
  cross join lateral jsonb_each(learner.entry->'days') as practice(day, progress)
  join private.daily_translation_progress as saved
    on saved.child_id = learner.id::uuid and saved.practice_day = practice.day::date
  where saved.completed < (practice.progress->>'completed')::smallint;

  return jsonb_build_object('learners_started', start_count, 'days_saved', day_count,
    'incompatible_days', incompatible_count);
end;
$$;

revoke all on function public.transfer_daily_translation(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.transfer_daily_translation(uuid, jsonb) to service_role;
notify pgrst, 'reload schema';
