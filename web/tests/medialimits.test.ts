// 2차 검토 1-3 처리량 상한 테스트 — 실행: cd web && npx tsx tests/medialimits.test.ts
//
// 왜 이 검사가 필요한가: 예전 validate 는 '오디오 스트림이 있는가'만 보고 재생시간을
// 보지 않았다. 압축률이 높은 형식이면 작은 파일이 아주 길 수 있어, 업로드 용량
// 제한(500MB)을 통과한 뒤 전체 변환 → 25MB 단위 분할 → 모든 조각 유료 전사로
// 이어졌다. 비용을 정하는 것은 용량이 아니라 재생시간이다.
import {
  checkDuration, checkChunkCount, chunkCountFor, planChunkSeconds,
  MAX_LECTURE_SECONDS, MAX_TRANSCRIBE_CHUNKS, WHISPER_BITRATE_KBPS,
} from "../scripts/worker/media";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };

console.log("== 재생시간 상한 ==");
check("보통 길이의 강의(50분)는 통과", checkDuration(50 * 60).ok === true);
check("상한 바로 아래는 통과", checkDuration(MAX_LECTURE_SECONDS - 1).ok === true);
check("상한과 같으면 통과", checkDuration(MAX_LECTURE_SECONDS).ok === true);
check("상한을 넘으면 거부", checkDuration(MAX_LECTURE_SECONDS + 1).ok === false);
check("거부 사유에 TOO_LONG", (() => {
  const r = checkDuration(MAX_LECTURE_SECONDS + 1);
  return !r.ok && r.reason.startsWith("TOO_LONG:");
})());
check("길이를 모르면 통과(뒤 단계가 막는다)", checkDuration(null).ok === true);
check("0초는 거부", checkDuration(0).ok === false);
check("음수는 거부", checkDuration(-5).ok === false);
check("NaN 은 거부", checkDuration(Number.NaN).ok === false);
check("무한대는 거부", checkDuration(Number.POSITIVE_INFINITY).ok === false);

console.log("== 조각 수 상한(유료 호출 횟수) ==");
check("상한과 같으면 통과", checkChunkCount(MAX_TRANSCRIBE_CHUNKS).ok === true);
check("상한을 넘으면 거부", checkChunkCount(MAX_TRANSCRIBE_CHUNKS + 1).ok === false);
check("거부 사유에 TOO_MANY_CHUNKS", (() => {
  const r = checkChunkCount(MAX_TRANSCRIBE_CHUNKS + 1);
  return !r.ok && r.reason.startsWith("TOO_MANY_CHUNKS:");
})());
check("조각 0개도 통과(쪼갤 것이 없음)", checkChunkCount(0).ok === true);

console.log("== 조각 수 계산 ==");
check("딱 나누어떨어지면 그 수", chunkCountFor(3000, 1000) === 3);
check("나머지가 있으면 올림", chunkCountFor(3001, 1000) === 4);
check("조각보다 짧으면 1개", chunkCountFor(500, 1000) === 1);
check("길이 0이면 0개", chunkCountFor(0, 1000) === 0);
check("조각 길이 0이면 0개(0 나누기 방지)", chunkCountFor(1000, 0) === 0);

console.log("== 실제 값으로 본 상한 ==");
// 25MB 한도·64kbps 기준 조각 길이는 약 2812초(≈47분).
const chunkSec = planChunkSeconds(MAX_LECTURE_SECONDS, 25 * 1024 * 1024, WHISPER_BITRATE_KBPS);
const worst = chunkCountFor(MAX_LECTURE_SECONDS, chunkSec);
check(`상한 길이(${MAX_LECTURE_SECONDS}초)를 쪼개도 조각 수가 상한 안: ${worst}개`, checkChunkCount(worst).ok === true);
// 상한을 통과한 가장 긴 강의조차 조각 수 상한에 걸리지 않아야 한다 —
// 걸린다면 길이 상한이 조각 수 상한보다 느슨하다는 뜻이고, 정상 강의가 거부된다.
check("길이 상한과 조각 수 상한이 서로 모순되지 않음", worst <= MAX_TRANSCRIBE_CHUNKS);

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
if (fail > 0) process.exit(1);
