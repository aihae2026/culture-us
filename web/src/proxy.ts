// 요청이 화면에 닿기 전에 먼저 거치는 '문지기' — 로그인 안 한 사용자를 로그인 화면으로 보냄.
// Next.js 16에서 파일 규칙이 middleware → proxy 로 바뀌었다(기능 동일, 이름만 변경).
// 16부터 Node.js 런타임이 기본이라 @supabase/ssr 도 그대로 동작한다.
import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

export async function proxy(req: NextRequest) {
  const res = NextResponse.next();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (items) =>
          items.forEach(({ name, value, options }) => res.cookies.set(name, value, options)),
      },
    },
  );

  const { data: { user } } = await supabase.auth.getUser();
  const path = req.nextUrl.pathname;
  // 이메일(초대·재설정) 링크로 들어오는 경로는 아직 세션이 없으므로 공개여야 함.
  //  - /auth/confirm : 메일 링크의 착지점. 여기서 토큰을 확인해 세션 쿠키를 심는다.
  //                    (막아두면 로그인 화면으로 튕겨 초대 자체가 불가능해진다)
  //  - /reset-password: 비밀번호 설정 화면. 실패 시 이유를 보여줘야 하므로 항상 열어둔다.
  const isPublic = path === "/" || path.startsWith("/login")
    || path.startsWith("/reset-password") || path.startsWith("/auth/confirm")
    || path.startsWith("/privacy");   // 처리방침은 로그인 없이 볼 수 있어야 한다(법 제30조 공개 의무)

  if (!user && !isPublic) {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
