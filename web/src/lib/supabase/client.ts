import { createBrowserClient } from "@supabase/ssr";

// 브라우저용 Supabase 클라이언트.
// 여러 번 호출해도 괜찮다 — @supabase/ssr(0.12.x)이 브라우저에서는 내부적으로
// 같은 인스턴스를 돌려준다(createBrowserClient.js의 cachedBrowserClient).
// 서버 렌더링 중에는 매번 새로 만든다(요청끼리 상태가 섞이면 안 되므로) — 이것도 라이브러리가 처리.
export const supabaseBrowser = () =>
  createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
