-- ============================================================
-- T2: 공통 데이터 규격 (델타 마이그레이션 · 추가 전용/안전)
-- ⚠️ setup.sql 재실행 금지. 이 파일만 SQL Editor에 붙여넣고 Run. 멱등적.
-- ============================================================

-- 전사 문서 규격 필드 추가
alter table public.transcripts add column if not exists language text;                                   -- STT 제공 언어(미제공 시 null; 임의 생성 금지)
alter table public.transcripts add column if not exists correction_log jsonb not null default '[]'::jsonb; -- 사람(관리자) 수정 이력
alter table public.transcripts add column if not exists schema_version int not null default 1;            -- 입력(스키마) 버전

-- 관리자 교정 시 correction_log도 갱신 가능하도록 컬럼 권한 확장 (RLS tr_admin_update가 관리자만 허용)
grant update (corrected_segments, correction_log) on public.transcripts to authenticated;

-- 기존 데이터 변환: 데모 중국 전사는 STT가 'ko'를 제공했으므로 백필(임의 생성 아님).
--   (현재 transcripts에는 중국 강의 1건만 존재. 언어가 확인되지 않은 행은 null 유지.)
update public.transcripts t
set language = 'ko'
from public.lectures l
where t.lecture_id = l.id and l.title like '중국의 숫자%' and t.language is null;

-- 완료: language / correction_log / schema_version 추가, 관리자 교정 이력 기록 가능
