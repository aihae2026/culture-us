// T4 STT 어댑터 — provider 교체 가능 구조 + 정규화 + 화자 확인 순수 헬퍼.
// 원칙:
//  - provider는 인터페이스 뒤로 숨겨 한 곳만 먼저 연결하고 교체 가능하게.
//  - 제품 이름만으로 기능을 가정하지 않음(capabilities로 명시).
//  - speaker_0를 강사로 단정하지 않음. 청크 간 화자 ID를 같은 사람으로 자동 간주하지 않음.
//  - 제공하지 않는 언어/confidence 임의 생성 금지(없으면 null).
import { normalizeSegments, type Segment, type SpeakerRole } from "@/lib/schema";

// ── provider 능력 표기(가정 금지: 실제 지원만 true) ──────────────
export type SttCapabilities = {
  korean: boolean;
  codeSwitching: boolean;     // 혼합 언어
  diarization: boolean;       // 화자 분리
  expectedSpeakersHint: boolean; // 예상 화자 수 힌트 지원
  wordTimestamps: boolean;
  asyncLongAudio: boolean;    // ~1시간 비동기
  webhook: boolean;
  keywordFeature: string | null; // 실제 기능명(없으면 null) — 임의 사용 금지
};

// ── 화자(청크/작업 단위. 전역 동일인 단정 금지) ────────────────
export type SttSpeaker = {
  id: string;                 // provider가 준 화자 라벨(예: "0","spk_1") — 작업 스코프
  role: SpeakerRole;          // 기본 unknown (강사 단정 금지)
  isTeacher: boolean;         // 관리자 확인 전 false
  repStart: number | null;    // 대표 구간(듣고 확인용)
  repEnd: number | null;
  label: string | null;       // 관리자가 붙인 이름(선택)
};

// ── 정규화된 STT 결과(정본) ──────────────────────────────────
export type SttResult = {
  provider: string;
  providerJobId: string | null;
  language: string | null;    // provider 제공값만(없으면 null)
  segments: Segment[];        // T2 정본 구간(시각 초 단위)
  speakers: SttSpeaker[];
  durationSec: number | null;
};

// ── 어댑터 인터페이스(교체 지점) ──────────────────────────────
export interface SttAdapter {
  name: string;
  capabilities: SttCapabilities;
  // 제출: 오디오 접근정보 + 옵션 → provider_job_id (완료와 분리)
  submit(input: SubmitInput): Promise<{ providerJobId: string }>;
  // 상태 조회(웹훅 유실 대비 폴백)
  fetchStatus(providerJobId: string): Promise<{ status: "pending" | "done" | "failed"; result?: SttResult }>;
  // 콜백 인증(서명/시크릿). 실패 시 false → 웹훅 거부
  verifyCallback(headers: Record<string, string>, rawBody: string): boolean;
  // 웹훅 payload → 정본 결과
  parseWebhook(rawBody: string): { providerJobId: string; status: "done" | "failed"; result?: SttResult };
}

export type SubmitInput = {
  audioUrl: string;           // 서명 URL 등(임의 URL 금지: 호출부에서 허용 객체만)
  languageHint?: string | null;
  expectedSpeakers?: number | null;
  keywords?: string[];        // 어댑터가 capabilities.keywordFeature 있을 때만 사용
  callbackUrl?: string;
};

// ── provider 능력 레지스트리(조사로 확인된 실제 지원만. 이름만으로 가정 금지) ──
// 지금 연결: whisper-local. 나머지는 '교체 가능' 후보(문서화된 실제 기능만 표기).
export const STT_CAPS: Record<string, SttCapabilities> = {
  "whisper-local": {
    korean: true, codeSwitching: true /*자동 다국어 감지*/, diarization: false /*화자분리 없음→관리자 수동*/,
    expectedSpeakersHint: false, wordTimestamps: true /*segment 단위*/, asyncLongAudio: true /*로컬, 느림*/,
    webhook: false /*동기/로컬*/, keywordFeature: "initial_prompt" /*유일한 실제 힌트*/,
  },
  assemblyai: {
    korean: true, codeSwitching: false, diarization: true, expectedSpeakersHint: true,
    wordTimestamps: true, asyncLongAudio: true, webhook: true, keywordFeature: "keyterms_prompt",
  },
  sonix: {
    korean: true, codeSwitching: true, diarization: true, expectedSpeakersHint: false,
    wordTimestamps: true, asyncLongAudio: true, webhook: true, keywordFeature: "keywords",
  },
  deepgram: {
    korean: true, codeSwitching: false, diarization: true, expectedSpeakersHint: false,
    wordTimestamps: true, asyncLongAudio: true, webhook: true, keywordFeature: "keyterm",
  },
  "openai-whisper": {
    korean: true, codeSwitching: false /*파일당 1개 언어 감지*/, diarization: false /*화자분리 없음→수동*/,
    expectedSpeakersHint: false, wordTimestamps: true, asyncLongAudio: false /*동기·25MB 한도→분할 필요*/,
    webhook: false, keywordFeature: "prompt" /*용어 힌트*/,
  },
};

