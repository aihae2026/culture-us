import Link from "next/link";
import AdminTopNav from "@/components/AdminTopNav";
import { supabaseServer } from "@/lib/supabase/server";
import { AGE_LABEL } from "@/lib/mock";

type Topic = { name: string } | null;
type Prof = { name: string } | null;
type Row = { status: string; lecture: { id: string; title: string; age_group: string; lecture_date: string | null; topic: Topic; instructor: Prof } | null };

export default async function ReviewListPage() {
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("evaluations")
    .select("status, lecture:lectures(id,title,age_group,lecture_date, topic:topics(name), instructor:profiles(name))")
    .in("status", ["ai_draft", "in_review"]);
  const rows = (data ?? []) as unknown as Row[];

  return (
    <div className="grow bg-[#F6F7FB]">
      <AdminTopNav active="feedback" />
      <div className="max-w-[980px] mx-auto px-5 sm:px-10 pt-8 pb-12">
        <div className="flex items-center justify-between mb-2">
          <h1 className="text-2xl font-extrabold">피드백 검토</h1>
          <span className="px-3 py-1.5 bg-[#FEF3E0] text-[#B5560A] rounded-full text-[13px] font-bold">{rows.length}건 검토 대기</span>
        </div>
        <p className="text-sm text-[#98A0B0] mb-6">AI가 작성한 초안을 검토·수정한 뒤 확정하면 강사에게 공개됩니다.</p>

        <div className="bg-white border border-[#EAECF2] rounded-[18px] p-6">
          {rows.length === 0 && <p className="py-10 text-center text-sm text-[#98A0B0]">검토할 강의가 없어요.</p>}
          {rows.map((r) => r.lecture && (
            <div key={r.lecture.id} className="flex items-center gap-3 px-3 py-3.5 border-b border-[#F1F2F6]">
              <div className="flex-1">
                <div className="text-sm font-bold mb-0.5">{r.lecture.title} <span className="font-normal text-[#98A0B0] text-[13px]">· {r.lecture.topic?.name ?? "-"}</span></div>
                <div className="text-xs text-[#98A0B0]">{r.lecture.instructor?.name ?? "-"} · {AGE_LABEL[r.lecture.age_group] ?? r.lecture.age_group} · {r.lecture.lecture_date ?? ""}</div>
              </div>
              <span className="px-2.5 py-1 bg-[#FEF3E0] text-[#B5560A] rounded-full text-xs font-bold">{r.status === "in_review" ? "검토중" : "AI 초안"}</span>
              <Link href={`/admin/reviews/${r.lecture.id}`} className="px-4 py-2.5 bg-[#4F6DDE] hover:bg-[#3A55C0] transition text-white rounded-[10px] text-[13px] font-bold">검토하기</Link>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
