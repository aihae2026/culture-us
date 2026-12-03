"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

// 링크가 안 먹었을 때 이유를 사람 말로. (이전엔 아무 설명 없이 버튼만 잠겨 있었음)
const REASON: Record<string, string> = {
  expired: "이 링크는 이미 사용됐거나 유효기간이 지났어요. 링크는 한 번만 쓸 수 있어요.",
  bad_link: "링크 주소가 올바르지 않아요. 메일의 버튼을 다시 눌러 주세요.",
  failed: "링크 확인 중 문제가 생겼어요.",
  access_denied: "이 링크는 이미 사용됐거나 유효기간이 지났어요. 링크는 한 번만 쓸 수 있어요.",
  otp_expired: "이 링크는 이미 사용됐거나 유효기간이 지났어요. 링크는 한 번만 쓸 수 있어요.",
};

function ResetPasswordInner() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const params = useSearchParams();
  const alive = useRef(true);

  const [ready, setReady] = useState(false);      // 비밀번호를 바꿀 수 있는 상태(세션 있음)
  const [checking, setChecking] = useState(true); // 세션 확인 중
  const [reason, setReason] = useState("");       // 링크 실패 사유
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [resendEmail, setResendEmail] = useState("");
  const [resendMsg, setResendMsg] = useState("");

  useEffect(() => {
    alive.current = true;

    // 실패 사유는 두 군데로 올 수 있다.
    //  - 새 방식: /auth/confirm 이 ?error=expired 로 넘겨줌
    //  - 옛 방식: Supabase가 #error=access_denied&error_code=otp_expired 처럼 조각(#)에 담아 보냄
    const hash = typeof window !== "undefined" ? new URLSearchParams(window.location.hash.replace(/^#/, "")) : null;
    const code = params.get("error") || hash?.get("error_code") || hash?.get("error") || "";
    if (code) setReason(REASON[code] ?? "링크를 확인할 수 없었어요.");

    supabase.auth.getSession().then(({ data }) => {
      if (!alive.current) return;
      setReady(!!data.session);
      setChecking(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (!alive.current || !session) return;
      setReady(true); setChecking(false); setReason("");
    });
    return () => { alive.current = false; sub.subscription.unsubscribe(); };
  }, []); // eslint-disable-line

  const change = async () => {
    setMsg("");
    if (pw.length < 6) { setMsg("비밀번호는 6자 이상이어야 해요."); return; }
    if (pw !== pw2) { setMsg("두 비밀번호가 서로 달라요."); return; }
    if (busy) return; setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (!alive.current) return; setBusy(false);
    if (error) { setMsg("변경에 실패했어요. 링크가 만료됐다면 아래에서 새 링크를 받아 주세요."); return; }
    setMsg("비밀번호를 변경했어요. 로그인 화면으로 이동합니다…");
    setTimeout(() => router.replace("/login"), 1400);
  };

  const resend = async () => {
    setResendMsg("");
    const email = resendEmail.trim();
    if (!email) { setResendMsg("이메일을 입력해 주세요."); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setResendMsg(error
      ? "보내지 못했어요. 이메일 주소를 확인하거나 관리자에게 임시 비밀번호를 요청해 주세요."
      : `${email} 로 새 링크를 보냈어요. 메일함(스팸함도)을 확인해 주세요.`);
  };

  const inputCls = "w-full px-4 py-3 bg-[#FBF3EC] border border-[#F1E7DD] rounded-xl text-[15px] outline-none focus:border-[#FF7A5C]";
  const blocked = !checking && !ready;

  return (
    <div className="grow bg-[#FFF9F3] flex items-center justify-center px-5 py-10">
      <div className="w-full max-w-[420px] bg-white border border-[#F1E7DD] rounded-[22px] p-8">
        <h1 className="text-[22px] font-extrabold mb-1.5">새 비밀번호 설정</h1>

        {checking && <p className="text-[14px] text-[#8A817C] mb-6">링크를 확인하는 중이에요…</p>}

        {blocked && (
          <>
            <div className="px-4 py-3 bg-[#FFF6F6] border border-[#F2C4C1] rounded-xl mb-5 text-[13.5px] text-[#B4231F] leading-relaxed">
              {reason || "이 화면은 메일의 링크를 통해 들어와야 열려요."}
            </div>
            <p className="text-[13.5px] text-[#8A817C] leading-relaxed mb-4">
              메일 앱이나 보안 프로그램이 링크를 미리 열어보면, 실제로 누르기 전에 한 번 쓰인 것으로 처리돼 이런 일이 생길 수 있어요.
              아래에 이메일을 넣고 새 링크를 받아 주세요.
            </p>
            <input value={resendEmail} onChange={(e) => setResendEmail(e.target.value)} placeholder="가입한 이메일 주소"
              className={inputCls + " mb-3"} />
            <button onClick={resend}
              className="w-full py-[14px] bg-[#FF7A5C] hover:bg-[#F2603F] text-white rounded-[14px] text-[15px] font-bold mb-3">
              새 링크 받기
            </button>
            {resendMsg && <p className={`text-sm mb-3 ${resendMsg.includes("못") ? "text-[#EF4444]" : "text-[#12915A]"}`}>{resendMsg}</p>}
            <p className="text-[12.5px] text-[#A69C95] leading-relaxed">
              계속 안 되면 관리자에게 <b>임시 비밀번호</b>를 요청하세요. 로그인 후 계정 화면에서 바꿀 수 있어요.
            </p>
          </>
        )}

        {ready && (
          <>
            <p className="text-[14px] text-[#8A817C] mb-6">새 비밀번호를 입력해 주세요.</p>
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="새 비밀번호(6자 이상)"
              className={inputCls + " mb-3"} />
            <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="새 비밀번호 확인"
              className={inputCls + " mb-3"} />
            {msg && <p className={`text-sm mb-3 ${msg.includes("실패") || msg.includes("달라") || msg.includes("6자") ? "text-[#EF4444]" : "text-[#12915A]"}`}>{msg}</p>}
            <button onClick={change} disabled={busy}
              className="w-full py-[14px] bg-[#FF7A5C] hover:bg-[#F2603F] disabled:opacity-60 text-white rounded-[14px] text-[15px] font-bold">
              {busy ? "변경 중…" : "비밀번호 변경"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// useSearchParams는 Suspense 경계가 필요.
export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="grow bg-[#FFF9F3]" />}>
      <ResetPasswordInner />
    </Suspense>
  );
}
