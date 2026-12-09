-- School policy is determined by the classroom owner, never by pupil input.
create function private.is_manihala_teacher(p_profile public.profiles)
returns boolean
language sql stable set search_path='' as $$
  select coalesce(p_profile.role='educator' and p_profile.account_kind='teacher' and (
    p_profile.deped_school_id='110361' or (
      nullif(p_profile.deped_school_id,'') is null and
      lower(btrim(coalesce(nullif(p_profile.school_name,''), p_profile.school,''))) in
        ('manihala elementary school','manihala,bansud,oriental,mindoro')
    )
  ),false)
$$;
revoke all on function private.is_manihala_teacher(public.profiles) from public, anon, authenticated;

create function private.manihala_first_attempt(p_child public.child_profiles)
returns boolean
language sql stable set search_path='' as $$
  select not p_child.is_demo and exists (
    select 1 from public.profiles p where p.id=p_child.adult_id and private.is_manihala_teacher(p)
  )
$$;
revoke all on function private.manihala_first_attempt(public.child_profiles) from public, anon, authenticated;

-- Source levels can be imported before the school confirms account and roster links.
create table private.manihala_reading_roster (
  id uuid primary key default gen_random_uuid(),
  pupil_key text not null,
  pupil_name text not null check (length(btrim(pupil_name)) between 1 and 220),
  grade_level smallint not null check (grade_level between 1 and 6),
  source_key text not null unique,
  source_title text not null,
  language text check (language in ('en','fil')),
  reading_profile text not null,
  child_id uuid references public.child_profiles(id) on delete set null,
  imported_at timestamptz not null default now()
);
alter table private.manihala_reading_roster enable row level security;
revoke all on table private.manihala_reading_roster from public, anon, authenticated;
create index manihala_reading_roster_child_idx on private.manihala_reading_roster(child_id)
  where child_id is not null;



