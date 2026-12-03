// 처리 현황 판정 테스트.
// 핵심은 '같은 숫자라도 기다린 시간에 따라 다른 말을 해야 한다'는 것.

import {
  queueHealth, sortForDisplay, LATE_MIN, STUCK_MIN,
  type QueueJob,
} from "../src/lib/queuehealth";

let pass = 0, fail = 0;
function ok(name: string, cond: boolean) {
  if (cond) { pass++; console.log("  ✅ " + name); }
  else { fail++; console.log("  ❌ " + name); }
}
function eq<T>(name: string, got: T, want: T) { ok(`${name} (${String(got)})`, got === want); }

const NOW = Date.parse("2026-09-15T12:00:00Z");
const agoMin = (m: number) => new Date(NOW - m * 60_000).toISOString();

const j = (o: Partial<QueueJob>): QueueJob => ({
  stage: "transcribe", status: "queued", created_at: agoMin(1), ...o,
});

console.log("== 빈 큐 ==");
{
  const h = queueHealth([], NOW);
  eq("대기 없으면 idle", h.verdict, "idle");
  eq("대기 0", h.queued, 0);
  eq("가장 오래 기다린 것 없음", h.oldestWaitMin, null);
}
{
  // 끝난 작업만 있는 것도 '대기 없음'이다.
  const h = queueHealth([j({ status: "succeeded", created_at: agoMin(500) })], NOW);
  eq("완료된 것만 있어도 idle", h.verdict, "idle");
}

console.log("== 정상 처리 중 ==");
{
  const h = queueHealth([j({ created_at: agoMin(2) }), j({ status: "running", created_at: agoMin(1) })], NOW);
  eq("방금 올린 건 working", h.verdict, "working");
  eq("대기 1", h.queued, 1);
  eq("진행 1", h.running, 1);
  ok("건수를 말해 준다", h.message.includes("2"));
}

console.log("== 지연 / 멈춤 ==");
{
  const h = queueHealth([j({ created_at: agoMin(LATE_MIN) })], NOW);
  eq(`${LATE_MIN}분이면 late`, h.verdict, "late");
  eq("기다린 시간 보고", h.oldestWaitMin, LATE_MIN);
}
{
  const h = queueHealth([j({ created_at: agoMin(LATE_MIN - 1) })], NOW);
  eq("경계 직전은 아직 working", h.verdict, "working");
}
{
  const h = queueHealth([j({ created_at: agoMin(STUCK_MIN) })], NOW);
  eq(`${STUCK_MIN}분이면 stuck`, h.verdict, "stuck");
  ok("직접 돌리라고 안내", h.message.includes("지금 처리하기"));
}
{
  // 가장 오래 기다린 것을 기준으로 삼아야 한다 — 새 작업이 섞여도 묻히면 안 된다.
  const h = queueHealth([j({ created_at: agoMin(1) }), j({ created_at: agoMin(STUCK_MIN + 30) })], NOW);
  eq("새 작업이 섞여도 가장 오래된 것 기준", h.verdict, "stuck");
  eq("가장 오래된 값", h.oldestWaitMin, STUCK_MIN + 30);
}

console.log("== 실패가 가장 먼저 ==");
{
  // 실패는 사람이 손대야 하므로 다른 무엇보다 먼저 알려야 한다.
  const h = queueHealth([j({ status: "failed" }), j({ created_at: agoMin(1) })], NOW);
  eq("실패가 있으면 failing", h.verdict, "failing");
  ok("건수를 말해 준다", h.message.includes("1"));
}
{
  const h = queueHealth([j({ status: "failed", created_at: agoMin(STUCK_MIN + 100) })], NOW);
  eq("멈춤보다 실패를 먼저 알림", h.verdict, "failing");
}

console.log("== 시각이 이상할 때 ==");
{
  const h = queueHealth([j({ created_at: null })], NOW);
  eq("시각이 없어도 죽지 않음", h.verdict, "working");
  eq("기다린 시간은 모름", h.oldestWaitMin, null);
}
{
  const h = queueHealth([j({ created_at: "이건날짜아님" })], NOW);
  eq("깨진 시각도 죽지 않음", h.verdict, "working");
}
{
  // 서버 시계가 앞서 있으면 음수가 나올 수 있다. '미래를 기다렸다'고 말하면 안 된다.
  const h = queueHealth([j({ created_at: new Date(NOW + 10 * 60_000).toISOString() })], NOW);
  eq("미래 시각은 0분으로", h.oldestWaitMin, 0);
  eq("정상으로 판정", h.verdict, "working");
}

console.log("== 표시 순서 ==");
{
  const rows: QueueJob[] = [
    j({ status: "succeeded", created_at: agoMin(9) }),
    j({ status: "queued", created_at: agoMin(5) }),
    j({ status: "failed", created_at: agoMin(1) }),
    j({ status: "running", created_at: agoMin(3) }),
  ];
  const s = sortForDisplay(rows);
  eq("실패가 맨 앞", s[0].status, "failed");
  eq("그 다음 진행", s[1].status, "running");
  eq("그 다음 대기", s[2].status, "queued");
  eq("완료는 뒤로", s[3].status, "succeeded");
}
{
  const rows: QueueJob[] = [
    j({ status: "queued", created_at: agoMin(1) }),
    j({ status: "queued", created_at: agoMin(40) }),
  ];
  const s = sortForDisplay(rows);
  eq("같은 등급이면 오래된 것 먼저", s[0].created_at, agoMin(40));
}
{
  const orig: QueueJob[] = [j({ status: "queued" }), j({ status: "failed" })];
  const copy = [...orig];
  sortForDisplay(orig);
  eq("원본을 바꾸지 않음", orig[0].status, copy[0].status);
}

console.log(`\n요약: 통과 ${pass}/${pass + fail}`);
if (fail) process.exit(1);
