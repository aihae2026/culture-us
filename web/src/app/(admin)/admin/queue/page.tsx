import Link from "next/link";
import AdminTopNav from "@/components/AdminTopNav";
import KickButton from "@/components/KickButton";
import { supabaseServer } from "@/lib/supabase/server";
import {
  queueHealth, sortForDisplay, VERDICT_LABEL, STAGE_LABEL, JOB_STATUS_LABEL,
  type QueueJob, type Stage, type JobStatus,
} from "@/lib/queuehealth";

// 처리 현황 — GitHub 로그를 열지 않고도 "지금 무슨 일이 일어나는지" 보는 화면.
//
// 왜 만들었나: 지난번 GitHub 장애 때 아무것도 확인할 수 없었다. 필요한 정보는 jobs 테이블에
// 이미 다 있었는데 보여주는 곳이 없었을 뿐이다. 이 화면이 있으면 GitHub이 멈춰도 상태가 보인다.

export const dynamic = "force-dynamic";   // 항상 현재 상태를 보여준다(캐시 금지)

type Row = QueueJob & {
  lecture_id: string;
  updated_at: string | null;
  lecture: { title: string | null; instructor: { name: string | null } | null } | null;
};

const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white border border-[#EAECF2] rounded-[18px] ${className}`}>{children}</div>
);

const VERDICT_STYLE: Record<string, string> = {
  idle: "bg-[#EFF7F0] text-[#2F7D45] border-[#CDE7D4]",
  working: "bg-[#EEF3FF] text-[#2B5BD7] border-[#CFDDFB]",
  late: "bg-[#FFF6E6] text-[#9A6A00] border-[#F2DFB5]",
  stuck: "bg-[#FFF0EC] text-[#B9431F] border-[#F5D2C7]",
  failing: "bg-[#FFF0F0] text-[#C22B2B] border-[#F5CACA]",
};

const STATUS_STYLE: Record<JobStatus, string> = {
  queued: "bg-[#F3F5F9] text-[#67707F]",
  running: "bg-[#EEF3FF] text-[#2B5BD7]",
  succeeded: "bg-[#EFF7F0] text-[#2F7D45]",
  failed: "bg-[#FFF0F0] text-[#C22B2B]",
  canceled: "bg-[#F3F5F9] text-[#98A0B0]",
};

