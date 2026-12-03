import Link from "next/link";
import AdminTopNav from "@/components/AdminTopNav";
import RetryButton from "@/components/RetryButton";
import AdminStatsReal from "@/components/AdminStatsReal";
import { supabaseServer } from "@/lib/supabase/server";
import { AGE_LABEL } from "@/lib/mock";
import { lecturePhase, type JobRow } from "@/lib/jobstatus";

const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white border border-[#EAECF2] rounded-[18px] ${className}`}>{children}</div>
);

// 대시보드 미리보기 개수(넘치면 "더 보기"로 넘김) — 목록 전체는 피드백 관리 화면에서.
const REVIEW_PREVIEW = 6;
const PROC_PREVIEW = 6;

type Topic = { name: string } | null;
type Prof = { name: string } | null;
type ReviewRow = { status: string; lecture: { id: string; title: string; age_group: string; lecture_date: string | null; topic: Topic; instructor: Prof } | null };
type ProcRow = { id: string; title: string; status: string; instructor: Prof };

export default async function AdminHome() {
  const supabase = await supabaseServer();

  const [{ count: instructorCount }, { count: lectureCount }, reviewRes, procRes, jobsRes] = await Promise.all([
    supabase.from("profiles").select("*", { count: "exact", head: true }).eq("role", "instructor"),
    supabase.from("lectures").select("*", { count: "exact", head: true }),
    supabase.from("evaluations").select("status, lecture:lectures(id,title,age_group,lecture_date, topic:topics(name), instructor:profiles(name))").in("status", ["ai_draft", "in_review"]),
    supabase.from("lectures").select("id,title,status, instructor:profiles(name)").in("status", ["processing", "pending", "failed"]),
    supabase.from("jobs").select("lecture_id,stage,status,last_error"),
  ]);
  const reviews = (reviewRes.data ?? []) as unknown as ReviewRow[];
  const processing = (procRes.data ?? []) as unknown as ProcRow[];
  // 실제 작업 상태(단계·실패 원인)
  const jobsByLec = new Map<string, JobRow[]>();
  for (const j of (jobsRes.data ?? []) as (JobRow & { lecture_id: string })[]) {
    const arr = jobsByLec.get(j.lecture_id) ?? [];
    arr.push({ stage: j.stage, status: j.status, last_error: j.last_error }); jobsByLec.set(j.lecture_id, arr);
  }

  const tiles = [
    ["전체 강사", instructorCount ?? 0, "명", "#2B2F38", false],
    ["전체 강의", lectureCount ?? 0, "건", "#2B2F38", false],
    ["검토 대기", reviews.length, "건", "#B5560A", true],
    ["AI 처리중", processing.length, "건", "#4F6DDE", false],
  ] as const;

  return (
    <div className="grow bg-[#F6F7FB]">
      <AdminTopNav active="home" />
      <div className="max-w-[1280px] mx-auto px-5 sm:px-10 pt-8 pb-12">
        <h1 className="text-2xl font-extrabold mb-1">대시보드</h1>
        <p className="text-sm text-[#98A0B0] mb-6">강사들의 강의 제출·AI 처리 상태와 역량 통계를 한눈에 확인하세요. 상세 피드백은 <Link href="/admin/feedback" className="text-[#4F6DDE] font-bold">피드백 관리</Link>에서.</p>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
          {tiles.map(([label, n, unit, color, warn]) => (
            <Card key={label} className={`p-5 ${warn ? "bg-[#FFF8EC] border-[#FDE6C4]" : ""}`}>
              <div className={`text-[13px] mb-2 ${warn ? "text-[#B5560A] font-medium" : "text-[#98A0B0]"}`}>{label}</div>
              <div className="flex items-baseline gap-1.5"><span className="font-jua text-[32px] leading-none" style={{ color }}>{n}</span><span className="text-[13px] text-[#98A0B0]">{unit}</span></div>
            </Card>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-5 lg:gap-6 items-start">
          <Card className="p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-[17px] font-extrabold">검토 대기 리포트</h3>
              <span className="px-2.5 py-1 bg-[#FEF3E0] text-[#B5560A] rounded-full text-xs font-bold">{reviews.length}건 대기</span>
            </div>
            <div className="flex flex-col gap-2.5">
              {reviews.length === 0 && <p className="py-6 text-center text-sm text-[#98A0B0]">검토할 리포트가 없어요.</p>}
              {/* 대시보드는 '한눈에 보는' 자리 — 쌓여도 화면이 끝없이 길어지지 않게 상한을 둔다 */}
              {reviews.slice(0, REVIEW_PREVIEW).map((r) => r.lecture && (
                <div key={r.lecture.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-4 py-3.5 bg-[#F9FAFC] rounded-xl">
                  <div className="min-w-0">
                    <div className="text-sm font-bold mb-0.5">{r.lecture.title} <span className="font-normal text-[#98A0B0] text-[13px]">· {r.lecture.topic?.name ?? "-"}</span></div>
                    <div className="text-xs text-[#98A0B0]">{r.lecture.instructor?.name ?? "-"} · {AGE_LABEL[r.lecture.age_group] ?? r.lecture.age_group} · {r.lecture.lecture_date ?? ""}</div>
                  </div>
                  <Link href={`/admin/reviews/${r.lecture.id}`} className="shrink-0 text-center px-4 py-2.5 bg-[#4F6DDE] hover:bg-[#3A55C0] transition text-white rounded-[10px] text-[13px] font-bold">검토하기</Link>
                </div>
              ))}
              {reviews.length > REVIEW_PREVIEW && (
                <Link href="/admin/feedback" className="px-4 py-3 text-center text-[13px] font-bold text-[#4F6DDE] bg-[#F9FAFC] hover:bg-[#EEF1FB] transition rounded-xl">
                  나머지 {reviews.length - REVIEW_PREVIEW}건 더 보기 →
                </Link>
              )}
            </div>
          </Card>

          <Card className="p-5 sm:p-6">
            <h3 className="text-[17px] font-extrabold mb-4">AI 처리 현황 · 실패 재시도</h3>
            <div className="flex flex-col gap-3">
              {processing.length === 0 && <p className="py-4 text-center text-sm text-[#98A0B0]">처리중이거나 실패한 강의가 없어요.</p>}
              {processing.slice(0, PROC_PREVIEW).map((p) => {
                const ph = lecturePhase(jobsByLec.get(p.id) ?? [], p.status, null);
                return (
                  <div key={p.id} className="flex items-center justify-between gap-2 px-4 py-3 bg-[#F9FAFC] rounded-xl">
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold truncate">{p.title}</div>
                      <div className="text-[11px] text-[#98A0B0]">{p.instructor?.name ?? "-"}{ph.key === "failed" && ph.error ? " · " + ph.error : ""}</div>
                    </div>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className={`text-xs font-bold ${ph.key === "failed" ? "text-[#C0392B]" : "text-[#4F6DDE]"}`}>{ph.label}</span>
                      {ph.canRetry && <RetryButton lectureId={p.id} small />}
                    </span>
                  </div>
                );
              })}
              {processing.length > PROC_PREVIEW && (
                <p className="pt-1 text-center text-[12px] text-[#98A0B0]">외 {processing.length - PROC_PREVIEW}건 더 처리 중</p>
              )}
            </div>
          </Card>
        </div>

        <AdminStatsReal />
      </div>
    </div>
  );
}
