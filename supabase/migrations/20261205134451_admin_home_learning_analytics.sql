-- Home-learning totals are administrator-only and contain no learner identifiers.
create function private.admin_home_learning_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not coalesce(private.is_active_administrator(), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  return (
    with guardians as (
      select profile.id, profile.registered_grade
      from public.profiles profile
      join auth.users account on account.id = profile.id
      where profile.role = 'parent' and profile.account_kind = 'family'
        and profile.status = 'active' and account.deleted_at is null
        and account.email_confirmed_at is not null
    ),
    learners as (
      select child.id, child.adult_id, child.grade_level
      from public.child_profiles child
      join guardians on guardians.id = child.adult_id and guardians.registered_grade = child.grade_level
      where child.active and not child.is_demo
    )
    select jsonb_build_object(
      'verified_guardians', (select count(*) from guardians),
      'active_learners', (select count(*) from learners),
      'learners_with_activity', (
        select count(*)
        from learners
        join private.adventure_paths path on path.owner_id = learners.adult_id and path.grade_level = learners.grade_level
        where exists (
          select 1
          from jsonb_array_elements(path.definition) stage
          cross join lateral jsonb_array_elements(stage->'steps') step
          join private.adventure_progress progress
            on progress.child_id = learners.id and progress.step_id = step->>'id'
          where stage->>'id' like 'home-%' and (progress.passed or progress.last_attempt_id is not null)
        )
      ),
      'completed_missions', (
        select count(*)
        from private.mission_awards award
        join learners on learners.id = award.child_id and learners.grade_level = award.grade_level
        where award.mission_id like 'home-%'
      )
    )
  );
end
$$;

create function public.admin_home_learning_analytics()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select private.admin_home_learning_analytics()
$$;

revoke all on function private.admin_home_learning_analytics() from public, anon, authenticated, service_role;
revoke all on function public.admin_home_learning_analytics() from public, anon, authenticated, service_role;
grant execute on function private.admin_home_learning_analytics() to authenticated;
grant execute on function public.admin_home_learning_analytics() to authenticated;
notify pgrst, 'reload schema';
