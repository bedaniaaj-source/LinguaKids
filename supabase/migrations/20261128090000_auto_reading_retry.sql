create or replace function private.adventure_record_reading(p_token text,p_step_id text,p_page integer,p_part integer,p_result jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare context jsonb:=private.adventure_reading_context(p_token,p_step_id,p_page,p_part); v_child_id uuid:=(context->>'child_id')::uuid; v_passed boolean; expected integer; matched integer;
begin
  if p_result->>'recognition_status'='no_speech' or coalesce((p_result->>'speech_detected')::boolean,false)=false then
    return jsonb_build_object('recorded',false,'reason','no_speech');
  end if;
  if p_result->>'recognition_status' is distinct from 'recognized' then return jsonb_build_object('recorded',false,'reason','unclear'); end if;
  expected:=greatest(1,(p_result->>'expected_word_count')::int);
  matched:=least(expected,jsonb_array_length(coalesce(p_result->'matched_words','[]')));
  v_passed:=p_result->>'recognition_status'='recognized' and matched=expected and jsonb_array_length(coalesce(p_result->'extra_words','[]'))<=greatest(1,expected/4);
  insert into private.adventure_reading_checks values(v_child_id,p_step_id,p_page,p_part,v_passed,matched,expected,p_result->>'recognition_status',now())
    on conflict(child_id,step_id,page_index,part_index) do update set passed=private.adventure_reading_checks.passed or excluded.passed,matched_count=greatest(private.adventure_reading_checks.matched_count,excluded.matched_count),recognition_status=excluded.recognition_status,checked_at=now();
  insert into private.adventure_progress(child_id,step_id,status) values(v_child_id,p_step_id,'current')
    on conflict(child_id,step_id) do update set status=case when private.adventure_progress.passed then 'completed' else 'current' end,updated_at=now();
  perform private.observe_adventure_words(v_child_id,p_result,expected);
  return jsonb_build_object('recorded',true,'part_passed',v_passed,'adventure',private.adventure_state(v_child_id));
end $$;
update private.adventure_progress set status='current' where status='needs_review' and not passed;
