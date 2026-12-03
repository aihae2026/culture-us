// B-7 재계산 헬퍼 테스트 — 실행: cd web && npx tsx tests/recompute.test.ts
import { recomputeMetrics, pickSegmentsRaw } from "../src/lib/recompute";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };

const seg = (start: number, end: number, role: string, text: string) =>
  ({ id: `s${start}`, start, end, text, role, speaker: null, lang: "ko", isForeign: false });

console.log("== 교정본 우선 선택 ==");
check("corrected_segments 우선", pickSegmentsRaw({ corrected_segments: [1], segments: [2] }) instanceof Array
  && (pickSegmentsRaw({ corrected_segments: [1], segments: [2] }) as number[])[0] === 1);
check("교정본 없으면 원본", (pickSegmentsRaw({ segments: [9] }) as number[])[0] === 9);
check("둘 다 없으면 null", pickSegmentsRaw({}) === null);
check("transcript 자체가 null이면 null", pickSegmentsRaw(null) === null);

console.log("== 재계산: 전사 없으면 건너뜀(지표 덮어쓰기 방지) ==");
const skip = recomputeMetrics(null, 600);
check("no_transcript로 skip", "skipped" in skip && skip.skipped === "no_transcript");
const empty = recomputeMetrics({ corrected_segments: [] }, 600);
check("빈 배열은 skip 아님(0건으로 재계산)", !("skipped" in empty) && empty.segmentCount === 0 && empty.metrics.speakingSec === null);

console.log("== 재계산: 교정본으로 지표 산출 ==");
const t = { corrected_segments: [seg(0, 60, "teacher", "안녕 하세요 여러분"), seg(60, 120, "student", "네 선생님")] };
const r = recomputeMetrics(t, 600);
check("skip 아님", !("skipped" in r));
if (!("skipped" in r)) {
  check("구간 수 2", r.segmentCount === 2);
  check("발화시간 120초", r.metrics.speakingSec === 120);
  check("강사 발화 60초(role=teacher만)", r.metrics.teacherSpeakingSec === 60);
  check("발화비율 = 120/600 = 20%", r.metrics.speechRatioPct === 20);
  check("전사만으로 계산됨(오디오 불필요)", r.metrics.sttGapSec === 480);
}

console.log("== 재계산: 교정으로 역할 바뀌면 강사 발화도 바뀜 ==");
const t2 = { corrected_segments: [seg(0, 60, "teacher", "가"), seg(60, 120, "teacher", "나")] };
const r2 = recomputeMetrics(t2, 600);
check("강사 구간 합쳐 120초", !("skipped" in r2) && r2.metrics.teacherSpeakingSec === 120);

console.log(`\n요약: 통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
