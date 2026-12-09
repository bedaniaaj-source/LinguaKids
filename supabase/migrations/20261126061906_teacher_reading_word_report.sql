-- Keep canonical story words and the latest result for each learner.
-- Raw audio and transcribed speech are not part of this report.
create table private.adventure_word_checks (
  child_id uuid not null references public.child_profiles(id) on delete cascade,
  word text not null check (length(word) between 1 and 80),
  flagged boolean not null,
  teacher_confirmed boolean not null default false check (not teacher_confirmed or flagged),
  revision bigint not null default 1,
  primary key (child_id, word)
);

alter table private.adventure_word_checks enable row level security;
revoke all on private.adventure_word_checks from public, anon, authenticated;

create function private.observe_adventure_words(p_child_id uuid, p_result jsonb, p_expected integer)
returns void language plpgsql set search_path='' as $observe$
begin
  if p_result->>'recognition_status' is distinct from 'recognized'
     or jsonb_typeof(p_result->'word_results') is distinct from 'array' then
    return;
  end if;
  if p_expected not between 1 and 300 or jsonb_array_length(p_result->'word_results')<>p_expected then
    return;
  end if;

  insert into private.adventure_word_checks as existing(child_id, word, flagged)
  select p_child_id, word, bool_or(not correct)
  from (
    select lower(replace(normalize(item->>'word', NFKC), '’', chr(39))) as word,
           item->'correct'='true'::jsonb as correct
    from jsonb_array_elements(p_result->'word_results') as items(item)
    where jsonb_typeof(item->'correct')='boolean'
  ) checked
  where length(word) between 1 and 80 and word ~ '[[:alpha:]]'
    and word ~ '^[[:alnum:]]+(''[[:alnum:]]+)*$'
  group by word
  order by word
  on conflict (child_id, word) do update
    set flagged=existing.teacher_confirmed or excluded.flagged,
        revision=existing.revision+1;
end $observe$;

revoke all on function private.observe_adventure_words(uuid,jsonb,integer) from public, anon, authenticated, service_role;


