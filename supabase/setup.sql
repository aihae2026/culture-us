-- ============================================================
-- CULTURE:US — Supabase 초기 설치 스크립트 (한 번에 실행)
-- Supabase 대시보드 → SQL Editor 에 통째로 붙여넣고 Run 하세요.
-- 계획 1(docs/superpowers/plans/2026-08-30-plan1-supabase-foundation.md)을 합친 것.
-- ============================================================

-- 1) ENUM 타입 ------------------------------------------------
do $$ begin
  create type public.user_role as enum ('instructor', 'admin');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.age_group as enum ('preschool', 'elementary', 'middle', 'high');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.lecture_status as enum ('pending', 'processing', 'completed', 'failed');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.evaluation_status as enum ('ai_draft', 'in_review', 'confirmed');
exception when duplicate_object then null; end $$;

-- 2) profiles + is_admin + 가입 트리거 -----------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  role public.user_role not null default 'instructor',
  country text,
  native_language text,
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin');
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, role)
  values (new.id,
          coalesce(new.raw_user_meta_data ->> 'name', ''),
          coalesce((new.raw_user_meta_data ->> 'role')::public.user_role, 'instructor'));
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
drop policy if exists "profiles_select_self_or_admin" on public.profiles;
create policy "profiles_select_self_or_admin" on public.profiles for select using (id = auth.uid() or public.is_admin());
drop policy if exists "profiles_update_self_or_admin" on public.profiles;
create policy "profiles_update_self_or_admin" on public.profiles for update using (id = auth.uid() or public.is_admin());
drop policy if exists "profiles_admin_insert" on public.profiles;
create policy "profiles_admin_insert" on public.profiles for insert with check (public.is_admin());
drop policy if exists "profiles_admin_delete" on public.profiles;
create policy "profiles_admin_delete" on public.profiles for delete using (public.is_admin());

-- 3) topics + 8개 시드 ---------------------------------------
create table if not exists public.topics (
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
drop policy if exists "topics_select_all_auth" on public.topics;
create policy "topics_select_all_auth" on public.topics for select using (auth.uid() is not null);
drop policy if exists "topics_admin_write" on public.topics;
create policy "topics_admin_write" on public.topics for all using (public.is_admin()) with check (public.is_admin());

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

-- 4) rubrics + v1 시드 ---------------------------------------
create table if not exists public.rubrics (
  id uuid primary key default gen_random_uuid(),
  version int not null,
  title text not null,
  content jsonb not null,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists rubrics_one_active on public.rubrics (is_active) where is_active;
create unique index if not exists rubrics_version_uniq on public.rubrics (version);
alter table public.rubrics enable row level security;
drop policy if exists "rubrics_select_all_auth" on public.rubrics;
create policy "rubrics_select_all_auth" on public.rubrics for select using (auth.uid() is not null);
drop policy if exists "rubrics_admin_write" on public.rubrics;
create policy "rubrics_admin_write" on public.rubrics for all using (public.is_admin()) with check (public.is_admin());

insert into public.rubrics (version, title, content, is_active) values
(1, '문화강의 평가 루브릭 v1', '{
  "areas": [
    {"key":"korean","name":"한국어 전달력","criteria":["발화 속도(WPM)가 학습자 연령대에 적정한가","발음 명료도 / 알아듣기 어려운 구간 비율","문장 완결성과 군더더기·습관어 빈도","원어 코드스위칭 시 한국어로 다시 풀어 설명하는가"]},
    {"key":"participation","name":"학습자 참여 유도","criteria":["질문 횟수 / 개방형 질문 비율","참여 유도 표현 사용","반응을 기다리는 침묵의 활용","일방적 설명 vs 상호작용 비율"]},
    {"key":"structure","name":"강의 구조·전달","criteria":["소개 단계와 체험 단계가 둘 다 있고 균형이 맞는가","도입-전개-정리 흐름","핵심 개념 반복·강조","예시·비유 사용과 주제 흐름 유지"]},
    {"key":"culture","name":"문화 콘텐츠 전달","criteria":["원어 문화 용어를 뜻·맥락과 함께 설명하는가","자국 문화를 학습자 눈높이에 연결하는가","문화적 스토리텔링의 풍부함","주제 고유 요건 충족(주제 부합도)"]}
  ]
}'::jsonb, true)
on conflict (version) do nothing;

-- 5) lectures -------------------------------------------------
create table if not exists public.lectures (
  id uuid primary key default gen_random_uuid(),
  instructor_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  age_group public.age_group not null,
  topic_id int not null references public.topics (id),
  lecture_date date,
  audio_path text,
  status public.lecture_status not null default 'pending',
  audio_deleted boolean not null default false,
  duration_seconds int,
  created_at timestamptz not null default now()
);
create index if not exists lectures_status_idx on public.lectures (status);
create index if not exists lectures_instructor_idx on public.lectures (instructor_id);
alter table public.lectures enable row level security;
drop policy if exists "lectures_select_own_or_admin" on public.lectures;
create policy "lectures_select_own_or_admin" on public.lectures for select using (instructor_id = auth.uid() or public.is_admin());
drop policy if exists "lectures_insert_own" on public.lectures;
create policy "lectures_insert_own" on public.lectures for insert with check (instructor_id = auth.uid());
drop policy if exists "lectures_update_own_or_admin" on public.lectures;
create policy "lectures_update_own_or_admin" on public.lectures for update using (instructor_id = auth.uid() or public.is_admin());
drop policy if exists "lectures_delete_admin" on public.lectures;
create policy "lectures_delete_admin" on public.lectures for delete using (public.is_admin());

