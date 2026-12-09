create table private.daily_translation_starts (
  child_id uuid primary key references public.child_profiles(id) on delete cascade,
  first_day date not null,
  legacy_sequence boolean not null default false
);

alter table private.daily_translation_starts enable row level security;
revoke all on table private.daily_translation_starts from public, anon, authenticated;

insert into private.daily_translation_starts (child_id, first_day, legacy_sequence)
select child_id, min(practice_day), true
from private.daily_translation_progress
group by child_id;

create or replace function private.student_translation_daily(p_token text, p_day date, p_position integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  learner public.child_profiles := private.resolve_child_session(p_token);
  school_day date := (statement_timestamp() at time zone 'Asia/Manila')::date;
  started private.daily_translation_starts;
  today private.daily_translation_progress;
  badge_count bigint;
  recent jsonb;
begin
  insert into private.daily_translation_starts (child_id, first_day)
  values (learner.id, school_day)
  on conflict (child_id) do nothing;

  select * into started
  from private.daily_translation_starts as start_record
  where start_record.child_id = learner.id;

  if p_day = school_day then
    if p_position = 1 then
      insert into private.daily_translation_progress (child_id, practice_day, grade_level, completed)
      values (learner.id, school_day, learner.grade_level, 1)
      on conflict (child_id, practice_day) do nothing;
    elsif p_position between 2 and 10 then
      update private.daily_translation_progress as daily
      set completed = p_position
      where daily.child_id = learner.id and daily.practice_day = school_day
        and daily.completed = p_position - 1;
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
    'sequence_start_day', case when not started.legacy_sequence then started.first_day end);
end;
$$;
