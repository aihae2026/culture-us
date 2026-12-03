"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import TopNav from "@/components/TopNav";
import { supabaseBrowser } from "@/lib/supabase/client";
import { lectureTitle } from "@/lib/learning";
import { validateFileMeta, objectPath, type UploadPhase } from "@/lib/upload";
import { RATINGS, RATING_FIELDS, emptySelfEval, normalizeSelfEval, type SelfEval } from "@/lib/selfeval";

const AGES = [
  { key: "preschool", label: "미취학 아동" }, { key: "elementary", label: "초등학생" },
  { key: "middle", label: "중학생" }, { key: "high", label: "고등학생" },
];
type Topic = { id: number; name: string };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const inputCls = "w-full px-4 py-3 bg-[#FBF3EC] border border-[#F1E7DD] rounded-xl text-[15px] outline-none focus:border-[#FF7A5C]";
// 모듈 스코프(렌더 안에서 정의하면 입력 포커스가 튐)
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="mb-6"><label className="block text-sm font-bold mb-2">{label}</label>{children}</div>;
}

export default function UploadPage() {
  const router = useRouter();
  const supabase = supabaseBrowser();
  const fileRef = useRef<HTMLInputElement>(null);

  const [topics, setTopics] = useState<Topic[]>([]);
  const [mode, setMode] = useState<"record" | "file">("record");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [age, setAge] = useState("elementary");
  const [topicId, setTopicId] = useState<number | null>(null);
  const [attendees, setAttendees] = useState("");
  const [institution, setInstitution] = useState("");
  // 녹음에는 아동 목소리가 담길 수 있다. 동의는 교육기관 절차로 받되, 받았다는 사실을 여기서 확인받는다.
  const [consentOk, setConsentOk] = useState(false);
  const [selfEval, setSelfEval] = useState<SelfEval>(emptySelfEval());
  const [file, setFile] = useState<File | null>(null);
  const [recUrl, setRecUrl] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const [phase, setPhase] = useState<UploadPhase>("idle");
  const [err, setErr] = useState("");

  const abortRef = useRef<null | (() => void)>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const busy = phase === "uploading" || phase === "registering";

  useEffect(() => {
    let alive = true;
    supabase.from("topics").select("id,name").eq("is_active", true).order("sort_order")
      .then(({ data }) => { if (!alive) return; const t = (data ?? []) as Topic[]; setTopics(t); if (t[0]) setTopicId(t[0].id); });
    return () => { alive = false; };
  }, []); // eslint-disable-line

  useEffect(() => () => { // 언마운트 정리
    streamRef.current?.getTracks().forEach((t) => t.stop());
    if (timerRef.current) clearInterval(timerRef.current);
    if (recUrl) URL.revokeObjectURL(recUrl);
  }, [recUrl]);

  // ── 녹음 ──
  const startRec = async () => {
    setErr("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        const f = new File([blob], `recording-${Date.now()}.webm`, { type: blob.type });
        setFile(f);
        if (recUrl) URL.revokeObjectURL(recUrl);
        setRecUrl(URL.createObjectURL(blob));
        streamRef.current?.getTracks().forEach((t) => t.stop());
      };
      recRef.current = mr; mr.start();
      setRecording(true); setSecs(0);
      timerRef.current = setInterval(() => setSecs((s) => s + 1), 1000);
    } catch {
      setErr("마이크 권한이 필요해요. 브라우저 권한을 허용해 주세요.");
    }
  };
  const stopRec = () => {
    recRef.current?.stop(); setRecording(false);
    if (timerRef.current) clearInterval(timerRef.current);
  };
  const reRecord = () => {
    if (recUrl) URL.revokeObjectURL(recUrl);
    setRecUrl(null); setFile(null); setSecs(0);
  };

  const pick = (f: File | null) => {
    if (!f) return;
    const bad = validateFileMeta(f.name, f.size);
    if (bad) { setErr(bad); return; }
    setErr(""); setFile(f);
  };

  // 저장될 제목(미리보기용). 저장 시점과 같은 함수를 쓴다 — 보여준 것과 다른 값이 들어가면 안 된다.
  const autoTitle = lectureTitle({ date, institution, topic: topics.find((t) => t.id === topicId)?.name });

  const submit = async () => {
    setErr("");
    if (!file) { setErr(mode === "record" ? "먼저 녹음을 완료해 주세요." : "음성 파일을 선택해 주세요."); return; }
    if (!topicId) { setErr("교육 주제를 선택해 주세요."); return; }
    if (file.size <= 0) { setErr("녹음/파일이 비어 있어요."); return; }
    const { value: se, errors: seErr } = normalizeSelfEval(selfEval);
    if (seErr.length) { setErr("자가평가 값 오류: " + seErr.join(", ")); return; }
    if (!consentOk) { setErr("녹음 동의 확인에 체크해 주세요. 학습자(아동 포함)의 목소리가 담길 수 있어요."); return; }
    const att = attendees.trim() === "" ? null : Number(attendees);
    if (att !== null && (!Number.isInteger(att) || att < 0)) { setErr("수강 인원은 0 이상 숫자여야 해요."); return; }

    setPhase("uploading");
    let createdId: string | null = null;   // 롤백용: 업로드 실패 시 남은 강의 껍데기 제거
    let registered = false;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("로그인이 필요해요. 다시 로그인해 주세요.");

      const { data: lec, error: e1 } = await supabase.from("lectures")
        .insert({
          instructor_id: user.id,
          // 제목은 강사가 적지 않고 입력값으로 만든다(형식을 통일해 목록에서 비교되게).
          title: lectureTitle({ date, institution, topic: topics.find((t) => t.id === topicId)?.name }),
          age_group: age, topic_id: topicId, lecture_date: date,
          attendee_count: att, institution: institution.trim() || null, self_eval: se,
          status: "pending",
        }).select("id").single();
      if (e1 || !lec) throw new Error("강의 생성에 실패했어요: " + (e1?.message ?? ""));
      createdId = lec.id;

      const path = objectPath(user.id, lec.id, file.name);
      // 표준 업로드(supabase-js) — 클라이언트가 인증 헤더를 자동 처리. (재개형 멀티파트 이슈 회피)
      const { error: upErr } = await supabase.storage.from("lecture-audio").upload(path, file, {
        contentType: file.type || "audio/mpeg", upsert: false,
      });
      abortRef.current = null;
      if (upErr) throw new Error("업로드 실패: " + upErr.message);

      setPhase("registering");
      const { error: e3 } = await supabase.rpc("register_upload", { p_lecture_id: lec.id, p_object_path: path });
      if (e3) throw new Error("업로드 등록에 실패했어요: " + e3.message);
      registered = true;

      // 워커를 즉시 깨운다. 실패해도 무시한다 — 작업은 이미 큐에 등록됐고
      // 정각 실행이 안전망으로 처리하므로, 여기서 강사를 막을 이유가 없다.
      fetch("/api/jobs/kick", { method: "POST" }).catch(() => {});

      setPhase("queued");
      setTimeout(() => router.push("/dashboard"), 900);
    } catch (e) {
      abortRef.current = null;
      // 롤백: 등록 전에 실패했으면 만들어둔 강의 껍데기를 지워 유령 강의가 남지 않게 함.
      if (createdId && !registered) {
        await supabase.rpc("delete_lecture", { p_lecture_id: createdId }).then(() => {}, () => {});
      }
      setErr(e instanceof Error ? e.message : "업로드 중 오류가 발생했어요.");
      setPhase("failed");
    }
  };

  return (
    <div className="grow bg-[#FFF9F3]">
      <TopNav active="lectures" />
      <div className="max-w-[760px] mx-auto px-5 sm:px-10 pt-8 sm:pt-10 pb-12">
        <h1 className="text-[26px] font-extrabold mb-1.5">새 강의 업로드</h1>
        <p className="text-[15px] text-[#8A817C] mb-6">웹에서 바로 녹음하거나 음성 파일을 올리고, 강의 개요와 자가평가를 남겨요.</p>

        {/* 입력 방식 탭 */}
        <div className="flex gap-1.5 p-1 bg-[#F4ECE4] rounded-[12px] mb-5 w-fit">
          {([["record", "🎙️ 웹에서 녹음"], ["file", "📁 파일 업로드"]] as const).map(([m, l]) => (
            <button key={m} onClick={() => { setMode(m); setFile(null); reRecord(); }}
              className={`px-4 py-2 rounded-[9px] text-sm font-bold transition ${mode === m ? "bg-white text-[#FF7A5C] shadow-sm" : "text-[#8A817C]"}`}>{l}</button>
          ))}
        </div>

        {/* 녹음 */}
        {mode === "record" && (
          <div className="border-2 border-dashed border-[#FFB8A6] bg-[#FFF5F1] rounded-[20px] py-9 px-6 text-center mb-7">
            {!recUrl ? (
              <>
                <div className="text-[40px] mb-2">{recording ? "🔴" : "🎙️"}</div>
                <div className="text-[17px] font-bold mb-1">{recording ? `녹음 중… ${clock(secs)}` : "강의를 바로 녹음하세요"}</div>
                <div className="text-[13px] text-[#A69C95] mb-4">{recording ? "정지를 누르면 녹음이 저장돼요." : "마이크 권한이 필요해요."}</div>
                {!recording
                  ? <button onClick={startRec} className="px-6 py-3 bg-[#FF7A5C] hover:bg-[#F2603F] text-white rounded-xl text-sm font-bold">녹음 시작</button>
                  : <button onClick={stopRec} className="px-6 py-3 bg-[#C0392B] hover:bg-[#A5301F] text-white rounded-xl text-sm font-bold">■ 정지</button>}
              </>
            ) : (
              <>
                <div className="text-[15px] font-bold text-[#F2603F] mb-2">🎧 녹음 완료 ({clock(secs)})</div>
                <audio controls src={recUrl} className="mx-auto mb-3 w-full max-w-[360px]" />
                <div><button onClick={reRecord} className="text-[13px] text-[#4F6DDE] font-bold hover:underline">다시 녹음</button></div>
              </>
            )}
          </div>
        )}

        {/* 파일 업로드 */}
        {mode === "file" && (
          <>
            <input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm" className="hidden"
              onChange={(e) => pick(e.target.files?.[0] ?? null)} />
            <div onClick={() => fileRef.current?.click()} onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0] ?? null); }}
              className="border-2 border-dashed border-[#FFB8A6] bg-[#FFF5F1] rounded-[20px] py-12 px-6 text-center mb-7 cursor-pointer hover:bg-[#FFEFE8] transition">
              <div className="text-[38px] mb-2">⬆️</div>
              {file ? (
                <>
                  <div className="text-[17px] font-bold mb-1.5 text-[#F2603F]">📎 {file.name}</div>
                  <div className="text-[13px] text-[#A69C95]">{(file.size / 1024 / 1024).toFixed(1)}MB · 다시 클릭하면 변경</div>
                </>
              ) : (
                <>
                  <div className="text-[17px] font-bold mb-1.5">여기에 음성 파일을 끌어다 놓으세요</div>
                  <div className="text-[13px] text-[#A69C95]">또는 클릭해서 선택 · mp3, wav, m4a 등</div>
                </>
              )}
            </div>
          </>
        )}

        {/* 강의 개요 */}
        <div className="bg-white border border-[#F1E7DD] rounded-[20px] p-7 mb-6">
          <h3 className="text-base font-extrabold mb-5">강의 개요</h3>
          {/* 제목은 아래 입력값으로 자동으로 만들어진다. 무엇이 저장될지 미리 보여준다
              — 자동으로 정해지는 값을 보여주지 않으면 강사가 나중에 목록에서 자기 강의를 못 찾는다. */}
          <div className="mb-4 rounded-xl bg-[#FBF3EC] border border-[#F1E7DD] px-4 py-3">
            <div className="text-[12px] text-[#A69C95] mb-1">강의 제목 <span className="font-normal">· 아래 내용으로 자동 저장돼요</span></div>
            <div className="text-[15px] font-bold text-[#3D342F] break-keep">
              {autoTitle || <span className="text-[#A69C95] font-normal">교육일자·기관명·교육주제를 입력하면 제목이 만들어져요</span>}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="교육일자"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
            <Field label="수강 인원"><input type="number" min={0} value={attendees} onChange={(e) => setAttendees(e.target.value)} placeholder="예: 18" className={inputCls} /></Field>
          </div>
          <Field label="기관명"><input value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="예: ○○초등학교 / ○○어린이집" className={inputCls} /></Field>
          <Field label="교육 대상 연령대">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {AGES.map((a) => (
                <button key={a.key} onClick={() => setAge(a.key)}
                  className={`py-3 rounded-xl text-sm border transition ${age === a.key ? "bg-[#FF7A5C] border-[#FF7A5C] text-white font-bold" : "bg-[#FBF3EC] border-[#F1E7DD] text-[#8A817C]"}`}>{a.label}</button>
              ))}
            </div>
          </Field>
          <div><label className="block text-sm font-bold mb-2.5">교육 주제(영역) <span className="text-xs text-[#A69C95] font-normal">· 8가지 중 하나</span></label>
            <div className="flex flex-wrap gap-2">
              {topics.map((t) => (
                <button key={t.id} onClick={() => setTopicId(t.id)}
                  className={`px-4 py-2.5 rounded-full text-sm border transition ${topicId === t.id ? "bg-[#FF7A5C] border-[#FF7A5C] text-white font-bold" : "bg-[#FBF3EC] border-[#F1E7DD] text-[#8A817C]"}`}>{t.name}</button>
              ))}
            </div>
          </div>
        </div>

        {/* 자가평가 */}
        <div className="bg-white border border-[#F1E7DD] rounded-[20px] p-7 mb-6">
          <h3 className="text-base font-extrabold mb-1">수업 자가평가</h3>
          <p className="text-[13px] text-[#A69C95] mb-5">간단히 스스로 돌아봐요. (선택 입력)</p>
          <Field label="수업시간 준수">
            <div className="flex gap-2">
              {([["yes", "예"], ["no", "아니오"]] as const).map(([v, l]) => (
                <button key={v} onClick={() => setSelfEval((s) => ({ ...s, time_kept: s.time_kept === v ? null : v }))}
                  className={`px-5 py-2.5 rounded-xl text-sm border transition ${selfEval.time_kept === v ? "bg-[#FF7A5C] border-[#FF7A5C] text-white font-bold" : "bg-[#FBF3EC] border-[#F1E7DD] text-[#8A817C]"}`}>{l}</button>
              ))}
            </div>
          </Field>
          {RATING_FIELDS.map((f) => (
            <Field key={f.key} label={f.label}>
              <div className="flex gap-2">
                {RATINGS.map((r) => (
                  <button key={r.v} onClick={() => setSelfEval((s) => ({ ...s, [f.key]: s[f.key] === r.v ? null : r.v }))}
                    className={`px-4 py-2.5 rounded-xl text-sm border transition ${selfEval[f.key] === r.v ? "bg-[#FF7A5C] border-[#FF7A5C] text-white font-bold" : "bg-[#FBF3EC] border-[#F1E7DD] text-[#8A817C]"}`}>{r.label}</button>
                ))}
              </div>
            </Field>
          ))}
          <div><label className="block text-sm font-bold mb-2">교육 관련 이슈</label>
            <textarea rows={3} value={selfEval.issue} onChange={(e) => setSelfEval((s) => ({ ...s, issue: e.target.value }))}
              placeholder="예: 중간에 지각한 아동이 있었음 / 한 아동이 울어 잠시 중단" className={inputCls + " resize-none"} /></div>
        </div>

        {/* 제출 */}
        <div className="bg-white border border-[#F1E7DD] rounded-[20px] p-7">
          {phase === "uploading" && (
            <div className="mb-3">
              <div className="text-[13px] text-[#8A817C] mb-1.5">올리는 중… 창을 닫지 말고 잠시 기다려 주세요.</div>
              <div className="h-2.5 rounded-full bg-[#F1E7DD] overflow-hidden"><div className="h-full w-full bg-[#FF7A5C] animate-pulse" /></div>
            </div>
          )}
          {phase === "registering" && <p className="text-sm text-[#8A817C] mb-3">업로드 확인 중… (소유권·파일·용량 확인)</p>}
          {phase === "queued" && <p className="text-sm text-[#16A34A] font-bold mb-3">✅ 업로드 완료! 검증·분석 준비가 시작됐어요. 대시보드로 이동합니다…</p>}
          {/* 녹음에는 학습자(아동 포함) 목소리가 담긴다. 만 14세 미만은 법정대리인 동의가 필요하고,
              그 동의는 교육기관 절차로 받는다. 시스템은 '받았다는 확인'을 남겨 책임 소재를 분명히 한다. */}
          <label className="flex items-start gap-2.5 p-3.5 mb-3 rounded-xl bg-[#FBF3EC] border border-[#F1E7DD] cursor-pointer">
            <input type="checkbox" checked={consentOk} onChange={(e) => setConsentOk(e.target.checked)} className="mt-0.5 w-[18px] h-[18px] accent-[#FF7A5C] shrink-0" />
            <span className="text-[13px] leading-relaxed text-[#6B615B]">
              <b>녹음 동의를 확인했어요.</b> 이 녹음에는 학습자(아동 포함)의 목소리가 담길 수 있어요.
              해당 교육기관의 녹음 동의 절차를 마쳤음을 확인합니다.
            </span>
          </label>
          {err && <p className="text-sm text-[#EF4444] mb-3">{err}</p>}
          <button onClick={submit} disabled={busy || phase === "queued" || recording}
            className="w-full py-[15px] bg-[#FF7A5C] hover:bg-[#F2603F] disabled:opacity-60 transition text-white rounded-[14px] text-[15px] font-bold" style={{ boxShadow: "0 6px 16px rgba(255,122,92,0.32)" }}>
            {phase === "uploading" ? "올리는 중…" : phase === "registering" ? "확인 중…" : phase === "queued" ? "완료" : phase === "failed" ? "다시 시도" : "업로드하고 분석 준비하기"}
          </button>
        </div>
      </div>
    </div>
  );
}
