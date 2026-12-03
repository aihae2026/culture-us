// T2 공통 데이터 규격 검증 테스트
// 실행: cd web && npx tsx tests/schema.test.ts
import {
  normalizeSegment, normalizeSegments, validateSegments, validateEvidence, validateEvalDoc, type Segment,
} from "../src/lib/schema";

let pass = 0, fail = 0;
function check(name: string, cond: boolean) {
  console.log((cond ? "  ✅ " : "  ❌ ") + name);
  cond ? pass++ : fail++;
}

console.log("== 정규화(DTO): 하위호환·필드명 통일·값 미생성 ==");
const old = normalizeSegment({ start: 1, end: 3, text: "안녕", is_foreign: true }, 0);
check("is_foreign → isForeign 변환", old.isForeign === true);
check("id 결손 시 seg-0 생성", old.id === "seg-0");
check("role 결손 시 unknown", old.role === "unknown");
check("lang 미제공 시 null(임의 생성 금지)", old.lang === null);
check("speaker 미제공 시 null", old.speaker === null);
const miss = normalizeSegment({ text: "x" }, 1); // start/end 결손
check("시각 결손은 NaN(0으로 숨기지 않음)", Number.isNaN(miss.start) && Number.isNaN(miss.end));

console.log("== 구간 검증: 누락·타입·잘못된 시각 ==");
const goodSegs: Segment[] = [
  { id: "s1", start: 0, end: 2, text: "a", role: "teacher", speaker: null, lang: "ko", isForeign: false },
  { id: "s2", start: 2, end: 5, text: "b", role: "unknown", speaker: null, lang: null, isForeign: true },
];
check("정상 구간 → 오류 0", validateSegments(goodSegs).length === 0);
const badSegs = normalizeSegments([
  { text: "결손" },                                   // start/end 누락
  { id: "s1", start: 5, end: 2, text: "역전" },        // end<start
  { id: "s1", start: -1, end: 1, text: "음수·중복id" }, // 음수 + id 중복
]);
const segErrs = validateSegments(badSegs);
check("누락 시각 검출", segErrs.some((e) => e.includes("누락")));
check("역전 시각 검출", segErrs.some((e) => e.includes("end < start")));
check("음수 시각 검출", segErrs.some((e) => e.includes("음수")));
check("id 중복 검출", segErrs.some((e) => e.includes("중복")));
// role 값 검증은 정규화를 우회한 정본(잘못 저장된 데이터)에서만 도달 → 직접 구성해 확인
const badRole: Segment[] = [{ id: "r1", start: 0, end: 1, text: "x", role: "boss" as Segment["role"], speaker: null, lang: null, isForeign: false }];
check("role 값 오류 검출(정규화 우회 정본)", validateSegments(badRole).some((e) => e.includes("role")));
check("정규화는 잘못된 role을 unknown으로 흡수(값 미생성)", normalizeSegment({ role: "boss" }, 0).role === "unknown");

console.log("== 근거 검증: 없는 근거 ID·잘못된 시각 ==");
check("정상 근거(구간 내 시각) → 오류 0", validateEvidence({ sec: 1 }, goodSegs, 5).length === 0);
check("없는 segmentId 검출", validateEvidence({ segmentId: "nope" }, goodSegs, 5).some((e) => e.includes("구간ID")));
check("길이 초과 시각 검출", validateEvidence({ sec: 999 }, goodSegs, 5).some((e) => e.includes("벗어남")));
check("음수 시각 검출", validateEvidence({ sec: -3 }, goodSegs, 5).some((e) => e.includes("오류")));
check("앵커 없는 일반 근거는 허용", validateEvidence({ text: "일반" }, goodSegs, 5).length === 0);

console.log("== 평가 문서 검증: 항목/점수/등급/근거 ==");
const rubricIds = new Set(["item_a", "item_b"]);
const okDoc = { rubricVersion: 2, items: [
  { id: "item_a", status: "evaluated", score: 80, grade: "양호", summary: "", positiveEvidence: [{ text: "t", sec: 1 }], negativeEvidence: [], reasoning: "", feedback: "" },
  { id: "item_b", status: "insufficient", score: null, grade: null, summary: "근거부족", positiveEvidence: [], negativeEvidence: [], reasoning: "", feedback: "" },
] } as any;
check("정상 평가 문서 → 오류 0", validateEvalDoc(okDoc, goodSegs, 5, rubricIds).length === 0);
const badDoc = { items: [ // rubricVersion 누락
  { id: "item_a", status: "evaluated", score: 150, grade: "SS", summary: "", positiveEvidence: [{ sec: 999 }], negativeEvidence: [], reasoning: "", feedback: "" },
  { id: "ghost", status: "evaluated", score: 50, grade: "양호", summary: "", positiveEvidence: [], negativeEvidence: [], reasoning: "", feedback: "" },
] } as any;
const de = validateEvalDoc(badDoc, goodSegs, 5, rubricIds);
check("rubricVersion 누락 검출", de.some((e) => e.includes("rubricVersion")));
check("score 범위 초과 검출", de.some((e) => e.includes("score")));
check("grade 값 오류 검출", de.some((e) => e.includes("grade")));
check("루브릭에 없는 항목 id 검출", de.some((e) => e.includes("루브릭에 없음")));
check("근거 시각 오류(999) 검출", de.some((e) => e.includes("벗어남")));

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
