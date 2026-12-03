// T7-6 통계 집계 — 확정 결과만, 임의 점수 생성 금지.
// 원칙:
//  - 확정(confirmed) 평가의 실제 결과만 집계. 초안/검토중 제외(호출부에서 필터).
//  - 존재하는 점수(number)만 평균. 없는 점수를 0/임의값으로 채우지 않음(없으면 null).
//  - 강점/개선은 실제 등급으로만 집계.
import type { Grade } from "./rubric";

export type EvalItem = {
  id: string; status: string; score: number | null; grade: Grade | null;
  // AI가 쓴 설명. 통계 옆에 '왜 이 점수인지'를 보여주는 데 쓴다.
  summary?: string | null; feedback?: string | null;
};
export type ConfirmedEval = { items: EvalItem[]; instructorId: string; instructorName: string };
export type RubricInfo = Map<string, { name: string; domain: string }>;
export type ItemStat = {
  name: string; avg: number; n: number;
  /** 이 항목에 대해 AI가 쓴 설명들(강의별). 숫자만으로는 무엇을 고쳐야 할지 알 수 없다. */
  notes: string[];
};

// 강점·개선점은 '몇 번 우수였나'가 아니라 **항목별 평균 점수**로 낸다.
//
// 건수로 하면 두 가지가 섞여 잘못 읽힌다:
//  1) 어떤 항목은 강의에 따라 '보류'라 평가 자체가 덜 된다. 그러면 잘해도 건수가 낮아
//     '약한 항목'처럼 보인다. 즉 막대가 '잘함'이 아니라 '평가된 횟수'를 그린다.
//  2) 같은 항목이 어떤 강의에선 우수, 다른 강의에선 보통이면 **강점과 개선점 양쪽에
//     동시에** 나타난다(읽는 사람은 모순으로 느낀다).
// 평균은 분모가 항목마다 알아서 맞춰지고, 한 항목은 한쪽에만 나타난다.

function mean(xs: number[]): number | null {
  return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null; // 없으면 null(0 아님)
}

export type StatsResult = {
  reports: number;
  overallAvg: number | null;   // 평가된 항목 점수 평균(없으면 null)
  overallN: number;            // 평균에 쓰인 점수 개수
  /** 항목별 평균 점수(0~100)와 그 평균에 쓰인 점수 개수 */
  strengths: ItemStat[];     // 평균 높은 순
  improvements: ItemStat[];  // 평균 낮은 순
  byInstructor: { instructorId: string; name: string; reports: number; avg: number | null; n: number }[];
};

export function aggregateStats(evals: ConfirmedEval[], rubric: RubricInfo): StatsResult {
  const allScores: number[] = [];
  const perItem = new Map<string, number[]>();   // 항목 이름 → 실제 점수들
  const perItemNote = new Map<string, string[]>();   // 항목 이름 → AI 설명들
  const byInst = new Map<string, { name: string; reports: number; scores: number[] }>();

  for (const ev of evals) {
    const inst = byInst.get(ev.instructorId) ?? { name: ev.instructorName, reports: 0, scores: [] };
    inst.reports += 1;
    for (const it of ev.items ?? []) {
      // 점수: 평가된 항목의 실제 숫자만(임의 생성 금지)
      if (it.status === "evaluated" && typeof it.score === "number" && Number.isFinite(it.score)) {
        allScores.push(it.score); inst.scores.push(it.score);
        const label = rubric.get(it.id)?.name ?? it.id;
        (perItem.get(label) ?? perItem.set(label, []).get(label)!).push(it.score);
        // 설명은 summary(무엇을 했는지)를 우선, 없으면 feedback(어떻게 하면 좋을지).
        const note = (it.summary ?? it.feedback ?? "").trim();
        if (note) (perItemNote.get(label) ?? perItemNote.set(label, []).get(label)!).push(note);
      }
    }
    byInst.set(ev.instructorId, inst);
  }

  // 평균 높은 순으로 세우고 위/아래를 잘라 쓴다. 가운데에서 나누므로
  // **한 항목이 강점과 개선점에 동시에 들어가는 일이 없다.**
  const ranked: ItemStat[] = [...perItem.entries()]
    .map(([name, xs]) => ({
      name, avg: mean(xs)!, n: xs.length,
      // 같은 문장이 반복되면 읽을 게 없어지므로 중복은 접는다. 너무 많으면 앞의 3개만.
      notes: [...new Set(perItemNote.get(name) ?? [])].slice(0, 3),
    }))
    .sort((a, b) => (b.avg - a.avg) || a.name.localeCompare(b.name));   // 동점이면 이름순(결과가 흔들리지 않게)
  const half = Math.ceil(ranked.length / 2);
  const strengths = ranked.slice(0, Math.min(6, half));
  const improvements = ranked.slice(Math.max(half, ranked.length - 6)).reverse();   // 낮은 순

  return {
    reports: evals.length,
    overallAvg: mean(allScores),
    overallN: allScores.length,
    strengths,
    improvements,
    byInstructor: [...byInst.entries()]
      .map(([instructorId, v]) => ({ instructorId, name: v.name, reports: v.reports, avg: mean(v.scores), n: v.scores.length }))
      .sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1)),
  };
}
