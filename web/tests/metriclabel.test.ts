// 지표 칸 표기 테스트 — 지키려는 것: '미계산'만 덩그러니 띄우지 않는다.
// 값이 없으면 **왜 없는지**를 적어야 보는 사람이 다음 행동을 안다.
import { waitLabel, countLabel } from "../src/lib/metriclabel";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };
const eq = (n: string, got: string, want: string) => check(`${n} → "${got}"`, got === want);

console.log("== 값이 있을 때 ==");
eq("숫자를 그대로", waitLabel({ waitAvgSec: 3.2, questionWaits: 12 }, true).text, "3.2초");
check("값이면 ok=true", waitLabel({ waitAvgSec: 3.2, questionWaits: 12 }, true).ok);
eq("0초도 값이다(바로 답해 버린 것)", waitLabel({ waitAvgSec: 0, questionWaits: 5 }, true).text, "0초");

console.log("== 값이 없을 때: 이유를 적는다 ==");
eq("분석 자체가 없음", waitLabel({}, false).text, "분석 전");
// 이 지표가 생기기 전에 계산된 값 — 키가 아예 없다. 고장이 아니라 다시 누르면 된다.
eq("예전 계산값", waitLabel({}, true).text, "다시 재기 필요");
eq("화자 구분 전", waitLabel({ waitAvgSec: null, questionWaits: null }, true).text, "화자 구분 전");
eq("질문이 없었음", waitLabel({ waitAvgSec: null, questionWaits: 0 }, true).text, "질문 없음");

console.log("== 어떤 경우에도 '미계산'이라고만 쓰지 않는다 ==");
for (const [name, m, has] of [
  ["빈 값", {}, true], ["null", { waitAvgSec: null, questionWaits: null }, true],
  ["0", { waitAvgSec: null, questionWaits: 0 }, true], ["분석 전", {}, false],
] as [string, Record<string, number | null>, boolean][]) {
  const r = waitLabel(m, has);
  check(`${name}: 빈 칸이 아님`, r.text.length > 0);
  check(`${name}: '미계산'이 아님`, r.text !== "미계산");
}

console.log("== 세는 칸(질문 횟수·참여 유도) ==");
eq("숫자", countLabel(12, true).text, "12회");
eq("0도 값이다(질문을 안 한 것)", countLabel(0, true).text, "0회");
eq("예전 계산값", countLabel(undefined, true).text, "다시 재기 필요");
eq("화자 구분 전", countLabel(null, true).text, "화자 구분 전");
eq("분석 전", countLabel(undefined, false).text, "분석 전");

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
