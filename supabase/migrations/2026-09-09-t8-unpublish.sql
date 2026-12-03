-- ============================================================
-- T8: 공개 취소(unpublish) + 보관 종료 삭제 절차용 함수 (델타 · 멱등적)
-- ============================================================

-- 공개 취소: 확정(confirmed) 리포트를 검토중으로 되돌려 강사 화면에서 숨김(원자적·버전 가드).
--   final(마지막 공개 스냅샷)은 유지(재공개/감사), 강사 리포트는 status=confirmed만 조회하므로 즉시 숨겨짐.
create or replace function public.unpublish_report(p_lecture_id uuid, p_expected_version int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_ver int; v_status text; v_final jsonb; v_rows int;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select version, status, final into v_ver, v_status, v_final from public.evaluations where lecture_id = p_lecture_id for update;
  if v_ver is null then raise exception 'EVAL_NOT_FOUND'; end if;
  if v_ver <> p_expected_version then raise exception 'CONFLICT:expected %, got %', p_expected_version, v_ver; end if;
  if v_status <> 'confirmed' then raise exception 'NOT_PUBLISHED'; end if;
  update public.evaluations set
    status = 'in_review',
    review_draft = coalesce(review_draft, v_final),
    confirmed_by = null, confirmed_at = null,
    version = version + 1
  where lecture_id = p_lecture_id and version = p_expected_version;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then raise exception 'CONFLICT_OR_DUP'; end if;
  return jsonb_build_object('version', v_ver + 1, 'status', 'in_review');
end; $$;

revoke all on function public.unpublish_report(uuid, int) from public, anon;
grant execute on function public.unpublish_report(uuid, int) to authenticated;

-- 보관 종료 삭제: 관리자가 한 건을 완전 삭제(강의 cascade로 전사/분석/평가/작업/피드백 삭제).
--   ⚠️ 오디오 객체(Storage)는 별도 삭제 필요(앱/스토리지 API). 이 함수는 DB 행만 삭제.
--   되돌릴 수 없음 — 보관 정책 종료 건에만 사용.
create or replace function public.purge_lecture(p_lecture_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_path text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select audio_path into v_path from public.lectures where id = p_lecture_id;
  if v_path is null and not exists (select 1 from public.lectures where id = p_lecture_id) then
    raise exception 'LECTURE_NOT_FOUND';
  end if;
  delete from public.lectures where id = p_lecture_id;  -- cascade: transcripts/analysis/evaluations/jobs/feedback
  return jsonb_build_object('deleted', true, 'audio_path', v_path);  -- 호출부가 Storage 객체도 삭제
end; $$;

revoke all on function public.purge_lecture(uuid) from public, anon;
grant execute on function public.purge_lecture(uuid) to authenticated;

-- 완료: 공개 취소(강사 화면 즉시 숨김) + 보관 종료 삭제(DB cascade; 오디오는 별도).
