-- ============================================================
-- T3: 업로드와 복구 가능한 작업 처리 (델타 마이그레이션 · 추가 전용/멱등적)
-- ⚠️ setup.sql 재실행 금지. 이 파일만 SQL Editor에 붙여넣고 Run.
-- 구성: 작업 상태/단계 enum · jobs 테이블 · 내부 비밀 · 업로드 등록 RPC
--       · 원자적 claim/heartbeat/complete/fail · lease 회수 · reconcile · 자가검사
-- ============================================================

-- 0) 확장(회수 Cron·pg_net) — 이미 있으면 통과. 프로젝트에 따라 권한 필요.
--    (pg_cron/pg_net은 아래 §9에서만 사용. 미설치 환경이면 §9를 건너뛰어도 엔진은 동작.)
create extension if not exists pgcrypto;   -- gen_random_uuid

-- 1) enum -----------------------------------------------------
do $$ begin
  create type public.job_stage as enum ('validate','transcribe','analyze','evaluate');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.job_status as enum ('queued','running','succeeded','failed','canceled');
exception when duplicate_object then null; end $$;

-- 2) jobs 테이블 ----------------------------------------------
create table if not exists public.jobs (
  id              uuid primary key default gen_random_uuid(),
  lecture_id      uuid not null references public.lectures (id) on delete cascade,
  stage           public.job_stage not null,
  status          public.job_status not null default 'queued',
  attempts        int  not null default 0,        -- 실제 claim된 횟수
  max_attempts    int  not null default 3,        -- 제한된 재시도
  priority        int  not null default 0,        -- 높을수록 먼저
  run_after       timestamptz not null default now(), -- 백오프: 이 시각 이후에만 claim
  lease_until     timestamptz,                    -- 이 시각까지 현재 일꾼이 점유
  execution_token uuid,                           -- claim마다 새로 발급하는 일회용 열쇠
  worker_id       text,
  heartbeat_at    timestamptz,
  input_version   int  not null default 1,        -- 입력(스키마) 버전
  last_error      text,
  result          jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- 중복 방지: 한 강의의 한 단계는 작업 1개만 (업로드 등록/최초 작업 생성 중복 차단)
  constraint jobs_lecture_stage_uniq unique (lecture_id, stage)
);
create index if not exists jobs_claimable_idx on public.jobs (stage, status, run_after, priority desc, created_at);
create index if not exists jobs_lease_idx on public.jobs (status, lease_until);
create index if not exists jobs_lecture_idx on public.jobs (lecture_id);

-- 단계별 동시 실행 상한
create table if not exists public.job_config (
  stage           public.job_stage primary key,
  max_concurrency int not null default 1
);
insert into public.job_config (stage, max_concurrency) values
  ('validate', 4), ('transcribe', 1), ('analyze', 2), ('evaluate', 2)
on conflict (stage) do nothing;