function whenText(iso: string | null | undefined): string {
  if (!iso) return "-";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "-";
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

export default async function AdminQueue() {
  const supabase = await supabaseServer();

  const { data, error } = await supabase
    .from("jobs")
    .select("lecture_id,stage,status,attempts,last_error,created_at,updated_at, lecture:lectures(title, instructor:profiles(name))")
    .order("created_at", { ascending: false })
    .limit(200);

  const rows = (data ?? []) as unknown as Row[];
  // 끝난 작업은 판정에서 빼지 않는다 — queueHealth가 미완료만 골라 본다.
  const health = queueHealth(rows);
  const pending = rows.filter((r) => r.status !== "succeeded");
  const recentDone = rows.filter((r) => r.status === "succeeded").slice(0, 8);

  return (
    <div className="grow bg-[#FFF9F3]">
      <AdminTopNav active="queue" />
      <div className="max-w-[1100px] mx-auto px-5 sm:px-10 pt-8 sm:pt-10 pb-12">
        <h1 className="text-[26px] font-extrabold mb-1.5">처리 현황</h1>
        <p className="text-[15px] text-[#8A817C] mb-6">
          강의가 전사·채점되는 과정을 여기서 볼 수 있어요. GitHub 화면을 열 필요가 없어요.
        </p>

        {error && (
          <Card className="p-5 mb-5 border-[#F5CACA] bg-[#FFF0F0]">
            <p className="text-[15px] text-[#C22B2B] font-bold">현황을 불러오지 못했어요.</p>
            <p className="text-[13px] text-[#8A817C] mt-1">{error.message}</p>
          </Card>
        )}

        {/* 판정 — 숫자보다 먼저, 사람 말로 */}
        <Card className={`p-5 sm:p-6 mb-5 border ${VERDICT_STYLE[health.verdict] ?? ""}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-[17px] font-extrabold">{VERDICT_LABEL[health.verdict]}</span>
            <span className="text-[15px]">{health.message}</span>
          </div>
          <div className="flex flex-wrap gap-4 mt-4 text-[14px]">
            <span>대기 <b className="text-[16px]">{health.queued}</b></span>
            <span>진행 중 <b className="text-[16px]">{health.running}</b></span>
            <span>실패 <b className="text-[16px]">{health.failed}</b></span>
            {health.oldestWaitMin !== null && (
              <span className="text-[#67707F]">가장 오래 기다린 작업 {health.oldestWaitMin}분</span>
            )}
          </div>
          <div className="mt-4">
            <KickButton />
          </div>
        </Card>

        {/* 처리 중·대기·실패 */}
        <Card className="p-5 sm:p-6 mb-5">
          <h2 className="text-[17px] font-extrabold mb-3">아직 끝나지 않은 작업</h2>
          {pending.length === 0 ? (
            <p className="text-[15px] text-[#8A817C]">없어요. 모두 처리됐습니다.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[14px] min-w-[620px]">
                <thead>
                  <tr className="text-left text-[#98A0B0] border-b border-[#EAECF2]">
                    <th className="py-2 pr-3 font-semibold">강의</th>
                    <th className="py-2 pr-3 font-semibold">단계</th>
                    <th className="py-2 pr-3 font-semibold">상태</th>
                    <th className="py-2 pr-3 font-semibold">등록</th>
                    <th className="py-2 font-semibold">원인</th>
                  </tr>
                </thead>
                <tbody>
                  {sortForDisplay(pending).map((r, i) => (
                    <tr key={`${r.lecture_id}-${r.stage}-${i}`} className="border-b border-[#F3F5F9] align-top">
                      <td className="py-2.5 pr-3">
                        <Link href={`/admin/reviews/${r.lecture_id}`} className="font-semibold text-[#2B2F38] hover:underline">
                          {r.lecture?.title ?? "(제목 없음)"}
                        </Link>
                        <div className="text-[12px] text-[#98A0B0]">{r.lecture?.instructor?.name ?? "-"}</div>
                      </td>
                      <td className="py-2.5 pr-3">{STAGE_LABEL[r.stage as Stage] ?? r.stage}</td>
                      <td className="py-2.5 pr-3">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[12px] font-bold ${STATUS_STYLE[r.status]}`}>
                          {JOB_STATUS_LABEL[r.status]}
                        </span>
                        {(r.attempts ?? 0) > 1 && (
                          <span className="ml-1.5 text-[12px] text-[#98A0B0]">{r.attempts}번째</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-[#67707F]">{whenText(r.created_at)}</td>
                      <td className="py-2.5 text-[#C22B2B] break-words max-w-[280px]">{r.last_error ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* 최근 완료 — '진짜로 돌고 있다'는 증거 */}
        <Card className="p-5 sm:p-6">
          <h2 className="text-[17px] font-extrabold mb-3">최근 처리된 작업</h2>
          {recentDone.length === 0 ? (
            <p className="text-[15px] text-[#8A817C]">아직 없어요.</p>
          ) : (
            <ul className="text-[14px]">
              {recentDone.map((r, i) => (
                <li key={`${r.lecture_id}-${r.stage}-${i}`} className="py-2 border-b border-[#F3F5F9] last:border-0 flex flex-wrap gap-x-3 gap-y-1">
                  <span className="font-semibold">{r.lecture?.title ?? "(제목 없음)"}</span>
                  <span className="text-[#67707F]">{STAGE_LABEL[r.stage as Stage] ?? r.stage}</span>
                  <span className="text-[#98A0B0] ml-auto">{whenText(r.updated_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
