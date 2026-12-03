-- ============================================================
-- 공개 스냅샷을 작업본과 분리한다 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 무엇이 문제였나 (공개 전 전문가 2차 검토 1-4):
--   평가(evaluations)는 1차에서 공개본(final)과 초안을 나눴다. 그런데 **전사와 지표는
--   나누지 않았다.** 강사용 리포트와 조회 정책은 '지금 이 순간의' transcripts·analysis 를
--   그대로 읽는다. 문을 여는 조건은 evaluations.status = 'confirmed' 하나뿐이다.
--
--   그래서 이미 공개된 강의에서 관리자가 화자 확인(confirm_speakers)을 저장하면
--   편집 중인 전사가 corrected_segments 에 들어가고 stale 만 선다 — status 는
--   'confirmed' 그대로다. 그 순간부터 강사는 **사람이 다시 승인하지 않은 작업본**을
--   본다. 재계산이 돌고 나면 지표도 같이 바뀐다.
--   화면을 거치지 않고 REST 로 직접 물어도 마찬가지였다(열 권한이 열려 있었다).
--
--   이 솔루션의 핵심 약속('사람이 확정해야 공개된다')이 깨지는 자리다.
--
-- 어떻게 고치는가 — 평가에 쓴 방법을 전사·지표에도 그대로 적용한다:
--   ① 공개 스냅샷 열을 따로 둔다. transcripts.published_segments / analysis.published_metrics
--   ② publish_report 가 공개하는 그 순간의 값을 이 열에 함께 적는다(원자적).
--   ③ 열 권한: 강사(authenticated)에게는 공개 스냅샷 열만 연다.
--      RLS 가 '행'을 고르고 열 권한이 '열'을 고른다 — REST 직접 조회도 같이 막힌다.
--   ④ 관리자는 작업본이 필요하므로 전용 함수(admin_get_review)로만 읽는다.
--
--   결과: 관리자가 전사를 고치는 중에도 강사에게는 **직전에 승인된 내용**이 보인다.
--   다시 공개해야 비로소 바뀐다.
--
-- 함께 고치는 앱 코드(같은 커밋):
--   web/src/lib/reportdata.ts                               — 공개 경로는 스냅샷, 관리자는 ④
--   web/src/app/(admin)/admin/reviews/[id]/page.tsx         — ④
--   web/src/app/api/admin/recompute/route.ts                — ④
-- ============================================================

-- 1) 공개 스냅샷 열 ---------------------------------------------------------
alter table public.transcripts add column if not exists published_segments jsonb;
alter table public.analysis    add column if not exists published_metrics  jsonb;

comment on column public.transcripts.published_segments is
  '공개된 전사 스냅샷. publish_report 가 공개 시점의 값을 적는다. 강사는 이 열만 읽는다.';
comment on column public.analysis.published_metrics is
  '공개된 지표 스냅샷. publish_report 가 공개 시점의 값을 적는다. 강사는 이 열만 읽는다.';

-- 2) publish_report — 평가·전사·지표를 한 번에 스냅샷으로 묶는다 --------------
create or replace function public.publish_report(
  p_lecture_id uuid,
  p_expected_version int,
  p_final jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_ver int; v_stale boolean; v_rows int;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select version, stale into v_ver, v_stale from public.evaluations where lecture_id = p_lecture_id for update;
  if v_ver is null then raise exception 'EVAL_NOT_FOUND'; end if;
  if v_ver <> p_expected_version then raise exception 'CONFLICT:expected %, got %', p_expected_version, v_ver; end if;
  -- stale 은 '전사가 바뀐 뒤 지표 재계산이 아직 성공하지 않았다'는 뜻이다. (2차 검토 3-1)
  if v_stale then raise exception 'STALE:재계산/검수 후 공개 가능'; end if;

  -- 원자적 공개(한 트랜잭션): 평가 공개본 + 전사 스냅샷 + 지표 스냅샷.
  -- 셋이 같은 트랜잭션에서 같은 시점의 값으로 고정되므로 서로 어긋날 수 없다.
  update public.evaluations set
    final = p_final,
    status = 'confirmed',
    confirmed_by = v_uid,
    confirmed_at = now(),
    review_draft = null,
    version = version + 1
  where lecture_id = p_lecture_id and version = p_expected_version;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then raise exception 'CONFLICT_OR_DUP:공개 실패(동시 수정/중복 공개)'; end if;

  -- 전사: 관리자 교정본이 있으면 그것, 없으면 원본을 공개본으로 굳힌다.
  update public.transcripts
     set published_segments = coalesce(corrected_segments, segments)
   where lecture_id = p_lecture_id;

  update public.analysis
     set published_metrics = metrics
   where lecture_id = p_lecture_id;

  return jsonb_build_object('version', v_ver + 1, 'status', 'confirmed');
end; $$;

revoke all on function public.publish_report(uuid, int, jsonb) from public, anon;
grant execute on function public.publish_report(uuid, int, jsonb) to authenticated;

-- 3) 이미 공개된 강의 메우기 — 승인 이력과 일치하는 값만 -----------------------
--    이 파일을 적용하는 순간 공개 스냅샷이 비어 있으면 기존 리포트가 빈 화면이 된다.
--    그렇다고 '지금 값'을 그대로 옮기면 안 된다.
--
--    ⚠️ 처음에는 '공개 중이면 지금 값이 곧 승인된 값'이라고 적었는데 틀렸다.
--       확정(confirmed) 상태에서도 관리자가 전사를 고쳐 두고 아직 재승인하지 않은
--       경우가 있다. 그 값을 첫 공개본으로 복사하면 **사람이 승인하지 않은 작업본을
--       공개해 버린다** — 이 파일이 막으려던 바로 그 일이다.
--       (전문가 최종 검토 3)
--
--    그래서 '승인된 값임을 보일 수 있는' 강의만 옮긴다. 두 조건을 모두 만족해야 한다:
--      · stale 이 false      — 전사가 바뀐 뒤 재계산이 끝난 상태
--      · 마지막 교정 시각 ≤ 승인 시각 — 승인 뒤에 손댄 적이 없다
--    대조할 수 없는 강의는 아래 3-b 에서 공개를 내린다(재승인 전까지 비공개).
with approved as (
  select e.lecture_id
  from public.evaluations e
  join public.transcripts t on t.lecture_id = e.lecture_id
  where e.status = 'confirmed'
    and e.stale is not true
    and e.confirmed_at is not null
    and coalesce(
          (select max((x->>'at')::timestamptz)
             from jsonb_array_elements(coalesce(t.correction_log, '[]'::jsonb)) x),
          '-infinity'::timestamptz) <= e.confirmed_at
)
update public.transcripts t
   set published_segments = coalesce(t.corrected_segments, t.segments)
 where t.published_segments is null
   and t.lecture_id in (select lecture_id from approved);

