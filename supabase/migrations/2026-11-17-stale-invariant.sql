-- ============================================================
-- 재계산 대기(stale)의 뜻을 하나로 고정한다 (델타 · 멱등적)
-- ⚠️ setup.sql을 통째로 재실행하지 말 것. 이 파일만 SQL Editor에 붙여넣고 Run.
--
-- 무엇이 문제였나 (공개 전 전문가 2차 검토 3-1):
--   1차에서 '재계산 실패 시 공개 중단'을 화면 쪽에 넣었는데, 빠져나가는 길이 남아 있었다.
--
--   ① save_review 는 p_edit_kind 가 'evaluation' 이면 stale 을 **false 로 덮어썼다.**
--      공개 직전 호출이 바로 그 'evaluation' 이다. 그래서 전사를 고쳐 stale 이 서 있어도
--      공개 버튼 한 번에 stale 이 꺼지고, publish_report 의 STALE 차단까지 통과했다.
--   ② 같은 호출이 p_corrected_segments 로 **전사까지 저장**하면서도 입력이 바뀌지 않은
--      것으로 쳤다. 전사가 바뀌었는데 '검수 저장'으로 분류된 것이다.
--
--   즉 DB 혼자서는 '지표가 지금 전사와 맞는지' 를 보장하지 못했고, 화면이 실수하면
--   옛 전사로 계산한 지표가 새 전사와 함께 공개될 수 있었다.
--
-- 어떻게 고치는가 — stale 의 뜻을 하나로 못박는다:
--     stale = true  ⟺  전사(입력)가 바뀐 뒤 지표 재계산이 아직 성공하지 않았다
--
--   세우는 쪽: 전사를 저장하는 모든 경로(save_review·confirm_speakers·register_upload 교체)
--   내리는 쪽: **지표 재계산 성공(save_analysis_metrics) 하나뿐**
--
--   publish_report 는 예전처럼 stale 이면 막는다. 이제 그 차단이 화면의 협조 없이도
--   성립한다 — 재계산이 성공하지 않는 한 stale 은 내려가지 않기 때문이다.
--
-- 함께 고치는 앱 코드(같은 커밋):
--   web/src/app/(admin)/admin/reviews/[id]/ReviewEditor.tsx — 공개 직전 무조건 재계산
--   web/src/app/api/admin/recompute/route.ts               — skipped 를 실패로 알림
-- ============================================================

-- 1) save_review — 전사를 저장하면 무조건 '입력 변경'이고, 검수 저장은 stale 을 못 내린다
create or replace function public.save_review(
  p_lecture_id uuid,
  p_expected_version int,
  p_review_draft jsonb,
  p_corrected_segments jsonb,   -- null이면 전사 미변경
  p_edit_kind text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_ver int;
  v_full text;
  -- ⚠️ p_edit_kind 만 믿지 않는다. 전사를 실제로 저장하면 그것이 입력 변경이다.
  --    (호출부가 'evaluation' 으로 보내면서 전사를 함께 저장하던 것이 이번 구멍이었다.)
  v_inputs_changed boolean := (p_edit_kind in ('transcript','speaker'))
                              or (p_corrected_segments is not null);
  v_rows int;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  -- 낙관적 동시성: 현재 버전이 기대와 다르면 동시 수정 충돌
  select version into v_ver from public.evaluations where lecture_id = p_lecture_id for update;
  if v_ver is null then raise exception 'EVAL_NOT_FOUND'; end if;
  if v_ver <> p_expected_version then
    raise exception 'CONFLICT:expected %, got %', p_expected_version, v_ver;
  end if;

  -- 전사 변경 시: 교정본 저장 + full_text 재계산(서버가 계산) + revision 증가 + 이력
  if p_corrected_segments is not null then
    v_full := coalesce((select string_agg(e->>'text', ' ')
                        from jsonb_array_elements(p_corrected_segments) e), '');
    update public.transcripts set
      corrected_segments = p_corrected_segments,
      full_text = v_full,
      revision = revision + 1,
      correction_log = correction_log || jsonb_build_object(
        'at', now(), 'by', v_uid,
        'count', jsonb_array_length(p_corrected_segments), 'note', '검토 수정:' || p_edit_kind)
    where lecture_id = p_lecture_id;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then raise exception 'TRANSCRIPT_NOT_FOUND'; end if;
  end if;

  -- 평가 작업본 저장(공개본 final 은 건드리지 않음) + 버전 증가
  --   stale 은 '세우기만' 한다. 검수 저장으로는 내려가지 않는다 —
  --   내리는 것은 지표 재계산 성공(save_analysis_metrics) 하나뿐이다.
  update public.evaluations set
    review_draft = p_review_draft,
    status = 'in_review',
    stale = case when v_inputs_changed then true else stale end,
    version = version + 1
  where lecture_id = p_lecture_id;

  -- 재계산·LLM 은 별도 작업(트랜잭션 밖의 워커). 여기선 enqueue 만.
  if v_inputs_changed then
    update public.jobs set status='queued', execution_token=null, worker_id=null, run_after=now(), updated_at=now()
    where lecture_id = p_lecture_id and stage in ('analyze','evaluate');
    insert into public.jobs (lecture_id, stage, status) values (p_lecture_id, 'analyze', 'queued')
    on conflict (lecture_id, stage) do nothing;
  end if;

  return jsonb_build_object(
    'version', v_ver + 1,
    'stale', (select stale from public.evaluations where lecture_id = p_lecture_id),
    'inputs_changed', v_inputs_changed);
end; $$;

revoke all on function public.save_review(uuid, int, jsonb, jsonb, text) from public, anon;
grant execute on function public.save_review(uuid, int, jsonb, jsonb, text) to authenticated;

-- 2) save_analysis_metrics — 재계산이 성공했을 때만 stale 을 내린다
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

  -- 지금 전사로 지표를 다시 계산해 저장했다 → 재계산 대기 해제.
  -- 이 한 줄이 'stale 을 내리는 유일한 자리' 다. 재계산이 실패하면 호출 자체가
  -- 오지 않으므로 stale 이 그대로 서 있고, publish_report 가 공개를 막는다.
  update public.evaluations set stale = false where lecture_id = p_lecture_id;

  return jsonb_build_object('ok', true, 'stale_cleared', true);
end; $$;

revoke all on function public.save_analysis_metrics(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_analysis_metrics(uuid, jsonb, jsonb) to authenticated;

comment on function public.save_analysis_metrics(uuid, jsonb, jsonb) is
  '지표 재계산 결과 저장(관리자 전용). stale 을 내리는 유일한 경로다.';

-- 3) 점검 -------------------------------------------------------------------
--  전사를 저장하는 save_review 뒤에는 stale 이 true 여야 하고,
--  save_analysis_metrics 를 부른 뒤에만 false 가 되어야 한다.
--  supabase/tests/publish_guard_check.sql 이 이것을 실제로 시험한다.

-- 완료: stale 은 '지표가 지금 전사와 어긋남'을 뜻하고, 재계산 성공만이 그것을 해제한다.
