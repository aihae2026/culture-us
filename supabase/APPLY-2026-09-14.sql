-- ============================================================
-- CULTURE:US — 2026-09-14 적용분 (강의계획서 구조 변경)
-- Supabase 대시보드 → SQL Editor 에 이 파일 전문을 붙여넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다(멱등적). setup.sql은 절대 재실행하지 마세요.
-- ⚠️ 먼저 APPLY-2026-09-13.sql 을 적용했어야 합니다.
-- ============================================================

-- ============================================================
-- 강의계획서 구조 변경 — 관리자가 강사별로, 교육대상·교육영역에 맞춰 등록 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 무엇이 바뀌나:
--  - 이전: 강사가 자기 계획서 '파일'을 올림. 분류 없음. AI 채점과 연결 안 됨.
--  - 이후: 관리자가 강사별로 올리되 '교육대상(age_group) + 교육영역(topic)'을 함께 지정.
--          본문(plan_text)을 적으면 AI 채점의 '계획서 연계' 4개 항목이 실제로 평가된다.
--
-- 왜 본문(plan_text)이 따로 필요한가:
--  - AI는 업로드된 파일(PDF·한글)을 읽지 못한다. 파일은 사람이 보는 용도.
--  - 채점에 쓰이는 건 본문 텍스트다. 본문이 비면 그 4개 항목은 정직하게 '보류'로 남는다.
-- ============================================================

-- 1) 분류·본문 컬럼 추가
alter table public.lecture_plans add column if not exists age_group public.age_group;
alter table public.lecture_plans add column if not exists topic_id int references public.topics(id);
alter table public.lecture_plans add column if not exists plan_text text;

-- 2) 파일은 선택으로(본문만 등록해도 되게). 기존 행은 그대로 유지됨.
alter table public.lecture_plans alter column file_path drop not null;
alter table public.lecture_plans alter column file_name drop not null;

-- 3) 조회 인덱스: 채점 시 (강사, 대상, 영역)으로 찾는다.
create index if not exists lecture_plans_match_idx
  on public.lecture_plans(instructor_id, age_group, topic_id, created_at desc);

-- 4) 권한: 등록·수정·삭제는 관리자만. 강사는 '자기 것 보기'만.
--    (일부러 unique 제약은 두지 않는다 — 같은 칸에 두 번째를 올릴 때 원인 모를 에러가 나는
--     상황을 만들지 않기 위함. 채점은 가장 최근 것을 쓰고, 정리는 관리자가 삭제로 한다)
drop policy if exists "lecture_plans_insert" on public.lecture_plans;
create policy "lecture_plans_insert" on public.lecture_plans for insert
  with check (public.is_admin());

drop policy if exists "lecture_plans_update" on public.lecture_plans;
create policy "lecture_plans_update" on public.lecture_plans for update
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "lecture_plans_delete" on public.lecture_plans;
create policy "lecture_plans_delete" on public.lecture_plans for delete
  using (public.is_admin());

-- select는 기존 유지(본인 것 또는 관리자) — 강사가 자기 계획서를 볼 수 있어야 함.
drop policy if exists "lecture_plans_select" on public.lecture_plans;
create policy "lecture_plans_select" on public.lecture_plans for select
  using (instructor_id = auth.uid() or public.is_admin());

-- 5) 저장소(lecture-plans 버킷)도 등록·삭제는 관리자만. 강사는 다운로드(select)만.
drop policy if exists "lecture-plans_insert" on storage.objects;
create policy "lecture-plans_insert" on storage.objects for insert
  with check (bucket_id = 'lecture-plans' and public.is_admin());

drop policy if exists "lecture-plans_delete" on storage.objects;
create policy "lecture-plans_delete" on storage.objects for delete
  using (bucket_id = 'lecture-plans' and public.is_admin());

-- 완료: 관리자가 강사별·대상별·영역별로 계획서를 등록하고, 본문은 AI 채점에 쓰인다.
