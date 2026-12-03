import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabase/server";

// 강사 초대: 관리자만. 서버에서 관리자 검증 후 service_role로 Supabase 초대 메일 발송.
// ⚠️ SUPABASE_SERVICE_ROLE_KEY 는 서버 환경변수로만(브라우저/로그 노출 금지).
export async function POST(req: Request) {
  // 1) 호출자 인증·관리자 검증(쿠키 세션)
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });
  const { data: prof } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (prof?.role !== "admin") return NextResponse.json({ error: "관리자만 초대할 수 있어요." }, { status: 403 });

  // 2) 입력
  let email = "", name = "";
  try { const b = await req.json(); email = (b.email ?? "").trim(); name = (b.name ?? "").trim(); } catch { /* noop */ }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ error: "올바른 이메일을 입력해 주세요." }, { status: 400 });

  // 3) service_role 준비(없으면 명확히 안내)
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json({ error: "서버에 SUPABASE_SERVICE_ROLE_KEY가 설정되지 않았어요(관리자 초대 기능 활성화 필요)." }, { status: 500 });
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 4) 초대(초대받은 사람이 직접 비밀번호 설정). 역할은 instructor로 메타데이터 지정.
  const origin = new URL(req.url).origin;
  const { error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { name, role: "instructor" },
    redirectTo: `${origin}/reset-password`, // 초대받은 사람이 비밀번호를 직접 설정하는 화면
  });
  if (error) return NextResponse.json({ error: "초대 실패: " + error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
