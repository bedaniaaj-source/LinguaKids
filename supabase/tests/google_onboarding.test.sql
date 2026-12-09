begin;
do $$
declare google_id uuid:=gen_random_uuid(); password_id uuid:=gen_random_uuid(); denied boolean;
begin
 insert into auth.users(id,email,email_confirmed_at,encrypted_password,raw_app_meta_data,raw_user_meta_data)
 values(google_id,'google-onboarding@fixture.invalid',now(),'fixture-hash','{"provider":"google"}','{"full_name":"Fixture Google Teacher","role":"administrator","grade_levels":[6]}'),
 (password_id,'email-onboarding@fixture.invalid',now(),'fixture-hash','{"provider":"email"}','{"name":"Fixture Email Teacher","grade_levels":[3]}');
 if exists(select from public.profiles where id=google_id) then raise exception 'Pending Google identity gained a profile';end if;
 if not exists(select from public.profiles where id=password_id and registered_grade=3 and school_name='Manihala Elementary School') then
  raise exception 'Email registration did not assign the school';
 end if;
 execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',google_id::text,true);
 perform public.finish_google_educator_signup(' Fixture Google Teacher ',3::smallint);
 begin
  perform public.finish_google_educator_signup('Changed Name',6::smallint);
  raise exception 'Onboarding overwrote an existing profile';
 exception when unique_violation then null;
 end;
 execute 'reset role';
 if not exists(select from public.profiles where id=google_id and role='educator' and registered_grade=3 and school_name='Manihala Elementary School') then
  raise exception 'Google onboarding assigned the wrong privileges or grade';
 end if;
end $$;
rollback;
