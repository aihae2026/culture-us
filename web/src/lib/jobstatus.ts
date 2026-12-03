// T7-1 작업 상태 판정 — jobs(실제 작업) + 평가 상태로 화면 표시 상태를 만든다(가짜 없음).
export type JobRow = { stage: "validate" | "transcribe" | "analyze" | "evaluate"; status: "queued" | "running" | "succeeded" | "failed" | "canceled"; last_error?: string | null };

export type Phase = {
  key: "pending" | "processing" | "review" | "completed" | "failed";
  label: string;
  stage?: string;
  error?: string | null;   // 실패 원인(있을 때만)
  canRetry: boolean;
  // 재채점 대기 — 이미 공개된 리포트에 [AI 재채점]을 눌러 evaluate가 다시 큐에 있는 상태.
  // 공개본은 그대로 살아 있으므로 단계를 되돌리지 않고, 관리자 화면에만 덧붙여 보여준다.
  rescoring: boolean;
};

const STAGE_ORDER = ["validate", "transcribe", "analyze", "evaluate"] as const;
const STAGE_LABEL: Record<string, string> = { validate: "검증 중", transcribe: "전사 중", analyze: "분석 중", evaluate: "평가 생성 중" };

// jobs: 해당 강의의 작업 행들. lectureStatus/evalStatus: 보조.
export function lecturePhase(jobs: JobRow[], lectureStatus: string, evalStatus: string | null): Phase {
  // 1) 실패가 하나라도 있으면 실패 + 원인(가장 앞 단계 우선)
  const failed = jobs
    .filter((j) => j.status === "failed")
    .sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage))[0];
  if (failed) return { key: "failed", label: "실패", stage: STAGE_LABEL[failed.stage], error: failed.last_error ?? null, canRetry: true, rescoring: false };

  // 진행 중 작업(가장 앞선 미완료 단계)
  const active = jobs
    .filter((j) => j.status === "queued" || j.status === "running")
    .sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage))[0];
  // 재채점 대기 여부 — evaluate만 다시 큐에 들어간 경우
  const reEval = jobs.some((j) => j.stage === "evaluate" && (j.status === "queued" || j.status === "running"));

  // 2) 확정된 평가 = 완료. 재채점을 걸어도 강사가 보는 공개본은 그대로이므로 '완료'를 유지하고
  //    재채점 대기 사실만 따로 알린다(관리자 화면에서 사용).
  if (evalStatus === "confirmed") return { key: "completed", label: "완료", canRetry: false, rescoring: reEval };

  // 3) 진행 중 작업이 있으면 그 단계로 표시
  if (active) return { key: "processing", label: STAGE_LABEL[active.stage], stage: active.stage, canRetry: false, rescoring: false };

  // 4) 평가 초안/검토 = 관리자 검토중
  if (evalStatus === "ai_draft" || evalStatus === "in_review") return { key: "review", label: "관리자 검토중", canRetry: false, rescoring: false };

  // 5) 작업/평가 정보가 없으면 강의 상태로 폴백(가짜 만들지 않음)
  if (lectureStatus === "failed") return { key: "failed", label: "실패", canRetry: true, rescoring: false };
  if (lectureStatus === "processing") return { key: "processing", label: "처리 중", canRetry: false, rescoring: false };
  if (lectureStatus === "completed") return { key: "completed", label: "완료", canRetry: false, rescoring: false };
  return { key: "pending", label: "대기", canRetry: false, rescoring: false };
}
