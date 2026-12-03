// A-1 OpenAI Whisper 어댑터 테스트 — 실행: cd web && npx tsx tests/stt-openai.test.ts
import {
  parseOpenAIVerboseJson, normalizeLang, exceedsUploadLimit, MAX_UPLOAD_BYTES,
  transcribeWithOpenAI, OPENAI_WHISPER_CAPS, type OpenAIVerboseJson,
} from "../src/lib/stt/openai";
import { normalizeSttSegments } from "../src/lib/stt/index";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };

async function main() {
console.log("== 언어명 → ISO 코드 ==");
check("korean → ko", normalizeLang("Korean") === "ko");
check("chinese → zh", normalizeLang("chinese") === "zh");
check("이미 코드면 유지", normalizeLang("ko") === "ko");
check("모르는 언어는 원문 유지", normalizeLang("Klingon") === "Klingon");
check("없으면 null", normalizeLang(null) === null);

console.log("== verbose_json 파싱(화자·구간별 언어 부여 안 함) ==");
const sample: OpenAIVerboseJson = {
  language: "korean", duration: 12.345,
  segments: [
    { start: 0, end: 3.2, text: " 안녕하세요 여러분" },
    { start: 3.2, end: 6.0, text: "오늘 수업 시작할게요" },
    { start: 6.0, end: 6.0, text: "" },   // 빈/영길이 구간
  ],
};
const p = parseOpenAIVerboseJson(sample);
check("구간 3개", p.rawSegments.length === 3);
check("텍스트 trim", p.rawSegments[0].text === "안녕하세요 여러분");
check("화자 없음(null)", p.rawSegments.every((s) => s.speaker === null));
check("구간별 언어 null", p.rawSegments.every((s) => s.lang === null));
check("감지 언어 ko", p.language === "ko");
check("길이 12.345", p.durationSec === 12.345);

console.log("== 정규화 후: 강사 단정 없음(role unknown) ==");
const { segments, speakers } = normalizeSttSegments(p.rawSegments);
check("정본 구간 생성", segments.length === 3);
check("모든 역할 unknown(강사 단정 금지)", segments.every((s) => s.role === "unknown"));
check("화자 목록 비어있음(화자분리 없음)", speakers.length === 0);

console.log("== 결측/이상 입력 방어 ==");
check("segments 없으면 빈 배열", parseOpenAIVerboseJson({ language: "english" }).rawSegments.length === 0);
check("duration 없으면 null", parseOpenAIVerboseJson({ segments: [] }).durationSec === null);

console.log("== 25MB 한도 ==");
check("한도 이하 OK", exceedsUploadLimit(MAX_UPLOAD_BYTES) === false);
check("한도 초과 감지", exceedsUploadLimit(MAX_UPLOAD_BYTES + 1) === true);

console.log("== 능력표(가정 금지: 실제 지원만) ==");
check("화자분리 false", OPENAI_WHISPER_CAPS.diarization === false);
check("동기(긴 오디오 비동기 false)", OPENAI_WHISPER_CAPS.asyncLongAudio === false);
check("한국어 지원", OPENAI_WHISPER_CAPS.korean === true);

console.log("== transcribe: 25MB 초과면 fetch 전에 예외 ==");
let threw = false, fetched = false;
try {
  const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
  await transcribeWithOpenAI({
    audio: big, filename: "x.wav", apiKey: "test",
    fetchImpl: (async () => { fetched = true; return new Response("{}"); }) as unknown as typeof fetch,
  });
} catch (e) { threw = e instanceof Error && e.message.startsWith("OBJECT_TOO_LARGE"); }
check("초과 시 예외", threw);
check("초과 시 네트워크 호출 안 함", fetched === false);

console.log("== transcribe: 성공 경로(주입 fetch로 verbose_json 반환) ==");
const fakeFetch = (async () => new Response(JSON.stringify(sample), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
const r = await transcribeWithOpenAI({ audio: new Uint8Array(10), filename: "a.webm", apiKey: "test", fetchImpl: fakeFetch });
check("provider 표기", r.provider === "openai-whisper");
check("동기 → providerJobId null", r.providerJobId === null);
check("구간 파싱됨", r.segments.length === 3);
check("감지 언어 ko", r.language === "ko");

console.log("== transcribe: 실패 응답이면 예외 ==");
let failThrew = false;
try {
  const errFetch = (async () => new Response("bad key", { status: 401 })) as unknown as typeof fetch;
  await transcribeWithOpenAI({ audio: new Uint8Array(10), filename: "a.webm", apiKey: "test", fetchImpl: errFetch });
} catch (e) { failThrew = e instanceof Error && e.message.startsWith("OPENAI_STT_FAILED:401"); }
check("실패 응답 → 예외", failThrew);

console.log(`\n요약: 통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
}
main();
