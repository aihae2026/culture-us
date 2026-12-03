import Link from "next/link";
import AdminTopNav from "@/components/AdminTopNav";
import { supabaseServer } from "@/lib/supabase/server";
import { aggregateStats, type ConfirmedEval, type EvalItem, type RubricInfo } from "@/lib/stats";

// 강사 관리 — 강사 한 명을 골라 그 사람의 리포트를 모아 본다.
//
// '계정관리'와 나눈 이유: 그쪽은 초대·정지·계획서 같은 **계정 일**을 하는 곳이고,
// 여기는 **강의 결과를 읽는** 곳이다. 하는 일이 다르면 화면도 나눠야 서로 방해하지 않는다.

export const dynamic = "force-dynamic";

const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white border border-[#EAECF2] rounded-[18px] ${className}`}>{children}</div>
);

type Prof = { id: string; name: string | null; suspended: boolean | null };
type EvalRow = { final: { items?: EvalItem[] } | null; lecture: { instructor_id: string } | null };

export default async function TeachersPage() {
  const supabase = await supabaseServer();

  const [{ data: profs }, { data: evalRows }, { data: rubric }, { data: lecRows }] = await Promise.all([
    supabase.from("profiles").select("id,name,suspended").eq("role", "instructor").order("name"),
    supabase.from("evaluations").select("final, lecture:lectures(instructor_id)").eq("status", "confirmed"),
    supabase.from("rubrics").select("content").eq("is_active", true).maybeSingle(),
    supabase.from("lectures").select("instructor_id"),
  ]);

  const rubricInfo: RubricInfo = new Map();
  for (const it of (((rubric?.content as { items?: { id: string; name?: string; domain?: string }[] } | null)?.items) ?? []))
    rubricInfo.set(it.id, { name: it.name ?? it.id, domain: it.domain ?? "" });

  const evals: ConfirmedEval[] = ((evalRows ?? []) as unknown as EvalRow[])
    .filter((r) => r.lecture)
    .map((r) => ({ items: (r.final?.items ?? []) as EvalItem[], instructorId: r.lecture!.instructor_id, instructorName: "" }));
  const stats = aggregateStats(evals, rubricInfo);
  const byId = new Map(stats.byInstructor.map((x) => [x.instructorId, x]));

  // 올린 강의 수(확정 전 포함) — '확정 리포트 0건'과 '아예 안 올림'은 다른 상황이다.
  const uploaded = new Map<string, number>();
  for (const r of ((lecRows ?? []) as { instructor_id: string }[]))
    uploaded.set(r.instructor_id, (uploaded.get(r.instructor_id) ?? 0) + 1);

  const rows = ((profs ?? []) as Prof[]).map((p) => {
    const s = byId.get(p.id);
    return {
      id: p.id, name: p.name || "(이름 없음)", suspended: !!p.suspended,
      reports: s?.reports ?? 0, avg: s?.avg ?? null, uploaded: uploaded.get(p.id) ?? 0,
    };
  }).sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1) || a.name.localeCompare(b.name));

  return (
    <div className="grow bg-[#FFF9F3]">
      <AdminTopNav active="teachers" />
      <div className="max-w-[1100px] mx-auto px-5 sm:px-10 pt-8 sm:pt-10 pb-12">
        <h1 className="text-[26px] font-extrabold mb-1.5">강사 관리</h1>
        <p className="text-[15px] text-[#8A817C] mb-6">강사를 누르면 그 강사의 리포트를 모아서 볼 수 있어요.</p>

        <Card className="p-5 sm:p-6">
          {rows.length === 0 ? (
            <p className="text-sm text-[#98A0B0]">등록된 강사가 없어요.</p>
          ) : (
            <>
              <div className="flex px-2 pb-2.5 text-xs text-[#98A0B0] font-medium border-b border-[#EAECF2]">
                <span className="flex-1">강사</span>
                <span className="w-[72px] text-right shrink-0">올린 강의</span>
                <span className="w-[72px] text-right shrink-0">리포트</span>
                <span className="w-[64px] text-right shrink-0">평균</span>
              </div>
              {rows.map((r) => (
                <Link key={r.id} href={`/admin/teachers/${r.id}`}
                  className="flex items-center px-2 py-3.5 border-b border-[#F1F2F6] last:border-0 hover:bg-[#FAFBFD] transition">
                  <span className="flex-1 flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 shrink-0 rounded-full bg-[#EEF1FB] flex items-center justify-center text-[11px] text-[#4F6DDE] font-bold">{r.name[0]}</span>
                    <span className="text-[14px] font-bold truncate">{r.name}</span>
                    {r.suspended && <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#FDE7E7] text-[#C0392B] text-[11px] font-bold">정지</span>}
                  </span>
                  <span className="w-[72px] text-right shrink-0 text-[13px] text-[#6B7280] tabular-nums">{r.uploaded}건</span>
                  <span className="w-[72px] text-right shrink-0 text-[13px] text-[#6B7280] tabular-nums">{r.reports}건</span>
                  <span className="w-[64px] text-right shrink-0 text-[14px] font-bold tabular-nums">
                    {r.avg ?? <span className="text-[#98A0B0] font-normal text-[13px]">–</span>}
                  </span>
                </Link>
              ))}
            </>
          )}
        </Card>

        <p className="mt-3 text-xs text-[#98A0B0]">
          평균은 <b>확정(공개)된 리포트</b>의 실제 점수만으로 냅니다. 확정 전 강의는 &lsquo;올린 강의&rsquo;에만 들어가요.
        </p>
      </div>
    </div>
  );
}
