# T7 #2 — 리포트 제보: 저장 · 관리자 답변 · 해결 상태 · 이력

## 변경
- **제보 저장**: 강사 리포트의 ‘소통하기’ 버튼(동작 없던 것)을 실제 저장으로 교체. `feedback_threads`에 저장(전사 오류/의견 구분, 상태 open).
- **관리자 답변**: 관리자 검토 화면에 ‘강사 제보·답변’ 카드. 답변은 `feedback_messages`(이력)로 저장.
- **해결 상태**: 스레드 open/resolved 토글(해결자·시각 기록). 관리자 또는 작성자만.
- **이력**: 제보 원문 + 답변 메시지 시간순 표시(강사/관리자 구분).

## 파일
- `supabase/migrations/2026-09-09-t7-2-feedback.sql` — `feedback_messages` 테이블 + RLS, `feedback_threads`에 `resolved_by/at` + 상태 변경 정책.
- `web/src/components/FeedbackPanel.tsx` — 제보/답변/해결/이력 공용 컴포넌트(강사·관리자).
- `web/src/app/(instructor)/reports/[id]/ReportView.tsx`(+page.tsx `lectureId`) — 강사용 패널.
- `web/src/app/(admin)/admin/reviews/[id]/ReviewEditor.tsx` — 관리자용 패널.

## 권한(RLS)
- 조회/작성: 관리자 또는 해당 강의 소유 강사만. 본인 명의로만 작성.
- 상태 변경: 관리자 또는 제보 작성자.

## 검증
- `tsc` 0, `build` 성공. 늦은 결과 차단(alive 가드), 저장 실패 시 오류 표시.
- 실제 저장/답변/해결은 마이그레이션 적용 후 화면에서 확인.

## ④ 미구현·실측
- **T7-2 마이그레이션 적용 후 배포**(feedback_messages 테이블을 읽음).
- 알림(관리자 답변 시 강사에게 알림)은 후속.
