# B-6 브랜딩 메일 설정 (한국펄벅재단 / CULTURE:US)

초대·비밀번호 재설정 메일의 **발신자·문구를 한국펄벅재단**으로 바꾸는 설정.
Supabase는 **Custom SMTP를 연결해야만** 메일 템플릿을 편집할 수 있음.

---

## 1. 메일 발송 서비스 가입 (Resend 권장)
- https://resend.com → 가입(무료: 월 3,000통 / 일 100통 — 충분)
- **API Keys** 또는 **SMTP** 메뉴에서 SMTP 정보 확인:
  - Host: `smtp.resend.com`
  - Port: `465`(SSL) 또는 `587`(TLS)
  - User: `resend`
  - Pass: 발급받은 **API Key**(`re_...`)
- (권장) **Domains**에서 재단 도메인(pearlsbuck.or.kr) 인증(SPF/DKIM) → 스팸 안 감.
  - 도메인 인증 전에는 테스트용 발신주소(onboarding@resend.dev)만 가능.

## 2. Supabase에 Custom SMTP 연결
- Supabase → **Authentication → Emails → SMTP Settings** → **Enable Custom SMTP**
- 입력:
  - Sender email: `no-reply@pearlsbuck.or.kr` (도메인 인증 시) 또는 Resend 테스트 주소
  - Sender name: `한국펄벅재단 CULTURE:US`
  - Host/Port/User/Pass: 위 Resend 값
- 저장. (⚠️ 이 값들은 대시보드에만 입력 — 코드/채팅 금지)

## 3. 템플릿 교체
SMTP 연결 후 **Authentication → Emails → Templates**에서 편집 가능해짐. 아래 문구로 교체.

