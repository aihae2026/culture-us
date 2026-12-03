# 계획 1 — Supabase 기반(DB·인증·저장소·시드) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** CULTURE:US 파일럿의 데이터 기반을 구축한다 — Supabase에 9종 테이블, 강사/관리자 인증, 음성 저장소 버킷, 권한(RLS), 초기 시드 데이터(8개 주제·평가 루브릭 v1)를 만들어 이후 워커·화면이 올라탈 토대를 완성한다.

**Architecture:** Supabase(Postgres + Auth + Storage)를 단일 백엔드 기반으로 사용한다. 스키마는 Supabase CLI의 SQL 마이그레이션 파일로 버전 관리하고, 로컬(도커) 환경에서 `supabase db reset`으로 적용·검증한 뒤 원격 프로젝트로 push한다. 모든 테이블은 Row Level Security(RLS)로 "강사는 자기 데이터만, 관리자는 전체"를 강제한다. 평가 루브릭·전사·분석 결과 등 구조가 유연해야 하는 데이터는 `jsonb`로 저장한다.

**Tech Stack:** Supabase CLI, PostgreSQL 15, Supabase Auth, Supabase Storage, SQL 마이그레이션. 검증은 로컬 Postgres(`postgresql://postgres:postgres@127.0.0.1:54322/postgres`)에 대한 `psql` 쿼리로 수행.

**Spec:** [docs/superpowers/specs/2026-08-30-lecture-analysis-design.md](../specs/2026-08-30-lecture-analysis-design.md)

## Global Constraints

- **역할 값**: `user_role` = `'instructor'`, `'admin'` (이 문자열 그대로 코드·정책에서 사용).
- **강의 처리 상태**: `lecture_status` = `'pending'`, `'processing'`, `'completed'`, `'failed'`.
- **평가 상태**: `evaluation_status` = `'ai_draft'`, `'in_review'`, `'confirmed'`. 강사에게는 `'confirmed'`만 노출.
- **연령대**: `age_group` = `'preschool'`, `'elementary'`, `'middle'`, `'high'` (각각 미취학/초등/중등/고등).
- **교육 주제**: 정확히 8개 — 국가, 놀이, 동화, 의상, 악기, 음식, 축제, 숫자.
- **보존 원칙**: 음성 원본은 삭제 가능(`lectures.audio_deleted`), 전사·분석·평가 데이터는 영구 보존.
- **모든 테이블에 RLS 활성화** — 정책 없는 공개 테이블 금지.
- **시간 컬럼**: 모든 테이블에 `created_at timestamptz not null default now()`.
- **PK**: 사용자 데이터 테이블은 `uuid default gen_random_uuid()`, 참조용 `topics`만 정수 코드 사용 가능.
- 마이그레이션 파일은 `supabase/migrations/` 아래, 파일명은 `supabase migration new <이름>`이 생성하는 타임스탬프 접두사를 그대로 사용.

---

## File Structure

```
cultureus_challenge/
├─ supabase/
│  ├─ config.toml                         # supabase init 산출물
│  ├─ migrations/
│  │  ├─ <ts>_enums.sql                   # Task 2: enum 타입 4종
│  │  ├─ <ts>_profiles.sql                # Task 3: profiles + 가입 트리거 + RLS
│  │  ├─ <ts>_topics.sql                  # Task 4: topics + RLS
│  │  ├─ <ts>_rubrics.sql                 # Task 5: rubrics(버전) + RLS
│  │  ├─ <ts>_lectures.sql                # Task 6: lectures + RLS
│  │  ├─ <ts>_transcripts_analysis.sql    # Task 7: transcripts + analysis + RLS
│  │  ├─ <ts>_evaluations.sql             # Task 8: evaluations + RLS
│  │  ├─ <ts>_feedback_glossaries.sql     # Task 9: feedback_threads + glossaries + RLS
│  │  └─ <ts>_storage_bucket.sql          # Task 10: 음성 저장소 버킷 + 정책
│  └─ seed.sql                            # Task 4/5에서 append (topics 8개, rubric v1)
└─ docs/superpowers/...                   # 기존 설계·계획 문서
```

