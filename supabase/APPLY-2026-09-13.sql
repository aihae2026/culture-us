-- ============================================================
-- CULTURE:US — 2026-09-13 적용분 (AI 채점 수정)
-- Supabase 대시보드 → SQL Editor 에 이 파일 전문을 붙여넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다(멱등적). setup.sql은 절대 재실행하지 마세요.
-- 포함: ① plan_text 컬럼 보장 ② 지표 재계산 ③ AI 초안 기록 ④ AI 재채점
-- ============================================================

-- ─────────────────────────────────────────────────────────
-- 2026-09-13-lecture-plan-text.sql
-- ─────────────────────────────────────────────────────────
-- ============================================================
-- lectures.plan_text 보장 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 왜 필요한가:
--  - 코드 곳곳이 lectures.plan_text를 읽고(관리자 검토화면·워커 채점) 쓰는데,
--    이 컬럼을 '만드는' DDL이 저장소 어디에도 없었음(setup.sql의 lectures 정의에 없음).
--    t1-permissions가 이 컬럼에 grant를 걸고 있어, 컬럼이 없으면 그 마이그레이션부터 실패함.
--  - 운영 DB에는 수동으로 들어가 있는 것으로 보이나, 새 환경을 만들면 재현되지 않음.
--    (AI 채점 29항목 중 계획서 연계 4개가 이 값에 걸려 있어 조용히 비면 안 되는 자리)
--  - add column if not exists라 이미 있으면 아무 일도 일어나지 않음.
-- ============================================================
alter table public.lectures add column if not exists plan_text text;

-- 강사가 업로드 화면에서 계획서를 적을 수 있어야 함(T1의 컬럼 제한 정책 유지).
-- audio_path는 넣지 않는다 — 클라이언트가 고칠 수 있으면 남의 파일 경로를 적어 넣고
-- 자기 강의를 지워 남의 녹음까지 파기시킬 수 있다. 경로는 소유권을 검증하는
-- register_upload(SECURITY DEFINER)로만 기록한다. (2026-11-11-audio-path-ownership.sql)
grant update (title, lecture_date, age_group, topic_id, plan_text) on public.lectures to authenticated;

-- 완료: lectures.plan_text 컬럼 보장 + 강사 수정 권한.

-- ─────────────────────────────────────────────────────────
-- 2026-09-13-recompute-analysis.sql
-- ─────────────────────────────────────────────────────────
-- B-7 재계산: 관리자가 전사·화자를 고치면 지표(analysis)를 실제로 다시 계산해 저장.
-- 원칙:
--  - 지표는 '사실' 값 → 코드(computeMetrics)로만 계산. 이 RPC는 계산된 결과를 안전하게 upsert만 함.
--  - 관리자만(is_admin) 실행. SECURITY DEFINER로 RLS 우회하되 내부에서 권한 재검증.
--  - 평가(evaluation) 재계산은 실제 LLM(A-4) 연결 후. 지금은 지표만 최신화(평가는 stale 유지).
-- 적용: Supabase SQL Editor에 이 파일 전문 실행(멱등적, 재실행 안전). setup.sql 통째 재실행 금지.

create or replace function public.save_analysis_metrics(
  p_lecture_id uuid,
  p_metrics jsonb,
  p_metrics_meta jsonb default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  insert into public.analysis (lecture_id, metrics, metrics_meta)
  values (p_lecture_id, coalesce(p_metrics, '{}'::jsonb), p_metrics_meta)
  on conflict (lecture_id) do update
    set metrics = excluded.metrics,
        metrics_meta = coalesce(excluded.metrics_meta, public.analysis.metrics_meta);
  return jsonb_build_object('ok', true);
end; $$;

revoke all on function public.save_analysis_metrics(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_analysis_metrics(uuid, jsonb, jsonb) to authenticated;

-- 완료: 지표 재계산 저장 RPC(관리자 전용). 라우트 /api/admin/recompute 가 computeMetrics 결과를 넘겨 호출.

-- ─────────────────────────────────────────────────────────
-- 2026-09-13-worker-evaluation.sql
-- ─────────────────────────────────────────────────────────
-- A-4 자동 채점: 워커가 만든 AI 평가 초안을 evaluations.ai_draft에 기록(service_role 전용).
-- 원칙:
--  - AI 초안만 기록. 관리자 작업본(review_draft)·공개본(final)·상태(status)·버전(version)은 건드리지 않음.
--    (관리자 검수·공개 흐름을 방해하지 않기 위함. 공개는 여전히 관리자 확정 필요)
--  - rubric_id는 최초 1회만 설정(평가 당시 루브릭 유지).
-- 적용: Supabase SQL Editor에 전문 실행(멱등적). setup.sql 통째 재실행 금지.

create or replace function public.job_write_evaluation(
  p_lecture_id uuid, p_rubric_id uuid, p_ai_draft jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  insert into public.evaluations (lecture_id, rubric_id, ai_draft, status)
  values (p_lecture_id, p_rubric_id, coalesce(p_ai_draft, '{}'::jsonb), 'ai_draft')
  on conflict (lecture_id) do update
    set ai_draft = excluded.ai_draft,
        rubric_id = coalesce(public.evaluations.rubric_id, excluded.rubric_id);
  return jsonb_build_object('ok', true);
end; $$;

revoke all on function public.job_write_evaluation(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.job_write_evaluation(uuid, uuid, jsonb) to service_role;

-- 완료: 워커가 AI 평가 초안을 기록하는 service_role RPC.

-- ─────────────────────────────────────────────────────────
-- 2026-09-13-requeue-evaluate.sql
-- ─────────────────────────────────────────────────────────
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

