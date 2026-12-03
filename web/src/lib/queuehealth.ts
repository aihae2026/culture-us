// 처리 현황 판정 — "지금 시스템이 일하고 있는가"를 숫자가 아니라 판정으로 알려준다.
//
// 왜 필요한가:
//   지금까지 무슨 일이 일어나는지 볼 수 있는 곳은 GitHub Actions 로그뿐이었다.
//   GitHub이 멈추면 볼 방법이 아예 없었고, 평소에도 관리자가 직접 읽기 어려웠다.
//   jobs 테이블에는 필요한 정보가 이미 다 있으므로, 그것을 사람 말로 바꾼다.
//
// 판정을 넣는 이유:
//   "대기 3건"만 보여주면 그게 정상인지 아닌지 관리자가 알 수 없다.
//   방금 올려서 대기 3건인 것과, 두 시간째 대기 3건인 것은 완전히 다른 상황이다.
//   그래서 '얼마나 오래 기다렸는가'로 정상/지연/멈춤을 구분해 말해 준다.

export type Stage = "validate" | "transcribe" | "analyze" | "evaluate";
export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "canceled";

export type QueueJob = {
  stage: Stage;
  status: JobStatus;
  attempts?: number | null;
  last_error?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

// 판정 기준(분). 워커는 정각마다 도는데 실측상 최대 2시간까지 지각한 적이 있으므로,
// '늦음'은 넉넉히 잡고 '멈춤'은 그 지각 범위를 넘어선 경우로 둔다.
export const LATE_MIN = 20;
export const STUCK_MIN = 150;

export type Verdict = "idle" | "working" | "late" | "stuck" | "failing";

export type QueueHealth = {
  queued: number;
  running: number;
  failed: number;
  /** 가장 오래 기다리고 있는 미완료 작업의 대기 시간(분). 미완료가 없으면 null */
  oldestWaitMin: number | null;
  verdict: Verdict;
  message: string;
};

const MIN = 60_000;

function ageMin(iso: string | null | undefined, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const d = Math.floor((now - t) / MIN);
  return d < 0 ? 0 : d;   // 시계 차이로 음수가 나오면 0으로(미래를 '기다렸다'고 말하지 않는다)
}

export function queueHealth(jobs: QueueJob[], now: number = Date.now()): QueueHealth {
  const queued = jobs.filter((j) => j.status === "queued").length;
  const running = jobs.filter((j) => j.status === "running").length;
  const failed = jobs.filter((j) => j.status === "failed").length;

  const pending = jobs.filter((j) => j.status === "queued" || j.status === "running");
  let oldestWaitMin: number | null = null;
  for (const j of pending) {
    const a = ageMin(j.created_at, now);
    if (a === null) continue;
    if (oldestWaitMin === null || a > oldestWaitMin) oldestWaitMin = a;
  }

  // 판정 순서가 중요하다. 실패는 사람이 손을 대야 하는 일이므로 가장 먼저 알린다.
  if (failed > 0) {
    return {
      queued, running, failed, oldestWaitMin, verdict: "failing",
      message: `처리에 실패한 작업이 ${failed}건 있어요. 아래 목록에서 원인을 확인해 주세요.`,
    };
  }
  if (pending.length === 0) {
    return {
      queued, running, failed, oldestWaitMin, verdict: "idle",
      message: "밀려 있는 작업이 없어요. 새 강의가 올라오면 바로 처리돼요.",
    };
  }
  if (oldestWaitMin !== null && oldestWaitMin >= STUCK_MIN) {
    return {
      queued, running, failed, oldestWaitMin, verdict: "stuck",
      message: `${oldestWaitMin}분째 처리되지 않고 있어요. 워커가 돌지 않는 것 같아요 — 아래 [지금 처리하기]를 눌러 보세요.`,
    };
  }
  if (oldestWaitMin !== null && oldestWaitMin >= LATE_MIN) {
    return {
      queued, running, failed, oldestWaitMin, verdict: "late",
      message: `${oldestWaitMin}분째 기다리는 작업이 있어요. 보통은 곧 처리되지만, 급하면 [지금 처리하기]를 누르세요.`,
    };
  }
  return {
    queued, running, failed, oldestWaitMin, verdict: "working",
    message: `${queued + running}건을 처리하고 있어요.`,
  };
}

// 화면에서 쓸 색·라벨. 판정과 표시를 한곳에서 정해 화면마다 달라지지 않게 한다.
export const VERDICT_LABEL: Record<Verdict, string> = {
  idle: "정상 — 대기 없음",
  working: "처리 중",
  late: "지연",
  stuck: "멈춘 것 같음",
  failing: "실패 있음",
};

export const STAGE_LABEL: Record<Stage, string> = {
  validate: "업로드 검증",
  transcribe: "전사(받아쓰기)",
  analyze: "지표 계산",
  evaluate: "AI 채점",
};

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  queued: "대기",
  running: "진행 중",
  succeeded: "완료",
  failed: "실패",
  canceled: "취소됨",
};

/** 목록에서 먼저 보여줄 순서 — 실패 → 진행 → 대기 → 나머지, 같은 등급이면 오래된 것 먼저 */
export function sortForDisplay<T extends QueueJob>(jobs: T[]): T[] {
  const rank: Record<JobStatus, number> = { failed: 0, running: 1, queued: 2, succeeded: 3, canceled: 4 };
  return [...jobs].sort((a, b) => {
    const r = rank[a.status] - rank[b.status];
    if (r !== 0) return r;
    const ta = Date.parse(a.created_at ?? "") || 0;
    const tb = Date.parse(b.created_at ?? "") || 0;
    return ta - tb;
  });
}
