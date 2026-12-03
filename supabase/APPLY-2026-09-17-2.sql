-- ============================================================
-- 지표 다시 재기 — 이미 끝난 강의의 '검증(소리 측정) + 분석' 작업을 다시 대기로
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 왜 필요한가:
--   침묵 비율은 오디오의 '소리 크기'를 직접 재야 나온다(전사 구간 사이의 빈 시간을
--   침묵으로 세면, 전사기가 못 알아들은 부분까지 침묵이 되어 발음이 또렷하지 않은
--   강사가 불리해진다). 그 측정은 워커의 validate 단계에서 한다.
--   그런데 기존 강의는 validate가 이미 '성공'으로 끝나 있어 다시 재지 않는다.
--   requeue_evaluate는 채점만 되돌리므로 이 경우를 못 고친다.
--
-- 무엇을 하지 않는가(중요):
--   - **전사(transcribe)는 건드리지 않는다.** 다시 돌리면 OpenAI 전사 비용이 또 든다.
--     침묵 측정에 전사는 필요 없다(원본 오디오만 있으면 된다).
--   - 평가(evaluate)도 건드리지 않는다. 관리자 작업본·공개본은 그대로다.
--
-- 안전장치:
--   - 관리자만. (오디오를 다시 내려받으므로 트래픽이 든다)
--   - 오디오가 파기된 강의는 거부 — 잴 것이 없는데 작업만 쌓인다.
--   - 지금 그 단계가 돌아가는 중(리스 유효)이면 거부 — 같은 일을 두 번 시키지 않는다.
-- ============================================================
create or replace function public.requeue_measure(p_lecture_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_path text;
  v_deleted boolean;
  v_busy int;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select audio_path, coalesce(audio_deleted, false) into v_path, v_deleted
  from public.lectures where id = p_lecture_id;
  if not found then raise exception 'LECTURE_NOT_FOUND'; end if;
  -- 소리를 재려면 원본 파일이 있어야 한다. 경로가 비었거나 파기됐으면 할 수 있는 일이 없다.
  if v_deleted or v_path is null or v_path = '' then raise exception 'AUDIO_GONE'; end if;

  select count(*) into v_busy from public.jobs
  where lecture_id = p_lecture_id and stage in ('validate', 'analyze')
    and status = 'running' and lease_until is not null and lease_until > now();
  if v_busy > 0 then raise exception 'ALREADY_RUNNING'; end if;

  -- 검증(= 소리 측정): 지금 바로.
  insert into public.jobs (lecture_id, stage, status)
  values (p_lecture_id, 'validate', 'queued')
  on conflict (lecture_id, stage) do update set
    status = 'queued', attempts = 0, execution_token = null, worker_id = null,
    lease_until = null, run_after = now(),
    last_error = coalesce(jobs.last_error, '') || ' [requeue_measure]',
    updated_at = now();

  -- 분석(= 지표 계산): 3분 뒤. 검증이 끝난 뒤에 돌아야 방금 잰 침묵 값을 읽는다.
  -- 워커는 한 번 돌 때 validate → analyze 순으로 처리하지만, 워커가 1분마다 뜨므로
  -- 다른 워커가 analyze를 먼저 집어갈 수 있다. 그러면 옛 값으로 계산해 버린다.
  -- 시간을 벌어 두는 편이 단순하고 확실하다(3분이면 내려받기·측정이 끝난다).
  insert into public.jobs (lecture_id, stage, status, run_after)
  values (p_lecture_id, 'analyze', 'queued', now() + interval '3 minutes')
  on conflict (lecture_id, stage) do update set
    status = 'queued', attempts = 0, execution_token = null, worker_id = null,
    lease_until = null, run_after = now() + interval '3 minutes',
    last_error = coalesce(jobs.last_error, '') || ' [requeue_measure]',
    updated_at = now();

  return jsonb_build_object('ok', true, 'stages', jsonb_build_array('validate', 'analyze'));
end; $$;

revoke all on function public.requeue_measure(uuid) from public, anon;
grant execute on function public.requeue_measure(uuid) to authenticated; -- 함수 안에서 is_admin() 재검증

-- 완료: 관리자가 이미 끝난 강의의 소리를 다시 재고 지표를 다시 계산할 수 있는 RPC.
