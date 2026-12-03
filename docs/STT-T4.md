# T4 — STT 연결과 강사 화자 확인 (whisper-local 우선, 교체 가능)

## 결정 요약
- 원어가 매우 다양(영어·중국어·일본어·러시아어·필리핀어·몽골어·인니어·스페인어 3변형·프랑스어·태국어·베트남어·우즈베크·카자흐어 등)해서 **고정 혼합언어 세트로는 불가** → **다국어 자동감지가 되는 Whisper**를 우선 연결.
- **1번(로컬 faster-whisper)** 채택: 오디오를 외부로 보내지 않음(학생 음성 보호). 나중에 **2번(클라우드 STT)로 교체 가능** — 어댑터만 바꾸면 됨.

## 교체 가능 구조(어댑터)
- `web/src/lib/stt/index.ts`: `SttAdapter` 인터페이스 + 능력표 `STT_CAPS`(실제 지원만; 이름만으로 가정 안 함) + `ACTIVE_STT_PROVIDER`(env로 교체).
- 지금 연결: **whisper-local**(화자분리 없음→관리자 수동, 힌트는 `initial_prompt`만).
- 후보: assemblyai(인증 웹훅·화자수 힌트), sonix(코드스위칭), deepgram — 인터페이스만 구현하면 교체.

## 로컬 Whisper 연결
- `stt/whisper_local/transcribe.py`: 강의·용어집 조회 → 오디오 다운로드 → faster-whisper(large-v3,int8,CPU, `condition_on_previous_text=False`, `vad_filter=False`=무음 삭제 안 함) → **T2 정본 구간** 저장.
  - 언어: Whisper **자동감지값**만 저장(임의 생성 금지). 세그먼트 언어는 null.
  - 힌트: 용어집 → `initial_prompt`(Whisper의 유일한 실제 힌트).
  - 화자: 없음 → `role='unknown'`, `speaker=null`(강사 단정 금지).
  - 실행: `SUPABASE_URL`,`SUPABASE_SERVICE_ROLE_KEY` env 후 `python stt/whisper_local/transcribe.py <lecture_id>`. **service_role 키는 로컬 env로만.**
- `stt/whisper_local/core.py`(+`test_core.py`): 순수 로직(원어 추정·initial_prompt·T2 구간·결손 미은폐).

## 강사 화자 확인(관리자)
- 검토 화면(`ReviewEditor.tsx`)에 **구간별 역할(강사/학생/모름) 지정 + 화자 확인 저장**.
  - **speaker_0를 강사로 단정하지 않음**(자동 화자분리 없음 → 명시 지정만).
  - unknown 처리, 대표 구간 재생(타임스탬프 클릭), 원어 배지.
- 저장 RPC `confirm_speakers(lecture_id, speakers, corrected_segments)`:
  - 교정본·화자 요약 저장 + `speaker_confirmed=true` + 수정 이력 기록.
  - **종속 결과 무효화**: `evaluations.stale=true` + analyze/evaluate 작업 재대기(재실행).

## 비동기 STT용 인프라(미래 교체 대비, 지금은 미사용)
- 제출/완료 분리: `stt_mark_submitted`(provider·provider_job_id·submission_id 저장; 통신 단절 대비 먼저 저장).
- 웹훅 완료: `stt_complete_by_provider` — **provider_job_id + submission_id로 '현재 제출'만 수용**:
  - 중복/역순 도착 → `ignored_duplicate`, 이전 작업(재제출로 대체) → `ignored_stale_submission`, 삭제/없음 → `ignored_no_job`.
- 콜백 인증: 어댑터 `verifyCallback`(예: AssemblyAI식 커스텀 헤더). fake provider로 검증.

## 개인정보
- 로컬 Whisper라 **오디오(학생 음성 포함)를 외부로 전송하지 않음**. 승인되지 않은 학생 데이터 전송·보관 없음.
- 강사 리포트는 내부 전사와 분리(T1) — 학생 구간은 강사 공개본에 노출되지 않음.

## 테스트(실측)
- `cd web && npx tsx tests/stt.test.ts` → **27/27**(능력표·정규화·화자 확인·콜백 인증·웹훅 상태).
- `python stt/whisper_local/test_core.py` → **14/14**(원어 추정·프롬프트·T2 구간·결손 미은폐).
- `tsc --noEmit` 0, `npm run build` 성공.

## ④ 미구현·실측 필요
- **T4 마이그레이션 미적용**: `2026-09-09-t4-stt-speakers.sql`(provider/provider_job_id/submission_id, speakers/speaker_confirmed, evaluations.stale, confirm_speakers·stt_* RPC). **적용 후 배포**해야 화자 확인 저장이 동작.
- **로컬 Whisper 실행 환경**: 전사를 돌릴 컴퓨터 필요(상시 아님, 배치). faster-whisper 설치 + 모델 다운로드.
- **비동기 STT 실연동**: 실제 provider(assemblyai 등) 어댑터 구현·웹훅 라우트 배선은 교체 시점에. 현재는 fake provider로 인프라만 검증.
- **자동 화자분리**: 필요 시 pyannote/화자분리 STT를 어댑터로 추가(현재 수동 확인).
