// T4 STT 어댑터/화자 확인 테스트 — 실행: cd web && npx tsx tests/stt.test.ts
import {
  normalizeSttSegments, assignTeacher, mergeSpeakers, setSegmentRole,
  speakerChangeInvalidates, webhookHttpStatus, STT_CAPS, type SttSpeaker,
} from "../src/lib/stt";
import { makeFakeAdapter } from "../src/lib/stt/fake";

let pass = 0, fail = 0;
function check(name: string, cond: boolean) {
  console.log((cond ? "  ✅ " : "  ❌ ") + name);
  cond ? pass++ : fail++;
}

console.log("== 능력표(실제 지원만; 이름만으로 가정 금지) ==");
check("whisper-local 화자분리 없음(→관리자 수동)", STT_CAPS["whisper-local"].diarization === false);
check("whisper-local 힌트는 initial_prompt", STT_CAPS["whisper-local"].keywordFeature === "initial_prompt");
check("assemblyai 예상 화자수 힌트 있음", STT_CAPS.assemblyai.expectedSpeakersHint === true);
check("sonix 코드스위칭 지원 표기", STT_CAPS.sonix.codeSwitching === true);

console.log("== STT 정규화(청크 간 동일인 자동 간주 금지) ==");
const A = normalizeSttSegments([
  { start: 0, end: 2, text: "가", speaker: 0 }, { start: 2, end: 4, text: "나", speaker: 1 },
], { chunkPrefix: "c1" });
const B = normalizeSttSegments([
  { start: 0, end: 2, text: "다", speaker: 0 },
], { chunkPrefix: "c2" });
check("청크1 화자 2명 집계", A.speakers.length === 2);
check("화자 id에 청크 접두어(작업 스코프)", A.speakers[0].id === "c1:0");
check("다른 청크의 speaker 0을 동일인으로 안 봄", A.speakers[0].id !== B.speakers[0].id);
check("강사 단정 안 함(role unknown, isTeacher false)", A.speakers.every((s) => s.role === "unknown" && !s.isTeacher));
check("대표 구간(첫 등장) 기록", A.speakers[0].repStart === 0 && A.speakers[0].repEnd === 2);
const miss = normalizeSttSegments([{ text: "시각없음", speaker: 0 }], { chunkPrefix: "c1" });
check("시각 결손은 NaN(0으로 숨기지 않음)", Number.isNaN(miss.segments[0].start));

console.log("== 화자 확인(관리자) 순수 로직 ==");
let sp: SttSpeaker[] = A.speakers;
sp = assignTeacher(sp, "c1:1");
check("강사 지정(명시한 화자만 teacher)", sp.find((s) => s.id === "c1:1")?.isTeacher === true);
check("나머지는 강사 아님", sp.find((s) => s.id === "c1:0")?.isTeacher === false);
const merged = mergeSpeakers(A.speakers, A.segments, "c1:1", "c1:0");
check("화자 통합: 화자 수 감소", merged.speakers.length === 1);
check("화자 통합: 구간 speaker 재지정", merged.segments.every((s) => s.speaker === "c1:0"));
const roled = setSegmentRole(A.segments, A.segments[0].id, "student");
check("구간 역할 수정", roled[0].role === "student");
check("존재하지 않는 구간은 무시", setSegmentRole(A.segments, "nope", "teacher").every((s, i) => s.role === A.segments[i].role));

console.log("== 종속 결과 무효화 판단 ==");
check("역할 바뀌면 무효화 필요", speakerChangeInvalidates(A.speakers, assignTeacher(A.speakers, "c1:0")) === true);
check("변화 없으면 무효화 불필요", speakerChangeInvalidates(A.speakers, A.speakers.map((s) => ({ ...s }))) === false);

console.log("== 웹훅 콜백 인증 + payload 파싱(중복/역순은 DB RPC가 처리) ==");
const fake = makeFakeAdapter("s3cr3t");
check("올바른 서명 헤더 → 수용", fake.verifyCallback({ "x-stt-signature": "s3cr3t" }, "{}") === true);
check("틀린 서명 → 거부", fake.verifyCallback({ "x-stt-signature": "bad" }, "{}") === false);
check("서명 누락 → 거부", fake.verifyCallback({}, "{}") === false);
const payload = fake._emitPayload("fake_123", [{ start: 0, end: 1, text: "안녕", speaker: 0 }]);
const parsed = fake.parseWebhook(payload);
check("완료 payload 파싱 → done", parsed.status === "done" && parsed.providerJobId === "fake_123");
check("파싱 결과가 정본 구간", (parsed.result?.segments.length ?? 0) === 1);
check("실패 payload → failed", fake.parseWebhook(JSON.stringify({ job_id: "x", status: "error" })).status === "failed");

console.log("== 웹훅 HTTP 상태(재전송 유발 방지) ==");
check("인증 실패는 401", webhookHttpStatus("unauthorized") === 401);
check("완료는 200", webhookHttpStatus("completed") === 200);
check("중복/이전/삭제도 200(재전송 안 유발)", ["ignored_duplicate", "ignored_stale_submission", "ignored_no_job"].every((c) => webhookHttpStatus(c as never) === 200));

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
