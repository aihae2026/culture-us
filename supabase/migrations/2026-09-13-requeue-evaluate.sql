-- ============================================================
-- AI 재채점 요청 — 이미 끝난 강의의 evaluate 작업을 다시 대기로 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 왜 필요한가:
--  - retry_lecture는 '실패한' 작업만 되살림. 채점이 0/29로 '성공'한 건은 되돌릴 방법이 없었음.
--  - 프롬프트·루브릭·조각채점 로직을 고친 뒤 같은 강의로 다시 돌려보려면 이게 필요.
--  - (B-7의 남은 항목 '평가 재계산'도 이걸로 처리 — 관리자가 전사를 고친 뒤 평가만 다시 돌릴 수 있음)
--
-- 안전장치:
--  - 관리자만. (재채점은 외부 API 비용이 들고 AI 초안을 덮어씀)
--  - 덮어쓰는 건 ai_draft뿐. 관리자 작업본(review_draft)·공개본(final)·상태(status)는
--    job_write_evaluation이 건드리지 않으므로 검수·공개 흐름은 그대로 유지됨.
--  - 전사가 없으면 거부(채점할 것이 없음).
--  - 지금 채점이 돌아가는 중(리스 유효)이면 거부 — 같은 일을 두 번 시켜 비용만 쓰는 걸 막음.
-- ============================================================
create or replace function public.requeue_evaluate(p_lecture_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_status public.job_status;
  v_lease  timestamptz;
  v_has_tr boolean;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from public.lectures where id = p_lecture_id) then
    raise exception 'LECTURE_NOT_FOUND';
  end if;

  select exists (
    select 1 from public.transcripts
    where lecture_id = p_lecture_id
      and (segments is not null or corrected_segments is not null)
  ) into v_has_tr;
  if not v_has_tr then raise exception 'NO_TRANSCRIPT'; end if;

  select status, lease_until into v_status, v_lease
  from public.jobs where lecture_id = p_lecture_id and stage = 'evaluate';

  if v_status = 'running' and v_lease is not null and v_lease > now() then
    raise exception 'ALREADY_RUNNING';
  end if;

  -- 작업이 없으면 만들고, 있으면 대기로 되돌림(시도횟수·토큰·리스 초기화).
  -- execution_token을 비우면 혹시 남아 있던 옛 실행의 결과는 complete_job에서 거부됨.
  insert into public.jobs (lecture_id, stage, status)
  values (p_lecture_id, 'evaluate', 'queued')
  on conflict (lecture_id, stage) do update set
    status = 'queued', attempts = 0, execution_token = null, worker_id = null,
    lease_until = null, run_after = now(),
    last_error = coalesce(jobs.last_error, '') || ' [requeue_evaluate]',
    updated_at = now();

  return jsonb_build_object('ok', true, 'stage', 'evaluate');
end; $$;

revoke all on function public.requeue_evaluate(uuid) from public, anon;
grant execute on function public.requeue_evaluate(uuid) to authenticated; -- 함수 안에서 is_admin() 재검증

-- 완료: 관리자가 이미 끝난 강의의 AI 채점만 다시 돌릴 수 있는 RPC.
