// 대시보드 순수 로직 테스트 — 실행: cd web && npx tsx tests/dashboard.test.ts
import { daysSince, activityLabel, bucketKey, aggregateSeries, rollingWindow, dayIndexKST, type EvalPoint, summarizeAcrossReports } from "../src/lib/dashboard";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };
const D = (s: string) => new Date(s + "T00:00:00");

console.log("== 활동 시간 D+ ==");
check("시작일 없음 → null", daysSince(null) === null);
check("10일 경과", daysSince("2026-09-01", D("2026-09-11")) === 10);
check("미래 시작일 → 0(음수 방지)", daysSince("2026-12-01", D("2026-09-11")) === 0);
const lab = activityLabel("2025-07-11", D("2026-09-11"));
check("1년 2개월 표기", lab?.human === "1년 2개월" && lab?.dPlus! > 400);
check("한 달 미만 → N일", activityLabel("2026-09-01", D("2026-09-11"))?.human === "10일");

console.log("== 버킷 키 ==");
check("연간", bucketKey("2026-09-11", "yearly") === "2026");
check("월간", bucketKey("2026-09-11", "monthly") === "2026-09");
check("주간 형식(YYYY-Www)", /^\d{4}-W\d{2}$/.test(bucketKey("2026-09-11", "weekly")));

console.log("== 변화 그래프 집계(확정 리포트만·실점수만) ==");
const subs = ["태도", "언어", "강의운영", "교수법"];
const pts: EvalPoint[] = [
  { date: "2026-09-02", subs: { 태도: 80, 언어: 70, 강의운영: null, 교수법: 60 } },
  { date: "2026-09-20", subs: { 태도: 90, 언어: 80, 강의운영: 70, 교수법: null } },
  { date: "2026-10-05", subs: { 태도: 100, 언어: null, 강의운영: null, 교수법: null } },
];
const m = aggregateSeries(pts, "monthly", subs);
check("월 버킷 2개(9월,10월)", m.buckets.length === 2 && m.buckets[0].key === "2026-09");
check("9월 태도 평균=(80,90)/2=85", m.buckets[0].values["태도"] === 85);
check("9월 강의운영=70(하나만 있는 값)", m.buckets[0].values["강의운영"] === 70);
check("10월 언어 없음 → null(0 아님)", m.buckets[1].values["언어"] === null);
check("빈 입력 → 버킷 0", aggregateSeries([], "monthly", subs).buckets.length === 0);

console.log("== 롤링 노출(공지가 많아도 날마다 돌아가며) ==");
{
  const items = ["A", "B", "C", "D", "E"];
  check("개수가 적으면 전부 노출", rollingWindow(["A", "B"], 3, 0).join() === "A,B");
  check("정확히 맞으면 전부", rollingWindow(["A", "B", "C"], 3, 7).join() === "A,B,C");
  check("많으면 3개만", rollingWindow(items, 3, 0).length === 3);
  check("0일차 → A,B,C", rollingWindow(items, 3, 0).join() === "A,B,C");
  check("1일차 → B,C,D (한 칸 이동)", rollingWindow(items, 3, 1).join() === "B,C,D");
  check("4일차 → E,A,B (끝에서 앞으로 감김)", rollingWindow(items, 3, 4).join() === "E,A,B");
  check("5일차 → 다시 A,B,C (한 바퀴)", rollingWindow(items, 3, 5).join() === "A,B,C");
  // 묻히는 공지가 없어야 한다 — 5일 돌리면 5개가 모두 최소 한 번은 나와야 함
  const seen = new Set<string>();
  for (let d = 0; d < 5; d++) for (const x of rollingWindow(items, 3, d)) seen.add(x);
  check("한 바퀴 돌면 모든 공지가 최소 한 번 노출", seen.size === 5);
  check("빈 목록·size 0 방어", rollingWindow([], 3, 0).length === 0 && rollingWindow(items, 0, 0).length === 0);
  check("음수 날짜 방어", rollingWindow(items, 3, -1).length === 3);
}

console.log("== 날짜 번호는 한국 시간 기준 ==");
{
  // 한국 시간 2026-09-14 00:30 = UTC 2026-09-13 15:30 → 이미 '다음 날'이어야 함
  const kstMidnightPassed = new Date("2026-09-13T15:30:00Z");
  const kstBefore = new Date("2026-09-13T14:30:00Z");        // 한국 23:30, 아직 같은 날
  check("한국 자정을 넘으면 날짜가 바뀜", dayIndexKST(kstMidnightPassed) === dayIndexKST(kstBefore) + 1);
  // UTC 자정(한국 오전 9시)에는 바뀌지 않아야 함
  const utcMidnight = new Date("2026-09-13T00:00:00Z");      // 한국 09:00
  const beforeUtcMidnight = new Date("2026-09-12T23:00:00Z");// 한국 08:00 같은 날
  check("한국 오전 9시에는 안 바뀜(예전 버그)", dayIndexKST(utcMidnight) === dayIndexKST(beforeUtcMidnight));
}

console.log("== 누적 강점·개선점(여러 강의에 걸친 패턴) ==");
{
  const RI = [
    { id: "a", name: "존댓말을 사용한다", sub: "언어" },
    { id: "b", name: "개방형 질문을 한다", sub: "교수법" },
    { id: "c", name: "수업을 확실히 끝맺는다", sub: "강의운영" },
    { id: "d", name: "학생 간 상호작용을 유도한다", sub: "태도" },
  ];
  const reports = [
    [{ id: "a", score: 92, text: "존댓말이 일관돼요" }, { id: "b", score: 45 }, { id: "c", score: 78 }],
    [{ id: "a", score: 92 }, { id: "b", score: 62, text: "질문을 더 열어보세요" }, { id: "c", score: 62 }],
  ];
  const r = summarizeAcrossReports(reports, RI, 3);
  check("평가된 적 없는 항목(d)은 아예 안 나옴", r.evaluatedItems === 3 && ![...r.strengths, ...r.improvements].some((x) => x.id === "d"));
  check("최고점 항목이 강점 1위(a, 92)", r.strengths[0].id === "a" && r.strengths[0].avg === 92);
  check("강점에 평가된 강의 수 표시(2회)", r.strengths[0].count === 2);
  check("최저점 항목이 개선점 1위(b, 45·62 → 54)", r.improvements[0].id === "b" && r.improvements[0].avg === 54);
  check("같은 항목이 양쪽에 중복되지 않음", !r.strengths.some((s) => r.improvements.some((i) => i.id === s.id)));
  check("최근 코멘트를 가져옴", r.improvements[0].text === "질문을 더 열어보세요");

  const lowOnly = summarizeAcrossReports([[{ id: "b", score: 45 }]], RI, 3);
  check("낮은 점수를 '강점'이라 부르지 않음", lowOnly.strengths.length === 0 && lowOnly.improvements.length === 1);
  const highOnly = summarizeAcrossReports([[{ id: "a", score: 92 }]], RI, 3);
  check("높은 점수를 '개선점'이라 부르지 않음", highOnly.improvements.length === 0 && highOnly.strengths.length === 1);
  check("리포트가 없으면 빈 결과", summarizeAcrossReports([], RI, 3).evaluatedItems === 0);
  check("루브릭에 없는 항목은 무시", summarizeAcrossReports([[{ id: "zzz", score: 90 }]], RI, 3).evaluatedItems === 0);
}

console.log(`\n최종 요약: 통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
