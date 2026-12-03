// A-1 실측: OpenAI Whisper로 로컬 오디오 1건을 실제 전사해 한국어 정확도·시간 확인.
// 키는 환경변수(OPENAI_API_KEY)에서만 읽음 — 명령/코드/채팅에 키를 남기지 마세요.
// 실행(PowerShell):  $env:OPENAI_API_KEY="sk-..."; cd web; npx tsx scripts/stt-openai-test.ts <audio> [language]
// 실행(bash)      :  OPENAI_API_KEY=sk-... npx tsx scripts/stt-openai-test.ts <audio> [language]
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { transcribeWithOpenAI, MAX_UPLOAD_BYTES } from "../src/lib/stt/openai";

async function main() {
const key = process.env.OPENAI_API_KEY;
const path = process.argv[2];
const lang = process.argv[3] || null;   // 예: "ko" (생략 시 자동 감지)

if (!key) { console.error("OPENAI_API_KEY 환경변수가 필요해요(키를 명령 기록에 남기지 마세요)."); process.exit(2); }
if (!path) { console.error("사용: npx tsx scripts/stt-openai-test.ts <audio_path> [language]"); process.exit(2); }

const bytes = await readFile(path);
const mb = bytes.byteLength / 1024 / 1024;
console.log(`파일: ${basename(path)} (${mb.toFixed(2)} MB)`);
if (bytes.byteLength > MAX_UPLOAD_BYTES) {
  console.error(`⚠️ 25MB 초과 — OpenAI 한 요청 한도를 넘어요. ffmpeg로 분할(A-2/A-5) 후 청크별로 보내야 합니다.`);
  process.exit(1);
}

const t0 = Date.now();
try {
  const r = await transcribeWithOpenAI({ audio: bytes, filename: basename(path), apiKey: key, language: lang || undefined });
  const sec = (Date.now() - t0) / 1000;
  console.log(`감지 언어 : ${r.language ?? "-"}`);
  console.log(`오디오 길이: ${r.durationSec ?? "-"}s · 처리 시간: ${sec.toFixed(1)}s`);
  console.log(`구간 수   : ${r.segments.length} · 화자: ${r.speakers.length} (OpenAI는 화자분리 없음 → 관리자 수동 확인)`);
  console.log("첫 8개 구간:");
  for (const s of r.segments.slice(0, 8)) {
    console.log(`  [${Number(s.start).toFixed(1)}~${Number(s.end).toFixed(1)}s] ${s.text}`);
  }
} catch (e) {
  console.error("실패:", e instanceof Error ? e.message : String(e));
  process.exit(1);
}
}
main();
