-- ============================================================
-- 녹음 소유자 대조 확인 — 최종 검토 1·3 의 '수정 후 확인' 기준
--
-- 실행: Supabase SQL Editor 에 전체를 붙여넣고 Run
--       (psql -f supabase/tests/audio_owner_check.sql 도 동일)
--
-- ⚠️ 임시 데이터로 실제 동작을 시험한 뒤 전부 되돌린다(begin … rollback).
--    운영 DB에서 돌려도 데이터가 남지 않는다.
--
-- ℹ️ Supabase SQL Editor 가 실행 전에 경고를 띄웁니다. 「Run without RLS」 를 누르세요.
--    이 파일은 임시 데이터를 넣고 지우며 시험하지만 맨 끝에서 전부 되돌립니다.
--
-- 시험하는 것:
--   [1] 강사가 '남의 녹음 경로를 적은 내 강의'를 만들 수 있는가 (만들 수 없어야 한다)
--   [3] 승인 뒤 수정된 강의가 공개 스냅샷으로 복사되는가 (복사되면 안 된다)
--
-- 통과 기준: 마지막 표의 모든 줄이 ✅.
-- ============================================================
begin;

insert into auth.users (id, email) values
  ('00000000-dead-0000-0000-0000000000a1','owner-a@example.invalid'),
  ('00000000-dead-0000-0000-0000000000b2','owner-b@example.invalid'),
  ('00000000-dead-0000-0000-0000000000ad','owner-adm@example.invalid');
insert into public.profiles (id, name, role) values
  ('00000000-dead-0000-0000-0000000000a1','강사 가','instructor'),
  ('00000000-dead-0000-0000-0000000000b2','강사 나','instructor'),
  ('00000000-dead-0000-0000-0000000000ad','관리자','admin')
on conflict (id) do update set role = excluded.role;

insert into public.rubrics (id, version, title, content, is_active)
values ('00000000-dead-0000-0000-0000000000f1', 9996, '자가검사 루브릭4', '{"items":[]}'::jsonb, false);

-- 강사 가의 진짜 강의와 진짜 녹음
insert into public.lectures (id, instructor_id, title, age_group, topic_id, lecture_date, status, audio_path)
values ('00000000-dead-0000-0000-00000000a1ec','00000000-dead-0000-0000-0000000000a1',
        '가의 강의','elementary',(select id from public.topics order by id limit 1),
        current_date,'completed',
        '00000000-dead-0000-0000-0000000000a1/00000000-dead-0000-0000-00000000a1ec.mp3');
insert into storage.objects (bucket_id, name, owner, metadata) values
  ('lecture-audio','00000000-dead-0000-0000-0000000000a1/00000000-dead-0000-0000-00000000a1ec.mp3',
   '00000000-dead-0000-0000-0000000000a1','{"size": 500}'::jsonb);

create or replace function pg_temp.login(p_uid uuid) returns void
language plpgsql as $fn$
begin
  perform set_config('app.user_id',           p_uid::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid::text, 'role', 'authenticated')::text, true);
end $fn$;

create temporary table _r (ord int, name text, ok boolean) on commit drop;

-- ── [1] 강사 나가 '가의 녹음 경로'를 적은 자기 강의를 만들려 한다 ──────────
do $$
declare v_msg text := '';
begin
  perform pg_temp.login('00000000-dead-0000-0000-0000000000b2');
  set local role authenticated;
  begin
    insert into public.lectures (id, instructor_id, title, age_group, topic_id, lecture_date, audio_path)
    values ('00000000-dead-0000-0000-00000000b2ec','00000000-dead-0000-0000-0000000000b2',
            '나의 강의','elementary',(select id from public.topics order by id limit 1), current_date,
            -- 가의 실제 녹음 경로
            '00000000-dead-0000-0000-0000000000a1/00000000-dead-0000-0000-00000000a1ec.mp3');
  exception when others then v_msg := sqlerrm;
  end;
  reset role;
  insert into _r values (1, '[1] 남의 녹음 경로를 적은 강의 생성이 막힘(권한/정책)', v_msg <> '');
  insert into _r values (2, '[1] 그런 강의가 실제로 만들어지지 않음',
    not exists (select 1 from public.lectures where id='00000000-dead-0000-0000-00000000b2ec'));
end $$;

-- ── [1] 경로 없이 만드는 정상 생성은 그대로 된다 ───────────────────────────
do $$
declare v_msg text := '';
begin
  perform pg_temp.login('00000000-dead-0000-0000-0000000000b2');
  set local role authenticated;
  begin
    insert into public.lectures (id, instructor_id, title, age_group, topic_id, lecture_date)
    values ('00000000-dead-0000-0000-00000000b2ed','00000000-dead-0000-0000-0000000000b2',
            '나의 정상 강의','elementary',(select id from public.topics order by id limit 1), current_date);
  exception when others then v_msg := sqlerrm;
  end;
  reset role;
  insert into _r values (3, '[1] 녹음 경로 없이 만드는 정상 생성은 그대로 됨', v_msg = '');
end $$;

