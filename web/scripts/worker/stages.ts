// A-3 단계 처리기 — validate / transcribe / analyze / evaluate.
// 각 핸들러는 '작업'만 수행하고 result를 반환. 성공/실패 판정(complete/fail)·다음단계 enqueue는 run.ts + complete_job이 담당.
import { promises as fs } from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { transcribeWithOpenAI, MAX_UPLOAD_BYTES } from "../../src/lib/stt/openai";
import { recomputeMetrics, pickSegmentsRaw } from "../../src/lib/recompute";
import { normalizeSegments, type Segment } from "../../src/lib/schema";
import { computeMetrics } from "../../src/lib/metrics";
import { evaluateWithOpenAI, assignRolesWithOpenAI } from "../../src/lib/llm/openai";
import { buildHintTerms, sttPrompt, type GlossaryTerm } from "../../src/lib/glossary";
import type { RubricItem } from "../../src/lib/rubric";
import { AGE_LABEL } from "../../src/lib/mock";
import { ffprobeInfo, toWhisperMp3, splitMp3, planChunkSeconds, checkDuration, checkChunkCount, chunkCountFor, MAX_CONVERTED_BYTES } from "./media";
import { mergeSegments, fullTextOf } from "./merge";

export type Ctx = { admin: SupabaseClient; openaiKey: string; tmp: string; lang: string; evalModel?: string };
export type Job = { job_id: string; lecture_id: string; attempts: number; execution_token: string; input_version: number };

// 녹음 경로가 '이 강의 소유자의, 이 강의의' 파일인지. 경로 규칙은 {계정ID}/{강의ID}.확장자 이고
// DB의 audio_path_belongs 와 같은 기준이다. 둘을 따로 두는 이유는 서로를 못 믿어서가 아니라,
// 워커가 service_role 로 돌아 RLS·정책을 통째로 우회하기 때문이다 — 마지막 문지기가 필요하다.
export function audioPathBelongs(p: string | null | undefined, ownerId: string | null, lectureId: string): boolean {
  if (!p || !p.trim() || !ownerId || !lectureId) return false;
  const slash = p.indexOf("/");
  if (slash <= 0) return false;
  const folder = p.slice(0, slash);
  const file = p.slice(p.lastIndexOf("/") + 1);
  const stem = file.includes(".") ? file.slice(0, file.indexOf(".")) : file;
  return folder === ownerId && stem === lectureId;
}

async function audioPathOf(ctx: Ctx, lectureId: string): Promise<string> {
  const { data } = await ctx.admin.from("lectures")
    .select("audio_path,instructor_id").eq("id", lectureId).maybeSingle();
  const row = data as { audio_path?: string; instructor_id?: string } | null;
  const p = row?.audio_path;
  if (!p) throw new Error("NO_AUDIO_PATH");
  // ⚠️ 내려받기 직전의 마지막 대조. 여기까지 왔다는 것은 강의 생성·복구를 통과했다는 뜻이지만,
  //    워커는 RLS 를 우회하므로 경로가 어긋난 채 들어오면 **남의 녹음을 이 강의의 전사로**
  //    만들어 버린다. (전문가 최종 검토 1)
  if (!audioPathBelongs(p, row?.instructor_id ?? null, lectureId)) {
    throw new Error("AUDIO_PATH_NOT_OWNED");
  }
  return p;
}

async function downloadAudio(ctx: Ctx, audioPath: string, dest: string): Promise<number> {
  const { data, error } = await ctx.admin.storage.from("lecture-audio").download(audioPath);
  if (error || !data) throw new Error("DOWNLOAD_FAILED:" + (error?.message ?? "no data"));
  const buf = Buffer.from(await data.arrayBuffer());
  await fs.writeFile(dest, buf);
  return buf.byteLength;
}

