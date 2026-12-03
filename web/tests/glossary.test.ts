// T7-3 용어집 헬퍼 테스트 — 실행: cd web && npx tsx tests/glossary.test.ts
import { normalizeTerm, termKey, isDuplicate, buildHintTerms, sttPromptFromTerms, type GlossaryTerm } from "../src/lib/glossary";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };
const g = (p: Partial<GlossaryTerm>): GlossaryTerm => ({ id: "x", term: "", reading: null, note: null, scope: "personal", status: "approved", instructor_id: "u1", ...p });

console.log("== 정규화·중복 방지 ==");
check("앞뒤 공백 제거", normalizeTerm("  훠궈  ") === "훠궈");
check("연속 공백 1칸", normalizeTerm("만리 장성") === "만리 장성" && normalizeTerm("만리   장성") === "만리 장성");
check("비교는 대소문자 무시", termKey("HuoGuo") === termKey("huoguo"));
check("중복 검출(대소문자 무시)", isDuplicate("Huoguo", [{ term: "huoguo" }]) === true);
check("공백만 다르면 중복", isDuplicate(" 만리  장성 ", [{ term: "만리 장성" }]) === true);
check("다른 단어는 중복 아님", isDuplicate("반쎄오", [{ term: "훠궈" }]) === false);

console.log("== STT 힌트 병합(치환 아님) ==");
const personal = [g({ term: "니하오" }), g({ term: "훠궈" })];
const common = [g({ term: "만리장성", scope: "common" }), g({ term: "훠궈", scope: "common" })];
const hints = buildHintTerms(personal, common);
check("개인+공통 승인 병합", hints.includes("니하오") && hints.includes("만리장성"));
check("중복 단어는 한 번만", hints.filter((t) => t === "훠궈").length === 1);
check("미승인은 힌트 제외", buildHintTerms([g({ term: "대기중", status: "pending" })], []).length === 0);
check("공통이 개인보다 먼저(우선순위)", hints[0] === "만리장성");

console.log("== STT 프롬프트 생성 ==");
check("용어 없으면 undefined", sttPromptFromTerms([]) === undefined);
check("용어 포함 문구", (sttPromptFromTerms(["천장", "탕후루"]) ?? "").includes("천장") && (sttPromptFromTerms(["천장"]) ?? "").includes("나올 수 있는 단어"));

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
