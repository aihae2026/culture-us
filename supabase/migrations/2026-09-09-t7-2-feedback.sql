-- ============================================================
-- T7-2: 리포트 제보 — 답변·해결 상태·이력 (델타 · 멱등적)
-- feedback_threads(제보) 는 이미 존재. 답변 메시지(이력) 테이블 + 해결 정보 추가.
-- ============================================================

-- 제보 스레드에 해결 정보(누가/언제)
alter table public.feedback_threads add column if not exists resolved_by uuid references public.profiles(id);
alter table public.feedback_threads add column if not exists resolved_at timestamptz;

-- 답변/대화 이력
create table if not exists public.feedback_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.feedback_threads(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists feedback_messages_thread_idx on public.feedback_messages(thread_id, created_at);
alter table public.feedback_messages enable row level security;

-- 조회: 관리자 또는 그 스레드가 걸린 강의의 소유 강사
drop policy if exists "fbmsg_select" on public.feedback_messages;
create policy "fbmsg_select" on public.feedback_messages for select using (
  public.is_admin() or exists (
    select 1 from public.feedback_threads t join public.lectures l on l.id = t.lecture_id
    where t.id = feedback_messages.thread_id and l.instructor_id = auth.uid()));

-- 작성: 본인 명의 + (관리자 또는 소유 강사)
drop policy if exists "fbmsg_insert" on public.feedback_messages;
create policy "fbmsg_insert" on public.feedback_messages for insert with check (
  author_id = auth.uid() and (public.is_admin() or exists (
    select 1 from public.feedback_threads t join public.lectures l on l.id = t.lecture_id
    where t.id = feedback_messages.thread_id and l.instructor_id = auth.uid())));

-- 제보 상태 변경(해결/재개): 관리자 또는 제보 작성자
drop policy if exists "feedback_update_admin_or_author" on public.feedback_threads;
create policy "feedback_update_admin_or_author" on public.feedback_threads for update using (
  public.is_admin() or author_id = auth.uid()) with check (
  public.is_admin() or author_id = auth.uid());

-- 완료: 제보 답변(이력) + 해결 상태·해결자/시각. 조회/작성은 소유 강사·관리자만.
