# T7 #5 — 계정·강사 관리: 저장 오류 · 초대 · 이용 정지 · 복구 링크 (+ 정지 후 토큰 차단)

## 변경
- **이용 정지 + 정지 후 기존 토큰 차단**: `profiles.suspended`. 관리자가 정지/해제.
  - **서버 레이아웃 게이트**((instructor)/(admin) layout)가 매 요청 `suspended` 확인 → `/suspended`로 차단(유효 토큰이어도).
  - **DB RESTRICTIVE 정책** `block_suspended`(lectures/transcripts/analysis/evaluations/glossaries/feedback_*/jobs): 정지 사용자는 REST API로 직접 접근해도 차단(기존 정책과 AND, 관리자 예외).
- **복구 링크**: 관리자가 강사 이메일로 `resetPasswordForEmail` 발송(비밀번호 대행 아님 — 강사가 직접 설정). `profiles.email` 백필 + 동기화 트리거.
- **초대**: 서버 라우트 `POST /api/admin/invite`(관리자 검증 + service_role로 Supabase 초대 메일). 초대받은 강사가 직접 비밀번호 설정해 가입(역할 instructor 고정).
- **저장 오류**: 정지 토글·복구·용어 추가 등에 성공/실패 메시지, 중복(23505) 안내.

## 파일
- `supabase/migrations/2026-09-09-t7-5-accounts.sql` — suspended/email, is_suspended(), RESTRICTIVE 차단, email 동기화 트리거.
- `web/src/app/(instructor)/layout.tsx` · `web/src/app/(admin)/layout.tsx` — 정지 게이트.
- `web/src/app/suspended/page.tsx` — 정지 안내(인증 그룹 밖).
- `web/src/app/(admin)/admin/instructors/page.tsx` — 상태 배지, 정지/해제, 복구 링크, 초대 폼.
- `web/src/app/api/admin/invite/route.ts` — 관리자 초대(service_role).

## 보안 원칙 준수
- 비밀번호 대행/계정 생성은 하지 않음. 복구·초대는 **Supabase 공식 메일 흐름**(강사 본인이 설정).
- service_role 키·내부 비밀은 **서버 환경변수로만**. 관리자 검증 후에만 사용.

## 검증
- `tsc` 0, build 성공.
- 정지: 레이아웃(앱) + RESTRICTIVE(DB) 이중 차단 → 유효 토큰도 접근 불가.
- `profiles`에는 차단 정책을 걸지 않음(레이아웃이 suspended를 읽어야 하므로).

## ④ 미구현·실측
- **T7-5 마이그레이션 적용 후 배포**(레이아웃/화면이 suspended/email 사용).
- **초대 기능**은 Vercel 환경변수 `SUPABASE_SERVICE_ROLE_KEY` 필요(미설정 시 라우트가 명확히 안내). 설정은 관리자 작업.
- 정지 시 Supabase 세션 강제 만료(admin ban)는 service_role 필요 → 후속(현재는 레이아웃+RLS로 실질 차단).
