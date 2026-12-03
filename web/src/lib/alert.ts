// 실패 알림 — 처리가 실패했을 때 관리자에게 메일로 먼저 알린다.
//
// 왜 필요한가:
//   처리 현황 화면을 만들었지만, 그건 '보러 갔을 때' 보인다. 강사가 올린 강의가 밤새
//   실패해 있어도 아무도 모르면 다음 날 강사가 "제 리포트는요?"라고 물어보고 나서야 안다.
//   관리자가 아무 화면도 안 보고 있어도 문제가 도달해야 한다.
//
// 왜 Resend인가:
//   이미 쓰고 있고 도메인 인증까지 끝나 있다(edu-psbfk.com). 새로 붙일 것이 없다.
//   그리고 이 알림은 **클라우드를 옮겨도 그대로 쓰인다** — 어디서 돌든 HTTP 호출 하나다.
//
// 설계 원칙(kick.ts와 동일):
//   알림 전송 실패가 워커를 죽이면 안 된다. 알림은 곁가지고 처리가 본체다.
//   그래서 이 파일의 함수는 **절대 예외를 던지지 않는다**. 실패는 로그로만 남긴다.

const RESEND_API = "https://api.resend.com/emails";

export type AlertConfig = { apiKey: string; from: string; to: string[] };

export type AlertConfigResult =
  | { kind: "ok"; config: AlertConfig }
  | { kind: "missing" }                    // 설정 안 함 — 조용히 넘어간다
  | { kind: "invalid"; reason: string };   // 설정했는데 틀림 — 알려야 한다

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// from은 "이름 <주소>" 형태도 허용한다. 주소 부분만 검사한다.
export function emailAddressOf(s: string): string {
  const m = s.match(/<([^>]+)>/);
  return (m ? m[1] : s).trim();
}

export function readAlertConfig(env: Record<string, string | undefined>): AlertConfigResult {
  const apiKey = (env.RESEND_API_KEY ?? "").trim();
  const from = (env.ALERT_FROM ?? "").trim();
  const toRaw = (env.ALERT_TO ?? "").trim();
  if (!apiKey && !from && !toRaw) return { kind: "missing" };
  if (!apiKey) return { kind: "invalid", reason: "RESEND_API_KEY가 비어 있어요." };
  if (!from) return { kind: "invalid", reason: "ALERT_FROM이 비어 있어요." };
  if (!EMAIL_RE.test(emailAddressOf(from))) return { kind: "invalid", reason: "ALERT_FROM의 주소 형식이 올바르지 않아요." };
  const to = toRaw.split(",").map((s) => s.trim()).filter(Boolean);
  if (!to.length) return { kind: "invalid", reason: "ALERT_TO가 비어 있어요." };
  const bad = to.find((t) => !EMAIL_RE.test(t));
  if (bad) return { kind: "invalid", reason: `ALERT_TO에 주소 형식이 아닌 값이 있어요: ${bad}` };
  return { kind: "ok", config: { apiKey, from, to } };
}

export type Failure = { stage: string; lectureId: string; error: string };

export type AlertMail = { subject: string; text: string };

const STAGE_KO: Record<string, string> = {
  validate: "업로드 검증", transcribe: "전사(받아쓰기)", analyze: "지표 계산", evaluate: "AI 채점",
};

/** 사람이 읽고 바로 판단할 수 있는 본문을 만든다. 로그를 그대로 붙이지 않는다. */
export function buildAlertMail(failures: Failure[], appUrl?: string): AlertMail {
  const n = failures.length;
  const subject = `[CULTURE:US] 강의 처리 실패 ${n}건`;
  const lines: string[] = [];
  lines.push(`강의 처리 중 ${n}건이 실패했어요.`);
  lines.push("");
  for (const f of failures) {
    lines.push(`• ${STAGE_KO[f.stage] ?? f.stage} — 강의 ${f.lectureId}`);
    // 오류 메시지는 길 수 있다. 메일이 읽기 어려워지지 않게 자른다.
    lines.push(`  원인: ${(f.error ?? "").replace(/\s+/g, " ").slice(0, 300)}`);
  }
  lines.push("");
  lines.push("자동으로 몇 번 더 시도하지만, 계속 실패하면 관리자 확인이 필요해요.");
  if (appUrl) lines.push(`처리 현황: ${appUrl.replace(/\/+$/, "")}/admin/queue`);
  return { subject, text: lines.join("\n") };
}

export type SendResult = { ok: boolean; status?: number; reason?: string };

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

export async function sendAlert(cfg: AlertConfig, mail: AlertMail, fetchImpl: FetchLike): Promise<SendResult> {
  try {
    const res = await fetchImpl(RESEND_API, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: cfg.from, to: cfg.to, subject: mail.subject, text: mail.text }),
    });
    if (res.ok) return { ok: true, status: res.status };
    let body = "";
    try { body = await res.text(); } catch { /* 본문을 못 읽어도 상태코드로 충분 */ }
    return { ok: false, status: res.status, reason: (body || "").replace(/\s+/g, " ").slice(0, 200) };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}
