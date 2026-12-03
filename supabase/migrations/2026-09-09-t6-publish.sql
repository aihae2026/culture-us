-- ============================================================
-- T6: 관리자 수정부터 공개까지 (델타 · 추가 전용/멱등적)
-- 핵심: 짧은 트랜잭션 저장+무효화 / 재계산은 별도 작업 / 원자적 공개 / 공개본·검수본 분리
-- ============================================================

-- 1) 컬럼 -----------------------------------------------------
alter table public.transcripts add column if not exists revision int not null default 0;      -- 전사 수정 회차
alter table public.evaluations add column if not exists review_draft jsonb;                   -- 관리자 작업본(공개본과 분리)
alter table public.evaluations add column if not exists version int not null default 0;        -- 낙관적 동시성(충돌 감지)
-- final = 공개 스냅샷(공개 시에만 기록), stale(T4)=재검수 필요, rubric_id(기존)=평가 당시 루브릭 유지

-- ============================================================
-- 2) save_review — 짧은 트랜잭션: 저장 + 영향받는 결과만 무효화 + (재계산은 별도 작업 enqueue)
--    p_edit_kind: 'transcript'|'speaker'|'evaluation'
--      transcript/speaker(입력 변경) → stale=true + analyze/evaluate 재큐잉(별도 작업)
--      evaluation(관리자 검수) → stale=false(최신 결과 검수 완료 표시)
-- ============================================================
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
  v_inputs_changed boolean := (p_edit_kind in ('transcript','speaker'));
  v_rows int;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  -- 낙관적 동시성: 현재 버전이 기대와 다르면 동시 수정 충돌
  select version into v_ver from public.evaluations where lecture_id = p_lecture_id for update;
  if v_ver is null then raise exception 'EVAL_NOT_FOUND'; end if;   -- 0행/없는 강의
  if v_ver <> p_expected_version then
    raise exception 'CONFLICT:expected %, got %', p_expected_version, v_ver;  -- 동시 수정 충돌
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
    if v_rows = 0 then raise exception 'TRANSCRIPT_NOT_FOUND'; end if;  -- 0행 변경
  end if;

  -- 평가 작업본 저장(공개본 final은 건드리지 않음) + 버전 증가 + 무효화 표시
  update public.evaluations set
    review_draft = p_review_draft,
    status = 'in_review',
    stale = v_inputs_changed,     -- 입력 변경이면 재검수 필요, 검수 저장이면 false
    version = version + 1
  where lecture_id = p_lecture_id;

  -- 재계산·LLM은 별도 작업(트랜잭션 밖의 워커가 처리). 여기선 enqueue만(값싼 작업).
  if v_inputs_changed then
    update public.jobs set status='queued', execution_token=null, worker_id=null, run_after=now(), updated_at=now()
    where lecture_id = p_lecture_id and stage in ('analyze','evaluate');
    insert into public.jobs (lecture_id, stage, status) values (p_lecture_id, 'analyze', 'queued')
    on conflict (lecture_id, stage) do nothing;
  end if;

  return jsonb_build_object('version', v_ver + 1, 'stale', v_inputs_changed);
end; $$;

-- ============================================================
-- 3) publish_report — 원자적: 최종 공개본 생성 + 공개 상태 변경(한 UPDATE)
--    - stale(재검수 필요)면 공개 불가(최신 결과 검수 후에만)
--    - 버전 가드로 동시 수정/중복 공개 차단
--    - final(공개 스냅샷)만 여기서 기록 → 기존 공개본과 새 검수 내용 안 섞임
--    - rubric_id는 건드리지 않음(평가 당시 루브릭 유지)
-- ============================================================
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
  if v_stale then raise exception 'STALE:재계산/검수 후 공개 가능'; end if;   -- 오래된 분석 공개 차단

  -- 원자적 공개(단일 UPDATE): 공개 스냅샷 기록 + 상태 confirmed + 버전 증가
  update public.evaluations set
    final = p_final,
    status = 'confirmed',
    confirmed_by = v_uid,
    confirmed_at = now(),
    review_draft = null,      -- 작업본 정리(공개본과 분리 유지)
    version = version + 1
  where lecture_id = p_lecture_id and version = p_expected_version;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then raise exception 'CONFLICT_OR_DUP:공개 실패(동시 수정/중복 공개)'; end if;  -- 중복 공개 차단

  return jsonb_build_object('version', v_ver + 1, 'status', 'confirmed');
end; $$;

-- 권한: 관리자만(내부에서 is_admin 재검증)
revoke all on function public.save_review(uuid, int, jsonb, jsonb, text) from public, anon;
revoke all on function public.publish_report(uuid, int, jsonb) from public, anon;
grant execute on function public.save_review(uuid, int, jsonb, jsonb, text) to authenticated;
grant execute on function public.publish_report(uuid, int, jsonb) to authenticated;

-- 완료: 짧은 트랜잭션 저장·무효화 · 별도 재계산 작업 · 원자적 공개 · 공개본/검수본 분리.
