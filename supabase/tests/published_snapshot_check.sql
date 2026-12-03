-- ============================================================
-- 공개 스냅샷 분리 확인 — 2차 검토 1-4 의 '수정 후 확인' 기준
--
-- 실행: Supabase SQL Editor 에 전체를 붙여넣고 Run
-- ⚠️ 임시 데이터로 시험한 뒤 전부 되돌린다(begin … rollback).
--
-- ℹ️ Supabase SQL Editor 가 실행 전에 경고를 띄웁니다. **「Run without RLS」** 를 누르세요.
--    · "destructive operations" — 맞습니다. 임시 데이터를 실제로 넣고 지워 보며
--      시험합니다. 다만 맨 앞이 begin, 맨 끝이 rollback 이라 끝나면 전부 되돌아갑니다.
--      실제 강의·평가 데이터는 건드리지 않습니다.
--    · "creates a table without enabling RLS" — 검사 결과를 모으는 임시 표(_r)입니다.
--      이 SQL 창 세션에서만 존재하다 rollback 과 함께 사라지므로 RLS 가 필요 없습니다.
--
-- 확인 기준(전문가 문구): "화자·전사 저장 후 재공개 전에는 이전 승인본만 보이거나
-- 조회가 차단됨. 직접 전사/분석 조회도 같은 기준 적용."
--
-- 통과 기준: 마지막 표의 모든 줄이 ✅.
-- ============================================================
begin;

insert into auth.users (id, email) values
  ('00000000-dead-0000-0000-00000000e001','selftest-inst3@example.invalid'),
  ('00000000-dead-0000-0000-00000000e0ad','selftest-admin3@example.invalid');
insert into public.profiles (id, name, role) values
  ('00000000-dead-0000-0000-00000000e001','자가검사 강사3','instructor'),
  ('00000000-dead-0000-0000-00000000e0ad','자가검사 관리자3','admin')
on conflict (id) do update set role = excluded.role;

insert into public.rubrics (id, version, title, content, is_active)
values ('00000000-dead-0000-0000-00000000e0b1', 9997, '자가검사 루브릭3', '{"items":[]}'::jsonb, false);

insert into public.lectures (id, instructor_id, title, age_group, topic_id, lecture_date, status)
values ('00000000-dead-0000-0000-00000000e1ec','00000000-dead-0000-0000-00000000e001',
        '자가검사 강의3','elementary',(select id from public.topics order by id limit 1),
        current_date,'completed');

-- 승인된 내용
insert into public.transcripts (lecture_id, segments, corrected_segments)
values ('00000000-dead-0000-0000-00000000e1ec',
        '[{"id":"seg-0","text":"승인된 내용","start":0,"end":1}]'::jsonb, null);
insert into public.analysis (lecture_id, metrics)
values ('00000000-dead-0000-0000-00000000e1ec', '{"wpm": 100}'::jsonb);
insert into public.evaluations (lecture_id, rubric_id, status, version, stale)
values ('00000000-dead-0000-0000-00000000e1ec','00000000-dead-0000-0000-00000000e0b1','in_review',0,false);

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
declare v_ver int;
begin
  perform pg_temp.login('00000000-dead-0000-0000-00000000e0ad');
  select version into v_ver from public.evaluations where lecture_id='00000000-dead-0000-0000-00000000e1ec';
  perform public.publish_report('00000000-dead-0000-0000-00000000e1ec', v_ver, '{"items":[]}'::jsonb);

  insert into _r values (1, '[1-4] 공개 시 전사 스냅샷이 기록된다',
    (select published_segments->0->>'text' = '승인된 내용'
       from public.transcripts where lecture_id='00000000-dead-0000-0000-00000000e1ec'));
  insert into _r values (2, '[1-4] 공개 시 지표 스냅샷이 기록된다',
    (select published_metrics->>'wpm' = '100'
       from public.analysis where lecture_id='00000000-dead-0000-0000-00000000e1ec'));

  -- ── 공개 뒤 관리자가 화자 확인을 저장한다(= 작업본이 바뀐다) ──────────
  perform public.confirm_speakers(
    '00000000-dead-0000-0000-00000000e1ec',
    '[{"id":"role:teacher","role":"teacher","isTeacher":true,"count":1}]'::jsonb,
    '[{"id":"seg-0","text":"아직 승인 안 된 작업본","start":0,"end":1,"role":"teacher"}]'::jsonb);
  -- 지표도 다시 계산돼 바뀌었다고 가정
  perform public.save_analysis_metrics(
    '00000000-dead-0000-0000-00000000e1ec', '{"wpm": 999}'::jsonb, null);

  insert into _r values (3, '[1-4] 작업본은 바뀌었다(전사)',
    (select corrected_segments->0->>'text' = '아직 승인 안 된 작업본'
       from public.transcripts where lecture_id='00000000-dead-0000-0000-00000000e1ec'));
  insert into _r values (4, '[1-4] 그래도 공개 스냅샷은 그대로(전사)',
    (select published_segments->0->>'text' = '승인된 내용'
       from public.transcripts where lecture_id='00000000-dead-0000-0000-00000000e1ec'));
  insert into _r values (5, '[1-4] 그래도 공개 스냅샷은 그대로(지표)',
    (select published_metrics->>'wpm' = '100'
       from public.analysis where lecture_id='00000000-dead-0000-0000-00000000e1ec'));
  insert into _r values (6, '[1-4] 공개 상태는 confirmed 로 유지(강사가 리포트를 계속 본다)',
    (select status='confirmed' from public.evaluations where lecture_id='00000000-dead-0000-0000-00000000e1ec'));
