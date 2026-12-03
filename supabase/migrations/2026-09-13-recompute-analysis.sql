-- B-7 재계산: 관리자가 전사·화자를 고치면 지표(analysis)를 실제로 다시 계산해 저장.
-- 원칙:
--  - 지표는 '사실' 값 → 코드(computeMetrics)로만 계산. 이 RPC는 계산된 결과를 안전하게 upsert만 함.
--  - 관리자만(is_admin) 실행. SECURITY DEFINER로 RLS 우회하되 내부에서 권한 재검증.
--  - 평가(evaluation) 재계산은 실제 LLM(A-4) 연결 후. 지금은 지표만 최신화(평가는 stale 유지).
-- 적용: Supabase SQL Editor에 이 파일 전문 실행(멱등적, 재실행 안전). setup.sql 통째 재실행 금지.

create or replace function public.save_analysis_metrics(
  p_lecture_id uuid,
  p_metrics jsonb,
  p_metrics_meta jsonb default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  insert into public.analysis (lecture_id, metrics, metrics_meta)
  values (p_lecture_id, coalesce(p_metrics, '{}'::jsonb), p_metrics_meta)
  on conflict (lecture_id) do update
    set metrics = excluded.metrics,
        metrics_meta = coalesce(excluded.metrics_meta, public.analysis.metrics_meta);
  return jsonb_build_object('ok', true);
end; $$;

revoke all on function public.save_analysis_metrics(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_analysis_metrics(uuid, jsonb, jsonb) to authenticated;

-- 완료: 지표 재계산 저장 RPC(관리자 전용). 라우트 /api/admin/recompute 가 computeMetrics 결과를 넘겨 호출.
