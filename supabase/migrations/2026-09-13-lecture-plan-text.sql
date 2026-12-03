-- ============================================================
-- lectures.plan_text 보장 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 왜 필요한가:
--  - 코드 곳곳이 lectures.plan_text를 읽고(관리자 검토화면·워커 채점) 쓰는데,
--    이 컬럼을 '만드는' DDL이 저장소 어디에도 없었음(setup.sql의 lectures 정의에 없음).
--    t1-permissions가 이 컬럼에 grant를 걸고 있어, 컬럼이 없으면 그 마이그레이션부터 실패함.
--  - 운영 DB에는 수동으로 들어가 있는 것으로 보이나, 새 환경을 만들면 재현되지 않음.
--    (AI 채점 29항목 중 계획서 연계 4개가 이 값에 걸려 있어 조용히 비면 안 되는 자리)
--  - add column if not exists라 이미 있으면 아무 일도 일어나지 않음.
-- ============================================================
alter table public.lectures add column if not exists plan_text text;

-- 강사가 업로드 화면에서 계획서를 적을 수 있어야 함(T1의 컬럼 제한 정책 유지).
-- audio_path는 넣지 않는다 — 클라이언트가 고칠 수 있으면 남의 파일 경로를 적어 넣고
-- 자기 강의를 지워 남의 녹음까지 파기시킬 수 있다. 경로는 소유권을 검증하는
-- register_upload(SECURITY DEFINER)로만 기록한다. (2026-11-11-audio-path-ownership.sql)
grant update (title, lecture_date, age_group, topic_id, plan_text) on public.lectures to authenticated;

-- 완료: lectures.plan_text 컬럼 보장 + 강사 수정 권한.
