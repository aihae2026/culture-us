# T7 #4 — 루브릭: 새 버전 저장·활성화 + 과거 평가 기준·결과 유지

## 변경
- **가짜 루브릭 화면 제거**: 하드코딩 4영역·‘v1’·동작 없는 버튼을 **실제 DB 버전 관리**로 교체.
- **버전 목록·활성화**: `rubrics` 실제 버전(번호·제목·항목 수·생성일·활성) 표시. ‘활성화’ 버튼 → `activate_rubric(version)` RPC로 **원자적 전환**(하나만 활성).
- **새 버전 저장**: 활성 버전 내용을 불러와 제목·내용(JSON) 편집 후 **비활성으로 저장**(version = max+1). 목록에서 활성화. JSON에 `items` 배열 필수 검증, 중복 버전 안내.
- **과거 평가 기준·결과 유지(핵심 버그 수정)**: 리포트/검토 화면이 **평가의 `rubric_id`(그 당시 루브릭)** 로 조회하도록 수정. 활성 루브릭이 바뀌어도 과거 평가는 만들어진 기준·결과 그대로 렌더(이전엔 항상 활성 루브릭으로 렌더 → 불일치 위험).

## 파일
- `supabase/migrations/2026-09-09-t7-4-rubric.sql` — `activate_rubric(version)` RPC(관리자, 원자적).
- `web/src/app/(admin)/admin/rubric/page.tsx` — 실제 버전 목록·활성화·새 버전 저장.
- `web/src/app/(instructor)/reports/[id]/page.tsx` · `web/src/app/(admin)/admin/reviews/[id]/page.tsx` — rubric_id 기준 조회(활성 폴백).

## 검증
- `tsc` 0, build 성공. 활성 전환은 `activate_rubric` 원자적(하나만 활성 유니크 인덱스 유지).
- 과거 평가: `evaluations.rubric_id` 고정(T6) + 화면이 그 id로 조회 → 기준·결과 유지.

## ④ 미구현·실측
- **T7-4 마이그레이션 적용 후 배포**(활성화 RPC 사용).
- 새 평가가 활성 rubric_id를 고정하는 것은 평가 생성(워커/스크립트) 시점 — 실제 자동 생성 배선은 후속([PENDING-TASKS]).
- 29항목 개별 편집 UI는 미제공(내용 JSON 편집으로 대체). 필요 시 후속.
