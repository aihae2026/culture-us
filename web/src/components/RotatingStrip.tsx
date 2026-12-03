"use client";
import { useEffect, useRef, useState } from "react";

// 한 줄짜리 메시지를 돌아가며 보여주는 띠.
// 왜 한 줄인가: 공지·한마디가 여러 개일 때 대시보드 위쪽을 다 차지해 정작 강의 내용이 밀렸다.
// - 자동으로 넘어가되(기본 6초), 화살표로 직접 넘길 수도 있다.
// - 직접 넘기면 자동 넘김을 멈춘다(읽는 중에 글이 바뀌면 짜증나므로).
// - 1개뿐이면 화살표·점을 아예 숨긴다(불필요한 장식 금지).
export type StripItem = { title?: string | null; body: string };

export default function RotatingStrip({
  items, icon, label, intervalMs = 6000, tone,
}: {
  items: StripItem[];
  icon: string;
  label: string;
  intervalMs?: number;
  tone: { bg: string; border: string; text: string; sub: string };
}) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (paused || items.length <= 1) return;
    timer.current = setInterval(() => setI((v) => (v + 1) % items.length), intervalMs);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [paused, items.length, intervalMs]);

  if (!items.length) return null;
  const cur = items[Math.min(i, items.length - 1)];
  const go = (d: number) => { setPaused(true); setI((v) => (v + d + items.length) % items.length); };
  const Arrow = ({ dir }: { dir: -1 | 1 }) => (
    <button onClick={() => go(dir)} aria-label={dir === 1 ? "다음" : "이전"}
      className="shrink-0 w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center hover:bg-black/5 transition">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d={dir === 1 ? "M9 18l6-6-6-6" : "M15 18l-6-6 6-6"} />
      </svg>
    </button>
  );

  return (
    <div className={`px-4 sm:px-5 py-3.5 rounded-[16px] ${tone.bg} border ${tone.border}`}>
      <div className="flex items-center gap-2.5">
        <span className="text-lg shrink-0 leading-none">{icon}</span>
        {/* 폰에서는 라벨을 숨긴다 — 아이콘만으로 구분되고, 좁은 화면에선 본문 글자가 더 중요하다 */}
        <span className={`hidden sm:inline text-[12px] font-extrabold shrink-0 ${tone.sub}`}>{label}</span>

        {/* 본문은 한 줄 — 길면 말줄임(전체 내용은 제목 툴팁으로) */}
        <p className={`m-0 flex-1 min-w-0 truncate text-[14px] sm:text-[15px] font-bold ${tone.text}`}
          title={[cur.title, cur.body].filter(Boolean).join(" · ")}>
          {cur.title ? <span className="mr-1.5">{cur.title}</span> : null}
          <span className={cur.title ? "font-medium" : ""}>{cur.body}</span>
        </p>

        {items.length > 1 && (
          <span className={`flex items-center gap-0.5 shrink-0 ${tone.sub}`}>
            <Arrow dir={-1} />
            <span className="text-[11px] font-bold tabular-nums px-0.5">{i + 1}/{items.length}</span>
            <Arrow dir={1} />
          </span>
        )}
      </div>
    </div>
  );
}
