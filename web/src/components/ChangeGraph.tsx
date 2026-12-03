"use client";
import { useState } from "react";
import { aggregateSeries, type EvalPoint, type Gran } from "@/lib/dashboard";

const SUBS = ["태도", "언어", "강의운영", "교수법"];
const COLOR: Record<string, string> = { 태도: "#FF7A5C", 언어: "#17B26A", 강의운영: "#5B8DEF", 교수법: "#F79009" };
const GRANS: { k: Gran; label: string }[] = [{ k: "weekly", label: "주간" }, { k: "monthly", label: "월간" }, { k: "yearly", label: "연간" }];

// 확정 리포트 실점수 → 중영역별 변화 선그래프. 데이터 없으면 정직한 빈 상태.
export default function ChangeGraph({ points }: { points: EvalPoint[] }) {
  // 기본은 주간. 강사는 이번 주 수업이 어땠는지를 먼저 보고 싶어 한다(월간은 변화가 늦게 보인다).
  const [gran, setGran] = useState<Gran>("weekly");
  const series = aggregateSeries(points, gran, SUBS);
  const buckets = series.buckets;

  const W = 720, H = 240, padL = 34, padR = 12, padT = 12, padB = 28;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const x = (i: number) => buckets.length <= 1 ? padL + innerW / 2 : padL + (i / (buckets.length - 1)) * innerW;
  const y = (v: number) => padT + (1 - v / 100) * innerH;

  const hasAny = buckets.some((b) => SUBS.some((s) => b.values[s] !== null));

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-[18px] font-extrabold mb-1">나의 강의 역량 변화</h3>
          <p className="text-[13px] text-[#A69C95]">확정된 리포트의 실제 점수만 반영해요. (중영역 4개 기준)</p>
        </div>
        <div className="flex gap-1 p-1 bg-[#F4ECE4] rounded-[10px]">
          {GRANS.map((g) => (
            <button key={g.k} onClick={() => setGran(g.k)}
              className={`px-3.5 py-1.5 rounded-lg text-[13px] font-bold transition ${gran === g.k ? "bg-white text-[#FF7A5C] shadow-sm" : "text-[#A69C95]"}`}>
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {!hasAny ? (
        <div className="py-12 text-center text-[#A69C95] text-sm bg-[#FBF3EC] rounded-xl">
          아직 확정된 리포트가 없어 변화를 보여줄 수 없어요.<br />리포트가 확정되면 이 그래프에 실제 점수가 쌓입니다.
        </div>
      ) : (
        <>
          <div className="flex gap-4 mb-2 flex-wrap">
            {SUBS.map((s) => (
              <span key={s} className="flex items-center gap-1.5 text-xs text-[#6B615B]">
                <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: COLOR[s] }} />{s}
              </span>
            ))}
          </div>
          <div className="overflow-x-auto">
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ minWidth: 480 }} className="block">
              {[0, 25, 50, 75, 100].map((v) => (
                <g key={v}>
                  <line x1={padL} y1={y(v)} x2={W - padR} y2={y(v)} stroke="#F1E7DD" strokeWidth="1" />
                  <text x={padL - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#C7BDB4">{v}</text>
                </g>
              ))}
              {buckets.map((b, i) => (
                <text key={b.key} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="#8A817C">{shortKey(b.key, gran)}</text>
              ))}
              {SUBS.map((s) => {
                const pts = buckets.map((b, i) => ({ i, v: b.values[s] })).filter((p) => p.v !== null) as { i: number; v: number }[];
                if (!pts.length) return null;
                const line = pts.map((p) => `${x(p.i)},${y(p.v)}`).join(" ");
                return (
                  <g key={s}>
                    {pts.length > 1 && <polyline points={line} fill="none" stroke={COLOR[s]} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
                    {pts.map((p) => <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r="3.5" fill={COLOR[s]} />)}
                  </g>
                );
              })}
            </svg>
          </div>
        </>
      )}
    </div>
  );
}

function shortKey(key: string, gran: Gran): string {
  if (gran === "yearly") return key + "년";
  if (gran === "monthly") { const [, m] = key.split("-"); return `${Number(m)}월`; }
  const [, w] = key.split("-W"); return `${Number(w)}주`;
}
