// A-1 OpenAI Whisper 어댑터 — 클라우드 STT(동기 호출). provider="openai-whisper".
// 원칙(어댑터 공통):
//  - 화자분리 없음 → speaker=null, 강사 단정 금지(관리자 수동 확인 유지).
//  - 파일당 1개 언어만 감지 → 구간별 언어 임의 부여 안 함(lang=null). 감지 언어는 결과에 별도.
//  - 제공하지 않는 confidence 임의 생성 금지.
//  - 25MB 한도(초과 시 예외) → 1시간 파일은 ffmpeg 분할(A-2/A-5) 후 청크별 전송.
//  - 키(OPENAI_API_KEY)는 서버 전용 비밀. 호출부가 env에서 읽어 넘김(브라우저/로그 노출 금지).
import { normalizeSttSegments, type SttResult, type SttCapabilities } from "./index";

export const OPENAI_TRANSCRIBE_URL = "https://api.openai.com/v1/audio/transcriptions";
export const DEFAULT_MODEL = "whisper-1"; // verbose_json + segment 타임스탬프 지원
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // OpenAI 한 요청 한도(문서 기준; 실사용 전 재확인 권장)
export const exceedsUploadLimit = (byteLength: number): boolean => byteLength > MAX_UPLOAD_BYTES;

export const OPENAI_WHISPER_CAPS: SttCapabilities = {
  korean: true,
  codeSwitching: false,        // 파일당 1개 언어 감지(구간별 전환 표기 없음)
  diarization: false,          // 화자분리 없음 → 관리자 수동
  expectedSpeakersHint: false,
  wordTimestamps: true,        // segment(옵션 word) 타임스탬프
  asyncLongAudio: false,       // 동기·25MB 한도 → 긴 파일은 분할 필요
  webhook: false,
  keywordFeature: "prompt",    // 용어 힌트(initial_prompt 유사)
};

// OpenAI 언어명(예 "korean") → ISO 코드. 모르면 원문 유지(임의 코드 부여 안 함).
const LANG_MAP: Record<string, string> = {
  korean: "ko", english: "en", chinese: "zh", mandarin: "zh", japanese: "ja",
  vietnamese: "vi", thai: "th", filipino: "tl", tagalog: "tl", khmer: "km",
  lao: "lo", burmese: "my", indonesian: "id", russian: "ru", mongolian: "mn",
  // 강사 출신 15개국의 언어(lib/countries.ts)를 커버 — 감지된 언어명을 코드로 정규화.
  cantonese: "yue", kazakh: "kk", uzbek: "uz", cebuano: "ceb", javanese: "jw",
  spanish: "es", quechua: "qu", aymara: "ay", malagasy: "mg", french: "fr",
  arabic: "ar", berber: "ber", tamazight: "ber",
};
export function normalizeLang(l?: string | null): string | null {
  if (!l) return null;
  const k = l.trim().toLowerCase();
  return LANG_MAP[k] ?? l.trim();
}

export type OpenAIVerboseJson = {
  language?: string;
  duration?: number;
  text?: string;
  segments?: { start?: number; end?: number; text?: string }[];
};

// 순수 파서: verbose_json → 원시 구간 + 감지 언어 + 길이. (화자·구간별 언어는 부여하지 않음)
export function parseOpenAIVerboseJson(json: OpenAIVerboseJson): {
  rawSegments: { start?: number; end?: number; text?: string; speaker: null; lang: null }[];
  language: string | null;
  durationSec: number | null;
} {
  const segs = Array.isArray(json?.segments) ? json.segments : [];
  const rawSegments = segs.map((s) => ({
    start: typeof s?.start === "number" ? s.start : undefined,
    end: typeof s?.end === "number" ? s.end : undefined,
    text: typeof s?.text === "string" ? s.text.trim() : "",
    speaker: null as null,   // 화자분리 없음
    lang: null as null,      // 구간별 언어 임의 부여 금지
  }));
  return {
    rawSegments,
    language: normalizeLang(json?.language),
    durationSec: typeof json?.duration === "number" ? Math.round(json.duration * 1000) / 1000 : null,
  };
}

export type TranscribeInput = {
  audio: Blob | Uint8Array | ArrayBuffer;
  filename: string;             // 확장자 포함(예 "lecture.webm") — OpenAI가 형식 판별에 사용
  apiKey: string;               // 서버 전용 비밀
  model?: string;
  language?: string | null;     // ISO 힌트(예 "ko"). 생략 시 자동 감지
  prompt?: string;              // 용어 힌트(승인 용어집 등)
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;     // 테스트 주입용(기본 전역 fetch)
};

function asBlob(audio: TranscribeInput["audio"]): Blob {
  if (audio instanceof Blob) return audio;
  const u8 = audio instanceof Uint8Array ? audio : new Uint8Array(audio);
  const copy = new Uint8Array(u8.byteLength); // 새 ArrayBuffer 보장(공유버퍼 타입 마찰 회피)
  copy.set(u8);
  return new Blob([copy.buffer]);
}

// 실제 전사(동기 HTTP). providerJobId 없음(웹훅/비동기 아님).
export async function transcribeWithOpenAI(input: TranscribeInput): Promise<SttResult> {
  const blob = asBlob(input.audio);
  if (exceedsUploadLimit(blob.size)) {
    throw new Error(`OBJECT_TOO_LARGE:${blob.size}: 25MB 초과 — ffmpeg 분할(A-2/A-5) 후 청크별 전송 필요`);
  }
  const form = new FormData();
  form.append("file", blob, input.filename);
  form.append("model", input.model ?? DEFAULT_MODEL);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "segment");
  if (input.language) form.append("language", input.language);
  if (input.prompt) form.append("prompt", input.prompt);

  const doFetch = input.fetchImpl ?? fetch;
  const res = await doFetch(OPENAI_TRANSCRIBE_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${input.apiKey}` }, // Content-Type은 FormData가 자동 설정
    body: form,
    signal: input.signal,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`OPENAI_STT_FAILED:${res.status}:${detail.slice(0, 300)}`);
  }
  const json = (await res.json()) as OpenAIVerboseJson;
  const parsed = parseOpenAIVerboseJson(json);
  const { segments, speakers } = normalizeSttSegments(parsed.rawSegments);
  return {
    provider: "openai-whisper",
    providerJobId: null,
    language: parsed.language,
    segments,
    speakers,
    durationSec: parsed.durationSec,
  };
}
