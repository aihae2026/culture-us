-- ============================================================
-- 미검수 초안과 공개본 분리 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 무엇이 문제였나 (공개 전 전문가 검토 4-1):
--  - RLS 정책 evaluations_select_confirmed_own_or_admin은 '확정된 본인 평가 행'을 열어 준다.
--    행 단위라 그 행의 **모든 열**이 열린다 — ai_draft와 review_draft까지.
--  - 앱 화면은 확정본(final)만 보여 주도록 잘 짜여 있지만, 강사가 REST API로 직접
--    조회하면 화면을 거치지 않고 초안을 읽을 수 있었다.
--  - 특히 이미 공개한 강의를 관리자가 재채점하면, 화면은 예전 공개본을 보여 주는데
--    새 ai_draft는 '아직 사람이 보지 않은 평가'다. 그것이 강사에게 읽혔다.
--    이 솔루션의 핵심 약속('사람이 확정해야 공개된다')이 깨지는 자리다.
--
-- 어떻게 막는가:
--  ① 열 권한: authenticated의 evaluations 조회 권한을 '초안이 아닌 열'로만 다시 준다.
--     RLS가 행을 고르고, 열 권한이 열을 고른다. 두 겹이라 한쪽이 느슨해도 새지 않는다.
--  ② 관리자 경로 분리: 초안이 필요한 관리자 화면은 SECURITY DEFINER 함수로 따로 읽는다.
--     함수 안에서 is_admin()과 정지 여부를 확인한다.
--
-- 앱에서 함께 고쳐야 하는 곳(같은 커밋):
--   web/src/lib/reportdata.ts            — 강사 경로는 final만 조회, 관리자 미리보기는 ① 함수
--   web/src/app/(admin)/admin/reviews/[id]/page.tsx — 검수 화면도 ① 함수
-- ============================================================

-- 1) 열 권한: 초안 두 열을 빼고 다시 준다 ---------------------------------
--    revoke는 열 단위 권한까지 한꺼번에 지우므로, 허용할 열을 명시적으로 다시 준다.
revoke select on public.evaluations from authenticated;
grant select (
  id, lecture_id, rubric_id,
  final,            -- 공개본 — 강사가 봐야 하는 것
  status, version, stale,
  confirmed_by, confirmed_at, created_at,
  eval_meta
) on public.evaluations to authenticated;
-- ai_draft, review_draft 는 일부러 빼 둔다. 관리자도 아래 함수로만 읽는다.

-- 2) 관리자 전용 조회 ------------------------------------------------------
--    검수 화면과 미리보기가 쓰는 유일한 초안 조회 경로.
create or replace function public.admin_get_evaluation(p_lecture_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  -- 관리자만. 정지된 관리자 계정도 막는다.
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if public.is_suspended() then raise exception 'FORBIDDEN'; end if;

  select to_jsonb(e) - 'confirmed_by' into v
  from public.evaluations e
  where e.lecture_id = p_lecture_id;

  return v;   -- 평가가 아직 없으면 null (호출부가 '준비 전'으로 처리한다)
end; $$;

revoke all on function public.admin_get_evaluation(uuid) from public, anon;
grant execute on function public.admin_get_evaluation(uuid) to authenticated;  -- 안에서 is_admin() 재검증

comment on function public.admin_get_evaluation(uuid) is
  '관리자 전용 평가 조회(ai_draft·review_draft 포함). 일반 조회는 열 권한으로 초안이 막혀 있다.';

-- 3) 점검 -----------------------------------------------------------------
--    아래 두 줄이 모두 false 여야 정상.
--  select has_column_privilege('authenticated','public.evaluations','ai_draft','SELECT');
--  select has_column_privilege('authenticated','public.evaluations','review_draft','SELECT');

-- 완료: 강사는 확정본(final)만, 초안은 관리자 함수로만.
