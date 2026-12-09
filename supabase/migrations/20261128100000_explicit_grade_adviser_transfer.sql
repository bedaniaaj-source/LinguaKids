-- Assignment is explicit so registering for a grade never transfers its records.
create table private.grade_advisers (
  grade_level smallint primary key check (grade_level between 1 and 6),
  educator_id uuid not null references public.profiles(id)
);
alter table private.grade_advisers enable row level security;
revoke all on private.grade_advisers from public, anon, authenticated;

create function private.admin_set_grade_adviser(p_grade smallint, p_previous uuid, p_next uuid, p_reason text)
returns integer language plpgsql security definer set search_path='' as $$
declare
  assigned uuid;
  moved integer := 0;
begin
  if not coalesce(private.is_active_administrator(),false) then
    raise exception 'Administrator required' using errcode='42501';
  end if;
  if p_grade is null or p_grade not between 1 and 6 or p_next is null
     or p_next is not distinct from p_previous or length(btrim(coalesce(p_reason,''))) not between 3 and 500 then
    raise exception 'Choose the grade and replacement educator and enter a reason' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(85943201);
  select educator_id into assigned from private.grade_advisers where grade_level=p_grade;
  if assigned is not null and assigned is distinct from p_previous then
    raise exception 'The adviser changed. Refresh the grade roster.' using errcode='40001';
  end if;
  if not exists(select 1 from public.profiles p join auth.users u on u.id=p.id
    where p.id=p_next and p.role='educator' and p.registered_grade=p_grade
      and p.account_kind='teacher' and p.status='active' and p.retired_at is null
      and u.email_confirmed_at is not null and u.deleted_at is null) then
    raise exception 'The new adviser needs an active, confirmed educator account for this grade';
  end if;
  if p_previous is not null and not exists(select 1 from public.profiles
     where id=p_previous and role='educator' and account_kind='teacher' and registered_grade=p_grade) then
    raise exception 'The previous adviser must belong to the selected grade';
  end if;

  if p_previous is not null then
    -- Keep both classrooms intact if their saved sequences conflict.
    if exists(select 1 from private.adventure_paths a join private.adventure_paths b using(grade_level)
       where a.grade_level=p_grade and a.owner_id=p_previous and b.owner_id=p_next
         and (a.definition is distinct from b.definition or a.revision<>b.revision)) then
      raise exception 'The new adviser already has a different mission sequence for this grade. Choose an account without a conflicting sequence.';
    end if;
    if exists(select 1 from public.child_profiles
       where adult_id=p_next and grade_level=p_grade and not is_demo)
       and (select count(*) from private.adventure_paths where grade_level=p_grade and owner_id in (p_previous,p_next))=1 then
      raise exception 'The new adviser already has learners on a different mission sequence.';
    end if;
    insert into private.adventure_paths(owner_id,grade_level,revision,definition,updated_at)
      select p_next,grade_level,revision,definition,updated_at from private.adventure_paths
      where owner_id=p_previous and grade_level=p_grade
      on conflict(owner_id,grade_level) do nothing;
    delete from private.adventure_paths where owner_id=p_previous and grade_level=p_grade;
    update public.learning_materials set owner_id=p_next
      where owner_id=p_previous and grade_level=p_grade;
    update public.workspace_records r set owner_id=p_next
      where owner_id=p_previous and exists(select 1 from public.child_profiles c
        where c.adult_id=p_previous and c.grade_level=p_grade and not c.is_demo and c.id::text=r.data->>'child_id');
    perform id from public.child_profiles
      where adult_id=p_previous and grade_level=p_grade and not is_demo
      order by id for no key update;
    update private.child_learning_sessions s set revoked_at=now()
      where s.revoked_at is null and exists(select 1 from public.child_profiles c
        where c.id=s.child_id and c.adult_id=p_previous and c.grade_level=p_grade and not c.is_demo);
    update public.child_profiles set adult_id=p_next, updated_at=now()
      where adult_id=p_previous and grade_level=p_grade and not is_demo;
    get diagnostics moved=row_count;
  elsif exists(select 1 from public.child_profiles c join public.profiles p on p.id=c.adult_id
     where c.grade_level=p_grade and not c.is_demo and p.account_kind='teacher' and p.id<>p_next) then
    raise exception 'Choose the previous adviser so the existing student records can transfer.';
  end if;

  insert into private.grade_advisers(grade_level,educator_id) values(p_grade,p_next)
    on conflict(grade_level) do update set educator_id=excluded.educator_id;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),'grade_adviser_assigned','profile',p_next,
      jsonb_build_object('grade',p_grade,'previous_adviser',p_previous,'students_transferred',moved,'reason',btrim(p_reason)));
  return moved;
end $$;

create function public.admin_set_grade_adviser(p_grade smallint,p_previous uuid,p_next uuid,p_reason text)
returns integer language sql security invoker set search_path='' as $$
  select private.admin_set_grade_adviser(p_grade,p_previous,p_next,p_reason)
$$;
revoke all on function private.admin_set_grade_adviser(smallint,uuid,uuid,text),
  public.admin_set_grade_adviser(smallint,uuid,uuid,text) from public,anon,authenticated;
grant execute on function private.admin_set_grade_adviser(smallint,uuid,uuid,text),
  public.admin_set_grade_adviser(smallint,uuid,uuid,text) to authenticated;

alter function private.admin_grade_roster() rename to admin_grade_roster_accounts;
revoke all on function private.admin_grade_roster_accounts() from public,anon,authenticated;
create function private.admin_grade_roster() returns jsonb
language sql security definer set search_path='' as $$
  select coalesce(jsonb_agg(entry || jsonb_build_object('adviser_id', a.educator_id) order by position), '[]'::jsonb)
  from jsonb_array_elements(private.admin_grade_roster_accounts()) with ordinality as r(entry,position)
  left join private.grade_advisers a on a.grade_level=(entry->>'grade_level')::smallint
$$;
create or replace function public.admin_grade_roster() returns jsonb
language sql security invoker set search_path='' as $$select private.admin_grade_roster()$$;
revoke all on function private.admin_grade_roster(),public.admin_grade_roster() from public,anon,authenticated;
grant execute on function private.admin_grade_roster(),public.admin_grade_roster() to authenticated;

-- Keep session issuance and adviser transfer serialized for the same learner.
CREATE OR REPLACE FUNCTION private.open_child_session(p_child_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_child public.child_profiles; v_token text:=encode(extensions.gen_random_bytes(32),'hex');
begin
  select * into v_child from public.child_profiles where id=p_child_id and active for share;
  if private.current_account_role() is null or v_child.id is null or
    (v_child.adult_id<>auth.uid() and not private.is_active_administrator()) or not private.grade_allowed(v_child.grade_level) then
    raise exception 'An authorized adult must open this learning profile' using errcode='42501'; end if;
  insert into private.child_learning_sessions(child_id,token_hash)
  values(v_child.id,encode(extensions.digest(v_token,'sha256'),'hex'));
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'student_session_opened','child_profile',v_child.id,'{}');
  return jsonb_build_object('token',v_token,'child',to_jsonb(v_child)-'adult_id'-'created_at'-'updated_at'-'gender','expires_in',7200);
end $function$;
