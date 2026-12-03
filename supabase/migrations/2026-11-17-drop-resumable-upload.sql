-- ============================================================
-- 쓰지 않는 이어올리기(TUS) 흔적을 걷어낸다 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 왜 지우나 (공개 전 전문가 2차 검토, 1차 질문에 대한 답변):
--   이어올리기는 재개형 멀티파트에서 문제가 있어 쓰지 않기로 했고, 실제 업로드는
--   표준 업로드(supabase-js) 하나로만 돈다. 구현(tusUpload)은 호출되는 곳이 없었다.
--
--   전문가 답변: "현재 일반 업로드를 유지하고 미사용임을 안내한 상태라면 이번 공개를
--   위해 새 이어올리기 기능을 만들 필요는 없습니다. (…) 정리할 때는 호출뿐 아니라
--   빌드·잠금파일·멀티파트 SQL 의존성도 확인해 함께 제거하세요."
--
--   그래서 셋을 한꺼번에 걷어냈다:
--     web/src/lib/upload.ts   — tusUpload 구현 삭제
--     web/package.json        — tus-js-client 의존성 삭제(잠금파일 포함)
--     이 파일                 — 멀티파트 테이블의 RLS 정책 삭제
--
--   2026-09-13-storage-resumable-rls.sql 은 **지우지 않는다.** 이미 운영 DB에 적용된
--   기록이고, 새로 설치할 때도 파일명 순서대로 적용된 뒤 이 파일이 되돌린다.
--   역사를 고쳐 쓰는 대신 뒤에서 정리하는 편이 추적이 쉽다.
--
--   되살리려면: 이 파일을 적용하지 않거나, 정책을 다시 만들고 클라이언트 구현을
--   새로 작성해야 한다. 지원하지 않는 기능이므로 재활성화 전에는 권한 확인과
--   중단·재시도 시험을 거쳐야 한다.
-- ============================================================

do $$
begin
  -- 멀티파트 표 자체가 없는 환경(일반 PostgreSQL 등)에서는 조용히 건너뛴다.
  if to_regclass('storage.s3_multipart_uploads') is not null then
    execute 'drop policy if exists "mpu_audio_own" on storage.s3_multipart_uploads';
  end if;
  if to_regclass('storage.s3_multipart_uploads_parts') is not null then
    execute 'drop policy if exists "mpup_audio_own" on storage.s3_multipart_uploads_parts';
  end if;
end $$;

-- 점검: 아래가 0이어야 한다.
--  select count(*) from pg_policies
--   where schemaname='storage' and policyname in ('mpu_audio_own','mpup_audio_own');

-- 완료: 이어올리기 경로는 코드·의존성·정책 모두에서 사라졌다. 업로드는 표준 업로드 하나다.
