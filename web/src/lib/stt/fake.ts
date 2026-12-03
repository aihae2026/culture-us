// T4 가짜 비동기 STT 어댑터 — 웹훅/콜백 인프라 검증용(실제 provider 붙이기 전).
// 실제 provider(assemblyai 등)도 이 인터페이스만 구현하면 교체됨.
import type { SttAdapter, SttResult, SubmitInput } from "./index";
import { STT_CAPS, normalizeSttSegments } from "./index";

// 콜백 인증: 커스텀 헤더 방식(AssemblyAI와 동일한 형태) — 헤더 이름/값 일치 확인.
export function makeFakeAdapter(secret: string): SttAdapter & { _emitPayload: (jobId: string, segs: unknown[]) => string } {
  const AUTH_HEADER = "x-stt-signature";
  return {
    name: "fake-async",
    capabilities: STT_CAPS.assemblyai, // 비동기·웹훅·화자 힌트 있는 형태로 흉내
    async submit(_input: SubmitInput) {
      return { providerJobId: "fake_" + Math.random().toString(36).slice(2, 10) };
    },
    async fetchStatus(_providerJobId: string) {
      return { status: "pending" as const };
    },
    verifyCallback(headers, _rawBody) {
      // 헤더 값이 비밀과 정확히 일치할 때만 수용(불일치/누락 → 거부)
      const got = headers[AUTH_HEADER] ?? headers[AUTH_HEADER.toUpperCase()];
      return !!got && got === secret;
    },
    parseWebhook(rawBody) {
      const body = JSON.parse(rawBody) as { job_id: string; status: string; segments?: unknown[]; language?: string | null };
      if (body.status !== "completed") return { providerJobId: body.job_id, status: "failed" as const };
      const { segments, speakers } = normalizeSttSegments((body.segments ?? []) as never);
      const result: SttResult = {
        provider: "fake-async", providerJobId: body.job_id,
        language: body.language ?? null, segments, speakers,
        durationSec: segments.length ? Math.max(...segments.map((s) => (Number.isFinite(s.end) ? s.end : 0))) : null,
      };
      return { providerJobId: body.job_id, status: "done" as const, result };
    },
    // 테스트 편의: 완료 payload 생성
    _emitPayload(jobId, segs) {
      return JSON.stringify({ job_id: jobId, status: "completed", language: "ko", segments: segs });
    },
  };
}
