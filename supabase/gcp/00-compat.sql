-- ============================================================
-- CULTURE:US — Supabase 호환 계층 (Cloud SQL / 일반 PostgreSQL 용)
--
-- 왜 이 파일이 있는가:
--   우리 스키마의 권한 규칙(RLS) 56개와 보안 함수 30개는 Supabase 고유 문법이 아니라
--   평범한 PostgreSQL이다. 다만 딱 하나, `auth.uid()`(지금 요청한 사람이 누구인가)에
--   기대고 있다. 그 함수 하나만 만들어 주면 정책과 함수를 **한 줄도 고치지 않고**
--   다른 PostgreSQL에서 그대로 쓸 수 있다.
--
--   즉 이 파일의 목적은 '이전 작업을 줄이는 것'이 아니라 **'가장 위험한 부분을 아예
--   건드리지 않는 것'** 이다. 권한 규칙을 손으로 옮겨 적으면 한 줄만 틀려도
--   A강사가 B강사의 리포트를 보게 된다.
--
-- 앱이 지켜야 할 약속(중요):
--   요청을 처리하기 전에 연결에 '지금 사용자'를 심어야 한다.
--       select set_config('app.user_id', '<사용자 uuid>', true);   -- true = 트랜잭션 한정
--   심지 않으면 auth.uid()가 null이 되고, 정책들이 전부 '남의 것'으로 판단해 막는다.
--   → 실수로 안 심으면 데이터가 새는 게 아니라 안 보인다(안전한 쪽으로 실패한다).
-- ============================================================

create schema if not exists auth;
create schema if not exists storage;

-- Supabase가 쓰는 역할 이름들. 정책의 to/grant 구문이 이 이름을 참조한다.
do $$ begin create role anon nologin;           exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin;  exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;

-- 사용자 표. Supabase의 auth.users를 대신한다.
-- 비밀번호는 여기에 두지 않는다 — 로그인은 Firebase Auth(또는 다른 인증 서비스)가 맡고,
-- 여기에는 '그 사용자가 존재한다'는 사실과 이메일만 둔다. profiles가 이 표를 참조한다.
-- 컬럼 구성은 '우리 코드가 실제로 참조하는 것'에 맞춘다. 임시 PostgreSQL에 통째로
-- 올려 보며 확인했다(raw_user_meta_data는 가입 트리거 handle_new_user가 이름을 꺼내 쓴다).
create table if not exists auth.users (
  id                  uuid primary key,
  email               text unique,
  raw_user_meta_data  jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now()
);

-- ── 핵심 ────────────────────────────────────────────────────
-- 지금 요청을 보낸 사용자. 앱이 연결에 심어 둔 값을 읽는다.
-- 값이 없거나 형식이 틀리면 null을 돌려준다(막는 쪽으로 실패).
create or replace function auth.uid()
returns uuid language plpgsql stable as $$
declare v text;
begin
  v := current_setting('app.user_id', true);
  if v is null or v = '' then return null; end if;
  return v::uuid;
exception when others then
  return null;   -- 깨진 값이 들어와도 '누군가'로 인정하지 않는다
end $$;

create or replace function auth.role()
returns text language sql stable as $$
  select coalesce(nullif(current_setting('app.user_role', true), ''), 'anon')
$$;

