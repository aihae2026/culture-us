-- ============================================================
-- T7-4: 루브릭 — 새 버전 저장·활성화 (델타 · 멱등적)
-- rubrics(version,title,content,is_active) 존재. 활성화는 '하나만 활성' 원자적 전환.
-- 과거 평가의 기준·결과 유지: evaluations.rubric_id(고정)로 그 당시 루브릭을 조회(화면 수정은 앱).
-- ============================================================

-- 활성 루브릭 전환(원자적): 다른 활성 해제 후 대상 활성. 관리자만.
create or replace function public.activate_rubric(p_version int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select id into v_id from public.rubrics where version = p_version;
  if v_id is null then raise exception 'RUBRIC_NOT_FOUND'; end if;
  update public.rubrics set is_active = false where is_active = true and version <> p_version;
  update public.rubrics set is_active = true where version = p_version;
  return jsonb_build_object('active_version', p_version);
end; $$;

revoke all on function public.activate_rubric(int) from public, anon;
grant execute on function public.activate_rubric(int) to authenticated;

-- (새 버전 생성은 관리자 RLS(rubrics_admin_write)로 직접 insert; is_active=false로 넣고 위 RPC로 활성화)
-- 완료: 활성 전환 원자화. 과거 평가는 evaluations.rubric_id로 그대로 유지.
