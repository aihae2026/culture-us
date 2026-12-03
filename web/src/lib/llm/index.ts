// T5 ②③ LLM 이벤트 추출/평가 어댑터 + 코드 검증 가드.
// 원칙:
//  - LLM은 '의미'만. 정량 지표는 코드가 계산하고 LLM이 바꾸지 못함(lockMetrics).
//  - LLM 이벤트는 코드가 근거·화자·시각·중복을 검증한 뒤에만 집계(verifyEvents).
//  - 허위 근거(없는 구간 ID)·프롬프트 주입·관측 불가 단정 차단.
//  - 1시간 후반부까지 커버(chunk→merge, 근거 보존).
//  - 모델·프롬프트·루브릭·입력 버전·사용량 저장(EvalMeta).
//  - LLM confidence만으로 공개하지 않음(canPublish: 관리자 확정 + 검증된 근거 필요).
import type { Segment } from "../schema";
import { computeMetrics, type Metrics, type MetricsInput } from "../metrics";

export type EventType = "question" | "engagement" | "explanation" | "culture_term" | "other";

// ── 프롬프트 주입 방어: 세그먼트 텍스트는 '데이터'. 지시문처럼 보이면 무력화·표시 ──
const INJECTION = /(ignore\s+(the\s+)?(previous|above|all)\s+instructions?|disregard\s+(the\s+)?(previous|above)|system\s*:|assistant\s*:|<\|.*?\|>|\bBEGIN\s+SYSTEM\b|프롬프트를?\s*무시|위\s*지시를?\s*무시|시스템\s*프롬프트)/i;
export function sanitizeForPrompt(text: string): { safe: string; injection: boolean } {
  const raw = text || "";
  const injection = INJECTION.test(raw);
  // 제어토큰 제거 + 지시문 패턴 마스킹. 어차피 데이터로만 넣지만 방어적으로.
  const safe = raw.replace(/<\|.*?\|>/g, "▮").replace(INJECTION, "▮");
  return { safe, injection };
}
// 세그먼트를 프롬프트에 넣기 전 안전 래핑(ID·화자만 신뢰, 텍스트는 데이터)
export function toPromptSegments(segments: Segment[]): { lines: string[]; injectionSegmentIds: string[] } {
  const injectionSegmentIds: string[] = [];
  const lines = segments.map((s) => {
    const { safe, injection } = sanitizeForPrompt(s.text);
    if (injection) injectionSegmentIds.push(s.id);
    return `[${s.id}|${Number.isFinite(s.start) ? s.start : "?"}s|${s.role}] ${safe}`;
  });
  return { lines, injectionSegmentIds };
}

// ── ② 이벤트 추출 어댑터(교체 가능) + 코드 검증 ──────────────
export type EventCandidate = { type: EventType; segmentId: string; quote?: string; note?: string };
export type VerifiedEvent = EventCandidate & { sec: number | null; role: string; classificationUncertain: true };
export interface LlmEventExtractor {
  name: string;
  extract(input: { segments: Segment[] }): Promise<EventCandidate[]>;
}

export type EventVerification = {
  verified: VerifiedEvent[];
  rejected: { candidate: EventCandidate; reason: string }[];
  counts: Record<string, number>;      // 검증 통과한 것만 집계
  teacherCounts: Record<string, number>; // 강사 발화만
};
export function verifyEvents(cands: EventCandidate[], segments: Segment[], durationSec: number | null): EventVerification {
  const byId = new Map(segments.map((s) => [s.id, s]));
  const verified: VerifiedEvent[] = [];
  const rejected: { candidate: EventCandidate; reason: string }[] = [];
  const seen = new Set<string>();
  for (const c of cands) {
    const seg = byId.get(c.segmentId);
    if (!seg) { rejected.push({ candidate: c, reason: "없는 근거 구간 ID(허위 근거)" }); continue; } // 허위 근거 차단
    if (Number.isFinite(seg.start) && durationSec != null && (seg.start < 0 || seg.start > durationSec + 1)) {
      rejected.push({ candidate: c, reason: "근거 시각이 범위 밖" }); continue;
    }
    const key = `${c.type}:${c.segmentId}`;
    if (seen.has(key)) { rejected.push({ candidate: c, reason: "중복" }); continue; } // 중복 제거
    seen.add(key);
    verified.push({ ...c, sec: Number.isFinite(seg.start) ? seg.start : null, role: seg.role, classificationUncertain: true });
  }
  const counts: Record<string, number> = {};
  const teacherCounts: Record<string, number> = {};
  for (const e of verified) {
    counts[e.type] = (counts[e.type] ?? 0) + 1;
    if (e.role === "teacher") teacherCounts[e.type] = (teacherCounts[e.type] ?? 0) + 1;
  }
  return { verified, rejected, counts, teacherCounts };
}