end $$;

-- ── 강사가 REST 로 직접 물었을 때 작업본 열이 나오는가 ──────────────────
do $$
declare v_blocked boolean := false;
begin
  perform pg_temp.login('00000000-dead-0000-0000-00000000e001');
  set local role authenticated;
  begin
    perform corrected_segments from public.transcripts
     where lecture_id='00000000-dead-0000-0000-00000000e1ec';
  exception when insufficient_privilege then v_blocked := true;
  end;
  reset role;
  insert into _r values (7, '[1-4] 강사의 전사 작업본 직접 조회가 권한으로 막힘', v_blocked);
end $$;

do $$
declare v_blocked boolean := false;
begin
  perform pg_temp.login('00000000-dead-0000-0000-00000000e001');
  set local role authenticated;
  begin
    perform metrics from public.analysis
     where lecture_id='00000000-dead-0000-0000-00000000e1ec';
  exception when insufficient_privilege then v_blocked := true;
  end;
  reset role;
  insert into _r values (8, '[1-4] 강사의 지표 작업본 직접 조회가 권한으로 막힘', v_blocked);
end $$;

-- ── 강사가 공개 스냅샷은 읽을 수 있어야 한다(리포트가 비면 안 된다) ──────
do $$
declare v_txt text;
begin
  perform pg_temp.login('00000000-dead-0000-0000-00000000e001');
  set local role authenticated;
  select published_segments->0->>'text' into v_txt from public.transcripts
   where lecture_id='00000000-dead-0000-0000-00000000e1ec';
  reset role;
  insert into _r values (9, '[1-4] 강사는 공개 스냅샷을 읽을 수 있다', v_txt = '승인된 내용');
end $$;

-- ── 관리자 전용 함수는 작업본을 돌려준다 ────────────────────────────────
do $$
declare v jsonb;
begin
  perform pg_temp.login('00000000-dead-0000-0000-00000000e0ad');
  v := public.admin_get_review('00000000-dead-0000-0000-00000000e1ec');
  insert into _r values (10, '[1-4] 관리자 함수는 전사 작업본을 돌려준다',
    v->'transcript'->'corrected_segments'->0->>'text' = '아직 승인 안 된 작업본');
  insert into _r values (11, '[1-4] 관리자 함수는 지표 작업본을 돌려준다',
    v->'analysis'->'metrics'->>'wpm' = '999');
end $$;

-- ── 강사가 관리자 함수를 직접 부르면 막혀야 한다 ────────────────────────
do $$
declare v_msg text := '';
begin
  perform pg_temp.login('00000000-dead-0000-0000-00000000e001');
  begin
    perform public.admin_get_review('00000000-dead-0000-0000-00000000e1ec');
  exception when others then v_msg := sqlerrm;
  end;
  insert into _r values (12, '[1-4] 강사가 관리자 함수를 부르면 FORBIDDEN', v_msg like 'FORBIDDEN%');
end $$;

-- ── 다시 공개하면 비로소 스냅샷이 갱신된다 ──────────────────────────────
do $$
declare v_ver int;
begin
  perform pg_temp.login('00000000-dead-0000-0000-00000000e0ad');
  select version into v_ver from public.evaluations where lecture_id='00000000-dead-0000-0000-00000000e1ec';
  perform public.publish_report('00000000-dead-0000-0000-00000000e1ec', v_ver, '{"items":[]}'::jsonb);
  insert into _r values (13, '[1-4] 재공개하면 스냅샷이 새 내용으로 갱신된다',
    (select published_segments->0->>'text' = '아직 승인 안 된 작업본'
       from public.transcripts where lecture_id='00000000-dead-0000-0000-00000000e1ec'));
end $$;

select
  count(*) filter (where ok)     as pass,
  count(*) filter (where not ok) as fail,
  count(*)                       as total,
  coalesce(string_agg(name, '  /  ' order by ord) filter (where not ok),
           '(없음 — 전부 통과)')  as "실패한 검사"
from _r;

rollback;