create or replace function private.adventure_record_reading(p_token text,p_step_id text,p_page integer,p_part integer,p_result jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare context jsonb:=private.adventure_reading_context(p_token,p_step_id,p_page,p_part); v_child_id uuid:=(context->>'child_id')::uuid; v_passed boolean; expected integer; matched integer;
begin
  if p_result->>'recognition_status'='no_speech' or coalesce((p_result->>'speech_detected')::boolean,false)=false then
    return jsonb_build_object('recorded',false,'reason','no_speech');
  end if;
  expected:=greatest(1,(p_result->>'expected_word_count')::int);
  matched:=least(expected,jsonb_array_length(coalesce(p_result->'matched_words','[]')));
  v_passed:=p_result->>'recognition_status'='recognized' and matched=expected and jsonb_array_length(coalesce(p_result->'extra_words','[]'))<=greatest(1,expected/4);
  insert into private.adventure_reading_checks values(v_child_id,p_step_id,p_page,p_part,v_passed,matched,expected,p_result->>'recognition_status',now())
    on conflict(child_id,step_id,page_index,part_index) do update set passed=private.adventure_reading_checks.passed or excluded.passed,matched_count=greatest(private.adventure_reading_checks.matched_count,excluded.matched_count),recognition_status=excluded.recognition_status,checked_at=now();
  insert into private.adventure_progress(child_id,step_id,status) values(v_child_id,p_step_id,case when v_passed then 'current' else 'needs_review' end)
    on conflict(child_id,step_id) do update set status=case when private.adventure_progress.passed then 'completed' when excluded.status='needs_review' then 'needs_review' else private.adventure_progress.status end,updated_at=now();
  perform private.observe_adventure_words(v_child_id,p_result,expected);
  return jsonb_build_object('recorded',true,'part_passed',v_passed,'adventure',private.adventure_state(v_child_id));
end $$;

create function private.educator_reading_words(p_grade integer, p_search text, p_offset integer, p_confirmed_only boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $report$
begin
  if private.current_account_role() is distinct from 'educator'::public.account_role
     or not private.adventure_can_manage(auth.uid(),p_grade) then
    raise exception 'Choose a grade in your own classroom.' using errcode='42501';
  end if;

  return (
    with class_checks as (
      select w.word, c.id, c.nickname, w.revision, w.teacher_confirmed,
             w.flagged and (not coalesce(p_confirmed_only,false) or w.teacher_confirmed) as included
      from public.child_profiles c
      join private.adventure_word_checks w on w.child_id=c.id
      where c.adult_id=auth.uid() and c.active and c.grade_level=p_grade
        and strpos(w.word, lower(replace(normalize(left(btrim(coalesce(p_search,'')),80),NFKC), '’', chr(39))))>0
    ), totals as (
      select word, count(*) as tested, count(*) filter (where included) as affected
      from class_checks group by word having bool_or(included)
    ), page as (
      select * from totals order by affected desc, word
      limit 20 offset greatest(0,coalesce(p_offset,0))
    )
    select jsonb_build_object(
      'total',(select count(*) from totals),
      'rows',coalesce(jsonb_agg(
        jsonb_build_object(
          'word',p.word,'tested',p.tested,'affected',p.affected,
          'percentage',round(100.0*p.affected/p.tested,1),
          'students',(
            select jsonb_agg(jsonb_build_object('id',c.id,'nickname',c.nickname,
              'confirmed',c.teacher_confirmed,'revision',c.revision) order by c.nickname,c.id)
            from class_checks c where c.word=p.word and c.included
          )
        ) order by p.affected desc,p.word
      ),'[]'::jsonb)
    ) from page p
  );
end $report$;

create function private.review_reading_word(p_child_id uuid, p_word text, p_revision bigint, p_observed_issue boolean)
returns void language plpgsql security definer set search_path='' as $review$
begin
  if p_observed_issue is null then
    raise exception 'Select an observed reading result.' using errcode='22023';
  end if;
  if private.current_account_role() is distinct from 'educator'::public.account_role then
    raise exception 'This reading check changed or is unavailable. Refresh the report.' using errcode='42501';
  end if;
  update private.adventure_word_checks w
  set flagged=p_observed_issue, teacher_confirmed=p_observed_issue, revision=w.revision+1
  from public.child_profiles c
  where w.child_id=c.id and c.id=p_child_id and c.adult_id=auth.uid() and c.active
    and private.adventure_can_manage(c.adult_id,c.grade_level)
    and w.word=p_word and w.revision=p_revision and w.flagged;
  if not found then
    raise exception 'This reading check changed or is unavailable. Refresh the report.' using errcode='42501';
  end if;
end $review$;

create function public.educator_reading_words(p_grade integer, p_search text default '', p_offset integer default 0, p_confirmed_only boolean default false)
returns jsonb language sql security invoker set search_path='' as $$
  select private.educator_reading_words(p_grade,p_search,p_offset,p_confirmed_only)
$$;

create function public.review_reading_word(p_child_id uuid, p_word text, p_revision bigint, p_observed_issue boolean)
returns void language sql security invoker set search_path='' as $$
  select private.review_reading_word(p_child_id,p_word,p_revision,p_observed_issue)
$$;

revoke all on function private.educator_reading_words(integer,text,integer,boolean),
    private.review_reading_word(uuid,text,bigint,boolean),
    public.educator_reading_words(integer,text,integer,boolean),
    public.review_reading_word(uuid,text,bigint,boolean) from public, anon, authenticated, service_role;
grant execute on function private.educator_reading_words(integer,text,integer,boolean),
    private.review_reading_word(uuid,text,bigint,boolean),
    public.educator_reading_words(integer,text,integer,boolean),
    public.review_reading_word(uuid,text,bigint,boolean) to authenticated;

notify pgrst,'reload schema';
