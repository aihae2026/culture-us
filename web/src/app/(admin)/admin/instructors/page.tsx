"use client";
import { useEffect, useRef, useState } from "react";
import AdminTopNav from "@/components/AdminTopNav";
import StateNotice from "@/components/StateNotice";
import GlossaryApproval from "@/components/GlossaryApproval";
import { supabaseBrowser } from "@/lib/supabase/client";
import { validatePlanFile, planPath } from "@/lib/learning";

type Inst = { id: string; name: string; country: string | null; native_language: string | null; email: string | null; suspended: boolean; activity_start_date: string | null; lectures: number };
type Term = { id: string; term: string; reading: string | null };
type Plan = { id: string; file_path: string | null; file_name: string | null; created_at: string;
  age_group: string | null; topic_id: number | null; plan_text: string | null };
type TopicRow = { id: number; name: string };

// 교육대상 — lectures.age_group과 같은 값이어야 채점 때 짝이 맞는다.
const PLAN_AGES = [
  { key: "preschool", label: "미취학 아동" }, { key: "elementary", label: "초등학생" },
  { key: "middle", label: "중학생" }, { key: "high", label: "고등학생" },
];

export default function InstructorsPage() {
  const supabase = supabaseBrowser();
  const alive = useRef(true);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [list, setList] = useState<Inst[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = async () => {
    const [{ data: profs, error: pe }, { data: lecs, error: le }] = await Promise.all([
      supabase.from("profiles").select("id,name,country,native_language,email,suspended,activity_start_date").eq("role", "instructor").order("name"),
      supabase.from("lectures").select("instructor_id"),
    ]);
    if (!alive.current) return;
    if (pe || le) { setState("error"); return; }
    const counts: Record<string, number> = {};
    (lecs ?? []).forEach((l: { instructor_id: string }) => { counts[l.instructor_id] = (counts[l.instructor_id] ?? 0) + 1; });
    setList((profs ?? []).map((p: Omit<Inst, "lectures">) => ({ ...p, lectures: counts[p.id] ?? 0 })));
    setState("ready");
  };

  useEffect(() => {
    alive.current = true;
    load();
    return () => { alive.current = false; };
  }, []); // eslint-disable-line

  return (
    <div className="grow bg-[#F6F7FB]">
      <AdminTopNav active="instructors" />
      <div className="max-w-[1080px] mx-auto px-5 sm:px-10 pt-8 pb-12">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-extrabold mb-1">강사 계정 관리</h1>
            <p className="text-sm text-[#98A0B0]">등록된 강사와 강의 수를 확인하고, 강사별 용어집을 등록할 수 있어요.</p>
          </div>
        </div>

        <GlossaryApproval />
        <InviteForm onInvited={load} />

        <div className="bg-white border border-[#EAECF2] rounded-[18px] p-5 sm:p-6 overflow-x-auto">
          {state === "loading" && <StateNotice kind="loading" />}
          {state === "error" && <StateNotice kind="error" title="강사 목록을 불러오지 못했어요" desc="새로고침해 주세요." />}
          {state === "ready" && (
            <>
              <div className="grid grid-cols-[1.6fr_1fr_0.7fr_0.9fr_1fr] min-w-[760px] gap-3 px-3 pb-3 text-xs text-[#98A0B0] font-medium border-b border-[#EAECF2]">
                <span>이름</span><span>출신 국가</span><span>강의 수</span><span>상태</span><span>관리</span>
              </div>
              {list.length === 0 && <StateNotice kind="empty" title="등록된 강사가 없어요" />}
              {list.map((it) => {
                const open = openId === it.id;
                return (
                  <div key={it.id} className="border-b border-[#F1F2F6]">
                    <div className="grid grid-cols-[1.6fr_1fr_0.7fr_0.9fr_1fr] min-w-[760px] gap-3 items-center px-3 py-4">
                      <span className="flex items-center gap-2.5 text-sm font-bold">
                        <span className="w-8 h-8 rounded-full bg-[#EEF1FB] flex items-center justify-center text-xs text-[#4F6DDE] font-bold">{it.name?.[0] ?? "·"}</span>
                        {it.name}
                      </span>
                      <span className="text-[13px] text-[#6B7280]">{it.country ?? "-"}{it.native_language ? <span className="text-[#98A0B0]"> · {it.native_language}</span> : null}</span>
                      <span className="text-[13px] text-[#6B7280]">{it.lectures}건</span>
                      <span>{it.suspended
                        ? <span className="px-2.5 py-1 bg-[#FDE7E7] text-[#C0392B] rounded-full text-xs font-bold">정지됨</span>
                        : <span className="px-2.5 py-1 bg-[#E9F9F1] text-[#12915A] rounded-full text-xs font-bold">활성</span>}</span>
                      <button onClick={() => setOpenId(open ? null : it.id)} className={`justify-self-start px-3.5 py-2 rounded-lg text-[13px] font-bold transition ${open ? "bg-[#4F6DDE] text-white" : "bg-[#EEF1FB] text-[#4F6DDE]"}`}>{open ? "닫기" : "관리"}</button>
                    </div>
                    {open && <ManagePanel inst={it} onChange={load} />}
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ManagePanel({ inst, onChange }: { inst: Inst; onChange: () => void }) {
  const instructorId = inst.id;
  const supabase = supabaseBrowser();
  const alive = useRef(true);
  const [terms, setTerms] = useState<Term[]>([]);
  const [term, setTerm] = useState("");
  const [reading, setReading] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [acctMsg, setAcctMsg] = useState("");
  const [startDate, setStartDate] = useState(inst.activity_start_date ?? "");
  const [editName, setEditName] = useState(inst.name ?? "");
  const [tempPw, setTempPw] = useState("");

  const [plans, setPlans] = useState<Plan[]>([]);
  const [topics, setTopics] = useState<TopicRow[]>([]);
  const [planAge, setPlanAge] = useState("");
  const [planTopic, setPlanTopic] = useState<number | "">("");
  const [planBody, setPlanBody] = useState("");
  const planRef = useRef<HTMLInputElement>(null);
  const loadPlans = () => supabase.from("lecture_plans").select("id,file_path,file_name,created_at,age_group,topic_id,plan_text").eq("instructor_id", instructorId).order("created_at", { ascending: false })
    .then(({ data }) => { if (alive.current) setPlans((data ?? []) as Plan[]); });

  useEffect(() => {
    alive.current = true;
    supabase.from("glossaries").select("id,term,reading").eq("instructor_id", instructorId).eq("scope", "personal").order("created_at")
      .then(({ data }) => { if (alive.current) setTerms((data ?? []) as Term[]); });
    loadPlans();
    supabase.from("topics").select("id,name").eq("is_active", true).order("sort_order")
      .then(({ data }) => { if (alive.current) setTopics((data ?? []) as TopicRow[]); });
    return () => { alive.current = false; };
  }, [instructorId]); // eslint-disable-line

  // 강의계획서 등록(관리자만) — 교육대상 × 교육영역으로 분류해서 저장.
  //  - 파일은 '사람이 보는 용도'. AI는 PDF·한글 파일을 읽지 못한다.
  //  - 본문(plan_text)이 채점에 쓰인다. 본문이 비면 계획 연계 4개 항목은 보류로 남는다.
  const savePlan = async () => {
    if (busy) return;
    if (!planAge || planTopic === "") { setErr("교육대상과 교육영역을 먼저 골라 주세요."); return; }
    if (!planBody.trim() && !planRef.current?.files?.length) { setErr("계획서 본문을 적거나 파일을 골라 주세요."); return; }
    const file = planRef.current?.files?.[0] ?? null;
    if (file) {
      const bad = validatePlanFile(file.name, file.size);
      if (bad) { setErr(bad); return; }
    }
    setBusy(true); setErr("");
    let filePath: string | null = null;
    if (file) {
      const path = planPath(instructorId, file.name);
      const { error: se } = await supabase.storage.from("lecture-plans").upload(path, file, { upsert: false });
      if (se) { if (alive.current) { setBusy(false); setErr("파일 업로드 실패: " + se.message); } return; }
      filePath = path;
    }
    const { error: ie } = await supabase.from("lecture_plans").insert({
      instructor_id: instructorId, age_group: planAge, topic_id: planTopic,
      plan_text: planBody.trim() || null,
      file_path: filePath, file_name: file?.name ?? null,
    });
    if (!alive.current) return; setBusy(false);
    if (ie) { setErr("저장 실패: " + ie.message); return; }
    setPlanBody(""); if (planRef.current) planRef.current.value = "";
    loadPlans();
  };
  const openPlan = async (p: Plan) => {
    if (!p.file_path) return;
    const { data } = await supabase.storage.from("lecture-plans").createSignedUrl(p.file_path, 3600);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener");
  };
  const delPlan = async (p: Plan) => {
    if (busy) return; setBusy(true);
    if (p.file_path) await supabase.storage.from("lecture-plans").remove([p.file_path]);
    const { error } = await supabase.from("lecture_plans").delete().eq("id", p.id);
    if (!alive.current) return; setBusy(false);
    if (error) { setErr("삭제 실패"); return; } loadPlans();
  };

  const flashAcct = (m: string) => { setAcctMsg(m); setTimeout(() => alive.current && setAcctMsg(""), 4000); };

  // 이용 정지/해제: profiles.suspended (관리자 RLS). 정지 시 기존 토큰이어도 서버/DB에서 차단.
  const toggleSuspend = async () => {
    if (busy) return; setBusy(true); setErr("");
    const { error } = await supabase.rpc("set_suspended", { p_uid: instructorId, p_suspended: !inst.suspended });
    if (!alive.current) return; setBusy(false);
    if (error) { flashAcct("상태 변경 실패: " + error.message); return; }
    onChange();
  };
  // 복구(비밀번호 재설정) 링크 메일 발송. 관리자가 강사 이메일로 트리거(비밀번호 대행 아님).
  const sendRecovery = async () => {
    if (busy) return;
    if (!inst.email) { flashAcct("이 계정의 이메일이 없어 복구 링크를 보낼 수 없어요."); return; }
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(inst.email, { redirectTo: `${window.location.origin}/reset-password` });
    if (!alive.current) return; setBusy(false);
    flashAcct(error ? "발송 실패: " + error.message : `복구 링크를 ${inst.email} 로 보냈어요.`);
  };

  // 이름 저장. profiles.name은 컬럼 권한이 없어 RPC로 바꾼다 — 직접 grant를 주면
  // 강사가 자기 이름을 마음대로 바꿀 수 있게 되는데, 리포트·통계가 이름으로 표시되므로
  // 이름은 관리자만 정하는 편이 맞다.
  const saveName = async () => {
    if (busy) return;
    const v = editName.trim();
    if (!v) { flashAcct("이름을 입력해 주세요."); return; }
    setBusy(true);
    const { error } = await supabase.rpc("set_instructor_name", { p_uid: instructorId, p_name: v });
    if (!alive.current) return; setBusy(false);
    flashAcct(error ? "저장 실패: " + error.message : "이름을 저장했어요.");
    if (!error) onChange();
  };

  // 활동 시작일 저장(대시보드 D+ 기준). 관리자 RLS로 profiles 업데이트.
  const saveStart = async () => {
    if (busy) return; setBusy(true);
    const { error } = await supabase.rpc("set_activity_start", { p_uid: instructorId, p_date: startDate || null });
    if (!alive.current) return; setBusy(false);
    flashAcct(error ? "저장 실패: " + error.message : "활동 시작일을 저장했어요.");
    if (!error) onChange();
  };

  // 임시 비밀번호 발급(서버 라우트: 관리자 검증 + service_role). 발급된 값은 강사에게 전달·즉시 변경.
  const issueTemp = async () => {
    if (busy) return;
    setBusy(true); setTempPw(""); flashAcct("");
    try {
      const res = await fetch("/api/admin/temp-password", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: instructorId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!alive.current) return;
      if (!res.ok) flashAcct(body?.error || `발급 실패 (${res.status})`);
      else setTempPw(body.password);
    } catch (e) { flashAcct("발급 중 오류: " + (e instanceof Error ? e.message : String(e))); }
    if (alive.current) setBusy(false);
  };

  const add = async () => {
    if (!term.trim() || busy) return;
    setBusy(true); setErr("");
    const { data, error } = await supabase.from("glossaries")
      .insert({ instructor_id: instructorId, term: term.trim(), reading: reading.trim() || null, note: "관리자 등록", scope: "personal", status: "approved" })
      .select("id,term,reading").single();
    if (!alive.current) return;
    setBusy(false);
    if (error || !data) { setErr(error?.code === "23505" ? "이미 등록된 단어예요." : "추가 실패"); return; }
    setTerms((t) => [...t, data as Term]); setTerm(""); setReading("");
  };
  const del = async (id: string) => {
    if (busy) return;
    setBusy(true); setErr("");
    const { error } = await supabase.from("glossaries").delete().eq("id", id);
    if (!alive.current) return;
    setBusy(false);
    if (error) { setErr("삭제 실패"); return; }
    setTerms((t) => t.filter((x) => x.id !== id));
  };

  return (
    <div className="px-3 pb-5 pt-1">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-[#F9FAFC] rounded-xl p-4">
          <div className="text-sm font-extrabold mb-3">이 강사의 용어집</div>
          <div className="flex flex-col gap-2 mb-3">
            {terms.length === 0 && <span className="text-[13px] text-[#98A0B0]">등록된 단어 없음</span>}
            {terms.map((t) => (
              <div key={t.id} className="flex items-center justify-between px-3 py-2 bg-white border border-[#EAECF2] rounded-lg text-[13px]">
                <span><b>{t.term}</b>{t.reading && <span className="text-[#4F6DDE] ml-2">{t.reading}</span>}</span>
                <button onClick={() => del(t.id)} disabled={busy} className="text-xs text-[#C0392B] disabled:opacity-50">삭제</button>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="단어" className="flex-1 px-3 py-2 bg-white border border-[#EAECF2] rounded-lg text-[13px] outline-none focus:border-[#4F6DDE]" />
            <input value={reading} onChange={(e) => setReading(e.target.value)} placeholder="원어" className="w-24 px-3 py-2 bg-white border border-[#EAECF2] rounded-lg text-[13px] outline-none focus:border-[#4F6DDE]" />
            <button onClick={add} disabled={busy} className="px-3 bg-[#4F6DDE] text-white rounded-lg text-[13px] font-bold disabled:opacity-60">추가</button>
          </div>
          {err && <p className="text-xs text-[#EF4444] mt-2">{err}</p>}
        </div>
        <div className="bg-[#F9FAFC] rounded-xl p-4">
          <div className="text-sm font-extrabold mb-1">강의계획서</div>
          <p className="text-[12px] text-[#98A0B0] mb-3 leading-relaxed">
            교육대상 × 교육영역별로 등록해요. <b>본문을 적어야 AI 채점의 &lsquo;계획 연계&rsquo; 4개 항목이 평가</b>됩니다
            (AI는 첨부 파일을 읽지 못해요. 파일은 사람이 보는 용도).
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
            <select value={planAge} onChange={(e) => setPlanAge(e.target.value)} className="w-full px-3 py-2 bg-white border border-[#EAECF2] rounded-lg text-[13px] outline-none focus:border-[#4F6DDE]">
              <option value="">교육대상 선택</option>
              {PLAN_AGES.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
            </select>
            <select value={planTopic} onChange={(e) => setPlanTopic(e.target.value === "" ? "" : Number(e.target.value))} className="w-full px-3 py-2 bg-white border border-[#EAECF2] rounded-lg text-[13px] outline-none focus:border-[#4F6DDE]">
              <option value="">교육영역 선택</option>
              {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <textarea value={planBody} onChange={(e) => setPlanBody(e.target.value)} rows={5}
            placeholder={"계획서 본문 (AI 채점에 사용)\n예)\n수업 목표: 중국의 숫자 1~5를 말할 수 있다.\n1. 인사·도입 (5분)\n2. 숫자 따라 말하기 (15분)\n3. 짝 활동 (15분)\n4. 정리·마무리 (5분)"}
            className="w-full px-3 py-2 mb-2 bg-white border border-[#EAECF2] rounded-lg text-[13px] outline-none focus:border-[#4F6DDE] resize-y leading-relaxed" />
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <input ref={planRef} type="file" className="text-[12px] max-w-full" accept=".pdf,.hwp,.hwpx,.doc,.docx,.ppt,.pptx,.png,.jpg,.jpeg,.webp" />
            <button onClick={savePlan} disabled={busy}
              className="px-3 py-2 bg-[#4F6DDE] text-white rounded-lg text-[12px] font-bold disabled:opacity-50">계획서 등록</button>
          </div>

          <div className="flex flex-col gap-2">
            {plans.length === 0 && <span className="text-[13px] text-[#98A0B0]">등록된 계획서 없음</span>}
            {plans.map((p) => {
              const age = PLAN_AGES.find((a) => a.key === p.age_group)?.label;
              const topic = topics.find((t) => t.id === p.topic_id)?.name;
              return (
                <div key={p.id} className="px-3 py-2.5 bg-white border border-[#EAECF2] rounded-lg text-[13px]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold">
                        {age && topic ? `${age} · ${topic}` : <span className="text-[#B5560A]">분류 없음(예전 등록)</span>}
                      </div>
                      <div className="text-[12px] text-[#98A0B0] mt-0.5">
                        {p.plan_text ? "본문 있음 · AI 채점에 사용됨" : <span className="text-[#B5560A]">본문 없음 · 계획 연계 항목은 보류됨</span>}
                        {p.file_name ? ` · 📄 ${p.file_name}` : ""}
                      </div>
                    </div>
                    <span className="flex gap-2 shrink-0">
                      {p.file_path && <button onClick={() => openPlan(p)} className="text-[12px] font-bold text-[#4F6DDE]">열기</button>}
                      <button onClick={() => delPlan(p)} disabled={busy} className="text-[12px] font-bold text-[#C0392B] disabled:opacity-50">삭제</button>
                    </span>
                  </div>
                  {p.plan_text && <p className="mt-1.5 mb-0 text-[12px] text-[#6B7280] whitespace-pre-wrap line-clamp-3">{p.plan_text}</p>}
                </div>
              );
            })}
          </div>
        </div>
        <div className="bg-[#F9FAFC] rounded-xl p-4">
          <div className="text-sm font-extrabold mb-2">계정 관리</div>
          <p className="text-[12px] text-[#98A0B0] mb-3">이메일: {inst.email ?? "정보 없음"}</p>
          <div className="mb-3">
            <label className="block text-[12px] font-bold text-[#4A4F5A] mb-1">이름 <span className="font-normal text-[#98A0B0]">· 리포트·통계에 표시돼요</span></label>
            <div className="flex gap-2">
              <input value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={50} placeholder="강사 이름"
                className="flex-1 px-3 py-2 bg-white border border-[#EAECF2] rounded-lg text-[13px] outline-none focus:border-[#4F6DDE]" />
              <button onClick={saveName} disabled={busy || !editName.trim() || editName.trim() === (inst.name ?? "")}
                className="px-3 py-2 bg-[#4F6DDE] text-white rounded-lg text-[12px] font-bold disabled:opacity-50">저장</button>
            </div>
          </div>
          <div className="mb-3">
            <label className="block text-[12px] font-bold text-[#4A4F5A] mb-1">활동 시작일 <span className="font-normal text-[#98A0B0]">· 대시보드 D+ 기준</span></label>
            <div className="flex gap-2">
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)}
                className="flex-1 px-3 py-2 bg-white border border-[#EAECF2] rounded-lg text-[13px] outline-none focus:border-[#4F6DDE]" />
              <button onClick={saveStart} disabled={busy} className="px-3 py-2 bg-[#4F6DDE] text-white rounded-lg text-[12px] font-bold disabled:opacity-50">저장</button>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <button onClick={toggleSuspend} disabled={busy}
              className={`px-3 py-2 rounded-lg text-[13px] font-bold disabled:opacity-50 ${inst.suspended ? "bg-[#E9F9F1] text-[#12915A]" : "bg-[#FDE7E7] text-[#C0392B]"}`}>
              {inst.suspended ? "이용 정지 해제" : "이용 정지"}
            </button>
            <button onClick={sendRecovery} disabled={busy || !inst.email}
              className="px-3 py-2 bg-white border border-[#EAECF2] text-[#4A4F5A] rounded-lg text-[13px] font-bold disabled:opacity-50">비밀번호 복구 링크 보내기</button>
            <button onClick={issueTemp} disabled={busy}
              className="px-3 py-2 bg-white border border-[#EAECF2] text-[#4A4F5A] rounded-lg text-[13px] font-bold disabled:opacity-50">임시 비밀번호 발급</button>
            {tempPw && (
              <div className="px-3 py-2.5 bg-[#FFF8EC] border border-[#FDE6C4] rounded-lg">
                <div className="text-[11px] text-[#B5560A] font-bold mb-1">임시 비밀번호 (이 화면에서만 표시)</div>
                <code className="text-[15px] font-bold tracking-wide select-all">{tempPw}</code>
                <p className="text-[11px] text-[#98A0B0] mt-1">강사에게 안전하게 전달하고 <b>로그인 후 즉시 변경</b>하도록 안내하세요.</p>
              </div>
            )}
            <p className="text-[11px] text-[#98A0B0] leading-relaxed">정지하면 유효한 로그인 상태여도 접근이 차단돼요. 복구 링크는 강사가 직접 새 비밀번호를 설정합니다(대행 아님).</p>
            {acctMsg && <p className={`text-[12px] font-bold ${acctMsg.includes("실패") || acctMsg.includes("없어") ? "text-[#C0392B]" : "text-[#12915A]"}`}>{acctMsg}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

// 강사 초대: 서버 라우트(관리자 검증 + service_role)로 Supabase 초대 메일 발송.
function InviteForm({ onInvited }: { onInvited: () => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const invite = async () => {
    if (busy || !email.trim()) return;
    setBusy(true); setMsg("");
    try {
      const res = await fetch("/api/admin/invite", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), name: name.trim() }),
      });
      const body = await res.json();
      if (!res.ok) { setMsg(body?.error || "초대 실패"); }
      else { setMsg(`${email} 로 초대 메일을 보냈어요.`); setEmail(""); setName(""); onInvited(); }
    } catch { setMsg("초대 중 오류가 발생했어요."); }
    setBusy(false);
  };

  return (
    <div className="bg-white border border-[#EAECF2] rounded-[18px] p-6 mb-6">
      <h3 className="text-[17px] font-extrabold mb-1">강사 초대</h3>
      <p className="text-sm text-[#98A0B0] mb-4">이메일로 초대하면 강사가 직접 비밀번호를 설정해 가입합니다. (관리자만)</p>
      <div className="flex gap-2 flex-wrap">
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="강사 이메일" type="email"
          className="flex-1 min-w-[200px] px-4 py-3 bg-[#F9FAFC] border border-[#EAECF2] rounded-xl text-sm outline-none focus:border-[#4F6DDE]" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="이름(선택)"
          className="w-40 px-4 py-3 bg-[#F9FAFC] border border-[#EAECF2] rounded-xl text-sm outline-none focus:border-[#4F6DDE]" />
        <button onClick={invite} disabled={busy || !email.trim()} className="px-5 bg-[#4F6DDE] hover:bg-[#3A55C0] text-white rounded-xl text-sm font-bold disabled:opacity-50">초대 보내기</button>
      </div>
      {msg && <p className={`text-[13px] mt-2 font-bold ${msg.includes("보냈") ? "text-[#12915A]" : "text-[#C0392B]"}`}>{msg}</p>}
    </div>
  );
}
