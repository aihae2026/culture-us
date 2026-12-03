// A-3 워커 미디어 도구 — ffprobe/ffmpeg 호출(자식 프로세스). GitHub 러너엔 ffmpeg 기본 설치.
// 원칙: 셸 미사용(execFile 인자 리스트). 원본 무변형(전사용 사본만 생성). 16kHz 모노 mp3로 축소.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { promises as fs } from "node:fs";
import path from "node:path";

const pexec = promisify(execFile);
const FFMPEG = process.env.FFMPEG_BIN || "ffmpeg";
const FFPROBE = process.env.FFPROBE_BIN || "ffprobe";
const BIG = 1 << 26; // stdout 버퍼 여유

// ── 강의 한 건의 처리량 상한 (2차 검토 1-3) ─────────────────────────────
// 왜 필요한가: 예전에는 '오디오 스트림이 있는가'만 보고 길이를 보지 않았다.
// 압축률이 높은 형식이면 **작은 파일이 아주 긴 재생시간**을 가질 수 있다.
// 그대로 통과하면 FFmpeg가 전체를 변환해 큰 임시 파일을 만들고, 그것을 25MB씩
// 쪼개 **모든 조각을 유료 전사 API로 보낸다.** 업로드 용량 제한(500MB)만으로는
// 막히지 않는다 — 용량이 아니라 재생시간이 비용을 정하기 때문이다.
// 플랫폼의 실행시간·메모리 제한은 있지만 '강의 한 건의 총량' 제한은 아니었다.
//
// 값은 환경변수로 바꿀 수 있다. 기본값은 이 기관의 실제 수업(20~60분)에
// 넉넉한 여유를 둔 것이다.
const num = (name: string, fallback: number): number => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

/** 강의 한 건의 최대 재생시간(초). 기본 4시간. */
export const MAX_LECTURE_SECONDS = num("MAX_LECTURE_SECONDS", 4 * 60 * 60);
/** 변환 결과물(mp3)의 최대 크기(바이트). 기본 200MB. */
export const MAX_CONVERTED_BYTES = num("MAX_CONVERTED_BYTES", 200 * 1024 * 1024);
/** 전사로 보낼 수 있는 최대 조각 수(유료 호출 횟수 상한). 기본 20. */
export const MAX_TRANSCRIBE_CHUNKS = num("MAX_TRANSCRIBE_CHUNKS", 20);
/** FFmpeg/FFprobe 한 번의 최대 실행 시간(밀리초). 기본 20분. */
export const FFMPEG_TIMEOUT_MS = num("FFMPEG_TIMEOUT_MS", 20 * 60 * 1000);

/**
 * 재생시간이 상한 안에 드는지. 전체 변환·유료 호출 **전에** 부른다.
 * 길이를 알 수 없으면(durationSec === null) 통과시킨다 —
 * 뒤의 변환 단계가 -t 로 잘라 내고 조각 수 상한이 다시 막는다.
 */
export function checkDuration(durationSec: number | null): { ok: true } | { ok: false; reason: string } {
  if (durationSec == null) return { ok: true };
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return { ok: false, reason: `BAD_DURATION:${durationSec}` };
  }
  if (durationSec > MAX_LECTURE_SECONDS) {
    return { ok: false, reason: `TOO_LONG:${Math.round(durationSec)}s > ${MAX_LECTURE_SECONDS}s` };
  }
  return { ok: true };
}

/** 이 길이를 이 조각 길이로 나누면 조각이 몇 개인가. */
export function chunkCountFor(durationSec: number, chunkSec: number): number {
  if (!(durationSec > 0) || !(chunkSec > 0)) return 0;
  return Math.ceil(durationSec / chunkSec);
}

/** 조각 수가 유료 호출 상한 안에 드는지. 실제로 쪼개기 **전에** 부른다. */
export function checkChunkCount(count: number): { ok: true } | { ok: false; reason: string } {
  if (count > MAX_TRANSCRIBE_CHUNKS) {
    return { ok: false, reason: `TOO_MANY_CHUNKS:${count} > ${MAX_TRANSCRIBE_CHUNKS}` };
  }
  return { ok: true };
}

// 16k 모노 음성 STT 품질용 비트레이트. 32k는 압축 잡음으로 전사 누락이 생겨 64k로 상향.
// (긴 파일은 planChunkSeconds가 이 값 기준으로 분할하므로 25MB 상한은 자동 처리)
export const WHISPER_BITRATE_KBPS = 64;

export async function ffprobeInfo(file: string): Promise<{ durationSec: number | null; hasAudio: boolean }> {
  const { stdout } = await pexec(FFPROBE, [
    "-v", "error", "-select_streams", "a:0",
    "-show_entries", "stream=codec_name", "-show_entries", "format=duration",
    "-of", "json", file,
  ], { maxBuffer: BIG, timeout: FFMPEG_TIMEOUT_MS });
  const j = JSON.parse(stdout || "{}");
  const hasAudio = Array.isArray(j.streams) && j.streams.length > 0;
  const dur = j.format?.duration != null ? Number(j.format.duration) : NaN;
  return { durationSec: Number.isFinite(dur) ? dur : null, hasAudio };
}

// 전사용 사본: 영상 제거·16kHz 모노·저비트레이트 mp3(용량 최소, STT 품질 유지).
// 상한 세 가지를 함께 건다 (2차 검토 1-3):
//   -t  재생시간을 잘라 결과물이 무한정 커지지 않게 한다(앞선 검사를 통과한 뒤의 안전망).
//   -fs 출력 파일 크기 상한. FFmpeg가 그 지점에서 쓰기를 멈춘다.
//   timeout 변환 자체가 오래 끌면 프로세스를 끝낸다.
export async function toWhisperMp3(inFile: string, outFile: string): Promise<void> {
  await pexec(FFMPEG, [
    "-y", "-i", inFile, "-vn", "-ac", "1", "-ar", "16000",
    "-t", String(MAX_LECTURE_SECONDS),
    "-fs", String(MAX_CONVERTED_BYTES),
    "-c:a", "libmp3lame", "-b:a", `${WHISPER_BITRATE_KBPS}k`, outFile,
  ], { maxBuffer: BIG, timeout: FFMPEG_TIMEOUT_MS });
}

// 각 청크가 maxBytes 이하가 되도록 청크 길이(초) 계산(비트레이트 기반, 여유 10%).
export function planChunkSeconds(durationSec: number, maxBytes: number, bitrateKbps = WHISPER_BITRATE_KBPS): number {
  const bytesPerSec = (bitrateKbps * 1000) / 8;
  const safe = maxBytes * 0.9;
  const maxSec = Math.max(30, Math.floor(safe / bytesPerSec));
  return Math.max(1, Math.min(Math.ceil(durationSec), maxSec));
}

// mp3를 시간 균등 분할(각 조각 오프셋 = i×chunkSec). 조각 목록 반환.
export async function splitMp3(file: string, chunkSec: number, outDir: string): Promise<{ path: string; offsetSec: number }[]> {
  const pattern = path.join(outDir, "chunk_%03d.mp3");
  await pexec(FFMPEG, [
    "-y", "-i", file, "-f", "segment", "-segment_time", String(chunkSec), "-c", "copy", pattern,
  ], { maxBuffer: BIG, timeout: FFMPEG_TIMEOUT_MS });
  const files = (await fs.readdir(outDir)).filter((f) => /^chunk_\d+\.mp3$/.test(f)).sort();
  return files.map((f, i) => ({ path: path.join(outDir, f), offsetSec: i * chunkSec }));
}
