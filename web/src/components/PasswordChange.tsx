"use client";
import { useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

// 비밀번호 변경 — 강사 계정 화면과 관리자 계정 화면이 같이 쓴다.
// (관리자는 강사 라우트에서 튕겨 나가도록 되어 있어, 예전에는 자기 비밀번호를 바꿀 화면이 아예 없었다.)
export default function PasswordChange() {
  const supabase = supabaseBrowser();
  const alive = useRef(true);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const change = async () => {
    if (busy) return;
    if (pw.length < 6) { setMsg("비밀번호는 6자 이상이어야 해요."); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (!alive.current) return;
    setBusy(false);
    setMsg(error ? "변경에 실패했어요. 다시 시도해 주세요." : "비밀번호를 변경했어요.");
    if (!error) setPw("");
    setTimeout(() => alive.current && setMsg(""), 3000);
  };
  return (
    <div>
      <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="새 비밀번호(6자 이상)" className="w-full px-4 py-3 bg-[#FBF3EC] border border-[#F1E7DD] rounded-xl text-[15px] outline-none focus:border-[#FF7A5C] mb-3" />
      <div className="flex items-center gap-3">
        <button onClick={change} disabled={busy} className="px-5 py-2.5 bg-white border border-[#F1E7DD] text-[#6B615B] rounded-xl text-sm font-bold disabled:opacity-60">변경하기</button>
        {msg && <span className={`text-sm ${msg.includes("실패") || msg.includes("6자") ? "text-[#EF4444]" : "text-[#17B26A]"}`}>{msg}</span>}
      </div>
    </div>
  );
}
