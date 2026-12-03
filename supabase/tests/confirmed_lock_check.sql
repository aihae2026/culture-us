-- ============================================================
-- 확정 강의 잠금 동작 확인 — 2차 검토 1-1 · 1-2 의 '수정 후 확인' 기준
--
-- 실행: Supabase SQL Editor 에 전체를 붙여넣고 Run
--       (psql -f supabase/tests/confirmed_lock_check.sql 도 동일)
--
-- ⚠️ 이 파일은 임시 데이터를 넣어 실제로 동작을 시험한 뒤 **전부 되돌린다**
--    (begin … rollback). 운영 DB에서 돌려도 데이터가 남지 않는다.
--
-- ℹ️ Supabase SQL Editor 가 실행 전에 경고를 띄웁니다. **「Run without RLS」** 를 누르세요.
--    · "destructive operations" — 맞습니다. 임시 데이터를 실제로 넣고 지워 보며
--      시험합니다. 다만 맨 앞이 begin, 맨 끝이 rollback 이라 끝나면 전부 되돌아갑니다.
--      실제 강의·평가 데이터는 건드리지 않습니다.
--    · "creates a table without enabling RLS" — 검사 결과를 모으는 임시 표(_r)입니다.
--      이 SQL 창 세션에서만 존재하다 rollback 과 함께 사라지므로 RLS 가 필요 없습니다.
--
-- 통과 기준: 마지막 표의 모든 줄이 ✅.
--
-- 참고 — 등록되지 않은 '고아' 업로드:
--   강사는 어차피 직접 지울 수 없다. 조회 정책 audio_sel 이 '확정된 본인 강의의
--   녹음'만 열어 주므로, 등록 전 파일은 읽히지도 않고 따라서 지워지지도 않는다
--   (PostgreSQL 은 WHERE 가 붙은 DELETE 에 조회 정책도 함께 적용한다).
--   고아 파일 정리는 delete_lecture · purge_expired_audio 가 storage_deletions
--   대기표에 넣고 워커가 처리한다. 이 파일이 시험하는 범위 밖이다.
-- ============================================================
begin;

-- 권한 검사가 실제로 걸리도록 '강사'와 '관리자'를 각각 만든다.
insert into auth.users (id, email) values
  ('00000000-dead-0000-0000-00000000c001','selftest-instructor@example.invalid'),
  ('00000000-dead-0000-0000-00000000c0ad','selftest-admin@example.invalid');
-- auth.users 에 트리거가 걸려 있어 profiles 행은 이미 만들어진다. 역할만 맞춘다.
insert into public.profiles (id, name, role) values
  ('00000000-dead-0000-0000-00000000c001','자가검사 강사','instructor'),
  ('00000000-dead-0000-0000-00000000c0ad','자가검사 관리자','admin')
on conflict (id) do update set name = excluded.name, role = excluded.role;

insert into public.rubrics (id, version, title, content, is_active)
values ('00000000-dead-0000-0000-00000000c0b1', 9999, '자가검사 루브릭', '{"items":[]}'::jsonb, false);

insert into public.lectures (id, instructor_id, title, age_group, topic_id, lecture_date, status, audio_path)
values ('00000000-dead-0000-0000-00000000c1ec','00000000-dead-0000-0000-00000000c001',
        '자가검사 강의','elementary',(select id from public.topics order by id limit 1),
        current_date,'completed',
        '00000000-dead-0000-0000-00000000c001/00000000-dead-0000-0000-00000000c1ec.mp3');

insert into public.evaluations (lecture_id, rubric_id, status, final, version)
values ('00000000-dead-0000-0000-00000000c1ec','00000000-dead-0000-0000-00000000c0b1',
        'confirmed','{"items":[]}'::jsonb, 3);

-- 이미 처리가 끝난 작업 행(재처리가 막히던 원인을 재현한다)
insert into public.jobs (lecture_id, stage, status) values
  ('00000000-dead-0000-0000-00000000c1ec','validate','succeeded'),
  ('00000000-dead-0000-0000-00000000c1ec','transcribe','succeeded'),
  ('00000000-dead-0000-0000-00000000c1ec','analyze','succeeded'),
  ('00000000-dead-0000-0000-00000000c1ec','evaluate','succeeded');

-- 저장소 객체 둘: 확정 강의의 현재 녹음 / 확장자만 다른 교체본(1-1 의 핵심)
insert into storage.objects (bucket_id, name, owner, metadata) values
  ('lecture-audio','00000000-dead-0000-0000-00000000c001/00000000-dead-0000-0000-00000000c1ec.mp3',
   '00000000-dead-0000-0000-00000000c001','{"size": 999}'::jsonb),
  ('lecture-audio','00000000-dead-0000-0000-00000000c001/00000000-dead-0000-0000-00000000c1ec.m4a',
   '00000000-dead-0000-0000-00000000c001','{"size": 12345}'::jsonb);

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

create temporary table _r (ord int, name text, ok boolean, skipped boolean default false) on commit drop;

