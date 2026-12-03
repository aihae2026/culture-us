-- ============================================================
-- 강의 업로드 확장 — 개요(수강인원·기관명) + 자가평가 (델타 · 멱등적)
-- INSERT 시점에 함께 저장(강사 소유). UPDATE 컬럼 제약(T1)과 무관.
-- ============================================================
alter table public.lectures add column if not exists attendee_count int;
alter table public.lectures add column if not exists institution text;
alter table public.lectures add column if not exists self_eval jsonb not null default '{}'::jsonb;

-- 완료: lectures.attendee_count / institution / self_eval.
