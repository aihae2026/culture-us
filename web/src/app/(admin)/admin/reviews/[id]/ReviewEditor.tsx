"use client";
import { useRef, useState } from "react";
import { waitLabel } from "@/lib/metriclabel";
import { useRouter } from "next/navigation";
import AdminTopNav from "@/components/AdminTopNav";
import AudioPlayer, { type AudioHandle } from "@/components/AudioPlayer";
import FeedbackPanel from "@/components/FeedbackPanel";
import { supabaseBrowser } from "@/lib/supabase/client";
import { groupItems, gradeStyle, GRADES, EVALUABILITY_LABEL, type MergedItem, type ItemResult, type Grade, type Ev } from "@/lib/rubric";

type SpkRole = "teacher" | "student" | "unknown";
type Seg = { id?: string; start: number; end: number; text: string; is_foreign?: boolean; role?: SpkRole; speaker?: string | null };
const ROLE_LABEL: Record<SpkRole, string> = { teacher: "강사", student: "학생", unknown: "모름" };
export type ReviewData = {
  lectureId: string; title: string; dateLabel: string; ageLabel: string; topic: string; instructorName: string;
  durationLabel: string; hasPlan: boolean; audioUrl: string | null; audioPurged: boolean; transcript: Seg[]; metrics: Record<string, number>;
  items: MergedItem[]; overall: { summary: string; score?: number | null };
  dataWarnings: string[]; correctionLog: { at: string; by: string | null; count: number; note?: string }[];
  version: number; stale: boolean; status: string; rescoring: boolean; rubricVersion: number;
  // [AI 재채점]으로 새로 만들어졌지만 아직 화면에 반영하지 않은 초안(있을 때만).
  newAiDraft: { at: string; items: MergedItem[]; overall: { summary: string; score?: number | null } } | null;
  attendeeCount: number | null; institution: string | null; selfEval: Record<string, string | null>;
};

const SE_RATING: Record<string, string> = { good: "좋음", ok: "보통", bad: "아쉬움" };
const SE_ROWS: { key: string; label: string }[] = [
  { key: "tools", label: "교구 준비" }, { key: "participation", label: "아동 참여도" }, { key: "cooperation", label: "기관 협조도" },
];

// 평가 상태 그대로 표기(공개된 강의를 '초안'이라 부르지 않도록).
const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  confirmed: { label: "강사 전달 완료", cls: "bg-[#E9F9F1] text-[#12915A]" },
  in_review: { label: "검토중", cls: "bg-[#FEF3E0] text-[#B5560A]" },
  ai_draft: { label: "AI 초안 · 검토 전", cls: "bg-[#FEF3E0] text-[#B5560A]" },
};

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white border border-[#EAECF2] rounded-[18px] ${className}`}>{children}</div>
);
const ta = "w-full px-3 py-2 bg-[#F9FAFC] border border-[#EAECF2] rounded-lg text-[13px] leading-relaxed outline-none focus:border-[#4F6DDE] resize-none";

