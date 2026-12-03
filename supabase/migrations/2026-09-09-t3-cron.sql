-- ============================================================
-- T3 Cron 배선 (선택/별도 적용) — 영속 jobs 테이블 기준 주기 복구 + 일꾼 깨우기
-- 전제: pg_cron, pg_net 확장 사용 가능 + worker Edge Function 배포 완료.
-- ⚠️ 아래 <PROJECT_REF>를 실제 프로젝트 참조로 바꾸고 실행. 내부 비밀은 DB에서 읽어 헤더로만 전달(노출 금지).
-- 확장이 없거나 함수 미배포면 이 파일은 건너뛰어도 엔진 자체는 동작(수동 호출 가능).
-- ============================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 1) 매 분: 멈춘 실행 회수(리스 만료) — DB만으로도 복구 보장
select cron.schedule('t3-reclaim', '* * * * *', $$ select public.reclaim_expired_jobs(); $$);

-- 2) 매 분: worker Edge Function 깨우기(내부 비밀을 헤더로). pg_net 비동기 호출.
--    URL/비밀을 코드에 박지 않고 internal_secrets에서 읽음.
select cron.schedule('t3-wake-worker', '* * * * *', $$
  select net.http_post(
    url     := 'https://<PROJECT_REF>.supabase.co/functions/v1/worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select value from public.internal_secrets where name = 'worker_invoke')
    ),
    body    := '{}'::jsonb
  );
$$);

-- 3) 매 10분: 파일↔DB 불일치 복구(유실된 업로드/작업 재생성)
-- ⚠️ 자동 복구(reconcile_lectures(false))는 **기본으로 켜지 않는다.**
--    복구는 '파일은 있는데 작업이 없는' 강의를 찾아 처리 대기에 올리는 일이다.
--    무엇이 왜 어긋났는지 모르는 채 자동으로 작업을 거는 것은 위험하다 —
--    경로가 잘못 들어간 강의까지 함께 처리될 수 있기 때문이다.
--    (2026-11-25-audio-owner-match.sql 이 소유자 대조를 넣었지만, 그래도 켜는 것은
--     사람이 상황을 보고 정할 일이다. 활성화 조건은 README 에 적어 두었다.)
--    켜려면 아래 주석을 풀고 실행:
-- select cron.schedule('t3-reconcile', '*/10 * * * *', $$ select public.reconcile_lectures(false); $$);

-- 해제하려면:
--   select cron.unschedule('t3-reclaim');
--   select cron.unschedule('t3-wake-worker');
--   select cron.unschedule('t3-reconcile');