// validate: 파일이 실제 오디오인지 검증 + 원본 길이(초) 기록. (잘못된 업로드를 전사 전에 걸러냄)
export async function runValidate(ctx: Ctx, job: Job): Promise<Record<string, unknown>> {
  const ap = await audioPathOf(ctx, job.lecture_id);
  const src = path.join(ctx.tmp, `${job.job_id}.src`);
  await downloadAudio(ctx, ap, src);
  const info = await ffprobeInfo(src);
  await fs.rm(src, { force: true });
  if (!info.hasAudio) throw new Error("NO_AUDIO_STREAM");
  // 재생시간 상한 — 전체 변환·유료 전사 **전에** 여기서 막는다. (2차 검토 1-3)
  // 압축률이 높으면 작은 파일도 아주 길 수 있어, 업로드 용량 제한만으로는 막히지 않는다.
  const lim = checkDuration(info.durationSec);
  if (!lim.ok) throw new Error("DURATION_LIMIT:" + lim.reason);
  if (info.durationSec != null) {
    const { error } = await ctx.admin.rpc("job_set_duration", { p_lecture_id: job.lecture_id, p_seconds: Math.round(info.durationSec) });
    if (error) throw new Error("SET_DURATION_FAILED:" + error.message);
  }
  return { durationSec: info.durationSec };
}

