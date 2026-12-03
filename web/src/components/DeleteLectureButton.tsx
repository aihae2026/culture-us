"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

// 강의 삭제 버튼 — 두 번 눌러 확인(팝업 의존 없음). RPC delete_lecture(관리자·본인, 확정 전).
export default function DeleteLectureButton({ lectureId, small = false }: { lectureId: string; small?: boolean }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const stop = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); };

  const del = async (e: React.MouseEvent) => {
    stop(e);
    if (busy) return;
    if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 3000); return; }
    setBusy(true); setErr("");
    const { error } = await supabaseBrowser().rpc("delete_lecture", { p_lecture_id: lectureId });
    if (error) {
      setBusy(false); setArmed(false);
      setErr(error.message.includes("CONFIRMED_LOCKED") ? "공개 리포트는 관리자만 삭제 가능"
        : error.message.includes("FORBIDDEN") ? "삭제 권한 없음" : "삭제 실패");
      setTimeout(() => setErr(""), 3000);
      return;
    }
    // DB 행은 지워졌다. 이제 음성 파일을 실제로 지우게 한다.
    // 실패해도 대기표에 남아 워커가 매시 회수하므로, 사용자를 막거나 오류를 띄우지 않는다.
    try { await fetch("/api/storage/purge", { method: "POST" }); } catch { /* 워커가 처리 */ }
    router.refresh();
  };

  return (
    <span className="inline-flex items-center gap-1" onClick={stop}>
      <button onClick={del} disabled={busy} title="이 강의 삭제"
        className={`inline-flex items-center rounded-full font-bold disabled:opacity-50 transition ${small ? "px-2.5 py-[5px] text-[11px]" : "px-3 py-1.5 text-xs"} ${armed ? "bg-[#C0392B] text-white" : "bg-[#FDECEC] text-[#C0392B] hover:bg-[#FBD9D9]"}`}>
        {busy ? "삭제 중…" : armed ? "정말 삭제?" : "삭제"}
      </button>
      {err && <span className="text-[11px] text-[#C0392B]">{err}</span>}
    </span>
  );
}