with approved as (
  select e.lecture_id
  from public.evaluations e
  join public.transcripts t on t.lecture_id = e.lecture_id
  where e.status = 'confirmed'
    and e.stale is not true
    and e.confirmed_at is not null
    and coalesce(
          (select max((x->>'at')::timestamptz)
             from jsonb_array_elements(coalesce(t.correction_log, '[]'::jsonb)) x),
          '-infinity'::timestamptz) <= e.confirmed_at
)
update public.analysis a
   set published_metrics = a.metrics
 where a.published_metrics is null
   and a.lecture_id in (select lecture_id from approved);

-- 3-b) 대조할 수 없는 공개 강의는 재승인 전까지 비공개로 ----------------------
--      공개 상태인데 스냅샷을 채우지 못한 강의가 남아 있으면, 강사에게 빈 리포트가
--      보이거나(스냅샷 없음) 승인하지 않은 값이 보인다. 둘 다 안 된다.
--      공개를 내려 '관리자 검토 중'으로 돌린다. 관리자가 내용을 확인하고 다시
--      공개하면 그 시점의 값이 정상적으로 스냅샷이 된다. 데이터는 지우지 않는다.
update public.evaluations e
   set status = 'in_review',
       stale  = true,
       version = version + 1
 where e.status = 'confirmed'
   and exists (select 1 from public.transcripts t
                where t.lecture_id = e.lecture_id and t.published_segments is null);

-- 4) 열 권한: 강사에게는 공개 스냅샷만 ---------------------------------------
--    RLS(행)만으로는 부족하다 — 행이 열리면 그 행의 모든 열이 열린다.
--    1차 4-1에서 evaluations 에 쓴 방법과 같다.
revoke select on public.transcripts from authenticated;
grant select (lecture_id, published_segments, speaker_confirmed, revision)
  on public.transcripts to authenticated;
-- segments · corrected_segments · full_text · correction_log · speakers 는 일부러 뺀다.

revoke select on public.analysis from authenticated;
grant select (lecture_id, published_metrics) on public.analysis to authenticated;
-- metrics · metrics_meta 는 일부러 뺀다.

-- 5) 관리자 전용 조회 — 작업본이 필요한 유일한 경로 --------------------------
create or replace function public.admin_get_review(p_lecture_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if public.is_suspended() then raise exception 'FORBIDDEN'; end if;

  select jsonb_build_object(
    'evaluation', (select to_jsonb(e) - 'confirmed_by' from public.evaluations e
                    where e.lecture_id = p_lecture_id),
    'transcript', (select to_jsonb(t) from public.transcripts t
                    where t.lecture_id = p_lecture_id),
    'analysis',   (select to_jsonb(a) from public.analysis a
                    where a.lecture_id = p_lecture_id)
  ) into v;
  return v;
end; $$;

revoke all on function public.admin_get_review(uuid) from public, anon;
grant execute on function public.admin_get_review(uuid) to authenticated;  -- 안에서 is_admin() 재검증

comment on function public.admin_get_review(uuid) is
  '관리자 전용 검토 묶음 조회(평가 초안·전사 작업본·지표). 강사는 열 권한으로 막혀 있다.';

-- 6) 점검 -------------------------------------------------------------------
--  아래가 모두 false 여야 정상.
--   select has_column_privilege('authenticated','public.transcripts','corrected_segments','SELECT');
--   select has_column_privilege('authenticated','public.analysis','metrics','SELECT');
--  아래는 true 여야 한다.
--   select has_column_privilege('authenticated','public.transcripts','published_segments','SELECT');

-- 완료: 강사는 승인된 스냅샷만, 작업본은 관리자 함수로만.
