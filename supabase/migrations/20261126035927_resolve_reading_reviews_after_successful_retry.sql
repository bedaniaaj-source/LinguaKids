-- Show a reading review only while an attempted part still needs review.
-- This changes display status without granting story completion or changing stored evidence.
CREATE OR REPLACE FUNCTION private.adventure_state(p_child uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare child public.child_profiles; path private.adventure_paths; stage jsonb; step jsonb; stages jsonb:='[]'; steps jsonb;
  progress private.adventure_progress; attempt public.learning_attempts; first_step text; stage_done integer; blocked boolean:=false; stage_blocked boolean;
  checks integer; unresolved_checks integer; total_checks integer; page jsonb;
  placement private.adventure_placements; position integer:=0; chosen integer:=1; maximum integer; started boolean; stale boolean:=false;
begin
  select * into strict child from public.child_profiles where id=p_child;
  path:=private.adventure_path(child.adult_id,child.grade_level);
  select * into placement from private.adventure_placements where child_id=p_child;
  started:=exists(select 1 from private.adventure_submissions where child_id=p_child);
  if placement.child_id is not null then
    select ordinal::integer into chosen from jsonb_array_elements(path.definition) with ordinality s(value,ordinal) where value->>'id'=placement.selected_stage_id;
    select ordinal::integer into maximum from jsonb_array_elements(path.definition) with ordinality s(value,ordinal) where value->>'id'=placement.approved_stage_id;
    stale:=placement.path_revision<>path.revision or chosen is null or maximum is null;
    if stale then blocked:=true;end if;
  end if;
  for stage in select value from jsonb_array_elements(path.definition) loop
    position:=position+1;
    stage:=stage||jsonb_build_object('difficulty',coalesce(stage->>'difficulty',private.mission_difficulty(position,jsonb_array_length(path.definition))));
    if not stale and position<chosen then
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
  return jsonb_build_object('revision',path.revision,'stages',stages,'current_step_id',first_step,'quiz_pass_percent',80,'placement',case when placement.child_id is null then null else jsonb_build_object('approved_stage_id',placement.approved_stage_id,'selected_stage_id',placement.selected_stage_id,'can_choose_start',not started and not stale,'requires_review',stale,'maximum_start_index',maximum-1) end);
end $function$
;
