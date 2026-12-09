create function private.mix_starter_mission_activities(p_definition jsonb)
returns jsonb
language sql immutable set search_path='' as $$
  select coalesce(jsonb_agg(
    stages.stage || jsonb_build_object('steps', coalesce((
      select jsonb_agg(step order by (lane = 5), position_in_lane, lane)
      from (
        select step, lane, row_number() over (partition by lane order by ordinal) as position_in_lane
        from (
          select step, ordinal, case
            when step->>'kind' in ('lesson', 'dictionary', 'vocabulary') then 1
            when step->>'kind' = 'story' then 3
            when step->>'kind' = 'quiz' then 5
            when step->>'kind' = 'game' and step->>'mode' = 'word-builder' then 4
            else 2
          end as lane
          from jsonb_array_elements(stages.stage->'steps') with ordinality as activities(step, ordinal)
        ) as lanes
      ) as sequence
    ), '[]'::jsonb)) order by stages.ordinal
  ), '[]'::jsonb)
  from jsonb_array_elements(p_definition) with ordinality as stages(stage, ordinal);
$$;

revoke all on function private.mix_starter_mission_activities(jsonb) from public, anon, authenticated, service_role;

create or replace function private.adventure_path(p_owner uuid,p_grade integer) returns private.adventure_paths
language plpgsql security definer set search_path='' as $$
declare result private.adventure_paths; starter jsonb;
begin
  select * into result from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
  if not found then
    starter:=private.adventure_grade_starter(p_owner,p_grade);
    if starter='[]'::jsonb then
      starter:=private.adventure_default(p_owner,p_grade);
    else
      starter:=private.mix_starter_mission_activities(starter);
    end if;
    insert into private.adventure_paths(owner_id,grade_level,definition) values(p_owner,p_grade,starter) on conflict do nothing;
    select * into result from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
  elsif result.revision=1 and result.definition='[]'::jsonb then
    starter:=private.adventure_grade_starter(p_owner,p_grade);
    if starter<>'[]'::jsonb then
      update private.adventure_paths
      set definition=private.mix_starter_mission_activities(starter),updated_at=now()
      where owner_id=p_owner and grade_level=p_grade and revision=1 and definition='[]'::jsonb;
      select * into result from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
    end if;
  end if;
  return result;
end $$;

do $upgrade_unused_starters$
begin
  -- Wait for guided activity transactions that have already loaded the path.
  lock table private.adventure_paths in access exclusive mode;

  with unused_paths as materialized (
    select path.owner_id, path.grade_level, path.definition,
      private.adventure_grade_starter(path.owner_id, path.grade_level) as original_definition
    from private.adventure_paths as path
    where path.revision = 1 and path.definition <> '[]'::jsonb
      and not exists (
        select 1 from public.child_profiles as child
        where child.adult_id = path.owner_id and child.grade_level = path.grade_level
          and (
            exists (select 1 from private.adventure_submissions where child_id = child.id)
            or exists (select 1 from private.adventure_progress where child_id = child.id)
            or exists (select 1 from private.adventure_reading_checks where child_id = child.id)
          )
      )
  ), reordered as materialized (
    select owner_id, grade_level, definition,
      private.mix_starter_mission_activities(definition) as new_definition
    from unused_paths
    where definition = original_definition
  )
  update private.adventure_paths as path
  set definition = reordered.new_definition, revision = 2, updated_at = now()
  from reordered
  where path.owner_id = reordered.owner_id and path.grade_level = reordered.grade_level
    and reordered.new_definition <> reordered.definition;
end $upgrade_unused_starters$;
