-- Keep this synthetic, isolated fixture rolled back.
begin;
do $test$
declare
  owner_id uuid:=gen_random_uuid();
  other_owner uuid:=gen_random_uuid();
  struggling uuid;
  matched uuid;
  silent uuid;
  other_grade uuid;
  foreign_learner uuid;
  report jsonb;
  revision bigint;
  denied boolean;
  missed jsonb:='{"recognition_status":"recognized","transcript":"Fixture text must stay private","word_results":[{"word":"Story","correct":true},{"word":"STORY","correct":false}]}';
  heard jsonb:='{"recognition_status":"recognized","word_results":[{"word":"story","correct":true}]}';
begin
  if current_database() not like 'linguakids_word_report_test_%' then
    raise exception 'Run only on an isolated synthetic database';
  end if;

  perform set_config('session_replication_role','replica',true);
  insert into auth.users(id,email,email_confirmed_at) values
    (owner_id,'word-report-owner@fixture.invalid',now()),
    (other_owner,'word-report-other@fixture.invalid',now());
  insert into public.profiles(id,email,name,role,status,account_kind,grade_levels) values
    (owner_id,'word-report-owner@fixture.invalid','Report fixture teacher','educator','active','review',array[1,2]::smallint[]),
    (other_owner,'word-report-other@fixture.invalid','Other fixture teacher','educator','active','review',array[1]::smallint[]);
  perform set_config('session_replication_role','origin',true);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  struggling:=public.save_child_profile(null,'{"nickname":"Learner A","grade_level":1,"learning_level":"beginner","avatar_key":"owl"}');
  matched:=public.save_child_profile(null,'{"nickname":"Learner B","grade_level":1,"learning_level":"beginner","avatar_key":"owl"}');
  silent:=public.save_child_profile(null,'{"nickname":"Learner C","grade_level":1,"learning_level":"beginner","avatar_key":"owl"}');
  other_grade:=public.save_child_profile(null,'{"nickname":"Other grade","grade_level":2,"learning_level":"beginner","avatar_key":"owl"}');
  perform set_config('request.jwt.claim.sub',other_owner::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',other_owner,'role','authenticated')::text,true);
  foreign_learner:=public.save_child_profile(null,'{"nickname":"Other teacher learner","grade_level":1,"learning_level":"beginner","avatar_key":"owl"}');
  execute 'reset role';

  perform private.observe_adventure_words(struggling,missed,2);
  perform private.observe_adventure_words(struggling,missed,2);
  perform private.observe_adventure_words(matched,heard,1);
  perform private.observe_adventure_words(silent,jsonb_set(heard,'{recognition_status}','"no_speech"'),1);
  perform private.observe_adventure_words(silent,jsonb_set(missed,'{recognition_status}','"unclear"'),2);
  perform private.observe_adventure_words(silent,heard,2);
  perform private.observe_adventure_words(other_grade,missed,2);
  perform private.observe_adventure_words(foreign_learner,missed,2);

  if has_function_privilege('anon','public.educator_reading_words(integer,text,integer,boolean)','EXECUTE')
    or has_function_privilege('anon','public.review_reading_word(uuid,text,bigint,boolean)','EXECUTE')
    or has_table_privilege('authenticated','private.adventure_word_checks','SELECT')
    or has_function_privilege('authenticated','private.observe_adventure_words(uuid,jsonb,integer)','EXECUTE') then
    raise exception 'Learner or browser can bypass teacher and inference controls';
  end if;

  execute 'set local role authenticated';
  denied:=false;
  begin
    perform public.review_reading_word(struggling,'story',2,true);
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'Another teacher could edit a private result'; end if;
  report:=public.educator_reading_words(1);
  if report#>>'{rows,0,students,0,nickname}' is distinct from 'Other teacher learner'
      or (report#>>'{rows,0,tested}')::int<>1 then
    raise exception 'Teacher report leaked another classroom';
  end if;

  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  report:=public.educator_reading_words(1,'STOR');
  if (report->>'total')::int<>1 or report#>>'{rows,0,word}' is distinct from 'story'
    or (report#>>'{rows,0,tested}')::int<>2 or (report#>>'{rows,0,affected}')::int<>1
    or (report#>>'{rows,0,percentage}')::numeric<>50
    or report#>>'{rows,0,students,0,nickname}' is distinct from 'Learner A'
    or report::text like '%Fixture text must stay private%' then
    raise exception 'A retry, duplicate word, unusable recording, or foreign learner skewed the count';
  end if;
  if (public.educator_reading_words(1,'',0,true)->>'total')::int<>0 then
    raise exception 'An AI flag was reported as teacher-confirmed';
  end if;
  revision:=(report#>>'{rows,0,students,0,revision}')::bigint;
  perform public.review_reading_word(struggling,'story',revision,true);
  report:=public.educator_reading_words(1,'',0,true);
  if report#>>'{rows,0,students,0,confirmed}' is distinct from 'true' then
    raise exception 'Teacher confirmation did not appear in the filtered report';
  end if;
  denied:=false;
  begin
    perform public.review_reading_word(struggling,'story',revision,false);
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'An outdated decision could replace a recent result'; end if;
  if (public.educator_reading_words(1,'unmatched')->>'total')::int<>0
      or jsonb_array_length(public.educator_reading_words(1,'',20)->'rows')<>0 then
    raise exception 'Search or page scope did not apply';
  end if;
  denied:=false;
  begin
    perform public.educator_reading_words(3);
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'A teacher could read an unassigned grade'; end if;

  execute 'reset role';
  perform private.observe_adventure_words(struggling,heard,1);
  execute 'set local role authenticated';
  report:=public.educator_reading_words(1,'story',0,true);
  if report#>>'{rows,0,students,0,confirmed}' is distinct from 'true' then
    raise exception 'An automatic word match removed a teacher confirmation';
  end if;
  perform public.review_reading_word(struggling,'story',(report#>>'{rows,0,students,0,revision}')::bigint,false);
  execute 'reset role';
  perform private.observe_adventure_words(struggling,missed,2);
  perform private.observe_adventure_words(struggling,heard,1);
  execute 'set local role authenticated';
  if (public.educator_reading_words(1)->>'total')::int<>0 then
    raise exception 'A correct retry left a stale flag';
  end if;
  report:=public.educator_reading_words(2);
  if report#>>'{rows,0,students,0,nickname}' is distinct from 'Other grade' then
    raise exception 'Grade switching returned a different class';
  end if;
  perform public.review_reading_word(other_grade,'story',(report#>>'{rows,0,students,0,revision}')::bigint,false);
  if (public.educator_reading_words(2)->>'total')::int<>0 then
    raise exception 'Teacher could not remove an incorrect flag';
  end if;
  execute 'reset role';
  update auth.users set email_confirmed_at=null where id=owner_id;
  execute 'set local role authenticated';
  denied:=false;
  begin perform public.educator_reading_words(1);
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'An unverified email could see the classroom word report'; end if;
  denied:=false;
  begin perform public.review_reading_word(struggling,'story',revision,true);
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'An unverified email could change a classroom word result'; end if;
  raise notice 'PASS: word identity, unique counts, percentages, names, role/grade scope, confirmation, correction, fresh retry, search and paging';
end $test$;
rollback;