-- 3) 내부 비밀(별도 인증) — Cron/pg_net가 Edge Function을 부를 때 검증용 --
create table if not exists public.internal_secrets (
  name  text primary key,
  value text not null
);
-- 최초 1회 무작위 비밀 생성(있으면 유지). 이 값은 브라우저에 절대 노출 금지.
insert into public.internal_secrets (name, value)
values ('worker_invoke', encode(gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

-- 내부 비밀 테이블은 RLS로 완전 차단(서비스 역할/SECURITY DEFINER 함수만 접근)
alter table public.internal_secrets enable row level security;
-- (정책을 만들지 않음 = 일반 사용자 전면 차단)

-- jobs/job_config RLS: 사용자는 자기 강의 작업 '읽기'만. 쓰기는 RPC(내부)로만.
alter table public.jobs enable row level security;
drop policy if exists "jobs_select_own_or_admin" on public.jobs;
create policy "jobs_select_own_or_admin" on public.jobs for select using (
  public.is_admin() or exists (select 1 from public.lectures l where l.id = jobs.lecture_id and l.instructor_id = auth.uid()));
-- insert/update/delete 정책 없음 = 사용자 직접 쓰기 차단(모든 상태전이는 아래 RPC로만)

alter table public.job_config enable row level security;
-- 정책 없음 = 일반 사용자 차단(관리 UI가 필요하면 별도 정책 추가)

-- ============================================================
-- 4) 업로드 완료 등록 RPC (소유권·객체존재·용량 서버 확인 + 최초 작업 원자 생성)
--    호출: 인증된 강사(TUS 업로드 완료 후). SECURITY DEFINER지만 소유권을 직접 확인.
-- ============================================================
create or replace function public.register_upload(
  p_lecture_id uuid,
  p_object_path text,
  p_max_bytes bigint default 524288000  -- 500MB 상한
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_owner uuid;
  v_size  bigint;
  v_job   uuid;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  -- 소유권 확인(서버에서 재검증)
  select instructor_id into v_owner from public.lectures where id = p_lecture_id;
  if v_owner is null then raise exception 'LECTURE_NOT_FOUND'; end if;
  if v_owner <> v_uid and not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  -- 객체 존재 + 경로 규칙 확인(사용자 폴더 밑이어야 함)
  if (storage.foldername(p_object_path))[1] <> v_uid::text and not public.is_admin() then
    raise exception 'PATH_NOT_OWNED';
  end if;
  select (metadata->>'size')::bigint into v_size
  from storage.objects
  where bucket_id = 'lecture-audio' and name = p_object_path;
  if v_size is null then raise exception 'OBJECT_NOT_FOUND'; end if;   -- 파일 없음
  if v_size <= 0 then raise exception 'OBJECT_EMPTY'; end if;
  if v_size > p_max_bytes then raise exception 'OBJECT_TOO_LARGE:%', v_size; end if;

  -- 강의에 경로 기록 + 상태 처리중 (실제 코덱·길이는 validate 단계에서 검증)
  update public.lectures
  set audio_path = p_object_path, status = 'processing'
  where id = p_lecture_id;

  -- 최초 작업(검증) 원자 생성 — 중복 호출해도 유니크 제약으로 1개만
  insert into public.jobs (lecture_id, stage, status)
  values (p_lecture_id, 'validate', 'queued')
  on conflict (lecture_id, stage) do nothing;

  select id into v_job from public.jobs where lecture_id = p_lecture_id and stage = 'validate';
  return jsonb_build_object('lecture_id', p_lecture_id, 'size', v_size, 'job_id', v_job, 'stage', 'validate');
end; $$;

-- ============================================================
-- 5) 원자적 claim (중복 실행 방지 + 단계별 동시 상한 + 리스/토큰 발급)
-- ============================================================
create or replace function public.claim_job(
  p_stage public.job_stage,
  p_worker text,
  p_lease_seconds int default 120
) returns table (job_id uuid, lecture_id uuid, attempts int, execution_token uuid, input_version int)
language plpgsql security definer set search_path = public as $$
declare
  v_cap     int;
  v_running int;
  v_id      uuid;
  v_token   uuid := gen_random_uuid();
begin
  select max_concurrency into v_cap from public.job_config where stage = p_stage;
  v_cap := coalesce(v_cap, 1);
  -- 현재 유효 리스로 실행중인 개수(만료된 것은 회수 대상이라 제외)
  select count(*) into v_running from public.jobs j
  where j.stage = p_stage and j.status = 'running' and j.lease_until > now();
  if v_running >= v_cap then
    return;  -- 동시 상한 도달 → 이번엔 아무 것도 주지 않음
  end if;

  -- 대기 중 + 시각 도래 + 재시도 여유 있는 작업 1건을 원자적으로 잠금
  -- (반환 컬럼명 attempts와 테이블 컬럼 attempts 충돌 방지 위해 j. 로 한정)
  select j.id into v_id from public.jobs j
  where j.stage = p_stage and j.status = 'queued' and j.run_after <= now() and j.attempts < j.max_attempts
  order by j.priority desc, j.created_at
  for update skip locked
  limit 1;
  if v_id is null then return; end if;

  update public.jobs j set
    status = 'running',
    worker_id = p_worker,
    execution_token = v_token,
    lease_until = now() + make_interval(secs => p_lease_seconds),
    heartbeat_at = now(),
    attempts = j.attempts + 1,
    updated_at = now()
  where j.id = v_id;

  return query
  select j.id, j.lecture_id, j.attempts, j.execution_token, j.input_version
  from public.jobs j where j.id = v_id;
end; $$;

-- ============================================================
-- 6) heartbeat (리스 연장) — 토큰·실행중·미만료일 때만
-- ============================================================
create or replace function public.heartbeat_job(
  p_job_id uuid, p_token uuid, p_lease_seconds int default 120
) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_ok boolean;
begin
  update public.jobs set
    lease_until = now() + make_interval(secs => p_lease_seconds),
    heartbeat_at = now(),
    updated_at = now()
  where id = p_job_id and execution_token = p_token
    and status = 'running' and lease_until > now();
  get diagnostics v_ok = row_count;
  return v_ok > 0;  -- false면 이미 회수됨(오래된 실행) → 일꾼은 중단해야 함
