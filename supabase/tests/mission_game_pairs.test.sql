-- Synthetic mission scoring fixture. Always rolled back.
begin;
do $test$
declare
  teacher uuid := gen_random_uuid();
  child_id uuid;
  token text;
  mission jsonb;
  step jsonb;
  pairs jsonb;
  answers jsonb;
  receipt jsonb;
  submission uuid;
  denied boolean;
  grade integer;
  path jsonb;
begin
  if current_database() <> 'linguakids_final_placement' then
    raise exception 'Use the isolated synthetic test database';
  end if;

  -- All shipped missions have separate targets, while retaining stable step IDs.
  for grade in 1..6 loop
    for mission in select jsonb_array_elements(private.adventure_grade_starter(teacher,grade)) loop
      select body->'pairs' into pairs from public.learning_materials
      where id=(select (item->>'material_id')::uuid from jsonb_array_elements(mission->'steps') item
                where item->>'mode'='word-builder');
      if jsonb_array_length(pairs) is distinct from 4 then
        raise exception 'Missing vocabulary for grade %',grade;
      end if;
      for step in select item from jsonb_array_elements(mission->'steps') item where item->>'kind'='game' loop
        if private.mission_game_pairs(pairs,mission->'steps',step) <>
            (case when step->>'mode'='word-builder' then jsonb_build_array(pairs->0,pairs->1)
                 else jsonb_build_array(pairs->2,pairs->3) end) then
          raise exception 'Grade % has the wrong target list for %',grade,step->>'mode';
        end if;
      end loop;
    end loop;
  end loop;

  perform set_config('session_replication_role','replica',true);
  insert into auth.users(id,email,email_confirmed_at) values(teacher,'paired-games@fixture.invalid',now());
  insert into public.profiles(id,email,name,role,status,account_kind,grade_levels)
    values(teacher,'paired-games@fixture.invalid','Synthetic teacher','educator','active','review',array[1]::smallint[]);
  perform set_config('session_replication_role','origin',true);
  perform set_config('request.jwt.claim.sub',teacher::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',teacher,'role','authenticated')::text,true);

  set local role authenticated;
  child_id:=public.save_child_profile(null,'{"nickname":"Synthetic game learner","grade_level":1,"learning_level":"beginner","avatar_key":"owl"}');
  token:=public.open_child_session(child_id)->>'token';
  set local role anon;
  path:=public.student_complete_tutorial(token);
  mission:=path->'stages'->0;
  if public.student_adventure_state(token)->>'distinct_game_rounds' is distinct from 'true' then
    raise exception 'The student state did not advertise scoped game scoring';
  end if;

  -- Lesson and story use the regular completion route before the two games.
  perform public.student_adventure_complete(token,mission#>>'{steps,0,id}',(path->>'revision')::int,gen_random_uuid(),'{}');
  perform public.student_adventure_complete(token,mission#>>'{steps,1,id}',(path->>'revision')::int,gen_random_uuid(),'{"_visited_pages":[0,1]}');

  for step in select item from jsonb_array_elements(mission->'steps') item where item->>'kind'='game' loop
    answers:=case step->>'mode' when 'word-builder' then '{"cap":"sumbrero","map":"mapa"}'::jsonb
      else '{"bag":"supot","cat":"pusa"}'::jsonb end;
    denied:=false;
    begin
      perform public.student_adventure_complete(token,step->>'id',(path->>'revision')::int,gen_random_uuid(),'{}');
    exception when raise_exception then
      denied:=sqlerrm='Match every word pair before completing the game';
    end;
    if not denied then raise exception 'The server accepted an incomplete set'; end if;

    submission:=gen_random_uuid();
    receipt:=public.student_adventure_complete(token,step->>'id',(path->>'revision')::int,submission,answers);
    if receipt->>'adventure_passed' is distinct from 'true' or receipt->>'total_count' is distinct from '2' then
      raise exception 'The server failed to score the assigned % targets',step->>'mode';
    end if;
    if public.student_adventure_complete(token,step->>'id',(path->>'revision')::int,submission,answers)->>'id'
      is distinct from receipt->>'id' then
      raise exception 'A retry created a second record';
    end if;
  end loop;

  if public.student_adventure_state(token)#>>'{adventure,current_step_id}'
    is distinct from mission#>>'{steps,4,id}' then
    raise exception 'The quiz failed to unlock';
  end if;
end $test$;
rollback;
