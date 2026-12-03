// B-7 재계산 순수 헬퍼 — 교정본 전사 + 원본 길이로 지표를 다시 계산.
// 원칙: 교정본(corrected_segments) 우선. 없으면 원본(segments). 둘 다 없으면 재계산 대상 아님(null).
//  - 값은 computeMetrics 하나로만 산출(SQL 재구현 없음 → 규칙 표류 방지).
import { normalizeSegments } from "./schema";
import { computeMetrics, type Metrics } from "./metrics";

export type TranscriptRow = { corrected_segments?: unknown; segments?: unknown } | null | undefined;

export function pickSegmentsRaw(t: TranscriptRow): unknown {
  if (!t) return null;
  return t.corrected_segments ?? t.segments ?? null;
}

// 재계산 결과. raw가 없으면 skipped='no_transcript'로 알려 호출부가 지표를 덮어쓰지 않게 함.
export function recomputeMetrics(
  transcript: TranscriptRow,
  durationSec: number | null,
): { metrics: Metrics; segmentCount: number } | { skipped: "no_transcript" } {
  const raw = pickSegmentsRaw(transcript);
  if (raw == null) return { skipped: "no_transcript" };
  const segments = normalizeSegments(raw);
  const metrics = computeMetrics({ segments, durationSec });
  return { metrics, segmentCount: segments.length };
}
