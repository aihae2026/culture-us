// T7-6 통계 집계 테스트 — 실행: cd web && npx tsx tests/stats.test.ts
import { aggregateStats, type ConfirmedEval, type RubricInfo } from "../src/lib/stats";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };

const rubric: RubricInfo = new Map([
  ["a", { name: "발음 명료도", domain: "한국어" }],
  ["b", { name: "질문 유도", domain: "참여" }],
]);

const evals: ConfirmedEval[] = [
  { instructorId: "u1", instructorName: "한", items: [
    { id: "a", status: "evaluated", score: 80, grade: "우수" },
    { id: "b", status: "evaluated", score: 60, grade: "보통" },
  ] },
  { instructorId: "u1", instructorName: "한", items: [
    { id: "a", status: "evaluated", score: 90, grade: "양호" },
    { id: "b", status: "insufficient", score: null, grade: null }, // 점수 없음 → 평균 제외
  ] },
  { instructorId: "u2", instructorName: "솜차이", items: [
    { id: "a", status: "evaluated", score: 70, grade: "개선필요" },
  ] },
];

const r = aggregateStats(evals, rubric);
console.log("== 확정 결과만·임의 점수 금지 ==");
check("확정 리포트 수", r.reports === 3);
check("평균은 실제 점수만(80,60,90,70)=75", r.overallAvg === 75);
check("평균 n=4(없는 점수 제외)", r.overallN === 4);
check("점수 없으면 0으로 안 채움", (() => {
  const only = aggregateStats([{ instructorId: "x", instructorName: "y", items: [{ id: "a", status: "insufficient", score: null, grade: null }] }], rubric);
  return only.overallAvg === null && only.overallN === 0;
})());

console.log("== 강점/개선은 항목별 '평균 점수'로 ==");
check("강점은 평균 높은 순", (() => {
  const a = r.strengths.map((x) => x.avg);
  return a.every((v, i) => i === 0 || a[i - 1] >= v);
})());
check("개선점은 평균 낮은 순", (() => {
  const a = r.improvements.map((x) => x.avg);
  return a.every((v, i) => i === 0 || a[i - 1] <= v);
})());
check("건수(n)를 함께 낸다 — 1건 평균과 20건 평균은 신뢰도가 다르다",
  [...r.strengths, ...r.improvements].every((x) => x.n >= 1));

// 이것이 이번 변경의 핵심이다. 건수 방식에서는 같은 항목이 어떤 강의에선 우수,
// 다른 강의에선 보통이면 **강점과 개선점 양쪽에 동시에** 나타나 모순으로 읽혔다.
check("같은 항목이 강점과 개선점에 동시에 들어가지 않는다", (() => {
  const a = new Set(r.strengths.map((x) => x.name));
  return r.improvements.every((x) => !a.has(x.name));
})());

check("평균은 점수가 있는 것만으로 낸다(보류를 0으로 채우지 않음)", (() => {
  // 같은 항목이 한 번은 평가(90), 한 번은 보류 → 평균은 90이어야 하고 n은 1이다.
  const x = aggregateStats([
    { instructorId: "i", instructorName: "n", items: [{ id: "a", status: "evaluated", score: 90, grade: "우수" }] },
    { instructorId: "i", instructorName: "n", items: [{ id: "a", status: "insufficient", score: null, grade: null }] },
  ], rubric);
  const hit = [...x.strengths, ...x.improvements].find((v) => v.name === "발음 명료도");
  return hit?.avg === 90 && hit?.n === 1;
})());

check("보류가 잦다고 해서 막대가 짧아지지 않는다(건수 방식의 결함)", (() => {
  // A: 80점 두 번. B: 80점 한 번 + 보류 한 번. 실력은 같으므로 평균도 같아야 한다.
  const x = aggregateStats([
    { instructorId: "i", instructorName: "n", items: [
      { id: "a", status: "evaluated", score: 80, grade: "양호" },
      { id: "b", status: "evaluated", score: 80, grade: "양호" }] },
    { instructorId: "i", instructorName: "n", items: [
      { id: "a", status: "evaluated", score: 80, grade: "양호" },
      { id: "b", status: "insufficient", score: null, grade: null }] },
  ], rubric);
  const all = [...x.strengths, ...x.improvements];
  return all.find((v) => v.name === "발음 명료도")?.avg === all.find((v) => v.name === "질문 유도")?.avg;
})());

console.log("== 근거(AI 설명) 수집 ==");
check("항목마다 AI 설명을 모은다", (() => {
  const x = aggregateStats([
    { instructorId: "i", instructorName: "n", items: [
      { id: "a", status: "evaluated", score: 92, grade: "우수", summary: "학생 이름을 부르며 칭찬했어요." }] },
  ], rubric);
  return x.strengths[0]?.notes[0] === "학생 이름을 부르며 칭찬했어요.";
})());
check("summary가 없으면 feedback을 쓴다", (() => {
  const x = aggregateStats([
    { instructorId: "i", instructorName: "n", items: [
      { id: "a", status: "evaluated", score: 62, grade: "보통", summary: null, feedback: "질문을 한 번 더 던져 보면 좋겠어요." }] },
  ], rubric);
  return [...x.strengths, ...x.improvements][0]?.notes[0] === "질문을 한 번 더 던져 보면 좋겠어요.";
})());
// 같은 문장이 반복되면 읽을 것이 없어진다(AI가 비슷한 강의에 같은 말을 쓴다).
check("같은 문장은 한 번만", (() => {
  const one = { id: "a", status: "evaluated", score: 92, grade: "우수" as const, summary: "같은 말" };
  const x = aggregateStats([
    { instructorId: "i", instructorName: "n", items: [one] },
    { instructorId: "i", instructorName: "n", items: [one] },
  ], rubric);
  return x.strengths[0]?.notes.length === 1;
})());
check("너무 많으면 3개까지만", (() => {
  const evs = [1,2,3,4,5].map((k) => ({
    instructorId: "i", instructorName: "n",
    items: [{ id: "a", status: "evaluated", score: 92, grade: "우수" as const, summary: `설명 ${k}` }],
  }));
  return aggregateStats(evs, rubric).strengths[0]?.notes.length === 3;
})());
check("설명이 없으면 빈 배열(빈 문자열을 넣지 않는다)", (() => {
  const x = aggregateStats([
    { instructorId: "i", instructorName: "n", items: [
      { id: "a", status: "evaluated", score: 92, grade: "우수", summary: "   " }] },
  ], rubric);
  return x.strengths[0]?.notes.length === 0;
})());

check("루브릭에 없으면 id로 표기", (() => {
  const x = aggregateStats([{ instructorId: "z", instructorName: "z", items: [{ id: "ghost", status: "evaluated", score: 50, grade: "우수" }] }], rubric);
  return x.strengths[0].name === "ghost";
})());
check("점수가 하나도 없으면 양쪽 다 빈 목록", (() => {
  const x = aggregateStats([{ instructorId: "z", instructorName: "z", items: [{ id: "a", status: "insufficient", score: null, grade: null }] }], rubric);
  return x.strengths.length === 0 && x.improvements.length === 0;
})());

console.log("== 강사별 누적(확정만) ==");
check("u1 리포트 2건", r.byInstructor.find((i) => i.instructorId === "u1")?.reports === 2);
check("u1 평균=(80,60,90)/3≈76.7", Math.abs((r.byInstructor.find((i) => i.instructorId === "u1")?.avg ?? 0) - 76.7) < 0.1);
check("빈 입력 → reports 0, 평균 null", (() => { const e = aggregateStats([], rubric); return e.reports === 0 && e.overallAvg === null; })());

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
