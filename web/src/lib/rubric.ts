// 29항목 평가체계 공용 타입·헬퍼

export type Grade = "우수" | "양호" | "보통" | "개선필요";
export const GRADES: Grade[] = ["우수", "양호", "보통", "개선필요"];

export type Evaluability = "audio_only" | "needs_plan" | "needs_student_audio" | "audio_limited";
export const EVALUABILITY_LABEL: Record<Evaluability, string> = {
  audio_only: "음성만으로 평가",
  needs_plan: "강의계획서 필요",
  needs_student_audio: "학습자 발화 필요",
  audio_limited: "음성만으로는 제한적",
};

export type RubricItem = {
  id: string; domain: string; sub: string; topic: string; name: string;
  intent: string; audioEvidence: string; evaluability: Evaluability;
  ageDependent?: boolean; planLinked?: boolean; contextRequired?: boolean;
};
export type RubricContent = { version: number; title: string; gradeScale: string[]; insufficientLabel: string; items: RubricItem[] };

export type Ev = { text: string; sec: number };
export type ItemResult = {
  id: string;
  status: "evaluated" | "insufficient";
  score: number | null;
  grade: Grade | null;
  summary: string;
  positiveEvidence: Ev[];
  negativeEvidence: Ev[];
  reasoning: string;
  feedback: string;
};
// diag: 채점 실행 진단 기록(왜 보류됐는지·응답이 잘렸는지 등). 표시용이 아니라 원인 추적용.
// generatedAt: AI 초안을 만든 시각(워커가 기록). 공개본보다 새 초안인지 판정하는 데 쓴다.
export type EvalDoc = { rubricVersion: number; items: ItemResult[]; overall: { summary: string; score?: number | null }; diag?: unknown; generatedAt?: string };

export type MergedItem = RubricItem & { result: ItemResult };

// 재채점으로 만들어진 새 AI 초안이 '화면에 안 보이는 상태'인지 판정한다.
//
// 검토 화면의 편집 원본은 review_draft > final > ai_draft 순이다. 그래서 이미 공개한 강의를
// 재채점하면 새 초안이 ai_draft에 들어가도 화면은 계속 공개본(final)을 보여준다 —
// 관리자가 재채점 결과를 볼 방법이 아예 없었다(실제로 겪은 버그).
// 여기서 '새 초안이 있다'를 판정해 화면에 알리고, 불러올지는 관리자가 고른다(자동 덮어쓰기 금지).
//
// generatedAt이 없는 초안(옛 방식으로 만들어진 것)은 새 것인지 알 수 없으므로 알리지 않는다.
// 없는 근거로 "새 게 있다"고 말하지 않기 위함.
export function hasUnseenAiDraft(ev: {
  ai_draft?: { items?: unknown[]; generatedAt?: unknown } | null;
  review_draft?: unknown; final?: unknown; confirmed_at?: string | null;
}): boolean {
  const at = ev.ai_draft?.generatedAt;
  if (typeof at !== "string" || !at) return false;
  if (!(ev.ai_draft?.items ?? []).length) return false;
  // 화면이 이미 ai_draft를 보여주고 있으면 알릴 필요가 없다.
  if (!ev.review_draft && !ev.final) return false;
  // 공개본이 있으면 '공개한 뒤에 만들어진 초안'일 때만 새 것이다.
  if (ev.confirmed_at) return at > ev.confirmed_at;
  return true;   // 임시저장(review_draft)만 있는 경우 — 비교 기준이 없으므로 알리고 관리자가 판단
}

export function emptyResult(id: string): ItemResult {
  return { id, status: "insufficient", score: null, grade: null, summary: "", positiveEvidence: [], negativeEvidence: [], reasoning: "", feedback: "" };
}

// 루브릭 항목 + 평가 결과 병합 (결과 없으면 근거부족 기본값)
export function mergeItems(rubricItems: RubricItem[], results: ItemResult[]): MergedItem[] {
  const byId = new Map(results.map((r) => [r.id, r]));
  return rubricItems.map((it) => ({ ...it, result: { ...emptyResult(it.id), ...(byId.get(it.id) ?? {}) } }));
}

// 대영역 > 중영역 > 소영역 계층 그룹핑 (순서 유지)
export type Group = { domain: string; subs: { sub: string; topics: { topic: string; items: MergedItem[] }[] }[] };
export function groupItems(items: MergedItem[]): Group[] {
  const groups: Group[] = [];
  for (const it of items) {
    let d = groups.find((g) => g.domain === it.domain);
    if (!d) { d = { domain: it.domain, subs: [] }; groups.push(d); }
    let s = d.subs.find((x) => x.sub === it.sub);
    if (!s) { s = { sub: it.sub, topics: [] }; d.subs.push(s); }
    let t = s.topics.find((x) => x.topic === it.topic);
    if (!t) { t = { topic: it.topic, items: [] }; s.topics.push(t); }
    t.items.push(it);
  }
  return groups;
}

export function gradeStyle(g: Grade | null, insufficient: boolean): { bg: string; fg: string; label: string } {
  if (insufficient) return { bg: "#F1EDE8", fg: "#8A817C", label: "평가 근거 부족" };
  switch (g) {
    case "우수": return { bg: "#E9F9F1", fg: "#12915A", label: "우수" };
    case "양호": return { bg: "#EAF2FF", fg: "#3E6FD1", label: "양호" };
    case "보통": return { bg: "#FEF3E0", fg: "#B5560A", label: "보통" };
    case "개선필요": return { bg: "#FDE7E7", fg: "#C0392B", label: "개선필요" };
    default: return { bg: "#F1EDE8", fg: "#8A817C", label: "-" };
  }
}

// 평가된 항목들의 평균 점수 (근거부족 제외)
export function avgScore(items: MergedItem[]): number | null {
  const s = items.filter((i) => i.result.status === "evaluated" && typeof i.result.score === "number");
  if (!s.length) return null;
  return Math.round(s.reduce((a, i) => a + (i.result.score ?? 0), 0) / s.length);
}

// 강사 요약: 핵심 강점 (우수·고득점 순)
export function pickStrengths(items: MergedItem[], n = 4): { name: string; text: string }[] {
  return items
    .filter((i) => i.result.status === "evaluated" && (i.result.grade === "우수" || (i.result.score ?? 0) >= 85))
    .sort((a, b) => (b.result.score ?? 0) - (a.result.score ?? 0))
    .slice(0, n)
    .map((i) => ({ name: i.name, text: i.result.summary || i.result.positiveEvidence[0]?.text || "" }));
}
// 강사 요약: 핵심 개선점 (개선필요·저득점 순)
export function pickImprovements(items: MergedItem[], n = 4): { name: string; text: string }[] {
  return items
    .filter((i) => i.result.status === "evaluated" && (i.result.grade === "개선필요" || i.result.grade === "보통"))
    .sort((a, b) => (a.result.score ?? 0) - (b.result.score ?? 0))
    .slice(0, n)
    .map((i) => ({ name: i.name, text: i.result.feedback || i.result.summary || "" }));
}
// 중영역(대영역·중영역) 단위로 평탄화
export type SubGroup = { domain: string; sub: string; items: MergedItem[]; avg: number | null };
export function bySubArea(items: MergedItem[]): SubGroup[] {
  const out: SubGroup[] = [];
  for (const it of items) {
    let g = out.find((x) => x.domain === it.domain && x.sub === it.sub);
    if (!g) { g = { domain: it.domain, sub: it.sub, items: [], avg: null }; out.push(g); }
    g.items.push(it);
  }
  out.forEach((g) => { g.avg = avgScore(g.items); });
  return out;
}