-- ── 저장소 ──────────────────────────────────────────────────
-- 파일 본체는 Cloud Storage에 두고, 이 표는 경로에 대한 권한 판단에만 쓴다.
create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists storage.objects (
  id         uuid primary key default gen_random_uuid(),
  bucket_id  text not null references storage.buckets(id) on delete cascade,
  name       text not null,
  owner      uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  metadata   jsonb,
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;

-- Supabase의 경로 도우미와 같은 동작.
--   foldername('a/b/c.mp3') → {a,b}   (마지막 조각=파일명은 뺀다)
--   filename('a/b/c.mp3')   → c.mp3
create or replace function storage.foldername(name text)
returns text[] language sql immutable as $$
  select case
    when name is null then array[]::text[]
    else (string_to_array(name, '/'))[1 : greatest(array_length(string_to_array(name, '/'), 1) - 1, 0)]
  end
$$;

create or replace function storage.filename(name text)
returns text language sql immutable as $$
  select (string_to_array(name, '/'))[array_length(string_to_array(name, '/'), 1)]
$$;

-- gen_random_uuid() 등
create extension if not exists pgcrypto;

-- 역할이 auth·storage의 함수를 쓸 수 있어야 한다. 정책이 auth.uid()를 부르기 때문이다.
-- (Supabase에도 같은 권한이 들어 있다. 빠뜨리면 '권한 없음' 오류가 난다 — 실측으로 확인)
grant usage on schema auth, storage to anon, authenticated, service_role;
grant execute on function auth.uid(), auth.role() to anon, authenticated, service_role;
grant select on auth.users to authenticated, service_role;

-- service_role은 정책을 우회한다(워커·관리 작업용). Supabase와 같은 성격.
grant usage on schema public to service_role;

-- ── public 스키마의 표 권한 ──────────────────────────────────
-- Supabase 프로젝트는 public 의 표를 anon·authenticated·service_role 에게
-- **기본으로** 열어 둔다(프로젝트 생성 시 ALTER DEFAULT PRIVILEGES 로 설정됨).
-- 그래서 setup.sql 에는 grant 가 한 줄도 없다 — 있을 필요가 없었기 때문이다.
-- 일반 PostgreSQL 에는 그런 기본값이 없으므로 여기서 같은 상태를 만든다.
-- 이게 없으면 RLS 정책이 public.lectures 를 참조하는 순간
-- 'permission denied for table lectures' 로 전부 막힌다(실측으로 확인).
--
-- 권한은 '표 전체'를 열고, 실제 통제는 RLS(행)와 뒤따르는 마이그레이션의
-- 열 단위 grant(예: evaluations 의 초안 열 제외)가 맡는다 — Supabase 와 같은 구조다.
grant usage on schema public to anon, authenticated;
alter default privileges in schema public
  grant all on tables    to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public
  grant execute on functions to anon, authenticated, service_role;
-- 이 파일보다 먼저 만들어진 표가 있다면(재실행 시) 함께 맞춘다.
grant all on all tables    in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;

-- storage.objects 도 Supabase 에서는 열려 있고 RLS 로 통제한다.
grant all on storage.objects, storage.buckets to anon, authenticated, service_role;

-- 재개형(TUS) 업로드가 쓰는 멀티파트 표.
-- Supabase Storage가 기본으로 갖고 있는 표라 저장소의 마이그레이션이 이것을 전제한다
-- (2026-09-13-storage-resumable-rls.sql). 일반 PostgreSQL에는 없으므로 여기서 만든다.
-- 컬럼은 그 마이그레이션의 정책이 실제로 참조하는 것(bucket_id, key)에 맞춘다.
create table if not exists storage.s3_multipart_uploads (
  id         text primary key,
  bucket_id  text not null references storage.buckets(id) on delete cascade,
  key        text not null,
  created_at timestamptz not null default now()
);
create table if not exists storage.s3_multipart_uploads_parts (
  id         uuid primary key default gen_random_uuid(),
  upload_id  text not null references storage.s3_multipart_uploads(id) on delete cascade,
  bucket_id  text not null references storage.buckets(id) on delete cascade,
  key        text not null,
  part_number int not null,
  created_at timestamptz not null default now()
);
alter table storage.s3_multipart_uploads       enable row level security;
alter table storage.s3_multipart_uploads_parts enable row level security;

-- 정기 실행(pg_cron)은 이 호환 계층에 포함하지 않는다.
--  - Supabase와 Cloud SQL은 pg_cron을 켤 수 있다(2026-09-09-t3-cron.sql).
--  - 그 외 환경에서는 외부 스케줄러가 워커를 호출하면 된다. 실제로 이 솔루션의
--    운영 환경도 pg_cron이 아니라 Google Cloud Scheduler를 쓴다(docs/CLOUD-MIGRATION.md).
--  - 즉 t3-cron.sql은 '쓸 수 있으면 쓰는' 선택지다. 적용에 실패해도 나머지는 그대로 동작한다.
