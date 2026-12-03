-- ============================================================
-- 개인화 학습 — 강의계획서(개인 파일) + 발음 등록 (델타 · 멱등적)
-- 비공개 버킷 2개 + 본인 폴더 접근 정책 + 메타 테이블.
-- ============================================================

-- 버킷(비공개)
insert into storage.buckets (id, name, public) values ('lecture-plans', 'lecture-plans', false) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('pronunciations', 'pronunciations', false) on conflict (id) do nothing;

-- 저장소 정책: 본인 폴더(<uid>/...) 또는 관리자
do $$
declare b text;
begin
  foreach b in array array['lecture-plans','pronunciations'] loop
    execute format($f$drop policy if exists "%1$s_select" on storage.objects$f$, b);
    execute format($f$create policy "%1$s_select" on storage.objects for select using (
      bucket_id = '%1$s' and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text))$f$, b);
    execute format($f$drop policy if exists "%1$s_insert" on storage.objects$f$, b);
    execute format($f$create policy "%1$s_insert" on storage.objects for insert with check (
      bucket_id = '%1$s' and (storage.foldername(name))[1] = auth.uid()::text)$f$, b);
    execute format($f$drop policy if exists "%1$s_delete" on storage.objects$f$, b);
    execute format($f$create policy "%1$s_delete" on storage.objects for delete using (
      bucket_id = '%1$s' and (public.is_admin() or (storage.foldername(name))[1] = auth.uid()::text))$f$, b);
  end loop;
end $$;

-- 강의계획서(개인 파일) 메타
create table if not exists public.lecture_plans (
  id uuid primary key default gen_random_uuid(),
  instructor_id uuid not null references public.profiles(id) on delete cascade,
  file_path text not null,
  file_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists lecture_plans_inst_idx on public.lecture_plans(instructor_id, created_at desc);
alter table public.lecture_plans enable row level security;
drop policy if exists "lecture_plans_select" on public.lecture_plans;
create policy "lecture_plans_select" on public.lecture_plans for select using (instructor_id = auth.uid() or public.is_admin());
drop policy if exists "lecture_plans_insert" on public.lecture_plans;
create policy "lecture_plans_insert" on public.lecture_plans for insert with check (instructor_id = auth.uid());
drop policy if exists "lecture_plans_delete" on public.lecture_plans;
create policy "lecture_plans_delete" on public.lecture_plans for delete using (instructor_id = auth.uid() or public.is_admin());

-- 발음 등록 메타 (문장·종류당 1개)
create table if not exists public.pronunciations (
  id uuid primary key default gen_random_uuid(),
  instructor_id uuid not null references public.profiles(id) on delete cascade,
  sentence_id text not null,
  kind text not null check (kind in ('ko','native')),
  file_path text not null,
  created_at timestamptz not null default now(),
  constraint pronunciations_uniq unique (instructor_id, sentence_id, kind)
);
create index if not exists pronunciations_inst_idx on public.pronunciations(instructor_id);
alter table public.pronunciations enable row level security;
drop policy if exists "pronunciations_select" on public.pronunciations;
create policy "pronunciations_select" on public.pronunciations for select using (instructor_id = auth.uid() or public.is_admin());
drop policy if exists "pronunciations_write" on public.pronunciations;
create policy "pronunciations_write" on public.pronunciations for all using (instructor_id = auth.uid()) with check (instructor_id = auth.uid());

-- 완료: 버킷 2 + 정책 + lecture_plans/pronunciations.
