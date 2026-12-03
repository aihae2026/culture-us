# T3 — 업로드와 복구 가능한 작업 처리

## 개념(비유)
작업(job)을 **택배 운송장**처럼 DB에 남긴다. 브라우저가 꺼지거나 서버가 멈춰도 운송장이 남아 다른 일꾼이 이어받는다.

- **리스(lease)**: "이 일꾼이 N초간 이 작업을 맡음"의 만료 시각. 지나면 회수 대상.
- **실행 토큰(execution_token)**: claim할 때마다 새로 발급하는 일회용 열쇠. 결과를 쓸 때 토큰이 맞아야만 반영 → **오래된(회수된) 실행의 결과는 거부**.

## 파이프라인
`validate(코덱·길이 검증) → transcribe(STT) → analyze(지표) → evaluate(초안)` → **검수 대기**(관리자 확정 시 completed).

## 상태 구분(화면)
- 업로드중 / 검증중(validate) / 분석중(transcribe·analyze) / 검수대기(evaluate 성공) / 실패.
- 환산: `web/src/lib/upload.ts` `pipelinePhase()`.

## 구성요소
| 요소 | 파일 | 역할 |
|---|---|---|
| jobs 테이블·RPC | `supabase/migrations/2026-09-09-t3-jobs.sql` | 작업 엔진(아래) |
| Cron 배선(선택) | `supabase/migrations/2026-09-09-t3-cron.sql` | 회수+일꾼 깨우기+reconcile |
| 자가검사 | `supabase/tests/t3_selftest.sql` | fake provider 시나리오 검증 |
| 일꾼(Edge) | `supabase/functions/worker/index.ts` | claim→처리→complete/fail |
| 업로드 클라이언트 | `web/src/lib/upload.ts` | 파일 검증·경로 규칙·상태. (TUS 재개 함수 `tusUpload`가 있으나 **현재 호출되지 않음**) |
| 업로드 화면 | `web/src/app/(instructor)/lectures/new/page.tsx` | 표준 업로드(supabase-js) + register_upload |

## RPC(모두 SECURITY DEFINER)
- `register_upload(lecture, path)` — **인증 사용자용**. 소유권·객체존재·용량을 서버에서 재확인 후 강의에 경로 기록 + **최초 작업 원자 생성**(유니크로 중복 차단).
- `claim_job(stage, worker, lease)` — **service_role만**. `FOR UPDATE SKIP LOCKED` + 단계 동시상한. 리스·토큰 발급, attempts++.
- `heartbeat_job(id, token, lease)` — 토큰·미만료일 때만 리스 연장. 회수됐으면 false.
- `complete_job(id, token, result)` — 토큰·미만료일 때만 성공 처리 + 다음 단계 enqueue. 아니면 **false(오래된 결과 거부)**.
- `fail_job(id, token, err)` — 재시도 여유 있으면 지수 백오프로 재대기, 없으면 failed 확정.
- `reclaim_expired_jobs()` — 리스 만료 실행을 회수(토큰 무효화 → 옛 일꾼 결과 거부).
- `reconcile_lectures(dry_run)` — 파일↔DB 불일치(업로드 유실·작업 유실) 진단/복구.

## 내부 인증(별도 인증)
- 상태전이 RPC는 `anon/authenticated`에서 EXECUTE 회수, `service_role`만 부여.
- Edge 일꾼은 `Authorization: Bearer <worker_invoke>` 내부 비밀 검증(`internal_secrets` 테이블, RLS 전면 차단).
- **service_role 키·내부 비밀은 서버(Edge) 환경변수로만.** 브라우저/로그 노출 금지.

## 중복·복구 보장
- **중복 등록/최초 작업**: `unique(lecture_id, stage)` → register_upload 두 번 눌러도 작업 1개.
- **중복 실행**: `SKIP LOCKED` + 동시상한 → 두 일꾼이 같은 작업을 못 잡음.
- **멈춘 실행**: 리스 만료 → `reclaim_expired_jobs()`가 회수(Cron 매분).
- **파일/DB 불일치**: `reconcile_lectures(false)`(Cron 10분).

## 검증(fake provider)
`supabase/tests/t3_selftest.sql` 적용 후 `select * from public.t3_selftest();`
검증 시나리오: 중복 등록 방지 · 원자 claim+동시상한 · heartbeat · **lease 만료 회수** · **오래된 결과 쓰기 거부** · 옛 토큰 heartbeat 거부 · 재claim→다음 단계 · 재시도 소진 failed.
클라이언트 순수 로직: `web/tests/upload.test.ts`(파일검증·경로·상태환산).

## 미구현/실측 필요 → 본문 하단 ④ 참조
- 실제 STT/분석/평가 provider 배선(현재 `PROVIDER=fake`), Edge Function 배포, pg_cron/pg_net 활성화, 실제 코덱·길이 검증 라이브러리.
