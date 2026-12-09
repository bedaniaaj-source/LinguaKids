-- Synthetic classroom exercise. Use the isolated migration test database.
begin;
do $test$
declare
  g integer; teacher uuid; learner uuid; token text; definition jsonb; step jsonb;
  result jsonb; material public.learning_materials; answers jsonb; retry_answers jsonb;
  missed_submission uuid; receipt jsonb; duplicate_result jsonb;
  wrong record; starter_quiz uuid; n integer; denied boolean; old_definition jsonb;
  old_steps jsonb:='[{"id":"existing-classroom","title":"Teacher’s saved sequence","steps":[]}]';
begin
  if current_database() not like 'linguakids_self_registration_release_%'
    then raise exception 'Use the isolated synthetic test database';end if;
  if private.mix_starter_mission_activities('[
    {"id":"forest","difficulty":"beginner","steps":[
      {"id":"lesson-1","kind":"lesson"},
      {"id":"lesson-2","kind":"dictionary"},
      {"id":"builder","kind":"game","mode":"word-builder"},
      {"id":"matching","kind":"game","mode":"matching"},
      {"id":"quiz-1","kind":"quiz"},
      {"id":"story","kind":"story"},
      {"id":"quiz-2","kind":"quiz"}]},
    {"id":"mountain","steps":[]}
  ]'::jsonb) is distinct from '[
    {"id":"forest","difficulty":"beginner","steps":[
      {"id":"lesson-1","kind":"lesson"},
      {"id":"matching","kind":"game","mode":"matching"},
      {"id":"story","kind":"story"},
      {"id":"builder","kind":"game","mode":"word-builder"},
      {"id":"lesson-2","kind":"dictionary"},
      {"id":"quiz-1","kind":"quiz"},
      {"id":"quiz-2","kind":"quiz"}]},
    {"id":"mountain","steps":[]}
  ]'::jsonb then raise exception 'Starter activity lanes or original stage data changed';end if;
  for g in 1..6 loop
    teacher:=gen_random_uuid();
    insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    values (teacher,'grade-mission-'||g||'@fixture.invalid',now(),jsonb_build_object('name','Grade teacher','school_name','Synthetic School','grade_levels',jsonb_build_array(g)));
    perform set_config('request.jwt.claim.sub',teacher::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',teacher,'role','authenticated')::text,true);
    if g=3 then insert into private.adventure_paths(owner_id,grade_level,definition) values (teacher,g,'[]');end if;
    execute 'set local role authenticated';
    definition:=public.educator_adventure(g);
    execute 'reset role';
    if definition->'stages' is distinct from (private.adventure_grade_starter(teacher,g)||jsonb_build_array(
       (select stage from private.classroom_mission_extensions where grade_level=g)))
      then raise exception 'Grade % did not receive its authored starter',g;end if;
    execute 'set local role authenticated';
    if (select array_agg(value->>'difficulty' order by ordinal)
         from jsonb_array_elements(definition->'stages') with ordinality s(value,ordinal))
        is distinct from array['beginner','beginner','intermediate','intermediate','advanced','advanced','advanced']
      then raise exception 'Grade % has incorrect mission bands',g;end if;
    if exists (select 1 from jsonb_array_elements(definition->'stages') s
        where (select array_agg(a->>'kind'||coalesce(':'||(a->>'mode'),'') order by activity_ordinal)
               from jsonb_array_elements(s->'steps') with ordinality activity(a,activity_ordinal))
              is distinct from array['lesson','story','game:word-builder','game:matching','quiz'])
      then raise exception 'Grade % has an incomplete or expanded starter mission',g;end if;
    if (definition->'stages'->0->>'title') is distinct from
        (array['Short a: cap and map','Everyday sounds: loud and soft','Regular plurals in our classroom',
               'Meaning clues in prefixes and suffixes','Unlock compound words with context','Read the message in a poster'])[g]
      then raise exception 'Grade % loaded the wrong starter',g;end if;

    -- A Filipino-only story can stay in the library without blocking the English mission save.
    perform public.save_learning_material(null,jsonb_build_object('kind','story','title','Filipino reading sample',
      'grade_level',g,'status','classroom','body','{"pages":[{"filipino":"Sabay tayong magbasa."}]}'::jsonb));
    definition:=public.save_adventure(g,(definition->>'revision')::int,definition->'stages');
    denied:=false;
    begin perform public.educator_adventure(case when g=6 then 1 else g+1 end);
    exception when insufficient_privilege then denied:=true; end;
    if not denied then raise exception 'Grade % teacher opened another grade',g;end if;
    learner:=public.save_child_profile(null,jsonb_build_object('nickname','Explorer '||g,'grade_level',g,
      'avatar_key','owl','learning_level','beginner'));
    token:=public.open_child_session(learner)->>'token';
    execute 'set local role anon';
    result:=public.student_adventure_state(token);
    if result::text like '%answer_key%' or result::text like '%correct_option_id%' then raise exception 'Private answers leaked';end if;
    if result->'adventure'->'stages'->1->>'status'<>'locked' then raise exception 'Grade % began with a later mission unlocked',g;end if;
    if result#>>'{adventure,tutorial_status}' is distinct from 'required' then
      raise exception 'Grade % did not start at the tutorial',g;end if;
    denied:=false;
    begin
      perform public.student_adventure_complete(token,definition#>>'{stages,0,steps,0,id}',(definition->>'revision')::int,gen_random_uuid(),'{}');
    exception when insufficient_privilege then denied:=true;end;
    if not denied then raise exception 'Grade % accepted a lesson before tutorial completion',g;end if;
    denied:=false;
    begin
      perform public.student_choose_adventure_start(token,definition#>>'{stages,1,id}',(definition->>'revision')::int);
    exception when insufficient_privilege then denied:=true;end;
    if not denied then raise exception 'Grade % still accepted a starting mission override',g;end if;
    denied:=false;
    begin perform public.student_complete_tutorial(repeat('0',64));
    exception when insufficient_privilege then denied:=true;end;
    if not denied then raise exception 'An invalid token completed the tutorial';end if;
    result:=public.student_complete_tutorial(token);
    if result->>'tutorial_status' is distinct from 'complete' or
        result->>'current_step_id' is distinct from definition#>>'{stages,0,steps,0,id}'
      then raise exception 'Grade % did not unlock the beginning of its sequence',g;end if;
    if public.student_complete_tutorial(token) is distinct from result
      then raise exception 'Grade % tutorial retry changed saved progress',g;end if;
    result:=public.student_adventure_state(token);
    if jsonb_array_length(result->'attempts')<>0 or (result#>>'{rewards,earned_count}')::int<>0
      then raise exception 'Grade % tutorial granted academic credit',g;end if;
    execute 'reset role';

    select (m.body#>>'{mission_starter,quiz_id}')::uuid into strict starter_quiz
      from jsonb_array_elements(definition#>'{stages,0,steps}') current_step
      join public.learning_materials m on m.id=(current_step->>'material_id')::uuid
      where m.kind='story' and m.body#>>'{mission_starter,position}'='1';

    for step in select value from jsonb_array_elements(definition->'stages'->0->'steps') loop
      select * into strict material from public.learning_materials where id=(step->>'material_id')::uuid;
      answers:='{}';
      if material.kind='story' then
        select jsonb_build_object('_visited_pages',jsonb_agg(page_number order by page_number))
          into answers from generate_series(0,jsonb_array_length(material.body->'pages')-1) page_number;
      elsif material.kind='game' then
        select jsonb_object_agg(p->>'en',p->>'fil') into answers from jsonb_array_elements(material.body->'pairs') p;
      elsif material.kind='quiz' then
        if material.id=starter_quiz then
          if jsonb_typeof(material.body#>'{meaning_detective,skills}') is distinct from 'object'
            then raise exception 'Grade % missing starter comprehension prompts',g;end if;
          if (select count(*) from jsonb_object_keys(material.body#>'{meaning_detective,skills}'))
              is distinct from (array[1,3,2,1,2,3])[g]
            then raise exception 'Grade % has the wrong number of starter comprehension prompts',g;end if;
        end if;
        select a.answers into strict answers from private.material_answers a where a.material_id=material.id;
        retry_answers:=answers;
        n:=0;
        for wrong in select q.value->>'id' as question,o.value->>'id' as option
          from jsonb_array_elements(material.body->'questions') with ordinality q(value,ordinal)
          cross join lateral (select value from jsonb_array_elements(q.value->'options')
            where value->>'id'<>answers->>(q.value->>'id') limit 1) o
          where q.ordinal in (1,3)
        loop
          retry_answers:=jsonb_set(retry_answers,array[wrong.question],to_jsonb(wrong.option));
          n:=n+1;
        end loop;
        if n<>2 then raise exception 'Grade % quiz has insufficient options',g;end if;
        missed_submission:=gen_random_uuid();
        execute 'set local role anon';
        result:=public.student_adventure_complete(token,step->>'id',(definition->>'revision')::int,missed_submission,retry_answers);
        duplicate_result:=public.student_adventure_complete(token,step->>'id',(definition->>'revision')::int,missed_submission,answers);
        execute 'reset role';
        if (result->>'adventure_passed')::boolean or result->'adventure'->'stages'->1->>'status'<>'locked'
          then raise exception 'Grade % unlocked after a quiz below 80 percent',g;end if;
        receipt:=result->'question_responses';
        if jsonb_typeof(receipt) is distinct from 'array'
          or jsonb_array_length(receipt) is distinct from (result->>'total_count')::int
          or (select count(*) from jsonb_array_elements(receipt) item where item->'correct'='true'::jsonb)
             is distinct from (result->>'correct_count')::int
          or exists (
             select 1 from jsonb_array_elements(receipt) item
             where jsonb_typeof(item->'correct') is distinct from 'boolean'
               or item - 'question_id' - 'correct' <> '{}'::jsonb
               or (item->>'correct')::boolean is distinct from (
                    answers->>(item->>'question_id') = retry_answers->>(item->>'question_id')
               )
          )
          then raise exception 'Grade % receipt did not match its saved quiz',g;end if;
        if duplicate_result->'question_responses' is distinct from receipt
          or duplicate_result->'correct_count' is distinct from result->'correct_count'
          then raise exception 'Grade % reused submission changed the receipt',g;end if;
        if material.id=starter_quiz and not exists(select 1 from jsonb_array_elements(result->'meaning_detective') clue where clue->>'correct'='false')
          then raise exception 'Grade % missed reading-comprehension items were not saved',g;end if;
      end if;
      execute 'set local role anon';
      result:=public.student_adventure_complete(token,step->>'id',(definition->>'revision')::int,gen_random_uuid(),answers);
      execute 'reset role';
      if (result->>'adventure_passed') is distinct from 'true' then raise exception 'Grade % task did not complete',g;end if;
      if material.kind='quiz' and (
        jsonb_typeof(result->'question_responses') is distinct from 'array'
        or jsonb_array_length(result->'question_responses') is distinct from (result->>'total_count')::int
        or exists(select 1 from jsonb_array_elements(result->'question_responses') item
                  where item->'correct' is distinct from 'true'::jsonb)
      ) then raise exception 'Grade % passing quiz receipt did not match its score',g;end if;
      if material.id=starter_quiz and
         (jsonb_array_length(result->'meaning_detective') is distinct from (array[1,3,2,1,2,3])[g]
          or exists(select 1 from jsonb_array_elements(result->'meaning_detective') clue where clue->>'correct'<>'true'))
         then raise exception 'Grade % marked comprehension results incorrectly',g;end if;
    end loop;
    if result->'adventure'->'stages'->0->>'status'<>'completed' or result->'adventure'->'stages'->1->>'status'<>'active'
      then raise exception 'Grade % did not unlock the next mission after completing all tasks',g;end if;
    execute 'set local role authenticated';
    result:=public.educator_adventure_progress(g);
    if jsonb_array_length(result)<>1 or result->0->>'child_id'<>learner::text
      or result->0->'adventure'->'stages'->0->>'status'<>'completed'
      or jsonb_array_length(result->0->'quiz_attempts')<>2
      then raise exception 'Grade % classroom dashboard did not receive mission progress and quiz attempts',g;end if;
    if not exists (select 1 from jsonb_array_elements(result->0->'quiz_attempts') a
      where a->>'material_id'=starter_quiz::text and jsonb_typeof(a->'meaning_detective')='array') then
      raise exception 'Grade % teacher can not see verified comprehension results',g;
    end if;
    execute 'reset role';
  end loop;

  if (select count(*) from public.learning_materials m
      where m.kind='quiz' and m.source_label='LinguaKids grade mission starters · original supplemental practice'
      and m.body ? 'meaning_detective')<>18
    then raise exception 'The 18 graded comprehension quizzes did not load';end if;

  -- Installing or reopening starters cannot replace a teacher’s already-saved path.
  update private.adventure_paths set definition=old_steps,revision=4 where owner_id=teacher and grade_level=6;
  old_definition:=(private.adventure_path(teacher,6)).definition;
  if old_definition is distinct from old_steps then raise exception 'An existing sequence was replaced';end if;
end $test$;
rollback;
