-- Use complementary rounds when a single mission schedules both modes of a game.
create function private.mission_game_pairs(p_pairs jsonb,p_steps jsonb,p_step jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  mode text := p_step->>'mode';
  other_mode text := case mode when 'word-builder' then 'matching' when 'matching' then 'word-builder' end;
  pair_count integer;
  selected jsonb;
begin
  if other_mode is null or jsonb_typeof(p_pairs) is distinct from 'array' then
    return p_pairs;
  end if;
  pair_count := jsonb_array_length(p_pairs);
  if pair_count < 2 or not exists (
    select 1 from jsonb_array_elements(p_steps) sibling
    where sibling->>'kind' = 'game' and sibling->>'mode' = other_mode
      and sibling->>'material_id' = p_step->>'material_id'
      and sibling->>'material_version' = p_step->>'material_version'
  ) or (select count(distinct pair->>'en') from jsonb_array_elements(p_pairs) pair) <> pair_count then
    return p_pairs;
  end if;
  select jsonb_agg(pair order by position) into selected
  from jsonb_array_elements(p_pairs) with ordinality as item(pair,position)
  where (position <= (pair_count + 1) / 2) = (mode = 'word-builder');
  return selected;
end $$;

revoke all on function private.mission_game_pairs(jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;

-- Keep one implementation for the assessment, append-only insert and award rules.
-- The guided caller supplies scope from the assigned stage, never from the answer payload.
do $scoring$
declare definition text;
begin
  definition := pg_get_functiondef('private.student_complete_material_legacy(text,uuid,integer,uuid,jsonb)'::regprocedure);
  if strpos(definition,'private.student_complete_material_legacy(')=0
    or strpos(definition,'p_answers jsonb)')=0
    or strpos(definition,'jsonb_array_elements(v_m.body->''pairs'')')=0 then
    raise exception 'Cannot locate the existing word game scorer';
  end if;
  definition := replace(definition,'private.student_complete_material_legacy(','private.student_complete_guided_material(');
  definition := replace(definition,'p_answers jsonb)','p_answers jsonb, p_game_pairs jsonb)');
  definition := replace(definition,'jsonb_array_elements(v_m.body->''pairs'')',
    'jsonb_array_elements(coalesce(p_game_pairs,v_m.body->''pairs''))');
  execute definition;
end $scoring$;

revoke all on function private.student_complete_guided_material(text,uuid,integer,uuid,jsonb,jsonb)
  from public,anon,authenticated,service_role;

create or replace function private.student_adventure_complete(p_token text,p_step_id text,p_revision integer,p_submission_id uuid,p_answers jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare child public.child_profiles:=private.resolve_child_session(p_token); step jsonb; result jsonb; passed boolean; material public.learning_materials;
  previous private.adventure_submissions; question_responses jsonb; visited_pages jsonb; expected_pages integer; mission jsonb; game_pairs jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('adventure:'||child.id::text,0));
  select * into previous from private.adventure_submissions where submission_id=p_submission_id;
  if found then
    if previous.child_id<>child.id or previous.step_id<>p_step_id then raise exception 'Submission belongs to another activity' using errcode='42501';end if;
    return (select to_jsonb(a) from public.learning_attempts a where submission_id=p_submission_id)||jsonb_build_object('adventure',private.adventure_state(child.id),'adventure_passed',(select p.passed from private.adventure_progress p where p.child_id=child.id and p.step_id=p_step_id),'question_responses',previous.question_responses);
  end if;
  step:=private.adventure_current_step(child.id,p_step_id,p_revision);
  select * into material from public.learning_materials where id=(step->>'material_id')::uuid and version=(step->>'material_version')::int for share;
  if material.id is null then raise exception 'The learning material changed. Ask your teacher to update this adventure.';end if;
  if material.kind='story' then
    expected_pages:=case when jsonb_typeof(material.body->'pages')='array'
      then greatest(jsonb_array_length(material.body->'pages'),1) else 1 end;
    visited_pages:=p_answers->'_visited_pages';
    if jsonb_typeof(visited_pages) is distinct from 'array' then
      raise exception 'Visit every story page before finishing.';
    end if;
    if jsonb_array_length(visited_pages)<>expected_pages or exists(
      select 1 from generate_series(0,expected_pages-1) page_number
      where not visited_pages @> jsonb_build_array(page_number)
    ) then raise exception 'Visit every story page before finishing.';end if;
  end if;
  if material.kind='quiz' then
    if jsonb_typeof(p_answers)<>'object' or (select count(*) from jsonb_object_keys(p_answers))<>jsonb_array_length(material.body->'questions') or exists(
      select 1 from jsonb_array_elements(material.body->'questions') q where not exists(select 1 from jsonb_array_elements(q->'options') o where o->>'id'=p_answers->>(q->>'id'))
    ) then raise exception 'Answer every quiz question before submitting.';end if;
  end if;
  select stage into mission
  from jsonb_array_elements(private.adventure_state(child.id)->'stages') stage
  where exists(select 1 from jsonb_array_elements(stage->'steps') item where item->>'id'=p_step_id);
  if material.kind='game' then
    game_pairs:=private.mission_game_pairs(material.body->'pairs',mission->'steps',step);
  end if;
  result:=private.student_complete_guided_material(p_token,material.id,material.version,p_submission_id,p_answers,game_pairs);
  passed:=material.kind<>'quiz' or (result->>'correct_count')::int*100 >= (result->>'total_count')::int*80;
  if material.kind='quiz' then
    select jsonb_agg(jsonb_build_object('question_id',q.question->>'id',
      'correct',p_answers->>(q.question->>'id')=k.answers->>(q.question->>'id')) order by q.position)
      into question_responses
    from private.material_answers k
    cross join lateral jsonb_array_elements(material.body->'questions') with ordinality as q(question,position)
    where k.material_id=material.id;
  end if;
  insert into private.adventure_submissions(submission_id,child_id,step_id,stage_id,question_responses)
    values(p_submission_id,child.id,p_step_id,mission->>'id',question_responses);
  insert into private.adventure_progress(child_id,step_id,passed,status,last_attempt_id) values(child.id,p_step_id,passed,case when passed then 'completed' else 'current' end,(result->>'id')::uuid)
    on conflict(child_id,step_id) do update set passed=private.adventure_progress.passed or excluded.passed,status=case when private.adventure_progress.passed or excluded.passed then 'completed' else 'current' end,last_attempt_id=excluded.last_attempt_id,updated_at=now();
  return result||jsonb_build_object('adventure_passed',passed,'adventure',private.adventure_state(child.id),'question_responses',question_responses);
end $$;

-- Advertise the scoring contract so a newer browser can still use an older server.
create or replace function private.student_adventure_state(p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare child public.child_profiles:=private.resolve_child_session(p_token);
begin
  return private.student_learning_state(p_token)||jsonb_build_object(
    'adventure',private.adventure_state(child.id),
    'rewards',private.student_mission_rewards(p_token),
    'distinct_game_rounds',true);
end $$;