각 테이블은 자신의 마이그레이션 안에서 **컬럼 + 인덱스 + RLS 정책**까지 함께 정의한다(테이블 하나가 그 파일 하나로 "완성"되도록). 공통 헬퍼 함수 `public.is_admin()`는 Task 3에서 만들어 이후 모든 정책이 재사용한다.

---

### Task 1: Supabase 로컬 개발 환경 스캐폴드

**Files:**
- Create: `supabase/config.toml` (supabase init 산출물)
- Create: `.env.example`

**Interfaces:**
- Produces: 로컬 Supabase 스택(Postgres 54322, API 54321, Studio 54323)과 `supabase db reset` 워크플로. 이후 모든 Task가 이 명령으로 마이그레이션을 적용·검증한다.

- [ ] **Step 1: Supabase CLI 설치 확인**

Run: `supabase --version`
Expected: 버전 문자열 출력. 없으면 설치: `npm i -g supabase` (또는 scoop/brew). Docker Desktop도 실행 중이어야 함.

- [ ] **Step 2: 프로젝트 초기화**

Run (프로젝트 루트에서): `supabase init`
Expected: `supabase/config.toml` 생성. 프롬프트는 기본값 수락.

- [ ] **Step 3: 로컬 스택 기동**

Run: `supabase start`
Expected: 컨테이너가 뜨고 `API URL`, `DB URL`, `anon key`, `service_role key`가 출력됨. 이 값들을 메모.

- [ ] **Step 4: .env.example 작성**

`.env.example` 내용:

```
# 로컬 개발용 (supabase start 출력값으로 채움)
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_ANON_KEY=<anon key>
SUPABASE_SERVICE_ROLE_KEY=<service_role key>
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

> ⚠️ 실제 키는 `.env`(gitignore됨)에만 넣고 `.env.example`에는 자리표시만.

- [ ] **Step 5: 연결 검증**

Run: `psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -c "select 1 as ok;"`
Expected: `ok` 컬럼에 `1` 한 행.

- [ ] **Step 6: Commit**

```bash
git add supabase/config.toml .env.example
git commit -m "chore: supabase 로컬 개발 환경 스캐폴드"
```

---

### Task 2: Enum 타입 정의

**Files:**
- Create: `supabase/migrations/<ts>_enums.sql`

**Interfaces:**
- Produces: `user_role`, `age_group`, `lecture_status`, `evaluation_status` 타입 — 이후 모든 테이블이 참조.

- [ ] **Step 1: 실패 확인 쿼리 (타입 없음)**

Run: `psql "$DATABASE_URL" -c "select 'user_role'::regtype;"`
Expected: FAIL — `type "user_role" does not exist`.

- [ ] **Step 2: 마이그레이션 생성**

Run: `supabase migration new enums`
그다음 생성된 파일에 작성:

```sql
create type public.user_role as enum ('instructor', 'admin');
create type public.age_group as enum ('preschool', 'elementary', 'middle', 'high');
create type public.lecture_status as enum ('pending', 'processing', 'completed', 'failed');
create type public.evaluation_status as enum ('ai_draft', 'in_review', 'confirmed');
```

- [ ] **Step 3: 적용**

Run: `supabase db reset`
Expected: 마이그레이션이 오류 없이 적용됨.

- [ ] **Step 4: 검증**

Run: `psql "$DATABASE_URL" -c "select enum_range(null::public.age_group);"`
Expected: `{preschool,elementary,middle,high}`.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations
git commit -m "feat(db): enum 타입 4종 추가"
```

---

### Task 3: profiles(사용자) + 가입 트리거 + is_admin 헬퍼 + RLS

**Files:**
- Create: `supabase/migrations/<ts>_profiles.sql`

**Interfaces:**
- Consumes: `user_role` (Task 2).
- Produces:
  - 테이블 `public.profiles(id uuid PK=auth.users.id, name text, role user_role, country text, native_language text, created_at)`.
  - 함수 `public.is_admin() returns boolean` — 이후 모든 관리자 정책이 사용.
  - `auth.users` insert 시 `profiles` 행 자동 생성 트리거.

- [ ] **Step 1: 실패 확인 쿼리**

