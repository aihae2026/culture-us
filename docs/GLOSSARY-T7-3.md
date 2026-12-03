# T7 #3 — 용어집: 개인·공통 범위 · 중복 방지 · 승인 · STT 힌트 · 원문 강제치환 금지

## 변경
- **개인·공통 범위**: `glossaries.scope`('personal'|'common'). 개인은 강사 본인용, 공통은 모두 공용.
- **중복 방지**: 부분 유니크 인덱스 — 개인 `(instructor_id, lower(term))`, 공통 `lower(term)`. 클라이언트 1차 확인 + 서버 유니크가 최종 보장(23505 → 안내).
- **승인**: `glossaries.status`('approved'|'pending'|'rejected'). 개인 추가는 즉시 승인, **공통 제안은 대기 → 관리자 승인** 후에만 노출·힌트 사용. 강사는 자기 공통 제안을 스스로 승인 못함(RLS).
- **STT 힌트 연결**: `stt/whisper_local/transcribe.py`가 **승인된 공통 + 내 개인(승인)** 을 initial_prompt로. (`buildHintTerms`)
- **원문 강제치환 금지**: 용어집은 STT '힌트'로만 사용. 전사 원문을 자동 치환하지 않음(코드에 치환 로직 없음, UI/문서 명시).

## 파일
- `supabase/migrations/2026-09-09-t7-3-glossary.sql` — scope/status + 유니크 인덱스 + RLS 재정의.
- `web/src/lib/glossary.ts`(+`web/tests/glossary.test.ts`) — 정규화·중복·힌트 병합 10/10.
- `web/src/app/(instructor)/account/page.tsx` — 개인/공통 승인/내 제안 3구역 + 내 용어집·공통 제안 버튼 + 중복 안내.
- `web/src/components/GlossaryApproval.tsx` + `admin/instructors/page.tsx` — 관리자 공통 승인/거절·관리.
- `stt/whisper_local/transcribe.py` — 공통 승인 용어 힌트 반영.

## 권한(RLS)
- 조회: 내 것 + 승인된 공통(모두) + 관리자 전체.
- 작성: 개인(승인) 또는 공통 '제안'(대기); 관리자 자유.
- 수정: 관리자 전체, 강사는 자기 '개인'만(공통 자가승인 불가). 삭제: 관리자/본인.

## 검증
- `npx tsx tests/glossary.test.ts` → **10/10** · `tsc` 0 · build 성공.

## ④ 미구현·실측
- **T7-3 마이그레이션 적용 후 배포**(scope/status 컬럼·RLS 사용).
- 힌트 실제 반영은 로컬 Whisper 실행 시([PENDING-TASKS]).
