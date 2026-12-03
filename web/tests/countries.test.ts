// 국가·원어 목록 — 실행: cd web && npx tsx tests/countries.test.ts
import { COUNTRIES, COUNTRY_NAMES, languagesOf, languageNamesOf, isValidPair, languageCode } from "../src/lib/countries";
import { sttPrompt, sttPromptFromTerms } from "../src/lib/glossary";
import { normalizeLang } from "../src/lib/stt/openai";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };

console.log("== 국가 목록 ==");
check("15개국", COUNTRIES.length === 15 && COUNTRY_NAMES.length === 15);
const expected = ["중국","러시아","몽골","일본","카자흐스탄","우즈베키스탄","베트남","필리핀","태국","인도네시아","멕시코","페루","볼리비아","마다가스카르","모로코"];
check("요청한 순서·이름 그대로", COUNTRY_NAMES.join(",") === expected.join(","));
check("중복 없음", new Set(COUNTRY_NAMES).size === 15);
check("모든 국가에 언어가 1개 이상", COUNTRIES.every((c) => c.languages.length > 0));

console.log("== 국가별 언어 ==");
check("베트남 → 베트남어", languageNamesOf("베트남").join() === "베트남어");
check("카자흐스탄 → 카자흐어·러시아어", languageNamesOf("카자흐스탄").join() === "카자흐어,러시아어");
check("볼리비아 → 3개(스페인·케추아·아이마라)", languagesOf("볼리비아").length === 3);
check("모로코 → 아랍어 포함", languageNamesOf("모로코").includes("아랍어"));
check("없는 국가는 빈 목록", languagesOf("대한민국").length === 0 && languagesOf(null).length === 0);

console.log("== 국가·언어 짝 검증 ==");
check("중국 + 중국어(표준) → 유효", isValidPair("중국", "중국어(표준)"));
check("중국 + 베트남어 → 무효(엉뚱한 짝 차단)", !isValidPair("중국", "베트남어"));
check("예전 자유입력 값 → 무효", !isValidPair("중국", "중국말"));
check("비어 있으면 무효", !isValidPair("", "중국어(표준)") && !isValidPair("중국", ""));

console.log("== 언어 코드 ==");
check("중국어(표준) → zh", languageCode("중국어(표준)") === "zh");
check("말라가시어 → mg", languageCode("말라가시어") === "mg");
check("목록에 없으면 null(임의 코드 금지)", languageCode("클링온어") === null && languageCode(null) === null);
check("모든 언어에 코드 있음", COUNTRIES.every((c) => c.languages.every((l) => !!l.code)));

console.log("== 전사 힌트에 원어 반영 ==");
const withLang = sttPrompt({ terms: ["쌀국수", "아오자이"], nativeLanguage: "베트남어" });
check("원어가 힌트에 들어감", !!withLang && withLang.includes("베트남어"));
check("한국어 강의라는 맥락 포함", !!withLang && withLang.includes("한국어로 진행"));
check("용어집 단어도 함께", !!withLang && withLang.includes("쌀국수"));
const onlyTerms = sttPrompt({ terms: ["쌀국수"], nativeLanguage: null });
check("원어 없으면 용어만", onlyTerms === sttPromptFromTerms(["쌀국수"]));
check("둘 다 없으면 힌트 없음", sttPrompt({ terms: [], nativeLanguage: "" }) === undefined);
const onlyLang = sttPrompt({ terms: [], nativeLanguage: "몽골어" });
check("용어 없어도 원어만으로 힌트 생성", !!onlyLang && onlyLang.includes("몽골어"));

console.log("== 감지 언어명 → 코드 정규화(15개국 언어 커버) ==");
check("spanish → es", normalizeLang("Spanish") === "es");
check("kazakh → kk", normalizeLang("kazakh") === "kk");
check("malagasy → mg", normalizeLang("malagasy") === "mg");
check("arabic → ar", normalizeLang("arabic") === "ar");
check("모르면 원문 유지", normalizeLang("klingon") === "klingon");

console.log(`\n요약: 통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
