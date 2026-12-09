-- Add optional comprehension labels without changing any quiz answer key or material version.
update public.learning_materials quiz
set body=jsonb_set(quiz.body,'{meaning_detective}',item->'spec')
from jsonb_array_elements($meaning_detective_data$
[
{"quiz_id":"f28cbf26-7954-55a7-aa63-f8d2950c828b","spec":{"story_id":"f2f3c7ec-7c63-5e8c-9ee9-de1b45217263","story_version":1,"skills":{"b04695a7-6cdc-5165-b5b1-f6624c96721a":"detail"}}},
{"quiz_id":"336edad7-3704-529d-8a2c-ca61784b32bb","spec":{"story_id":"ce2c365e-2253-5f61-b193-1c6255ba0507","story_version":1,"skills":{"46ac6a06-292d-5851-a18f-985d116c178c":"detail","b92a8751-fee1-513e-a407-fb79985aee10":"detail"}}},
{"quiz_id":"92f120e2-790d-5174-b51f-e0e6b858076a","spec":{"story_id":"bca83b23-1e36-5ff8-9fdb-5dec3b86c97f","story_version":1,"skills":{"a855fab2-5cfe-5ea1-a424-53faf5fcef2a":"detail","e1311ab9-2d94-58af-9da9-84464fa2ee3b":"detail"}}},
{"quiz_id":"d3f8e6f7-e4f3-5d86-b1d5-fec7150c997b","spec":{"story_id":"3841c654-2316-5e8b-8733-2120b91bdf24","story_version":1,"skills":{"c6ad6aab-c8bf-5e4a-b14f-2c407b56d56a":"purpose","7a770f3a-748a-5030-817c-55a64afe3edd":"evidence","f0a5512b-c690-55ea-89e7-66832ff3bbef":"inference"}}},
{"quiz_id":"b5166402-d27f-584b-9869-3f9fd4500d8e","spec":{"story_id":"624ecb27-8fbe-5130-b3bd-5fc295464f5a","story_version":1,"skills":{"8b79e9e7-297c-5b9f-b2d9-697469c1219e":"evidence"}}},
{"quiz_id":"66a233ca-c488-5c5c-b7be-54a4ac715d22","spec":{"story_id":"8b434c2c-f9f5-5c2d-baaf-d1f162fee5b7","story_version":1,"skills":{"f6636c21-d22b-5a44-94ef-1d079ed22b43":"inference","367aca55-4769-5df8-9b0b-e38b40feaee1":"evidence"}}}
]
$meaning_detective_data$::jsonb) item
where quiz.id=(item->>'quiz_id')::uuid and quiz.kind='quiz' and quiz.version=1
  and quiz.source_label='LinguaKids grade mission starters · original supplemental practice'
  and not quiz.body ? 'meaning_detective';

alter table public.learning_attempts add column meaning_detective jsonb
  check(meaning_detective is null or jsonb_typeof(meaning_detective)='array');

create function private.score_detective(p_skills jsonb,p_key jsonb,p_answers jsonb) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_agg(jsonb_build_object('skill',skill,'correct',p_answers->>id=p_key->>id) order by id)
  from jsonb_each_text(case when jsonb_typeof(p_skills)='object' then p_skills else '{}'::jsonb end) s(id,skill)
  where skill in ('detail','purpose','evidence','inference') and p_key ? id and p_answers ? id
$$;

revoke all on function private.score_detective(jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;

-- Save comprehension evidence in the original insert so attempts remain append-only.
do $detective$
declare definition text; columns text; values_clause text; patched text;
begin
  definition:=pg_get_functiondef('private.student_complete_material_legacy(text,uuid,integer,uuid,jsonb)'::regprocedure);
  columns:='insert into public.learning_attempts(submission_id,child_id,material_id,material_version,correct_count,total_count,stars)';
  values_clause:='values(p_submission_id,v_child.id,v_m.id,v_m.version,v_correct,v_total,v_stars)';
  if strpos(definition,columns)=0 or strpos(definition,values_clause)=0 then
    raise exception 'Missing append-only quiz attempt insert';
  end if;
  patched:=replace(definition,columns,left(columns,-1)||',meaning_detective)');
  patched:=replace(patched,values_clause,left(values_clause,-1)||
    ',private.score_detective(v_m.body#>''{meaning_detective,skills}'',v_key,p_answers))');
  execute patched;
end $detective$;