// transcribe: 16kHz 모노 mp3로 축소 → 25MB 이내면 1회, 넘치면 분할 → OpenAI 전사 → 병합 → 기록.
export async function runTranscribe(ctx: Ctx, job: Job): Promise<Record<string, unknown>> {
  const { data: lecRow } = await ctx.admin.from("lectures").select("audio_path,instructor_id").eq("id", job.lecture_id).maybeSingle();
  const ap = (lecRow as { audio_path?: string } | null)?.audio_path;
  if (!ap) throw new Error("NO_AUDIO_PATH");
  const instructorId = (lecRow as { instructor_id?: string } | null)?.instructor_id ?? null;
  // validate 와 같은 대조를 여기서도 한다 — 이 단계는 audioPathOf 를 거치지 않고
  // 직접 읽기 때문이다(용어집 힌트용으로 instructor_id 가 필요해 따로 조회한다).
  if (!audioPathBelongs(ap, instructorId, job.lecture_id)) throw new Error("AUDIO_PATH_NOT_OWNED");

  // 강사의 원어(모국어) — 한국어 강의에 섞여 나오는 원어 단어를 더 정확히 받아적도록 힌트로 쓴다.
  let nativeLanguage: string | null = null;
  if (instructorId) {
    const { data: prof } = await ctx.admin.from("profiles").select("native_language").eq("id", instructorId).maybeSingle();
    nativeLanguage = (prof as { native_language?: string } | null)?.native_language ?? null;
  }

  // 용어집 → STT 힌트(initial_prompt): 승인된 공통 + 이 강사의 개인. 자주 틀리는 단어를 맞게 듣도록.
  const [{ data: commonG }, { data: personalG }] = await Promise.all([
    ctx.admin.from("glossaries").select("id,term,reading,note,scope,status,instructor_id").eq("scope", "common").eq("status", "approved"),
    instructorId
      ? ctx.admin.from("glossaries").select("id,term,reading,note,scope,status,instructor_id").eq("scope", "personal").eq("status", "approved").eq("instructor_id", instructorId)
      : Promise.resolve({ data: [] as GlossaryTerm[] }),
  ]);
  const hint = sttPrompt({
    terms: buildHintTerms((personalG ?? []) as GlossaryTerm[], (commonG ?? []) as GlossaryTerm[]),
    nativeLanguage,
  });

  const src = path.join(ctx.tmp, `${job.job_id}.src`);
  const mp3 = path.join(ctx.tmp, `${job.job_id}.mp3`);
  const chunkDir = path.join(ctx.tmp, `${job.job_id}_chunks`);
  // 어디서 실패하든 임시 파일을 남기지 않는다. 예전엔 조각 전사 도중 실패하면
  // 조각 폴더가 그대로 남아 디스크를 먹었다. (2차 검토 1-3 '초과 시 정리')
  const cleanup = async () => {
    await fs.rm(src, { force: true }).catch(() => {});
    await fs.rm(mp3, { force: true }).catch(() => {});
    await fs.rm(chunkDir, { recursive: true, force: true }).catch(() => {});
  };

  try {
    await downloadAudio(ctx, ap, src);
    // 변환 전에 길이를 한 번 더 본다 — validate 를 건너뛰고 들어온 경우의 안전망.
    const pre = await ffprobeInfo(src);
    const preLim = checkDuration(pre.durationSec);
    if (!preLim.ok) throw new Error("DURATION_LIMIT:" + preLim.reason);

    await toWhisperMp3(src, mp3);
    const size = (await fs.stat(mp3)).size;
    // -fs 로 멈춘 경우까지 포함해 결과물 크기를 확인한다.
    if (size > MAX_CONVERTED_BYTES) {
      throw new Error(`CONVERTED_TOO_LARGE:${size} > ${MAX_CONVERTED_BYTES}`);
    }
    if (size <= 0) throw new Error("CONVERTED_EMPTY");

    let segments: Segment[];
    let language: string | null = null;
    let durationSec: number | null = null;

    if (size <= MAX_UPLOAD_BYTES) {
      const bytes = await fs.readFile(mp3);
      const r = await transcribeWithOpenAI({ audio: bytes, filename: "audio.mp3", apiKey: ctx.openaiKey, language: ctx.lang, prompt: hint });
      segments = r.segments; language = r.language; durationSec = r.durationSec;
    } else {
      const info = await ffprobeInfo(mp3);
      const chunkSec = planChunkSeconds(info.durationSec ?? 3600, MAX_UPLOAD_BYTES);
      // 유료 전사 호출 횟수의 상한 — **쪼개기 전에** 센다. (2차 검토 1-3)
      const planned = chunkCountFor(info.durationSec ?? 3600, chunkSec);
      const cc = checkChunkCount(planned);
      if (!cc.ok) throw new Error("CHUNK_LIMIT:" + cc.reason);
      await fs.mkdir(chunkDir, { recursive: true });
      const chunks = await splitMp3(mp3, chunkSec, chunkDir);
      // 실제로 생긴 조각 수도 확인한다(계산과 어긋날 수 있다).
      const cc2 = checkChunkCount(chunks.length);
      if (!cc2.ok) throw new Error("CHUNK_LIMIT:" + cc2.reason);
      const parts: { offsetSec: number; segments: Segment[] }[] = [];
      for (const c of chunks) {
        const bytes = await fs.readFile(c.path);
        const r = await transcribeWithOpenAI({ audio: bytes, filename: "chunk.mp3", apiKey: ctx.openaiKey, language: ctx.lang, prompt: hint });
        parts.push({ offsetSec: c.offsetSec, segments: r.segments });
        language = language ?? r.language;
      }
      segments = mergeSegments(parts);
      durationSec = info.durationSec;
      await fs.rm(chunkDir, { recursive: true, force: true });
    }

    // B-8: AI가 화자 역할을 미리 채움(관리자 검토·수정용). 실패해도 전사는 진행.
    //  - Whisper는 '목소리'로 화자를 못 나눔 → LLM이 '말 내용'으로 학생 발화만 골라냄.
    //  - 단일 강사 수업이므로 학생으로 명확히 판별되지 않은 구간은 '강사'가 기본값(관리자가 검토·수정).
    //    (기본값을 모름으로 두면 강사발화 지표가 비어 실제보다 부정확해짐)
    try {
      segments = await assignRolesWithOpenAI({ segments, apiKey: ctx.openaiKey, model: ctx.evalModel });
    } catch { /* 역할 추정 실패해도 아래 강사 기본값으로 진행 */ }
    segments = segments.map((s): Segment => (s.role === "student" ? s : { ...s, role: "teacher" }));
    const rolesAssigned = true;

    const fullText = fullTextOf(segments);
    const { error: trErr } = await ctx.admin.rpc("stt_write_transcript", {
      p_lecture_id: job.lecture_id, p_segments: segments, p_full_text: fullText, p_speakers: [], p_language: language,
    });
    if (trErr) throw new Error("WRITE_TRANSCRIPT_FAILED:" + trErr.message);
    return { segments: segments.length, language, durationSec, chunked: size > MAX_UPLOAD_BYTES, rolesAssigned };
  } finally {
    await cleanup();
  }
}

