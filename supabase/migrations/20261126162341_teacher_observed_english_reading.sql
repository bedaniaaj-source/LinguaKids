-- Optional teacher-observed evidence on the existing private English assessment record.
-- Observation counts never change the source category or mission credit.
create function private.normalize_english_reading_observation(p_value jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare field record; oral_count integer; comprehension_count integer;
begin
  if jsonb_typeof(p_value) is distinct from 'object'
     or p_value-array['passage','words_attempted','miscues','seconds','comprehension_correct','comprehension_total']<>'{}'::jsonb
     or jsonb_typeof(p_value->'passage') is distinct from 'string'
     or length(btrim(p_value->>'passage')) not between 1 and 120 then
    raise exception 'Enter the passage title or assessment form.' using errcode='22023';
  end if;
  for field in select * from jsonb_each(p_value-'passage') loop
    if jsonb_typeof(field.value)<>'number' or field.value::text!~'^[0-9]{1,4}$' then
      raise exception 'Use whole numbers in the allowed range for observed reading.' using errcode='22023';
    end if;
  end loop;
  select count(*) into oral_count from jsonb_object_keys(p_value) k where k in ('words_attempted','miscues','seconds');
  select count(*) into comprehension_count from jsonb_object_keys(p_value) k where k in ('comprehension_correct','comprehension_total');
  if oral_count not in (0,3) or comprehension_count not in (0,2) or oral_count+comprehension_count=0 then
    raise exception 'Complete all oral reading counts or both comprehension counts.' using errcode='22023';
  end if;
  if (oral_count=3 and ((p_value->>'words_attempted')::int not between 1 and 1000
                        or (p_value->>'seconds')::int not between 1 and 1800
                        or (p_value->>'miscues')::int>(p_value->>'words_attempted')::int))
     or (comprehension_count=2 and ((p_value->>'comprehension_total')::int not between 1 and 20
                        or (p_value->>'comprehension_correct')::int>(p_value->>'comprehension_total')::int)) then
    raise exception 'Use valid reading counts, duration and comprehension totals.' using errcode='22023';
  end if;
  return p_value||jsonb_build_object('passage',btrim(p_value->>'passage'));
end $$;

revoke all on function private.normalize_english_reading_observation(jsonb) from public,anon,authenticated,service_role;

create or replace function private.save_english_assessment(p_child_id uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare child public.child_profiles; body jsonb; previous public.workspace_records; result uuid; schema_version integer:=1;
begin
  if private.current_account_role() is distinct from 'educator' then raise exception 'Active educator required' using errcode='42501';end if;
  select * into child from public.child_profiles where id=p_child_id and adult_id=auth.uid() for update;
  if child.id is null or not private.adventure_can_manage(child.adult_id,child.grade_level) then
    raise exception 'Choose your assigned learner' using errcode='42501';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>6000
    or p_data-array['source_key','source_title','assessment_date','reading_profile','language','notes','observation']<>'{}'::jsonb
    or exists(select 1 from jsonb_each(p_data-'observation') item where jsonb_typeof(item.value)<>'string')
    or coalesce(p_data->>'source_key','')!~'^[a-zA-Z0-9:_-]{1,100}$'
    or length(btrim(coalesce(p_data->>'source_title',''))) not between 3 and 180
    or coalesce(p_data->>'language','')<>'en' or coalesce(p_data->>'assessment_date','')!~'^\d{4}-\d{2}-\d{2}$'
    or coalesce(p_data->>'reading_profile','') not in
      ('Low Emerging Reader','High Emerging Reader','Developing Reader','Transitioning Reader','Reading At Grade Level','Other / teacher review')
    or length(coalesce(p_data->>'notes',''))>1000 then
    raise exception 'Enter the English source assessment, date and reading category' using errcode='22023';
  end if;
  if (p_data->>'assessment_date')::date>(now() at time zone 'Asia/Manila')::date then
    raise exception 'Use the date the assessment was actually taken';
  end if;
  if p_data ? 'observation' then
    p_data:=jsonb_set(p_data,'{observation}',private.normalize_english_reading_observation(p_data->'observation'));
    schema_version:=2;
  end if;
  body:=p_data||jsonb_build_object('child_id',child.id,'grade_level',child.grade_level,'is_demo',child.is_demo,
    'schema_version',schema_version,'recommended_difficulty',private.english_recommendation(p_data->>'reading_profile'),
    'requires_teacher_confirmation',true);
  perform pg_advisory_xact_lock(hashtextextended('english-assessment:'||auth.uid()::text||':'||(body->>'source_key'),0));
  select * into previous from public.workspace_records where owner_id=auth.uid() and kind='english_assessment' and data->>'source_key'=body->>'source_key';
  if found then
    if previous.data<>body then raise exception 'Source already recorded; use a new assessment version' using errcode='23505';end if;
    return previous.id;
  end if;
  insert into public.workspace_records(owner_id,kind,title,status,data)
  values(auth.uid(),'english_assessment',left('English assessment · '||(body->>'source_title'),180),'draft',body) returning id into result;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'english_assessment_recorded','child_profile',child.id,jsonb_build_object('evidence_id',result));
  return result;
end $$;
