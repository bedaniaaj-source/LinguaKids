-- Keep optional reading and practice available in the library. Only the
-- authored activities for a unit are required to finish its starter mission.
do $migration$
begin
  lock table private.adventure_paths in access exclusive mode;

  create temporary table unused_generated_missions on commit drop as
    with unused_paths as materialized (
      select path.owner_id, path.grade_level, path.definition,
        private.adventure_grade_starter(path.owner_id,path.grade_level) as original
      from private.adventure_paths as path
      where path.revision in (1,2) and path.definition <> '[]'::jsonb
        and not exists (
          select 1 from public.child_profiles as child
          where child.adult_id=path.owner_id and child.grade_level=path.grade_level
            and (
              exists (select 1 from private.adventure_progress where child_id=child.id)
              or exists (select 1 from private.adventure_submissions where child_id=child.id)
              or exists (select 1 from private.adventure_reading_checks where child_id=child.id)
              or exists (select 1 from private.mission_awards where child_id=child.id)
              or exists (select 1 from private.adventure_word_checks where child_id=child.id)
            )
        )
    )
    select owner_id,grade_level,definition
    from unused_paths
    where original <> '[]'::jsonb
      and (definition=original or definition=private.mix_starter_mission_activities(original));

  execute $definition$
    create or replace function private.adventure_grade_starter(p_owner uuid,p_grade integer)
    returns jsonb language sql stable security definer set search_path='' as $starter$
      with available as (
        select id,kind,title,version,body,owner_id,source_label
        from public.learning_materials
        where grade_level=p_grade and (status='published' or owner_id=p_owner and status='classroom')
          and (kind<>'story' or private.adventure_english_story_length(body)>0)
      ), units as (
        select id as story_id,body->>'unit_title' as title,body#>>'{mission_starter,focus}' as focus,
          body#>>'{mission_starter,difficulty}' as difficulty,(body#>>'{mission_starter,position}')::integer as slot,
          (body#>>'{mission_starter,lesson_id}')::uuid as lesson_id,
          (body#>>'{mission_starter,game_id}')::uuid as game_id,
          (body#>>'{mission_starter,quiz_id}')::uuid as quiz_id
        from available
        where kind='story' and owner_id is null and body ? 'mission_starter'
          and source_label='LinguaKids grade mission starters · original supplemental practice'
      ), core as (
        select u.slot,wanted.task_order,m.*
        from units u
        cross join lateral (values
          ('lesson',u.lesson_id,1),('story',u.story_id,2),('game',u.game_id,3),('quiz',u.quiz_id,4)
        ) wanted(kind,id,task_order)
        join available m on m.id=wanted.id and m.kind=wanted.kind
      ), steps as (
        select c.slot,c.task_order,mode.number,
          jsonb_build_object('id',c.id::text||':'||c.version||':'||mode.name,
            'material_id',c.id,'material_version',c.version,'title',c.title,'kind',c.kind)||
            case when c.kind='game' then jsonb_build_object('mode',mode.name) else '{}'::jsonb end as step
        from core c
        cross join lateral unnest(case
          when c.kind<>'game' then array['read']
          when jsonb_array_length(coalesce(c.body->'pairs','[]'))>0 and not exists (
            select 1 from jsonb_array_elements(c.body->'pairs') p
            where length(regexp_replace(coalesce(p->>'en',''),'[^[:alpha:]]','','g')) not between 2 and 16
          ) then array['word-builder','matching']
          else array['matching'] end) with ordinality mode(name,number)
      )
      select case when (select count(*) from core)=24
        and (select array_agg(slot order by slot) from units)=array[1,2,3,4,5,6] then
        jsonb_agg(jsonb_build_object('id','stage-'||u.slot,'title',u.title,'subtitle',u.focus,
          'difficulty',u.difficulty,'steps',(
            select jsonb_agg(s.step order by s.task_order,s.number) from steps s where s.slot=u.slot
          )) order by u.slot) else '[]'::jsonb end
      from units u
    $starter$;
  $definition$;

  with replacements as (
    select owner_id,grade_level,definition,
      private.adventure_grade_starter(owner_id,grade_level) as replacement
    from pg_temp.unused_generated_missions
  )
  update private.adventure_paths as path
  set definition=replacements.replacement,revision=path.revision+1,updated_at=now()
  from replacements
  where path.owner_id=replacements.owner_id and path.grade_level=replacements.grade_level
    and path.definition=replacements.definition
    and replacements.replacement <> '[]'::jsonb and replacements.replacement <> path.definition;
end
$migration$;

create or replace function private.adventure_path(p_owner uuid,p_grade integer) returns private.adventure_paths
language plpgsql security definer set search_path='' as $$
declare result private.adventure_paths; starter jsonb;
begin
  select * into result from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
  if not found then
    starter:=private.adventure_grade_starter(p_owner,p_grade);
    if starter='[]'::jsonb then starter:=private.adventure_default(p_owner,p_grade);end if;
    insert into private.adventure_paths(owner_id,grade_level,definition) values(p_owner,p_grade,starter) on conflict do nothing;
    select * into result from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
  elsif result.revision=1 and result.definition='[]'::jsonb then
    starter:=private.adventure_grade_starter(p_owner,p_grade);
    if starter<>'[]'::jsonb then
      update private.adventure_paths set definition=starter,updated_at=now()
      where owner_id=p_owner and grade_level=p_grade and revision=1 and definition='[]'::jsonb;
      select * into result from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
    end if;
  end if;
  return result;
end $$;

-- Keep all existing validation of selected activities and remove the rule
-- that forced every library item into the saved journey.
do $optional_library$
declare original text; revised text;
begin
  original:=pg_get_functiondef('private.save_adventure(integer,integer,jsonb)'::regprocedure);
  revised:=regexp_replace(original,
    $condition$[^\r\n]*raise exception 'Include every available grade material in the adventure\. Add any newly published material before saving\.';end if;$condition$,
    '');
  if revised=original then raise exception 'Cannot update save_adventure optional library rule';end if;
  revised:=replace(replace(revised,'represented uuid[]:=''{}''; ',''),'represented:=array_append(represented,material.id);','');
  execute revised;
end
$optional_library$;
