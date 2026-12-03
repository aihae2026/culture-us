# T5 — 정량 지표와 LLM 평가 분리

세 층으로 분리: **코드 지표(사실)** · **LLM 이벤트 추출(코드가 검증)** · **별도 LLM 평가(가드)**.

## ① 코드 지표 — `web/src/lib/metrics.ts`
- **분모 = 원본 길이(durationSec, ffprobe)**. STT 구간 합이 아님. 단위 = 초/퍼센트.
- **발화시간**: 화자 구간을 **중첩 병합 후** 합(중복 계산 방지). `mergeIntervals`.
- **속도(WPM)**: 언어별 단어수 합 / 발화분. **공백 없는 언어(중국어·일본어·태국어 등)는 문자 기반**, 나머지는 공백 토큰.
- **STT 구간 공백 ≠ 무음**: `sttGapSec`는 참고용으로 따로 표기. **실제 무음(realSilence)은 전처리(T3-1) energySilence가 제공될 때만** 계산.
- **0 나누기·결손은 0으로 숨기지 않고 null**.
- `method` 필드에 각 지표의 분모·단위·방법을 함께 저장(감사용).

## ② LLM 이벤트 추출 + 코드 검증 — `web/src/lib/llm/index.ts`
- 어댑터 `LlmEventExtractor`가 질문·참여 등 **이벤트 후보 + 근거 구간 ID**를 냄(교체 가능, 지금은 fake).
- **코드가 검증한 뒤에만 집계**(`verifyEvents`): 없는 근거 ID(**허위 근거**) 거부, 시각 범위 확인, **중복 제거**, 화자(role) 확인 → 유형별/강사별 집계.
- 각 이벤트에 **`classificationUncertain: true`**(의미 분류 오류 가능) 표시.

## ③ 별도 LLM 평가 + 가드 — `web/src/lib/llm/index.ts`
- 어댑터 `LlmEvaluator`가 4개 영역 강점·개선·제안 + 근거 ID를 냄(교체 가능, 지금은 fake).
- **지표 잠금(`lockMetrics`)**: LLM이 낸 metrics는 버리고 **코드 계산값을 권위값으로 강제**(LLM이 못 바꿈).
- **허위 근거 제거(`verifyEvidenceIds`)**: 실제 구간에 없는 근거 ID 제거.
- **관측 불가 단정 차단(`guardUnobservable`)**: 근거 없는 영역은 "단정하지 않음" 표시.
- **1시간 후반부까지 보장**: `chunkSegments`(시간 창 분할) → `mergeAreaResults`(근거 보존 합집합) → `coverageOk`(마지막 구간까지 커버 확인).
- **버전/사용량 저장(`EvalMeta`)**: model·promptVersion·rubricVersion·inputVersion·usage.
- **공개 정책(`canPublish`)**: **LLM confidence만으로 공개 불가** — 관리자 확정 + 검증된 근거가 있어야.

## 프롬프트 주입 방어
- `sanitizeForPrompt`/`toPromptSegments`: 세그먼트 텍스트를 **데이터로만** 취급, "ignore previous instructions"·"system:"·"위 지시 무시" 등 패턴 탐지·마스킹, 주입 세그먼트 ID 수집.

## 저장 스키마 — `supabase/migrations/2026-09-09-t5-metrics-eval.sql`
- `evaluations.eval_meta`(모델/프롬프트/루브릭/입력 버전 + 사용량)
- `analysis.metrics_meta`(지표 방법/버전), `analysis.events`(검증된 이벤트), `analysis.event_counts`(집계)

## 테스트(실측)
- `npx tsx tests/metrics.test.ts` → **20/20**(중첩 병합·언어별 단어·분모/단위·0나누기·긴 무음·STT공백≠무음).
- `npx tsx tests/llm.test.ts` → **25/25**(주입 방어·허위 근거·중복·의미오류 표시·지표 잠금·관측불가·버전/사용량·1시간 커버·공개 정책).
- `tsc` 0, build 성공.
- **완료 확인 항목 매핑**: 긴 무음✅ · 혼합 언어✅ · 0 나누기✅ · 허위 근거✅ · 프롬프트 주입✅ · confidence만으로 공개 금지✅.

## ④ 미구현·실측 필요
- **실제 LLM 연동**: OpenAI/Claude 등 실제 어댑터 구현은 교체 시점에(현재 fake로 인프라·가드 검증). 실제 모델·프롬프트·루브릭·입력 버전·사용량은 연동 시 기록.
- **analyze/evaluate 단계 배선**: 워커가 metrics.ts/llm 어댑터를 호출해 `analysis`·`evaluations`에 저장하도록 연결(현재 라이브러리·스키마까지).
- **화면 표시**: 검증된 이벤트 집계·관측불가 표시·버전 정보를 검토/리포트 화면에 노출(후속).
- **T5 마이그레이션 미적용**(승인 후 적용).