// analyze: 전사(교정본 우선) + 원본 길이로 지표 계산 → 기록. (LLM 아님·순수 계산)
export async function runAnalyze(ctx: Ctx, job: Job): Promise<Record<string, unknown>> {
  const [{ data: t }, { data: lec }] = await Promise.all([
    ctx.admin.from("transcripts").select("corrected_segments,segments").eq("lecture_id", job.lecture_id).maybeSingle(),
    ctx.admin.from("lectures").select("duration_seconds").eq("id", job.lecture_id).maybeSingle(),
  ]);
  const duration = (lec as { duration_seconds?: number } | null)?.duration_seconds ?? null;
  // 지표는 전사와 강의 길이만으로 나온다 — 오디오를 다시 읽지 않는다.
  const r = recomputeMetrics(t as { corrected_segments?: unknown; segments?: unknown } | null, duration);
  if ("skipped" in r) return { skipped: r.skipped };
  const { error: anErr } = await ctx.admin.rpc("job_write_analysis", {
    p_lecture_id: job.lecture_id, p_metrics: r.metrics,
    p_metrics_meta: { computedAt: new Date().toISOString(), source: "worker", segmentCount: r.segmentCount },
  });
  if (anErr) throw new Error("WRITE_ANALYSIS_FAILED:" + anErr.message);
  return { metrics: true, segmentCount: r.segmentCount };
}

