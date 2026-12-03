// A-3 청크 병합(순수) — 분할 전사 결과를 시간 오프셋을 더해 하나로 합침.
// 원칙: 각 청크의 구간 시각은 0부터라 오프셋을 더해야 전체 타임라인이 맞음. id 재부여·시간순.
import type { Segment } from "../../src/lib/schema";

export function mergeSegments(parts: { offsetSec: number; segments: Segment[] }[]): Segment[] {
  const out: Segment[] = [];
  let i = 0;
  for (const part of parts) {
    for (const s of part.segments) {
      out.push({
        ...s,
        id: `seg-${i++}`,
        start: Number.isFinite(s.start) ? s.start + part.offsetSec : s.start,
        end: Number.isFinite(s.end) ? s.end + part.offsetSec : s.end,
      });
    }
  }
  return out;
}

export function fullTextOf(segments: Segment[]): string {
  return segments.map((s) => (s.text || "").trim()).filter(Boolean).join(" ");
}
