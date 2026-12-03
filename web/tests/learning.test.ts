// 개인화 학습 순수 로직 테스트 — 실행: cd web && npx tsx tests/learning.test.ts
import { SENTENCES, validatePlanFile, planPath, pronPath, MAX_PLAN_BYTES , lectureTitle } from "../src/lib/learning";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };

console.log("== 기본 문장 세트 ==");
check("문장 8개", SENTENCES.length === 8);
check("문장 id 유일", new Set(SENTENCES.map((s) => s.id)).size === SENTENCES.length);
check("한국어 문장 존재", SENTENCES.every((s) => s.ko.length > 0));

console.log("== 강의계획서 파일 검사 ==");
check("PDF 통과", validatePlanFile("plan.pdf", 1000) === null);
check("한글 통과", validatePlanFile("계획.hwp", 1000) === null);
check("이미지 통과", validatePlanFile("scan.JPG", 1000) === null);
check("실행파일 거부", validatePlanFile("bad.exe", 1000)?.includes("올릴 수 있어요") === true);
check("빈 파일 거부", validatePlanFile("a.pdf", 0)?.includes("빈 파일") === true);
check("용량 초과 거부", validatePlanFile("a.pdf", MAX_PLAN_BYTES + 1)?.includes("너무 커요") === true);

console.log("== 경로(본인 폴더 밑) ==");
check("계획서 경로가 uid/로 시작", planPath("u1", "내 계획.pdf").startsWith("u1/"));
check("계획서 확장자 유지", planPath("u1", "plan.pdf").endsWith(".pdf"));
check("발음 경로 규칙", pronPath("u1", "greet", "ko") === "u1/greet-ko.webm");
check("발음 원어 경로", pronPath("u1", "greet", "native") === "u1/greet-native.webm");

console.log("== 강의 제목 자동 생성 ==");
check("세 조각을 · 로 잇는다",
  lectureTitle({ date: "2026-09-17", institution: "○○초등학교", topic: "중국 문화" }) === "2026-09-17 · ○○초등학교 · 중국 문화");
// 기관명은 선택 입력이라 비는 일이 흔하다. 구분자만 남으면 빠뜨린 것처럼 보인다.
check("기관명이 없으면 통째로 빠진다",
  lectureTitle({ date: "2026-09-17", institution: "", topic: "중국 문화" }) === "2026-09-17 · 중국 문화");
check("공백만 있어도 없는 것으로 본다",
  lectureTitle({ date: "2026-09-17", institution: "   ", topic: "중국 문화" }) === "2026-09-17 · 중국 문화");
check("주제까지 없으면 날짜만",
  lectureTitle({ date: "2026-09-17", institution: null, topic: null }) === "2026-09-17");
check("전부 없으면 빈 문자열", lectureTitle({}) === "");
check("앞뒤 공백은 정리한다",
  lectureTitle({ date: " 2026-09-17 ", institution: " ○○초 ", topic: " 중국 " }) === "2026-09-17 · ○○초 · 중국");

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
