-- 강의 삭제 RPC — 실패/유령 강의를 강사·관리자가 직접 정리.
-- 권한: 관리자는 무엇이든, 강사는 '본인 강의 + 확정 공개 전'만. (실수로 공개 리포트 삭제 방지)
-- 삭제 시 연쇄로 전사·지표·평가·작업·피드백까지 함께 제거(on delete cascade).
-- 적용: Supabase SQL Editor에 전문 실행(멱등적). setup.sql 통째 재실행 금지.

create or replace function public.delete_lecture(p_lecture_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_confirmed boolean;
begin
  select instructor_id into v_owner from public.lectures where id = p_lecture_id;
  if v_owner is null then return jsonb_build_object('ok', true, 'note', 'not_found'); end if;
  if not public.is_admin() and v_owner <> auth.uid() then raise exception 'FORBIDDEN'; end if;

  select exists (select 1 from public.evaluations e where e.lecture_id = p_lecture_id and e.status = 'confirmed')
    into v_confirmed;
  if v_confirmed and not public.is_admin() then raise exception 'CONFIRMED_LOCKED'; end if;

  delete from public.lectures where id = p_lecture_id;   -- cascade: transcripts/analysis/evaluations/jobs/feedback
  return jsonb_build_object('ok', true);
end; $$;

revoke all on function public.delete_lecture(uuid) from public, anon;
grant execute on function public.delete_lecture(uuid) to authenticated;

-- 완료: 강의 삭제 RPC(관리자·본인). 실패/유령 강의 정리용.
