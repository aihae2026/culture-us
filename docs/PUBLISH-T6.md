# T6 — 관리자 수정부터 공개까지

## 흐름(안전 규칙)
1. **임시 저장(save_review)** — 짧은 DB 트랜잭션으로 저장 + 무효화.
   - 전사 변경 시: `corrected_segments` 저장 + **full_text 재계산(서버)** + **revision +1** + 이력.
   - **수정 종류에 따라 영향받는 결과만 stale**: `transcript`/`speaker`(입력 변경) → `stale=true` + analyze/evaluate **재큐잉(별도 작업)**; `evaluation`(검수) → `stale=false`.
   - **재계산·LLM은 트랜잭션 밖의 별도 작업**(워커)에서. 여기선 enqueue만.
   - **낙관적 동시성**: `version` 불일치 → `CONFLICT`(동시 수정 충돌). 0행/없는 강의 → 예외.
   - 공개본 `final`은 건드리지 않고 **작업본 `review_draft`** 에만 저장(공개본·검수본 분리).
2. **확정 공개(publish_report)** — **원자적**(단일 UPDATE): 최종 공개본 `final` 스냅샷 기록 + `status='confirmed'` + `version+1` + `review_draft=null`.
   - **stale면 공개 불가**(최신 결과 검수 후에만).
   - **version 가드로 동시 수정/중복 공개 차단**.
   - **rubric_id 유지**(평가 당시 루브릭). 어디서도 변경하지 않음.

## 공개본/검수본 분리 · 강사 화면
- 편집 원본 우선순위: `review_draft`(작업본) → `final`(공개본) → `ai_draft`. 검수 중 편집은 **공개본에 안 섞임**.
- 강사 리포트(`reports/[id]`)는 `status='confirmed'`일 때만 **`final`만** 조회. `review_draft`는 절대 안 읽음. RLS도 confirmed만 노출(setup.sql).

## 파일
- `supabase/migrations/2026-09-09-t6-publish.sql` — `transcripts.revision`, `evaluations.review_draft/version` + `save_review`/`publish_report` RPC.
- `supabase/tests/t6_selftest.sql` — 자가검사(관리자 컨텍스트 흉내).
- `web/src/app/(admin)/admin/reviews/[id]/page.tsx` — review_draft/version/stale 조회, 편집 원본 우선순위.
- `web/src/app/(admin)/admin/reviews/[id]/ReviewEditor.tsx` — save_review/publish_report 사용, 충돌·stale·중복 공개 메시지, 재검수 배너.

## 검증(자가검사) — 적용 후 `select * from public.t6_selftest();`
- 동시 수정 충돌 ✅ · 0행 변경(없는 강의) ✅ · 오래된 분석 공개 차단(stale) ✅ · 중복 공개 차단 ✅ · 검수 후 원자적 공개 ✅ · full_text·revision 갱신 ✅ · 공개본/검수본 분리 ✅
- 잘못된 근거: 앱에서 T5 `verifyEvidenceIds`로 제거(별도 검증).
- 강사 화면 공개본만: 강사 리포트가 `final`만 조회.

## ④ 미구현·실측 필요
- **T6 마이그레이션 적용 후 배포**(page가 review_draft/version/stale 컬럼을 읽으므로 순서 중요).
- **재계산 워커**: 입력 변경 시 재큐잉된 analyze/evaluate를 실제로 처리하는 워커는 후속(현재 수동 검수로 보완). 워커가 붙으면 "재계산→재검수→공개" 자동화.
- **동시 편집 UX**: 충돌 시 새로고침 안내(현재). 실시간 병합은 후속.
