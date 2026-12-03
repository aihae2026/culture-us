// 자가평가 테스트 — 실행: cd web && npx tsx tests/selfeval.test.ts
import { normalizeSelfEval, emptySelfEval, selfEvalFilled } from "../src/lib/selfeval";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };

console.log("== 자가평가 정규화·검증 ==");
const good = normalizeSelfEval({ time_kept: "yes", tools: "good", participation: "ok", cooperation: "bad", issue: "  지각한 아동 있음 " });
check("정상값 통과", good.errors.length === 0);
check("이슈 공백 trim", good.value.issue === "지각한 아동 있음");
check("3단계 값 유지", good.value.tools === "good" && good.value.cooperation === "bad");
check("수업시간 예/아니오 유지", good.value.time_kept === "yes");

const empty = normalizeSelfEval(emptySelfEval());
check("빈 자가평가 → 오류 없음", empty.errors.length === 0);
check("미입력은 null(임의값 안 만듦)", empty.value.tools === null && empty.value.time_kept === null);

const bad = normalizeSelfEval({ tools: "excellent" as never, time_kept: "maybe" as never });
check("허용 밖 3단계 → 오류 + null", bad.errors.some((e) => e.includes("교구")) && bad.value.tools === null);
check("허용 밖 수업시간 → 오류 + null", bad.errors.some((e) => e.includes("수업시간")) && bad.value.time_kept === null);

console.log("== 완성도 안내(강제 아님) ==");
check("채운 개수 집계", selfEvalFilled(good.value) === 5);
check("빈 것 0", selfEvalFilled(empty.value) === 0);

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
