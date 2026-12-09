-- A teacher can record independent oral reading and comprehension evidence in their own class.
begin;
do $test$
declare owner_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid(); learner uuid;
  entry uuid; body jsonb; assessment jsonb; invalid jsonb; rejected boolean;
begin
  if current_database() not like 'linguakids_self_registration_release_%'
    then raise exception 'Use the isolated synthetic test database';end if;
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
    (owner_id,'observation-one@fixture.invalid',now(),'{"name":"First test teacher","school_name":"Synthetic School","grade_levels":[1]}'),
    (other_id,'observation-two@fixture.invalid',now(),'{"name":"Second test teacher","school_name":"Synthetic School","grade_levels":[1]}');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  learner:=public.save_child_profile(null,'{"nickname":"Practice learner","avatar_key":"owl","grade_level":1,"learning_level":"beginner"}');
  body:='{"source_key":"english:demo","source_title":"Fictional English assessment","assessment_date":"2026-01-01","reading_profile":"Developing Reader","language":"en"}';
  assessment:=body||'{"observation":{"passage":" Story A ","words_attempted":40,"miscues":4,"seconds":60,"comprehension_correct":0,"comprehension_total":5}}';
  entry:=public.save_english_assessment(learner,assessment);
  if public.save_english_assessment(learner,assessment)<>entry then raise exception 'Duplicate observation';end if;
  if not exists(select 1 from public.workspace_records where id=entry and data->>'schema_version'='2'
      and data->>'recommended_difficulty'='intermediate' and data#>>'{observation,passage}'='Story A'
      and data#>>'{observation,comprehension_correct}'='0') then raise exception 'Observation failed to persist';end if;
  perform public.save_english_assessment(learner,body||'{"source_key":"english:legacy"}');
  for invalid in select value from jsonb_array_elements('[
    {"passage":"Form","words_attempted":3,"miscues":4,"seconds":30},
    {"passage":"Form","comprehension_correct":0,"comprehension_total":0},
    {"passage":"Form","words_attempted":40,"seconds":30},
    {"passage":"Form","comprehension_correct":true,"comprehension_total":5},
    {"passage":"Form","comprehension_correct":0,"comprehension_total":5,"accuracy":100}
  ]') loop
    rejected:=false;
    begin
      perform public.save_english_assessment(learner,body||jsonb_build_object('source_key','english:invalid','observation',invalid));
    exception when invalid_parameter_value then rejected:=true;end;
    if not rejected then raise exception 'Rejected fields check failed';end if;
  end loop;
  if (public.educator_placement(learner)->'placement')<>'null'::jsonb
      or exists(select 1 from public.learning_attempts where child_id=learner)
    then raise exception 'An observation granted credit or changed placement';end if;
  perform set_config('request.jwt.claim.sub',other_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',other_id,'role','authenticated')::text,true);
  if exists(select 1 from public.workspace_records where id=entry) then raise exception 'Other teacher saw the assessment';end if;
  rejected:=false;
  begin perform public.save_english_assessment(learner,assessment);
  exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'Other teacher could write assessment';end if;
end $test$;
rollback;