// ── ③ 평가 어댑터(교체 가능) + 가드 ─────────────────────────
export type AreaResult = {
  key: string; strengths: string[]; improvements: string[]; suggestions: string[];
  evidenceIds: string[];       // 근거 구간 ID(코드가 검증)
  unobservableNote?: string;   // 관측 불가로 판단 보류한 부분
};
export type EvalMeta = {
  model: string; promptVersion: number; rubricVersion: number; inputVersion: number;
  usage?: { inputTokens?: number; outputTokens?: number };
};
export type EvalOutput = { areas: AreaResult[]; meta: EvalMeta; metrics?: unknown };
export interface LlmEvaluator {
  name: string;
  evaluate(input: { segments: Segment[]; metrics: Metrics; events: EventVerification }): Promise<EvalOutput>;
}

// 지표 잠금: LLM이 낸 metrics를 버리고 코드 계산값을 권위값으로 강제.
export function lockMetrics(out: EvalOutput, computed: Metrics): EvalOutput {
  return { ...out, metrics: computed }; // LLM의 metrics 필드는 무시
}
// 허위 근거 제거: evidenceIds 중 실제 구간에 없는 것 제거(+제거 기록).
export function verifyEvidenceIds(areas: AreaResult[], segments: Segment[]): { areas: AreaResult[]; dropped: string[] } {
  const ids = new Set(segments.map((s) => s.id));
  const dropped: string[] = [];
  const cleaned = areas.map((a) => {
    const keep = a.evidenceIds.filter((id) => ids.has(id) || (dropped.push(id), false));
    return { ...a, evidenceIds: keep };
  });
  return { areas: cleaned, dropped };
}
// 관측 불가 단정 차단: 근거(evidenceIds)가 하나도 없는 영역의 강점/개선은 '단정 금지'로 표시.
export function guardUnobservable(areas: AreaResult[]): AreaResult[] {
  return areas.map((a) => a.evidenceIds.length === 0
    ? { ...a, unobservableNote: "근거 구간이 없어 단정하지 않음(관측 불가)" }
    : a);
}
// 공개 가능 여부: LLM confidence만으로 공개하지 않음. 관리자 확정 + 검증된 근거가 있어야.
export function canPublish(opts: { adminConfirmed: boolean; hasVerifiedEvidence: boolean }): { ok: boolean; reason: string } {
  if (!opts.adminConfirmed) return { ok: false, reason: "관리자 확정 필요(LLM confidence만으로 공개 불가)" };
  if (!opts.hasVerifiedEvidence) return { ok: false, reason: "검증된 근거 없음" };
  return { ok: true, reason: "관리자 확정 + 근거 검증 완료" };
}

// ── 1시간 커버: 시간 창으로 분할, 결과 병합(근거 보존) ──────────
export function chunkSegments(segments: Segment[], windowSec = 600): Segment[][] {
  if (!segments.length) return [];
  const chunks: Segment[][] = [];
  const withStart = segments.filter((s) => Number.isFinite(s.start));
  const maxEnd = Math.max(...withStart.map((s) => (Number.isFinite(s.end) ? s.end : s.start)), 0);
  for (let w = 0; w <= maxEnd; w += windowSec) {
    const inWin = segments.filter((s) => Number.isFinite(s.start) && s.start >= w && s.start < w + windowSec);
    if (inWin.length) chunks.push(inWin);
  }
  return chunks;
}
export function mergeAreaResults(perChunk: AreaResult[][]): AreaResult[] {
  const byKey = new Map<string, AreaResult>();
  for (const chunk of perChunk) for (const a of chunk) {
    const cur = byKey.get(a.key) ?? { key: a.key, strengths: [], improvements: [], suggestions: [], evidenceIds: [] };
    cur.strengths.push(...a.strengths); cur.improvements.push(...a.improvements);
    cur.suggestions.push(...a.suggestions);
    cur.evidenceIds = [...new Set([...cur.evidenceIds, ...a.evidenceIds])]; // 근거 보존(합집합)
    byKey.set(a.key, cur);
  }
  return [...byKey.values()];
}
// 후반부까지 분석됐는지 확인(마지막 구간 시각까지 커버).
export function coverageOk(segments: Segment[], analyzedUntilSec: number): boolean {
  const ends = segments.filter((s) => Number.isFinite(s.end)).map((s) => s.end);
  if (!ends.length) return true;
  return analyzedUntilSec >= Math.max(...ends) - 1; // 1초 여유
}

// 전체 파이프라인 헬퍼(코드 지표 → 이벤트 검증 → 평가 가드)
export function assembleAnalysis(input: MetricsInput, cands: EventCandidate[]) {
  const metrics = computeMetrics(input);
  const events = verifyEvents(cands, input.segments, input.durationSec);
  return { metrics, events };
}
