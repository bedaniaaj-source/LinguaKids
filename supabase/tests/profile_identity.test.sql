-- Synthetic, rollback-only coverage for profile identity and signup requirements.
begin;
do $test$
declare teacher uuid:=gen_random_uuid(); peer uuid:=gen_random_uuid(); invited uuid:=gen_random_uuid();
 reviewer uuid:=gen_random_uuid(); original_created timestamptz:='2026-01-02 03:04:05Z';
 invalid jsonb; denied boolean; field text; updated integer; learner uuid; token text;
begin
 if current_database() not like 'linguakids_self_registration_profile_%' then
  raise exception 'Use the isolated profile identity test database';end if;
 if has_table_privilege('anon','public.profiles','SELECT')
    or has_table_privilege('authenticated','public.profiles','INSERT')
    or has_table_privilege('authenticated','public.profiles','DELETE')
    or has_table_privilege('authenticated','public.profiles','UPDATE') then
  raise exception 'Profiles retain unintended table-level access';end if;
 if not has_column_privilege('authenticated','public.profiles','name','UPDATE')
    or not has_column_privilege('authenticated','public.profiles','school_name','UPDATE') then
  raise exception 'Own editable profile fields are unavailable';end if;
 foreach field in array array['id','email','full_name','created_at','updated_at','role','status',
    'registered_grade','grade_levels','account_kind','teacher_approved_at','teacher_approved_by','retired_at'] loop
  if has_column_privilege('authenticated','public.profiles',field,'UPDATE') then
   raise exception 'Browser can update protected profile field %',field;end if;
 end loop;
 if not exists(select 1 from pg_attribute where attrelid='public.profiles'::regclass
  and attname='full_name' and attgenerated='s') then raise exception 'Full name is not derived from name';end if;

 for invalid in select value from jsonb_array_elements('[
  {"school_name":"School","grade_levels":[1]},
  {"name":"  ","school_name":"School","grade_levels":[1]},
  {"name":{},"full_name":"Valid fallback","school_name":"School","grade_levels":[1]},
  {"name":"Teacher","school_name":"School","grade_levels":[1,2]},
  {"name":"Teacher","school_name":"School","grade_levels":[7]}]') loop
  denied:=false;
  begin insert into auth.users(id,email,raw_user_meta_data)
   values(gen_random_uuid(),gen_random_uuid()::text||'@fixture.invalid',invalid);
  exception when invalid_parameter_value then denied:=true;end;
  if not denied then raise exception 'Malformed educator signup was accepted';end if;
 end loop;
 denied:=false;
 begin insert into auth.users(id,email,raw_user_meta_data)
  values(gen_random_uuid(),'bad-email',jsonb_build_object('name','Teacher','school_name','School','grade_levels',jsonb_build_array(1)));
 exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'Malformed email was accepted';end if;
 denied:=false;
 begin insert into auth.users(id,email,raw_user_meta_data)
  values(gen_random_uuid(),'long-name@fixture.invalid',jsonb_build_object('name',repeat('x',161),'school_name','School','grade_levels',jsonb_build_array(1)));
 exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'Excessive name was accepted';end if;

 insert into auth.users(id,email,email_confirmed_at,created_at,raw_user_meta_data) values
  (teacher,'profile-owner@fixture.invalid',now(),original_created,
   '{"name":"  First   Teacher  ","school_name":"  Sample   School  ","grade_levels":[1],"role":"administrator","account_kind":"review"}'),
  (peer,'profile-peer@fixture.invalid',now(),now(),
   '{"full_name":"Second Teacher","school_name":"Another School","grade_levels":[1]}');
 if not exists(select 1 from public.profiles where id=teacher and name='First Teacher'
  and full_name=name and school_name='Manihala Elementary School' and role='educator' and account_kind='teacher'
  and registered_grade=1 and created_at=original_created) then
  raise exception 'Profile fields were not normalized or privileges trusted signup metadata';end if;
 if (select full_name from public.profiles where id=peer)<>'Second Teacher' then
  raise exception 'Full-name metadata fallback did not work';end if;

 perform set_config('request.jwt.claim.sub',teacher::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',teacher,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if (select count(*) from public.profiles)<>1 then raise exception 'Teacher can read a peer profile';end if;
 update public.profiles set name='  Updated   Teacher ',school_name='Updated School' where id=teacher;
 if not exists(select 1 from public.profiles where id=teacher and full_name='Updated Teacher' and name=full_name) then
  raise exception 'Editable full name did not update its compatibility alias';end if;
 update public.profiles set name='Intrusion' where id=peer;
 get diagnostics updated=row_count;
 if updated<>0 then raise exception 'Teacher edited another teacher profile';end if;
 denied:=false;
 begin update public.profiles set name='  ' where id=teacher;
 exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'Blank profile name was accepted';end if;
 foreach field in array array['email','created_at','role','registered_grade','full_name'] loop
  denied:=false;
  begin execute format('update public.profiles set %1$I=%1$I where id=$1',field) using teacher;
  exception when insufficient_privilege or generated_always then denied:=true;end;
  if not denied then raise exception 'Browser can write protected %',field;end if;
 end loop;
 learner:=public.save_child_profile(null,'{"nickname":"Synthetic learner","avatar_key":"owl","grade_level":1,"learning_level":"beginner"}');
 token:=public.open_child_session(learner)->>'token';
 execute 'reset role';

 -- The existing legacy guard and new timestamp guard also protect trusted direct updates.
 update public.profiles set created_at='2000-01-01',email='forged@fixture.invalid' where id=teacher;
 if not exists(select 1 from public.profiles where id=teacher and created_at=original_created
  and email='profile-owner@fixture.invalid') then raise exception 'Identity changed outside Auth';end if;
 update auth.users set raw_user_meta_data='{"name":"Metadata edit","email":"spoof@fixture.invalid","role":"administrator","grade_levels":[6]}' where id=teacher;
 if not exists(select 1 from public.profiles where id=teacher and name='Updated Teacher'
  and email='profile-owner@fixture.invalid' and role='educator' and registered_grade=1) then
  raise exception 'Editable Auth metadata changed authoritative profile identity';end if;
 update auth.users set email='updated-profile@fixture.invalid' where id=teacher;
 if (select email from public.profiles where id=teacher)<>'updated-profile@fixture.invalid' then
  raise exception 'Confirmed Auth email did not synchronize';end if;
 update auth.users set email_confirmed_at=null,email='unconfirmed-profile@fixture.invalid' where id=teacher;
 if (select email from public.profiles where id=teacher)<>'updated-profile@fixture.invalid' then
  raise exception 'Unconfirmed Auth email synchronized too early';end if;
 update auth.users set email_confirmed_at=now() where id=teacher;
 if (select email from public.profiles where id=teacher)<>'unconfirmed-profile@fixture.invalid' then
  raise exception 'Email confirmation did not synchronize profile';end if;

 -- Server-provisioned bootstrap and reviewer workflows do not require teacher metadata.
 insert into private.initial_administrator_invitation(singleton,email,expires_at)
 values(true,'profile-admin@fixture.invalid',now()+interval '1 hour')
 on conflict(singleton) do update set email=excluded.email,expires_at=excluded.expires_at,claimed_by=null,claimed_at=null;
 insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
 values(invited,'profile-admin@fixture.invalid',now(),'{}');
 perform set_config('request.jwt.claim.sub',invited::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',invited,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if not public.claim_initial_administrator() then raise exception 'Legitimate administrator invitation failed';end if;
 perform public.admin_update_educator(teacher,'suspended','Synthetic administrator suspension');
 execute 'reset role';
 if (select status from public.profiles where id=teacher)<>'suspended' then raise exception 'Admin account management broke';end if;
 insert into private.review_account_provisioning(email,authorized_by,expires_at)
 values('profile-review@fixture.invalid',invited,now()+interval '1 hour');
 insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
 values(reviewer,'profile-review@fixture.invalid',now(),'{}');
 if not exists(select 1 from public.profiles where id=reviewer and account_kind='review'
  and full_name='LinguaKids Reviewer' and registered_grade is null) then
  raise exception 'Private review provisioning failed';end if;
 update auth.users set deleted_at=now() where id=peer;
 if not exists(select 1 from public.profiles where id=peer and retired_at is not null and status='suspended') then
  raise exception 'Existing Auth retirement lifecycle broke';end if;
 raise notice 'Profile identity checks passed: required signup, alias, owner RLS, field privileges, Auth email, timestamp and admin/review lifecycle.';
end $test$;
rollback;
