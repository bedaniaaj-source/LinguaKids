begin;
do $test$
declare
  previous_id uuid := gen_random_uuid();
  replacement_id uuid := gen_random_uuid();
  admin_id uuid := gen_random_uuid();
  learner uuid := gen_random_uuid();
  session_token text;
  material uuid;
  attempt uuid := gen_random_uuid();
  moved integer;
begin
  insert into private.initial_administrator_invitation(email,expires_at)
    values('adviser-admin@example.invalid',now()+interval '1 hour');
  insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
    (admin_id,'adviser-admin@example.invalid',now(),'{"name":"Fixture admin","school_name":"Fixture","grade_levels":[1]}'),
    (previous_id,'adviser-old@example.invalid',now(),'{"name":"Old adviser","school_name":"Fixture","grade_levels":[1]}'),
    (replacement_id,'adviser-new@example.invalid',now(),'{"name":"New adviser","school_name":"Fixture","grade_levels":[1]}');
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.claim_initial_administrator();
  insert into public.child_profiles(id,adult_id,nickname,avatar_key,grade_level,learning_level)
    values(learner,previous_id,'Fixture learner','owl',1,'beginner');
  select id into material from public.learning_materials where grade_level=1 and kind='quiz' limit 1;
  insert into public.learning_attempts(id,submission_id,child_id,material_id,material_version,correct_count,total_count,stars)
    values(attempt,gen_random_uuid(),learner,material,1,4,5,2);
  insert into public.workspace_records(owner_id,kind,title,data)
    values(previous_id,'plan','Fixture child record',jsonb_build_object('child_id',learner));
  insert into private.adventure_paths(owner_id,grade_level,revision,definition)
    values(previous_id,1,7,'[]');
  insert into private.mission_awards(child_id,mission_id,grade_level,title,difficulty,definition_revision,evidence_step_ids,awarded_at)
    values(learner,'fixture-mission',1,'Fixture mission','beginner',7,'["fixture-step"]',now());
  perform set_config('request.jwt.claim.sub',previous_id::text,true);
  session_token := public.open_child_session(learner)->>'token';
  execute 'set local role authenticated';
  begin
    perform public.admin_set_grade_adviser(1::smallint,previous_id,replacement_id,'Unauthorized');
    raise exception 'Educator was allowed to replace adviser';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  moved := public.admin_set_grade_adviser(1::smallint,null,previous_id,'Initial assignment');
  moved := public.admin_set_grade_adviser(1::smallint,previous_id,replacement_id,'New school adviser');
  if moved<>1 or not exists(select from jsonb_array_elements(public.admin_grade_roster()) r
      where r->>'adviser_id'=replacement_id::text and r->>'owned_attempt_count'='1') then
    raise exception 'Grade roster did not reflect the transfer';
  end if;
  execute 'reset role';
  if not exists(select from public.child_profiles where id=learner and adult_id=replacement_id)
     or not exists(select from public.learning_attempts where id=attempt and child_id=learner)
     or not exists(select from public.workspace_records where owner_id=replacement_id and data->>'child_id'=learner::text)
     or not exists(select from private.adventure_paths where owner_id=replacement_id and grade_level=1 and revision=7)
     or not exists(select from private.mission_awards where child_id=learner and mission_id='fixture-mission')
     or exists(select from private.child_learning_sessions where child_id=learner and revoked_at is null) then
    raise exception 'Transfer lost history or left a student session open';
  end if;
  perform set_config('request.jwt.claim.sub',previous_id::text,true);
  execute 'set local role authenticated';
  begin
    perform public.open_child_session(learner);
    raise exception 'Previous adviser retained access';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',replacement_id::text,true);
  if public.open_child_session(learner)->>'token' is null then
    raise exception 'New adviser cannot open the learner';
  end if;
end $test$;
rollback;
