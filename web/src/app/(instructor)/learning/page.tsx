"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import TopNav from "@/components/TopNav";
import StateNotice from "@/components/StateNotice";
import { supabaseBrowser } from "@/lib/supabase/client";
import { SENTENCES, KINDS, validatePlanFile, planPath, pronPath, type PronKind } from "@/lib/learning";

type TopicRow = { id: number; name: string };
type Plan = { id: string; file_path: string | null; file_name: string | null; created_at: string; age_group: string | null; topic_id: number | null; plan_text: string | null };
type Pron = { sentence_id: string; kind: PronKind; file_path: string };
const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white border border-[#F1E7DD] rounded-[20px] p-7 mb-6 ${className}`}>{children}</div>
);

export default function LearningPage() {
  const supabase = supabaseBrowser();
  const alive = useRef(true);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [uid, setUid] = useState<string | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [topics, setTopics] = useState<TopicRow[]>([]);
  const [prons, setProns] = useState<Record<string, string>>({}); // `${sid}:${kind}` -> file_path

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!alive.current) return;
    if (!user) { setState("error"); return; }
    setUid(user.id);
    const [{ data: p, error: pe }, { data: tp }, { data: pr, error: pre }] = await Promise.all([
      supabase.from("lecture_plans").select("id,file_path,file_name,created_at,age_group,topic_id,plan_text").eq("instructor_id", user.id).order("created_at", { ascending: false }),
      supabase.from("topics").select("id,name").eq("is_active", true).order("sort_order"),
      supabase.from("pronunciations").select("sentence_id,kind,file_path").eq("instructor_id", user.id),
    ]);
    if (!alive.current) return;
    if (pe || pre) { setState("error"); return; }
    setPlans((p ?? []) as Plan[]);
    setTopics((tp ?? []) as TopicRow[]);
    const map: Record<string, string> = {};
    for (const r of (pr ?? []) as Pron[]) map[`${r.sentence_id}:${r.kind}`] = r.file_path;
    setProns(map); setState("ready");
  }, [supabase]);

  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, [load]);

  return (
    <div className="grow bg-[#FFF9F3]">
      <TopNav active="learning" />
      <div className="max-w-[760px] mx-auto px-5 sm:px-10 pt-8 sm:pt-10 pb-12">
        <h1 className="text-[26px] font-extrabold mb-1.5">개인화 학습</h1>
        <p className="text-[15px] text-[#8A817C] mb-7">관리자가 등록한 내 강의계획서를 확인하고, 자주 쓰는 문장을 한국어·원어로 녹음해 연습해요.</p>

        {state === "loading" && <Card><StateNotice kind="loading" /></Card>}
        {state === "error" && <Card><StateNotice kind="error" title="불러오지 못했어요" desc="새로고침하거나 다시 로그인해 주세요." /></Card>}

        {state === "ready" && uid && (
          <>
            <PlansSection plans={plans} topics={topics} />
            <Card>
              <h3 className="text-base font-extrabold mb-1">발음 등록</h3>
              <p className="text-[13px] text-[#A69C95] mb-5">각 문장을 <b>한국어로 읽기</b> / <b>원어로 말하기</b> 두 가지로 녹음해요. (본인만 보관)</p>
              <div className="flex flex-col gap-4">
                {SENTENCES.map((s) => (
                  <div key={s.id} className="p-4 bg-[#FBF3EC] rounded-xl">
                    <div className="text-[15px] font-bold mb-3">“{s.ko}”</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {KINDS.map((k) => (
                        <RecorderSlot key={k.v} uid={uid} sentenceId={s.id} kind={k.v} label={k.label}
                          existing={prons[`${s.id}:${k.v}`]} onSaved={load} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

// ── 강의계획서(조회 전용) ──
// 등록·삭제는 관리자가 한다(요청). 강사는 자기 것을 보기만 한다.
// 그래야 교육대상·교육영역 분류가 일관되게 유지되고, 그 분류로 AI 채점이 맞는 계획서를 찾는다.
const PLAN_AGE_LABEL: Record<string, string> = {
  preschool: "미취학 아동", elementary: "초등학생", middle: "중학생", high: "고등학생",
};

function PlansSection({ plans, topics }: { plans: Plan[]; topics: { id: number; name: string }[] }) {
  const supabase = supabaseBrowser();
  const open = async (p: Plan) => {
    if (!p.file_path) return;
    const { data } = await supabase.storage.from("lecture-plans").createSignedUrl(p.file_path, 3600);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener");
  };

  return (
    <Card>
      <h3 className="text-base font-extrabold mb-1">내 강의계획서</h3>
      <p className="text-[13px] text-[#A69C95] mb-4 leading-relaxed">
        교육대상·교육영역별로 <b>관리자가 등록</b>해요. 필요한 계획서가 없거나 내용을 고쳐야 하면 관리자에게 말씀해 주세요.
      </p>
      <div className="flex flex-col gap-2">
        {plans.length === 0 && <p className="text-sm text-[#A69C95]">아직 등록된 계획서가 없어요. 관리자에게 요청해 주세요.</p>}
        {plans.map((p) => {
          const age = p.age_group ? PLAN_AGE_LABEL[p.age_group] : null;
          const topic = topics.find((t) => t.id === p.topic_id)?.name;
          return (
            <div key={p.id} className="px-4 py-3 bg-[#FBF3EC] rounded-xl">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold">{age && topic ? `${age} · ${topic}` : "분류 없음"}</div>
                  <div className="text-[11px] text-[#A69C95] mt-0.5">
                    {p.file_name ? `📄 ${p.file_name} · ` : ""}{p.created_at.slice(0, 10)}
                  </div>
                </div>
                {p.file_path && (
                  <button onClick={() => open(p)} className="shrink-0 text-[12px] font-bold text-[#4F6DDE] hover:underline">열기</button>
                )}
              </div>
              {p.plan_text && <p className="mt-2 mb-0 text-[13px] text-[#6B615B] whitespace-pre-wrap leading-relaxed">{p.plan_text}</p>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// ── 발음 녹음 슬롯(문장·종류 1칸) ──
function RecorderSlot({ uid, sentenceId, kind, label, existing, onSaved }: {
  uid: string; sentenceId: string; kind: PronKind; label: string; existing?: string; onSaved: () => void;
}) {
  const supabase = supabaseBrowser();
  const alive = useRef(true);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [saved, setSaved] = useState(!!existing);

  useEffect(() => { alive.current = true; return () => { alive.current = false; streamRef.current?.getTracks().forEach((t) => t.stop()); }; }, []);

  const start = async () => {
    setMsg("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream; chunksRef.current = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      mr.onstop = async () => {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        setBusy(true);
        const path = pronPath(uid, sentenceId, kind);
        const { error: se } = await supabase.storage.from("pronunciations").upload(path, blob, { upsert: true, contentType: blob.type });
        if (se) { if (alive.current) { setBusy(false); setMsg("저장 실패"); } return; }
        const { error: ue } = await supabase.from("pronunciations").upsert(
          { instructor_id: uid, sentence_id: sentenceId, kind, file_path: path }, { onConflict: "instructor_id,sentence_id,kind" });
        if (!alive.current) return; setBusy(false);
        if (ue) { setMsg("저장 실패"); return; }
        setSaved(true); setMsg("저장됨 ✓"); onSaved();
      };
      recRef.current = mr; mr.start(); setRecording(true);
    } catch { setMsg("마이크 권한 필요"); }
  };
  const stop = () => { recRef.current?.stop(); setRecording(false); };
  const play = async () => {
    const path = pronPath(uid, sentenceId, kind);
    const { data } = await supabase.storage.from("pronunciations").createSignedUrl(path, 3600);
    if (data?.signedUrl) new Audio(data.signedUrl).play().catch(() => setMsg("재생 실패"));
  };

  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2.5 bg-white border border-[#F1E7DD] rounded-lg">
      <span className="text-[13px] font-bold text-[#6B615B]">{label}{saved && <span className="ml-1.5 text-[11px] text-[#12915A]">●</span>}</span>
      <span className="flex items-center gap-1.5">
        {msg && <span className="text-[11px] text-[#8A817C]">{msg}</span>}
        {saved && !recording && <button onClick={play} className="px-2.5 py-1.5 bg-[#EEF1FB] text-[#4F6DDE] rounded-lg text-[11px] font-bold">재생</button>}
        {!recording
          ? <button onClick={start} disabled={busy} className="px-2.5 py-1.5 bg-[#FFECE6] text-[#F2603F] rounded-lg text-[11px] font-bold disabled:opacity-50">{busy ? "저장…" : saved ? "다시 녹음" : "녹음"}</button>
          : <button onClick={stop} className="px-2.5 py-1.5 bg-[#C0392B] text-white rounded-lg text-[11px] font-bold">■ 정지</button>}
      </span>
    </div>
  );
}