// evaluate: 활성 루브릭 29항목 기준으로 OpenAI가 AI 초안 채점 → evaluations.ai_draft 기록.
//  - 근거 검증·자료없음 보류·프롬프트 주입 방어는 parseEvalResponse에서. 공개는 여전히 관리자 확정 필요.
//  - 긴 강의는 어댑터가 전사를 조각내어 따로 채점 후 병합(한 번에 물으면 모델이 전부 보류로 답해버림).
//  - 왜 보류됐는지(diag)를 로그와 ai_draft에 남긴다 — 없으면 원인을 추적할 수 없다.
export async function runEvaluate(ctx: Ctx, job: Job): Promise<Record<string, unknown>> {
  const [{ data: t }, { data: lec }, { data: rubric }] = await Promise.all([
    ctx.admin.from("transcripts").select("corrected_segments,segments").eq("lecture_id", job.lecture_id).maybeSingle(),
    ctx.admin.from("lectures").select("duration_seconds,plan_text,age_group,topic_id,instructor_id").eq("id", job.lecture_id).maybeSingle(),
    ctx.admin.from("rubrics").select("id,content").eq("is_active", true).maybeSingle(),
  ]);
  if (!rubric) throw new Error("NO_ACTIVE_RUBRIC");
  const content = (rubric as { content: { version?: number; items?: RubricItem[] } }).content;
  const rubricItems = content?.items ?? [];
  if (!rubricItems.length) return { skipped: "empty_rubric" };

  const raw = pickSegmentsRaw(t as { corrected_segments?: unknown; segments?: unknown } | null);
  if (raw == null) return { skipped: "no_transcript" };
  const segments = normalizeSegments(raw);
  const lecRow = lec as { duration_seconds?: number; plan_text?: string; age_group?: string; topic_id?: number; instructor_id?: string } | null;
  const duration = lecRow?.duration_seconds ?? null;
  const metrics = computeMetrics({ segments, durationSec: duration });

  // 강의계획서 본문 찾기:
  //  1순위 — 관리자가 이 강사의 '이 대상 × 이 영역'으로 등록해 둔 계획서(가장 최근 것)
  //  2순위 — 강사가 업로드 화면에서 직접 적어 넣은 내용(lectures.plan_text)
  // 파일(PDF·한글)은 AI가 읽을 수 없으므로 본문 텍스트만 쓴다. 둘 다 없으면 정직하게 보류.
  let planText: string | null = (lecRow?.plan_text ?? "").trim() || null;
  let planSource = planText ? "lecture" : "none";
  if (lecRow?.instructor_id && lecRow?.age_group && lecRow?.topic_id != null) {
    const { data: pl, error: plErr } = await ctx.admin
      .from("lecture_plans")
      .select("plan_text")
      .eq("instructor_id", lecRow.instructor_id)
      .eq("age_group", lecRow.age_group)
      .eq("topic_id", lecRow.topic_id)
      .not("plan_text", "is", null)
      .order("created_at", { ascending: false })
      .limit(1);
    if (plErr) throw new Error("READ_LECTURE_PLAN_FAILED:" + plErr.message);
    const adminPlan = ((pl ?? [])[0] as { plan_text?: string } | undefined)?.plan_text?.trim();
    if (adminPlan) { planText = adminPlan; planSource = "admin"; }   // 관리자 등록본 우선
  }

  const { doc, model, diag } = await evaluateWithOpenAI({
    rubricItems, rubricVersion: content.version ?? 1, segments, metrics,
    hasPlan: !!planText,
    planText,
    // 학습자 발화 필요 항목: '무조건 보류'가 아니라 전사에 실제 학생 발화가 있는지로 판단.
    hasStudentAudio: segments.some((s) => s.role === "student"),
    ageLabel: AGE_LABEL[lecRow?.age_group ?? ""] ?? null,
    apiKey: ctx.openaiKey, model: ctx.evalModel,
  });
  // 언제 만든 초안인지 문서 자체에 남긴다(컬럼 추가 없이).
  // 재채점한 초안이 '이미 공개한 내용보다 새 것'인지 판정하는 데 쓴다 — 이게 없으면
  // 검토 화면이 공개본(final)을 계속 보여줘서 재채점 결과를 볼 방법이 없다.
  const { error: wErr } = await ctx.admin.rpc("job_write_evaluation", {
    p_lecture_id: job.lecture_id, p_rubric_id: (rubric as { id: string }).id,
    p_ai_draft: { ...doc, generatedAt: new Date().toISOString() },
  });
  if (wErr) throw new Error("WRITE_EVALUATION_FAILED:" + wErr.message);

  // 사람이 읽는 진단 한 줄 — "왜 0개인지"를 다음부터는 로그만 보고 안다.
  console.log(
    `[evaluate:진단] ${job.lecture_id} 평가 ${diag.evaluated}/${rubricItems.length}` +
    ` · 계획서 ${planSource} · 물어본항목 ${diag.askedItems} · 조각 ${diag.chunks}${diag.failedChunks.length ? `(실패 ${diag.failedChunks.length})` : ""}` +
    ` · 보류[계획서없음 ${diag.blockedNoPlan} / 학생발화없음 ${diag.blockedNoStudent}]` +
    ` · 조각합계[응답누락 ${diag.perChunk.missingFromResponse} / 모델보류 ${diag.perChunk.modelSaidInsufficient}` +
    ` / 등급이상 ${diag.perChunk.badGrade} / 근거0 ${diag.perChunk.noValidEvidence}` +
    `(빈칸 ${diag.perChunk.evidenceOmitted} / 못읽음 ${diag.perChunk.evidenceUnreadable})]` +
    ` · 허위근거ID ${diag.perChunk.fakeEvidenceIds.length}${diag.truncated ? " · ⚠️응답잘림" : ""}` +
    ` · 말투어긋남 ${diag.perChunk.styleViolations}` +
    ` · 토큰 in ${diag.inputTokens}/out ${diag.outputTokens}`,
  );
  // ⚠️ 예전에는 못 읽은 근거의 '실제 모양'과 말투가 어긋난 '문장 표본'을 그대로 남겼다.
  //    둘 다 강의 전사에서 나온 실제 문장이다 — 수업 내용이고, 아동·학부모 이야기가
  //    섞일 수 있다. 워커 로그(Cloud Run·GitHub Actions)를 볼 수 있는 사람이면 누구나
  //    읽을 수 있었다. 진단에 필요한 것은 '무엇이 몇 건이냐'이지 본문이 아니다.
  //    종류와 건수만 남긴다. (전문가 최종 검토 2)
  // 건수는 위 한 줄 요약(근거0 · 말투어긋남)에 이미 들어 있다. 본문 표본은 수집하지 않는다.
  // 조각 실패는 오류 메시지라 본문이 아니지만, 모델 응답이 섞여 들어올 수 있어 건수만 센다.
  if (diag.failedChunks.length) {
    console.warn(`[evaluate:조각실패] ${job.lecture_id} ${diag.failedChunks.length}건`);
  }

  return { evaluated: diag.evaluated, total: doc.items.length, model, chunks: diag.chunks, truncated: diag.truncated, planSource };
}

export const HANDLERS: Record<string, (ctx: Ctx, job: Job) => Promise<Record<string, unknown>>> = {
  validate: runValidate, transcribe: runTranscribe, analyze: runAnalyze, evaluate: runEvaluate,
};
