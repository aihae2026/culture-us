import Link from "next/link";
import AdminTopNav from "@/components/AdminTopNav";
import { supabaseServer } from "@/lib/supabase/server";
import { AGE_LABEL } from "@/lib/mock";
import { lecturePhase, type JobRow } from "@/lib/jobstatus";
import { aggregateStats, type ConfirmedEval, type EvalItem, type RubricInfo } from "@/lib/stats";

// 강사 한 명의 리포트 모아보기.
//  - 위: 평균과 중영역별 평균(이 강사가 어느 쪽이 강한지)
//  - 아래: 강의 목록. 누르면 검토 화면으로(거기서 '강사 화면 미리보기'도 열 수 있다)

export const dynamic = "force-dynamic";

const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white border border-[#EAECF2] rounded-[18px] ${className}`}>{children}</div>
);

const SUBS = ["태도", "언어", "강의운영", "교수법"];
const SUB_COLOR: Record<string, string> = { 태도: "#FF7A5C", 언어: "#17B26A", 강의운영: "#5B8DEF", 교수법: "#F79009" };

const TONE: Record<string, string> = {
  completed: "bg-[#E9F9F1] text-[#12915A]",
  review: "bg-[#EAF2FF] text-[#3E6FD1]",
  processing: "bg-[#FEF3E0] text-[#B5560A]",
  failed: "bg-[#FDE7E7] text-[#C0392B]",
  pending: "bg-[#F3F5F9] text-[#67707F]",
};

type LecRow = {
  id: string; title: string; lecture_date: string | null; age_group: string;
  status: string; institution: string | null; topic: { name: string } | null;
};

