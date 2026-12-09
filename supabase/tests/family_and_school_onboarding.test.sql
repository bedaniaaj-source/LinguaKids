begin;
do $$
declare
  parent_id uuid:=gen_random_uuid();
  teacher_id uuid:=gen_random_uuid();
  independent_teacher_id uuid:=gen_random_uuid();
  google_id uuid:=gen_random_uuid();
  admin_id uuid:=gen_random_uuid();
  snapshot jsonb;
  opened jsonb;
  reopened jsonb;
  learning jsonb;
  state jsonb;
  mission jsonb;
  task jsonb;
  answers jsonb;
  receipt jsonb;
  material public.learning_materials;
  school_material uuid;
  submission uuid;
  counter integer;
begin
  if (select count(*) from private.elementary_school_directory) <> 547 then
    raise exception 'Unexpected DepEd directory size';
  end if;
  insert into private.initial_administrator_invitation(email,expires_at)
    values('admin-enrollment@fixture.invalid',now()+interval '1 hour');
  insert into auth.users(id,email,email_confirmed_at,encrypted_password,raw_app_meta_data,raw_user_meta_data)
  values
    (parent_id,'parent-enrollment@fixture.invalid',null,'fixture-hash','{"provider":"email"}',
      '{"name":"Fixture Parent","signup_role":"parent","grade_levels":[6],"student_name":"  Lea   Santos  "}'),
    (teacher_id,'teacher-enrollment@fixture.invalid',now(),'fixture-hash','{"provider":"email"}',
      '{"name":"Fixture Teacher","signup_role":"educator","deped_school_id":"110361","grade_levels":[6]}'),
    (independent_teacher_id,'school-free-teacher@fixture.invalid',now(),'fixture-hash','{"provider":"email"}',
      '{"name":"School-free Educator","signup_role":"educator","grade_levels":[2]}'),
    (admin_id,'admin-enrollment@fixture.invalid',now(),'fixture-hash','{"provider":"email"}',
      '{"name":"Fixture Admin","grade_levels":[6]}');

  begin
    insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
    values(google_id,'google-new@fixture.invalid',now(),'{"provider":"google"}');
    raise exception 'A new Google sign-in created an Auth account';
  exception when insufficient_privilege then null;
  end;
  -- Simulate an unregistered Google user left over from the old onboarding flow.
  perform set_config('session_replication_role','replica',true);
  insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data)
  values(google_id,'google-existing@fixture.invalid',now(),'{"provider":"google"}');
  perform set_config('session_replication_role','origin',true);
  if not exists(select from public.profiles where id=teacher_id and deped_school_id='110361') then
    raise exception 'An older signup client lost its valid school';
  end if;
  if not exists(select from public.profiles where id=independent_teacher_id and role='educator'
      and registered_grade=2 and school_name is null and deped_school_id is null)
     or not exists(select from public.educator_preferences where educator_id=independent_teacher_id) then
    raise exception 'Email educator signup without a school did not create the expected profile';
  end if;
  if not exists(select from public.profiles where id=parent_id and role='parent'
      and registered_grade=6 and school_name is null and deped_school_id is null) then
    raise exception 'Parent signup without a school did not create the expected profile';
  end if;
  begin
    insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data)
    values(gen_random_uuid(),'unknown-school@fixture.invalid','{"provider":"email"}',
      '{"name":"Fixture","signup_role":"parent","deped_school_id":"000000","grade_levels":[6]}');
    raise exception 'Unknown school was accepted';
  exception when invalid_parameter_value then null;
  end;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub',parent_id::text,true);
  if exists(select from public.profiles where id=teacher_id) then
    raise exception 'Parent read an educator profile';
  end if;
  begin
    perform public.open_parent_learning_session();
    raise exception 'Unverified parent received a session';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  update auth.users set email_confirmed_at=now() where id=parent_id;
  execute 'set local role authenticated';
  if public.current_account_role() is not null then
    raise exception 'Parent gained classroom permissions';
  end if;
  begin
    perform public.save_child_profile(null,'{"nickname":"Other learner","grade_level":6}'::jsonb);
    raise exception 'Parent gained classroom profile management';
  exception when insufficient_privilege then null;
  end;
  opened:=public.open_parent_learning_session();
  reopened:=public.open_parent_learning_session();
  if (opened#>>'{child,grade_level}')::int <> 6 or
     opened#>>'{child,nickname}' is distinct from 'Lea Santos' or
     opened#>>'{child,id}' is distinct from reopened#>>'{child,id}' then
    raise exception 'Family grade or retained learner identity failed';
  end if;
  execute 'reset role';
  select id into school_material from public.learning_materials where grade_level=6 and status='published' limit 1;
  select last_number into counter from private.quiz_number_counters where grade_level=6;
  insert into private.adventure_paths(owner_id,grade_level,revision,definition)
    values(parent_id,6,4,'[{"id":"old-school-stage","title":"Previously shared school material","steps":[]}]');
  execute 'set local role authenticated';
  learning:=public.student_adventure_state(opened->>'token');
  if learning->'home_curriculum' is distinct from 'true'::jsonb
    or jsonb_array_length(learning#>'{adventure,stages}')<>6
    or jsonb_array_length(learning->'materials')<>24
    or (learning#>>'{adventure,revision}')::int<>5
    or exists(select from jsonb_array_elements(learning->'materials') m
      where m->>'source_label'<>'LinguaKids home missions' or (m->>'grade_level')::int<>6
        or m->'body'::text is null or (m->'body')::text like '%correct_option_id%')
    or learning->'rewards' ? 'leaderboard'
    or exists(select from public.learning_materials where id=school_material) then
    raise exception 'Family session did not isolate its grade-specific content';
  end if;
  begin
    perform public.student_complete_material(opened->>'token',school_material,1,gen_random_uuid(),'{}');
    raise exception 'A home learner completed classroom material';
  exception when insufficient_privilege then null;
  end;
  state:=public.student_complete_tutorial(opened->>'token');
  mission:=state#>'{stages,0}';
  for task in select value from jsonb_array_elements(mission->'steps') loop
    execute 'reset role';
    select * into material from public.learning_materials where id=(task->>'material_id')::uuid;
    answers:='{}'::jsonb;
    if material.kind='story' then answers:='{"_visited_pages":[0,1]}'::jsonb;
    elsif material.kind='quiz' then select k.answers into answers from private.material_answers k where k.material_id=material.id;
    elsif material.kind='game' then
      select jsonb_object_agg(pair->>'en',pair->>'fil') into answers
      from jsonb_array_elements(private.mission_game_pairs(material.body->'pairs',mission->'steps',task)) pair;
    end if;
    execute 'set local role authenticated';
    submission:=gen_random_uuid();
    receipt:=public.student_adventure_complete(opened->>'token',task->>'id',5,submission,answers);
    if receipt->'adventure_passed' is distinct from 'true'::jsonb then
      raise exception 'Home step % did not save',task->>'id';
    end if;
    if (public.student_adventure_complete(opened->>'token',task->>'id',5,submission,answers))->>'id'
      is distinct from receipt->>'id' then raise exception 'Retry duplicated a home result';end if;
  end loop;
  learning:=public.student_adventure_state(reopened->>'token');
  if jsonb_array_length(learning->'attempts')<>5 or (learning#>>'{rewards,earned_count}')::int<>1
    or (learning#>>'{adventure,stages,1,status}')<>'active' then
    raise exception 'Home progress, medal or next mission failed to persist';
  end if;
  execute 'reset role';
  if (select last_number from private.quiz_number_counters where grade_level=6) is distinct from counter then
    raise exception 'Home quizzes consumed classroom quiz numbers';
  end if;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.claim_initial_administrator();
  snapshot:=public.workspace_snapshot();
  if exists(select 1 from jsonb_array_elements(snapshot->'children') c where c->>'id'=opened#>>'{child,id}') then
    raise exception 'A family profile appeared in a school report';
  end if;
  if exists(select from jsonb_array_elements(snapshot->'attempts') a where a->>'child_id'=opened#>>'{child,id}')
    or exists(select from jsonb_array_elements(snapshot->'materials') m where m->>'source_label'='LinguaKids home missions') then
    raise exception 'Home results or materials appeared in a school report';
  end if;
  if exists(select from public.child_profiles where id=(opened#>>'{child,id}')::uuid)
    or exists(select from public.learning_attempts where child_id=(opened#>>'{child,id}')::uuid)
    or exists(select from public.audit_logs where actor_id=parent_id and action='student_material_completed') then
    raise exception 'Home learning records can be read from the classroom';
  end if;
  begin
    perform public.open_child_session((opened#>>'{child,id}')::uuid);
    raise exception 'School administrator opened a family learning session';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  if public.current_account_role() is distinct from 'educator'::public.account_role then
    raise exception 'Existing educator gate failed';
  end if;
  begin
    perform public.open_parent_learning_session();
    raise exception 'Educator received a family session';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',google_id::text,true);
  begin
    perform public.finish_google_school_signup('Google Fixture',3::smallint,'parent',null,'Rio');
    raise exception 'An existing Google user without a profile was able to create one';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  if exists(select from public.profiles where id=google_id) then
    raise exception 'Google login created an unregistered profile';
  end if;
end $$;
rollback;
