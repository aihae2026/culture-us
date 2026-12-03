// T7-1 작업 상태 판정 테스트 — 실행: cd web && npx tsx tests/jobstatus.test.ts
import { lecturePhase, type JobRow } from "../src/lib/jobstatus";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };
const j = (stage: JobRow["stage"], status: JobRow["status"], err?: string): JobRow => ({ stage, status, last_error: err ?? null });

console.log("== 실제 작업 상태 판정 ==");
check("실패 + 원인 노출 + 재시도 가능", (() => { const p = lecturePhase([j("transcribe", "failed", "boom")], "processing", null); return p.key === "failed" && p.error === "boom" && p.canRetry; })());
check("여러 실패 중 앞 단계 우선", lecturePhase([j("evaluate", "failed", "e2"), j("validate", "failed", "e1")], "processing", null).error === "e1");
check("확정 평가 → 완료", lecturePhase([j("evaluate", "succeeded")], "processing", "confirmed").key === "completed");
check("진행 중 → 해당 단계 라벨", lecturePhase([j("validate", "succeeded"), j("transcribe", "running")], "processing", null).label === "전사 중");
check("대기 작업도 진행 중으로", lecturePhase([j("analyze", "queued")], "processing", null).label === "분석 중");
check("평가 초안 → 관리자 검토중", lecturePhase([], "processing", "ai_draft").key === "review");
check("in_review → 관리자 검토중", lecturePhase([], "processing", "in_review").label === "관리자 검토중");
check("작업/평가 없음 → 강의상태 폴백(대기)", lecturePhase([], "pending", null).key === "pending");
check("강의 failed 폴백 → 재시도 가능", lecturePhase([], "failed", null).canRetry === true);
check("완료는 재시도 불가", lecturePhase([j("evaluate", "succeeded")], "completed", "confirmed").canRetry === false);
check("성공만 있고 확정 전 → 검토/폴백(가짜 아님)", ["review", "processing", "completed", "pending"].includes(lecturePhase([j("evaluate", "succeeded")], "processing", "in_review").key));

// 재채점 대기 — 공개된 리포트에 [AI 재채점]을 건 상태.
// 강사가 보는 공개본은 그대로이므로 '완료'는 유지하고, 대기 사실만 rescoring으로 알린다.
check("확정 + evaluate 재큐잉 → 완료 유지",
  lecturePhase([j("evaluate", "queued")], "completed", "confirmed").key === "completed");
check("확정 + evaluate 재큐잉 → rescoring true",
  lecturePhase([j("evaluate", "queued")], "completed", "confirmed").rescoring === true);
check("확정 + evaluate running도 rescoring true",
  lecturePhase([j("evaluate", "running")], "completed", "confirmed").rescoring === true);
check("확정 + 작업 모두 끝 → rescoring false",
  lecturePhase([j("evaluate", "succeeded")], "completed", "confirmed").rescoring === false);
check("첫 채점(확정 전)은 rescoring 아님 — AI 처리중으로 보임",
  lecturePhase([j("evaluate", "queued")], "processing", "ai_draft").key === "processing"
  && lecturePhase([j("evaluate", "queued")], "processing", "ai_draft").rescoring === false);
check("실패가 있으면 rescoring 아님(실패가 우선)",
  lecturePhase([j("evaluate", "failed"), j("analyze", "queued")], "processing", "confirmed").key === "failed");
check("전사 재큐잉은 재채점이 아님",
  lecturePhase([j("transcribe", "queued")], "completed", "confirmed").rescoring === false);

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
