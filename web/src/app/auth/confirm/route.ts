import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";

// 이메일 링크(초대·비밀번호 재설정) 착지점 — 서버에서 토큰을 확인하고 세션 쿠키를 심는다.
// 왜 이 라우트가 필요한가:
//  - 기존에는 메일의 {{ .ConfirmationURL }}이 Supabase /auth/v1/verify로 갔다가
//    토큰을 URL 조각(#access_token=...)에 담아 /reset-password로 넘겼다(implicit 방식).
//  - 그런데 이 앱의 브라우저 클라이언트는 @supabase/ssr(createBrowserClient)이라 기본이 PKCE고
//    세션을 쿠키로 관리한다. 조각(#)에 실린 토큰과 서로 맞지 않아 세션이 안 잡히는 경우가 생김.
//  - 또 실패해도 오류가 조각(#)에 담겨 오기 때문에 서버가 볼 수 없고, 화면은 이유 없이 먹통이 됐다.
//  - 그래서 메일 링크를 이 라우트로 보내고 여기서 verifyOtp(token_hash)로 직접 확인한다.
//    성공하면 쿠키 세션이 생기고, 실패하면 '이유'를 쿼리로 붙여 화면이 설명할 수 있게 한다.
// 메일 템플릿(대시보드)에서 링크를 이렇게 바꿔야 동작한다 — docs/EMAIL-SETUP.md 참고:
//   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/reset-password

const ALLOWED_TYPES: EmailOtpType[] = ["invite", "recovery", "signup", "magiclink", "email", "email_change"];

// 열린 리다이렉트 방지: 우리 사이트 내부로만 보낸다.
//
// 문자열 모양만 보면 막을 수 없다 — "/\evil.com"은 앞이 "/"이고 "//"로 시작하지도 않지만,
// 브라우저(WHATWG URL)는 특수 스킴에서 역슬래시를 "/"처럼 읽으므로 https://evil.com/ 으로 나간다.
// 그래서 실제로 URL을 만들어 보고 origin이 우리 것인지로 판정한다.
// export 이유 — 이 가드는 보안용이라 테스트로 고정해 둔다(tests/auth-confirm.test.ts).
export function safeNext(raw: string | null, origin: string): string {
  const fallback = () => { try { return new URL("/reset-password", origin).href; } catch { return "/reset-password"; } };
  try {
    const u = new URL(raw || "/reset-password", origin);
    return u.origin === origin ? u.href : fallback();
  } catch {
    return fallback();   // 주소로 해석조차 안 되는 값
  }
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const next = safeNext(url.searchParams.get("next"), url.origin);   // 같은 origin으로 확인된 절대 주소

  // 실패는 항상 비밀번호 설정 화면으로 보내되, 왜 안 됐는지를 함께 넘긴다(먹통 방지).
  const fail = (reason: string) => NextResponse.redirect(new URL(`/reset-password?error=${reason}`, url.origin));

  if (!tokenHash || !type || !ALLOWED_TYPES.includes(type)) return fail("bad_link");

  // 리다이렉트 응답에 직접 쿠키를 심는다(응답을 먼저 만들어야 세션 쿠키가 실린다).
  const res = NextResponse.redirect(next);
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (items) => items.forEach(({ name, value, options }) => res.cookies.set(name, value, options)),
      },
    },
  );

  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) {
    // 일회용 링크라 '이미 사용됨'과 '기간 만료'가 같은 오류로 온다. 화면에서 같이 안내한다.
    const m = (error.message || "").toLowerCase();
    return fail(m.includes("expired") || m.includes("invalid") || error.status === 403 ? "expired" : "failed");
  }
  return res;
}