-- ── [1] 복구가 남의 경로를 가진 강의를 처리 대기에 올리지 않는다 ───────────
do $$
begin
  -- 관리자 권한(service_role 대신 정의자 권한 함수를 직접 부른다)으로, 경로가 어긋난
  -- 강의를 서버 쪽에서 만들어 둔다. 정상 경로로는 만들 수 없으므로 여기서 직접 넣는다.
  insert into public.lectures (id, instructor_id, title, age_group, topic_id, lecture_date, status, audio_path)
  values ('00000000-dead-0000-0000-00000000b2ee','00000000-dead-0000-0000-0000000000b2',
          '경로가 어긋난 강의','elementary',(select id from public.topics order by id limit 1),
          current_date,'pending',
          '00000000-dead-0000-0000-0000000000a1/00000000-dead-0000-0000-00000000a1ec.mp3');

  perform public.reconcile_lectures(false);

  insert into _r values (4, '[1] 복구가 경로 어긋난 강의에 작업을 걸지 않음',
    not exists (select 1 from public.jobs where lecture_id='00000000-dead-0000-0000-00000000b2ee'));
  insert into _r values (5, '[1] 복구가 그 강의를 진단 목록에 올림(사람이 보도록)',
    exists (select 1 from public.reconcile_lectures(true) r
             where r.lecture_id='00000000-dead-0000-0000-00000000b2ee'
               and r.issue like '%does not belong%'));
  insert into _r values (6, '[1] 복구가 정상 경로 강의에는 작업을 검',
    exists (select 1 from public.jobs where lecture_id='00000000-dead-0000-0000-00000000a1ec'));
end $$;

-- ── [3] 승인 뒤 수정된 강의는 공개 스냅샷으로 복사되지 않는다 ──────────────
do $$
declare v_n int;
begin
  -- 승인된 뒤에 전사를 고친 강의를 만든다(승인 시각 < 마지막 교정 시각).
  insert into public.lectures (id, instructor_id, title, age_group, topic_id, lecture_date, status)
  values ('00000000-dead-0000-0000-00000000a1ee','00000000-dead-0000-0000-0000000000a1',
          '승인 뒤 고친 강의','elementary',(select id from public.topics order by id limit 1),
          current_date,'completed');
  insert into public.transcripts (lecture_id, segments, corrected_segments, correction_log)
  values ('00000000-dead-0000-0000-00000000a1ee',
          '[{"id":"seg-0","text":"승인된 내용","start":0,"end":1}]'::jsonb,
          '[{"id":"seg-0","text":"승인 뒤에 고친 내용","start":0,"end":1}]'::jsonb,
          jsonb_build_array(jsonb_build_object('at', now(), 'by', null, 'count', 1, 'note', '검토 수정')));
  insert into public.evaluations (lecture_id, rubric_id, status, version, stale, confirmed_at)
  values ('00000000-dead-0000-0000-00000000a1ee','00000000-dead-0000-0000-0000000000f1',
          'confirmed', 1, false, now() - interval '1 hour');

  -- 고친 이관 코드와 같은 판정으로 메운다(2026-11-17-published-snapshot.sql 3번 절).
  with approved as (
    select e.lecture_id
    from public.evaluations e
    join public.transcripts t on t.lecture_id = e.lecture_id
    where e.status = 'confirmed' and e.stale is not true and e.confirmed_at is not null
      and coalesce((select max((x->>'at')::timestamptz)
                      from jsonb_array_elements(coalesce(t.correction_log,'[]'::jsonb)) x),
                   '-infinity'::timestamptz) <= e.confirmed_at
  )
  update public.transcripts t set published_segments = coalesce(t.corrected_segments, t.segments)
   where t.published_segments is null and t.lecture_id in (select lecture_id from approved);

  insert into _r values (7, '[3] 승인 뒤 고친 강의는 공개 스냅샷으로 복사되지 않음',
    (select published_segments is null from public.transcripts
      where lecture_id='00000000-dead-0000-0000-00000000a1ee'));

  -- 되짚어 확인하는 마이그레이션과 같은 판정으로 공개를 내린다.
  update public.evaluations e set status='in_review', stale=true, version=version+1
   where e.status='confirmed'
     and exists (select 1 from public.transcripts t
                  where t.lecture_id = e.lecture_id and t.published_segments is null);
  get diagnostics v_n = row_count;

  insert into _r values (8, '[3] 대조할 수 없는 리포트는 비공개로 돌아감',
    (select status='in_review' from public.evaluations
      where lecture_id='00000000-dead-0000-0000-00000000a1ee'));
  insert into _r values (9, '[3] 데이터는 지우지 않음(작업본 그대로)',
    (select corrected_segments->0->>'text'='승인 뒤에 고친 내용' from public.transcripts
      where lecture_id='00000000-dead-0000-0000-00000000a1ee'));
end $$;

select
  count(*) filter (where ok)     as pass,
  count(*) filter (where not ok) as fail,
  count(*)                       as total,
  coalesce(string_agg(name, '  /  ' order by ord) filter (where not ok),
           '(없음 — 전부 통과)')  as "실패한 검사"
from _r;

rollback;   -- ⚠️ 위에서 넣은 임시 데이터를 전부 되돌린다