> ℹ️ **이 템플릿 교체는 선택 사항입니다(권장이지만 필수 아님).**
> 라이브러리 소스(`@supabase/auth-js` GoTrueClient `_initialize`)를 확인한 결과, `flowType: "pkce"`여도
> **조각(#)에 담긴 implicit 토큰을 먼저 검사해서 처리**합니다(`_isImplicitGrantCallback`이 `_isPKCECallback`보다 먼저).
> 즉 기존 `{{ .ConfirmationURL }}` 링크로도 세션은 잡힙니다.
> `otp_expired`의 실제 사용자 피해는 "실패해도 화면이 이유를 안 알려주고 먹통"이었고, 그건 **코드에서 이미 고쳤습니다**(대시보드 작업 불필요).
> 아래 교체를 하면 좋아지는 점: 실패 사유가 조각(#)이 아니라 서버가 볼 수 있는 형태로 오고, 로직이 서버 한 곳에 모입니다.
>
> ⚠️ **링크가 `{{ .ConfirmationURL }}`이 아니라 `{{ .SiteURL }}/auth/confirm?token_hash=...` 입니다.**
> 이게 `otp_expired` 대책의 핵심입니다. 이유:
> - `{{ .ConfirmationURL }}`은 Supabase가 토큰을 확인한 뒤 **URL 조각(`#access_token=...`)** 에 담아 넘깁니다(implicit 방식).
>   이 앱은 `@supabase/ssr`(쿠키 세션·PKCE 기본)이라 조각 방식과 어긋나 세션이 안 잡히는 경우가 있었습니다.
> - 게다가 실패 사유도 조각(`#error=...`)에 실려 서버가 못 보고, 화면은 **이유 없이 버튼만 잠긴 상태**가 됐습니다.
> - 새 링크는 우리 서버의 `/auth/confirm`으로 와서 `verifyOtp(token_hash)`로 직접 확인하고 쿠키 세션을 심습니다.
>   실패하면 `?error=expired`로 넘겨 화면이 사람 말로 설명하고 **새 링크 받기** 버튼을 보여줍니다.
>
> ✅ **함께 확인**: Authentication → URL Configuration → **Site URL**이 실제 서비스 주소인지 확인하세요.
> 템플릿의 `{{ .SiteURL }}`이 여기서 옵니다. 잘못돼 있으면 링크가 엉뚱한 곳으로 갑니다.
> (기존 `{{ .ConfirmationURL }}` 링크도 계속 동작은 합니다 — 화면이 두 방식을 다 받아줍니다.)

### 초대(Invite user)
- Subject: `[CULTURE:US] 한국펄벅재단 강사 계정 초대`
```html
<div style="font-family:'Malgun Gothic',AppleSDGothicNeo,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#3D342F">
  <div style="font-size:22px;font-weight:800;color:#FF7A5C">CULTURE:US</div>
  <p style="font-size:13px;color:#8A817C;margin:4px 0 0">한국펄벅재단 다문화 이해교육 강사 지원 플랫폼</p>
  <hr style="border:none;border-top:1px solid #F1E7DD;margin:20px 0">
  <h2 style="font-size:18px;margin:0 0 8px">강사 계정으로 초대되었습니다</h2>
  <p style="font-size:15px;line-height:1.7">
    안녕하세요.<br>
    <b>한국펄벅재단</b>이 CULTURE:US에 <b>다문화 이해교육 강사</b>로 회원님을 초대했습니다.
    아래 버튼을 눌러 비밀번호를 설정하고 시작해 주세요.
  </p>
  <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/reset-password" style="display:inline-block;margin:16px 0;padding:14px 28px;background:#FF7A5C;color:#fff;text-decoration:none;border-radius:12px;font-weight:700">비밀번호 설정하고 시작하기</a>
  <p style="font-size:13px;color:#8A817C;line-height:1.6">본 메일은 한국펄벅재단 CULTURE:US 관리자가 발송했습니다. 초대를 요청한 적이 없다면 무시하셔도 됩니다.</p>
</div>
```

### 비밀번호 재설정(Reset password)
- Subject: `[CULTURE:US] 비밀번호 재설정 안내`
```html
<div style="font-family:'Malgun Gothic',AppleSDGothicNeo,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#3D342F">
  <div style="font-size:22px;font-weight:800;color:#FF7A5C">CULTURE:US</div>
  <p style="font-size:13px;color:#8A817C;margin:4px 0 0">한국펄벅재단 다문화 이해교육 강사 지원 플랫폼</p>
  <hr style="border:none;border-top:1px solid #F1E7DD;margin:20px 0">
  <h2 style="font-size:18px;margin:0 0 8px">비밀번호 재설정</h2>
  <p style="font-size:15px;line-height:1.7">비밀번호 재설정 요청이 접수되었습니다. 아래 버튼을 눌러 새 비밀번호를 설정하세요.</p>
  <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password" style="display:inline-block;margin:16px 0;padding:14px 28px;background:#FF7A5C;color:#fff;text-decoration:none;border-radius:12px;font-weight:700">새 비밀번호 설정</a>
  <p style="font-size:13px;color:#8A817C;line-height:1.6">본인이 요청하지 않았다면 이 메일을 무시하세요. 비밀번호는 변경되지 않습니다.</p>
</div>
```

---

## 참고
- Custom SMTP 연결 전까지는 Supabase 기본 발신자로 나가고 템플릿 편집 불가(현재 상태).
- 지금도 초대·재설정은 작동함(발신자·문구만 기본값). 정식 운영 전에 이 설정을 하면 됨.
- 발신자 이름을 '한국펄벅재단'으로 하는 것은 재단 본인 계정이므로 정당함(사칭 아님).

---

## 4. `otp_expired`(링크 만료) 안내

일회용 링크라서 **한 번 열리면 끝**입니다. 다음 경우 사용자가 누르기도 전에 소모될 수 있습니다.
- 메일 앱·백신·회사 메일 게이트웨이가 **링크를 미리 열어 안전한지 검사**할 때
- 링크를 이미 한 번 눌렀을 때(뒤로 가기 후 재클릭 포함)

코드로 완전히 막을 수는 없습니다(일회용 토큰의 성질). 대신 이렇게 처리합니다.
1. 비밀번호 설정 화면이 **왜 안 되는지 설명**하고 **새 링크 받기**를 바로 제공(구현됨).
2. 그래도 안 되면 관리자 → 계정관리에서 **임시 비밀번호 발급**(이미 있음). 가장 확실한 우회로.
