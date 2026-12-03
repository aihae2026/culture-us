// 업로드 직후 워커를 '즉시' 깨우는 호출.
//
// 왜 필요한가:
//   워커는 매시 정각에만 돌아서, 강사가 강의를 올리고 최대 1~2시간을 기다렸다
//   (GitHub 무료 스케줄 지각까지 겹치면 실측 +117분). 올리자마자 처리가 시작되게 한다.
//
// 왜 실패해도 되는가 — 이 파일 전체의 설계 근거:
//   작업은 이 호출과 무관하게 이미 DB(jobs)에 등록돼 있다(register_upload가 업로드와
//   같은 트랜잭션에서 넣는다). 즉 이 호출은 '정확성'이 아니라 '속도'만 담당한다.
//   정각 실행이 안전망으로 그대로 남아 있으므로, 여기서 실패해도 놓치는 강의는 없다.
//   그래서 이 파일의 함수는 **절대 예외를 던지지 않는다** — 업로드에 성공한 강사에게
//   "실패했다"는 화면을 보여주면 안 되기 때문이다. 실패는 로그로만 남긴다.
//
// 몰려도 안전한 이유:
//   워크플로에 concurrency group이 걸려 있어 동시에 한 번만 돈다. 여러 명이 동시에
//   올려 호출이 여러 번 가도 실행은 1개(+대기 1개)로 합쳐지고, 워커는 한 번에 큐를
//   통째로 비우므로(단계당 최대 50건) 합쳐져도 빠지는 강의가 없다.

export const KICK_EVENT = "process-queue";
const GITHUB_API = "https://api.github.com";

export type KickConfig = { repo: string; token: string; eventType: string };

// 설정을 읽은 결과를 세 가지로 구분한다.
//  - missing : 아예 설정하지 않음(정상 상태). 조용히 넘어가고 정각 실행에 맡긴다.
//  - invalid : 설정은 했는데 형식이 틀림. **조용히 넘어가면 안 된다** — 설정한 사람은
//              되는 줄 알고 있는데 영영 호출되지 않는 상태가 되므로 로그로 알려야 한다.
//  - ok      : 사용 가능.
export type KickConfigResult =
  | { kind: "ok"; config: KickConfig }
  | { kind: "missing" }
  | { kind: "invalid"; reason: string };

const REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

export function readKickConfig(env: Record<string, string | undefined>): KickConfigResult {
  const repo = (env.WORKER_DISPATCH_REPO ?? "").trim();
  const token = (env.WORKER_DISPATCH_TOKEN ?? "").trim();
  if (!repo && !token) return { kind: "missing" };
  if (!repo) return { kind: "invalid", reason: "WORKER_DISPATCH_REPO가 비어 있어요." };
  if (!token) return { kind: "invalid", reason: "WORKER_DISPATCH_TOKEN이 비어 있어요." };
  if (!REPO_RE.test(repo)) {
    return { kind: "invalid", reason: "WORKER_DISPATCH_REPO는 '소유자/저장소' 형식이어야 해요." };
  }
  return { kind: "ok", config: { repo, token, eventType: KICK_EVENT } };
}

export type KickResult = { ok: boolean; status?: number; reason?: string };

// 테스트에서 진짜 네트워크를 쓰지 않도록 필요한 부분만 받는다.
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

// 실패 원인을 사람이 읽을 수 있게. 토큰은 절대 포함하지 않는다.
export function describeFailure(status: number, body: string): string {
  const head = (body ?? "").slice(0, 200).replace(/\s+/g, " ").trim();
  if (status === 401) return "토큰이 잘못됐거나 만료됐어요(401).";
  if (status === 403) return "토큰에 Actions 실행 권한이 없어요(403).";
  if (status === 404) return "저장소를 찾을 수 없거나 토큰이 그 저장소에 접근할 수 없어요(404).";
  if (status === 422) return "워크플로가 repository_dispatch를 받지 않도록 되어 있어요(422).";
  return `GitHub이 ${status}로 응답했어요.${head ? " " + head : ""}`;
}

export async function kickWorker(cfg: KickConfig, fetchImpl: FetchLike): Promise<KickResult> {
  try {
    const res = await fetchImpl(`${GITHUB_API}/repos/${cfg.repo}/dispatches`, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${cfg.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ event_type: cfg.eventType }),
    });
    if (res.ok) return { ok: true, status: res.status };
    let body = "";
    try { body = await res.text(); } catch { /* 본문을 못 읽어도 상태코드만으로 충분하다 */ }
    return { ok: false, status: res.status, reason: describeFailure(res.status, body) };
  } catch (e) {
    // 네트워크 자체가 실패한 경우. 던지지 않는다.
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}
