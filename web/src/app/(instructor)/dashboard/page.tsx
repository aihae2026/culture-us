import Link from "next/link";
import { redirect } from "next/navigation";
import TopNav from "@/components/TopNav";
import RetryButton from "@/components/RetryButton";
import DeleteLectureButton from "@/components/DeleteLectureButton";
import ChangeGraph from "@/components/ChangeGraph";
import RotatingStrip from "@/components/RotatingStrip";
import { supabaseServer } from "@/lib/supabase/server";
import { AGE_LABEL } from "@/lib/mock";
import { lecturePhase, type JobRow, type Phase } from "@/lib/jobstatus";
import { activityLabel, summarizeAcrossReports, type EvalPoint, type ItemScore } from "@/lib/dashboard";

const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white border border-[#F1E7DD] rounded-[20px] ${className}`}>{children}</div>
);

type Row = {
  id: string; title: string; age_group: string; lecture_date: string | null; status: string; created_at: string;
  topic: { name: string } | null; evaluations: { status: string } | null;
};
type Ann = { kind: "notice" | "cheer"; title: string | null; body: string; created_at: string };


const TONE: Record<Phase["key"], string> = {
  completed: "bg-[#E9F9F1] text-[#12915A]", review: "bg-[#EAF2FF] text-[#3E6FD1]",
  processing: "bg-[#FEF3E0] text-[#B5560A]", pending: "bg-[#F4ECE4] text-[#8A817C]", failed: "bg-[#FDE7E7] text-[#C0392B]",
};

