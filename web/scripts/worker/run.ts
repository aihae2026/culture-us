// A-3 처리기 진입점 — 큐를 비울 때까지 단계별로 claim→처리→complete/fail. GitHub Actions가 주기 실행.
// 실행: cd web && npx tsx scripts/worker/run.ts
// 필요 env(서버 비밀): SUPABASE_URL(또는 NEXT_PUBLIC_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY
// 선택: STT_LANG(기본 ko), WORKER_MAX_PER_STAGE(기본 50)
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { HANDLERS, type Ctx, type Job } from "./stages";
import { purgePendingObjects, type PurgeClient } from "../../src/lib/storage-purge";
import { AUDIO_RETENTION_DAYS } from "../../src/lib/privacy";
import { readAlertConfig, buildAlertMail, sendAlert, type Failure, type FetchLike as AlertFetch } from "../../src/lib/alert";

const STAGES = ["validate", "transcribe", "analyze", "evaluate"] as const;
const LEASE_SEC = 300;
const HEARTBEAT_MS = 60_000;

function env(name: string, alt?: string): string {
  const v = process.env[name] ?? (alt ? process.env[alt] : undefined);
  if (!v) { console.error(`환경변수 ${name}${alt ? `(또는 ${alt})` : ""} 가 필요해요.`); process.exit(2); }
  return v;
}

async function main() {
  const url = env("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  const openaiKey = env("OPENAI_API_KEY");
  const lang = process.env.STT_LANG || "ko";
  const evalModel = process.env.LLM_MODEL || undefined; // 미지정 시 어댑터 기본(gpt-4o-mini)
  const maxPerStage = Number(process.env.WORKER_MAX_PER_STAGE || 50);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "cultureus-worker-"));
  const ctx: Ctx = { admin, openaiKey, tmp, lang, evalModel };

  // 멈춘 실행 회수(옛 토큰 무효화 → 늦은 결과 거부)
  await admin.rpc("reclaim_expired_jobs");

  const summary: Record<string, { done: number; failed: number }> = {};
  const failures: Failure[] = [];   // 알림에 실을 실패 내역(건수만으로는 원인을 알 수 없다)
  try {
    for (const stage of STAGES) {
      summary[stage] = { done: 0, failed: 0 };
      for (let i = 0; i < maxPerStage; i++) {
        const { data: claimed, error } = await admin.rpc("claim_job", { p_stage: stage, p_worker: `gha-${process.pid}`, p_lease_seconds: LEASE_SEC });
        if (error) { console.error(`[${stage}] claim 오류:`, error.message); break; }
        const job = (Array.isArray(claimed) ? claimed[0] : claimed) as Job | undefined;
        if (!job) break; // 대기 작업 없음 또는 동시상한 도달

        const hb = setInterval(() => {
          admin.rpc("heartbeat_job", { p_job_id: job.job_id, p_token: job.execution_token, p_lease_seconds: LEASE_SEC });
        }, HEARTBEAT_MS);
        try {
          const result = await HANDLERS[stage](ctx, job);
          const { data: ok } = await admin.rpc("complete_job", { p_job_id: job.job_id, p_token: job.execution_token, p_result: result });
          if (ok) { summary[stage].done++; console.log(`[${stage}] ✓ ${job.lecture_id}`, JSON.stringify(result)); }
          else console.log(`[${stage}] (회수됨: 결과 버림) ${job.lecture_id}`);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          await admin.rpc("fail_job", { p_job_id: job.job_id, p_token: job.execution_token, p_error: msg, p_backoff_base: 30 });
          summary[stage].failed++;
          failures.push({ stage, lectureId: job.lecture_id, error: msg });
          console.error(`[${stage}] ✗ ${job.lecture_id}: ${msg}`);
        } finally {
          clearInterval(hb);
        }
      }
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }

  // 보유기간이 지난 녹음 원본을 파기 대기표로 옮긴다(개인정보 처리방침에 적은 약속).
  // 지우는 건 녹음 원본뿐이고 전사문·리포트는 그대로 둔다.
  try {
    const { data: ret, error: retErr } = await admin.rpc("purge_expired_audio", { p_days: AUDIO_RETENTION_DAYS, p_limit: 200 });
    if (retErr) console.error("[보유기간] 실패:", retErr.message);
    else {
      const n = (ret as { purged?: number } | null)?.purged ?? 0;
      if (n > 0) console.log(`[보유기간] ${AUDIO_RETENTION_DAYS}일 지난 녹음 ${n}건을 파기 대기로 옮김`);
    }
  } catch (e) {
    console.error("[보유기간] 처리 실패:", e instanceof Error ? e.message : String(e));
  }

  // 파기 대기표 회수 — 강의 삭제 시 웹에서 즉시 지우지만, 실패했거나 브라우저가 꺼졌을 수 있다.
  // 여기서 한 번 더 훑어 '지우기로 한 파일이 영영 남는 일'을 막는다(개인정보 파기 의무).
  try {
    const purged = await purgePendingObjects(admin as unknown as PurgeClient);
    if (purged.pending > 0 || purged.errors.length) {
      console.log(`[파기] 대기 ${purged.pending} · 삭제 ${purged.purged} · 실패 ${purged.failed}`);
      if (purged.errors.length) console.error("[파기:오류]", purged.errors.join(" | "));
    }
  } catch (e) {
    console.error("[파기] 대기표 처리 실패:", e instanceof Error ? e.message : String(e));
  }

  console.log("\n=== 처리 요약 ===");
  for (const stage of STAGES) console.log(`${stage}: 완료 ${summary[stage].done} · 실패 ${summary[stage].failed}`);
  const anyFail = STAGES.some((s) => summary[s].failed > 0);

  // 실패가 있으면 메일로 알린다. 관리자가 화면을 보고 있지 않아도 문제가 도달해야 한다.
  // 알림 실패가 워커를 죽이지 않도록 어떤 경우에도 던지지 않는다(처리가 본체, 알림은 곁가지).
  if (failures.length) {
    const cfg = readAlertConfig(process.env);
    if (cfg.kind === "invalid") {
      console.error("[알림] 설정 오류:", cfg.reason);
    } else if (cfg.kind === "ok") {
      const mail = buildAlertMail(failures, process.env.APP_URL);
      const r = await sendAlert(cfg.config, mail, fetch as unknown as AlertFetch);
      console.log(r.ok ? `[알림] 실패 ${failures.length}건을 메일로 알렸어요.`
                       : `[알림] 메일 발송 실패: ${r.status ?? "-"} ${r.reason ?? ""}`);
    }
  }

  process.exit(anyFail ? 1 : 0);
}

main().catch((e) => { console.error("워커 치명적 오류:", e); process.exit(1); });
