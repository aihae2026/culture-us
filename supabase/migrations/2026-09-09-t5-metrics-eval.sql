-- ============================================================
-- T5: 정량 지표와 LLM 평가 분리 (델타 · 추가 전용/멱등적)
-- 저장: 모델·프롬프트·루브릭·입력 버전 + 사용량, 검증된 이벤트/집계, 지표 계산 방법.
-- (계산은 코드 lib에서. 여기선 결과 저장 컬럼만 추가.)
-- ============================================================

-- 평가 메타: {model, promptVersion, rubricVersion, inputVersion, usage:{inputTokens,outputTokens}}
alter table public.evaluations add column if not exists eval_meta jsonb;

-- 분석: 지표 계산 방법/버전(분모·단위·방법) + 검증된 이벤트와 집계
alter table public.analysis add column if not exists metrics_meta jsonb;      -- computeMetrics().method + 입력버전
alter table public.analysis add column if not exists events jsonb not null default '[]'::jsonb;      -- 검증 통과한 이벤트
alter table public.analysis add column if not exists event_counts jsonb not null default '{}'::jsonb; -- 유형별 집계(강사 발화 기준 포함)

-- 완료: 코드 지표(권위값)와 LLM 평가/이벤트를 분리 저장. LLM은 지표를 바꾸지 못함(코드 lockMetrics).
