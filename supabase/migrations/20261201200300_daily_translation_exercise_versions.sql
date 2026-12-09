-- Pin the prompt bank and sequence anchor after the first saved sentence.
alter table private.daily_translation_progress
  add column exercise_version smallint not null default 1 check (exercise_version in (1, 2)),
  add column exercise_sequence_start_day date check (exercise_sequence_start_day <= practice_day);

update private.daily_translation_progress as daily
set exercise_sequence_start_day = starts.first_day
from private.daily_translation_starts as starts
where daily.child_id = starts.child_id and not starts.legacy_sequence
  and starts.first_day <= daily.practice_day;

create function private.student_translation_daily(p_token text, p_day date, p_position integer, p_exercise_version integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  learner public.child_profiles := private.resolve_child_session(p_token);
  school_day date := (statement_timestamp() at time zone 'Asia/Manila')::date;
  started private.daily_translation_starts;
  today private.daily_translation_progress;
  current_anchor date;
  badge_count bigint;
  recent jsonb;
begin
  insert into private.daily_translation_starts (child_id, first_day)
  values (learner.id, school_day)
  on conflict (child_id) do nothing;

  select * into started
  from private.daily_translation_starts as start_record
  where start_record.child_id = learner.id;

  current_anchor := case when not started.legacy_sequence then started.first_day end;

  if p_day = school_day and p_exercise_version in (1, 2) then
    if p_position = 1 then
      insert into private.daily_translation_progress (child_id, practice_day, grade_level, completed,
        exercise_version, exercise_sequence_start_day)
      values (learner.id, school_day, learner.grade_level, 1, p_exercise_version, current_anchor)
      on conflict (child_id, practice_day) do nothing;
    elsif p_position between 2 and 10 then
      update private.daily_translation_progress as daily
      set completed = p_position
      where daily.child_id = learner.id and daily.practice_day = school_day
        and daily.completed = p_position - 1 and daily.exercise_version = p_exercise_version;
    end if;
  end if;

  select * into today
  from private.daily_translation_progress as daily
  where daily.child_id = learner.id and daily.practice_day = school_day;

  select count(*) into badge_count
  from private.daily_translation_progress as daily
  where daily.child_id = learner.id and daily.completed = 10;

  select coalesce(jsonb_agg(days.practice_day order by days.practice_day desc), '[]'::jsonb) into recent
  from (
    select daily.practice_day
    from private.daily_translation_progress as daily
    where daily.child_id = learner.id and daily.completed = 10
    order by daily.practice_day desc
    limit 7
  ) as days;

  return jsonb_build_object('day', school_day, 'grade_level', coalesce(today.grade_level, learner.grade_level),
    'completed', coalesce(today.completed, 0), 'earned_days', badge_count, 'recent_days', recent,
    'first_day', started.first_day,
    'sequence_start_day', current_anchor,
    'exercise_version', coalesce(today.exercise_version, 2),
    'exercise_sequence_start_day', case when today.child_id is null
      then current_anchor else today.exercise_sequence_start_day end);
end;
$$;

-- Keep the original endpoint for apps and offline kits opened before the release.
create or replace function private.student_translation_daily(p_token text, p_day date, p_position integer)
returns jsonb language sql security definer set search_path = ''
as $$ select private.student_translation_daily(p_token, p_day, p_position, 1) $$;

create function public.student_translation_daily(
  p_token text, p_day date, p_position integer, p_exercise_version integer
)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.student_translation_daily(p_token, p_day, p_position, p_exercise_version) $$;

revoke all on function private.student_translation_daily(text, date, integer, integer),
  public.student_translation_daily(text, date, integer, integer) from public, anon, authenticated;
grant execute on function private.student_translation_daily(text, date, integer, integer),
  public.student_translation_daily(text, date, integer, integer) to anon, authenticated;
notify pgrst, 'reload schema';