-- 6) transcripts + analysis ----------------------------------
create table if not exists public.transcripts (
  id uuid primary key default gen_random_uuid(),
  lecture_id uuid not null unique references public.lectures (id) on delete cascade,
  segments jsonb not null default '[]'::jsonb,
  full_text text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.analysis (
  id uuid primary key default gen_random_uuid(),
  lecture_id uuid not null unique references public.lectures (id) on delete cascade,
  metrics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.transcripts enable row level security;
alter table public.analysis enable row level security;
drop policy if exists "transcripts_select_own_or_admin" on public.transcripts;
create policy "transcripts_select_own_or_admin" on public.transcripts for select using (
  public.is_admin() or exists (select 1 from public.lectures l where l.id = transcripts.lecture_id and l.instructor_id = auth.uid()));
drop policy if exists "analysis_select_own_or_admin" on public.analysis;
create policy "analysis_select_own_or_admin" on public.analysis for select using (
  public.is_admin() or exists (select 1 from public.lectures l where l.id = analysis.lecture_id and l.instructor_id = auth.uid()));

-- 7) evaluations ---------------------------------------------
create table if not exists public.evaluations (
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
drop policy if exists "evaluations_select_confirmed_own_or_admin" on public.evaluations;
create policy "evaluations_select_confirmed_own_or_admin" on public.evaluations for select using (
  public.is_admin() or (status = 'confirmed' and exists (
    select 1 from public.lectures l where l.id = evaluations.lecture_id and l.instructor_id = auth.uid())));
drop policy if exists "evaluations_admin_update" on public.evaluations;
create policy "evaluations_admin_update" on public.evaluations for update using (public.is_admin()) with check (public.is_admin());

-- 8) feedback_threads + glossaries ---------------------------
create table if not exists public.feedback_threads (
  id uuid primary key default gen_random_uuid(),
  lecture_id uuid not null references public.lectures (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('transcript_error', 'comment')),
  timestamp_sec int,
  body text not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);
create table if not exists public.glossaries (
  id uuid primary key default gen_random_uuid(),
  instructor_id uuid not null references public.profiles (id) on delete cascade,
  term text not null,
  reading text,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists glossaries_instructor_idx on public.glossaries (instructor_id);
alter table public.feedback_threads enable row level security;
alter table public.glossaries enable row level security;
drop policy if exists "feedback_select_own_or_admin" on public.feedback_threads;
create policy "feedback_select_own_or_admin" on public.feedback_threads for select using (
  public.is_admin() or exists (select 1 from public.lectures l where l.id = feedback_threads.lecture_id and l.instructor_id = auth.uid()));
drop policy if exists "feedback_insert_participant" on public.feedback_threads;
create policy "feedback_insert_participant" on public.feedback_threads for insert with check (
  author_id = auth.uid() and (public.is_admin() or exists (
    select 1 from public.lectures l where l.id = feedback_threads.lecture_id and l.instructor_id = auth.uid())));
drop policy if exists "glossaries_select_own_or_admin" on public.glossaries;
create policy "glossaries_select_own_or_admin" on public.glossaries for select using (instructor_id = auth.uid() or public.is_admin());
drop policy if exists "glossaries_write_own_or_admin" on public.glossaries;
create policy "glossaries_write_own_or_admin" on public.glossaries for all using (instructor_id = auth.uid() or public.is_admin()) with check (instructor_id = auth.uid() or public.is_admin());

-- 9) 음성 저장소 버킷 + 접근 정책 -----------------------------
insert into storage.buckets (id, name, public) values ('lecture-audio', 'lecture-audio', false)
on conflict (id) do nothing;
drop policy if exists "audio_select_own_or_admin" on storage.objects;
create policy "audio_select_own_or_admin" on storage.objects for select using (
  bucket_id = 'lecture-audio' and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text));
drop policy if exists "audio_insert_own" on storage.objects;
create policy "audio_insert_own" on storage.objects for insert with check (
  bucket_id = 'lecture-audio' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "audio_delete_own_or_admin" on storage.objects;
create policy "audio_delete_own_or_admin" on storage.objects for delete using (
  bucket_id = 'lecture-audio' and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text));

-- 완료! 표 9종 + 보안(RLS) + 8개 주제 + 루브릭 v1 + 음성 버킷이 생성됩니다.
