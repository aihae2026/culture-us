import { GRADES, type ItemResult } from "./rubric";
// T2 공통 데이터 규격 — 정본(canonical) 스키마 · 검증 · DTO 정규화
// 원칙:
//  - 시각(time)은 '원본 기준 초(sec) 숫자'로 통일. 표시(mm:ss)는 화면에서만 포맷.
//  - 구간ID·화자ID·역할·언어·입력버전을 정의. 제공되지 않은 confidence/언어는 임의 생성 금지(null).
//  - 오류는 강제 캐스팅/0으로 숨기지 않고 문자열 배열로 수집해 노출.

export const SCHEMA_VERSION = 1;
export type SpeakerRole = "teacher" | "student" | "unknown";
export const SPEAKER_ROLES: SpeakerRole[] = ["teacher", "student", "unknown"];

// 정본 전사 구간
export type Segment = {
  id: string;              // 구간 ID (안정 참조용)
  start: number;           // 시작 초(원본 기준)
  end: number;             // 끝 초
  text: string;            // 표시 텍스트(교정본이면 교정된 값)
  role: SpeakerRole;       // 화자 역할
  speaker: string | null;  // 화자 ID (미제공 시 null)
  lang: string | null;     // 언어 (STT 제공 시에만; 미제공 시 null — 임의 생성 금지)
  isForeign: boolean;      // 원어(코드스위칭) 추정
};

export type CorrectionRecord = { at: string; by: string | null; count: number; note?: string };

// 정본 전사 문서 (DB transcripts 행을 정규화한 형태)
export type TranscriptDoc = {
  schemaVersion: number;
  language: string | null;         // 문서 단위 언어(STT 제공값). 미제공 시 null.
  segments: Segment[];             // STT 원문
  correctedSegments: Segment[] | null; // 사람(관리자) 교정본
  correctionLog: CorrectionRecord[];   // 수정 이력
};

// ── 정규화(DTO): DB(snake, 필드 결손) → 정본 Segment. 하위호환 유지. ──
type RawSeg = Partial<{ id: string; start: number; end: number; text: string; role: string; speaker: string | null; lang: string | null; is_foreign: boolean; isForeign: boolean }>;

export function normalizeSegment(raw: RawSeg, i: number, prefix = "seg"): Segment {
  const role = SPEAKER_ROLES.includes(raw.role as SpeakerRole) ? (raw.role as SpeakerRole) : "unknown";
  return {
    id: raw.id ?? `${prefix}-${i}`,
    start: typeof raw.start === "number" ? raw.start : NaN, // 결손은 NaN → 검증에서 잡음(0으로 숨기지 않음)
    end: typeof raw.end === "number" ? raw.end : NaN,
    text: typeof raw.text === "string" ? raw.text : "",
    role,
    speaker: raw.speaker ?? null,
    lang: raw.lang ?? null,               // 미제공 → null (임의 생성 금지)
    isForeign: !!(raw.is_foreign ?? raw.isForeign ?? false),
  };
}
export function normalizeSegments(raw: unknown, prefix = "seg"): Segment[] {
  return Array.isArray(raw) ? raw.map((s, i) => normalizeSegment(s as RawSeg, i, prefix)) : [];
}

// ── 검증: 누락·타입·잘못된 시각. 오류를 배열로 수집(숨기지 않음). ──
export function validateSegments(segs: Segment[]): string[] {
  const errs: string[] = [];
  const ids = new Set<string>();
  segs.forEach((s, i) => {
    if (!s.id) errs.push(`구간[${i}] id 누락`);
    if (ids.has(s.id)) errs.push(`구간[${i}] id 중복: ${s.id}`);
    ids.add(s.id);
    if (typeof s.text !== "string") errs.push(`구간[${i}] text 타입 오류`);
    if (!Number.isFinite(s.start)) errs.push(`구간[${i}] start 누락/타입 오류`);
    if (!Number.isFinite(s.end)) errs.push(`구간[${i}] end 누락/타입 오류`);
    if (Number.isFinite(s.start) && s.start < 0) errs.push(`구간[${i}] start 음수(잘못된 시각): ${s.start}`);
    if (Number.isFinite(s.start) && Number.isFinite(s.end) && s.end < s.start) errs.push(`구간[${i}] end < start(잘못된 시각): ${s.start}→${s.end}`);
    if (!SPEAKER_ROLES.includes(s.role)) errs.push(`구간[${i}] role 값 오류: ${s.role}`);
  });
  return errs;
}

// 근거(evidence)의 시각/구간ID가 실제 전사에 존재하는지 검증 (없는 근거 ID/시각 검출)
export type EvidenceRef = { text?: string; sec?: number; segmentId?: string };
export function validateEvidence(ev: EvidenceRef, segs: Segment[], durationSec: number | null): string[] {
  const errs: string[] = [];
  if (ev.segmentId) {
    if (!segs.some((s) => s.id === ev.segmentId)) errs.push(`근거가 없는 구간ID를 참조: ${ev.segmentId}`);
  } else if (typeof ev.sec === "number") {
    if (!Number.isFinite(ev.sec) || ev.sec < 0) errs.push(`근거 시각 오류: ${ev.sec}`);
    else if (durationSec != null && ev.sec > durationSec + 1) errs.push(`근거 시각이 강의 길이를 벗어남: ${ev.sec} > ${durationSec}`);
    else if (segs.length && !segs.some((s) => ev.sec! >= s.start && ev.sec! <= s.end + 0.5)) errs.push(`근거 시각이 어떤 전사 구간에도 없음: ${ev.sec}`);
  }
  // sec/segmentId 둘 다 없으면 '앵커 없음'(허용: 일반 근거) — 오류 아님
  return errs;
}

// 평가 문서 검증 (항목 누락·중복·루브릭 미존재 항목·점수/등급 타입·없는 근거)
export function validateEvalDoc(
  doc: { rubricVersion?: number; items?: ItemResult[] },
  segs: Segment[],
  durationSec: number | null,
  rubricItemIds?: Set<string>,
): string[] {
  const errs: string[] = [];
  if (typeof doc.rubricVersion !== "number") errs.push("rubricVersion 누락/타입 오류");
  const items = doc.items ?? [];
  const seen = new Set<string>();
  items.forEach((it, i) => {
    if (!it.id) { errs.push(`평가[${i}] id 누락`); return; }
    if (seen.has(it.id)) errs.push(`평가[${i}] id 중복: ${it.id}`);
    seen.add(it.id);
    if (rubricItemIds && !rubricItemIds.has(it.id)) errs.push(`평가 항목이 루브릭에 없음: ${it.id}`);
    if (it.status !== "evaluated" && it.status !== "insufficient") errs.push(`평가[${it.id}] status 값 오류`);
    if (it.status === "evaluated") {
      if (it.score != null && (typeof it.score !== "number" || !Number.isFinite(it.score) || it.score < 0 || it.score > 100))
        errs.push(`평가[${it.id}] score 범위/타입 오류: ${it.score}`);
      if (it.grade != null && !GRADES.includes(it.grade)) errs.push(`평가[${it.id}] grade 값 오류: ${it.grade}`);
      [...(it.positiveEvidence ?? []), ...(it.negativeEvidence ?? [])].forEach((ev) => {
        for (const e of validateEvidence(ev, segs, durationSec)) errs.push(`평가[${it.id}] ${e}`);
      });
    }
  });
  return errs;
}
