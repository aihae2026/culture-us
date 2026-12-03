// T7-3 용어집 헬퍼 — 정규화·중복 검사·STT 힌트 병합.
// 원칙: 용어집은 STT initial_prompt '힌트'로만 사용. 원문(전사)을 강제 치환하지 않음.
export type GlossaryScope = "personal" | "common";
export type GlossaryStatus = "approved" | "pending" | "rejected";
export type GlossaryTerm = {
  id: string; term: string; reading: string | null; note: string | null;
  scope: GlossaryScope; status: GlossaryStatus; instructor_id: string | null;
};

// 정규화: 앞뒤 공백 제거 + 연속 공백 1칸. 대소문자는 유지(표기), 비교만 소문자.
export function normalizeTerm(raw: string): string {
  return (raw ?? "").trim().replace(/\s+/g, " ");
}
export function termKey(raw: string): string {
  return normalizeTerm(raw).toLowerCase();
}

// 같은 범위 안에서 중복인지(대소문자 무시). 서버 유니크 인덱스와 동일 규칙.
export function isDuplicate(term: string, existing: { term: string }[]): boolean {
  const k = termKey(term);
  return existing.some((e) => termKey(e.term) === k);
}

// STT 힌트로 넘길 용어 목록: 승인된 공통 + 내 개인(승인). 중복 제거. (치환용 아님)
export function buildHintTerms(personal: GlossaryTerm[], commonApproved: GlossaryTerm[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of [...commonApproved, ...personal]) {
    if (t.status !== "approved") continue;              // 미승인은 힌트에 쓰지 않음
    const k = termKey(t.term);
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push(normalizeTerm(t.term));
  }
  return out;
}

// STT initial_prompt 문자열(힌트). 용어가 없으면 undefined. (Whisper prompt는 ~224토큰 권장 → 상한)
export function sttPromptFromTerms(terms: string[], max = 60): string | undefined {
  const use = terms.slice(0, max);
  if (!use.length) return undefined;
  return `이 강의에 나올 수 있는 단어: ${use.join(", ")}`;
}

// 강사의 원어를 전사 힌트에 반영한다.
// 왜 language 파라미터가 아니라 힌트인가:
//  - 강의는 한국어로 진행된다. language를 원어로 바꾸면 한국어 전사가 통째로 망가진다.
//  - 실제로 필요한 건 "한국어 강의 중간에 섞여 나오는 원어 단어"를 제대로 받아적는 것이고,
//    그건 initial_prompt로 맥락을 주는 쪽이 안전하다(Whisper 권장 사용법).
//  - 루브릭에도 '모국어로 개념을 제시한 뒤 한국어로 설명' 항목이 있어 섞여 나오는 게 정상이다.
export function sttPrompt(input: { terms: string[]; nativeLanguage?: string | null; max?: number }): string | undefined {
  const parts: string[] = [];
  const lang = (input.nativeLanguage ?? "").trim();
  if (lang) parts.push(`이 강의는 한국어로 진행되며, 강사가 ${lang} 단어나 표현을 섞어 말할 수 있습니다.`);
  const termHint = sttPromptFromTerms(input.terms, input.max ?? 60);
  if (termHint) parts.push(termHint);
  return parts.length ? parts.join(" ") : undefined;
}
