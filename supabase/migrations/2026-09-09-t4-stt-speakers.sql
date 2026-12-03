-- ============================================================
-- T4: STT 연결 + 강사 화자 확인 (델타 · 추가 전용/멱등적) — provider 독립 스키마
-- ⚠️ setup.sql 재실행 금지. 이 파일만 SQL Editor에 붙여넣고 Run.
-- 구성: 제출/완료 분리(provider_job_id·submission_id) · 화자 확인 · 종속 결과 무효화
-- (구체 provider 연동/웹훅 인증은 provider 선택 후 별도 파일에서)
-- ============================================================

-- 1) jobs: STT 제출과 완료 처리 분리 -------------------------
alter table public.jobs add column if not exists provider text;              -- 어떤 STT가 처리했는지
alter table public.jobs add column if not exists provider_job_id text;       -- 외부 작업 id(제출 시 저장)
alter table public.jobs add column if not exists submission_id uuid;         -- 이번 '제출' 고유 id(이전/중복 도착 구분)
create index if not exists jobs_provider_job_idx on public.jobs (provider, provider_job_id);

-- 2) transcripts: 화자 확인 상태 ------------------------------
-- speakers 예: [{ "id":"spk_0", "role":"unknown", "isTeacher":false, "repStart":12.3, "repEnd":18.0, "label":null }]
alter table public.transcripts add column if not exists speakers jsonb not null default '[]'::jsonb;
alter table public.transcripts add column if not exists speaker_confirmed boolean not null default false; -- 관리자 확인 여부
-- (segments/corrected_segments 안의 각 구간은 T2 스키마대로 speaker·role 보유)

-- 3) evaluations: 화자 수정 시 무효화 표시 --------------------
alter table public.evaluations add column if not exists stale boolean not null default false; -- 종속 결과가 낡음

-- ============================================================
-- 4) 제출 등록 RPC — 제출과 완료를 분리(통신 단절 대비: 먼저 id 저장)
--    claim 후 provider에 제출하면 즉시 provider_job_id/submission_id 저장.
--    (service_role/worker만 호출)
-- ============================================================
create or replace function public.stt_mark_submitted(
  p_job_id uuid, p_token uuid, p_provider text, p_provider_job_id text, p_submission_id uuid
) returns boolean language plpgsql security definer set search_path = public as $$
declare v_ok int;
begin
  update public.jobs j set
    provider = p_provider,
    provider_job_id = p_provider_job_id,
    submission_id = p_submission_id,
    updated_at = now()
  where j.id = p_job_id and j.execution_token = p_token
    and j.status = 'running' and j.lease_until > now();
  get diagnostics v_ok = row_count;
  return v_ok > 0;   -- false면 오래된 실행(회수됨) → 제출 무시해야
end; $$;

-- ============================================================
-- 5) 웹훅으로 STT 완료 반영 — provider_job_id + submission_id로 '현재 제출'만 수용
--    중복/역순/이전 작업/삭제된 작업 방어. 콜백 인증은 호출 계층(웹훅 엔드포인트)에서.
-- ============================================================
create or replace function public.stt_complete_by_provider(
  p_provider text, p_provider_job_id text, p_submission_id uuid, p_result jsonb
) returns text language plpgsql security definer set search_path = public as $$
declare v_job public.jobs%rowtype;
begin
  select * into v_job from public.jobs
  where provider = p_provider and provider_job_id = p_provider_job_id
  order by updated_at desc limit 1;

  if not found then return 'ignored_no_job';        end if;      -- 삭제됨/없음
  if v_job.submission_id is distinct from p_submission_id then
    return 'ignored_stale_submission';              end if;      -- 이전 작업/재제출로 대체됨
  if v_job.status = 'succeeded' then return 'ignored_duplicate'; end if;  -- 중복/역순 도착
  if v_job.status <> 'running'   then return 'ignored_not_running'; end if;

  update public.jobs set status='succeeded', result=p_result, last_error=null, updated_at=now()
  where id = v_job.id;

  -- 다음 단계(analyze) enqueue — 화자 확인 전이라도 전사는 진행 가능
  insert into public.jobs (lecture_id, stage, status)
  values (v_job.lecture_id, 'analyze', 'queued')
  on conflict (lecture_id, stage) do nothing;
  return 'completed';
end; $$;

-- ============================================================
-- 6) 화자 확인/수정 RPC (관리자) — speaker_0를 강사로 단정하지 않음
--    - 강사 지정/화자 통합/구간 역할 수정 결과를 반영
--    - 종속 결과(analyze/evaluate) 무효화 + 재실행 큐잉
-- ============================================================
create or replace function public.confirm_speakers(
  p_lecture_id uuid,
  p_speakers jsonb,            -- 확정된 화자 목록(역할/강사여부 포함)
  p_corrected_segments jsonb   -- 구간별 speaker/role 반영된 교정본(unknown 허용)
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  update public.transcripts set
    speakers = coalesce(p_speakers, '[]'::jsonb),
    corrected_segments = coalesce(p_corrected_segments, corrected_segments),
    speaker_confirmed = true,
    correction_log = correction_log || jsonb_build_object(
      'at', now(), 'by', v_uid, 'count', jsonb_array_length(coalesce(p_corrected_segments, corrected_segments, '[]'::jsonb)),
      'note', '화자 확인'
    )
  where lecture_id = p_lecture_id;

  -- 종속 결과 무효화: 화자가 바뀌면 분석·평가는 낡음 → 재실행
  update public.evaluations set stale = true where lecture_id = p_lecture_id;
  -- analyze 작업을 재대기(있으면 되돌리고, 없으면 생성) → evaluate까지 다시 흐름
  update public.jobs set status='queued', execution_token=null, worker_id=null,
    run_after = now(), updated_at = now()
  where lecture_id = p_lecture_id and stage in ('analyze','evaluate');
  insert into public.jobs (lecture_id, stage, status)
  values (p_lecture_id, 'analyze', 'queued')
  on conflict (lecture_id, stage) do nothing;

  return jsonb_build_object('ok', true, 'invalidated', true);
end; $$;

-- 권한: 내부 RPC는 service_role, 관리자 RPC는 authenticated(내부에서 is_admin 검증)
revoke all on function public.stt_mark_submitted(uuid, uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.stt_complete_by_provider(text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.stt_mark_submitted(uuid, uuid, text, text, uuid) to service_role;
grant execute on function public.stt_complete_by_provider(text, text, uuid, jsonb) to service_role;
revoke all on function public.confirm_speakers(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.confirm_speakers(uuid, jsonb, jsonb) to authenticated;

-- 완료: 제출/완료 분리 · provider_job_id 저장 · 웹훅 방어(중복/역순/이전/삭제) · 화자 확인·무효화.
