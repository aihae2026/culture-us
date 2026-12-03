// 이메일 링크 착지 라우트(/auth/confirm)의 리다이렉트 가드 — 실행: cd web && npx tsx tests/auth-confirm.test.ts
//
// safeNext는 문자열 모양이 아니라 '실제로 만들어지는 주소의 origin'으로 판정한다.
// 모양만 보던 옛 방식은 "/\evil.com"을 통과시켰다(브라우저가 역슬래시를 / 로 읽어 외부로 나감).
import { safeNext } from "../src/app/auth/confirm/route";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };

const ORIGIN = "https://app.edu-psbfk.com";
const D = ORIGIN + "/reset-password";           // 막혔을 때 돌아가는 기본 화면
const at = (p: string) => ORIGIN + p;           // 통과했을 때 기대하는 절대 주소

console.log("== 정상 내부 경로는 그대로 ==");
check("/reset-password 유지", safeNext("/reset-password", ORIGIN) === D);
check("하위 경로 유지", safeNext("/account/settings", ORIGIN) === at("/account/settings"));
check("쿼리 붙은 내부 경로 유지", safeNext("/reset-password?a=1", ORIGIN) === at("/reset-password?a=1"));
check("조각(#) 붙은 내부 경로 유지", safeNext("/dashboard#top", ORIGIN) === at("/dashboard#top"));
check("같은 origin의 절대 주소 허용", safeNext(at("/dashboard"), ORIGIN) === at("/dashboard"));

console.log("== 외부로 보내려는 시도는 전부 차단(열린 리다이렉트) ==");
check("//evil.com 차단", safeNext("//evil.com", ORIGIN) === D);
check("//evil.com/path 차단", safeNext("//evil.com/path", ORIGIN) === D);
check("https://evil.com 차단", safeNext("https://evil.com", ORIGIN) === D);
check("http://evil.com 차단", safeNext("http://evil.com", ORIGIN) === D);
check("javascript: 차단", safeNext("javascript:alert(1)", ORIGIN) === D);
check("빈 값 차단", safeNext("", ORIGIN) === D);
check("없음(null) 차단", safeNext(null, ORIGIN) === D);

console.log("== 역슬래시 우회(옛 가드가 뚫리던 자리) ==");
check("/\\evil.com 차단", safeNext("/\\evil.com", ORIGIN) === D);
check("/\\\\evil.com 차단", safeNext("/\\\\evil.com", ORIGIN) === D);
check("\\\\evil.com 차단", safeNext("\\\\evil.com", ORIGIN) === D);
check("/\\/evil.com 차단", safeNext("/\\/evil.com", ORIGIN) === D);
check("/\\evil.com/path 차단", safeNext("/\\evil.com/path", ORIGIN) === D);

console.log("== 그 밖의 모양 ==");
// 상대경로는 origin 안으로 해석되므로 내부 이동이다(외부로 못 나간다).
check("상대경로는 내부로 해석", safeNext("evil.com", ORIGIN) === at("/evil.com"));
check("다른 포트는 다른 origin → 차단", safeNext("https://app.edu-psbfk.com:8443/x", ORIGIN) === D);
check("다른 스킴은 다른 origin → 차단", safeNext("http://app.edu-psbfk.com/x", ORIGIN) === D);

console.log(`\n요약: 통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
