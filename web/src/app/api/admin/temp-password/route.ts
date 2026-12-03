import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabase/server";
import { genTempPassword } from "@/lib/account";

// 관리자 임시 비밀번호 발급: 관리자 검증 후 service_role로 대상 강사의 비번을 무작위 임시값으로 설정.
// ⚠️ 관리자가 임시 비번을 보게 됨 → 강사에게 전달하고 '즉시 변경' 안내. service_role은 서버 env로만.
export async function POST(req: Request) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });
  const { data: prof } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (prof?.role !== "admin") return NextResponse.json({ error: "관리자만 발급할 수 있어요." }, { status: 403 });

  let userId = "";
  try { userId = (await req.json())?.userId ?? ""; } catch { /* noop */ }
  if (!userId) return NextResponse.json({ error: "대상 강사가 없어요." }, { status: 400 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return NextResponse.json({ error: "서버에 SUPABASE_SERVICE_ROLE_KEY가 설정되지 않았어요(임시 비번 기능 활성화 필요)." }, { status: 500 });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const tempPassword = genTempPassword(12);
  // email_confirm: 관리자 발급 임시비번은 즉시 로그인 가능해야 함(미확인 계정도 확정 처리).
  const { error } = await admin.auth.admin.updateUserById(userId, { password: tempPassword, email_confirm: true });
  if (error) return NextResponse.json({ error: "발급 실패: " + error.message }, { status: 400 });
  return NextResponse.json({ password: tempPassword });
}
