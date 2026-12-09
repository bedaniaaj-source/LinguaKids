-- Exercises the real student paths, material visibility and scoring on an isolated fixture database.
begin;
do $test$
declare
  learner public.child_profiles;
  opened jsonb;
  state jsonb;
  stage jsonb;
  task jsonb;
  answers jsonb;
  missed_answers jsonb;
  grade integer;
  family boolean;
  account uuid;
  material public.learning_materials;
  previous_stage_count integer;
  new_stage_index integer;
  mission_titles text[] := '{}';
begin
  if current_database() not like 'linguakids_self_registration_release_%' then
    raise exception 'Use the isolated synthetic test database';
  end if;
  foreach family in array array[false,true] loop
    for grade in 1..6 loop
      account := gen_random_uuid();
      insert into auth.users(id,email,email_confirmed_at,encrypted_password,raw_app_meta_data,raw_user_meta_data)
      values(account,'mission-extension-'||family||'-'||grade||'@fixture.invalid',now(),'fixture-hash','{"provider":"email"}',
        jsonb_build_object('name','Mission fixture','signup_role',case when family then 'parent' else 'educator' end,
          'student_name','Fixture learner','grade_levels',jsonb_build_array(grade)));
      perform set_config('request.jwt.claim.sub',account::text,true);
      execute 'set local role authenticated';
      if family then
        opened := public.open_parent_learning_session();
      else
        opened := public.open_child_session(public.save_child_profile(null,jsonb_build_object(
          'nickname','Fixture learner','grade_level',grade,'avatar_key','owl','learning_level','beginner')));
      end if;
      state := public.student_adventure_state(opened->>'token');
      previous_stage_count := case when family then 3 else 6 end;
      if jsonb_array_length(state#>'{adventure,stages}') <> (case when family then 6 else 7 end) then
        raise exception 'Grade % family=% has the wrong mission count',grade,family;
      end if;
      if state::text like '%correct_option_id%' or state::text like '%answer_key%' then
        raise exception 'Grade % family=% leaked a quiz answer',grade,family;
      end if;
      perform public.student_complete_tutorial(opened->>'token');
      execute 'reset role';
      learner := private.resolve_child_session(opened->>'token');
      -- Use fixture-only passed progress to reach the new mission without completing 270 old activities.
      insert into private.adventure_progress(child_id,step_id,passed)
      select learner.id, step->>'id',true
      from jsonb_array_elements(state#>'{adventure,stages}') with ordinality as stages(item, ordinal)
      cross join lateral jsonb_array_elements(item->'steps') as steps(step)
      where ordinal <= previous_stage_count;
      for new_stage_index in previous_stage_count..(jsonb_array_length(state#>'{adventure,stages}')-1) loop
      stage := state#>'{adventure,stages}'->new_stage_index;
      if stage->>'status' <> (case when new_stage_index=previous_stage_count then 'locked' else 'active' end)
        or stage->>'difficulty' <> 'advanced' then
        raise exception 'Grade % family=% added a mission outside the sequential route',grade,family;
      end if;
      if stage->>'title' = any(mission_titles) then raise exception 'Duplicate new mission title'; end if;
      mission_titles := array_append(mission_titles,stage->>'title');
      if (select array_agg(value->>'kind'||coalesce(':'||(value->>'mode'),'') order by ordinal)
          from jsonb_array_elements(stage->'steps') with ordinality as tasks(value,ordinal))
        is distinct from array['lesson','story','game:word-builder','game:matching','quiz'] then
        raise exception 'Grade % family=% added an incomplete mission',grade,family;
      end if;
      for task in select value from jsonb_array_elements(stage->'steps') loop
        select * into strict material from public.learning_materials where id=(task->>'material_id')::uuid;
        if material.grade_level <> grade or (material.source_label='LinguaKids home missions') <> family
          or (family and material.owner_id is distinct from account) or (not family and material.owner_id is not null) then
          raise exception 'Grade % family=% received material from a different track',grade,family;
        end if;
        answers := '{}'::jsonb;
        if material.kind='story' then
          select jsonb_build_object('_visited_pages',jsonb_agg(n)) into answers
          from generate_series(0,jsonb_array_length(material.body->'pages')-1) n;
        elsif material.kind='game' then
          select jsonb_object_agg(pair->>'en',pair->>'fil') into answers
          from jsonb_array_elements(private.mission_game_pairs(material.body->'pairs',stage->'steps',task)) pair;
          if (select count(*) from jsonb_object_keys(answers))<>3 then
            raise exception 'The new mission word-game round must use three words';
          end if;
        elsif material.kind='quiz' then
          select saved.answers into strict answers from private.material_answers saved where material_id=material.id;
          if (select count(*) from jsonb_object_keys(answers))<>5 then
            raise exception 'The new mission quiz must have five answers';
          end if;
          if family then
            select jsonb_object_agg(question->>'id',wrong.option_id) into missed_answers
            from jsonb_array_elements(material.body->'questions') with ordinality as items(question,position)
            cross join lateral (
              select option->>'id' as option_id from jsonb_array_elements(question->'options') option
              where option->>'id'<>answers->>(question->>'id') limit 1
            ) wrong where position<=2;
            execute 'set local role authenticated';
            state := public.student_adventure_complete(opened->>'token',task->>'id',
              (state#>>'{adventure,revision}')::integer,gen_random_uuid(),answers||missed_answers);
            if (state->>'correct_count')::integer<>3 or state->'adventure_passed' is distinct from 'false'::jsonb then
              raise exception 'The home mission quiz must stay current at three out of five correct';
            end if;
            execute 'reset role';
            answers := answers||(missed_answers-'q2');
          end if;
        end if;
        execute 'set local role authenticated';
        state := public.student_adventure_complete(opened->>'token',task->>'id',
          (state#>>'{adventure,revision}')::integer,gen_random_uuid(),answers);
        if state->'adventure_passed' is distinct from 'true'::jsonb then
          raise exception 'Grade % family=% did not score its % step',grade,family,material.kind;
        end if;
        if family and material.kind='quiz' and (state->>'correct_count')::integer<>4 then
          raise exception 'The home mission quiz must pass with four out of five correct';
        end if;
        execute 'reset role';
      end loop;
      if state#>'{adventure,stages}'->new_stage_index->>'status' is distinct from 'completed' then
        raise exception 'Grade % family=% did not record the new mission completion',grade,family;
      end if;
      end loop;
    end loop;
  end loop;
end $test$;
rollback;
