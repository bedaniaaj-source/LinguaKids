-- Give the assigned teacher the versioned lines behind an unresolved reading check.
create function private.educator_reading_review(p_child_id uuid,p_step_id text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare learner public.child_profiles; step jsonb; material public.learning_materials;
begin
  select * into learner from public.child_profiles where id=p_child_id and active and adult_id=auth.uid();
  if learner.id is null or private.current_account_role() is distinct from 'educator'
     or not private.adventure_can_manage(learner.adult_id,learner.grade_level) then
    raise exception 'Choose a learner in your assigned classroom.' using errcode='42501';
  end if;
  step:=private.adventure_current_step(learner.id,p_step_id);
  if step->>'kind'<>'story' then raise exception 'Choose the current story.' using errcode='22023';end if;
  select * into material from public.learning_materials
  where id=(step->>'material_id')::uuid and version=(step->>'material_version')::integer
    and grade_level=learner.grade_level and (status='published' or owner_id=learner.adult_id and status='classroom');
  if material.id is null then raise exception 'The story version changed. Reopen reading review.' using errcode='22023';end if;
  return jsonb_build_object('parts',coalesce((
    select jsonb_agg(jsonb_build_object('page',check_row.page_index,'part',check_row.part_index,
      'text',sections.value,'status',check_row.recognition_status)
      order by check_row.page_index,check_row.part_index)
    from private.adventure_reading_checks check_row
    join lateral jsonb_array_elements(coalesce(material.body->'pages',jsonb_build_array(material.body)))
      with ordinality pages(value,ordinal) on pages.ordinal=check_row.page_index+1
    join lateral jsonb_array_elements_text(private.adventure_parts(pages.value->>'english'))
      with ordinality sections(value,ordinal) on sections.ordinal=check_row.part_index+1
    where check_row.child_id=learner.id and check_row.step_id=p_step_id and not check_row.passed
      and step->>'status'='needs_review'
  ),'[]'::jsonb));
end $$;

create function public.educator_reading_review(p_child_id uuid,p_step_id text) returns jsonb
language sql security invoker set search_path='' as $$
  select private.educator_reading_review(p_child_id,p_step_id)
$$;

revoke all on function private.educator_reading_review(uuid,text),public.educator_reading_review(uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function private.educator_reading_review(uuid,text),public.educator_reading_review(uuid,text) to authenticated;
