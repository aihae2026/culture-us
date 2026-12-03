-- ============================================================
-- T7-1: 대시보드·목록 — 권한 있는 재시도 RPC (델타 · 멱등적)
-- 실패한 작업을 다시 대기로. 권한: 강의 소유자(강사) 또는 관리자만.
-- ============================================================
create or replace function public.retry_lecture(p_lecture_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_owner uuid; v_n int;
begin
  if v_uid is null then raise exception 'AUTH_REQUIRED'; end if;
  select instructor_id into v_owner from public.lectures where id = p_lecture_id;
  if v_owner is null then raise exception 'LECTURE_NOT_FOUND'; end if;
  -- 권한: 소유자 또는 관리자
  if v_owner <> v_uid and not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  -- 실패한 작업만 다시 대기로(재시도 카운트 초기화, 토큰 무효화)
  update public.jobs set
    status = 'queued', attempts = 0, execution_token = null, worker_id = null,
    run_after = now(), last_error = coalesce(last_error,'') || ' [retry]', updated_at = now()
  where lecture_id = p_lecture_id and status = 'failed';
  get diagnostics v_n = row_count;

  -- 강의가 실패 상태였다면 처리중으로 되돌림
  update public.lectures set status = 'processing'
  where id = p_lecture_id and status = 'failed';

  return jsonb_build_object('retried', v_n);
end; $$;

revoke all on function public.retry_lecture(uuid) from public, anon;
grant execute on function public.retry_lecture(uuid) to authenticated;