-- ── [1-1] 강사는 확정 강의의 녹음을 교체할 수 없다 ─────────────────
do $$
declare v_msg text := '';
begin
  perform pg_temp.login('00000000-dead-0000-0000-00000000c001');
  begin
    perform public.register_upload(
      '00000000-dead-0000-0000-00000000c1ec',
      '00000000-dead-0000-0000-00000000c001/00000000-dead-0000-0000-00000000c1ec.m4a');
  exception when others then v_msg := sqlerrm;
  end;
  insert into _r values (1, '[1-1] 강사의 확정 녹음 교체가 CONFIRMED_LOCKED 로 막힘',
                         v_msg like 'CONFIRMED_LOCKED%');
  insert into _r values (2, '[1-1] 막힌 뒤 audio_path 가 그대로',
    (select audio_path like '%.mp3' from public.lectures
      where id='00000000-dead-0000-0000-00000000c1ec'));
  insert into _r values (3, '[1-1] 막힌 뒤 공개(confirmed) 가 그대로',
    (select status = 'confirmed' from public.evaluations
      where lecture_id='00000000-dead-0000-0000-00000000c1ec'));
end $$;

-- ── [1-2] 강사는 확정 녹음을 Storage 에서 직접 지울 수 없다 ────────
--    '읽기'와 '지우기'를 함께 본다. 읽기가 되는데 지우기가 0행이어야,
--    막은 주체가 삭제 정책임이 분명해진다. (둘 다 0이면 조회 정책이 막은 것이라
--     삭제 정책을 고쳤는지 알 수 없다 — 이 구분이 없으면 검사가 거짓 통과한다.)
do $$
declare v_n int; v_readable int; v_platform_blocks boolean;
begin
  perform pg_temp.login('00000000-dead-0000-0000-00000000c001');

  -- Supabase 는 storage.objects 에 protect_objects_delete 라는 **명령문 단위**
  -- 트리거를 걸어 둔다. SQL 로 직접 지우는 것을 아예 금지하는 장치이고,
  -- 명령문 단위라 RLS 가 모든 행을 막아 0행이어도 그냥 오류를 낸다.
  -- 그래서 Supabase 에서는 이 시험을 할 수 없다 — 건너뛰고 그 사실을 적는다.
  -- 실제 삭제 경로인 Storage API 는 이 트리거를 거치지 않고 RLS 의 통제를 받으므로,
  -- 정책이 제대로 걸렸는지는 security_selftest.sql 이 확인한다
  --   ('[2차 1-2] 녹음 삭제 정책이 확정 강의를 제외함').
  v_platform_blocks := exists (
    select 1 from pg_trigger
     where tgrelid = 'storage.objects'::regclass and not tgisinternal
       and tgname = 'protect_objects_delete');

  set local role authenticated;
  select count(*) into v_readable from storage.objects
   where bucket_id='lecture-audio'
     and name='00000000-dead-0000-0000-00000000c001/00000000-dead-0000-0000-00000000c1ec.mp3';
  if not v_platform_blocks then
    delete from storage.objects
     where bucket_id='lecture-audio'
       and name='00000000-dead-0000-0000-00000000c001/00000000-dead-0000-0000-00000000c1ec.mp3';
    get diagnostics v_n = row_count;
  end if;
  reset role;

  insert into _r values (4, '[1-2] 확정 녹음을 강사가 읽을 수는 있음(조회 정책은 그대로)',
                         v_readable = 1, false);
  if v_platform_blocks then
    insert into _r values (5,
      '[1-2] 직접 삭제 시험 — Supabase 가 SQL 직접 삭제를 아예 금지해 건너뜀'
      || ' (정책 자체는 security_selftest.sql 에서 확인)', true, true);
  else
    insert into _r values (5, '[1-2] 그런데 직접 삭제는 0행으로 막힘(삭제 정책이 막는다)',
                           v_n = 0, false);
  end if;
end $$;

-- ── [1-1] 관리자 교체는 '공개 해제 + 처음부터 재처리 + 옛 파일 파기' ──
do $$
begin
  perform pg_temp.login('00000000-dead-0000-0000-00000000c0ad');
  perform public.register_upload(
    '00000000-dead-0000-0000-00000000c1ec',
    '00000000-dead-0000-0000-00000000c001/00000000-dead-0000-0000-00000000c1ec.m4a');

  insert into _r values (6, '[1-1] 관리자 교체 후 공개가 내려가고 재검수 표시',
    (select status='in_review' and stale from public.evaluations
      where lecture_id='00000000-dead-0000-0000-00000000c1ec'));
  insert into _r values (7, '[1-1] 관리자 교체 후 audio_path 가 새 파일',
    (select audio_path like '%.m4a' from public.lectures
      where id='00000000-dead-0000-0000-00000000c1ec'));
  insert into _r values (8, '[1-1] 관리자 교체 후 validate 한 건만 대기(처음부터 재처리)',
    (select count(*)=1 and bool_and(stage='validate' and status='queued')
       from public.jobs where lecture_id='00000000-dead-0000-0000-00000000c1ec'));
  insert into _r values (9, '[1-1] 관리자 교체 후 옛 파일이 파기 대기표에 들어감',
    exists (select 1 from public.storage_deletions
             where path='00000000-dead-0000-0000-00000000c001/00000000-dead-0000-0000-00000000c1ec.mp3'
               and reason='register_upload_replace'));
end $$;

-- ── 요약 ───────────────────────────────────────────────────────────
select
  count(*) filter (where ok and not skipped)  as pass,
  count(*) filter (where not ok)              as fail,
  count(*) filter (where skipped)             as "건너뜀",
  count(*)                                    as total,
  coalesce(string_agg(name, '  /  ' order by ord) filter (where not ok),
           '(없음 — 전부 통과)')               as "실패한 검사",
  coalesce(string_agg(name, '  /  ' order by ord) filter (where skipped),
           '(없음)')                            as "건너뛴 검사"
from _r;

rollback;   -- ⚠️ 위에서 넣은 임시 데이터를 전부 되돌린다
