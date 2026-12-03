// T3 업로드 클라이언트 — 업로드 상태 머신 + 순수 헬퍼
// 원칙: 상태를 업로드중/검증중/분석중/검수대기/실패로 구분. 서버에서 소유권·객체·용량 재검증.
//
// 업로드 방식은 표준 업로드(supabase-js) 하나다. 이어올리기(TUS)는 제공하지 않는다 —
// 재개형 멀티파트에서 문제가 있어 쓰지 않기로 했고, 2차 검토 뒤 쓰지 않는 구현과
// 의존성(tus-js-client)·멀티파트 정책까지 함께 걷어냈다. 되살리려면 새로 만들어야 한다.

// ── 업로드/처리 단계 상태(화면 표시용) ──────────────────────
export type UploadPhase =
  | "idle"
  | "uploading"     // 파일을 스토리지로 올리는 중(재개 가능)
  | "registering"   // 업로드 완료 등록(서버가 소유권·객체·용량 확인)
  | "queued"        // 검증 대기(최초 작업 생성됨)
  | "failed";       // 실패

// 강의 처리 파이프라인 상태(작업 단계 → 사람이 읽는 라벨). dashboard 등에서 공용.
export type PipelinePhase = "uploading" | "validating" | "analyzing" | "review_pending" | "failed" | "done";

// jobs.stage + jobs.status를 사람이 읽는 파이프라인 상태로 환산(오류를 숨기지 않음)
export function pipelinePhase(
  stage: "validate" | "transcribe" | "analyze" | "evaluate" | null,
  status: "queued" | "running" | "succeeded" | "failed" | "canceled" | null,
  evaluationConfirmed = false,
): PipelinePhase {
  if (evaluationConfirmed) return "done";
  if (status === "failed" || status === "canceled") return "failed";
  if (stage === "validate") return "validating";
  if (stage === "transcribe" || stage === "analyze") return "analyzing";
  if (stage === "evaluate") return status === "succeeded" ? "review_pending" : "analyzing";
  return "uploading";
}

// ── 파일 검증(클라이언트 1차; 실제 코덱·길이는 서버 validate 단계에서) ──
const AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|flac|webm|weba)$/i;
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024; // 500MB — 서버와 동일 상한

export function validateFileMeta(name: string, size: number): string | null {
  if (!AUDIO_EXT.test(name)) return "음성 파일(mp3, wav, m4a 등)만 올릴 수 있어요.";
  if (size <= 0) return "빈 파일이에요. 다른 파일을 선택해 주세요.";
  if (size > MAX_UPLOAD_BYTES) return `파일이 너무 커요(최대 ${Math.floor(MAX_UPLOAD_BYTES / 1024 / 1024)}MB).`;
  return null;
}

// 스토리지 객체 경로(사용자 폴더 밑, 강의별 고정) — register_upload가 소유·존재를 재검증.
export function objectPath(userId: string, lectureId: string, fileName: string): string {
  const ext = (fileName.split(".").pop() || "wav").toLowerCase().replace(/[^a-z0-9]/g, "");
  return `${userId}/${lectureId}.${ext || "wav"}`;
}
