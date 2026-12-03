// 로그인/동의 순수 로직 테스트 — 실행: cd web && npx tsx tests/account.test.ts
import { needsConsent, genTempPassword, CONSENT_VERSION, CONSENT_OPTIONAL } from "../src/lib/account";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };
const now = new Date("2026-09-10T00:00:00Z");

console.log("== 동의 필요 판정 ==");
check("미동의 → 필요", needsConsent(null, 0, now) === true);
check("낮은 버전 → 필요", needsConsent("2026-09-01", CONSENT_VERSION - 1, now) === true);
check("최근 동의 → 불필요", needsConsent("2026-09-01", CONSENT_VERSION, now) === false);
check("1년 초과 → 필요", needsConsent("2025-01-01", CONSENT_VERSION, now) === true);
check("잘못된 날짜 → 필요", needsConsent("bad-date", CONSENT_VERSION, now) === true);
check("선택 항목 2개", CONSENT_OPTIONAL.length === 2);

console.log("== 임시 비밀번호 ==");
const pw = genTempPassword(12);
check("길이 12 이상", pw.length >= 12);
check("대문자 포함", /[A-Z]/.test(pw));
check("소문자 포함", /[a-z]/.test(pw));
check("숫자 포함", /[0-9]/.test(pw));
check("기호 포함", /[!@#$%^&*]/.test(pw));
check("매번 달라짐", genTempPassword() !== genTempPassword());
check("혼동 문자(0,O,l,1,I) 없음", !/[0OlI1]/.test(genTempPassword(20)));

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