end; $$;

-- ============================================================
-- 7) complete / fail — 오래된 결과 쓰기 거부(토큰·리스 검증)
--    complete 성공 시 다음 단계 작업을 원자 생성(중복 없이)
-- ============================================================
create or replace function public.complete_job(
  p_job_id uuid, p_token uuid, p_result jsonb default '{}'::jsonb
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_stage public.job_stage;
  v_lec   uuid;
  v_next  public.job_stage;
  v_ok    int;
begin
  update public.jobs set
    status = 'succeeded', result = p_result, last_error = null, updated_at = now()
  where id = p_job_id and execution_token = p_token
    and status = 'running' and lease_until > now()
  returning stage, lecture_id into v_stage, v_lec;
  get diagnostics v_ok = row_count;
  if v_ok = 0 then
    return false;  -- 토큰 불일치/리스 만료/이미 종료 → 오래된 결과 거부
  end if;

  -- 파이프라인 다음 단계 enqueue (있으면)
  v_next := case v_stage
    when 'validate'   then 'transcribe'
    when 'transcribe' then 'analyze'
    when 'analyze'    then 'evaluate'
    else null end;
  if v_next is not null then
    insert into public.jobs (lecture_id, stage, status)
    values (v_lec, v_next, 'queued')
    on conflict (lecture_id, stage) do nothing;
  else
    -- 마지막 단계(evaluate) 성공 = 검수 대기. 강의 상태는 processing 유지(관리자 검수 후 confirmed).
    null;
  end if;
  return true;
end; $$;

create or replace function public.fail_job(
  p_job_id uuid, p_token uuid, p_error text, p_backoff_base int default 30
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_attempts int; v_max int; v_ok int; v_lec uuid;
begin
  update public.jobs set
    last_error = p_error,
    -- 재시도 여유 있으면 다시 대기(지수 백오프), 없으면 실패 확정
    status = (case when attempts < max_attempts then 'queued' else 'failed' end)::public.job_status,
    run_after = case when attempts < max_attempts
                     then now() + make_interval(secs => p_backoff_base * power(2, attempts)::int)
                     else run_after end,
    execution_token = null,
    worker_id = null,
    updated_at = now()
  where id = p_job_id and execution_token = p_token and status = 'running'
  returning attempts, max_attempts, lecture_id into v_attempts, v_max, v_lec;
  get diagnostics v_ok = row_count;
  if v_ok = 0 then return false; end if;  -- 오래된 실행의 fail도 거부

  -- 재시도 소진 → 강의 실패 표시
  if v_attempts >= v_max then
    update public.lectures set status = 'failed' where id = v_lec;
  end if;
  return true;
end; $$;

-- ============================================================
-- 8) 복구: 멈춘 실행 회수(lease 만료) + 파일/DB 불일치 정리
-- ============================================================
create or replace function public.reclaim_expired_jobs()
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  update public.jobs set
    status = (case when attempts < max_attempts then 'queued' else 'failed' end)::public.job_status,
    execution_token = null,      -- 토큰 무효화 → 옛 일꾼의 늦은 complete/fail 거부됨
    worker_id = null,
    last_error = coalesce(last_error,'') || ' [lease expired; reclaimed]',
    updated_at = now()
  where status = 'running' and lease_until < now();
  get diagnostics v_n = row_count;
  return v_n;
end; $$;

-- 파일↔DB 불일치를 진단/복구. dry_run=true면 진단만.
create or replace function public.reconcile_lectures(p_dry_run boolean default true)
returns table (lecture_id uuid, issue text, action text)
language plpgsql security definer set search_path = public as $$
begin
  -- (a) audio_path가 있는데 스토리지 객체가 없음 → 업로드 유실
  return query
  select l.id, 'audio_path set but object missing'::text,
         case when p_dry_run then 'diagnose' else 'mark_failed' end
  from public.lectures l
  where l.audio_path is not null
    and not exists (select 1 from storage.objects o where o.bucket_id='lecture-audio' and o.name=l.audio_path);
  if not p_dry_run then
    update public.lectures l set status='failed'
    where l.audio_path is not null
      and not exists (select 1 from storage.objects o where o.bucket_id='lecture-audio' and o.name=l.audio_path);
  end if;

  -- (b) 객체·경로는 있는데 작업이 하나도 없음 → 최초 작업 유실
  return query
  select l.id, 'audio present but no job'::text,
         case when p_dry_run then 'diagnose' else 'enqueue_validate' end
  from public.lectures l
  where l.audio_path is not null and l.status <> 'failed'
    and exists (select 1 from storage.objects o where o.bucket_id='lecture-audio' and o.name=l.audio_path)
    and not exists (select 1 from public.jobs j where j.lecture_id = l.id);
  if not p_dry_run then
    insert into public.jobs (lecture_id, stage, status)
    select l.id, 'validate', 'queued' from public.lectures l
    where l.audio_path is not null and l.status <> 'failed'
      and exists (select 1 from storage.objects o where o.bucket_id='lecture-audio' and o.name=l.audio_path)
      and not exists (select 1 from public.jobs j where j.lecture_id = l.id)
    on conflict (lecture_id, stage) do nothing;
  end if;
end; $$;

-- ============================================================
-- 권한: 내부 상태전이 RPC는 일반/anon에서 회수 → service_role(일꾼)만.
--       register_upload만 인증 사용자에게 허용(내부에서 소유권 재검증).
-- ============================================================
revoke all on function public.claim_job(public.job_stage, text, int) from public, anon, authenticated;
revoke all on function public.heartbeat_job(uuid, uuid, int) from public, anon, authenticated;
revoke all on function public.complete_job(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.fail_job(uuid, uuid, text, int) from public, anon, authenticated;
revoke all on function public.reclaim_expired_jobs() from public, anon, authenticated;
revoke all on function public.reconcile_lectures(boolean) from public, anon, authenticated;
-- service_role은 명시 grant(정의자 권한 함수라도 EXECUTE 권한 필요)
grant execute on function public.claim_job(public.job_stage, text, int) to service_role;
grant execute on function public.heartbeat_job(uuid, uuid, int) to service_role;
grant execute on function public.complete_job(uuid, uuid, jsonb) to service_role;
grant execute on function public.fail_job(uuid, uuid, text, int) to service_role;
grant execute on function public.reclaim_expired_jobs() to service_role;
grant execute on function public.reconcile_lectures(boolean) to service_role;
grant execute on function public.register_upload(uuid, text, bigint) to authenticated;

-- 완료: jobs 엔진 + 업로드 등록 + 원자 claim/lease/token/heartbeat/retry + 복구.
-- Cron/pg_net 배선은 별도 파일(2026-09-09-t3-cron.sql)에서 URL·비밀을 넣어 활성화.
