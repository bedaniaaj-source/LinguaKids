create table private.daily_translation_progress (
  child_id uuid not null references public.child_profiles(id) on delete cascade,
  practice_day date not null,
  grade_level smallint not null check (grade_level between 1 and 6),
  completed smallint not null check (completed between 1 and 10),
  primary key (child_id, practice_day)
);

alter table private.daily_translation_progress enable row level security;
revoke all on table private.daily_translation_progress from public, anon, authenticated;

create function private.student_translation_daily(p_token text, p_day date, p_position integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  learner public.child_profiles := private.resolve_child_session(p_token);
  school_day date := (statement_timestamp() at time zone 'Asia/Manila')::date;
  today private.daily_translation_progress;
  badge_count bigint;
  recent jsonb;
begin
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
    'completed', coalesce(today.completed, 0), 'earned_days', badge_count, 'recent_days', recent);
end;
$$;

create function public.student_translation_daily(p_token text, p_day date default null, p_position integer default null)
returns jsonb
language sql security invoker set search_path = ''
as $$ select private.student_translation_daily(p_token, p_day, p_position) $$;

revoke all on function private.student_translation_daily(text, date, integer) from public, anon, authenticated;
revoke all on function public.student_translation_daily(text, date, integer) from public, anon, authenticated;
grant execute on function private.student_translation_daily(text, date, integer),
  public.student_translation_daily(text, date, integer) to anon, authenticated;
