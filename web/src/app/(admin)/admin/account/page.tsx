import Link from "next/link";
import { redirect } from "next/navigation";
import AdminTopNav from "@/components/AdminTopNav";
import PasswordChange from "@/components/PasswordChange";
import { supabaseServer } from "@/lib/supabase/server";

// 관리자 본인 계정 화면.
// 관리자는 강사 라우트(/account 포함)에서 /admin으로 튕겨 나가도록 되어 있어,
// 예전에는 '자기 비밀번호를 바꿀 방법이 앱 안에 없었다'. 비밀번호를 바꾸려면 DB를 직접 건드려야 했다.
export default async function AdminAccountPage() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: prof } = await supabase.from("profiles").select("name,role").eq("id", user.id).single();

  return (
    <div className="grow bg-[#F6F7FB]">
      <AdminTopNav active="account" />
      <div className="max-w-[640px] mx-auto px-5 sm:px-10 pt-8 pb-12">
        <h1 className="text-2xl font-extrabold mb-1">내 계정</h1>
        <p className="text-sm text-[#98A0B0] mb-6">관리자 계정 정보와 비밀번호를 관리해요.</p>

        <div className="bg-white border border-[#EAECF2] rounded-[18px] p-5 sm:p-6 mb-5">
          <h2 className="text-base font-extrabold mb-4">계정 정보</h2>
          <dl className="m-0 grid grid-cols-[72px_1fr] gap-x-3 gap-y-2.5 text-sm">
            <dt className="text-[#98A0B0] font-bold">이름</dt><dd className="m-0 text-[#2B2F38]">{prof?.name || "-"}</dd>
            <dt className="text-[#98A0B0] font-bold">이메일</dt><dd className="m-0 text-[#2B2F38] break-all">{user.email}</dd>
            <dt className="text-[#98A0B0] font-bold">권한</dt>
            <dd className="m-0"><span className="px-2.5 py-1 bg-[#EEF1FB] text-[#4F6DDE] rounded-md text-xs font-bold">{prof?.role === "admin" ? "관리자" : prof?.role ?? "-"}</span></dd>
          </dl>
        </div>

        <div className="bg-white border border-[#EAECF2] rounded-[18px] p-5 sm:p-6 mb-5">
          <h2 className="text-base font-extrabold mb-2">비밀번호 변경</h2>
          <p className="m-0 mb-4 text-[13px] leading-relaxed text-[#98A0B0]">
            관리자 계정은 모든 강의와 리포트를 볼 수 있어요. <b className="text-[#6B7280]">추측하기 어려운 비밀번호</b>를 쓰고,
            다른 곳에서 쓰는 비밀번호를 그대로 쓰지 마세요.
          </p>
          <PasswordChange />
        </div>

        <div className="bg-white border border-[#EAECF2] rounded-[18px] p-5 sm:p-6">
          <h2 className="text-base font-extrabold mb-2">개인정보</h2>
          <p className="m-0 mb-3 text-[13px] leading-relaxed text-[#98A0B0]">
            이 서비스가 어떤 정보를 어떻게 다루는지 확인할 수 있어요.
          </p>
          <Link href="/privacy" target="_blank"
            className="inline-flex items-center px-4 py-2.5 bg-white border border-[#EAECF2] rounded-xl text-[13px] font-bold text-[#6B7280] hover:bg-[#F9FAFC] transition">
            개인정보 처리방침 보기 →
          </Link>
        </div>
      </div>
    </div>
  );
}
