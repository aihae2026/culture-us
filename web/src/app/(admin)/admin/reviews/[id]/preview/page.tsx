import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import { buildReportData } from "@/lib/reportdata";
import ReportView from "@/app/(instructor)/reports/[id]/ReportView";

// 강사 화면 미리보기 — 관리자가 '내가 고친 것이 강사에게 어떻게 보이는지'를 확인한다.
//
// 검토 화면은 항목을 하나씩 편집하는 화면이라 강사가 보는 모습과 전혀 다르다.
// 그래서 관리자는 지금까지 공개 버튼을 누르기 전에 결과를 볼 방법이 없었다.
//
// 데이터는 강사 리포트와 **같은 함수**로 만든다(베껴 쓰면 한쪽만 고쳐졌을 때
// 미리보기와 실제가 달라져 의미가 없어진다). 다른 점은 '아직 공개 전 작업본을 쓴다'는 것뿐이다.

export const dynamic = "force-dynamic";

function Notice({ id, title, desc }: { id: string; title: string; desc: string }) {
  return (
    <div className="grow bg-[#FFF9F3] pt-24 text-center px-5">
      <h1 className="text-xl font-extrabold mb-2">{title}</h1>
      <p className="text-[#8A817C] mb-6">{desc}</p>
      <Link href={`/admin/reviews/${id}`} className="inline-block px-5 py-3 bg-[#2B2F38] text-white rounded-xl text-sm font-bold">검토 화면으로</Link>
    </div>
  );
}

export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return <Notice id={id} title="로그인이 필요해요" desc="다시 로그인해 주세요." />;
  // 관리자만. RLS가 이미 막지만, 화면에서도 명시적으로 확인한다.
  const { data: prof } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (prof?.role !== "admin") return <Notice id={id} title="관리자만 볼 수 있어요" desc="이 화면은 관리자 전용이에요." />;

  const r = await buildReportData(supabase as never, id, "draft");
  if (!r.ok) {
    return <Notice id={id} title="미리보기를 만들 수 없어요"
      desc={r.kind === "not_ready" ? "아직 AI 채점 결과가 없어요." : "강의를 찾을 수 없거나 불러오지 못했어요."} />;
  }

  return (
    <div>
      {/* 실제 강사 화면과 헷갈리지 않게 띠를 고정해 둔다. 미리보기인 줄 모르고
          '이미 공개됐다'고 오해하면 공개 버튼을 안 누르게 된다. */}
      <div className="sticky top-0 z-50 bg-[#2B2F38] text-white px-5 sm:px-10 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <b>강사 화면 미리보기</b>
        <span className="text-[#C9CEDA]">지금 저장된 내용 기준이에요. 공개 전이면 강사에게는 아직 보이지 않아요.</span>
        <Link href={`/admin/reviews/${id}`} className="ml-auto underline font-bold shrink-0">검토 화면으로 돌아가기</Link>
      </div>
      <ReportView data={r.data} />
    </div>
  );
}
