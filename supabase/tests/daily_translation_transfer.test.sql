-- Synthetic database only. Verify practice metadata and authorization.
begin;

do $test$
declare
  teacher_id uuid := gen_random_uuid();
  other_teacher_id uuid := gen_random_uuid();
  learner_id uuid := gen_random_uuid();
  first_day date := (statement_timestamp() at time zone 'Asia/Manila')::date - 3;
  second_day date := first_day + 1;
  third_day date := first_day + 2;
  practice jsonb;
  receipt jsonb;
  learner_token text;
  summary jsonb;
begin
  if current_database() not like 'linguakids_%' then
    raise exception 'Use an isolated LinguaKids test database';
  end if;
  if has_function_privilege('anon', 'public.transfer_daily_translation(uuid,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.transfer_daily_translation(uuid,jsonb)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.transfer_daily_translation(uuid,jsonb)', 'EXECUTE') then
    raise exception 'Daily translation transfer must be restricted to the service role';
  end if;

  insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data)
  values
    (teacher_id, teacher_id || '@fixture.invalid', now(), '{"name":"Teacher one","grade_levels":[1]}'),
    (other_teacher_id, other_teacher_id || '@fixture.invalid', now(), '{"name":"Teacher two","grade_levels":[1]}');
  insert into public.child_profiles(id, adult_id, nickname, grade_level, avatar_key, learning_level)
  values (learner_id, teacher_id, 'Imported learner', 1, 'owl', 'beginner');

  insert into private.daily_translation_starts(child_id, first_day)
  values (learner_id, second_day);
  insert into private.daily_translation_progress(child_id, practice_day, grade_level, completed, exercise_version, exercise_sequence_start_day)
  values (learner_id, second_day, 1, 2, 1, second_day),
         (learner_id, third_day, 1, 3, 2, second_day);

  practice := jsonb_build_object(learner_id::text, jsonb_build_object(
    'first_day', first_day,
    'legacy_sequence', true,
    'days', jsonb_build_object(
      first_day::text, '{"grade_level":1,"completed":10,"exercise_version":2}'::jsonb,
      second_day::text, '{"grade_level":1,"completed":6,"exercise_version":2}'::jsonb,
      third_day::text, jsonb_build_object(
        'grade_level', 1, 'completed', 8, 'exercise_version', 2,
        'exercise_sequence_start_day', first_day
      )
    )
  ));

  begin
    perform public.transfer_daily_translation(other_teacher_id, practice);
    raise exception 'Another teacher updated this learner';
  exception when insufficient_privilege then null;
  end;

  receipt := public.transfer_daily_translation(teacher_id, practice);
  if receipt is distinct from '{"learners_started":1,"days_saved":1,"incompatible_days":2}'::jsonb then
    raise exception 'Unexpected transfer result: %', receipt;
  end if;
  if not exists (
    select 1 from private.daily_translation_progress
    where child_id = learner_id and practice_day = second_day and completed = 2 and exercise_version = 1
  ) then
    raise exception 'An unfinished exercise was replaced by an incompatible version';
  end if;
  if not exists (
    select 1 from private.daily_translation_progress
    where child_id = learner_id and practice_day = third_day and completed = 3
      and exercise_sequence_start_day = second_day
  ) then
    raise exception 'An unfinished exercise was replaced by a different sequence';
  end if;
  receipt := public.transfer_daily_translation(teacher_id, practice);
  if receipt is distinct from '{"learners_started":0,"days_saved":0,"incompatible_days":2}'::jsonb then
    raise exception 'Retry duplicated progress: %', receipt;
  end if;

  perform set_config('request.jwt.claim.sub', teacher_id::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', teacher_id, 'role', 'authenticated')::text, true);
  learner_token := public.open_child_session(learner_id) ->> 'token';
  summary := public.student_translation_daily(learner_token);
  if (summary->>'first_day')::date is distinct from first_day
    or summary->>'sequence_start_day' is not null
    or (summary->>'earned_days')::integer is distinct from 1 then
    raise exception 'Daily view lost the imported first day or medal: %', summary;
  end if;
end
$test$;

rollback;
