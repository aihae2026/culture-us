# T7 #7 — PWA: 설치 · 세션 갱신 · 로그아웃 · 업로드 · 개인정보 캐시 방지

## 변경
- **설치(installable)**: `public/manifest.webmanifest`(이름·아이콘 192/512·standalone·테마색) + 서비스워커 → 홈화면 설치 가능. 루트 레이아웃 metadata에 manifest·아이콘·themeColor 연결.
- **서비스워커(`public/sw.js`)** — **개인정보 캐시 방지가 핵심**:
  - **정적 자원만** cache-first(`/_next/static/`, 아이콘·매니페스트·이미지·폰트·CSS).
  - **문서(HTML)·API·Supabase 응답은 캐시하지 않음**(respondWith 안 함 → 브라우저 네트워크 그대로). 인증·개인 데이터가 SW에 저장되지 않음.
  - GET 이외·타 출처(예: Supabase) 요청은 건드리지 않음.
- **세션 갱신**: 미들웨어(proxy)가 요청마다 세션 갱신 + `PwaRegister`가 앱 포커스 시 `getSession()`으로 만료 토큰 방지.
- **로그아웃**: `signOut` 후 **모든 캐시 삭제 + SW에 clear-caches 메시지**(개인정보 잔류 방지).
- **업로드**: SW가 업로드(POST/PATCH·타 출처)를 건드리지 않는다. 이어올리기는 제공하지 않으므로, 업로드 중 끊기면 같은 파일을 다시 올려야 한다.

## 파일
- `public/manifest.webmanifest`, `public/sw.js`, `public/icon-192.png`, `public/icon-512.png`
- `web/src/components/PwaRegister.tsx` — SW 등록 + 세션 갱신 보조(루트 레이아웃에 추가).
- `web/src/components/LogoutButton.tsx` — 로그아웃 시 캐시 전면 삭제.
- `web/src/app/layout.tsx` — manifest/아이콘/themeColor + PwaRegister.

## 검증
- `tsc` 0, build 성공, 마이그레이션 없음.
- 개인정보 캐시 방지: SW는 정적 자원만 저장, HTML/API/Supabase 미캐시(설계상 잔류 없음).

## ④ 미구현·실측
- 실제 '설치' 프롬프트·오프라인 동작은 배포(HTTPS) 환경에서 확인 필요(로컬 빌드까지 검증).
- 오프라인 전용 화면(네트워크 없음 안내)은 미제공 — 정적 자원만 캐시(개인정보 보호 우선).
- iOS Safari는 홈화면 추가 방식(설치 프롬프트 제한) — 표준 매니페스트로 대응.
