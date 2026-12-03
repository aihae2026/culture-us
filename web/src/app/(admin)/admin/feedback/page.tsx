import Link from "next/link";
import AdminTopNav from "@/components/AdminTopNav";
import DeleteLectureButton from "@/components/DeleteLectureButton";
import { supabaseServer } from "@/lib/supabase/server";
import { AGE_LABEL } from "@/lib/mock";
import { lecturePhase, type JobRow, type Phase } from "@/lib/jobstatus";

// 접수(업로드)된 모든 강의 + 처리 상태 목록. 클릭하면 피드백(검토) 편집기로.
type Row = {
  id: string; title: string; age_group: string; lecture_date: string | null; status: string; created_at: string;
  topic: { name: string } | null; instructor: { name: string } | null; evaluations: { status: string } | null;
};

// 관리자 표기: AI 전사중 / 피드백 입력 필요 / 강사 전달 완료
const ADMIN_LABEL: Record<Phase["key"], { label: string; cls: string }> = {
  completed: { label: "강사 전달 완료", cls: "bg-[#E9F9F1] text-[#12915A]" },
  review: { label: "피드백 입력 필요", cls: "bg-[#FEF3E0] text-[#B5560A]" },
  processing: { label: "AI 처리중", cls: "bg-[#EAF2FF] text-[#3E6FD1]" },
  pending: { label: "대기", cls: "bg-[#F4ECE4] text-[#8A817C]" },
  failed: { label: "실패", cls: "bg-[#FDE7E7] text-[#C0392B]" },
};

export default async function AdminFeedbackPage() {
  const supabase = await supabaseServer();
  const [{ data: lecRaw }, { data: jobsRaw }] = await Promise.all([
    supabase.from("lectures")
      .select("id,title,age_group,lecture_date,status,created_at, topic:topics(name), instructor:profiles(name), evaluations(status)")
      .order("created_at", { ascending: false }),
    supabase.from("jobs").select("lecture_id,stage,status,last_error"),
  ]);
  const lectures = (lecRaw ?? []) as unknown as Row[];
  const jobsByLec = new Map<string, JobRow[]>();
  for (const j of (jobsRaw ?? []) as (JobRow & { lecture_id: string })[]) {
    const arr = jobsByLec.get(j.lecture_id) ?? []; arr.push({ stage: j.stage, status: j.status, last_error: j.last_error }); jobsByLec.set(j.lecture_id, arr);
  }
  const rows = lectures.map((l) => ({ l, phase: lecturePhase(jobsByLec.get(l.id) ?? [], l.status, l.evaluations?.status ?? null) }));
  const needFeedback = rows.filter((r) => r.phase.key === "review").length;

  return (
    <div className="grow bg-[#F6F7FB]">
      <AdminTopNav active="feedback" />
      <div className="max-w-[1280px] mx-auto px-5 sm:px-10 pt-8 pb-12">
        <div className="flex items-end justify-between mb-6">
          <div>
            <h1 className="text-2xl font-extrabold mb-1">피드백 관리</h1>
            <p className="text-sm text-[#98A0B0]">접수된 강의의 처리 상태를 확인하고, 피드백을 작성·공개해요.</p>
          </div>
          {needFeedback > 0 && <span className="px-3 py-2 bg-[#FEF3E0] text-[#B5560A] rounded-lg text-[13px] font-bold">입력 필요 {needFeedback}건</span>}
        </div>

        <div className="bg-white border border-[#EAECF2] rounded-[18px] p-5 sm:p-6 overflow-x-auto">
          <div className="grid grid-cols-[2fr_1fr_1fr_1fr_1.2fr] min-w-[760px] gap-3 px-3 pb-3 text-xs text-[#98A0B0] font-medium border-b border-[#EAECF2]">
            <span>강의 제목</span><span>강사</span><span>대상</span><span>교육일자</span><span>상태</span>
          </div>
          {rows.length === 0 && <p className="py-10 text-center text-sm text-[#98A0B0]">접수된 강의가 없어요.</p>}
          {rows.map(({ l, phase }) => {
            const a = ADMIN_LABEL[phase.key];
            return (
              <Link key={l.id} href={`/admin/reviews/${l.id}`} className="grid grid-cols-[2fr_1fr_1fr_1fr_1.2fr] min-w-[760px] gap-3 items-center px-3 py-4 border-b border-[#F1F2F6] hover:bg-[#F9FAFC] transition rounded-lg">
                <span className="text-sm font-bold truncate">{l.title}</span>
                <span className="text-[13px] text-[#6B7280]">{l.instructor?.name ?? "-"}</span>
                <span className="text-[13px] text-[#6B7280]">{AGE_LABEL[l.age_group] ?? l.age_group}</span>
                <span className="text-[13px] text-[#98A0B0]">{l.lecture_date ?? l.created_at?.slice(0, 10)}</span>
                <span className="flex items-center gap-2">
                  <span className={`inline-flex items-center px-2.5 py-[5px] rounded-full text-xs font-bold ${a.cls}`}>{a.label}</span>
                  {/* 재채점을 걸어도 강사가 보는 공개본은 그대로라 '강사 전달 완료'는 유지하고, 대기 중인 사실만 덧붙인다. */}
                  {phase.rescoring && (
                    <span className="inline-flex items-center px-2.5 py-[5px] rounded-full text-xs font-bold bg-[#EAF2FF] text-[#3E6FD1] whitespace-nowrap" title="다음 처리(매시 정각) 때 AI 초안이 새로 만들어져요.">AI 재채점 대기</span>
                  )}
                  <DeleteLectureButton lectureId={l.id} small />
                  {phase.key === "failed" && phase.error && <span className="text-[11px] text-[#C0392B] truncate max-w-[120px]" title={phase.error}>{phase.error}</span>}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