Run: `psql "$DATABASE_URL" -c "select count(*) from public.profiles;"`
Expected: FAIL — `relation "public.profiles" does not exist`.

- [ ] **Step 2: 마이그레이션 작성**

Run: `supabase migration new profiles` → 파일에 작성:

```sql
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  role public.user_role not null default 'instructor',
  country text,            -- 강사 출신 국가 (관리자는 null 허용)
  native_language text,    -- 강사 원어
  created_at timestamptz not null default now()
);

-- 관리자 판별 헬퍼 (SECURITY DEFINER로 RLS 재귀 회피)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

-- auth.users 생성 시 profiles 자동 생성
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', ''),
    coalesce((new.raw_user_meta_data ->> 'role')::public.user_role, 'instructor')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;

-- 본인 프로필 조회/수정, 관리자는 전체
create policy "profiles_select_self_or_admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy "profiles_update_self_or_admin" on public.profiles
  for update using (id = auth.uid() or public.is_admin());
-- 관리자만 프로필 insert/delete (신규 강사 계정 관리)
create policy "profiles_admin_insert" on public.profiles
  for insert with check (public.is_admin());
create policy "profiles_admin_delete" on public.profiles
  for delete using (public.is_admin());
```

- [ ] **Step 3: 적용**

Run: `supabase db reset`
Expected: 오류 없음.

- [ ] **Step 4: 트리거 검증 (auth 가입 → profiles 생성)**

Run:
```bash
psql "$DATABASE_URL" -c "insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 't1@test.com', '{\"name\":\"테스트강사\",\"role\":\"instructor\"}'::jsonb);"
psql "$DATABASE_URL" -c "select name, role from public.profiles where name = '테스트강사';"
```
Expected: `테스트강사 | instructor` 한 행.

- [ ] **Step 5: 정리**

