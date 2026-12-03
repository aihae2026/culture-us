-- ============================================================
-- 강사 대시보드(홈) — 활동 시작일 + 공지·응원 (델타 · 멱등적)
-- ============================================================

-- 활동 시작일(관리자가 강사별 입력) → 대시보드 D+ 표시
alter table public.profiles add column if not exists activity_start_date date;

-- 공지사항 + 오늘의 응원 (관리자 등록)
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('notice','cheer')),  -- notice=공지, cheer=응원
  title text,
  body text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);
create index if not exists announcements_kind_idx on public.announcements(kind, is_active, created_at desc);
alter table public.announcements enable row level security;

drop policy if exists "announcements_select" on public.announcements;
create policy "announcements_select" on public.announcements for select using (auth.uid() is not null);
drop policy if exists "announcements_admin_write" on public.announcements;
create policy "announcements_admin_write" on public.announcements for all
  using (public.is_admin()) with check (public.is_admin());

-- 완료: profiles.activity_start_date + announcements(notice/cheer).
