"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { GlossaryTerm } from "@/lib/glossary";

// 관리자: 공통 용어 승인/거절 + 승인된 공통 용어 관리.
export default function GlossaryApproval() {
  const supabase = supabaseBrowser();
  const alive = useRef(true);
  const [pending, setPending] = useState<GlossaryTerm[]>([]);
  const [approved, setApproved] = useState<GlossaryTerm[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("glossaries")
      .select("id,term,reading,note,scope,status,instructor_id").eq("scope", "common").order("created_at");
    if (!alive.current) return;
    if (error) { setErr("불러오지 못했어요."); return; }
    const rows = (data ?? []) as GlossaryTerm[];
    setPending(rows.filter((r) => r.status === "pending"));
    setApproved(rows.filter((r) => r.status === "approved"));
  }, [supabase]);

  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, [load]);

  const setStatus = async (id: string, status: "approved" | "rejected") => {
    if (busy) return; setBusy(true); setErr("");
    const { error } = await supabase.from("glossaries").update({ status }).eq("id", id);
    if (!alive.current) return; setBusy(false);
    if (error) { setErr("처리 실패: " + error.message); return; }
    await load();
  };
  const del = async (id: string) => {
    if (busy) return; setBusy(true);
    const { error } = await supabase.from("glossaries").delete().eq("id", id);
    if (!alive.current) return; setBusy(false);
    if (error) { setErr("삭제 실패"); return; }
    await load();
  };

  return (
    <div className="bg-white border border-[#EAECF2] rounded-[18px] p-6 mb-6">
      <h3 className="text-[17px] font-extrabold mb-1">공통 용어집 승인</h3>
      <p className="text-sm text-[#98A0B0] mb-4">승인된 공통 용어만 모든 강사의 STT 힌트로 쓰여요. (원문을 강제로 바꾸지 않아요.)</p>
      {err && <p className="text-[12px] text-[#EF4444] mb-2">{err}</p>}

      <div className="mb-4">
        <div className="text-[13px] font-bold text-[#B5560A] mb-2">승인 대기 {pending.length}건</div>
        <div className="flex flex-col gap-2">
          {pending.length === 0 && <p className="text-sm text-[#98A0B0]">대기 중인 제안이 없어요.</p>}
          {pending.map((t) => (
            <div key={t.id} className="flex items-center justify-between px-4 py-2.5 bg-[#FFF8EC] rounded-xl">
              <div className="flex items-center gap-2.5">
                <span className="text-sm font-bold">{t.term}</span>
                {t.reading && <span className="text-[13px] text-[#3E6FD1] bg-[#EAF2FF] px-2 py-0.5 rounded-md">{t.reading}</span>}
              </div>
              <div className="flex gap-1.5">
                <button onClick={() => setStatus(t.id, "approved")} disabled={busy} className="px-3 py-1.5 bg-[#E9F9F1] text-[#12915A] rounded-lg text-[12px] font-bold disabled:opacity-50">승인</button>
                <button onClick={() => setStatus(t.id, "rejected")} disabled={busy} className="px-3 py-1.5 bg-[#FDE7E7] text-[#C0392B] rounded-lg text-[12px] font-bold disabled:opacity-50">거절</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="text-[13px] font-bold text-[#12915A] mb-2">승인된 공통 용어 {approved.length}건</div>
        <div className="flex flex-wrap gap-2">
          {approved.length === 0 && <p className="text-sm text-[#98A0B0]">아직 없어요.</p>}
          {approved.map((t) => (
            <span key={t.id} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F9FAFC] border border-[#EAECF2] rounded-full text-[13px]">
              <b>{t.term}</b>{t.reading && <span className="text-[#3E6FD1]">{t.reading}</span>}
              <button onClick={() => del(t.id)} disabled={busy} className="text-[#C0392B] text-xs hover:underline disabled:opacity-50">×</button>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