Run: `psql "$DATABASE_URL" -c "delete from auth.users where email = 't1@test.com';"`
Expected: 삭제됨(cascade로 profiles도 삭제).

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations
git commit -m "feat(db): profiles 테이블 + 가입 트리거 + is_admin 헬퍼 + RLS"
```

---

### Task 4: topics(교육 주제) + RLS + 8개 시드

**Files:**
- Create: `supabase/migrations/<ts>_topics.sql`
- Modify: `supabase/seed.sql` (없으면 생성)

**Interfaces:**
- Consumes: `public.is_admin()` (Task 3).
- Produces: `public.topics(id int PK, code text unique, name text, intro_desc text, experience_desc text, sort_order int, is_active bool, created_at)` + 8개 시드 행.

- [ ] **Step 1: 실패 확인**

Run: `psql "$DATABASE_URL" -c "select count(*) from public.topics;"`
Expected: FAIL — 테이블 없음.

- [ ] **Step 2: 마이그레이션 작성**

Run: `supabase migration new topics` → 파일:

```sql
create table public.topics (
  id int primary key generated always as identity,
  code text not null unique,
  name text not null,
  intro_desc text not null,
  experience_desc text not null,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.topics enable row level security;

-- 모든 로그인 사용자 조회 가능, 수정은 관리자만
create policy "topics_select_all_auth" on public.topics
  for select using (auth.uid() is not null);
create policy "topics_admin_write" on public.topics
  for all using (public.is_admin()) with check (public.is_admin());
```

- [ ] **Step 3: 시드 작성 (`supabase/seed.sql`에 append)**

```sql
insert into public.topics (code, name, intro_desc, experience_desc, sort_order) values
('country', '국가', '해당 국가의 전반적인 소개 및 강사가 선정한 대표 문화', '강사 선정 대표 문화 체험', 1),
('play',    '놀이', '해당 국가의 전통놀이 소개', '전통놀이 체험', 2),
('story',   '동화', '해당 국가의 전래·대표 동화 소개', '관련 체험활동', 3),
('costume', '의상', '해당 국가의 전통의상 소개', '전통의상 입어보기', 4),
('music',   '악기', '해당 국가의 전통악기 소개', '악기 체험', 5),
('food',    '음식', '해당 국가의 전통음식 소개', '음식 만들고 먹어보기', 6),
('festival','축제', '해당 국가의 대표 축제·명절 소개', '관련 대표 체험활동', 7),
('number',  '숫자', '숫자 읽는·세는 법 소개(1~10)', '숫자를 활용한 놀이', 8)
on conflict (code) do nothing;
```

- [ ] **Step 4: 적용 (마이그레이션 + 시드)**

Run: `supabase db reset`
Expected: reset은 마이그레이션 후 `seed.sql`을 실행함. 오류 없음.

- [ ] **Step 5: 검증**

Run: `psql "$DATABASE_URL" -c "select count(*), string_agg(name, ',' order by sort_order) from public.topics;"`
Expected: `8 | 국가,놀이,동화,의상,악기,음식,축제,숫자`.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations supabase/seed.sql
git commit -m "feat(db): topics 테이블 + 8개 주제 시드 + RLS"
```

---

### Task 5: rubrics(평가 루브릭, 버전 관리) + RLS + v1 시드

**Files:**
- Create: `supabase/migrations/<ts>_rubrics.sql`
- Modify: `supabase/seed.sql`

**Interfaces:**
- Consumes: `public.is_admin()`.
- Produces: `public.rubrics(id uuid PK, version int, title text, content jsonb, is_active bool, created_at)`. `content`는 4개 영역 배열. 이후 `evaluations.rubric_id`가 참조.
- content jsonb 형태(계약): `{ "areas": [ { "key": "korean|participation|structure|culture", "name": "...", "criteria": ["...","..."] }, ... ] }`.

- [ ] **Step 1: 실패 확인**

Run: `psql "$DATABASE_URL" -c "select count(*) from public.rubrics;"`
Expected: FAIL.

- [ ] **Step 2: 마이그레이션 작성**

Run: `supabase migration new rubrics` → 파일:

```sql
create table public.rubrics (
  id uuid primary key default gen_random_uuid(),
  version int not null,
  title text not null,
  content jsonb not null,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

-- 활성 루브릭은 항상 1개만
create unique index rubrics_one_active on public.rubrics (is_active) where is_active;
create unique index rubrics_version_uniq on public.rubrics (version);

alter table public.rubrics enable row level security;

create policy "rubrics_select_all_auth" on public.rubrics
  for select using (auth.uid() is not null);
create policy "rubrics_admin_write" on public.rubrics
  for all using (public.is_admin()) with check (public.is_admin());
```

- [ ] **Step 3: v1 시드 (`supabase/seed.sql`에 append)**

```sql
insert into public.rubrics (version, title, content, is_active) values
(1, '문화강의 평가 루브릭 v1', '{
  "areas": [
    {"key": "korean", "name": "한국어 전달력", "criteria": [
      "발화 속도(WPM)가 학습자 연령대에 적정한가",
      "발음 명료도 / 알아듣기 어려운 구간 비율",
      "문장 완결성과 군더더기·습관어 빈도",
      "원어 코드스위칭 시 한국어로 다시 풀어 설명하는가"
    ]},
    {"key": "participation", "name": "학습자 참여 유도", "criteria": [
      "질문 횟수 / 개방형 질문 비율",
      "참여 유도 표현 사용",
      "반응을 기다리는 침묵의 활용",
      "일방적 설명 vs 상호작용 비율"
    ]},
    {"key": "structure", "name": "강의 구조·전달", "criteria": [
      "소개 단계와 체험 단계가 둘 다 있고 균형이 맞는가",
      "도입-전개-정리 흐름",
      "핵심 개념 반복·강조(좋은 반복 vs 불필요한 반복)",
      "예시·비유 사용과 주제 흐름 유지"
    ]},
    {"key": "culture", "name": "문화 콘텐츠 전달", "criteria": [
      "원어 문화 용어를 뜻·맥락과 함께 설명하는가",
      "자국 문화를 학습자 눈높이에 연결하는가",
      "문화적 스토리텔링의 풍부함",
      "주제 고유 요건 충족(주제 부합도)"
    ]}
  ]
}'::jsonb, true)
on conflict (version) do nothing;
```

- [ ] **Step 4: 적용**

Run: `supabase db reset`
Expected: 오류 없음.

- [ ] **Step 5: 검증**

Run: `psql "$DATABASE_URL" -c "select version, is_active, jsonb_array_length(content->'areas') as areas from public.rubrics where is_active;"`
Expected: `1 | t | 4`.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations supabase/seed.sql
git commit -m "feat(db): rubrics 버전 테이블 + v1(4영역) 시드 + RLS"
```

---

### Task 6: lectures(강의) + RLS

**Files:**
- Create: `supabase/migrations/<ts>_lectures.sql`

**Interfaces:**
- Consumes: `age_group`, `lecture_status` (Task 2), `topics.id` (Task 4), `profiles.id` (Task 3), `is_admin()`.
- Produces: `public.lectures(id uuid PK, instructor_id uuid, title text, age_group, topic_id int, audio_path text, status lecture_status, audio_deleted bool, duration_seconds int, created_at)`. 워커는 `status='pending'` 행을 폴링한다.

- [ ] **Step 1: 실패 확인**

Run: `psql "$DATABASE_URL" -c "select count(*) from public.lectures;"`
Expected: FAIL.

- [ ] **Step 2: 마이그레이션 작성**

Run: `supabase migration new lectures` → 파일:

```sql
create table public.lectures (
  id uuid primary key default gen_random_uuid(),
  instructor_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  age_group public.age_group not null,
  topic_id int not null references public.topics (id),
  audio_path text,                       -- Storage 경로 (업로드 후 채움)
  status public.lecture_status not null default 'pending',
  audio_deleted boolean not null default false,
  duration_seconds int,
  created_at timestamptz not null default now()
);

create index lectures_status_idx on public.lectures (status);
create index lectures_instructor_idx on public.lectures (instructor_id);

alter table public.lectures enable row level security;

-- 강사는 자기 강의만, 관리자는 전체
create policy "lectures_select_own_or_admin" on public.lectures
  for select using (instructor_id = auth.uid() or public.is_admin());
create policy "lectures_insert_own" on public.lectures
  for insert with check (instructor_id = auth.uid());
create policy "lectures_update_own_or_admin" on public.lectures
  for update using (instructor_id = auth.uid() or public.is_admin());
create policy "lectures_delete_admin" on public.lectures
  for delete using (public.is_admin());
```

> 참고: 워커는 service_role 키로 접속해 RLS를 우회하므로 상태 폴링/업데이트에 별도 정책이 필요 없다(계획 2에서 사용).

- [ ] **Step 3: 적용 & 검증**

Run: `supabase db reset`
그다음:
```bash
psql "$DATABASE_URL" -c "select enum_range(null::public.lecture_status);"
psql "$DATABASE_URL" -c "\d public.lectures" | grep -E "instructor_id|topic_id|status"
```
Expected: 상태 enum 출력 `{pending,processing,completed,failed}`, FK 컬럼들이 보임.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations
git commit -m "feat(db): lectures 테이블 + status 인덱스 + RLS"
```

---

### Task 7: transcripts + analysis + RLS

**Files:**
- Create: `supabase/migrations/<ts>_transcripts_analysis.sql`

**Interfaces:**
- Consumes: `lectures.id`, `is_admin()`.
- Produces:
  - `public.transcripts(id uuid, lecture_id uuid unique, segments jsonb, full_text text, created_at)`. `segments` = `[{"start":num,"end":num,"text":str,"is_foreign":bool}]`.
  - `public.analysis(id uuid, lecture_id uuid unique, metrics jsonb, created_at)`. `metrics` = wpm/silence_ratio/speech_ratio/question_count/open_question_count/engagement_phrase_count/... 자유 확장.

- [ ] **Step 1: 실패 확인**

Run: `psql "$DATABASE_URL" -c "select count(*) from public.transcripts;"`
Expected: FAIL.

- [ ] **Step 2: 마이그레이션 작성**

Run: `supabase migration new transcripts_analysis` → 파일:

```sql
create table public.transcripts (
  id uuid primary key default gen_random_uuid(),
  lecture_id uuid not null unique references public.lectures (id) on delete cascade,
  segments jsonb not null default '[]'::jsonb,
  full_text text not null default '',
  created_at timestamptz not null default now()
);

create table public.analysis (
  id uuid primary key default gen_random_uuid(),
  lecture_id uuid not null unique references public.lectures (id) on delete cascade,
  metrics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.transcripts enable row level security;
alter table public.analysis enable row level security;

-- 강사는 자기 강의의 전사/분석 조회, 관리자는 전체 (읽기 전용; 쓰기는 워커=service_role)
create policy "transcripts_select_own_or_admin" on public.transcripts
  for select using (
    public.is_admin() or exists (
      select 1 from public.lectures l
      where l.id = transcripts.lecture_id and l.instructor_id = auth.uid()
    )
  );
create policy "analysis_select_own_or_admin" on public.analysis
  for select using (
    public.is_admin() or exists (
      select 1 from public.lectures l
      where l.id = analysis.lecture_id and l.instructor_id = auth.uid()
    )
  );
```

- [ ] **Step 3: 적용 & 검증**

Run: `supabase db reset`
Run: `psql "$DATABASE_URL" -c "select relrowsecurity from pg_class where relname in ('transcripts','analysis');"`
Expected: 두 행 모두 `t`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations
git commit -m "feat(db): transcripts + analysis 테이블 + RLS"
```

---

### Task 8: evaluations(평가 리포트) + RLS

**Files:**
- Create: `supabase/migrations/<ts>_evaluations.sql`

**Interfaces:**
- Consumes: `lectures.id`, `rubrics.id`, `evaluation_status`, `profiles.id`, `is_admin()`.
- Produces: `public.evaluations(id uuid, lecture_id uuid unique, rubric_id uuid, ai_draft jsonb, final jsonb, status evaluation_status, confirmed_by uuid, confirmed_at, created_at)`.
  - `ai_draft`/`final` 형태(계약): `{ "areas": [{"key":str,"strengths":[{"text":str,"evidence_sec":num}],"improvements":[{"text":str,"suggestion":str,"evidence_sec":num}]}], "overall": {"summary":str,"next_tip":str} }`.
  - **강사는 `status='confirmed'`인 평가만 조회 가능** (Global Constraint).

- [ ] **Step 1: 실패 확인**

Run: `psql "$DATABASE_URL" -c "select count(*) from public.evaluations;"`
Expected: FAIL.

- [ ] **Step 2: 마이그레이션 작성**

Run: `supabase migration new evaluations` → 파일:

```sql
create table public.evaluations (
  id uuid primary key default gen_random_uuid(),
  lecture_id uuid not null unique references public.lectures (id) on delete cascade,
  rubric_id uuid not null references public.rubrics (id),
  ai_draft jsonb not null default '{}'::jsonb,
  final jsonb,
  status public.evaluation_status not null default 'ai_draft',
  confirmed_by uuid references public.profiles (id),
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.evaluations enable row level security;

-- 강사: 자기 강의 + 확정본만. 관리자: 전체.
create policy "evaluations_select_confirmed_own_or_admin" on public.evaluations
  for select using (
    public.is_admin() or (
      status = 'confirmed' and exists (
        select 1 from public.lectures l
        where l.id = evaluations.lecture_id and l.instructor_id = auth.uid()
      )
    )
  );
-- 검토·확정은 관리자만
create policy "evaluations_admin_update" on public.evaluations
  for update using (public.is_admin()) with check (public.is_admin());
```

- [ ] **Step 3: 적용 & 검증 (강사 가시성 규칙)**

Run: `supabase db reset`
아래로 "강사는 미확정 평가를 못 본다"를 검증(관리자·강사 2계정 시드 후 `set local role`로 확인하거나, 최소한 정책 존재 확인):
```bash
psql "$DATABASE_URL" -c "select polname from pg_policies where tablename = 'evaluations';"
```
Expected: `evaluations_select_confirmed_own_or_admin`, `evaluations_admin_update` 두 정책이 보임.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations
git commit -m "feat(db): evaluations 테이블 + 강사 확정본 가시성 RLS"
```

---

### Task 9: feedback_threads + glossaries + RLS

**Files:**
- Create: `supabase/migrations/<ts>_feedback_glossaries.sql`

**Interfaces:**
- Consumes: `lectures.id`, `profiles.id`, `is_admin()`.
- Produces:
  - `public.feedback_threads(id uuid, lecture_id uuid, author_id uuid, kind text, timestamp_sec int, body text, status text, created_at)` — `kind` ∈ `'transcript_error'|'comment'`, `status` ∈ `'open'|'resolved'`.
  - `public.glossaries(id uuid, instructor_id uuid, term text, reading text, note text, created_at)` — 강사별 용어집.

- [ ] **Step 1: 실패 확인**

Run: `psql "$DATABASE_URL" -c "select count(*) from public.glossaries;"`
Expected: FAIL.

- [ ] **Step 2: 마이그레이션 작성**

Run: `supabase migration new feedback_glossaries` → 파일:

```sql
create table public.feedback_threads (
  id uuid primary key default gen_random_uuid(),
  lecture_id uuid not null references public.lectures (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('transcript_error', 'comment')),
  timestamp_sec int,
  body text not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);

create table public.glossaries (
  id uuid primary key default gen_random_uuid(),
  instructor_id uuid not null references public.profiles (id) on delete cascade,
  term text not null,
  reading text,
  note text,
  created_at timestamptz not null default now()
);
create index glossaries_instructor_idx on public.glossaries (instructor_id);

alter table public.feedback_threads enable row level security;
alter table public.glossaries enable row level security;

-- feedback: 해당 강의 강사 또는 관리자
create policy "feedback_select_own_or_admin" on public.feedback_threads
  for select using (
    public.is_admin() or exists (
      select 1 from public.lectures l
      where l.id = feedback_threads.lecture_id and l.instructor_id = auth.uid()
    )
  );
create policy "feedback_insert_participant" on public.feedback_threads
  for insert with check (
    author_id = auth.uid() and (
      public.is_admin() or exists (
        select 1 from public.lectures l
        where l.id = feedback_threads.lecture_id and l.instructor_id = auth.uid()
      )
    )
  );

-- glossary: 본인 것 또는 관리자
create policy "glossaries_select_own_or_admin" on public.glossaries
  for select using (instructor_id = auth.uid() or public.is_admin());
create policy "glossaries_write_own_or_admin" on public.glossaries
  for all using (instructor_id = auth.uid() or public.is_admin())
  with check (instructor_id = auth.uid() or public.is_admin());
```

- [ ] **Step 3: 적용 & 검증**

Run: `supabase db reset`
Run: `psql "$DATABASE_URL" -c "select count(*) from pg_policies where tablename in ('feedback_threads','glossaries');"`
Expected: `4` (feedback_threads 2개 + glossaries 2개).

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations
git commit -m "feat(db): feedback_threads + glossaries 테이블 + RLS"
```

---

### Task 10: 음성 저장소 버킷 + 접근 정책

**Files:**
- Create: `supabase/migrations/<ts>_storage_bucket.sql`

**Interfaces:**
- Consumes: `is_admin()`, `lectures`(경로 규칙).
- Produces: 비공개 Storage 버킷 `lecture-audio`. 경로 규칙 `{instructor_id}/{lecture_id}.{ext}`. 강사는 자기 폴더에 업로드/조회, 관리자는 전체.

- [ ] **Step 1: 마이그레이션 작성**

Run: `supabase migration new storage_bucket` → 파일:

```sql
insert into storage.buckets (id, name, public)
values ('lecture-audio', 'lecture-audio', false)
on conflict (id) do nothing;

-- 경로 첫 세그먼트(폴더)를 강사 uuid로 사용: {instructor_id}/{lecture_id}.ext
create policy "audio_select_own_or_admin" on storage.objects
  for select using (
    bucket_id = 'lecture-audio' and (
      public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text
    )
  );
create policy "audio_insert_own" on storage.objects
  for insert with check (
    bucket_id = 'lecture-audio' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "audio_delete_own_or_admin" on storage.objects
  for delete using (
    bucket_id = 'lecture-audio' and (
      public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text
    )
  );
```

- [ ] **Step 2: 적용 & 검증**

Run: `supabase db reset`
Run: `psql "$DATABASE_URL" -c "select id, public from storage.buckets where id = 'lecture-audio';"`
Expected: `lecture-audio | f`.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations
git commit -m "feat(storage): lecture-audio 비공개 버킷 + 경로 기반 접근 정책"
```

---

### Task 11: 통합 스모크 테스트 (엔드투엔드 데이터 흐름 검증)

**Files:**
- Create: `supabase/tests/smoke.sql`

**Interfaces:**
- Consumes: 전체 스키마.
- Produces: "강사 계정 → 강의 → 전사/분석/평가"가 FK·제약을 만족하며 삽입되고, 강사 가시성 규칙이 지켜지는지 확인하는 반복 실행 가능한 스크립트.

- [ ] **Step 1: 스모크 스크립트 작성**

`supabase/tests/smoke.sql`:

```sql
begin;
-- 강사 계정 생성 (트리거로 profiles 자동 생성)
insert into auth.users (id, email, raw_user_meta_data)
values ('00000000-0000-0000-0000-000000000001', 'smoke@test.com',
        '{"name":"스모크강사","role":"instructor"}'::jsonb);

-- 강의 삽입 (음식 주제)
insert into public.lectures (id, instructor_id, title, age_group, topic_id, status)
select '00000000-0000-0000-0000-0000000000aa',
       '00000000-0000-0000-0000-000000000001',
       '반쎄오 만들기', 'elementary', t.id, 'completed'
from public.topics t where t.code = 'food';

-- 전사/분석/평가 삽입 (활성 루브릭 사용)
insert into public.transcripts (lecture_id, full_text)
values ('00000000-0000-0000-0000-0000000000aa', '오늘은 반쎄오를 만들어 볼 거예요.');
insert into public.analysis (lecture_id, metrics)
values ('00000000-0000-0000-0000-0000000000aa', '{"wpm":142,"question_count":9}'::jsonb);
insert into public.evaluations (lecture_id, rubric_id, status)
select '00000000-0000-0000-0000-0000000000aa', r.id, 'ai_draft'
from public.rubrics r where r.is_active;

-- 검증: 각 1행씩
select
  (select count(*) from public.lectures    where id = '00000000-0000-0000-0000-0000000000aa') as lec,
  (select count(*) from public.transcripts where lecture_id = '00000000-0000-0000-0000-0000000000aa') as tr,
  (select count(*) from public.analysis    where lecture_id = '00000000-0000-0000-0000-0000000000aa') as an,
  (select count(*) from public.evaluations where lecture_id = '00000000-0000-0000-0000-0000000000aa') as ev;
rollback;
```

- [ ] **Step 2: 실행**

Run: `psql "$DATABASE_URL" -f supabase/tests/smoke.sql`
Expected: 마지막 select가 `lec=1, tr=1, an=1, ev=1`. `rollback`으로 데이터는 남지 않음(반복 실행 가능).

- [ ] **Step 3: (선택) 원격 프로젝트 연결 & push**

실제 파일럿용 Supabase 클라우드 프로젝트가 준비되면:
Run: `supabase link --project-ref <ref>` → `supabase db push`
Expected: 로컬 마이그레이션이 원격에 적용됨. (시드는 원격에서 별도 실행 필요)

- [ ] **Step 4: Commit**

```bash
git add supabase/tests/smoke.sql
git commit -m "test(db): 엔드투엔드 데이터 흐름 스모크 테스트"
```

---

## 완료 기준 (Definition of Done)

- `supabase db reset` 한 번으로 9종 테이블 + enum + 함수 + 트리거 + 스토리지 버킷이 오류 없이 생성되고, `topics` 8행·`rubrics` v1이 시드된다.
- 모든 테이블에 RLS가 켜져 있고, "강사는 자기 것만 / 관리자는 전체 / 강사는 확정 평가만" 정책이 존재한다.
- 스모크 테스트가 `1,1,1,1`로 통과한다.
- 다음 계획(2·워커)이 service_role로 `pending` 강의를 읽고 결과를 써넣을 대상 테이블이 모두 준비된다.
