// T3 업로드 순수 헬퍼 테스트 — 실행: cd web && npx tsx tests/upload.test.ts
import { validateFileMeta, objectPath, pipelinePhase, MAX_UPLOAD_BYTES } from "../src/lib/upload";

let pass = 0, fail = 0;
function check(name: string, cond: boolean) {
  console.log((cond ? "  ✅ " : "  ❌ ") + name);
  cond ? pass++ : fail++;
}

console.log("== 파일 검증(클라이언트 1차) ==");
check("정상 오디오 통과", validateFileMeta("a.mp3", 1000) === null);
check("확장자 오류 거부", validateFileMeta("a.txt", 1000)?.includes("음성 파일") === true);
check("빈 파일 거부", validateFileMeta("a.wav", 0)?.includes("빈 파일") === true);
check("용량 초과 거부", validateFileMeta("a.wav", MAX_UPLOAD_BYTES + 1)?.includes("너무 커요") === true);
check("경계값(정확히 상한) 통과", validateFileMeta("a.wav", MAX_UPLOAD_BYTES) === null);

console.log("== 객체 경로(사용자 폴더 밑, 강의별) ==");
// ⚠️ 이 형식은 DB가 소유 관계를 판정하는 기준이다(audio_path_belongs:
//    첫 폴더 = 계정 ID, 파일명 = 강의 ID). 형식을 바꾸면 파기 단계에서
//    '내 파일이 아니다'로 판정되어 녹음이 지워지지 않는다. 같이 바꿀 것.
check("경로 형식 user/lecture.ext", objectPath("u1", "L1", "녹음.mp3") === "u1/L1.mp3");
check("확장자 없으면 wav 기본", objectPath("u1", "L1", "녹음") === "u1/L1.wav");
check("확장자 안전화(특수문자 제거)", objectPath("u1", "L1", "a.M4A?") === "u1/L1.m4a");
// 계정 폴더·강의 ID가 경로에서 그대로 떨어져 나와야 DB 검사와 뜻이 맞는다.
check("첫 폴더가 계정 ID", objectPath("u1", "L1", "a.mp3").split("/")[0] === "u1");
check("파일명(확장자 앞)이 강의 ID", objectPath("u1", "L1", "a.mp3").split("/")[1].split(".")[0] === "L1");

console.log("== 파이프라인 상태 환산(오류 미은폐) ==");
check("업로드 전(stage 없음) → uploading", pipelinePhase(null, null) === "uploading");
check("validate 대기 → validating", pipelinePhase("validate", "queued") === "validating");
check("transcribe 실행 → analyzing", pipelinePhase("transcribe", "running") === "analyzing");
check("analyze 실행 → analyzing", pipelinePhase("analyze", "running") === "analyzing");
check("evaluate 성공 → review_pending", pipelinePhase("evaluate", "succeeded") === "review_pending");
check("실패는 실패로 노출", pipelinePhase("analyze", "failed") === "failed");
check("확정되면 done", pipelinePhase("evaluate", "succeeded", true) === "done");

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
