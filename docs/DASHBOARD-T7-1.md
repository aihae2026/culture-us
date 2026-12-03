# T7 #1 — 대시보드·목록: 실제 작업 상태 · 실패 원인 · 재시도 · 가상 통계 제거

## 변경
- **실제 작업 상태**: `jobs` 테이블(단계·상태)로 강의별 처리 단계를 표시(검증/전사/분석/평가/검토중/완료/실패). 판정 로직 `web/src/lib/jobstatus.ts`.
- **실패 원인**: 실패 시 `jobs.last_error`를 화면에 노출.
- **권한 있는 재시도**: `retry_lecture` RPC(소유 강사 또는 관리자만) + `RetryButton`. 실패한 작업을 다시 대기로.
- **가상 통계 제거**: 대시보드의 가짜 ‘역량 추이’ 차트(`TrendChart`/`TREND`)와 관리자 가짜 ‘역량 통계’(`AdminStats`)를 **삭제**. 실제 통계는 T7 ‘통계’ 항목에서 확정 결과만 집계.

## 파일
- `web/src/lib/jobstatus.ts` (+ `web/tests/jobstatus.test.ts`) — 상태 판정(가짜 없음, 실패 원인/재시도 가능 표기).
- `web/src/components/RetryButton.tsx` — 권한 재시도 버튼(서버 RPC가 권한 재검증).
- `web/src/app/(instructor)/dashboard/page.tsx` — 실제 상태·실패·재시도, 가짜 차트 제거.
- `web/src/app/(admin)/admin/page.tsx` — AI 처리 현황에 실제 단계·실패·재시도, AdminStats 제거(정직한 안내).
- `supabase/migrations/2026-09-09-t7-1-retry.sql` — retry_lecture RPC.
- 삭제: `web/src/components/TrendChart.tsx`, `web/src/components/AdminStats.tsx`.

## 검증
- `npx tsx tests/jobstatus.test.ts` → **11/11**(실패 원인·재시도·단계 라벨·폴백, 가짜 아님).
- `tsc` 0, `build` 성공.

## ④ 미구현·실측
- **재시도 후 실제 재처리**: 재시도는 작업을 다시 대기로 돌리지만, 실제 재처리는 워커가 있어야 진행(현재 워커 미배선 → [PENDING-TASKS]).
- **실제 통계**: 확정 결과 기반 집계는 T7 ‘통계’ 항목.
- **T7-1 마이그레이션 적용 후 배포**(대시보드/관리자가 jobs를 읽음 — jobs는 T3에서 이미 있으므로 순서 무관, retry RPC만 신규).
