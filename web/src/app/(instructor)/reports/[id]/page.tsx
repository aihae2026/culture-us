import Link from "next/link";
import TopNav from "@/components/TopNav";
import { supabaseServer } from "@/lib/supabase/server";
import { buildReportData } from "@/lib/reportdata";
import ReportView from "./ReportView";

function Notice({ icon, title, desc }: { icon: string; title: string; desc: string }) {
  return (
    <div className="grow bg-[#FFF9F3]">
      <TopNav active="reports" />
      <div className="max-w-[720px] mx-auto px-5 sm:px-10 pt-24 text-center">
        <div className="text-5xl mb-4">{icon}</div>
        <h1 className="text-xl font-extrabold mb-2">{title}</h1>
        <p className="text-[#8A817C] mb-6">{desc}</p>
        <Link href="/dashboard" className="inline-block px-5 py-3 bg-[#FF7A5C] text-white rounded-xl text-sm font-bold">대시보드로 돌아가기</Link>
      </div>
    </div>
  );
}

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return <Notice icon="🔒" title="로그인이 필요해요" desc="다시 로그인해 주세요." />;

  // 강사에게는 확정(공개)된 것만. 데이터 조립은 관리자 미리보기와 같은 함수를 쓴다.
  const r = await buildReportData(supabase as never, id, "published");
  if (!r.ok) {
    if (r.kind === "not_found") return <Notice icon="🔎" title="강의를 찾을 수 없어요" desc="없는 강의이거나 접근 권한이 없어요." />;
    if (r.kind === "not_ready") return <Notice icon="🕓" title="관리자 검토중이에요" desc="확정된 리포트가 준비되면 여기에서 볼 수 있어요." />;
    return <Notice icon="⚠️" title="리포트를 불러오지 못했어요" desc="잠시 후 다시 시도해 주세요." />;
  }
  return <ReportView data={r.data} />;
}
