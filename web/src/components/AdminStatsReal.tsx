import { supabaseServer } from "@/lib/supabase/server";
import { aggregateStats, type ConfirmedEval, type EvalItem, type RubricInfo } from "@/lib/stats";
import { GRADE_SCORE } from "@/lib/llm/openai";   // 등급 경계(우수 92 · 양호 78 · 보통 62 · 개선필요 45)

// T7-6 실제 통계: 확정(confirmed) 평가만 집계. 임의 점수 생성하지 않음(없으면 표시 안 함).
const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white border border-[#EAECF2] rounded-[18px] ${className}`}>{children}</div>
);
// 막대는 평균 점수(0~100)를 그대로 그린다 — 길이가 '점수'를 뜻하므로 항목끼리 바로 비교된다.
// 옆에 집계 건수(n)를 같이 적는다. 1건짜리 평균과 20건짜리 평균은 신뢰도가 다른데,
// 숫자만 크게 보여주면 그 차이가 숨는다.
const Bar = ({ label, avg, n, color, notes }: { label: string; avg: number; n: number; color: string; notes: string[] }) => (
  <div>
    <div className="flex justify-between items-baseline gap-2 text-[13px] mb-1.5">
      <span className="text-[#4A4F5A]">{label}</span>
      <span className="shrink-0 whitespace-nowrap">
        <b style={{ color }}>{avg.toFixed(1)}점</b>
        <span className="ml-1.5 text-[11px] text-[#98A0B0]">{n}건</span>
      </span>
    </div>
    <div className="h-[7px] bg-[#EEF0F5] rounded-full">
      <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, avg))}%`, background: color }} />
    </div>
    {/* 근거 — 숫자만으로는 무엇을 고쳐야 할지 알 수 없다. 강사 리포트에는 설명이 붙는데
        관리자 통계에는 없어서 '왜 이 점수인지'를 볼 수 없었다.
        기본은 접어 둔다. 6개 항목마다 문단이 펼쳐져 있으면 통계를 훑을 수 없다. */}
    {notes.length > 0 && (
      <details className="mt-1.5">
        <summary className="cursor-pointer list-none text-[11px] text-[#98A0B0] hover:text-[#4F6DDE]">근거 보기 ▾</summary>
        <ul className="mt-1.5 flex flex-col gap-1.5">
          {notes.map((t, i) => (
            <li key={i} className="text-[12px] leading-relaxed text-[#4A4F5A] bg-[#F6F8FB] rounded-lg px-2.5 py-2">{t}</li>
          ))}
        </ul>
      </details>
    )}
  </div>
);

type Row = { id: string; name: string; reports: number; avg: number | null; n: number; subs: (number | null)[] };

// 한 줄에 다 담는다: 이름 · 리포트 수 · 전체 평균(+막대) / 둘째 줄에 중영역 4개.
function InstructorRow({ r }: { r: Row }) {
  const SUBS = ["태도", "언어", "강의운영", "교수법"];
  const SUB_COLOR: Record<string, string> = { 태도: "#FF7A5C", 언어: "#17B26A", 강의운영: "#5B8DEF", 교수법: "#F79009" };
  return (
    <div className="py-3 border-b border-[#F1F2F6] last:border-0">
      <div className="flex items-center gap-2.5">
        <span className="w-7 h-7 shrink-0 rounded-full bg-[#EEF1FB] flex items-center justify-center text-[11px] text-[#4F6DDE] font-bold">{r.name?.[0] ?? "·"}</span>
        <span className="text-[14px] font-bold truncate">{r.name}</span>
        <span className="text-[12px] text-[#98A0B0] shrink-0">{r.reports}건</span>
        <span className="flex-1 min-w-[40px] h-[7px] bg-[#EEF0F5] rounded-full overflow-hidden">
          <span className="block h-full rounded-full bg-[#4F6DDE]" style={{ width: `${r.avg ?? 0}%` }} />
        </span>
        <b className="text-[14px] tabular-nums shrink-0 w-[42px] text-right">{r.avg ?? "–"}</b>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 pl-[38px] text-[11px] text-[#6B7280]">
        {SUBS.map((sub, i) => (
          <span key={sub} className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-[2px]" style={{ background: SUB_COLOR[sub] }} />
            {sub} <b className="tabular-nums text-[#4A4F5A]">{r.subs[i] ?? "–"}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

// 처음에 보여줄 강사 수. 나머지는 접어 둔다(강사가 늘어도 대시보드가 길어지지 않게).
const PREVIEW = 8;

export default async function AdminStatsReal() {
  const supabase = await supabaseServer();
  const [{ data: evalRows }, { data: rubric }] = await Promise.all([
    supabase.from("evaluations")
      .select("final, lecture:lectures(instructor_id, instructor:profiles(name))")
      .eq("status", "confirmed"),
    supabase.from("rubrics").select("content").eq("is_active", true).maybeSingle(),
  ]);

  const rubricInfo: RubricInfo = new Map();
  const items = ((rubric?.content as { items?: { id: string; name?: string; domain?: string; sub?: string }[] } | null)?.items) ?? [];
  const idToSub = new Map<string, string>();
  for (const it of items) { rubricInfo.set(it.id, { name: it.name ?? it.id, domain: it.domain ?? "" }); idToSub.set(it.id, it.sub ?? ""); }

  const evals: ConfirmedEval[] = ((evalRows ?? []) as unknown as { final: { items?: EvalItem[] } | null; lecture: { instructor_id: string; instructor: { name: string } | null } | null }[])
    .filter((r) => r.lecture)
    .map((r) => ({
      items: (r.final?.items ?? []) as EvalItem[],
      instructorId: r.lecture!.instructor_id,
      instructorName: r.lecture!.instructor?.name ?? "-",
    }));

  const s = aggregateStats(evals, rubricInfo);

  // 강사별 평가항목(중영역) 평균 — 실제 점수만.
  const SUBS = ["태도", "언어", "강의운영", "교수법"];
  const SUB_COLOR: Record<string, string> = { 태도: "#FF7A5C", 언어: "#17B26A", 강의운영: "#5B8DEF", 교수법: "#F79009" };
  const perInst = new Map<string, { name: string; subs: Record<string, number[]> }>();
  for (const ev of evals) {
    const cur = perInst.get(ev.instructorId) ?? { name: ev.instructorName, subs: {} };
    for (const it of ev.items) {
      if (it.status === "evaluated" && typeof it.score === "number") {
        const sub = idToSub.get(it.id);
        if (sub && SUBS.includes(sub)) (cur.subs[sub] ??= []).push(it.score);
      }
    }
    perInst.set(ev.instructorId, cur);
  }
  const subsById = new Map([...perInst.entries()].map(([id, v]) => [id,
    SUBS.map((sub) => { const a = v.subs[sub]; return a && a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null; }),
  ] as const));

  // 두 집계를 강사 기준으로 합친다(평균 높은 순은 aggregateStats가 이미 정렬해 둔 순서).
  // 개선점 목록이 전부 '양호'(78) 이상인가 — 그렇다면 '못한다'는 뜻이 아님을 화면에서 밝힌다.
  const allFine = s.improvements.length > 0 && s.improvements.every((x) => x.avg >= GRADE_SCORE.양호);

  const rows: Row[] = s.byInstructor.map((it) => ({
    id: it.instructorId, name: it.name, reports: it.reports, avg: it.avg, n: it.n,
    subs: subsById.get(it.instructorId) ?? [null, null, null, null],
  }));

  return (
    <div className="mt-6">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-[19px] font-extrabold">강사 역량 통계</h2>
        <span className="text-[13px] text-[#98A0B0]">확정 리포트 {s.reports}건 기준 · 평균 점수(0~100)</span>
      </div>

      {s.reports === 0 ? (
        <Card className="p-6"><p className="text-sm text-[#98A0B0]">아직 확정된 리포트가 없어 통계가 없어요. 검토·확정이 쌓이면 실제 결과로 채워집니다.</p></Card>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 lg:gap-6 mb-6">
            <Card className="p-6">
              <div className="text-[15px] font-extrabold text-[#12915A] mb-4">주요 강점 <span className="text-xs text-[#98A0B0] font-normal">· 평균 점수가 높은 항목</span></div>
              <div className="flex flex-col gap-3.5">
                {s.strengths.length === 0 && <p className="text-sm text-[#98A0B0]">집계할 점수가 아직 없어요.</p>}
                {s.strengths.map((x) => <Bar key={x.name} label={x.name} avg={x.avg} n={x.n} notes={x.notes} color="#17B26A" />)}
              </div>
            </Card>
            <Card className="p-6">
              <div className="text-[15px] font-extrabold text-[#B5560A] mb-1">주요 개선점 <span className="text-xs text-[#98A0B0] font-normal">· 평균 점수가 낮은 항목</span></div>
              {/* 이 목록은 '낮은 순'일 뿐, 점수가 실제로 낮다는 뜻은 아니다.
                  등급 기준은 우수 92 · 양호 78 · 보통 62 · 개선필요 45 이므로,
                  78점 이상만 있는데 '개선점'이라고만 적어 두면 관리자가 '이걸 못한다'로 읽는다.
                  그래서 목록이 전부 양호 이상일 때는 그 사실을 먼저 알린다. */}
              {allFine && (
                <p className="text-[12px] text-[#6B7280] bg-[#F6F8FB] rounded-lg px-3 py-2 mb-3 leading-relaxed">
                  아래 항목도 <b>모두 &lsquo;양호&rsquo;(78점) 이상</b>이에요. 못하는 항목이 아니라 <b>상대적으로 낮은 순서</b>입니다.
                </p>
              )}
              <div className="flex flex-col gap-3.5">
                {s.improvements.length === 0 && <p className="text-sm text-[#98A0B0]">집계할 점수가 아직 없어요.</p>}
                {s.improvements.map((x) => <Bar key={x.name} label={x.name} avg={x.avg} n={x.n} notes={x.notes} color="#F79009" />)}
              </div>
            </Card>
          </div>

          {/* 강사별 현황 — 강사 한 명당 두 줄.
              예전에는 '강사별 평가항목'(이름 + 막대 4줄)과 '강사별 누적'(표 1줄)이 따로 있어
              강사 한 명이 여섯 줄을 차지했다. 강사가 29명이 되면 대시보드가 끝없이 길어진다.
              두 카드를 합치되 **확정 리포트 건수는 남겼다** — 2건짜리 84점과 20건짜리 84점은
              신뢰도가 다른데, 누적 표를 그냥 지우면 그 구분이 사라진다. */}
          <Card className="p-5 sm:p-6 mb-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-1">
              <h3 className="text-[17px] font-extrabold">강사별 현황 (확정 리포트만)</h3>
              <span className="text-[13px] text-[#98A0B0]">평균 점수 높은 순</span>
            </div>
            <p className="text-[13px] text-[#98A0B0] mb-4">실제 평가된 점수만 집계(0~100). 점수가 없는 항목은 – 로 둡니다.</p>
            <div className="flex gap-3 mb-4 flex-wrap">
              {SUBS.map((s2) => <span key={s2} className="flex items-center gap-1.5 text-xs text-[#6B7280]"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: SUB_COLOR[s2] }} />{s2}</span>)}
            </div>

            {rows.length === 0 && <p className="text-sm text-[#98A0B0]">확정된 리포트가 있는 강사가 아직 없어요.</p>}
            <div className="flex flex-col">
              {rows.slice(0, PREVIEW).map((r) => <InstructorRow key={r.id} r={r} />)}
            </div>

            {rows.length > PREVIEW && (
              <details className="mt-1 group">
                <summary className="cursor-pointer list-none py-3 text-[13px] font-bold text-[#4F6DDE] hover:underline">
                  나머지 {rows.length - PREVIEW}명 보기 ▾
                </summary>
                <div className="flex flex-col">
                  {rows.slice(PREVIEW).map((r) => <InstructorRow key={r.id} r={r} />)}
                </div>
              </details>
            )}
          </Card>
          {s.overallAvg !== null && (
            <p className="mt-3 text-xs text-[#98A0B0]">전체 평균 {s.overallAvg}점 (평가된 항목 {s.overallN}개 기준). 점수 규약이 없는 항목은 집계에서 제외됩니다.</p>
          )}
        </>
      )}
    </div>
  );
}