export default async function TeacherDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();

  const [{ data: prof }, { data: lectures }, { data: evalRows }, { data: rubric }, { data: jobs }] = await Promise.all([
    supabase.from("profiles").select("id,name,email,suspended").eq("id", id).maybeSingle(),
    supabase.from("lectures")
      .select("id,title,lecture_date,age_group,status,institution, topic:topics(name)")
      .eq("instructor_id", id).order("lecture_date", { ascending: false }),
    // 이 강사의 평가 전부(확정 전 포함). 확정본은 평균에, 나머지 상태는 목록 배지에 쓴다.
    supabase.from("evaluations").select("lecture_id,final,status,lecture:lectures(instructor_id)"),
    supabase.from("rubrics").select("content").eq("is_active", true).maybeSingle(),
    supabase.from("jobs").select("lecture_id,stage,status,last_error"),
  ]);

  if (!prof) {
    return (
      <div className="grow bg-[#FFF9F3]"><AdminTopNav active="teachers" />
        <div className="max-w-[720px] mx-auto px-5 pt-24 text-center">
          <h1 className="text-xl font-extrabold mb-2">강사를 찾을 수 없어요</h1>
          <Link href="/admin/teachers" className="text-[#4F6DDE] font-bold">강사 관리로</Link>
        </div>
      </div>
    );
  }

  const items = ((rubric?.content as { items?: { id: string; name?: string; domain?: string; sub?: string }[] } | null)?.items) ?? [];
  const rubricInfo: RubricInfo = new Map();
  const idToSub = new Map<string, string>();
  for (const it of items) { rubricInfo.set(it.id, { name: it.name ?? it.id, domain: it.domain ?? "" }); idToSub.set(it.id, it.sub ?? ""); }

  type EvRow = { lecture_id: string; final: { items?: EvalItem[] } | null; status: string; lecture: { instructor_id: string } | null };
  const myEvals = ((evalRows ?? []) as unknown as EvRow[]).filter((r) => r.lecture?.instructor_id === id);
  // 평균은 확정(공개)된 것만 — 검토 중인 초안을 섞으면 아직 고칠 값이 성적에 들어간다.
  const mine: ConfirmedEval[] = myEvals
    .filter((r) => r.status === "confirmed")
    .map((r) => ({ items: (r.final?.items ?? []) as EvalItem[], instructorId: id, instructorName: prof.name ?? "" }));
  const s = aggregateStats(mine, rubricInfo);

  // 중영역 평균 — 실제 점수만(없으면 null, 0으로 채우지 않는다).
  const subScores: Record<string, number[]> = {};
  for (const ev of mine) for (const it of ev.items) {
    if (it.status === "evaluated" && typeof it.score === "number") {
      const sub = idToSub.get(it.id);
      if (sub && SUBS.includes(sub)) (subScores[sub] ??= []).push(it.score);
    }
  }
  const subAvg = SUBS.map((sub) => {
    const a = subScores[sub];
    return a?.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null;
  });

  const jobsByLec = new Map<string, JobRow[]>();
  for (const j of ((jobs ?? []) as (JobRow & { lecture_id: string })[])) {
    const arr = jobsByLec.get(j.lecture_id) ?? []; arr.push(j); jobsByLec.set(j.lecture_id, arr);
  }
  // 강의별 평가 상태 — 목록 배지(완료/검토중/처리중)를 정확히 내려면 필요하다.
  const evalStatusByLec = new Map<string, string>();
  for (const r of myEvals) evalStatusByLec.set(r.lecture_id, r.status);

  const lecs = ((lectures ?? []) as unknown as LecRow[]);

  return (
    <div className="grow bg-[#FFF9F3]">
      <AdminTopNav active="teachers" />
      <div className="max-w-[1100px] mx-auto px-5 sm:px-10 pt-8 sm:pt-10 pb-12">
        <Link href="/admin/teachers" className="text-[13px] text-[#4F6DDE] font-bold">← 강사 관리</Link>
        <div className="flex flex-wrap items-center gap-2.5 mt-2 mb-1.5">
          <h1 className="text-[26px] font-extrabold">{prof.name || "(이름 없음)"}</h1>
          {prof.suspended && <span className="px-2.5 py-1 rounded-full bg-[#FDE7E7] text-[#C0392B] text-xs font-bold">이용 정지</span>}
        </div>
        <p className="text-[14px] text-[#8A817C] mb-6">{prof.email ?? "이메일 정보 없음"}</p>

        {/* 요약 */}
        <Card className="p-5 sm:p-6 mb-5">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 mb-4">
            <span className="text-[13px] text-[#98A0B0]">올린 강의 <b className="text-[17px] text-[#2B2F38] ml-1">{lecs.length}</b>건</span>
            <span className="text-[13px] text-[#98A0B0]">확정 리포트 <b className="text-[17px] text-[#2B2F38] ml-1">{s.reports}</b>건</span>
            <span className="text-[13px] text-[#98A0B0]">평균 <b className="text-[17px] text-[#2B2F38] ml-1">{s.overallAvg ?? "–"}</b></span>
          </div>
          {s.reports === 0 ? (
            <p className="text-sm text-[#98A0B0]">확정된 리포트가 아직 없어 평균을 낼 수 없어요.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
              {SUBS.map((sub, i) => (
                <div key={sub} className="flex items-center gap-2">
                  <span className="text-[12px] text-[#6B7280] w-16 shrink-0">{sub}</span>
                  <span className="flex-1 h-[7px] bg-[#EEF0F5] rounded-full overflow-hidden">
                    <span className="block h-full rounded-full" style={{ width: `${subAvg[i] ?? 0}%`, background: SUB_COLOR[sub] }} />
                  </span>
                  <b className="text-[12px] tabular-nums w-10 text-right">{subAvg[i] ?? "–"}</b>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* 강의 목록 */}
        <Card className="p-5 sm:p-6">
          <h2 className="text-[17px] font-extrabold mb-1">강의 목록</h2>
          <p className="text-[13px] text-[#98A0B0] mb-4">누르면 검토 화면으로 이동해요. 거기서 강사 화면 미리보기도 열 수 있어요.</p>
          {lecs.length === 0 ? (
            <p className="text-sm text-[#98A0B0]">아직 올린 강의가 없어요.</p>
          ) : (
            lecs.map((l) => {
              const ph = lecturePhase(jobsByLec.get(l.id) ?? [], l.status, evalStatusByLec.get(l.id) ?? null);
              return (
                <Link key={l.id} href={`/admin/reviews/${l.id}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-3.5 border-b border-[#F1F2F6] last:border-0 hover:bg-[#FAFBFD] transition">
                  <span className="text-[14px] font-bold flex-1 min-w-[180px] truncate">{l.title}</span>
                  <span className="text-[12px] text-[#98A0B0] shrink-0">{AGE_LABEL[l.age_group] ?? l.age_group}</span>
                  <span className="text-[12px] text-[#98A0B0] shrink-0">{l.topic?.name ?? "-"}</span>
                  <span className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold ${TONE[ph.key] ?? TONE.pending}`}>{ph.label}</span>
                </Link>
              );
            })
          )}
        </Card>
      </div>
    </div>
  );
}
