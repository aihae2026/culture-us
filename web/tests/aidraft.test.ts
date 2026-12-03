// 재채점 초안 노출 판정 — 실행: cd web && npx tsx tests/aidraft.test.ts
// 배경: 이미 공개한 강의를 재채점하면 새 초안이 ai_draft에 들어가지만, 검토 화면의
// 편집 원본이 review_draft > final > ai_draft 순이라 화면은 계속 공개본을 보여줬다.
// 관리자가 재채점 결과를 볼 방법이 아예 없었던 실제 버그. 그 판정을 여기서 못 박는다.
import { hasUnseenAiDraft } from "../src/lib/rubric";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };

const draft = (at?: string, n = 1) => ({ items: Array(n).fill({ id: "a1" }), ...(at ? { generatedAt: at } : {}) });
const T0 = "2026-09-14T01:00:00.000Z";   // 공개 시각
const T1 = "2026-09-14T02:00:00.000Z";   // 그 뒤 재채점

console.log("== 공개된 강의 ==");
check("공개 후 만들어진 초안 → 알림",
  hasUnseenAiDraft({ ai_draft: draft(T1), final: { items: [] }, confirmed_at: T0 }) === true);
check("공개 전 초안(이미 검토한 것) → 알리지 않음",
  hasUnseenAiDraft({ ai_draft: draft(T0), final: { items: [] }, confirmed_at: T1 }) === false);
check("공개 시각과 같으면 알리지 않음",
  hasUnseenAiDraft({ ai_draft: draft(T0), final: { items: [] }, confirmed_at: T0 }) === false);

console.log("== 임시저장만 있는 강의 ==");
check("review_draft가 가리고 있으면 알림",
  hasUnseenAiDraft({ ai_draft: draft(T1), review_draft: { items: [] }, confirmed_at: null }) === true);
check("review_draft가 final보다 우선이어도 판정은 동일",
  hasUnseenAiDraft({ ai_draft: draft(T1), review_draft: { items: [] }, final: { items: [] }, confirmed_at: T0 }) === true);

console.log("== 알릴 필요 없는 경우 ==");
check("화면이 이미 ai_draft를 보여주는 중(첫 채점) → 알리지 않음",
  hasUnseenAiDraft({ ai_draft: draft(T1), confirmed_at: null }) === false);
check("generatedAt 없는 옛 초안 → 새 것인지 알 수 없으므로 알리지 않음",
  hasUnseenAiDraft({ ai_draft: draft(undefined), final: { items: [] }, confirmed_at: T0 }) === false);
check("항목이 빈 초안 → 알리지 않음",
  hasUnseenAiDraft({ ai_draft: { items: [], generatedAt: T1 }, final: { items: [] }, confirmed_at: T0 }) === false);
check("ai_draft 자체가 없음 → 알리지 않음",
  hasUnseenAiDraft({ ai_draft: null, final: { items: [] }, confirmed_at: T0 }) === false);
check("generatedAt이 문자열이 아니면 무시",
  hasUnseenAiDraft({ ai_draft: { items: [{ id: "a1" }], generatedAt: 12345 }, final: {}, confirmed_at: T0 }) === false);

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
