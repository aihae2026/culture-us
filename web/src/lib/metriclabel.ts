// 지표 한 칸에 무엇을 적을지 정한다.
//
// 왜 따로 빼는가:
//   값이 없을 때 그냥 '미계산'이라고만 쓰면, 보는 사람은 **무엇을 해야 하는지 알 수 없다.**
//   값이 없는 이유는 서로 다르고, 해야 할 일도 다르다:
//     · 아직 분석 전      → 기다리면 된다
//     · 예전 방식으로 계산 → [지표 다시 재기]를 누르면 된다
//     · 화자 구분이 안 됨  → 화자 확인을 저장하면 된다
//     · 질문이 없었음      → 할 일이 없다. 그게 사실이다
//   관리자 화면과 강사 화면이 서로 다른 말을 하지 않도록 한곳에서 정한다.

export type WaitFields = {
  waitAvgSec?: number | null;
  questionWaits?: number | null;
};

export type MetricLabel = { text: string; ok: boolean };   // ok=false면 값이 아니라 '상태'

/** 질문 후 대기 칸에 적을 말 */
export function waitLabel(m: WaitFields, hasMetrics: boolean): MetricLabel {
  if (!hasMetrics) return { text: "분석 전", ok: false };

  // 키 자체가 없다 = 이 지표가 생기기 전에 계산된 값이다.
  // '미계산'이라고 쓰면 고장으로 오해한다 — 실제로는 다시 누르기만 하면 된다.
  if (m.waitAvgSec === undefined && m.questionWaits === undefined) {
    return { text: "다시 재기 필요", ok: false };
  }
  // 화자(강사/학생) 구분이 없으면 '강사의 질문'을 고를 수 없다.
  if (m.questionWaits === null) return { text: "화자 구분 전", ok: false };
  // 질문이 없었거나, 질문이 모두 강의 맨 끝이라 뒤를 잴 수 없었다. 0이 아니라 '없음'이다.
  if (!m.questionWaits) return { text: "질문 없음", ok: false };

  if (typeof m.waitAvgSec === "number") return { text: `${m.waitAvgSec}초`, ok: true };
  return { text: "질문 없음", ok: false };
}

/** 질문 횟수·참여 유도처럼 '강사 발화를 세는' 칸에 적을 말 */
export function countLabel(v: number | null | undefined, hasMetrics: boolean, unit = "회"): MetricLabel {
  if (!hasMetrics) return { text: "분석 전", ok: false };
  if (v === undefined) return { text: "다시 재기 필요", ok: false };   // 이 지표가 생기기 전에 계산된 값
  if (v === null) return { text: "화자 구분 전", ok: false };          // 강사 발화를 고를 수 없다
  return { text: `${v}${unit}`, ok: true };
}
