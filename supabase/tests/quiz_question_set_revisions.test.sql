-- Synthetic fixtures are rolled back even when an assertion fails.
do $test$
declare
  educator uuid := gen_random_uuid();
  child uuid;
  quiz uuid;
  original public.learning_attempts;
  revised public.learning_attempts;
  snapshot jsonb;
begin
  begin
    insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    values(educator,'quiz-set-fixture@example.invalid',now(),
      '{"name":"Quiz fixture","school_name":"Synthetic School","grade_levels":[1]}'::jsonb);
    insert into public.child_profiles(adult_id,nickname,avatar_key,grade_level,learning_level)
    values(educator,'Quiz student','owl',1,'beginner') returning id into child;
    insert into public.learning_materials(kind,title,grade_level,body,status)
    values('quiz','Quiz set fixture',1,'{"questions":[]}'::jsonb,'published')
    returning id into quiz;

    insert into public.learning_attempts(submission_id,child_id,material_id,material_version,correct_count,total_count,stars,quiz_application_revision)
    values(gen_random_uuid(),child,quiz,1,2,5,1,999) returning * into original;
    update public.learning_materials set body=body||'{"quiz_application_revision":1}'::jsonb where id=quiz;
    insert into public.learning_attempts(submission_id,child_id,material_id,material_version,correct_count,total_count,stars,quiz_application_revision)
    values(gen_random_uuid(),child,quiz,1,4,5,1,0) returning * into revised;
    if original.quiz_application_revision <> 0 or revised.quiz_application_revision <> 1 then
      raise exception 'Revision was not captured from the locked server material.';
    end if;

    perform set_config('request.jwt.claim.sub',educator::text,true);
    perform set_config('request.jwt.claim.role','authenticated',true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',educator,'role','authenticated')::text,true);
    execute 'set local role authenticated';
    snapshot := public.workspace_snapshot();
    execute 'reset role';
    if not (snapshot->'attempts') @> jsonb_build_array(
      jsonb_build_object('id',original.id,'material_version',1,'correct_count',2,'quiz_application_revision',0),
      jsonb_build_object('id',revised.id,'material_version',1,'correct_count',4,'quiz_application_revision',1)
    ) then
      raise exception 'The gradebook snapshot did not preserve both question sets.';
    end if;
    raise sqlstate 'LX004' using message='Question set assertions passed';
  exception when sqlstate 'LX004' then null;
  end;
end $test$;
select 'Quiz scores record the server question set and preserve the prior attempt.' as verification;
