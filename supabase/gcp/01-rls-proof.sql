-- 권한 규칙(RLS)이 일반 PostgreSQL에서도 그대로 동작하는지 확인하는 검사.
--
-- 이걸 왜 두는가: 이전 작업에서 가장 위험한 것은 '권한이 조용히 풀리는 것'이다.
-- 화면은 멀쩡해 보이는데 A강사가 B강사의 리포트를 볼 수 있는 상태가 되면,
-- 아무도 모르는 채로 사고가 난다. 그래서 '되는 것'이 아니라 '막히는 것'을 확인한다.
--
-- 쓰는 법: 00-compat.sql → setup.sql(+마이그레이션) 을 올린 새 DB에서
--   psql -f 01-rls-proof.sql
-- 기대 결과는 파일 맨 아래 주석 참고.
--
-- ⚠️ 앱이 반드시 지켜야 할 규칙(이 검사에서 드러난 것):
--   set_config('app.user_id', ..., true) 의 true는 '이 트랜잭션 안에서만'이라는 뜻이다.
--   따라서 **사용자 심기와 질의가 같은 트랜잭션 안에** 있어야 한다.
--   깜빡하면 데이터가 새는 게 아니라 아무것도 안 보인다(안전한 쪽으로 실패).

\set A '11111111-1111-1111-1111-111111111111'
\set B '22222222-2222-2222-2222-222222222222'

\echo '── ① 사용자를 안 심었을 때 ──'
begin; set role authenticated;
  select coalesce(string_agg(title, ', '), '(아무것도 안 보임)') as "보이는 강의" from public.lectures;
commit;

\echo '── ② 강사A ──'
begin; set role authenticated;
  select set_config('app.user_id', :'A', true);
  select auth.uid() as "내 id", coalesce(string_agg(title, ', '), '(없음)') as "보이는 강의"
  from public.lectures group by 1;
commit;

\echo '── ③ 강사B ──'
begin; set role authenticated;
  select set_config('app.user_id', :'B', true);
  select coalesce(string_agg(title, ', '), '(없음)') as "보이는 강의" from public.lectures;
commit;

\echo '── ④ 깨진 값을 심었을 때 ──'
begin; set role authenticated;
  select set_config('app.user_id', 'not-a-uuid', true);
  select coalesce(string_agg(title, ', '), '(아무것도 안 보임)') as "보이는 강의" from public.lectures;
commit;

\echo '── ⑤ 강사A가 강사B 강의를 고치려 할 때 (UPDATE 0 이면 막힌 것) ──'
begin; set role authenticated;
  select set_config('app.user_id', :'A', true);
  update public.lectures set title='가로챘다' where title='B의 강의';
commit;

\echo '── ⑥ 트랜잭션이 끝나면 자동으로 지워지는가 (다음 요청에 안 새는가) ──'
begin; set role authenticated;
  select coalesce(auth.uid()::text, '(비어 있음 — 안전)') as "이전 요청 값이 남았나";
commit;

-- ── 기대 결과 (2026-09-15 PostgreSQL 16.13에서 실측) ──────────
-- ① 사용자를 안 심음            → (아무것도 안 보임)
-- ② 강사A                        → A의 강의
-- ③ 강사B                        → B의 강의
-- ④ 깨진 값('not-a-uuid')        → (아무것도 안 보임)
-- ⑤ A가 B의 강의 수정 시도       → UPDATE 0   (막힘)
-- ⑥ 트랜잭션 종료 후             → (비어 있음 — 다음 요청에 안 샘)
--
-- 하나라도 다르면 이전을 진행하지 말 것.
