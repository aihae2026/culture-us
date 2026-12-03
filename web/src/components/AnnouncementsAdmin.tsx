"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { rollingWindow, dayIndexKST } from "@/lib/dashboard";

const NOTICE_VISIBLE = 3; // 강사 대시보드와 같은 값이어야 함

type Ann = { id: string; kind: "notice" | "cheer"; title: string | null; body: string; is_active: boolean; created_at: string };

// 관리자: 공지사항 + 오늘의 응원 문구 등록·활성/비활성·삭제.
export default function AnnouncementsAdmin() {
  const supabase = supabaseBrowser();
  const alive = useRef(true);
  const [list, setList] = useState<Ann[]>([]);
  const [kind, setKind] = useState<"notice" | "cheer">("notice");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");   // 실패 원인(직접 지울 때까지 유지)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("announcements")
      .select("id,kind,title,body,is_active,created_at").order("created_at", { ascending: false });
    if (!alive.current) return;
    if (!error) setList((data ?? []) as Ann[]);
  }, [supabase]);
  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, [load]);

  // 성공 메시지는 잠깐 뒤 사라지지만, 실패는 남겨둔다 — 3초 만에 사라지면 원인을 읽을 수가 없다.
  const flash = (m: string) => { setErr(""); setMsg(m); setTimeout(() => alive.current && setMsg(""), 3000); };

  // Supabase 오류는 message만으로 부족할 때가 많다(code·details·hint에 진짜 원인이 있음).
  const showError = (label: string, e: { message?: string; code?: string; details?: string; hint?: string } | null) => {
    setMsg("");
    setErr([
      `${label}: ${e?.message ?? "알 수 없는 오류"}`,
      e?.code ? `code: ${e.code}` : "",
      e?.details ? `details: ${e.details}` : "",
      e?.hint ? `hint: ${e.hint}` : "",
    ].filter(Boolean).join("\n"));
  };

  const create = async () => {
    if (busy || !body.trim()) return;
    setBusy(true); setMsg("");
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from("announcements").insert({
      kind, title: kind === "notice" ? (title.trim() || null) : null, body: body.trim(), is_active: true, created_by: user?.id ?? null,
    });
    if (!alive.current) return; setBusy(false);
    if (error) { showError("등록 실패", error); return; }
    setTitle(""); setBody(""); flash(kind === "notice" ? "공지를 등록했어요." : "한마디를 등록했어요."); load();
  };
  const toggle = async (a: Ann) => {
    if (busy) return; setBusy(true);
    const { error } = await supabase.from("announcements").update({ is_active: !a.is_active }).eq("id", a.id);
    if (!alive.current) return; setBusy(false);
    if (error) { showError("표시/숨김 변경 실패", error); return; } load();
  };
  const del = async (id: string) => {
    if (busy) return; setBusy(true);
    const { error } = await supabase.from("announcements").delete().eq("id", id);
    if (!alive.current) return; setBusy(false);
    if (error) { showError("삭제 실패", error); return; } load();
  };

  const notices = list.filter((a) => a.kind === "notice");
  const cheers = list.filter((a) => a.kind === "cheer");
  // 지금 강사에게 실제로 보이는 것 — '등록했는데 왜 안 보이지?'를 없애기 위해 여기서 바로 확인.
  const activeNotices = notices.filter((a) => a.is_active);
  const activeCheers = cheers.filter((a) => a.is_active);
  const shownNow = rollingWindow(activeNotices, NOTICE_VISIBLE, dayIndexKST());

  return (
    <div className="bg-white border border-[#EAECF2] rounded-[18px] p-6 mt-6">
      <h3 className="text-[17px] font-extrabold mb-1">공지 · 한마디 관리</h3>
      <p className="text-sm text-[#98A0B0] mb-4">강사 대시보드에 보이는 공지사항과 &lsquo;오늘의 한마디&rsquo;를 등록해요.</p>

      {/* 지금 강사 화면에 실제로 뜨는 것 — 등록만 하고 노출을 못 믿는 상황을 막는다 */}
      <div className="mb-5 px-4 py-3 bg-[#EEF1FB] border border-[#C9D3F5] rounded-xl text-[13px] text-[#3A55C0] leading-relaxed">
        <b>지금 강사 화면에 보이는 것</b> · 공지 {shownNow.length}개
        {activeNotices.length > NOTICE_VISIBLE && <> (표시중 {activeNotices.length}개 중 오늘 차례 {NOTICE_VISIBLE}개 — 날마다 돌아가며 바뀜)</>}
        {" · "}한마디 {activeCheers.length}개(표시중인 건 모두 함께 보임)
        {shownNow.length > 0 && (
          <div className="mt-1.5 text-[12.5px] text-[#4F6DDE]">오늘 나가는 공지: {shownNow.map((a) => a.title || a.body.slice(0, 18)).join(" · ")}</div>
        )}
      </div>

      <div className="bg-[#F9FAFC] rounded-xl p-4 mb-5">
        <div className="flex gap-1.5 mb-2.5">
          {(["notice", "cheer"] as const).map((k) => (
            <button key={k} onClick={() => setKind(k)}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-bold ${kind === k ? "bg-[#4F6DDE] text-white" : "bg-white border border-[#EAECF2] text-[#8A817C]"}`}>
              {k === "notice" ? "공지사항" : "오늘의 한마디"}
            </button>
          ))}
        </div>
        {kind === "notice" && (
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="공지 제목(선택)"
            className="w-full px-3 py-2 mb-2 bg-white border border-[#EAECF2] rounded-lg text-[13px] outline-none focus:border-[#4F6DDE]" />
        )}
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={kind === "notice" ? 3 : 2}
          placeholder={kind === "notice" ? "공지 내용" : "한마디 (예: 오늘도 아이들에게 좋은 문화를 전해주셔서 고마워요!)"}
          className="w-full px-3 py-2 bg-white border border-[#EAECF2] rounded-lg text-[13px] outline-none focus:border-[#4F6DDE] resize-none" />
        <div className="flex items-center gap-2 mt-2">
          <button onClick={create} disabled={busy || !body.trim()} className="px-4 py-2 bg-[#4F6DDE] hover:bg-[#3A55C0] text-white rounded-lg text-[13px] font-bold disabled:opacity-50">등록</button>
          {msg && <span className="text-[12px] font-bold text-[#12915A]">{msg}</span>}
        </div>
        {err && (
          <div className="mt-3 px-3 py-2.5 bg-[#FFF6F6] border border-[#F2C4C1] rounded-lg">
            <div className="flex items-start justify-between gap-2">
              <pre className="m-0 text-[12px] text-[#B4231F] whitespace-pre-wrap break-all font-mono leading-relaxed">{err}</pre>
              <button onClick={() => setErr("")} className="shrink-0 text-[11px] font-bold text-[#B4231F]">닫기</button>
            </div>
            <p className="mt-1.5 mb-0 text-[11.5px] text-[#8A817C]">이 내용을 그대로 복사해 알려주시면 원인을 바로 찾을 수 있어요.</p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <List title={`공지사항 ${notices.length}`} rows={notices} onToggle={toggle} onDel={del} busy={busy} showTitle />
        <List title={`오늘의 한마디 ${cheers.length}`} rows={cheers} onToggle={toggle} onDel={del} busy={busy} />
      </div>
    </div>
  );
}

function List({ title, rows, onToggle, onDel, busy, showTitle }: {
  title: string; rows: Ann[]; onToggle: (a: Ann) => void; onDel: (id: string) => void; busy: boolean; showTitle?: boolean;
}) {
  return (
    <div>
      <div className="text-[13px] font-bold text-[#4A4F5A] mb-2">{title}</div>
      <div className="flex flex-col gap-2">
        {rows.length === 0 && <p className="text-[13px] text-[#98A0B0]">아직 없어요.</p>}
        {rows.map((a) => (
          <div key={a.id} className={`px-3 py-2.5 rounded-xl border ${a.is_active ? "bg-white border-[#EAECF2]" : "bg-[#F4ECE4] border-transparent opacity-70"}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                {showTitle && a.title && <div className="text-[13px] font-bold">{a.title}</div>}
                <div className="text-[12.5px] text-[#4A4F5A] whitespace-pre-wrap">{a.body}</div>
              </div>
              <div className="flex gap-1.5 shrink-0">
                <button onClick={() => onToggle(a)} disabled={busy} className="text-[11px] font-bold text-[#4F6DDE] disabled:opacity-50">{a.is_active ? "숨김" : "표시"}</button>
                <button onClick={() => onDel(a.id)} disabled={busy} className="text-[11px] font-bold text-[#C0392B] disabled:opacity-50">삭제</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
