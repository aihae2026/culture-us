// 강의 자가평가 — 3단계(좋음·보통·아쉬움) + 수업시간 예/아니오 + 이슈 서술.
export type Rating = "good" | "ok" | "bad";
export const RATINGS: { v: Rating; label: string }[] = [
  { v: "good", label: "좋음" }, { v: "ok", label: "보통" }, { v: "bad", label: "아쉬움" },
];
// 3단계 항목
export const RATING_FIELDS = [
  { key: "tools", label: "교구 준비 정도" },
  { key: "participation", label: "아동 참여도" },
  { key: "cooperation", label: "기관 협조도" },
] as const;
export type RatingKey = (typeof RATING_FIELDS)[number]["key"];

export type SelfEval = {
  time_kept: "yes" | "no" | null;   // 수업시간 준수
  tools: Rating | null;
  participation: Rating | null;
  cooperation: Rating | null;
  issue: string;                    // 교육 관련 이슈(서술)
};

export function emptySelfEval(): SelfEval {
  return { time_kept: null, tools: null, participation: null, cooperation: null, issue: "" };
}

// 저장 전 정규화 + 검증: 허용값만 통과, 나머지는 null(임의값 안 만듦). 반환 = {value, errors}.
export function normalizeSelfEval(raw: Partial<SelfEval>): { value: SelfEval; errors: string[] } {
  const errors: string[] = [];
  const rate = (v: unknown, field: string): Rating | null => {
    if (v == null || v === "") return null;
    if (v === "good" || v === "ok" || v === "bad") return v;
    errors.push(`${field} 값 오류`); return null;
  };
  const tk = raw.time_kept;
  const time_kept = tk === "yes" || tk === "no" ? tk : (tk == null || tk === "" ? null : (errors.push("수업시간 값 오류"), null));
  const value: SelfEval = {
    time_kept,
    tools: rate(raw.tools, "교구 준비"),
    participation: rate(raw.participation, "아동 참여도"),
    cooperation: rate(raw.cooperation, "기관 협조도"),
    issue: typeof raw.issue === "string" ? raw.issue.trim() : "",
  };
  return { value, errors };
}

// 완성도(선택): 몇 개 채웠는지 — 안내용(강제 아님).
export function selfEvalFilled(s: SelfEval): number {
  let n = 0;
  if (s.time_kept) n++;
  for (const f of RATING_FIELDS) if (s[f.key]) n++;
  if (s.issue.trim()) n++;
  return n;
}