CREATE OR REPLACE FUNCTION private.adventure_state(p_child uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare child public.child_profiles; path private.adventure_paths; stage jsonb; step jsonb; stages jsonb:='[]'; steps jsonb;
  progress private.adventure_progress; attempt public.learning_attempts; first_step text; stage_done integer; blocked boolean:=false; stage_blocked boolean;
  checks integer; unresolved_checks integer; total_checks integer; page jsonb;
  placement private.adventure_placements; position integer:=0; chosen integer:=1; started boolean; tutorial private.adventure_tutorials; tutorial_status text; first_attempt boolean;
begin
  select * into strict child from public.child_profiles where id=p_child;
  first_attempt:=private.manihala_first_attempt(child);
  path:=private.adventure_path(child.adult_id,child.grade_level);
  started:=exists(select 1 from private.adventure_submissions where child_id=p_child);
  select * into tutorial from private.adventure_tutorials where child_id=p_child;
  tutorial_status:=case
    when tutorial.child_id is not null then 'complete'
    when started then 'optional'
    else 'required' end;
  -- Preserve the assigned sequence for learners who already submitted guided work.
  if started and coalesce(tutorial.preserve_placement,true) then
    select * into placement from private.adventure_placements where child_id=p_child;
    select ordinal::integer into chosen from jsonb_array_elements(path.definition) with ordinality s(value,ordinal)
      where value->>'id'=placement.selected_stage_id;
    chosen:=coalesce(chosen,1);
  end if;
  for stage in select value from jsonb_array_elements(path.definition) loop
    position:=position+1;
    stage:=stage||jsonb_build_object('difficulty',coalesce(stage->>'difficulty',private.mission_difficulty(position,jsonb_array_length(path.definition))));
    if position<chosen then
      select jsonb_agg(value||jsonb_build_object('status','not-assigned','score',null)) into steps from jsonb_array_elements(stage->'steps');
      stages:=stages||jsonb_build_array(stage||jsonb_build_object('steps',steps,'completed',0,'total',0,'status','not-assigned'));
      continue;
    end if;
    steps:='[]';stage_done:=0;stage_blocked:=blocked;
    for step in select value from jsonb_array_elements(stage->'steps') loop
      select * into progress from private.adventure_progress where child_id=p_child and step_id=step->>'id';
      select * into attempt from public.learning_attempts where id=progress.last_attempt_id;
      total_checks:=0;checks:=0;unresolved_checks:=0;
      if step->>'kind'='story' then
        for page in select value from public.learning_materials m cross join lateral jsonb_array_elements(coalesce(m.body->'pages',jsonb_build_array(m.body))) where m.id=(step->>'material_id')::uuid loop
          total_checks:=total_checks+jsonb_array_length(private.adventure_parts(page->>'english'));
        end loop;
        select count(*) filter (where passed),count(*) filter (where not passed)
          into checks,unresolved_checks
          from private.adventure_reading_checks where child_id=p_child and step_id=step->>'id';
      end if;
      step:=step||jsonb_build_object('status',case when progress.passed then 'completed' when blocked then 'locked'
        when step->>'kind'='story' and progress.status='needs_review'
             and checks>0 and unresolved_checks=0 then 'current'
        else coalesce(progress.status,'current') end,
        'score',case when attempt.id is not null then jsonb_build_object('correct',attempt.correct_count,'total',attempt.total_count) end,
        'reading_checked',checks,'reading_total',total_checks,'teacher_approved',progress.teacher_approved_by is not null);
      if progress.passed then stage_done:=stage_done+1;
      elsif not blocked then first_step:=step->>'id';blocked:=true;
      end if;
      steps:=steps||jsonb_build_array(step);
    end loop;
    stages:=stages||jsonb_build_array(stage||jsonb_build_object('steps',steps,'completed',stage_done,'total',jsonb_array_length(steps),'status',case when stage_done=jsonb_array_length(steps) and stage_done>0 then 'completed' when stage_blocked then 'locked' else 'active' end));
  end loop;
  return jsonb_build_object('revision',path.revision,'stages',stages,'current_step_id',first_step,
    'quiz_pass_percent',case when first_attempt then 0 else 80 end,
    'replay_completed',not first_attempt,'tutorial_status',tutorial_status,'legacy_start_preserved',chosen>1,'placement',null);
end $function$
;

CREATE OR REPLACE FUNCTION private.student_adventure_complete(p_token text, p_step_id text, p_revision integer, p_submission_id uuid, p_answers jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if jsonb_typeof(p_answers) is distinct from 'object' then
      raise exception 'Answer every quiz question before submitting.';
    end if;
    if (select count(*) from jsonb_object_keys(p_answers))<>jsonb_array_length(material.body->'questions') or exists(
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
  passed:=material.kind<>'quiz' or (
    (result->>'correct_count') is not null and (result->>'total_count')::int > 0 and
    (private.manihala_first_attempt(child) or
      (result->>'correct_count')::int*100 >= (result->>'total_count')::int*80)
  );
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
end $function$
;

CREATE OR REPLACE FUNCTION private.workspace_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb; admin boolean:=private.is_active_administrator();
begin
  if private.current_account_role() is null then raise exception 'Active adult account required' using errcode='42501';end if;
  result:=private.workspace_snapshot_core();
  result:=result||jsonb_build_object(
    'favorites',coalesce((select jsonb_agg(material_id) from public.material_favorites where educator_id=auth.uid()),'[]'::jsonb),
    'reviews',coalesce((select jsonb_agg(to_jsonb(r) order by reviewed_at desc) from public.learning_material_reviews r
      join public.learning_materials m on m.id=r.material_id where admin or m.owner_id=auth.uid()),'[]'::jsonb),
    'model_evaluations',case when admin then coalesce((select jsonb_agg(to_jsonb(e)) from public.model_evaluations e),'[]'::jsonb) else '[]'::jsonb end,
    'model_activations',case when admin then coalesce((select jsonb_agg(to_jsonb(a) order by activated_at desc) from public.model_activations a),'[]'::jsonb) else '[]'::jsonb end);
  if admin then result:=jsonb_set(result,'{educators}',coalesce((select jsonb_agg(jsonb_build_object(
    'id',id,'name',name,'email',email,'role',role,'status',status,'grade_levels',grade_levels,'account_kind',account_kind,'teacher_approved_at',teacher_approved_at,'created_at',created_at))
    from public.profiles where role<>'parent' and exists (select 1 from auth.users u where u.id=profiles.id and u.deleted_at is null)),'[]'::jsonb));end if;
  if admin then
    result:=result||jsonb_build_object('materials',coalesce((select jsonb_agg(m) from jsonb_array_elements(result->'materials') m
      where m->>'source_label' is distinct from 'LinguaKids home missions'),'[]'::jsonb),
      'demo_students_hidden',(select count(*) from public.child_profiles where is_demo),
      'children',coalesce((select jsonb_agg(c) from jsonb_array_elements(result->'children') c join public.profiles owner on owner.id=(c->>'adult_id')::uuid where not coalesce((c->>'is_demo')::boolean,false) and owner.role<>'parent'),'[]'::jsonb),
      'attempts',coalesce((select jsonb_agg(a) from jsonb_array_elements(result->'attempts') a join public.child_profiles c on c.id=(a->>'child_id')::uuid join public.profiles owner on owner.id=c.adult_id where not c.is_demo and owner.role<>'parent'),'[]'::jsonb),
      'records',coalesce((select jsonb_agg(r) from jsonb_array_elements(result->'records') r join public.profiles p on p.id=(r->>'owner_id')::uuid where p.account_kind='teacher'),'[]'::jsonb));
  end if;
  -- Extend only the already authorized children and attempts from the snapshot.
  result:=jsonb_set(result,'{attempts}',coalesce((
    select jsonb_agg(case when s.submission_id is null then a.entry else
      a.entry||jsonb_build_object('adventure_step_id',s.step_id,'stage_id',s.stage_id) end order by a.position)
    from jsonb_array_elements(result->'attempts') with ordinality a(entry,position)
    left join private.adventure_submissions s on s.submission_id=(a.entry->>'submission_id')::uuid
      and s.child_id=(a.entry->>'child_id')::uuid
  ),'[]'::jsonb));
  result:=jsonb_set(result,'{records}',(result->'records')||coalesce((
    select jsonb_agg(jsonb_build_object('id',r.id,'kind','school_reading_profile','title',r.source_title,
      'owner_id',c.entry->>'adult_id','status','published','data',jsonb_build_object(
        'child_id',r.child_id,'grade_level',r.grade_level,'source_key',r.source_key,'source_title',r.source_title,
        'language',r.language,'reading_profile',r.reading_profile)))
    from jsonb_array_elements(result->'children') c(entry)
    join private.manihala_reading_roster r on r.child_id=(c.entry->>'id')::uuid
      and r.grade_level=(c.entry->>'grade_level')::smallint
    join public.profiles p on p.id=(c.entry->>'adult_id')::uuid
    where private.is_manihala_teacher(p)
  ),'[]'::jsonb));
  if admin then
    result:=result||jsonb_build_object('manihala_reading_roster',coalesce((
      select jsonb_agg(jsonb_build_object('id',r.id,'pupil_key',r.pupil_key,'name',r.pupil_name,
        'grade_level',r.grade_level,'reading_profile',r.reading_profile,'language',r.language,
        'source_title',r.source_title,'child_id',case when c.id is not null and private.is_manihala_teacher(p) then r.child_id end)
        order by r.grade_level,r.pupil_name,r.language)
      from private.manihala_reading_roster r
      left join public.child_profiles c on c.id=r.child_id and c.grade_level=r.grade_level and c.active and not c.is_demo
      left join public.profiles p on p.id=c.adult_id
    ),'[]'::jsonb));
  end if;
  return result;
end $function$
;

-- Credit an already-graded school submission without changing its recorded score.
update private.adventure_progress progress
set status='completed', passed=true, updated_at=now()
from public.child_profiles child, public.learning_attempts attempt
where progress.child_id=child.id and attempt.id=progress.last_attempt_id
  and attempt.child_id=child.id and attempt.activity_kind='quiz'
  and attempt.correct_count is not null and attempt.total_count > 0
  and not progress.passed and private.manihala_first_attempt(child);
