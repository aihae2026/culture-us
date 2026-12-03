// A-3 워커 순수 헬퍼 테스트 — 실행: cd web && npx tsx tests/worker.test.ts
import { mergeSegments, fullTextOf } from "../scripts/worker/merge";
import { planChunkSeconds, WHISPER_BITRATE_KBPS } from "../scripts/worker/media";
import type { Segment } from "../src/lib/schema";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };
const seg = (start: number, end: number, text: string): Segment =>
  ({ id: "x", start, end, text, role: "unknown", speaker: null, lang: null, isForeign: false });

console.log("== 청크 병합: 오프셋 적용 + id 재부여 ==");
const merged = mergeSegments([
  { offsetSec: 0, segments: [seg(0, 3, "가"), seg(3, 6, "나")] },
  { offsetSec: 600, segments: [seg(0, 4, "다"), seg(4, 8, "라")] },
]);
check("구간 4개", merged.length === 4);
check("첫 청크 시각 유지", merged[0].start === 0 && merged[1].end === 6);
check("둘째 청크 오프셋 +600", merged[2].start === 600 && merged[3].end === 608);
check("id 재부여(seg-0..3)", merged.map((s) => s.id).join(",") === "seg-0,seg-1,seg-2,seg-3");
check("텍스트 순서 보존", fullTextOf(merged) === "가 나 다 라");

console.log("== NaN 시각은 오프셋 안 더함(그대로) ==");
const withNaN = mergeSegments([{ offsetSec: 100, segments: [seg(NaN, NaN, "?")] }]);
check("NaN 유지", Number.isNaN(withNaN[0].start) && Number.isNaN(withNaN[0].end));

console.log("== fullText: 빈 구간 제외 ==");
check("빈/공백 제외", fullTextOf([seg(0, 1, "  "), seg(1, 2, "안녕"), seg(2, 3, "")]) === "안녕");

console.log("== 분할 계획: 각 청크가 25MB 이내 ==");
const MB = 1024 * 1024;
const bytesPerSec = (WHISPER_BITRATE_KBPS * 1000) / 8;
// 64kbps에서 1시간이면 약 27.5MB라 25MB를 넘음 → 분할 필요. (비트레이트 32k→64k 상향 반영)
const oneHour = planChunkSeconds(3600, 25 * MB);
check("1시간은 25MB를 넘어 분할됨", oneHour < 3600 && oneHour * bytesPerSec <= 25 * MB);
check("짧은 파일(10분)은 분할 불필요(전체 반환)", planChunkSeconds(600, 25 * MB) === 600);
const cs = planChunkSeconds(10000, 25 * MB);
check("아주 긴 파일은 분할(전체보다 짧게)", cs < 10000 && cs >= 30);
check("각 청크 25MB 이내", cs * bytesPerSec <= 25 * MB);
check("짧은 파일은 그 길이 이하", planChunkSeconds(20, 25 * MB) <= 20);

console.log(`\n요약: 통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
