// 실패 알림 테스트.
// 지키려는 것: ① 알림 실패가 워커를 죽이지 않는다 ② 키가 새지 않는다
//              ③ 설정을 '안 함'과 '틀림'으로 구분한다 ④ 메일이 읽을 만하다

import {
  readAlertConfig, buildAlertMail, sendAlert, emailAddressOf,
  type Failure, type FetchLike,
} from "../src/lib/alert";

let pass = 0, fail = 0;
function ok(name: string, cond: boolean) {
  if (cond) { pass++; console.log("  ✅ " + name); }
  else { fail++; console.log("  ❌ " + name); }
}
function eq<T>(name: string, got: T, want: T) { ok(`${name} (${String(got)})`, got === want); }

const FULL = {
  RESEND_API_KEY: "re_secret", ALERT_FROM: "CULTURE:US <no-reply@edu-psbfk.com>", ALERT_TO: "a@b.com",
};

console.log("== 설정 읽기 ==");
eq("아무것도 없으면 missing", readAlertConfig({}).kind, "missing");
eq("키만 빠지면 invalid", readAlertConfig({ ALERT_FROM: "a@b.com", ALERT_TO: "c@d.com" }).kind, "invalid");
eq("받는 사람이 없으면 invalid", readAlertConfig({ RESEND_API_KEY: "k", ALERT_FROM: "a@b.com" }).kind, "invalid");
eq("보내는 주소가 형식이 아니면 invalid", readAlertConfig({ ...FULL, ALERT_FROM: "주소아님" }).kind, "invalid");
eq("받는 주소가 형식이 아니면 invalid", readAlertConfig({ ...FULL, ALERT_TO: "a@b.com, 이상한값" }).kind, "invalid");
{
  const r = readAlertConfig(FULL);
  ok("정상 설정은 ok", r.kind === "ok");
  if (r.kind === "ok") eq("받는 사람 1명", r.config.to.length, 1);
}
{
  const r = readAlertConfig({ ...FULL, ALERT_TO: " a@b.com , c@d.com ,, " });
  ok("쉼표로 여러 명", r.kind === "ok");
  if (r.kind === "ok") {
    eq("빈 칸은 버림", r.config.to.length, 2);
    eq("앞뒤 공백 제거", r.config.to[0], "a@b.com");
  }
}
eq("이름 <주소> 에서 주소만 뽑음", emailAddressOf("CULTURE:US <x@y.com>"), "x@y.com");
eq("주소만 있으면 그대로", emailAddressOf(" x@y.com "), "x@y.com");

console.log("== 메일 내용 ==");
const FAILS: Failure[] = [
  { stage: "transcribe", lectureId: "lec-1", error: "OpenAI 429 rate limit" },
  { stage: "evaluate", lectureId: "lec-2", error: "NO_ACTIVE_RUBRIC" },
];
{
  const m = buildAlertMail(FAILS, "https://app.example.com/");
  ok("제목에 건수", m.subject.includes("2"));
  ok("단계를 한국어로", m.text.includes("전사"));
  ok("강의 id 포함", m.text.includes("lec-1") && m.text.includes("lec-2"));
  ok("원인 포함", m.text.includes("429") && m.text.includes("NO_ACTIVE_RUBRIC"));
  ok("현황 화면 링크", m.text.includes("/admin/queue"));
  ok("주소 끝 슬래시 중복 없음", !m.text.includes("com//admin"));
}
{
  const m = buildAlertMail(FAILS);
  ok("앱 주소가 없어도 만들어짐", m.text.length > 0);
  ok("링크는 넣지 않음", !m.text.includes("http"));
}
{
  // 오류 메시지가 아주 길어도 메일이 읽기 어려워지면 안 된다.
  const m = buildAlertMail([{ stage: "evaluate", lectureId: "x", error: "e".repeat(5000) }]);
  ok("긴 오류는 잘라서 담음", m.text.length < 1200);
}
{
  // 줄바꿈이 섞인 오류가 목록을 망가뜨리면 안 된다.
  const m = buildAlertMail([{ stage: "evaluate", lectureId: "x", error: "첫줄\n둘째줄\n셋째줄" }]);
  eq("오류는 한 줄로 접힘", m.text.split("\n").filter((l) => l.includes("첫줄")).length, 1);
}

console.log("== 발송 ==");
const CFG = { apiKey: "re_secret", from: "a@b.com", to: ["c@d.com"] };
const MAIL = { subject: "s", text: "t" };

function fakeFetch(res: { ok: boolean; status: number; body?: string; throws?: boolean }, spy?: { url?: string; init?: Parameters<FetchLike>[1] }): FetchLike {
  return async (url, init) => {
    if (spy) { spy.url = url; spy.init = init; }
    if (res.throws) throw new Error("네트워크 끊김");
    return { ok: res.ok, status: res.status, text: async () => res.body ?? "" };
  };
}

async function main() {
  {
    const spy: { url?: string; init?: Parameters<FetchLike>[1] } = {};
    const r = await sendAlert(CFG, MAIL, fakeFetch({ ok: true, status: 200 }, spy));
    ok("성공", r.ok === true);
    ok("Resend 주소로", (spy.url ?? "").includes("api.resend.com"));
    ok("키는 헤더에만", (spy.init?.headers["Authorization"] ?? "").includes("re_secret"));
    ok("키가 주소에 안 들어감", !(spy.url ?? "").includes("re_secret"));
    ok("키가 본문에 안 들어감", !(spy.init?.body ?? "").includes("re_secret"));
  }
  {
    const r = await sendAlert(CFG, MAIL, fakeFetch({ ok: false, status: 422, body: "domain not verified" }));
    ok("실패를 실패로 보고", r.ok === false);
    eq("상태코드", r.status, 422);
    ok("사유를 남김", (r.reason ?? "").includes("domain"));
  }
  {
    // 가장 중요: 알림이 터져도 워커가 죽으면 안 된다.
    let threw = false;
    let r: Awaited<ReturnType<typeof sendAlert>> | null = null;
    try { r = await sendAlert(CFG, MAIL, fakeFetch({ ok: false, status: 0, throws: true })); }
    catch { threw = true; }
    ok("네트워크 예외를 던지지 않음", !threw);
    ok("실패로 보고", r?.ok === false);
  }
  {
    const badBody: FetchLike = async () => ({
      ok: false, status: 500, text: async () => { throw new Error("본문 못 읽음"); },
    });
    let threw = false;
    try { await sendAlert(CFG, MAIL, badBody); } catch { threw = true; }
    ok("본문 읽기 실패도 던지지 않음", !threw);
  }
}

main().then(() => {
  console.log(`\n요약: 통과 ${pass}/${pass + fail}`);
  if (fail) process.exit(1);
}, (e) => { console.error(e); process.exit(1); });
