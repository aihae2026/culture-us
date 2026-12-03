"use client";
import { useRef } from "react";
import { waitLabel, countLabel } from "@/lib/metriclabel";
import TopNav from "@/components/TopNav";
import AudioPlayer, { type AudioHandle } from "@/components/AudioPlayer";
import FeedbackPanel from "@/components/FeedbackPanel";
import { avgScore, pickStrengths, pickImprovements, bySubArea, type MergedItem } from "@/lib/rubric";

export type ReportData = {
  lectureId: string;
  title: string; dateLabel: string; ageLabel: string; topic: string; durationLabel: string;
  audioUrl: string | null;
  audioPurged: boolean;   // 보유기간이 지나 원본을 파기했는가
  transcript: { t: string; sec: number; text: string; foreign: boolean }[];
  hasMetrics: boolean;
  // 계산할 수 없었던 값은 null 로 온다(분석 자체가 없으면 hasMetrics=false).
  metrics: { wpm?: number | null; speechRatio?: number | null; questions?: number | null; engagement?: number | null;
             waitAvgSec?: number | null; waitEnough?: number | null; questionWaits?: number | null };
  items: MergedItem[];
  overall: { summary: string; score?: number | null };
};

const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white border border-[#F1E7DD] rounded-[20px] ${className}`}>{children}</div>
);
const Check = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#17B26A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>;

