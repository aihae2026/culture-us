import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { needsConsent } from "@/lib/account";

// 강사 라우트: 서버에서 인증·역할을 다시 검증한다.
// - 미인증 → /login
// - 관리자 → /admin (강사 화면 접근 차단)
export default async function InstructorLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: prof } = await supabase.from("profiles").select("role,suspended,consent_at,consent_version").eq("id", user.id).single();
  if (prof?.suspended) redirect("/suspended");   // 정지 사용자: 유효 토큰이어도 매 요청 서버에서 차단
  if (prof?.role === "admin") redirect("/admin");
  if (needsConsent(prof?.consent_at ?? null, prof?.consent_version ?? null)) redirect("/consent"); // 미동의/연1회 재동의
  return <>{children}</>;
}
