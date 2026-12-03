-- A-3 워커 배선: 처리기(GitHub Actions Node 워커, service_role)가 결과를 기록하는 RPC.
-- 원칙:
--  - 이 함수들은 service_role(워커)만 실행. is_admin() 검사 대신 GRANT로 접근 제한.
--    (B-7 save_analysis_metrics는 관리자 UI 전용 → 워커는 job_write_analysis 사용)
--  - 상태전이(다음 단계 enqueue)는 기존 complete_job이 담당. 이 함수들은 '데이터 기록'만.
-- 적용: Supabase SQL Editor에 전문 실행(멱등적). setup.sql 통째 재실행 금지.

-- 1) validate 단계: 원본 길이(초) 기록 --------------------------
create or replace function public.job_set_duration(p_lecture_id uuid, p_seconds int)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  update public.lectures set duration_seconds = p_seconds where id = p_lecture_id;
  return jsonb_build_object('ok', true);
end; $$;

-- 2) transcribe 단계: STT 정본 구간·전문·화자·언어 기록(교정본은 건드리지 않음) ----
create or replace function public.stt_write_transcript(
  p_lecture_id uuid, p_segments jsonb, p_full_text text, p_speakers jsonb, p_language text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  insert into public.transcripts (lecture_id, segments, full_text, speakers, speaker_confirmed, language)
  values (p_lecture_id, coalesce(p_segments,'[]'::jsonb), coalesce(p_full_text,''),
          coalesce(p_speakers,'[]'::jsonb), false, p_language)
  on conflict (lecture_id) do update
    set segments = excluded.segments,
        full_text = excluded.full_text,
        speakers = excluded.speakers,
        speaker_confirmed = false,          -- 재전사 시 화자 재확인 필요
        corrected_segments = null,          -- 새 전사 → 옛 교정본은 무효(새 AI 역할이 보이도록)
        correction_log = '[]'::jsonb,
        language = excluded.language;
  return jsonb_build_object('ok', true, 'segments', jsonb_array_length(coalesce(p_segments,'[]'::jsonb)));
end; $$;

-- 3) analyze 단계: 지표 기록(워커용; computeMetrics 결과를 넘겨받음) ---------
create or replace function public.job_write_analysis(
  p_lecture_id uuid, p_metrics jsonb, p_metrics_meta jsonb default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  insert into public.analysis (lecture_id, metrics, metrics_meta)
  values (p_lecture_id, coalesce(p_metrics,'{}'::jsonb), p_metrics_meta)
  on conflict (lecture_id) do update
    set metrics = excluded.metrics,
        metrics_meta = coalesce(excluded.metrics_meta, public.analysis.metrics_meta);
  return jsonb_build_object('ok', true);
end; $$;

-- 권한: 워커(service_role)만. 일반/anon/authenticated는 차단.
revoke all on function public.job_set_duration(uuid, int) from public, anon, authenticated;
revoke all on function public.stt_write_transcript(uuid, jsonb, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.job_write_analysis(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.job_set_duration(uuid, int) to service_role;
grant execute on function public.stt_write_transcript(uuid, jsonb, text, jsonb, text) to service_role;
grant execute on function public.job_write_analysis(uuid, jsonb, jsonb) to service_role;

-- 완료: 워커가 duration/transcript/analysis를 기록하는 service_role 전용 RPC 3종.