export default function ReportView({ data }: { data: ReportData }) {
  const playerRef = useRef<AudioHandle>(null);
  const seek = (sec: number) => playerRef.current?.seek(sec);

  const overallScore = data.overall.score ?? avgScore(data.items);
  const strengths = pickStrengths(data.items, 4);
  const improvements = pickImprovements(data.items, 4);
  const subs = bySubArea(data.items);

  return (
    <div className="grow bg-[#FFF9F3]">
      <TopNav active="reports" />
      <div className="max-w-[1280px] mx-auto px-5 sm:px-10 pt-8 pb-12">
        <div className="flex items-start justify-between gap-6 mb-6">
          <div>
            <h1 className="text-[28px] font-extrabold mb-3 tracking-tight">{data.title}</h1>
            <div className="flex flex-wrap gap-2">
              <span className="px-3 py-1.5 bg-white border border-[#F1E7DD] rounded-full text-[13px] text-[#6B615B]">📅 {data.dateLabel}</span>
              <span className="px-3 py-1.5 bg-[#EAF2FF] rounded-full text-[13px] text-[#3E6FD1] font-medium">{data.ageLabel}</span>
              <span className="px-3 py-1.5 bg-[#FFECE6] rounded-full text-[13px] text-[#F2603F] font-medium">주제 · {data.topic}</span>
              <span className="px-3 py-1.5 bg-white border border-[#F1E7DD] rounded-full text-[13px] text-[#6B615B]">⏱ {data.durationLabel}</span>
            </div>
          </div>
          <span className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 bg-[#E9F9F1] rounded-full text-sm text-[#12915A] font-bold"><Check /> 관리자 확정 완료</span>
        </div>

        {/* AI 사용 고지 — 결과물 자체에 표시한다.
            동의 화면과 처리 상태('AI 처리중')로도 알 수는 있지만, 읽는 사람이 '이 글을 누가 썼는지'를
            결과 바로 옆에서 알 수 있어야 한다. 문의처를 함께 두어 틀린 내용을 신고할 길도 만든다. */}
        <div className="flex items-start gap-2.5 px-4 py-3 mb-6 bg-white border border-[#F1E7DD] rounded-[14px]">
          <span className="shrink-0 text-[15px] leading-[1.5]" aria-hidden="true">🤖</span>
          <p className="m-0 text-[13px] leading-relaxed text-[#6B615B]">
            이 리포트는 <b>AI가 강의 녹음을 분석해 초안을 작성</b>하고, <b>담당자가 확인·수정한 뒤 공개</b>한 것입니다.
            AI의 판단이 늘 정확하지는 않아요. 사실과 다른 내용이 있으면 담당자에게 알려 주시면 바로잡습니다.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1.7fr_1fr] gap-6 items-start">
          {/* LEFT */}
          <div className="flex flex-col gap-6">
            {/* ① 종합 평가 (강점+개선점) */}
            <div className="p-[26px] rounded-[20px] text-white" style={{ background: "linear-gradient(135deg, #FF7A5C, #FF9776)" }}>
              <div className="flex items-center justify-between mb-3">
                <div className="text-sm font-extrabold opacity-95">종합 평가</div>
                {overallScore !== null && <div className="font-jua text-[34px] leading-none">{overallScore}<span className="text-base font-sans opacity-90">점</span></div>}
              </div>
              {data.overall.summary && <p className="m-0 text-[15px] leading-[1.75] font-medium">{data.overall.summary}</p>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                <div className="p-4 rounded-[14px]" style={{ background: "rgba(255,255,255,0.18)" }}>
                  <div className="text-[13px] font-extrabold mb-2">잘한 점</div>
                  <ul className="m-0 pl-0 list-none flex flex-col gap-1.5">
                    {strengths.length === 0 && <li className="text-[13px] opacity-90">-</li>}
                    {strengths.map((s, i) => <li key={i} className="text-[13px] leading-relaxed flex gap-1.5"><span>✓</span><span>{s.text || s.name}</span></li>)}
                  </ul>
                </div>
                <div className="p-4 rounded-[14px]" style={{ background: "rgba(255,255,255,0.18)" }}>
                  <div className="text-[13px] font-extrabold mb-2">고칠 점</div>
                  <ul className="m-0 pl-0 list-none flex flex-col gap-1.5">
                    {improvements.length === 0 && <li className="text-[13px] opacity-90">-</li>}
                    {improvements.map((s, i) => <li key={i} className="text-[13px] leading-relaxed flex gap-1.5"><span>›</span><span>{s.text || s.name}</span></li>)}
                  </ul>
                </div>
              </div>
            </div>

            {/* ② 중영역별 간단 요약 */}
            <Card className="p-6">
              <h3 className="text-[18px] font-extrabold mb-1">영역별 평가</h3>
              <p className="text-[13px] text-[#A69C95] mb-4">교사역량·수업역량을 세부 영역으로 나눈 결과예요.</p>
              <div className="flex flex-col gap-3">
                {subs.map((g) => (
                  <SubCard key={g.domain + g.sub} g={g} />
                ))}
              </div>
            </Card>

            {/* ③ 녹음 + 전사 */}
            <Card className="p-6">
              {/* 재생기가 그냥 없으면 '고장'처럼 보인다. 기간이 지나 파기한 것이라면 그렇게 말해 준다. */}
              {data.audioPurged ? (
                <div className="mb-5 px-4 py-3 rounded-[14px] bg-[#FBF3EC] border border-[#F1E7DD] text-[13px] leading-relaxed text-[#6B615B]">
                  🗂️ 보관 기간(업로드 후 1년)이 지나 <b>녹음 원본은 파기</b>했어요. 아래 전사와 리포트는 그대로 보실 수 있어요.
                </div>
              ) : (
                <div className="mb-5"><AudioPlayer ref={playerRef} src={data.audioUrl} /></div>
              )}
              <h3 className="text-base font-bold mb-3.5">강의 전사 <span className="text-[#A69C95] font-normal text-[13px]">· 타임스탬프를 누르면 그 위치가 재생돼요</span></h3>
              <div className="flex flex-col gap-3 max-h-[280px] overflow-y-auto pr-1">
                {data.transcript.map((seg, i) => (
                  <div key={i} className="flex gap-3">
                    <button onClick={() => seek(seg.sec)} className="shrink-0 h-fit px-2.5 py-[3px] bg-[#FFECE6] text-[#F2603F] rounded-lg text-xs font-bold tabular-nums hover:bg-[#FFD9CF] transition">{seg.t}</button>
                    <p className="m-0 text-sm leading-[1.7] text-[#4A413B]">{seg.text} {seg.foreign && <span className="text-xs text-[#8A817C]">(원어)</span>}</p>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* RIGHT */}
          <div className="flex flex-col gap-5">
            <Card className="p-6">
              <h3 className="text-base font-extrabold mb-[18px]">한눈에 보는 지표</h3>
              {!data.hasMetrics && <p className="text-[13px] text-[#A69C95] mb-3">아직 분석 전이라 지표가 <b>미계산</b> 상태예요.</p>}
              <Meter label="발화 속도" value={mv(data.metrics.wpm, data.hasMetrics) === null ? 0 : Math.min(100, (data.metrics.wpm ?? 0) / 2)} display={fmtMetric(data.metrics.wpm, data.hasMetrics, " WPM")} color="#17B26A" />
              <div className="h-3" />
              <Meter label="발화 비율" value={mv(data.metrics.speechRatio, data.hasMetrics) ?? 0} display={fmtMetric(data.metrics.speechRatio, data.hasMetrics, "%")} color="#FF7A5C" />
              <div className="h-3" />
              {/* 질문 뒤 대기 — '생각할 시간을 주는가'. 예전에는 강의 전체의 '침묵 비율'을 보여 줬는데,
                  교실 소음 때문에 실측에서 21분 강의가 0.2%로 나왔다(거의 늘 0에 가깝다).
                  루브릭이 실제로 묻는 것도 전체 침묵이 아니라 '질문한 뒤에 기다려 주는가'였다.
                  막대는 5초를 가득 찬 것으로 본다 — 그 이상 기다리는 건 드물고, 더 길수록 좋기만 한 값도 아니다. */}
              <Meter label="질문 후 대기" value={Math.min(100, ((data.metrics.waitAvgSec ?? 0) / 5) * 100)}
                display={waitLabel(data.metrics, data.hasMetrics).text}
                muted={!waitLabel(data.metrics, data.hasMetrics).ok} color="#5B8DEF" />
              {data.metrics.questionWaits ? (
                <p className="mt-1.5 mb-0 text-[12px] text-[#A69C95]">
                  질문 {data.metrics.questionWaits}번 중 <b className="text-[#6B615B]">{data.metrics.waitEnough ?? 0}번</b>은 3초 이상 기다렸어요.
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-3 mt-4">
                <Tile n={countLabel(data.metrics.questions, data.hasMetrics).text} label="질문 횟수" />
                <Tile n={countLabel(data.metrics.engagement, data.hasMetrics).text} label="참여 유도" />
              </div>
            </Card>
            <Card className="p-6">
              <h3 className="text-base font-extrabold mb-1.5">소통하기</h3>
              <p className="text-[13px] text-[#A69C95] mb-4 leading-relaxed">전사 오류나 피드백 의견이 있으면 알려주세요. 관리자가 답변하면 여기서 확인할 수 있어요.</p>
              <FeedbackPanel lectureId={data.lectureId} isAdmin={false} />
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

function SubCard({ g }: { g: { domain: string; sub: string; items: MergedItem[]; avg: number | null } }) {
  const evald = g.items.filter((i) => i.result.status === "evaluated");
  const top = [...evald].sort((a, b) => (b.result.score ?? 0) - (a.result.score ?? 0))[0];
  const low = [...evald]
    .filter((i) => i.result.grade === "개선필요" || i.result.grade === "보통")
    .sort((a, b) => (a.result.score ?? 0) - (b.result.score ?? 0))[0];
  const strength = top ? (top.result.summary || top.name) : "";
  // 평가된 항목이 있을 때만 '잘하고 있어요'. 하나도 평가 안 됐으면 거짓 칭찬 대신 정직하게 표기.
  const improvement = low ? (low.result.feedback || low.result.summary || low.name)
    : (evald.length ? "이 영역은 전반적으로 잘하고 있어요." : "아직 평가된 항목이 없어요.");

  return (
    <div className="border border-[#F1E7DD] rounded-xl p-4">
      <div className="flex items-center gap-3 mb-3">
        <div className="flex-1">
          <div className="text-[11px] text-[#A69C95] font-medium">{g.domain}</div>
          <div className="text-[15px] font-bold text-[#3D342F]">{g.sub}</div>
        </div>
        {g.avg !== null
          ? <span className="font-jua text-2xl text-[#FF7A5C]">{g.avg}<span className="text-xs text-[#A69C95] font-sans">점</span></span>
          : <span className="text-xs text-[#A69C95]">평가 진행중</span>}
      </div>
      <div className="flex flex-col gap-1.5">
        {strength && (
          <div className="flex gap-2 text-[13px] leading-relaxed">
            <span className="shrink-0 text-[#12915A] font-bold">잘한 점</span>
            <span className="text-[#4A413B]">{strength}</span>
          </div>
        )}
        <div className="flex gap-2 text-[13px] leading-relaxed">
          <span className="shrink-0 text-[#B5560A] font-bold">개선점</span>
          <span className="text-[#4A413B]">{improvement}</span>
        </div>
      </div>
    </div>
  );
}

// 미계산(분석 전/값 없음) vs 실제 값 구분
//
// ⚠️ null 과 undefined 를 모두 '값 없음'으로 봐야 한다.
//    지표는 DB의 JSON에서 오는데, 계산할 수 없었던 값은 **null 로 저장**된다(0으로 숨기지 않는 정책).
//    전에는 undefined 만 걸러서, 침묵 비율처럼 null 인 값이 화면에 "null%" 로 찍혔다.
//    관리자 검수 화면은 `v == null` 로 보고 있어 '미계산'이 떴고, 강사 화면만 어긋나 있었다.
function mv(v: number | null | undefined, has: boolean): number | null {
  return !has || v == null ? null : v;
}
function fmtMetric(v: number | null | undefined, has: boolean, unit = ""): string {
  return !has || v == null ? "미계산" : `${v}${unit}`;
}

// muted: 값이 아니라 '상태'를 적은 칸(분석 전·화자 구분 전 등)은 흐리게 — 숫자와 섞이면 안 된다.
const Meter = ({ label, value, display, color, muted }: { label: string; value: number; display: string; color: string; muted?: boolean }) => (
  <div>
    <div className="flex justify-between text-[13px] mb-1.5"><span className="text-[#6B615B]">{label}</span><b className={muted || display === "미계산" ? "text-[#A69C95] font-normal text-[12px]" : ""}>{display}</b></div>
    <div className="h-2 bg-[#F4ECE4] rounded-full"><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} /></div>
  </div>
);
const Tile = ({ n, label }: { n: string | number; label: string }) => (
  <div className="p-4 bg-[#FBF3EC] rounded-[14px] text-center">
    {/* 숫자가 아니면(상태 문구면) 작고 흐리게 — 큰 글씨로 '화자 구분 전'이 떠 있으면 점수처럼 보인다. */}
    <div className={`font-jua leading-none ${/^[\d.]+/.test(String(n)) ? "text-[28px] text-[#FF7A5C]" : "text-[14px] text-[#A69C95]"}`}>{n}</div>
    <div className="text-xs text-[#8A817C] mt-1">{label}</div>
  </div>
);
