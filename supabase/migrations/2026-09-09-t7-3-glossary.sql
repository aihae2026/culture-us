-- ============================================================
-- T7-3: 용어집 — 개인·공통 범위 · 중복 방지 · 승인 (델타 · 멱등적)
-- glossaries(개인 용어집)는 존재. 범위/승인 컬럼 + 중복 방지 인덱스 + RLS 갱신.
-- 원칙: 용어집은 STT '힌트'(initial_prompt)로만 사용. 원문 강제 치환에 쓰지 않음.
-- ============================================================

alter table public.glossaries add column if not exists scope text not null default 'personal'
  check (scope in ('personal','common'));
alter table public.glossaries add column if not exists status text not null default 'approved'
  check (status in ('approved','pending','rejected'));

-- 중복 방지(대소문자 무시): 개인은 (강사, 단어) 유일 / 공통은 (단어) 유일
create unique index if not exists glossaries_personal_uniq
  on public.glossaries (instructor_id, lower(term)) where scope = 'personal';
create unique index if not exists glossaries_common_uniq
  on public.glossaries (lower(term)) where scope = 'common';
create index if not exists glossaries_scope_status_idx on public.glossaries (scope, status);

-- RLS 재정의 --------------------------------------------------
drop policy if exists "glossaries_select_own_or_admin" on public.glossaries;
drop policy if exists "glossaries_write_own_or_admin" on public.glossaries;
-- 이 파일이 만드는 이름도 먼저 치운다 — 없으면 두 번째 실행에서
-- 'policy already exists' 로 멈춘다. README 는 모든 파일이 여러 번 실행해도
-- 안전하다고 안내하므로, 중간에 멈췄다 다시 돌릴 때 여기서 걸리면 안 된다.
drop policy if exists "glossaries_select" on public.glossaries;
drop policy if exists "glossaries_insert" on public.glossaries;
drop policy if exists "glossaries_update" on public.glossaries;
drop policy if exists "glossaries_delete" on public.glossaries;

-- 조회: 내 것 + 승인된 공통(모두) + 관리자 전체
create policy "glossaries_select" on public.glossaries for select using (
  instructor_id = auth.uid()
  or (scope = 'common' and status = 'approved')
  or public.is_admin());

-- 작성: 본인 명의로 개인(승인) 추가 또는 공통 '제안'(대기). 관리자는 자유(공통 승인 등록 포함)
create policy "glossaries_insert" on public.glossaries for insert with check (
  public.is_admin()
  or (instructor_id = auth.uid() and scope = 'personal' and status = 'approved')
  or (instructor_id = auth.uid() and scope = 'common' and status = 'pending'));

-- 수정: 관리자 전체(공통 승인/거절 포함), 강사는 자기 '개인' 항목만(공통을 스스로 승인 못함)
create policy "glossaries_update" on public.glossaries for update using (
  public.is_admin() or (instructor_id = auth.uid() and scope = 'personal'))
  with check (public.is_admin() or (instructor_id = auth.uid() and scope = 'personal'));

-- 삭제: 관리자 전체, 강사는 본인이 만든 것(개인/공통 제안 철회)
create policy "glossaries_delete" on public.glossaries for delete using (
  public.is_admin() or instructor_id = auth.uid());

-- 완료: 개인/공통 범위 + 중복 방지 + 승인(공통은 관리자 승인 후 노출·힌트 사용).
