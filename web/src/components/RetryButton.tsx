"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

// 권한 있는 재시도(소유자/관리자). 서버 RPC가 권한 재검증.
export default function RetryButton({ lectureId, small = false }: { lectureId: string; small?: boolean }) {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const retry = async (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (busy) return;
    setBusy(true); setMsg("");
    const { error } = await supabase.rpc("retry_lecture", { p_lecture_id: lectureId });
    setBusy(false);
    if (error) { setMsg(error.message.includes("FORBIDDEN") ? "권한이 없어요." : "재시도 실패"); setTimeout(() => setMsg(""), 3000); return; }
    router.refresh();
  };

  return (
    <span className="inline-flex items-center gap-1.5" onClick={(e) => e.preventDefault()}>
      <button onClick={retry} disabled={busy}
        className={`${small ? "px-2 py-1 text-[11px]" : "px-3 py-1.5 text-[12px]"} bg-[#FDE7E7] hover:bg-[#F9D3D3] text-[#C0392B] rounded-lg font-bold disabled:opacity-50`}>
        {busy ? "재시도 중…" : "재시도"}
      </button>
      {msg && <span className="text-[11px] text-[#C0392B]">{msg}</span>}
    </span>
  );
}
