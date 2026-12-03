// T5 ① 코드 지표 테스트 — 실행: cd web && npx tsx tests/metrics.test.ts
import { computeMetrics, mergeIntervals, countWords, isQuestion, isEngagement, WAIT_LONG_SEC, WAIT_MAX_SEC } from "../src/lib/metrics";
import type { Segment } from "../src/lib/schema";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };
const seg = (p: Partial<Segment>): Segment => ({ id: "s", start: 0, end: 1, text: "", role: "unknown", speaker: null, lang: null, isForeign: false, ...p });

console.log("== 중첩 병합(중복 계산 방지) ==");
check("겹치는 구간 병합", JSON.stringify(mergeIntervals([[0, 5], [3, 8]])) === JSON.stringify([[0, 8]]));
check("역전/결손 제외", mergeIntervals([[5, 3], [NaN, 2]]).length === 0);

console.log("== 언어별 단어 수(속도 기준 구분) ==");
check("한국어 공백 토큰", countWords("우리 몇 살", "ko", false) === 3);
check("영어 공백 토큰", countWords("hello there friend", "en", false) === 3);
check("중국어 문자 기반", countWords("一二三四", "zh", false) === 4);
check("lang 없어도 한자 섞이면 문자 기반", countWords("三四", null, true) === 2);

console.log("== 지표 계산 + 분모/단위/0나누기 ==");
const segs = [
  seg({ id: "s1", start: 0, end: 10, text: "우리 몇 살 일까요", role: "teacher" }),
  seg({ id: "s2", start: 8, end: 20, text: "네 여섯 살", role: "student" }), // s1과 중첩(8~10)
];
const m = computeMetrics({ segments: segs, durationSec: 40 });
check("발화시간=중첩 병합 후(0~20)=20s", m.speakingSec === 20);
check("발화비율=20/40=50%", m.speechRatioPct === 50);
check("강사 발화만 별도(0~10)=10s", m.teacherSpeakingSec === 10);
check("STT공백=40-20=20s(무음 아님, 별도)", m.sttGapSec === 20);
check("WPM 계산됨", typeof m.wpm === "number" && m.wpm! > 0);
check("방법(분모/단위) 기록", m.method.denominator.includes("durationSec"));

console.log("== 0 나누기·결손은 0으로 숨기지 않음(null) ==");
const z = computeMetrics({ segments: segs, durationSec: 0 });
check("duration 0 → 비율 null(0 아님)", z.speechRatioPct === null);
const nodur = computeMetrics({ segments: segs, durationSec: null });
check("duration 결손 → 비율 null", nodur.speechRatioPct === null);
const empty = computeMetrics({ segments: [], durationSec: 100 });
check("구간 없음 → 발화 null, WPM null", empty.speakingSec === null && empty.wpm === null);

console.log("== 질문 판정(전사기가 물음표를 자주 빠뜨린다) ==");
check("물음표", isQuestion("우리 몇 살이에요?"));
check("물음표 뒤 따옴표", isQuestion('"이거 뭐예요?"'));
check("물음표 없는 의문 종결어미", isQuestion("같이 해볼까요"));
check("~나요", isQuestion("이거 아는 사람 있나요"));
check("~인가요", isQuestion("이게 무슨 색인가요"));
check("평서문은 아님", !isQuestion("오늘은 숫자를 배웁니다"));
check("맞장구는 질문이 아님", !isQuestion("네 그렇죠."));
check("빈 문자열", !isQuestion("   "));

console.log("== 참여 유도 판정 ==");
check("같이", isEngagement("우리 같이 읽어요"));
check("해볼까", isEngagement("한번 해볼까요"));
check("따라 해", isEngagement("선생님 따라 해 보세요"));
check("손 들기", isEngagement("아는 사람 손 들어 주세요"));
check("그냥 설명은 아님", !isEngagement("중국에는 만리장성이 있어요"));

console.log("== 질문·참여 유도 집계(강사 발화만) ==");
const qSegs = [
  seg({ id: "q1", start: 0, end: 3, text: "우리 같이 해볼까요?", role: "teacher" }),
  seg({ id: "q2", start: 3, end: 6, text: "오늘은 숫자를 배웁니다", role: "teacher" }),
  seg({ id: "q3", start: 6, end: 9, text: "이건 뭐예요?", role: "student" }),   // 학습자 질문은 세지 않는다
];
const qm = computeMetrics({ segments: qSegs, durationSec: 10 });
check("강사 질문만 셈(1건)", qm.questions === 1);
check("참여 유도 1건", qm.engagement === 1);
// 같은 문장이 질문이면서 참여 유도일 수 있다 — 서로 다른 것을 재므로 양쪽에 다 센다.
check("질문이면서 참여 유도면 둘 다", qm.questions === 1 && qm.engagement === 1);

const noRole = computeMetrics({
  segments: [seg({ id: "n1", start: 0, end: 3, text: "같이 해볼까요?", role: "unknown" })],
  durationSec: 10,
});
check("화자 구분이 없으면 0이 아니라 미계산(null)", noRole.questions === null && noRole.engagement === null);

console.log("== 질문 뒤 대기(루브릭 c_pd_q_1 '생각할 시간을 주는가') ==");
{
  const w = computeMetrics({
    segments: [
      seg({ id: "w1", start: 0, end: 5, text: "우리 몇 살일까요?", role: "teacher" }),
      seg({ id: "w2", start: 9, end: 12, text: "여섯 살이요", role: "student" }),      // 4초 기다림
      seg({ id: "w3", start: 12, end: 15, text: "맞아요 잘했어요", role: "teacher" }),
      seg({ id: "w4", start: 20, end: 24, text: "이건 무슨 색인가요?", role: "teacher" }),
      seg({ id: "w5", start: 25, end: 28, text: "빨강", role: "student" }),            // 1초 기다림
    ],
    durationSec: 60,
  });
  check("질문 2개의 대기를 잼", w.questionWaits === 2);
  check("평균 대기 = (4+1)/2 = 2.5초", w.waitAvgSec === 2.5);
  check(`${WAIT_LONG_SEC}초 이상은 1번`, w.waitEnough === 1);
}
{
  // 질문 뒤가 한참 비어 있으면 '기다림'이 아니라 활동 시간이다. 평균에 넣으면
  // 한 번의 긴 활동이 '많이 기다린 강사'로 둔갑한다.
  const w = computeMetrics({
    segments: [
      seg({ id: "a", start: 0, end: 5, text: "해볼 사람 있나요?", role: "teacher" }),
      seg({ id: "b", start: 300, end: 303, text: "다 했어요", role: "student" }),
    ],
    durationSec: 400,
  });
  check(`${WAIT_MAX_SEC}초 넘는 공백은 제외`, w.questionWaits === 0 && w.waitAvgSec === null);
}
{
  // 마지막 구간이 질문이면 뒤가 없다 — 끝을 모르는 값을 지어내지 않는다.
  const w = computeMetrics({
    segments: [seg({ id: "z", start: 0, end: 5, text: "오늘 재밌었나요?", role: "teacher" })],
    durationSec: 60,
  });
  check("마지막 질문은 세지 않음", w.questionWaits === 0);
}
{
  const w = computeMetrics({
    segments: [seg({ id: "n", start: 0, end: 5, text: "몇 살일까요?", role: "unknown" })],
    durationSec: 60,
  });
  check("화자 구분이 없으면 미계산(null)", w.questionWaits === null && w.waitEnough === null);
}

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
