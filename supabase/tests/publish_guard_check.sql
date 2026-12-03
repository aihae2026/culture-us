-- ============================================================
-- 공개 차단 동작 확인 — 2차 검토 3-1 의 '수정 후 확인' 기준
--
-- 실행: Supabase SQL Editor 에 전체를 붙여넣고 Run
--       (psql -f supabase/tests/publish_guard_check.sql 도 동일)
--
-- ⚠️ 임시 데이터로 실제 동작을 시험한 뒤 전부 되돌린다(begin … rollback).
--    운영 DB에서 돌려도 데이터가 남지 않는다.
--
-- ℹ️ Supabase SQL Editor 가 실행 전에 경고를 띄웁니다. **「Run without RLS」** 를 누르세요.
--    · "destructive operations" — 맞습니다. 임시 데이터를 실제로 넣고 지워 보며
--      시험합니다. 다만 맨 앞이 begin, 맨 끝이 rollback 이라 끝나면 전부 되돌아갑니다.
--      실제 강의·평가 데이터는 건드리지 않습니다.
--    · "creates a table without enabling RLS" — 검사 결과를 모으는 임시 표(_r)입니다.
--      이 SQL 창 세션에서만 존재하다 rollback 과 함께 사라지므로 RLS 가 필요 없습니다.
--
-- 시험하는 두 경로(전문가가 지적한 빠져나가는 길):
--   ㉮ 전사 수정 → 임시 저장 → 재계산 실패 → 즉시 공개
--   ㉯ 재계산 실패 후 새로고침 → 저장된 교정본으로 재진입 → 공개
--   두 경우 모두 publish_report 가 STALE 로 막아야 한다.
--
-- 통과 기준: 마지막 표의 모든 줄이 ✅.
-- ============================================================
begin;

insert into auth.users (id, email) values
  ('00000000-dead-0000-0000-00000000d0ad','selftest-admin2@example.invalid');
insert into public.profiles (id, name, role) values
  ('00000000-dead-0000-0000-00000000d0ad','자가검사 관리자','admin')
on conflict (id) do update set role = 'admin';

insert into public.rubrics (id, version, title, content, is_active)
values ('00000000-dead-0000-0000-00000000d0b1', 9998, '자가검사 루브릭2', '{"items":[]}'::jsonb, false);

insert into public.lectures (id, instructor_id, title, age_group, topic_id, lecture_date, status)
values ('00000000-dead-0000-0000-00000000d1ec','00000000-dead-0000-0000-00000000d0ad',
        '자가검사 강의2','elementary',(select id from public.topics order by id limit 1),
        current_date,'completed');

insert into public.transcripts (lecture_id, segments, corrected_segments)
values ('00000000-dead-0000-0000-00000000d1ec',
        '[{"id":"seg-0","text":"처음","start":0,"end":1}]'::jsonb, null);

insert into public.evaluations (lecture_id, rubric_id, status, version, stale)
values ('00000000-dead-0000-0000-00000000d1ec','00000000-dead-0000-0000-00000000d0b1',
        'in_review', 0, false);

-- ── 신원 흉내 도우미 ────────────────────────────────────────────────
-- '지금 요청한 사람'을 바꾼다. 세 군데를 모두 맞춰야 한다:
--   app.user_id            — 일반 PostgreSQL 용 호환 계층(gcp/00-compat.sql)이 읽는다
--   request.jwt.claim.sub  — Supabase 의 auth.uid() 가 **가장 먼저** 보는 값
--   request.jwt.claims     — 위 값이 없을 때 보는 값
-- ⚠️ 셋 중 하나만 바꾸면 안 된다. request.jwt.claim.sub 가 우선하므로, 그것만
--    남아 있으면 뒤에 누구로 바꾸든 계속 앞사람으로 인식된다(실제로 겪은 일이다).
create or replace function pg_temp.login(p_uid uuid) returns void
language plpgsql as $fn$
begin
  perform set_config('app.user_id',           p_uid::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid::text, 'role', 'authenticated')::text, true);
end $fn$;

create temporary table _r (ord int, name text, ok boolean) on commit drop;

