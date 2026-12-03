// 즉시 실행 호출(kick) 테스트.
//
// 여기서 지키려는 것은 '호출이 성공하는가'가 아니라 **'실패해도 안전한가'** 다.
// 이 호출은 속도만 담당하고 정확성은 큐와 정각 실행이 담당하므로,
// 어떤 실패에서도 예외를 던지지 않아야 한다(던지면 업로드에 성공한 강사가 실패 화면을 본다).

import {
  readKickConfig, kickWorker, describeFailure, KICK_EVENT,
  type FetchLike,
} from "../src/lib/kick";

let pass = 0, fail = 0;
function ok(name: string, cond: boolean) {
  if (cond) { pass++; console.log("  ✅ " + name); }
  else { fail++; console.log("  ❌ " + name); }
}
function eq<T>(name: string, got: T, want: T) { ok(`${name} (${String(got)})`, got === want); }

// ── 설정 읽기 ───────────────────────────────────────────────
console.log("== 설정 읽기 ==");
{
  const r = readKickConfig({});
  eq("아무것도 없으면 missing", r.kind, "missing");
}
{
  const r = readKickConfig({ WORKER_DISPATCH_REPO: "  ", WORKER_DISPATCH_TOKEN: "" });
  eq("공백만 있어도 missing", r.kind, "missing");
}
{
  // 절반만 설정한 것은 '안 함'이 아니라 '틀림'이다 — 조용히 넘기면 영영 호출되지 않는다.
  const r = readKickConfig({ WORKER_DISPATCH_REPO: "a/b" });
  eq("토큰만 빠지면 invalid", r.kind, "invalid");
}
{
  const r = readKickConfig({ WORKER_DISPATCH_TOKEN: "t" });
  eq("저장소만 빠지면 invalid", r.kind, "invalid");
}
{
  const r = readKickConfig({ WORKER_DISPATCH_REPO: "소유자없음", WORKER_DISPATCH_TOKEN: "t" });
  eq("소유자/저장소 형식이 아니면 invalid", r.kind, "invalid");
}
{
  const r = readKickConfig({ WORKER_DISPATCH_REPO: "a/b/c", WORKER_DISPATCH_TOKEN: "t" });
  eq("슬래시가 둘이면 invalid", r.kind, "invalid");
}
{
  const r = readKickConfig({ WORKER_DISPATCH_REPO: " alswls9813-oss/cultureus_challenge ", WORKER_DISPATCH_TOKEN: " tok " });
  ok("정상 설정은 ok", r.kind === "ok");
  if (r.kind === "ok") {
    eq("저장소 앞뒤 공백 제거", r.config.repo, "alswls9813-oss/cultureus_challenge");
    eq("토큰 앞뒤 공백 제거", r.config.token, "tok");
    eq("이벤트 이름 고정", r.config.eventType, KICK_EVENT);
  }
}

// ── 호출 ────────────────────────────────────────────────────
async function main() {
  console.log("== 호출 ==");
  const CFG = { repo: "o/r", token: "secret-token", eventType: KICK_EVENT };

  function fakeFetch(res: { ok: boolean; status: number; body?: string; throws?: boolean }, spy?: { url?: string; init?: Parameters<FetchLike>[1] }): FetchLike {
    return async (url, init) => {
      if (spy) { spy.url = url; spy.init = init; }
      if (res.throws) throw new Error("네트워크 끊김");
      return { ok: res.ok, status: res.status, text: async () => res.body ?? "" };
    };
  }

  {
    const spy: { url?: string; init?: Parameters<FetchLike>[1] } = {};
    const r = await kickWorker(CFG, fakeFetch({ ok: true, status: 204 }, spy));
    ok("204는 성공", r.ok === true);
    eq("올바른 주소", spy.url, "https://api.github.com/repos/o/r/dispatches");
    eq("POST", spy.init?.method, "POST");
    ok("이벤트 이름을 본문에 담는다", (spy.init?.body ?? "").includes(KICK_EVENT));
    ok("토큰을 Authorization에 담는다", (spy.init?.headers["Authorization"] ?? "").includes("secret-token"));
    ok("토큰을 주소에 넣지 않는다", !(spy.url ?? "").includes("secret-token"));
    ok("토큰을 본문에 넣지 않는다", !(spy.init?.body ?? "").includes("secret-token"));
  }
  {
    const r = await kickWorker(CFG, fakeFetch({ ok: false, status: 401 }));
    ok("401은 실패로 보고", r.ok === false);
    eq("상태코드를 남김", r.status, 401);
    ok("사람이 읽을 사유가 있음", (r.reason ?? "").length > 0);
  }
  {
    const r = await kickWorker(CFG, fakeFetch({ ok: false, status: 404, body: "Not Found" }));
    ok("404도 던지지 않고 실패로 반환", r.ok === false);
  }
  {
    const r = await kickWorker(CFG, fakeFetch({ ok: false, status: 500, throws: false, body: "boom" }));
    ok("500도 던지지 않음", r.ok === false);
  }
  {
    // 가장 중요한 경우: 네트워크 자체가 죽어도 예외가 밖으로 나가면 안 된다.
    let threw = false;
    let r: Awaited<ReturnType<typeof kickWorker>> | null = null;
    try { r = await kickWorker(CFG, fakeFetch({ ok: false, status: 0, throws: true })); }
    catch { threw = true; }
    ok("네트워크 예외를 밖으로 던지지 않음", !threw);
    ok("실패로 보고", r?.ok === false);
    ok("사유를 남김", (r?.reason ?? "").length > 0);
  }
  {
    // 본문 읽기가 실패해도 마찬가지로 던지지 않아야 한다.
    const badBody: FetchLike = async () => ({
      ok: false, status: 403, text: async () => { throw new Error("본문 못 읽음"); },
    });
    let threw = false;
    let r: Awaited<ReturnType<typeof kickWorker>> | null = null;
    try { r = await kickWorker(CFG, badBody); } catch { threw = true; }
    ok("본문 읽기 실패도 던지지 않음", !threw);
    eq("상태코드는 남음", r?.status, 403);
  }
}

// ── 실패 설명 ───────────────────────────────────────────────
console.log("== 실패 설명 ==");
ok("401 설명에 토큰 언급", describeFailure(401, "").includes("토큰"));
ok("403 설명에 권한 언급", describeFailure(403, "").includes("권한"));
ok("404 설명에 저장소 언급", describeFailure(404, "").includes("저장소"));
ok("422 설명에 워크플로 언급", describeFailure(422, "").includes("워크플로"));
ok("모르는 상태코드도 설명을 만든다", describeFailure(418, "teapot").includes("418"));
ok("본문이 길어도 잘라서 담는다", describeFailure(500, "x".repeat(1000)).length < 300);

main().then(() => {
  console.log(`\n요약: 통과 ${pass}/${pass + fail}`);
  if (fail) process.exit(1);
}, (e) => { console.error(e); process.exit(1); });
