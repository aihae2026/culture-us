"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [resetMsg, setResetMsg] = useState("");

  // 비밀번호 찾기: 입력한 이메일로 재설정 링크 발송.
  const sendReset = async () => {
    setError(""); setResetMsg("");
    if (!email) { setError("먼저 이메일을 입력해 주세요."); return; }
    const supabase = supabaseBrowser();
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
    setResetMsg(error ? "발송에 실패했어요. 이메일을 확인해 주세요." : `${email} 로 비밀번호 재설정 링크를 보냈어요.`);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    const supabase = supabaseBrowser();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      const m = error?.message ?? "";
      setError(
        m.includes("Email not confirmed")
          ? "이메일 인증이 안 된 계정이에요. Supabase에서 계정을 Confirm 해 주세요."
          : m.includes("Invalid login credentials")
          ? "이메일 또는 비밀번호가 올바르지 않아요."
          : m || "로그인에 실패했어요.",
      );
      setLoading(false);
      return;
    }
    const { data: prof } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", data.user.id)
      .single();
    router.replace(prof?.role === "admin" ? "/admin" : "/dashboard");
  };

  return (
    <div className="w-full grow grid grid-cols-1 md:grid-cols-[1.1fr_1fr]">
      {/* 좌 브랜드 패널 */}
      <div className="relative overflow-hidden px-14 py-16 flex flex-col justify-between text-white"
        style={{ background: "linear-gradient(150deg, #FF7A5C, #FF9E7A)" }}>
        <div className="flex items-center gap-3 relative z-10">
          <span className="w-11 h-11 rounded-[14px] flex items-center justify-center" style={{ background: "rgba(255,255,255,0.22)" }}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 15c3-1 5-1 8 0s5 1 8 0" /><path d="M4 9c3-1 5-1 8 0s5 1 8 0" /></svg>
          </span>
          <span className="font-jua text-[28px] tracking-wide">CULTURE:US</span>
        </div>
        <div className="relative z-10">
          <h1 className="text-[38px] font-extrabold leading-[1.35] mb-4 tracking-tight">강의를 녹음하면,<br />성장이 보여요</h1>
          <p className="text-base leading-relaxed opacity-90">결혼이민여성 강사님들의 문화 강의를<br />AI가 분석하고, 따뜻한 피드백으로 이어드려요.</p>
        </div>
        <div className="flex items-end gap-1.5 h-[60px] relative z-10">
          {[30, 60, 90, 50, 75, 40, 100, 55, 80, 35, 65].map((h, i) => (
            <div key={i} className="w-[5px] rounded" style={{ height: `${h}%`, background: `rgba(255,255,255,${0.5 + h / 250})` }} />
          ))}
        </div>
        <div className="absolute -right-20 top-10 w-80 h-80 rounded-full" style={{ background: "rgba(255,255,255,0.10)" }} />
        <div className="absolute right-16 -bottom-16 w-52 h-52 rounded-full" style={{ background: "rgba(255,255,255,0.08)" }} />
      </div>

      {/* 우 로그인 폼 */}
      <div className="bg-white flex items-center justify-center p-12">
        <form onSubmit={onSubmit} className="w-full max-w-[380px]">
          <h2 className="text-[26px] font-extrabold mb-1.5">다시 만나 반가워요</h2>
          <p className="text-sm text-[#8A817C] mb-8">계정 정보를 입력하고 로그인해 주세요.</p>

          <label className="block text-[13px] font-bold mb-2">이메일</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email"
            placeholder="you@example.com"
            className="w-full px-4 py-3 bg-[#FBF3EC] border border-[#F1E7DD] rounded-xl text-[15px] outline-none focus:border-[#FF7A5C] mb-[18px]" />

          <label className="block text-[13px] font-bold mb-2">비밀번호</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password"
            placeholder="••••••••"
            className="w-full px-4 py-3 bg-[#FBF3EC] border border-[#F1E7DD] rounded-xl text-[15px] outline-none focus:border-[#FF7A5C] mb-3" />

          {error && <p className="text-sm text-[#EF4444] mb-3">{error}</p>}

          <button type="submit" disabled={loading}
            className="w-full py-[15px] bg-[#FF7A5C] hover:bg-[#F2603F] disabled:opacity-60 transition text-white rounded-[14px] text-[15px] font-bold mb-5"
            style={{ boxShadow: "0 6px 16px rgba(255,122,92,0.32)" }}>
            {loading ? "로그인 중…" : "로그인"}
          </button>

          <div className="text-center mb-4">
            <button type="button" onClick={sendReset} className="text-[13px] text-[#4F6DDE] font-bold hover:underline">비밀번호를 잊으셨나요?</button>
            {resetMsg && <p className={`text-[13px] mt-2 ${resetMsg.includes("실패") ? "text-[#EF4444]" : "text-[#12915A]"}`}>{resetMsg}</p>}
          </div>

          <div className="px-4 py-3 bg-[#FBF3EC] rounded-xl text-[13px] text-[#8A817C] leading-relaxed text-center">
            계정은 <b className="text-[#6B615B]">관리자가 발급</b>해 드려요.<br />문의는 담당 매니저에게 연락해 주세요.
          </div>
        </form>
      </div>
    </div>
  );
}