do $$
declare v_ver int; v_stale boolean; v_msg text;
begin
  perform pg_temp.login('00000000-dead-0000-0000-00000000d0ad');

  -- ── ㉮ 전사를 고쳐 임시 저장한다(화면의 '임시 저장') ──────────────
  select (public.save_review(
            '00000000-dead-0000-0000-00000000d1ec', 0, '{"items":[]}'::jsonb,
            '[{"id":"seg-0","text":"고친 내용","start":0,"end":1}]'::jsonb,
            'transcript')->>'version')::int into v_ver;
  select stale into v_stale from public.evaluations
   where lecture_id='00000000-dead-0000-0000-00000000d1ec';
  insert into _r values (1, '[3-1] 전사를 저장하면 재계산 대기(stale)가 선다', v_stale);

  -- ── 재계산이 실패했다고 가정한다(save_analysis_metrics 를 부르지 않는다) ──
  -- 화면이 공개 직전에 보내는 '검수 저장'. 예전엔 이것이 stale 을 꺼 버렸다.
  select (public.save_review(
            '00000000-dead-0000-0000-00000000d1ec', v_ver, '{"items":[]}'::jsonb,
            null, 'evaluation')->>'version')::int into v_ver;
  select stale into v_stale from public.evaluations
   where lecture_id='00000000-dead-0000-0000-00000000d1ec';
  insert into _r values (2, '[3-1] 검수 저장(evaluation)으로는 stale 이 꺼지지 않는다', v_stale);

  -- 공개 시도 → STALE 로 막혀야 한다
  v_msg := '';
  begin
    perform public.publish_report('00000000-dead-0000-0000-00000000d1ec', v_ver, '{"items":[]}'::jsonb);
  exception when others then v_msg := sqlerrm;
  end;
  insert into _r values (3, '[3-1] ㉮ 재계산 실패 후 즉시 공개가 STALE 로 막힘',
                         v_msg like 'STALE%');

  -- ── ㉯ 새로고침 후 재진입: 전사는 이미 저장돼 있어 '변경 없음'으로 보인다 ──
  -- 화면이 전사를 다시 보내지 않고 검수 저장만 한 뒤 공개하는 경우.
  select version into v_ver from public.evaluations
   where lecture_id='00000000-dead-0000-0000-00000000d1ec';
  select (public.save_review(
            '00000000-dead-0000-0000-00000000d1ec', v_ver, '{"items":[]}'::jsonb,
            null, 'evaluation')->>'version')::int into v_ver;
  v_msg := '';
  begin
    perform public.publish_report('00000000-dead-0000-0000-00000000d1ec', v_ver, '{"items":[]}'::jsonb);
  exception when others then v_msg := sqlerrm;
  end;
  insert into _r values (4, '[3-1] ㉯ 새로고침 후 재진입해도 공개가 STALE 로 막힘',
                         v_msg like 'STALE%');

  -- ── 재계산이 성공하면 비로소 공개된다 ─────────────────────────────
  perform public.save_analysis_metrics(
    '00000000-dead-0000-0000-00000000d1ec', '{"wpm": 120}'::jsonb, '{"source":"selftest"}'::jsonb);
  select stale into v_stale from public.evaluations
   where lecture_id='00000000-dead-0000-0000-00000000d1ec';
  insert into _r values (5, '[3-1] 재계산 성공이 stale 을 내린다(유일한 해제 경로)', not v_stale);

  select version into v_ver from public.evaluations
   where lecture_id='00000000-dead-0000-0000-00000000d1ec';
  v_msg := '';
  begin
    perform public.publish_report('00000000-dead-0000-0000-00000000d1ec', v_ver, '{"items":[]}'::jsonb);
  exception when others then v_msg := sqlerrm;
  end;
  insert into _r values (6, '[3-1] 재계산이 성공한 뒤에는 정상 공개된다', v_msg = '');
  insert into _r values (7, '[3-1] 공개 후 상태가 confirmed',
    (select status='confirmed' from public.evaluations
      where lecture_id='00000000-dead-0000-0000-00000000d1ec'));
end $$;

select
  count(*) filter (where ok)     as pass,
  count(*) filter (where not ok) as fail,
  count(*)                       as total,
  coalesce(string_agg(name, '  /  ' order by ord) filter (where not ok),
           '(없음 — 전부 통과)')  as "실패한 검사"
from _r;

rollback;
