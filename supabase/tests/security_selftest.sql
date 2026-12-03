-- ============================================================
-- 보안 자가검증 — 공개 전 전문가 검토(1차·2차) 수정이 실제로 걸렸는지 확인한다.
--
-- 실행 방법 (둘 중 아무거나):
--   ① Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여넣고 Run
--   ② psql -f supabase/tests/security_selftest.sql
--
-- 통과 기준: 결과의 fail 이 0.
--            0이 아니면 "실패한 검사" 칸에 무엇이 걸렸는지 적혀 나온다.
--
-- 이 파일은 읽기만 한다 — 데이터를 바꾸지 않는다.
-- 명령문이 하나뿐이라 어떤 SQL 도구에서도 결과가 한 줄로 나온다.
-- ============================================================
with checks(name, ok) as (

  -- ── 1-1 녹음 경로 소유 ──────────────────────────────────────
  -- 강사가 audio_path를 직접 고칠 수 있으면, 남의 파일 경로를 적어 넣고
  -- 자기 강의를 지워 남의 녹음을 파기시킬 수 있다.
  select * from (values
    ('[1-1] audio_path 직접 수정 권한 없음',
      not has_column_privilege('authenticated','public.lectures','audio_path','UPDATE')),
    ('[1-1] plan_text 수정 권한은 유지',
      has_column_privilege('authenticated','public.lectures','plan_text','UPDATE')),
    ('[1-1] title 수정 권한은 유지',
      has_column_privilege('authenticated','public.lectures','title','UPDATE')),
    ('[1-1] status 는 여전히 수정 불가',
      not has_column_privilege('authenticated','public.lectures','status','UPDATE')),

    -- 경로 소유 판정: {계정ID}/{강의ID}.{확장자} 가 모두 맞아야 참
    ('[1-1] 내 계정·내 강의 경로 → 참',
      public.audio_path_belongs(
        '11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.mp3',
        '11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222')),
    ('[1-1] 남의 계정 폴더 → 거짓',
      not public.audio_path_belongs(
        '99999999-9999-9999-9999-999999999999/22222222-2222-2222-2222-222222222222.mp3',
        '11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222')),
    ('[1-1] 다른 강의 ID → 거짓',
      not public.audio_path_belongs(
        '11111111-1111-1111-1111-111111111111/99999999-9999-9999-9999-999999999999.mp3',
        '11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222')),
    ('[1-1] 빈 경로 → 거짓',
      not public.audio_path_belongs('','11111111-1111-1111-1111-111111111111',
                                       '22222222-2222-2222-2222-222222222222')),
    ('[1-1] null 경로 → 거짓',
      not public.audio_path_belongs(null,'11111111-1111-1111-1111-111111111111',
                                         '22222222-2222-2222-2222-222222222222')),

    -- 파기 대기표는 일반 사용자가 읽지도 쓰지도 못해야 한다.
    ('[1-1] storage_deletions 는 일반 사용자가 읽을 수 없음',
      not has_table_privilege('authenticated','public.storage_deletions','SELECT')),
    ('[1-1] storage_deletions 는 일반 사용자가 쓸 수 없음',
      not has_table_privilege('authenticated','public.storage_deletions','INSERT')),

    -- ── 1-3 저장소 정책의 모양 ────────────────────────────────
    -- PERMISSIVE 정책은 OR로 합쳐진다. 옛 이름 정책이 남아 있으면
    -- 조건을 더해도 느슨한 쪽이 이겨 정지 조건이 무력해진다.
    ('[1-3] 저장소 정책이 버킷당 3개(옛 정책 잔존 없음)',
      (select count(*) from pg_policies
        where schemaname='storage' and tablename='objects') = 9),
    ('[1-3] lecture-audio 정책이 원래 이름 그대로',
      (select count(*) from pg_policies where schemaname='storage'
        and policyname in ('audio_sel','audio_insert_own','audio_delete_own_or_admin')) = 3),
    ('[1-3] 새 이름으로 덧붙인 정책이 없음',
      not exists (select 1 from pg_policies
                   where schemaname='storage' and policyname like 'lecture-audio_%')),

    -- 녹음 열람은 '확정된 본인 강의만'이라는 더 엄격한 규칙이다. 느슨해지지 않았는지.
    ('[1-3] 녹음 열람은 확정된 강의로 제한',
      (select qual from pg_policies
        where schemaname='storage' and policyname='audio_sel') like '%confirmed%'),
    ('[1-3] 녹음 열람에 정지 조건 있음',
      (select qual from pg_policies
        where schemaname='storage' and policyname='audio_sel') like '%is_suspended%'),

    -- 강의계획서 등록·삭제는 관리자 전용이어야 한다
    -- (정지 조건을 더하며 이 규칙을 덮어쓰지 않았는지).
    ('[1-3] lecture-plans 등록은 관리자 전용',
      (select with_check from pg_policies
        where schemaname='storage' and policyname='lecture-plans_insert') like '%is_admin()%'
      and (select with_check from pg_policies
            where schemaname='storage' and policyname='lecture-plans_insert') not like '%foldername%'),
    ('[1-3] lecture-plans 삭제는 관리자 전용',
      (select qual from pg_policies
        where schemaname='storage' and policyname='lecture-plans_delete') like '%is_admin()%'
      and (select qual from pg_policies
            where schemaname='storage' and policyname='lecture-plans_delete') not like '%foldername%'),

    -- ── 4-1 미검수 초안과 공개본 분리 ─────────────────────────
    -- RLS는 '행'을 고른다. 행이 열리면 모든 열이 열리므로 초안 두 열은
    -- '열 권한'에서 빼 둬야 REST로 직접 물어도 나오지 않는다.
    ('[4-1] 강사는 ai_draft 를 읽을 수 없음',
      not has_column_privilege('authenticated','public.evaluations','ai_draft','SELECT')),
    ('[4-1] 강사는 review_draft 를 읽을 수 없음',
      not has_column_privilege('authenticated','public.evaluations','review_draft','SELECT')),
    ('[4-1] 공개본(final)은 읽을 수 있음',
      has_column_privilege('authenticated','public.evaluations','final','SELECT')),
    ('[4-1] 상태(status)는 읽을 수 있음',
      has_column_privilege('authenticated','public.evaluations','status','SELECT')),
    ('[4-1] 관리자 전용 초안 조회 함수가 있음',
      exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
               where n.nspname='public' and p.proname='admin_get_evaluation')),
    ('[4-1] 그 함수가 관리자 여부를 확인함',
      (select pg_get_functiondef(p.oid) from pg_proc p
         join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='admin_get_evaluation' limit 1) like '%is_admin%'),

    -- ── 2차 1-1·1-2 확정 강의 잠금 ─────────────────────────────
    ('[2차 1-1] 확정 판정 함수가 있음',
      exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
               where n.nspname='public' and p.proname='is_confirmed_lecture')),
    ('[2차 1-1] register_upload 가 확정 강의를 막음',
      (select pg_get_functiondef(p.oid) from pg_proc p
         join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='register_upload' limit 1) like '%CONFIRMED_LOCKED%'),
    ('[2차 1-2] 녹음 삭제 정책이 확정 강의를 제외함',
      (select qual from pg_policies where schemaname='storage'
        and policyname='audio_delete_own_or_admin') like '%confirmed%'),

    -- ── 2차 1-4 공개 스냅샷 분리 ───────────────────────────────
    ('[2차 1-4] 강사는 전사 작업본을 읽을 수 없음',
      not has_column_privilege('authenticated','public.transcripts','corrected_segments','SELECT')),
    ('[2차 1-4] 강사는 전사 원본도 읽을 수 없음',
      not has_column_privilege('authenticated','public.transcripts','segments','SELECT')),
    ('[2차 1-4] 강사는 공개 전사 스냅샷은 읽을 수 있음',
      has_column_privilege('authenticated','public.transcripts','published_segments','SELECT')),
    ('[2차 1-4] 강사는 지표 작업본을 읽을 수 없음',
      not has_column_privilege('authenticated','public.analysis','metrics','SELECT')),
    ('[2차 1-4] 강사는 공개 지표 스냅샷은 읽을 수 있음',
      has_column_privilege('authenticated','public.analysis','published_metrics','SELECT')),
    ('[2차 1-4] 관리자 전용 검토 조회 함수가 있음',
      exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
               where n.nspname='public' and p.proname='admin_get_review')),
    ('[2차 1-4] 그 함수가 관리자 여부를 확인함',
      (select pg_get_functiondef(p.oid) from pg_proc p
         join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='admin_get_review' limit 1) like '%is_admin%'),
    ('[2차 1-4] publish_report 가 전사 스냅샷을 기록함',
      (select pg_get_functiondef(p.oid) from pg_proc p
         join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='publish_report' limit 1) like '%published_segments%'),
    ('[2차 1-4] publish_report 가 지표 스냅샷을 기록함',
      (select pg_get_functiondef(p.oid) from pg_proc p
         join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='publish_report' limit 1) like '%published_metrics%'),

    -- ── 2차 3-1 재계산 대기(stale)의 불변식 ────────────────────
    ('[2차 3-1] save_review 가 전사 저장을 입력 변경으로 봄',
      (select pg_get_functiondef(p.oid) from pg_proc p
         join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='save_review' limit 1)
      like '%p_corrected_segments is not null)%'),
    ('[2차 3-1] 재계산 성공이 stale 을 내리는 유일한 경로',
      (select pg_get_functiondef(p.oid) from pg_proc p
         join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='save_analysis_metrics' limit 1)
      like '%stale = false%'),
    ('[2차 3-1] publish_report 가 여전히 stale 을 막음',
      (select pg_get_functiondef(p.oid) from pg_proc p
         join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='publish_report' limit 1) like '%STALE%'),

    -- ── 2차: 쓰지 않는 이어올리기 흔적 ─────────────────────────
    ('[2차] 멀티파트(이어올리기) 정책이 남아 있지 않음',
      not exists (select 1 from pg_policies
                   where schemaname='storage'
                     and policyname in ('mpu_audio_own','mpup_audio_own'))),

    -- ── 최종 1: 녹음 소유자 대조 ───────────────────────────────
    ('[최종 1] 강사는 강의 생성 때 audio_path 를 넣을 수 없음',
      not has_column_privilege('authenticated','public.lectures','audio_path','INSERT')),
    ('[최종 1] 강사는 강의 생성 때 status 를 넣을 수 없음',
      not has_column_privilege('authenticated','public.lectures','status','INSERT')),
    ('[최종 1] 강사는 제목은 넣을 수 있음(정상 생성은 그대로)',
      has_column_privilege('authenticated','public.lectures','title','INSERT')),
    ('[최종 1] 강의 생성 정책이 audio_path 가 비었는지 확인함',
      (select with_check from pg_policies
        where schemaname='public' and tablename='lectures'
          and policyname='lectures_insert_own') like '%audio_path IS NULL%'),
    ('[최종 1] 자동 복구가 경로 소유를 대조함',
      (select pg_get_functiondef(p.oid) from pg_proc p
         join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='reconcile_lectures' limit 1)
      like '%audio_path_belongs%'),
    -- (자동 복구 일정이 꺼져 있는지는 여기서 보지 않는다. 이 파일은 명령문 하나라
    --  cron.job 을 직접 적으면 pg_cron 이 없는 환경에서 계획 단계부터 막히고,
    --  동적 실행을 쓸 수 없다. 일정은 2026-11-25-audio-owner-match.sql 이 끄고,
    --  그 파일이 끈 결과를 알림으로 알려 준다.)

    -- ── 최종 3: 공개 스냅샷 이관이 승인 이력과 맞는지 ──────────
    ('[최종 3] 공개 중인데 스냅샷이 없는 강의가 없음',
      not exists (select 1 from public.evaluations e
                   left join public.transcripts t on t.lecture_id = e.lecture_id
                   where e.status='confirmed' and t.published_segments is null)),
    ('[최종 3] 공개 중인데 재계산 대기가 선 강의가 없음',
      not exists (select 1 from public.evaluations e
                   where e.status='confirmed' and e.stale is true)),
    ('[최종 3] 승인 뒤에 전사를 고친 공개 강의가 없음',
      not exists (
        select 1 from public.evaluations e
        join public.transcripts t on t.lecture_id = e.lecture_id
        where e.status='confirmed'
          and coalesce((select max((x->>'at')::timestamptz)
                          from jsonb_array_elements(coalesce(t.correction_log,'[]'::jsonb)) x),
                       '-infinity'::timestamptz) > coalesce(e.confirmed_at, 'infinity'::timestamptz)))
  ) as v(name, ok)

  union all
  -- ── 1-3 정지 차단이 붙어야 할 테이블에 하나도 빠짐없이 붙었는지 ──
  select '[1-3] block_suspended 가 ' || t || ' 에 있음',
         exists (select 1 from pg_policies p
                  where p.schemaname='public' and p.tablename=t
                    and p.policyname='block_suspended')
  from unnest(array[
    'lectures','transcripts','analysis','evaluations','glossaries',
    'feedback_threads','feedback_messages','jobs',
    'lecture_plans','pronunciations'          -- 검토 1-3에서 빠져 있던 둘
  ]) as t

  union all
  -- ── 1-3 SECURITY DEFINER 함수는 RLS를 우회한다 ──────────────
  -- 강사가 직접 부를 수 있는 셋은 함수 안에서 정지 여부를 봐야 한다.
  select '[1-3] ' || fn || ' 안에 정지 검사 있음',
         coalesce((select pg_get_functiondef(p.oid) like '%is_suspended%'
                   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                   where n.nspname='public' and p.proname=fn limit 1), false)
  from unnest(array['retry_lecture','register_upload','delete_lecture']) as fn

  union all
  -- ── 1-3 저장소 정책에 정지 조건 ─────────────────────────────
  -- lecture-plans 의 등록·삭제는 관리자 전용이라 정지 조건이 필요 없다(관리자는 예외).
  select '[1-3] 저장소 정책 ' || p.policyname || ' 에 정지 조건 있음',
         coalesce(p.qual,'') || coalesce(p.with_check,'') like '%is_suspended%'
  from pg_policies p
  where p.schemaname='storage' and p.tablename='objects'
    and p.policyname in ('audio_sel','audio_insert_own','audio_delete_own_or_admin',
                         'pronunciations_select','pronunciations_insert','pronunciations_delete',
                         'lecture-plans_select')
)
select
  count(*) filter (where ok)     as pass,
  count(*) filter (where not ok) as fail,
  count(*)                       as total,
  coalesce(string_agg(name, '  /  ') filter (where not ok), '(없음 — 전부 통과)')
                                 as "실패한 검사"
from checks;
