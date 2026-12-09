create table private.adventure_tutorials (
  child_id uuid primary key references public.child_profiles(id) on delete cascade,
  completed_at timestamptz not null default now(),
  preserve_placement boolean not null
);
alter table private.adventure_tutorials enable row level security;
revoke all on private.adventure_tutorials from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.adventure_state(p_child uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare child public.child_profiles; path private.adventure_paths; stage jsonb; step jsonb; stages jsonb:='[]'; steps jsonb;
  progress private.adventure_progress; attempt public.learning_attempts; first_step text; stage_done integer; blocked boolean:=false; stage_blocked boolean;
  checks integer; unresolved_checks integer; total_checks integer; page jsonb;
  placement private.adventure_placements; position integer:=0; chosen integer:=1; started boolean; tutorial private.adventure_tutorials; tutorial_status text;
begin
  select * into strict child from public.child_profiles where id=p_child;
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
    'quiz_pass_percent',80,'tutorial_status',tutorial_status,'legacy_start_preserved',chosen>1,'placement',null);
end $function$;

create or replace function private.adventure_current_step(p_child uuid,p_step text,p_revision integer default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare state jsonb:=private.adventure_state(p_child); step jsonb;
begin
  if state->>'tutorial_status'='required' then
    raise exception 'Finish the tutorial before starting a classroom activity.' using errcode='42501';
  end if;
  if p_revision is not null and (state->>'revision')::int<>p_revision then raise exception 'Your teacher updated the adventure. Reopen the map before continuing.';end if;
  if state->>'current_step_id' is distinct from p_step then raise exception 'Finish the current adventure activity first.' using errcode='42501';end if;
  select item into step from jsonb_array_elements(state->'stages') s cross join lateral jsonb_array_elements(s->'steps') item where item->>'id'=p_step;
  if step is null then raise exception 'Adventure activity unavailable';end if;
  return step;
end $$;

-- The learner capability token is the same one required for ordinary guided work.
create function private.student_complete_tutorial(p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare child public.child_profiles:=private.resolve_child_session(p_token);
begin
  insert into private.adventure_tutorials(child_id,preserve_placement)
    values(child.id,exists(select 1 from private.adventure_submissions where child_id=child.id))
    on conflict do nothing;
  return private.adventure_state(child.id);
end $$;

create function public.student_complete_tutorial(p_token text) returns jsonb
language sql security invoker set search_path='' as $$ select private.student_complete_tutorial(p_token) $$;

revoke all on function private.student_complete_tutorial(text),public.student_complete_tutorial(text) from public;
grant execute on function private.student_complete_tutorial(text),public.student_complete_tutorial(text) to anon,authenticated;

-- Retain the legacy records and read endpoint for existing offline packages.
create or replace function private.student_choose_adventure_start(p_token text,p_stage_id text,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform private.resolve_child_session(p_token);
  raise exception 'New learners start with the tutorial.' using errcode='42501';
end $$;

create or replace function private.confirm_adventure_placement(p_child_id uuid,p_evidence_id uuid,p_stage_id text,p_revision integer,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  raise exception 'New learners start with the tutorial. English assessments are saved in the learner record.' using errcode='42501';
end $$;

-- Keep only the historical start identity that is still used by a learner.
do $patch$
declare definition text; anchor text:='    and (not(p.approved_stage_id=any(stage_ids)) or not(p.selected_stage_id=any(stage_ids))))';
begin
  definition:=pg_get_functiondef('private.save_adventure(integer,integer,jsonb)'::regprocedure);
  if strpos(definition,anchor)=0 then raise exception 'Unexpected save_adventure placement guard';end if;
  execute replace(definition,anchor,$guard$
    and not exists(select 1 from private.adventure_tutorials t where t.child_id=c.id and not t.preserve_placement)
    and not(p.selected_stage_id=any(stage_ids)))
$guard$);
end $patch$;

notify pgrst,'reload schema';
