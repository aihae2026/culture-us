-- A-4 자동 채점: 워커가 만든 AI 평가 초안을 evaluations.ai_draft에 기록(service_role 전용).
-- 원칙:
--  - AI 초안만 기록. 관리자 작업본(review_draft)·공개본(final)·상태(status)·버전(version)은 건드리지 않음.
--    (관리자 검수·공개 흐름을 방해하지 않기 위함. 공개는 여전히 관리자 확정 필요)
--  - rubric_id는 최초 1회만 설정(평가 당시 루브릭 유지).
-- 적용: Supabase SQL Editor에 전문 실행(멱등적). setup.sql 통째 재실행 금지.

create or replace function public.job_write_evaluation(
  p_lecture_id uuid, p_rubric_id uuid, p_ai_draft jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  insert into public.evaluations (lecture_id, rubric_id, ai_draft, status)
  values (p_lecture_id, p_rubric_id, coalesce(p_ai_draft, '{}'::jsonb), 'ai_draft')
  on conflict (lecture_id) do update
    set ai_draft = excluded.ai_draft,
        rubric_id = coalesce(public.evaluations.rubric_id, excluded.rubric_id);
  return jsonb_build_object('ok', true);
end; $$;

revoke all on function public.job_write_evaluation(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.job_write_evaluation(uuid, uuid, jsonb) to service_role;

-- 완료: 워커가 AI 평가 초안을 기록하는 service_role RPC.