export default async function DashboardPage() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: prof }, { data: lecturesRaw, error: lecErr }, { data: jobsRaw }, { data: annRaw }, { data: evalRows }, { data: rubric }] = await Promise.all([
    supabase.from("profiles").select("name,activity_start_date").eq("id", user.id).single(),
    supabase.from("lectures").select("id,title,age_group,lecture_date,status,created_at, topic:topics(name), evaluations(status)").order("created_at", { ascending: false }),
    supabase.from("jobs").select("lecture_id,stage,status,last_error"),
    supabase.from("announcements").select("kind,title,body,created_at").eq("is_active", true).order("created_at", { ascending: false }),
    supabase.from("evaluations").select("final, lecture:lectures!inner(lecture_date, instructor_id)").eq("status", "confirmed"),
    supabase.from("rubrics").select("content").eq("is_active", true).maybeSingle(),
  ]);
  const lectures = (lecturesRaw ?? []) as unknown as Row[];

  // 실제 작업 상태(단계·실패·재시도)
  const jobsByLec = new Map<string, JobRow[]>();
  for (const j of (jobsRaw ?? []) as (JobRow & { lecture_id: string })[]) {
    const arr = jobsByLec.get(j.lecture_id) ?? []; arr.push({ stage: j.stage, status: j.status, last_error: j.last_error }); jobsByLec.set(j.lecture_id, arr);
  }
  const phases = lectures.map((l) => lecturePhase(jobsByLec.get(l.id) ?? [], l.status, l.evaluations?.status ?? null));
  const summary = {
    total: lectures.length,
    completed: phases.filter((p) => p.key === "completed").length,
    inReview: phases.filter((p) => p.key === "review").length,
    processing: phases.filter((p) => p.key === "processing" || p.key === "pending").length,
    failed: phases.filter((p) => p.key === "failed").length,
  };

  // 활동 시간 + 오늘의 응원 + 공지
  const activity = activityLabel(prof?.activity_start_date ?? null);
  const anns = (annRaw ?? []) as Ann[];
  // 한마디·공지 모두 '한 줄 띠'에서 돌아가며 보여준다(화면 위쪽을 잡아먹지 않게).
  // 활성화된 것을 전부 넘기고, 넘김은 화면 쪽(RotatingStrip)이 담당한다.
  const notices = anns.filter((a) => a.kind === "notice");
  const cheers = anns.filter((a) => a.kind === "cheer");

  // 변화 그래프: 확정 리포트 → 중영역 평균(실점수만)
  const items = ((rubric?.content as { items?: { id: string; sub?: string }[] } | null)?.items) ?? [];
  const idToSub = new Map(items.map((it) => [it.id, it.sub ?? ""]));
  const SUBS = ["태도", "언어", "강의운영", "교수법"];
  const points: EvalPoint[] = ((evalRows ?? []) as unknown as { final: { items?: { id: string; status: string; score: number | null }[] } | null; lecture: { lecture_date: string | null } | null }[])
    .filter((r) => r.lecture?.lecture_date)
    .map((r) => {
      const bySub: Record<string, number[]> = {};
      for (const it of r.final?.items ?? []) {
        if (it.status === "evaluated" && typeof it.score === "number") {
          const sub = idToSub.get(it.id); if (sub) (bySub[sub] ??= []).push(it.score);
        }
      }
      const subs: Record<string, number | null> = {};
      for (const s of SUBS) { const a = bySub[s]; subs[s] = a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }
      return { date: r.lecture!.lecture_date as string, subs };
    });

  // 주요 강점·개선점(누적): 위에서 이미 받아온 확정 리포트를 그대로 재사용(추가 조회 없음).
  // 한 강의가 아니라 '여러 강의에 걸쳐 반복되는 패턴'을 본다 — 개별 강의 것은 각 리포트 화면에 있음.
  const rubricMeta = ((rubric?.content as { items?: { id: string; name: string; sub?: string }[] } | null)?.items) ?? [];
  const perReport: ItemScore[][] = ((evalRows ?? []) as unknown as { final: { items?: { id: string; status: string; score: number | null; feedback?: string; summary?: string }[] } | null }[])
    .map((r) => (r.final?.items ?? [])
      .filter((it) => it.status === "evaluated" && typeof it.score === "number")
      .map((it) => ({ id: it.id, score: it.score as number, text: it.feedback || it.summary || "" })));
  const insight = summarizeAcrossReports(perReport, rubricMeta, 3);
  const confirmedCount = perReport.filter((r) => r.length > 0).length;

  const name = prof?.name || "강사";

  return (
    <div className="grow bg-[#FFF9F3]">
      <TopNav active="dashboard" />
      <div className="max-w-[1280px] mx-auto px-5 sm:px-10 pt-8 pb-12">
        {/* 인사 + 활동시간 + 업로드 */}
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <h1 className="text-[26px] font-extrabold mb-1.5">안녕하세요, {name} 강사님 👋</h1>
            {activity
              ? <p className="text-[15px] text-[#8A817C]">다문화 이해교육 강사로 <b className="text-[#FF7A5C]">D+{activity.dPlus}일</b> · {activity.human}째 함께하고 있어요.</p>
              : <p className="text-[15px] text-[#8A817C]">강의 기록과 처리 상태를 함께 살펴봐요.</p>}
          </div>
          <Link href="/lectures/new" className="flex items-center gap-2 px-[22px] py-[13px] bg-[#FF7A5C] hover:bg-[#F2603F] transition text-white rounded-[14px] text-[15px] font-bold" style={{ boxShadow: "0 6px 16px rgba(255,122,92,0.32)" }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
            새 강의 업로드
          </Link>
        </div>

        {/* 오늘의 한마디 → 바로 아래 공지사항. 각각 한 줄, 여러 개면 자동으로 넘어감 */}
        {(cheers.length > 0 || notices.length > 0) && (
          <div className="flex flex-col gap-2.5 mb-6">
            <RotatingStrip items={cheers} icon="💌" label="오늘의 한마디"
              tone={{ bg: "bg-gradient-to-r from-[#FFEDE6] to-[#FFF5EF]", border: "border-[#FFD9C9]", text: "text-[#B5482B]", sub: "text-[#D98E77]" }} />
            <RotatingStrip items={notices} icon="📢" label="공지사항"
              tone={{ bg: "bg-[#F2F5FE]", border: "border-[#D6DEF8]", text: "text-[#3A55C0]", sub: "text-[#8B9BD6]" }} />
          </div>
        )}

        {/* 주요 강점·개선점(여러 강의 누적) */}
        <Card className="p-5 sm:p-[26px] mb-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
            <h3 className="text-[18px] font-extrabold">내 강의, 이런 점이 보여요</h3>
            {confirmedCount > 0 && <span className="text-[13px] text-[#A69C95]">확정된 리포트 {confirmedCount}개를 모아서</span>}
          </div>

          {insight.evaluatedItems === 0 ? (
            <p className="py-8 text-center text-[14px] text-[#A69C95] leading-relaxed">
              아직 확정된 리포트가 없어 보여드릴 게 없어요.<br />
              강의를 올리고 관리자 확정이 끝나면 <b>반복해서 잘하는 점</b>과 <b>더 살펴볼 점</b>이 여기에 모여요.
            </p>
          ) : (
            <>
              <p className="text-[13px] text-[#A69C95] mb-4">여러 강의에서 반복해서 나타난 것만 모았어요. 한 강의씩 자세히 보려면 아래 목록에서 강의를 눌러 주세요.</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 sm:p-5 rounded-[16px] bg-[#F3FBF6] border border-[#CDEBDB]">
                  <div className="text-[14px] font-extrabold text-[#12915A] mb-3">👍 잘하고 계신 점</div>
                  {insight.strengths.length === 0 ? (
                    <p className="text-[13px] text-[#8A817C]">아직 꾸준한 강점으로 잡힌 항목이 없어요.</p>
                  ) : (
                    <ul className="flex flex-col gap-3 m-0 p-0 list-none">
                      {insight.strengths.map((s) => (
                        <li key={s.id}>
                          <div className="text-[13.5px] font-bold leading-snug">{s.name}</div>
                          <div className="text-[12px] text-[#8A817C] mt-0.5">{s.sub && <>{s.sub} · </>}강의 {s.count}개 · 평균 {s.avg}점</div>
                          {s.text && <div className="text-[12.5px] text-[#5E6B63] mt-1 leading-relaxed">{s.text}</div>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="p-4 sm:p-5 rounded-[16px] bg-[#FFF8F1] border border-[#F5DFC4]">
                  <div className="text-[14px] font-extrabold text-[#B5560A] mb-3">🌱 더 살펴볼 점</div>
                  {insight.improvements.length === 0 ? (
                    <p className="text-[13px] text-[#8A817C]">지금은 특별히 눈에 띄는 개선점이 없어요.</p>
                  ) : (
                    <ul className="flex flex-col gap-3 m-0 p-0 list-none">
                      {insight.improvements.map((s) => (
                        <li key={s.id}>
                          <div className="text-[13.5px] font-bold leading-snug">{s.name}</div>
                          <div className="text-[12px] text-[#8A817C] mt-0.5">{s.sub && <>{s.sub} · </>}강의 {s.count}개 · 평균 {s.avg}점</div>
                          {s.text && <div className="text-[12.5px] text-[#7A6A58] mt-1 leading-relaxed">{s.text}</div>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          )}
        </Card>

        {/* 변화 그래프 */}
        <Card className="p-5 sm:p-[26px] mb-6"><ChangeGraph points={points} /></Card>

        {/* 요약 카드 */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
          {[["총 제출 강의", summary.total, "#3D342F"], ["피드백 완료", summary.completed, "#17B26A"], ["관리자 검토중", summary.inReview, "#5B8DEF"], ["AI 처리중", summary.processing, "#F79009"]].map(([label, n, c]) => (
            <Card key={label as string} className="p-5">
              <div className="text-[13px] text-[#8A817C] mb-1.5">{label}</div>
              <div className="font-jua text-[32px] leading-none" style={{ color: c as string }}>{n as number}</div>
            </Card>
          ))}
        </div>
        {summary.failed > 0 && (
          <div className="mb-4 px-4 py-3 bg-[#FDE7E7] text-[#C0392B] rounded-xl text-[13px] font-bold">
            ⚠️ 처리에 실패한 강의가 {summary.failed}건 있어요. 아래 목록에서 원인을 확인하고 재시도할 수 있어요.
          </div>
        )}

        {/* 강의 목록 */}
        <Card className="p-5 sm:p-[26px]">
          <h3 className="text-[18px] font-extrabold mb-[18px]">제출한 강의</h3>
          {/* 표 머리글은 넓은 화면에서만 — 폰에서는 칸이 50px밖에 안 돼 글자가 한 자씩 쪼개진다 */}
          <div className="hidden md:grid grid-cols-[2.2fr_1fr_1fr_1fr_1.4fr] gap-3 px-3 pb-3 text-xs text-[#A69C95] font-medium border-b border-[#F1E7DD]">
            <span>강의 제목</span><span>주제</span><span>대상</span><span>교육일자</span><span>상태 · 재시도</span>
          </div>
          {lecErr && <p className="py-10 text-center text-[#EF4444] text-sm">⚠️ 강의를 불러오지 못했어요. 잠시 후 새로고침해 주세요.</p>}
          {!lecErr && lectures.length === 0 && (
            <p className="py-10 text-center text-[#A69C95] text-sm">아직 제출한 강의가 없어요. “새 강의 업로드”로 시작해보세요!</p>
          )}
          {!lecErr && lectures.map((l, i) => {
            const p = phases[i];
            return (
              <Link key={l.id} href={`/reports/${l.id}`} className="flex flex-col gap-1.5 md:grid md:grid-cols-[2.2fr_1fr_1fr_1fr_1.4fr] md:gap-3 md:items-center px-3 py-4 border-b border-[#F7F0E8] hover:bg-[#FBF3EC] transition rounded-lg">
                <span className="text-sm font-bold">{l.title}</span>
                {/* 폰: 주제·대상·일자를 한 줄로 묶어 보여주고, 넓은 화면에서는 원래대로 각 칸에 */}
                <span className="md:hidden text-[13px] text-[#8A817C]">
                  {l.topic?.name ?? "-"} · {AGE_LABEL[l.age_group] ?? l.age_group} · {l.lecture_date ?? l.created_at?.slice(0, 10)}
                </span>
                <span className="hidden md:inline text-[13px] text-[#6B615B]">{l.topic?.name ?? "-"}</span>
                <span className="hidden md:inline text-[13px] text-[#6B615B]">{AGE_LABEL[l.age_group] ?? l.age_group}</span>
                <span className="hidden md:inline text-[13px] text-[#8A817C]">{l.lecture_date ?? l.created_at?.slice(0, 10)}</span>
                <span className="flex items-center gap-2 flex-wrap">
                  <span className={`inline-flex items-center px-2.5 py-[5px] rounded-full text-xs font-bold ${TONE[p.key]}`}>{p.label}</span>
                  {p.key === "failed" && <RetryButton lectureId={l.id} small />}
                  {(p.key === "failed" || p.key === "pending" || p.key === "processing") && <DeleteLectureButton lectureId={l.id} small />}
                  {p.key === "failed" && p.error && <span className="text-[11px] text-[#C0392B] truncate max-w-[160px]" title={p.error}>{p.error}</span>}
                </span>
              </Link>
            );
          })}
        </Card>
      </div>
    </div>
  );
}
