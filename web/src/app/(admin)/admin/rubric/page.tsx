"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import AdminTopNav from "@/components/AdminTopNav";
import StateNotice from "@/components/StateNotice";
import { supabaseBrowser } from "@/lib/supabase/client";

type Rubric = { id: string; version: number; title: string; is_active: boolean; created_at: string; content: { items?: unknown[] } };
const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white border border-[#EAECF2] rounded-[18px] ${className}`}>{children}</div>
);

export default function RubricPage() {
  const supabase = supabaseBrowser();
  const alive = useRef(true);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [rubrics, setRubrics] = useState<Rubric[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [title, setTitle] = useState("");
  const [contentText, setContentText] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("rubrics")
      .select("id,version,title,is_active,created_at,content").order("version", { ascending: false });
    if (!alive.current) return;
    if (error) { setState("error"); return; }
    const rows = (data ?? []) as Rubric[];
    setRubrics(rows); setState("ready");
    const active = rows.find((r) => r.is_active) ?? rows[0];
    if (active && !title) { setTitle(`${active.title} 개정`); setContentText(JSON.stringify(active.content, null, 2)); }
  }, [supabase, title]);

  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, [load]);

  const flash = (m: string) => { setMsg(m); setTimeout(() => alive.current && setMsg(""), 3500); };

  const activate = async (version: number) => {
    if (busy) return; setBusy(true);
    const { error } = await supabase.rpc("activate_rubric", { p_version: version });
    if (!alive.current) return; setBusy(false);
    if (error) { flash("활성화 실패: " + error.message); return; }
    await load(); flash(`v${version}을 활성화했어요. (과거 평가는 그대로 유지)`);
  };

  const saveNew = async () => {
    if (busy) return;
    let content: unknown;
    try { content = JSON.parse(contentText); } catch { flash("내용(JSON) 형식이 올바르지 않아요."); return; }
    if (!content || typeof content !== "object" || !Array.isArray((content as { items?: unknown }).items)) {
      flash("내용에 items 배열이 필요해요."); return;
    }
    if (!title.trim()) { flash("버전 제목을 입력해 주세요."); return; }
    setBusy(true);
    const nextVersion = Math.max(0, ...rubrics.map((r) => r.version)) + 1;
    const { error } = await supabase.from("rubrics")
      .insert({ version: nextVersion, title: title.trim(), content, is_active: false });
    if (!alive.current) return; setBusy(false);
    if (error) { flash(error.code === "23505" ? "이미 있는 버전 번호예요." : "저장 실패: " + error.message); return; }
    await load(); flash(`새 버전 v${nextVersion} 저장됨(비활성). 목록에서 활성화하세요.`);
  };

  const active = rubrics.find((r) => r.is_active);

  return (
    <div className="grow bg-[#F6F7FB]">
      <AdminTopNav active="rubric" />
      <div className="max-w-[1080px] mx-auto px-5 sm:px-10 pt-8 pb-12">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-extrabold mb-1">평가 기준(루브릭) 관리</h1>
            <p className="text-sm text-[#98A0B0]">새 버전을 저장·활성화할 수 있어요. 과거 평가는 그 당시 기준·결과가 그대로 유지됩니다.</p>
          </div>
          {active && <span className="px-3 py-2 bg-[#EEF1FB] text-[#4F6DDE] rounded-lg text-[13px] font-bold">현재 활성 · v{active.version}</span>}
        </div>

        {state === "loading" && <Card className="p-6"><StateNotice kind="loading" /></Card>}
        {state === "error" && <Card className="p-6"><StateNotice kind="error" title="루브릭을 불러오지 못했어요" desc="새로고침해 주세요." /></Card>}

        {state === "ready" && (
          <>
            {msg && <div className="mb-4 px-4 py-3 bg-[#EEF1FB] text-[#3A55C0] rounded-xl text-[13px] font-bold">{msg}</div>}

            <Card className="p-5 sm:p-6 mb-6 overflow-x-auto">
              <h3 className="text-[17px] font-extrabold mb-4">버전 목록</h3>
              <div className="grid grid-cols-[0.6fr_2fr_1fr_1fr_0.8fr] min-w-[720px] gap-3 px-3 pb-3 text-xs text-[#98A0B0] font-medium border-b border-[#EAECF2]">
                <span>버전</span><span>제목</span><span>항목 수</span><span>생성일</span><span>상태</span>
              </div>
              {rubrics.map((r) => (
                <div key={r.id} className="grid grid-cols-[0.6fr_2fr_1fr_1fr_0.8fr] min-w-[720px] gap-3 items-center px-3 py-3.5 border-b border-[#F1F2F6] text-[13px]">
                  <span className="font-bold">v{r.version}</span>
                  <span>{r.title}</span>
                  <span>{r.content?.items?.length ?? 0}개</span>
                  <span className="text-[#98A0B0]">{r.created_at?.slice(0, 10)}</span>
                  <span>
                    {r.is_active
                      ? <span className="px-2.5 py-1 bg-[#E9F9F1] text-[#12915A] rounded-full text-xs font-bold">활성</span>
                      : <button onClick={() => activate(r.version)} disabled={busy} className="px-3 py-1.5 bg-[#4F6DDE] hover:bg-[#3A55C0] text-white rounded-lg text-xs font-bold disabled:opacity-50">활성화</button>}
                  </span>
                </div>
              ))}
            </Card>

            <Card className="p-6">
              <h3 className="text-[17px] font-extrabold mb-1">새 버전 저장</h3>
              <p className="text-[13px] text-[#98A0B0] mb-4">현재 활성 버전 내용을 불러와 두었어요. 제목을 정하고 필요 시 내용(JSON)을 고친 뒤 저장하세요. 저장은 <b>비활성</b>으로 되고, 목록에서 활성화합니다.</p>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="버전 제목 (예: 문화강의 평가 루브릭 v3)"
                className="w-full px-4 py-3 mb-3 bg-[#F9FAFC] border border-[#EAECF2] rounded-xl text-sm outline-none focus:border-[#4F6DDE]" />
              <textarea value={contentText} onChange={(e) => setContentText(e.target.value)} rows={10} spellCheck={false}
                className="w-full px-3 py-2.5 mb-3 bg-[#F9FAFC] border border-[#EAECF2] rounded-xl text-[12px] font-mono outline-none focus:border-[#4F6DDE] resize-y" />
              <button onClick={saveNew} disabled={busy} className="px-5 py-2.5 bg-[#4F6DDE] hover:bg-[#3A55C0] text-white rounded-[10px] text-[13px] font-bold disabled:opacity-50">새 버전으로 저장</button>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
