"use client";
import { useEffect, useState, useCallback } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

type Msg = { id: string; thread_id: string; author_id: string; body: string; created_at: string };
type Thread = {
  id: string; kind: "transcript_error" | "comment"; timestamp_sec: number | null;
  body: string; status: "open" | "resolved"; created_at: string; author_id: string;
  resolved_at: string | null;
};
const KIND_LABEL: Record<Thread["kind"], string> = { transcript_error: "전사 오류", comment: "의견" };

// 리포트 제보 + 관리자 답변 + 해결 상태 + 이력. 강사/관리자 공용.
export default function FeedbackPanel({ lectureId, isAdmin }: { lectureId: string; isAdmin: boolean }) {
  const supabase = supabaseBrowser();
  const [threads, setThreads] = useState<Thread[]>([]);
  const [msgs, setMsgs] = useState<Record<string, Msg[]>>({});
  const [uid, setUid] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  // 새 제보(강사)
  const [kind, setKind] = useState<Thread["kind"]>("transcript_error");
  const [newBody, setNewBody] = useState("");
  const [busy, setBusy] = useState(false);
  // 답변 입력
  const [reply, setReply] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    let alive = true;
    setLoading(true); setErr("");
    const { data: { user } } = await supabase.auth.getUser();
    const { data: t, error: te } = await supabase.from("feedback_threads")
      .select("id,kind,timestamp_sec,body,status,created_at,author_id,resolved_at")
      .eq("lecture_id", lectureId).order("created_at", { ascending: false });
    if (!alive) return;
    if (te) { setErr("불러오지 못했어요."); setLoading(false); return; }
    const ths = (t ?? []) as Thread[];
    const ids = ths.map((x) => x.id);
    let mm: Msg[] = [];
    if (ids.length) {
      const { data: m } = await supabase.from("feedback_messages")
        .select("id,thread_id,author_id,body,created_at").in("thread_id", ids).order("created_at");
      mm = (m ?? []) as Msg[];
    }
    if (!alive) return;
    const grouped: Record<string, Msg[]> = {};
    for (const m of mm) (grouped[m.thread_id] ??= []).push(m);
    setUid(user?.id ?? null); setThreads(ths); setMsgs(grouped); setLoading(false);
    return () => { alive = false; };
  }, [lectureId, supabase]);

  useEffect(() => { let live = true; if (live) load(); return () => { live = false; }; }, [load]);

  const createThread = async () => {
    if (busy || !newBody.trim()) return;
    setBusy(true); setErr("");
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setBusy(false); setErr("로그인이 필요해요."); return; }
    const { error } = await supabase.from("feedback_threads").insert({
      lecture_id: lectureId, author_id: user.id, kind, body: newBody.trim(), status: "open",
    });
    setBusy(false);
    if (error) { setErr("저장 실패: " + error.message); return; }
    setNewBody(""); await load();
  };

  const sendReply = async (threadId: string) => {
    const body = (reply[threadId] ?? "").trim();
    if (busy || !body) return;
    setBusy(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setBusy(false); setErr("로그인이 필요해요."); return; }
    const { error } = await supabase.from("feedback_messages").insert({ thread_id: threadId, author_id: user.id, body });
    setBusy(false);
    if (error) { setErr("답변 저장 실패: " + error.message); return; }
    setReply((r) => ({ ...r, [threadId]: "" })); await load();
  };

  const setStatus = async (t: Thread, status: "open" | "resolved") => {
    if (busy) return;
    setBusy(true);
    const patch: Record<string, unknown> = { status };
    if (status === "resolved") { patch.resolved_by = uid; patch.resolved_at = new Date().toISOString(); }
    else { patch.resolved_by = null; patch.resolved_at = null; }
    const { error } = await supabase.from("feedback_threads").update(patch).eq("id", t.id);
    setBusy(false);
    if (error) { setErr("상태 변경 실패: " + error.message); return; }
    await load();
  };

  return (
    <div className="flex flex-col gap-3">
      {!isAdmin && (
        <div className="flex flex-col gap-2">
          <div className="flex gap-1.5">
            {(["transcript_error", "comment"] as Thread["kind"][]).map((k) => (
              <button key={k} onClick={() => setKind(k)}
                className={`px-2.5 py-1.5 rounded-lg text-[12px] font-bold ${kind === k ? "bg-[#FF7A5C] text-white" : "bg-[#FBF3EC] text-[#8A817C]"}`}>{KIND_LABEL[k]}</button>
            ))}
          </div>
          <textarea rows={2} value={newBody} onChange={(e) => setNewBody(e.target.value)} placeholder="전사 오류나 의견을 적어주세요"
            className="w-full px-3 py-2 bg-[#FBF3EC] border border-[#F1E7DD] rounded-lg text-[13px] outline-none focus:border-[#FF7A5C] resize-none" />
          <button onClick={createThread} disabled={busy || !newBody.trim()}
            className="py-2.5 bg-[#FF7A5C] hover:bg-[#F2603F] text-white rounded-lg text-[13px] font-bold disabled:opacity-50">제보 보내기</button>
        </div>
      )}
      {err && <p className="text-[12px] text-[#EF4444]">{err}</p>}
      {loading && <p className="text-[12px] text-[#98A0B0]">불러오는 중…</p>}
      {!loading && threads.length === 0 && <p className="text-[12px] text-[#98A0B0]">{isAdmin ? "제보가 없어요." : "아직 보낸 제보가 없어요."}</p>}

      <div className="flex flex-col gap-2.5">
        {threads.map((t) => (
          <div key={t.id} className="border border-[#EAECF2] rounded-xl p-3">
            <div className="flex items-center gap-2 mb-1.5">
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#EEF1FB] text-[#4F6DDE]">{KIND_LABEL[t.kind]}</span>
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${t.status === "resolved" ? "bg-[#E9F9F1] text-[#12915A]" : "bg-[#FEF3E0] text-[#B5560A]"}`}>{t.status === "resolved" ? "해결됨" : "열림"}</span>
              <span className="text-[11px] text-[#98A0B0] ml-auto">{t.created_at.slice(0, 16).replace("T", " ")}</span>
            </div>
            <p className="text-[13px] mb-2 whitespace-pre-wrap">{t.body}</p>
            {/* 이력 */}
            {(msgs[t.id] ?? []).map((m) => (
              <div key={m.id} className={`text-[12px] px-2.5 py-1.5 rounded-lg mb-1 ${m.author_id === t.author_id ? "bg-[#FBF3EC]" : "bg-[#EEF1FB]"}`}>
                <span className="font-bold text-[#6B615B]">{m.author_id === t.author_id ? "강사" : "관리자"}</span> · {m.body}
                <span className="text-[10px] text-[#98A0B0] ml-1">{m.created_at.slice(5, 16).replace("T", " ")}</span>
              </div>
            ))}
            <div className="flex gap-1.5 mt-1.5">
              <input value={reply[t.id] ?? ""} onChange={(e) => setReply((r) => ({ ...r, [t.id]: e.target.value }))}
                placeholder={isAdmin ? "답변 남기기" : "의견 덧붙이기"}
                className="flex-1 px-2.5 py-1.5 bg-[#F9FAFC] border border-[#EAECF2] rounded-lg text-[12px] outline-none focus:border-[#4F6DDE]" />
              <button onClick={() => sendReply(t.id)} disabled={busy || !(reply[t.id] ?? "").trim()}
                className="px-3 py-1.5 bg-[#4F6DDE] hover:bg-[#3A55C0] text-white rounded-lg text-[12px] font-bold disabled:opacity-50">보내기</button>
              {(isAdmin || uid === t.author_id) && (
                t.status === "resolved"
                  ? <button onClick={() => setStatus(t, "open")} disabled={busy} className="px-3 py-1.5 bg-[#FEF3E0] text-[#B5560A] rounded-lg text-[12px] font-bold disabled:opacity-50">재개</button>
                  : <button onClick={() => setStatus(t, "resolved")} disabled={busy} className="px-3 py-1.5 bg-[#E9F9F1] text-[#12915A] rounded-lg text-[12px] font-bold disabled:opacity-50">해결</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
