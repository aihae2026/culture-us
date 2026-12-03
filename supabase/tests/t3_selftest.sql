-- ============================================================
-- T3 자가검사 (fake provider) — 작업 엔진 실패/복구 시나리오 검증
-- 사용: 2026-09-09-t3-jobs.sql 적용 후, SQL Editor에서:
--       select * from public.t3_selftest();
-- 각 행이 (scenario, passed, detail). 임시 강의/작업은 함수가 스스로 정리.
-- ⚠️ 실제 STT/오디오 없이, 이 함수가 '가짜 일꾼' 역할로 claim/complete/fail을 흉내냄.
-- ============================================================
create or replace function public.t3_selftest()
returns table (scenario text, passed boolean, detail text)
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_lec   uuid;
  r       record;
  v_tok1  uuid;
  v_tok2  uuid;
  v_ok    boolean;
  v_n     int;
  v_cnt   int;
  v_status public.job_status;
begin
  -- 기존 강사/관리자 1명을 소유자로 사용(FK 충족). 없으면 검사 불가.
  select id into v_owner from public.profiles limit 1;
  if v_owner is null then
    scenario := 'setup'; passed := false; detail := 'profiles 비어있음: 검사 불가'; return next; return;
  end if;

  -- 스크래치 강의 생성(오디오 없음; 엔진 로직만 검사)
  insert into public.lectures (instructor_id, title, age_group, topic_id, status)
  values (v_owner, 'T3-SELFTEST', 'elementary', (select id from public.topics order by id limit 1), 'processing')
  returning id into v_lec;

  -- ── 시나리오 1: 중복 등록 방지(유니크) ──────────────────
  insert into public.jobs (lecture_id, stage, status) values (v_lec,'validate','queued')
    on conflict (lecture_id,stage) do nothing;
  insert into public.jobs (lecture_id, stage, status) values (v_lec,'validate','queued')
    on conflict (lecture_id,stage) do nothing;  -- 두 번째는 무시돼야
  select count(*) into v_cnt from public.jobs where lecture_id=v_lec and stage='validate';
  scenario := '중복 등록 방지(최초 작업 1개)'; passed := (v_cnt = 1);
  detail := format('validate 작업 수=%s (기대 1)', v_cnt); return next;

  -- ── 시나리오 2: 원자적 claim + 단계 동시상한(transcribe=1) ─
  -- validate를 성공시켜 transcribe 생성 후, transcribe를 두 번 claim 시도
  select * into r from public.claim_job('validate','w-A',120);
  perform public.complete_job(r.job_id, r.execution_token, '{}'::jsonb);  -- transcribe enqueue
  select * into r from public.claim_job('transcribe','w-A',120);           -- 1번째 성공
  v_tok1 := r.execution_token;
  select count(*) into v_cnt from public.claim_job('transcribe','w-B',120); -- 상한1 → 0건
  scenario := '원자적 claim + 동시상한(중복 실행 방지)'; passed := (v_tok1 is not null and v_cnt = 0);
  detail := format('첫 claim 토큰=%s, 둘째 claim 반환=%s건(기대 0)', (v_tok1 is not null), v_cnt); return next;

  -- ── 시나리오 3: heartbeat(유효 토큰) 연장 ────────────────
  select * into r from public.jobs j where j.lecture_id=v_lec and j.stage='transcribe';
  v_ok := public.heartbeat_job(r.id, v_tok1, 120);
  scenario := 'heartbeat 유효 토큰 연장'; passed := (v_ok = true);
  detail := format('heartbeat 결과=%s (기대 true)', v_ok); return next;

  -- ── 시나리오 4: 작업 중단 회수(lease 만료 → reclaim) ─────
  update public.jobs set lease_until = now() - interval '1 minute'
    where lecture_id=v_lec and stage='transcribe';  -- 리스 강제 만료(=일꾼 멈춤/브라우저 종료 흉내)
  select public.reclaim_expired_jobs() into v_n;
  select status into v_status from public.jobs where lecture_id=v_lec and stage='transcribe';
  scenario := '멈춘 실행 회수(lease 만료)'; passed := (v_n >= 1 and v_status = 'queued');
  detail := format('회수 건수=%s, 회수 후 상태=%s (기대 queued)', v_n, v_status); return next;

  -- ── 시나리오 5: 오래된 결과 쓰기 거부(옛 토큰 complete) ──
  v_ok := public.complete_job((select id from public.jobs where lecture_id=v_lec and stage='transcribe'), v_tok1, '{"stale":true}'::jsonb);
  scenario := '오래된 결과 쓰기 거부(옛 토큰)'; passed := (v_ok = false);
  detail := format('옛 토큰 complete 결과=%s (기대 false)', v_ok); return next;

  -- ── 시나리오 6: heartbeat(옛 토큰) 거부 ─────────────────
  v_ok := public.heartbeat_job((select id from public.jobs where lecture_id=v_lec and stage='transcribe'), v_tok1, 120);
  scenario := '오래된 실행 heartbeat 거부'; passed := (v_ok = false);
  detail := format('옛 토큰 heartbeat=%s (기대 false)', v_ok); return next;

  -- ── 시나리오 7: 정상 재claim → complete → 다음 단계 생성 ──
  select * into r from public.claim_job('transcribe','w-C',120);   -- 회수됐으니 다시 잡힘
  v_tok2 := r.execution_token;
  v_ok := public.complete_job(r.job_id, v_tok2, '{"ok":true}'::jsonb);
  select count(*) into v_cnt from public.jobs where lecture_id=v_lec and stage='analyze';
  scenario := '재claim 후 complete → 다음 단계 enqueue'; passed := (v_ok and v_cnt=1);
  detail := format('complete=%s, analyze 작업=%s건 (기대 true/1)', v_ok, v_cnt); return next;

  -- ── 시나리오 8: 제한된 재시도(소진 시 failed + 강의 failed) ─
  select * into r from public.claim_job('analyze','w-D',120);
  update public.jobs set attempts = max_attempts where id = r.job_id;  -- 마지막 시도 흉내
  v_ok := public.fail_job(r.job_id, r.execution_token, 'boom', 30);
  select status into v_status from public.jobs where id = r.job_id;
  scenario := '재시도 소진 → 작업 failed 확정'; passed := (v_ok and v_status='failed');
  detail := format('fail=%s, 상태=%s (기대 true/failed)', v_ok, v_status); return next;

  -- 정리(임시 강의/작업 삭제; jobs는 cascade)
  delete from public.lectures where id = v_lec;
  return;
exception when others then
  -- 실패해도 스크래치 정리 시도
  if v_lec is not null then delete from public.lectures where id = v_lec; end if;
  scenario := 'ERROR'; passed := false; detail := SQLERRM; return next; return;
end; $$;

revoke all on function public.t3_selftest() from public, anon, authenticated;
grant execute on function public.t3_selftest() to service_role;
