import Link from "next/link";
import { redirect } from "next/navigation";
import TopNav from "@/components/TopNav";
import StatusBadge from "@/components/StatusBadge";
import { supabaseServer } from "@/lib/supabase/server";
import { AGE_LABEL, type StatusKey } from "@/lib/mock";
import { lecturePhase, type JobRow, type Phase } from "@/lib/jobstatus";

type Row = {
  id: string; title: string; age_group: string; lecture_date: string | null; status: string; created_at: string;
  topic: { name: string } | null; evaluations: { status: string } | null;
};

// 상태 판정은 대시보드와 '같은' 공용 로직(lecturePhase)을 쓴다.
// 예전엔 이 화면만 따로 판정했고, lectures.status를 evaluations.status보다 먼저 봤다.
// publish_report는 lectures.status를 건드리지 않아 공개 후에도 'processing'으로 남는다
//  → 대시보드는 '완료', 리포트 목록은 'AI 처리중'으로 갈렸고 클릭도 막혀 있었다.
const PHASE_TO_BADGE: Record<Phase["key"], StatusKey> = {
  completed: "completed", review: "in_review", processing: "processing", pending: "pending", failed: "failed",
};

export default async function ReportsListPage() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: raw }, { data: jobsRaw }] = await Promise.all([
    supabase
      .from("lectures")
      .select("id,title,age_group,lecture_date,status,created_at, topic:topics(name), evaluations(status)")
      .order("lecture_date", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false }),
    supabase.from("jobs").select("lecture_id,stage,status,last_error"),
  ]);
  const lectures = (raw ?? []) as unknown as Row[];

  const jobsByLec = new Map<string, JobRow[]>();
  for (const j of (jobsRaw ?? []) as (JobRow & { lecture_id: string })[]) {
    const arr = jobsByLec.get(j.lecture_id) ?? [];
    arr.push({ stage: j.stage, status: j.status, last_error: j.last_error }); jobsByLec.set(j.lecture_id, arr);
  }

  return (
    <div className="grow bg-[#FFF9F3]">
      <TopNav active="reports" />
      <div className="max-w-[1000px] mx-auto px-5 sm:px-10 pt-8 pb-12">
        <h1 className="text-[26px] font-extrabold mb-1.5">내 리포트</h1>
        <p className="text-[15px] text-[#8A817C] mb-7">교육일자별로 지난 강의 리포트를 확인할 수 있어요. 확정된 강의를 누르면 상세 리포트가 열립니다.</p>

        <div className="bg-white border border-[#F1E7DD] rounded-[20px] p-5 sm:p-6">
          {/* 표 머리글은 넓은 화면에서만 */}
          <div className="hidden md:grid grid-cols-[1fr_2.4fr_1fr_1.2fr] gap-3 px-3 pb-3 text-xs text-[#A69C95] font-medium border-b border-[#F1E7DD]">
            <span>교육일자</span><span>강의 제목</span><span>주제</span><span>상태</span>
          </div>
          {lectures.length === 0 && <p className="py-10 text-center text-[#A69C95] text-sm">아직 리포트가 없어요.</p>}
          {lectures.map((l) => {
            const phase = lecturePhase(jobsByLec.get(l.id) ?? [], l.status, l.evaluations?.status ?? null);
            const st = PHASE_TO_BADGE[phase.key];
            const clickable = phase.key === "completed";
            const inner = (
              <div className={`flex flex-col gap-1.5 md:grid md:grid-cols-[1fr_2.4fr_1fr_1.2fr] md:gap-3 md:items-center px-3 py-4 border-b border-[#F7F0E8] rounded-lg transition ${clickable ? "hover:bg-[#FBF3EC] cursor-pointer" : "opacity-70"}`}>
                {/* 폰: 제목을 먼저(order), 날짜·주제는 아래 한 줄로 */}
                <span className="order-2 md:order-none text-[13px] md:text-sm font-bold text-[#6B615B] tabular-nums md:tabular-nums">
                  <span className="md:hidden">{(l.lecture_date ?? l.created_at?.slice(0, 10))} · {l.topic?.name ?? "-"} · {AGE_LABEL[l.age_group] ?? l.age_group}</span>
                  <span className="hidden md:inline">{l.lecture_date ?? l.created_at?.slice(0, 10)}</span>
                </span>
                <span className="order-1 md:order-none text-sm font-bold">{l.title}</span>
                <span className="hidden md:inline text-[13px] text-[#6B615B]">{l.topic?.name ?? "-"} · {AGE_LABEL[l.age_group] ?? l.age_group}</span>
                <span className="order-3 md:order-none"><StatusBadge status={st} /></span>
              </div>
            );
            return clickable ? <Link key={l.id} href={`/reports/${l.id}`}>{inner}</Link> : <div key={l.id}>{inner}</div>;
          })}
        </div>
      </div>
    </div>
  );
}
