"use client";
import { useState } from "react";

// [지금 처리하기] — 정각 실행을 기다리지 않고 워커를 즉시 깨운다.
//
// 결과를 정직하게 표시한다:
//  - 호출이 됐으면 "시작했어요"(단, 처리 자체는 몇 분 걸린다는 것도 같이 말한다)
//  - 설정이 없거나 실패하면 "정각 실행에 맡겨진다"고 알린다. 되는 척하지 않는다.
export default function KickButton() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "info" | "err"; text: string } | null>(null);

  const run = async () => {
    if (busy) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/jobs/kick", { method: "POST" });
      if (res.status === 401) { setMsg({ kind: "err", text: "로그인이 필요해요." }); return; }
      const j = (await res.json().catch(() => ({}))) as { kicked?: boolean; reason?: string };
      if (j.kicked) {
        setMsg({ kind: "ok", text: "처리를 시작했어요. 강의 길이에 따라 몇 분 걸려요. 잠시 후 새로고침해 주세요." });
      } else if (j.reason === "not_configured") {
        setMsg({ kind: "info", text: "즉시 실행이 아직 설정되지 않았어요. 다음 정각에 자동으로 처리돼요." });
      } else {
        setMsg({ kind: "info", text: "지금은 깨우지 못했어요. 다음 정각에 자동으로 처리돼요." });
      }
    } catch {
      setMsg({ kind: "info", text: "지금은 깨우지 못했어요. 다음 정각에 자동으로 처리돼요." });
    } finally {
      setBusy(false);
    }
  };

  const color = msg?.kind === "ok" ? "text-[#2F7D45]" : msg?.kind === "err" ? "text-[#C22B2B]" : "text-[#67707F]";

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        onClick={run}
        disabled={busy}
        className="px-4 py-2 rounded-[12px] bg-[#2B2F38] text-white text-[14px] font-bold disabled:opacity-50"
      >
        {busy ? "깨우는 중…" : "지금 처리하기"}
      </button>
      {msg && <span className={`text-[13px] ${color}`}>{msg.text}</span>}
    </div>
  );
}