// 현재 활성 provider(교체 지점 단일 상수). env로 바꿔끼움.
export const ACTIVE_STT_PROVIDER = process.env.NEXT_PUBLIC_STT_PROVIDER || "whisper-local";

// ── 원시 화자/구간 → 정본 정규화(청크 간 동일인 자동 간주 금지) ──
type RawSttSeg = { start?: number; end?: number; text?: string; speaker?: string | number | null; lang?: string | null };
export function normalizeSttSegments(
  raw: RawSttSeg[],
  opts: { chunkPrefix?: string } = {},
): { segments: Segment[]; speakers: SttSpeaker[] } {
  const prefix = opts.chunkPrefix ? `${opts.chunkPrefix}-seg` : "seg";
  // 화자 id는 청크 접두어를 붙여 '작업 스코프'로 유지(다른 청크의 같은 번호를 동일인으로 보지 않음)
  const spk = (s: RawSttSeg["speaker"]): string | null =>
    s == null ? null : (opts.chunkPrefix ? `${opts.chunkPrefix}:${s}` : String(s));
  const withSpeaker = raw.map((r) => ({ ...r, speaker: spk(r.speaker) }));
  const segments = normalizeSegments(withSpeaker, prefix); // T2: 결손 시각 NaN, role unknown 등
  // 화자 목록 집계(대표 구간 = 첫 등장 구간). 강사 단정 안 함(role unknown, isTeacher false)
  const map = new Map<string, SttSpeaker>();
  for (const seg of segments) {
    const id = seg.speaker;
    if (!id) continue;
    if (!map.has(id)) {
      map.set(id, { id, role: "unknown", isTeacher: false,
        repStart: Number.isFinite(seg.start) ? seg.start : null,
        repEnd: Number.isFinite(seg.end) ? seg.end : null, label: null });
    }
  }
  return { segments, speakers: [...map.values()] };
}

// ── 웹훅 처리 결과 코드(SQL stt_complete_by_provider 반환) 해석 ──
export type CompleteCode =
  | "completed" | "ignored_no_job" | "ignored_stale_submission"
  | "ignored_duplicate" | "ignored_not_running";
// HTTP 응답 결정: 어느 경우든 200으로 '수용'하되(중복/역순/이전/삭제는 재전송 유발 안 함),
// 인증 실패만 401. (provider가 4xx/5xx면 재전송을 반복하므로 방어적으로 200 처리)
export function webhookHttpStatus(code: CompleteCode | "unauthorized" | "bad_request"): number {
  if (code === "unauthorized") return 401;
  if (code === "bad_request") return 400;
  return 200;
}

// ── 화자 확인(관리자) 순수 헬퍼 ───────────────────────────────
// 강사 지정: 특정 화자 id를 teacher로, 나머지는 student/unknown 유지(단정 금지: 명시 지정만)
export function assignTeacher(speakers: SttSpeaker[], teacherId: string): SttSpeaker[] {
  return speakers.map((s) => s.id === teacherId
    ? { ...s, role: "teacher" as SpeakerRole, isTeacher: true }
    : { ...s, isTeacher: false, role: s.role === "teacher" ? ("unknown" as SpeakerRole) : s.role });
}
// 화자 통합: from 화자를 into로 병합(관리자가 같은 사람으로 판단한 경우에만)
export function mergeSpeakers(
  speakers: SttSpeaker[], segments: Segment[], fromId: string, intoId: string,
): { speakers: SttSpeaker[]; segments: Segment[] } {
  const segs = segments.map((s) => s.speaker === fromId ? { ...s, speaker: intoId } : s);
  const spk = speakers.filter((s) => s.id !== fromId);
  return { speakers: spk, segments: segs };
}
// 구간 역할 수정(unknown 허용). 존재하는 구간만.
export function setSegmentRole(segments: Segment[], segId: string, role: SpeakerRole): Segment[] {
  return segments.map((s) => s.id === segId ? { ...s, role } : s);
}
// 화자/역할이 바뀌면 종속 결과 무효화가 필요한지 판단
export function speakerChangeInvalidates(before: SttSpeaker[], after: SttSpeaker[]): boolean {
  const key = (a: SttSpeaker[]) => a.map((s) => `${s.id}:${s.role}:${s.isTeacher}`).sort().join("|");
  return key(before) !== key(after);
}
