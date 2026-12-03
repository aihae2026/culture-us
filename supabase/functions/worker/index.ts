// T3 작업 일꾼(worker) — Supabase Edge Function (Deno)
// 역할: Cron/pg_net가 깨우면 대기 작업을 원자적으로 claim → 처리 → heartbeat → complete/fail.
// 인증: 내부 비밀(Authorization: Bearer <worker_invoke>) 검증. service_role 키로 내부 RPC 호출.
// provider: PROVIDER=fake 이면 가짜 결과(테스트용). 실제 STT/분석은 별도 배선(미구현).
//
// 배포:  supabase functions deploy worker --no-verify-jwt
// 필요 env(Secrets):  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, WORKER_INVOKE_SECRET, PROVIDER=fake
// ⚠️ service_role 키·내부 비밀은 서버(Edge) 환경변수로만. 브라우저/로그 노출 금지.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const INVOKE_SECRET = Deno.env.get("WORKER_INVOKE_SECRET")!;
const PROVIDER = Deno.env.get("PROVIDER") ?? "fake";
const STAGES = ["validate", "transcribe", "analyze", "evaluate"] as const;
type Stage = (typeof STAGES)[number];

const admin = createClient(URL_, SERVICE_KEY, { auth: { persistSession: false } });

// ── 가짜 provider(테스트용): 단계별로 결정적 결과 반환 ──────────
async function runFake(stage: Stage): Promise<Record<string, unknown>> {
  await new Promise((r) => setTimeout(r, 50)); // 처리 흉내
  if (stage === "validate") return { codecOk: true, durationSec: 12 };
  if (stage === "transcribe") return { segments: 1, note: "fake transcript" };
  if (stage === "analyze") return { metrics: { wpm: 100 } };
  return { draft: true };
}
// 실제 provider 자리(미구현): STT/분석/평가 API 호출을 여기에 배선.
async function runReal(_stage: Stage): Promise<Record<string, unknown>> {
  throw new Error("REAL_PROVIDER_NOT_WIRED"); // ④ 미구현: 실제 STT 연동 필요
}

async function processOne(stage: Stage): Promise<"done" | "empty" | "error"> {
  const worker = `edge-${crypto.randomUUID().slice(0, 8)}`;
  const { data: claimed, error: ce } = await admin.rpc("claim_job", {
    p_stage: stage, p_worker: worker, p_lease_seconds: 120,
  });
  if (ce) { console.error("claim error", ce.message); return "error"; }
  const job = Array.isArray(claimed) ? claimed[0] : claimed;
  if (!job) return "empty"; // 대기 작업 없음 또는 동시상한 도달

  // 처리 중 주기적 heartbeat(긴 작업이 회수되지 않도록)
  const hb = setInterval(() => {
    admin.rpc("heartbeat_job", { p_job_id: job.job_id, p_token: job.execution_token, p_lease_seconds: 120 });
  }, 45_000);
  try {
    const result = PROVIDER === "fake" ? await runFake(stage) : await runReal(stage);
    clearInterval(hb);
    const { data: ok } = await admin.rpc("complete_job", {
      p_job_id: job.job_id, p_token: job.execution_token, p_result: result,
    });
    // ok=false면 리스 만료로 회수된 것 → 결과 버림(오래된 결과 쓰기 거부됨)
    return ok ? "done" : "empty";
  } catch (e) {
    clearInterval(hb);
    await admin.rpc("fail_job", {
      p_job_id: job.job_id, p_token: job.execution_token,
      p_error: e instanceof Error ? e.message : String(e), p_backoff_base: 30,
    });
    return "error";
  }
}

Deno.serve(async (req) => {
  // 내부 인증(별도 인증): 내부 비밀 없이는 실행 불가
  const auth = req.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${INVOKE_SECRET}`) {
    return new Response("unauthorized", { status: 401 });
  }
  // 회수 먼저(멈춘 실행 정리) 후, 각 단계를 한 바퀴 처리
  await admin.rpc("reclaim_expired_jobs");
  const summary: Record<string, number> = {};
  for (const stage of STAGES) {
    let n = 0;
    for (let i = 0; i < 5; i++) { // 한 번 깨울 때 단계당 최대 5건
      const r = await processOne(stage);
      if (r === "empty") break;
      if (r === "done") n++;
    }
    summary[stage] = n;
  }
  return Response.json({ ok: true, processed: summary, provider: PROVIDER });
});