export default function ReviewEditor({ data }: { data: ReviewData }) {
  const router = useRouter();
  const supabase = supabaseBrowser();
  const playerRef = useRef<AudioHandle>(null);
  const [items, setItems] = useState<MergedItem[]>(data.items);
  const [overall, setOverall] = useState(data.overall);
  const [segs, setSegs] = useState<Seg[]>(data.transcript);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [spkSaving, setSpkSaving] = useState(false);
  const [spkMsg, setSpkMsg] = useState("");
  const [reEval, setReEval] = useState(false);
  const [reEvalMsg, setReEvalMsg] = useState("");
  const [reMeasure, setReMeasure] = useState(false);
  const [loadedAi, setLoadedAi] = useState(false);
  const seek = (sec: number) => playerRef.current?.seek(sec);

  // AI 재채점 요청: evaluate 작업만 다시 대기로 넣는다(다음 워커 실행 때 처리).
  //  - 덮어쓰는 건 AI 초안(ai_draft)뿐. 내가 쓴 검토 내용(review_draft)·공개본은 그대로 남는다.
  //  - 즉시 다시 채점되는 게 아니라 '대기'에 들어가는 것 — 워커가 돌 때 반영됨.
  const requeueEvaluate = async () => {
    if (reEval) return;
    if (!confirm("AI 채점을 다시 요청할까요?\n\n· AI 초안만 새로 덮어써요(내가 쓴 검토 내용·공개본은 그대로).\n· 지금 바로가 아니라 다음 처리 때 반영돼요.\n· 외부 AI 호출 비용이 한 번 더 듭니다.")) return;
    setReEval(true); setReEvalMsg("");
    const { error } = await supabase.rpc("requeue_evaluate", { p_lecture_id: data.lectureId });
    setReEval(false);
    if (error) {
      const m = error.message;
      setReEvalMsg(
        m.includes("FORBIDDEN") ? "관리자만 재채점할 수 있어요."
        : m.includes("NO_TRANSCRIPT") ? "전사가 아직 없어 채점할 수 없어요."
        : m.includes("ALREADY_RUNNING") ? "지금 채점이 진행 중이에요. 끝난 뒤 다시 눌러 주세요."
        : "재채점 요청 실패: " + m);
      return;
    }
    setReEvalMsg("재채점 대기에 넣었어요. 처리기는 매시 정각에 도는데 늦어질 수 있어요(최대 1~2시간). 끝나면 이 화면의 내용이 새로 바뀝니다 — 강사가 보는 공개본은 확정을 다시 누르기 전까지 그대로예요.");
    router.refresh();
  };

  // 지표 다시 재기: 전사(교정본 우선)에서 지표를 **즉시** 다시 계산한다.
  //  - 예전에는 워커에 일을 맡겼다(오디오의 소리 크기를 재야 했으므로). 침묵 비율을 걷어낸 뒤로는
  //    모든 지표가 전사와 강의 길이만으로 나오므로 서버가 바로 계산할 수 있다 — 기다릴 이유가 없다.
  //  - '재채점'과 다른 일이다. 재채점은 AI를 다시 부르고(비용), 이건 코드 계산만 한다(비용 없음).
  const requeueMeasure = async () => {
    if (reMeasure) return;
    setReMeasure(true); setReEvalMsg("");
    const ok = await recompute();
    setReMeasure(false);
    setReEvalMsg(ok
      ? "지표를 다시 계산했어요. 새로고침하면 반영된 값이 보여요. (AI 채점·검토 내용은 그대로)"
      : "지표 재계산에 실패했어요. 잠시 뒤 다시 눌러 주세요.");
    if (ok) router.refresh();
  };

  // 새 AI 초안 불러오기 — 자동으로 덮지 않는 이유: 관리자가 손본 내용이 말없이 사라지면 안 된다.
  // 누르면 화면 내용만 바뀌고, 저장/확정을 눌러야 실제로 반영된다.
  const loadAiDraft = () => {
    const d = data.newAiDraft;
    if (!d) return;
    if (!confirm("새 AI 초안을 이 화면에 불러올까요?\n\n· 지금 화면의 내용(공개본 또는 임시저장분)은 새 초안으로 바뀝니다.\n· 아직 저장되는 건 아니에요. 확인한 뒤 '확정하고 강사에게 공개'를 눌러야 강사에게 나갑니다.")) return;
    setItems(d.items); setOverall(d.overall); setLoadedAi(true);
  };

  // B-7 지표 재계산: 교정 저장 직후 서버가 교정본에서 지표를 다시 계산해 analysis에 저장(자동).
  //  - 평가(evaluation)는 실제 LLM(A-4) 연결 후 재계산 → 지금은 지표만 최신화.
  const recompute = async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/admin/recompute", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ lectureId: data.lectureId }),
      });
      if (!res.ok) return false;
      // 'skipped'(계산할 전사가 없음)는 성공이 아니다 — 지표가 낡은 채로 남는다.
      const j = (await res.json().catch(() => null)) as { ok?: boolean; skipped?: string } | null;
      return j?.ok === true && !j.skipped;
    } catch { return false; }
  };

  // 화자 확인 저장: 구간별 역할(강사/학생/모름)을 확정하고 종속 결과(분석·평가)를 무효화·재실행.
  const saveSpeakers = async () => {
    if (spkSaving) return;
    setSpkSaving(true); setSpkMsg("");
    // 화자 요약(whisper-local은 화자ID가 없어 역할 기준으로 집계; 강사 단정 아님·명시 지정만 반영)
    const roles = segs.map((s) => s.role ?? "unknown");
    const speakers = (["teacher", "student", "unknown"] as SpkRole[])
      .filter((r) => roles.includes(r))
      .map((r) => ({ id: `role:${r}`, role: r, isTeacher: r === "teacher", count: roles.filter((x) => x === r).length }));
    const corrected = segs.map((s, i) => ({ ...s, id: s.id ?? `seg-${i}`, role: s.role ?? "unknown" }));
    const { error } = await supabase.rpc("confirm_speakers", {
      p_lecture_id: data.lectureId, p_speakers: speakers, p_corrected_segments: corrected,
    });
    if (error) { setSpkSaving(false); setSpkMsg("저장 실패: " + error.message); setTimeout(() => setSpkMsg(""), 4000); return; }
    const ok = await recompute();
    setSpkSaving(false);
    setSpkMsg(ok
      ? "화자 확인 저장됨 · 지표를 다시 계산했어요. (평가는 재검수 대상)"
      : "화자 확인 저장됨 · 지표 재계산은 실패했어요. 새로고침 후 다시 시도하세요.");
    setTimeout(() => setSpkMsg(""), 4500);
  };

  const patch = (id: string, p: Partial<ItemResult>) =>
    setItems((xs) => xs.map((it) => it.id === id ? { ...it, result: { ...it.result, ...p } } : it));

  const [version, setVersion] = useState<number>(data.version);
  const baseSegs = useRef(JSON.stringify(data.transcript));
  const segsChanged = () => JSON.stringify(segs) !== baseSegs.current;

  // 임시 저장: 짧은 트랜잭션 RPC(save_review). 전사 변경이면 영향 결과만 stale + 재계산 별도 작업.
  const save = async (confirm: boolean) => {
    if (saving) return;
    setSaving(true); setMsg("");
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setSaving(false); setMsg("로그인이 필요해요."); return; }
    const evalDoc = { rubricVersion: data.rubricVersion, items: items.map((i) => i.result), overall };
    const changed = segsChanged();

    if (!confirm) {
      const { data: res, error } = await supabase.rpc("save_review", {
        p_lecture_id: data.lectureId, p_expected_version: version,
        p_review_draft: evalDoc, p_corrected_segments: changed ? segs : null,
        p_edit_kind: changed ? "transcript" : "evaluation",
      });
      if (error) { setSaving(false); setMsg(error.message.startsWith("CONFLICT") ? "다른 사람이 먼저 수정했어요. 새로고침 후 다시 시도하세요." : "저장 실패: " + error.message); setTimeout(() => setMsg(""), 4000); return; }
      const r = res as { version: number; stale: boolean };
      setVersion(r.version);
      // 전사가 바뀌었으면 지표 자동 재계산(평가는 재검수 대상 유지)
      const recomputed = changed ? await recompute() : true;
      // ⚠️ 기준선(baseSegs)은 재계산이 성공했을 때만 옮긴다.
      //    예전엔 재계산보다 먼저 옮겨서, 재계산이 실패해도 다음 공개 때
      //    '전사 안 바뀜'으로 보여 재계산을 통째로 건너뛰었다. (2차 검토 3-1)
      if (recomputed) baseSegs.current = JSON.stringify(segs);
      setSaving(false);
      setMsg(!changed ? "임시 저장했어요."
        : recomputed ? "임시 저장됨 · 지표를 다시 계산했어요. (평가는 재검수 대상)"
        : "임시 저장됨 · 지표 재계산은 실패했어요. 새로고침 후 다시 시도하세요.");
      setTimeout(() => setMsg(""), 4000);
      return;
    }

    // 확정 공개: (1) 검수 저장으로 최신 반영·stale 해제 → (2) 원자적 publish_report
    const { data: sv, error: se } = await supabase.rpc("save_review", {
      p_lecture_id: data.lectureId, p_expected_version: version,
      p_review_draft: evalDoc, p_corrected_segments: changed ? segs : null,
      // 전사를 함께 저장하면서 'evaluation'(검수 저장)이라고 보내던 것이 구멍이었다.
      // DB도 이제 전사 저장을 입력 변경으로 보지만, 보내는 쪽도 사실대로 적는다.
      p_edit_kind: changed ? "transcript" : "evaluation",
    });
    if (se) { setSaving(false); setMsg(se.message.startsWith("CONFLICT") ? "다른 사람이 먼저 수정했어요. 새로고침 후 다시 시도하세요." : "저장 실패: " + se.message); setTimeout(() => setMsg(""), 4000); return; }
    // 공개 직전에는 **이 자리에서 전사를 고쳤는지와 무관하게 항상** 지표를 다시 계산한다.
    // ⚠️ 'changed 일 때만' 이면 빠져나가는 길이 생긴다 — 앞선 임시 저장에서 재계산이
    //    실패했거나, 새로고침해 저장된 교정본으로 다시 들어온 경우 changed 가 거짓이라
    //    재계산을 건너뛰고 낡은 지표가 그대로 공개된다. (2차 검토 3-1)
    //    재계산은 저장된 전사와 강의 길이만으로 하는 계산이라 값이 싸다(유료 호출 없음).
    //    실패하면 여기서 멈춘다. 검수 내용은 바로 위 save_review로 이미 저장돼 있다.
    //    DB 쪽에도 같은 차단이 있다(stale 은 재계산 성공으로만 내려간다) — 두 겹이다.
    if (!(await recompute())) {
      setVersion((sv as { version: number }).version);
      setSaving(false);
      setMsg("지표 재계산에 실패해 공개를 멈췄어요. 수정한 내용은 저장됐습니다 — 전사가 비어 있지는 않은지 확인하고, 잠시 후 다시 '확정하고 공개'를 눌러 주세요.");
      setTimeout(() => setMsg(""), 6000);
      return;
    }
    const v2 = (sv as { version: number }).version;
    const { error: pe } = await supabase.rpc("publish_report", {
      p_lecture_id: data.lectureId, p_expected_version: v2, p_final: evalDoc,
    });
    if (pe) {
      setSaving(false); setVersion(v2);
      const m = pe.message.startsWith("STALE") ? "재계산·검수가 끝나야 공개할 수 있어요."
        : pe.message.startsWith("CONFLICT") ? "다른 사람이 먼저 수정/공개했어요. 새로고침 후 다시 시도하세요."
        : "공개 실패: " + pe.message;
      setMsg(m); setTimeout(() => setMsg(""), 4500); return;
    }
    router.push("/admin");
  };

  // 공개 취소: 확정 리포트를 검토중으로 되돌려 강사 화면에서 즉시 숨김(원자적·버전 가드).
  const unpublish = async () => {
    if (saving) return; setSaving(true); setMsg("");
    const { data: r, error } = await supabase.rpc("unpublish_report", { p_lecture_id: data.lectureId, p_expected_version: version });
    setSaving(false);
    if (error) {
      setMsg(error.message.startsWith("CONFLICT") ? "다른 사람이 먼저 수정했어요. 새로고침 후 다시 시도하세요." : "공개 취소 실패: " + error.message);
      setTimeout(() => setMsg(""), 4000); return;
    }
    setVersion((r as { version: number }).version);
    setMsg("공개를 취소했어요(강사 화면에서 숨김)."); setTimeout(() => setMsg(""), 3500);
    router.refresh();
  };

  const groups = groupItems(items);
  const evaluated = items.filter((i) => i.result.status === "evaluated").length;

  return (
    <div className="grow bg-[#F6F7FB]">
      <AdminTopNav active="feedback" />
      <div className="max-w-[1280px] mx-auto px-5 sm:px-10 pt-7 pb-12">
        <div className="flex items-start justify-between gap-5 mb-5">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              {/* 예전엔 이 배지가 'AI 초안 · 검토'로 고정돼 있어, 이미 공개된 강의를 열어도 늘 초안처럼 보였다.
                  이제 실제 평가 상태를 그대로 보여준다. */}
              <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${STATUS_BADGE[data.status]?.cls ?? "bg-[#FEF3E0] text-[#B5560A]"}`}>
                {STATUS_BADGE[data.status]?.label ?? "AI 초안"}
              </span>
              {data.rescoring && (
                <span className="px-2.5 py-1 bg-[#EAF2FF] text-[#3E6FD1] rounded-full text-xs font-bold" title="다음 처리(매시 정각) 때 AI 초안이 새로 만들어져요.">AI 재채점 대기</span>
              )}
              <span className="text-[13px] text-[#98A0B0]">{data.instructorName} · {data.dateLabel} · {evaluated}/{items.length}항목 평가됨</span>
            </div>
            <h1 className="text-2xl font-extrabold">{data.title}</h1>
          </div>
          <div className="flex gap-2.5 shrink-0 items-center flex-wrap justify-end">
            {msg && <span className="text-[13px] text-[#17B26A]">{msg}</span>}
            {/* 강사 화면 미리보기 — 검토 화면은 편집용이라 강사가 보는 모습과 전혀 다르다.
                공개 버튼을 누르기 전에 결과를 확인할 수 있어야 한다. 새 탭으로 열어
                작성 중이던 내용이 날아가지 않게 한다. */}
            <a href={`/admin/reviews/${data.lectureId}/preview`} target="_blank" rel="noopener"
               title="지금 저장된 내용으로 강사 화면을 미리 봅니다(새 탭)."
               className="px-5 py-3 bg-white border border-[#EAECF2] text-[#4F6DDE] rounded-xl text-sm font-bold">
              강사 화면 미리보기
            </a>
            {data.status === "confirmed" && (
              <button disabled={saving} onClick={unpublish} className="px-5 py-3 bg-[#FDE7E7] text-[#C0392B] rounded-xl text-sm font-bold disabled:opacity-50">공개 취소</button>
            )}
            <button disabled={reEval} onClick={requeueEvaluate} title="AI 초안만 다시 만듭니다. 내가 쓴 검토 내용은 유지돼요."
              className="px-5 py-3 bg-white border border-[#EAECF2] text-[#6B7280] rounded-xl text-sm font-bold disabled:opacity-50">
              {reEval ? "요청 중…" : "AI 재채점"}
            </button>
            <button disabled={reMeasure} onClick={requeueMeasure} title="전사에서 지표를 다시 계산합니다. AI를 다시 부르지 않으므로 비용이 들지 않아요."
              className="px-5 py-3 bg-white border border-[#EAECF2] text-[#6B7280] rounded-xl text-sm font-bold disabled:opacity-50">
              {reMeasure ? "요청 중…" : "지표 다시 재기"}
            </button>
            <button disabled={saving} onClick={() => save(false)} className="px-5 py-3 bg-white border border-[#EAECF2] text-[#6B7280] rounded-xl text-sm font-bold disabled:opacity-50">임시 저장</button>
            <button disabled={saving} onClick={() => save(true)} className="flex items-center gap-2 px-5 py-3 bg-[#17B26A] hover:bg-[#12915A] transition text-white rounded-xl text-sm font-bold disabled:opacity-50" style={{ boxShadow: "0 6px 16px rgba(23,178,106,0.3)" }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
              확정하고 강사에게 공개
            </button>
          </div>
        </div>

        {reEvalMsg && (
          <div className="px-4 py-3 bg-[#EEF1FB] border border-[#C9D3F5] rounded-xl mb-4 text-[13px] text-[#3A55C0] font-bold">{reEvalMsg}</div>
        )}

        <div className="flex items-center gap-2.5 px-4 py-3 bg-[#EEF1FB] rounded-xl mb-6 text-[13px] text-[#3A55C0]">
          {items.length}개 평가항목을 검토·입력한 뒤 '확정'하면 강사에게 공개됩니다. {data.hasPlan ? "강의계획서가 업로드되어 계획 연계 항목도 평가됩니다." : "강의계획서가 없어 계획 연계 항목은 '평가 근거 부족'일 수 있어요."}
        </div>

        {data.newAiDraft && !loadedAi && (
          <div className="px-4 py-3 bg-[#EAF2FF] border border-[#C9D3F5] rounded-xl mb-4 flex flex-wrap items-center gap-3">
            <span className="text-[13px] text-[#3A55C0] font-bold">
              🆕 재채점으로 만든 <b>새 AI 초안</b>이 있어요({new Date(data.newAiDraft.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} 생성).
              지금 화면은 {data.status === "confirmed" ? "강사에게 공개한 내용" : "임시 저장한 내용"}이라 새 채점이 보이지 않습니다.
            </span>
            <button onClick={loadAiDraft} className="px-4 py-2 bg-[#4F6DDE] hover:bg-[#3A55C0] transition text-white rounded-lg text-[13px] font-bold">새 AI 초안 불러오기</button>
          </div>
        )}
        {loadedAi && (
          <div className="px-4 py-3 bg-[#FEF3E0] border border-[#F0D3A8] rounded-xl mb-4 text-[13px] text-[#B5560A] font-bold">
            새 AI 초안을 화면에 불러왔어요. <b>아직 저장되지 않았습니다</b> — 확인한 뒤 &lsquo;확정하고 강사에게 공개&rsquo;를 눌러야 강사에게 나갑니다.
          </div>
        )}
        {data.stale && (
          <div className="px-4 py-3 bg-[#FFF6F6] border border-[#F2C4C1] rounded-xl mb-6 text-[13px] text-[#B4231F] font-bold">
            ⚠️ 입력(전사/화자)이 바뀌어 분석·평가가 <b>재검수 대상</b>입니다. 검토·저장 후 공개하세요.
          </div>
        )}
        {data.dataWarnings.length > 0 && (
          <details className="px-4 py-3 bg-[#FFF6F6] border border-[#F2C4C1] rounded-xl mb-6 text-[13px] text-[#B4231F]">
            <summary className="cursor-pointer font-bold">⚠️ 데이터 검증 경고 {data.dataWarnings.length}건 (오류를 숨기지 않고 표시)</summary>
            <ul className="mt-2 pl-4 list-disc flex flex-col gap-0.5">
              {data.dataWarnings.slice(0, 30).map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          </details>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr] gap-6 items-start">
          {/* LEFT: 29항목 편집 */}
          <div className="flex flex-col gap-5">
            {groups.map((g) => (
              <Card key={g.domain} className="p-6">
                <h3 className="text-[17px] font-extrabold mb-4">{g.domain}</h3>
                <div className="flex flex-col gap-4">
                  {g.subs.map((s) => (
                    <div key={s.sub}>
                      <div className="text-sm font-bold text-[#98A0B0] mb-2">{s.sub}</div>
                      <div className="flex flex-col gap-2">
                        {s.topics.flatMap((t) => t.items).map((it) => <EditItem key={it.id} it={it} patch={patch} seek={seek} />)}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            ))}
            <Card className="p-6">
              <div className="text-[15px] font-extrabold mb-3">종합 코멘트</div>
              <textarea rows={3} value={overall.summary} onChange={(e) => setOverall({ ...overall, summary: e.target.value })} className={ta} placeholder="종합 총평" />
            </Card>
          </div>

          {/* RIGHT */}
          <div className="flex flex-col gap-5">
            <Card className="p-5">
              <h3 className="text-sm font-extrabold mb-3">강의 정보</h3>
              <div className="flex flex-col gap-2 text-[13px]">
                <Info k="강사" v={data.instructorName} /><Info k="주제" v={data.topic} /><Info k="대상" v={data.ageLabel} /><Info k="길이" v={data.durationLabel} />
                <Info k="수강 인원" v={data.attendeeCount != null ? `${data.attendeeCount}명` : "-"} />
                <Info k="기관" v={data.institution || "-"} />
                <Info k="강의계획서" v={data.hasPlan ? "있음" : "없음"} />
              </div>
            </Card>
            <Card className="p-5">
              <h3 className="text-sm font-extrabold mb-3">강사 자가평가</h3>
              {(() => {
                const se = data.selfEval || {};
                const empty = !se.time_kept && !se.tools && !se.participation && !se.cooperation && !(se.issue && String(se.issue).trim());
                if (empty) return <p className="text-[13px] text-[#98A0B0]">강사가 입력한 자가평가가 없어요.</p>;
                return (
                  <div className="flex flex-col gap-2 text-[13px]">
                    <Info k="수업시간 준수" v={se.time_kept === "yes" ? "예" : se.time_kept === "no" ? "아니오" : "-"} />
                    {SE_ROWS.map((r) => <Info key={r.key} k={r.label} v={SE_RATING[se[r.key] ?? ""] ?? "-"} />)}
                    {se.issue && String(se.issue).trim() && (
                      <div className="mt-1"><div className="text-[#98A0B0] mb-1">교육 이슈</div>
                        <div className="px-3 py-2 bg-[#F9FAFC] border border-[#EAECF2] rounded-lg whitespace-pre-wrap">{se.issue}</div></div>
                    )}
                  </div>
                );
              })()}
            </Card>
            <Card className="p-5">
              <h3 className="text-sm font-extrabold mb-3">주요 지표</h3>
              <div className="grid grid-cols-2 gap-2 text-center">
                {(() => {
                  const mm = data.metrics as Record<string, number | null>;
                  const fm = (v: number | null | undefined, u = "") => (v == null ? "미계산" : `${v}${u}`);
                  return (<>
                    <Metric n={fm(mm.wpm)} l="WPM" /><Metric n={fm(mm.speechRatioPct, "%")} l="발화비율" />
                    <Metric n={fm(mm.teacherSpeakingSec, "초")} l="강사발화" /><Metric n={waitLabel(mm, true).text} l="질문후 대기" />
                  </>);
                })()}
              </div>
            </Card>
            <Card className="p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-extrabold">녹음 · 전사 · 화자 확인</h3>
                {data.correctionLog.length > 0 && <span className="text-[11px] text-[#98A0B0]">수정 이력 {data.correctionLog.length}건</span>}
              </div>
              {data.audioPurged ? (
                <div className="mb-3 px-4 py-3 rounded-xl bg-[#FBF3EC] border border-[#F1E7DD] text-[13px] leading-relaxed text-[#6B615B]">
                  🗂️ 보관 기간(업로드 후 1년)이 지나 <b>녹음 원본은 파기</b>되었습니다. 전사·지표·평가는 그대로 남아 있어요.
                </div>
              ) : (
                <div className="mb-3"><AudioPlayer ref={playerRef} src={data.audioUrl} /></div>
              )}
              <p className="mb-2 text-[11px] text-[#98A0B0]">대표 구간을 ▶ 들어보고 <b>구간별로 강사/학생/모름</b>을 지정하세요. 자동 화자분리가 없어 <b>speaker를 강사로 단정하지 않습니다</b>. 타임스탬프를 누르면 그 지점부터 재생.</p>
              <div className="flex items-center gap-2 mb-2">
                <button disabled={spkSaving} onClick={saveSpeakers} className="px-3 py-1.5 bg-[#4F6DDE] hover:bg-[#3A55C0] transition text-white rounded-lg text-[12px] font-bold disabled:opacity-50">화자 확인 저장</button>
                <span className="text-[11px] text-[#98A0B0]">저장하면 분석·평가가 재실행 대상이 됩니다(종속 결과 무효화).</span>
              </div>
              {spkMsg && <p className="mb-2 text-[11px] text-[#4F6DDE] font-bold">{spkMsg}</p>}
              <div className="flex flex-col gap-2 max-h-[360px] overflow-y-auto pr-1">
                {segs.map((s, i) => (
                  <div key={i} className="flex gap-1.5 items-start">
                    <button onClick={() => seek(s.start)} className="shrink-0 mt-1 px-1.5 py-0.5 bg-[#EEF1FB] text-[#4F6DDE] rounded text-[11px] font-bold tabular-nums">{clock(s.start)}</button>
                    <div className="flex-1 flex flex-col gap-1">
                      <textarea rows={2} value={s.text} onChange={(e) => setSegs(segs.map((x, idx) => idx === i ? { ...x, text: e.target.value } : x))} className="w-full px-2 py-1.5 bg-[#F9FAFC] border border-[#EAECF2] rounded-lg text-[12px] leading-relaxed outline-none focus:border-[#4F6DDE] resize-none" />
                      <div className="flex items-center gap-1.5">
                        <select value={s.role ?? "unknown"} onChange={(e) => setSegs(segs.map((x, idx) => idx === i ? { ...x, role: e.target.value as SpkRole } : x))}
                          className="px-1.5 py-1 bg-white border border-[#EAECF2] rounded text-[11px] outline-none focus:border-[#4F6DDE]">
                          {(["teacher", "student", "unknown"] as SpkRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </select>
                        {s.is_foreign && <span className="px-1.5 py-0.5 bg-[#FEF3E0] text-[#B5560A] rounded text-[10px] font-bold">원어</span>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="p-5">
              <h3 className="text-sm font-extrabold mb-3">강사 제보 · 답변</h3>
              <FeedbackPanel lectureId={data.lectureId} isAdmin />
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

function EditItem({ it, patch, seek }: { it: MergedItem; patch: (id: string, p: Partial<ItemResult>) => void; seek: (s: number) => void }) {
  const r = it.result;
  const insufficient = r.status === "insufficient";
  const gs = gradeStyle(r.grade, insufficient);
  const editEv = (kind: "positiveEvidence" | "negativeEvidence", idx: number, p: Partial<Ev>) =>
    patch(it.id, { [kind]: r[kind].map((e, i) => i === idx ? { ...e, ...p } : e) } as Partial<ItemResult>);
  const addEv = (kind: "positiveEvidence" | "negativeEvidence") =>
    patch(it.id, { [kind]: [...r[kind], { text: "", sec: 0 }] } as Partial<ItemResult>);

  return (
    <details className="border border-[#EAECF2] rounded-xl overflow-hidden">
      <summary className="flex items-center gap-2.5 px-3.5 py-2.5 cursor-pointer list-none hover:bg-[#F9FAFC]">
        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0" style={{ background: gs.bg, color: gs.fg }}>{gs.label}</span>
        <span className="flex-1 text-[13px] text-[#2B2F38]">{it.name}</span>
        <span className="text-[10px] text-[#98A0B0] shrink-0">{EVALUABILITY_LABEL[it.evaluability]}</span>
      </summary>
      <div className="px-3.5 pb-3.5 pt-1 border-t border-[#F1F2F6] flex flex-col gap-2.5">
        <p className="text-[11px] text-[#98A0B0] leading-relaxed">💡 {it.intent}</p>
        <div className="flex items-center gap-2">
          <button onClick={() => patch(it.id, { status: insufficient ? "evaluated" : "insufficient" })}
            className={`px-2.5 py-1.5 rounded-lg text-[12px] font-bold ${insufficient ? "bg-[#4F6DDE] text-white" : "bg-[#F1EDE8] text-[#8A817C]"}`}>
            {insufficient ? "평가하기" : "근거부족으로"}
          </button>
          {!insufficient && (
            <>
              <select value={r.grade ?? ""} onChange={(e) => patch(it.id, { grade: (e.target.value || null) as Grade | null })} className="px-2 py-1.5 bg-[#F9FAFC] border border-[#EAECF2] rounded-lg text-[12px] outline-none">
                <option value="">등급</option>
                {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
              <input type="number" min={0} max={100} value={r.score ?? ""} onChange={(e) => patch(it.id, { score: e.target.value === "" ? null : Number(e.target.value) })} placeholder="점수" className="w-16 px-2 py-1.5 bg-[#F9FAFC] border border-[#EAECF2] rounded-lg text-[12px] outline-none" />
              <span className="text-[11px] text-[#98A0B0]">/100</span>
            </>
          )}
        </div>
        {!insufficient && (
          <>
            <textarea rows={2} value={r.summary} onChange={(e) => patch(it.id, { summary: e.target.value })} className={ta} placeholder="평가 요약" />
            <div>
              <div className="text-[11px] font-bold text-[#12915A] mb-1">긍정 근거 발화</div>
              {r.positiveEvidence.map((e, i) => (
                <div key={i} className="flex gap-1.5 mb-1">
                  <textarea rows={1} value={e.text} onChange={(ev) => editEv("positiveEvidence", i, { text: ev.target.value })} className={ta} placeholder="근거 발화" />
                  <input type="number" value={e.sec || ""} onChange={(ev) => editEv("positiveEvidence", i, { sec: Number(ev.target.value) })} placeholder="초" className="w-14 px-2 bg-[#F9FAFC] border border-[#EAECF2] rounded-lg text-[12px] outline-none" />
                </div>
              ))}
              <button onClick={() => addEv("positiveEvidence")} className="text-[11px] text-[#12915A] font-bold">+ 추가</button>
            </div>
            <div>
              <div className="text-[11px] font-bold text-[#B5560A] mb-1">개선 근거 발화</div>
              {r.negativeEvidence.map((e, i) => (
                <div key={i} className="flex gap-1.5 mb-1">
                  <textarea rows={1} value={e.text} onChange={(ev) => editEv("negativeEvidence", i, { text: ev.target.value })} className={ta} placeholder="근거 발화" />
                  <input type="number" value={e.sec || ""} onChange={(ev) => editEv("negativeEvidence", i, { sec: Number(ev.target.value) })} placeholder="초" className="w-14 px-2 bg-[#F9FAFC] border border-[#EAECF2] rounded-lg text-[12px] outline-none" />
                </div>
              ))}
              <button onClick={() => addEv("negativeEvidence")} className="text-[11px] text-[#B5560A] font-bold">+ 추가</button>
            </div>
            <textarea rows={2} value={r.feedback} onChange={(e) => patch(it.id, { feedback: e.target.value })} className={ta} placeholder="💡 개선 피드백" />
            <textarea rows={2} value={r.reasoning} onChange={(e) => patch(it.id, { reasoning: e.target.value })} className={ta} placeholder="AI/관리자 판단 근거" />
          </>
        )}
      </div>
    </details>
  );
}

const Info = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between"><span className="text-[#98A0B0]">{k}</span><b>{v}</b></div>
);
const Metric = ({ n, l }: { n: string | number; l: string }) => (
  <div className="p-3 bg-[#F6F7FB] rounded-lg"><div className="font-jua text-xl text-[#2B2F38]">{n}</div><div className="text-[11px] text-[#98A0B0]">{l}</div></div>
);
