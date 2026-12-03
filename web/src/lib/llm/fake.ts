// T5 가짜 LLM 어댑터(테스트/개발용) — 실제 LLM 붙이기 전 인프라 검증.
// 실제 provider(OpenAI/Claude 등)도 이 인터페이스만 구현하면 교체.
import type { Segment } from "../schema";
import type {
  LlmEventExtractor, LlmEvaluator, EventCandidate, EvalOutput, EvalMeta,
} from "./index";

// 가짜 이벤트 추출기: 질문/참여 후보 + '허위 근거'와 '중복'을 일부러 섞어 검증 테스트.
export const fakeExtractor: LlmEventExtractor = {
  name: "fake-extractor",
  async extract({ segments }: { segments: Segment[] }) {
    const out: EventCandidate[] = [];
    for (const s of segments) {
      if (/\?|까요|나요|을까/.test(s.text)) out.push({ type: "question", segmentId: s.id, quote: s.text });
      if (/해볼|같이|한번|볼까/.test(s.text)) out.push({ type: "engagement", segmentId: s.id });
    }
    out.push({ type: "question", segmentId: "seg-does-not-exist", quote: "허위 근거" }); // 허위 근거
    if (segments[0]) out.push({ type: "question", segmentId: segments[0].id }); // 중복 유발용
    return out;
  },
};

// 가짜 평가기: 지표 변경 시도 + 관측 불가 단정 + 허위 근거 id를 일부러 포함.
export const fakeEvaluator: LlmEvaluator = {
  name: "fake-evaluator",
  async evaluate({ segments }): Promise<EvalOutput> {
    const firstId = segments[0]?.id ?? "seg-0";
    const meta: EvalMeta = {
      model: "fake-eval-1", promptVersion: 1, rubricVersion: 2, inputVersion: 1,
      usage: { inputTokens: 1200, outputTokens: 300 },
    };
    return {
      areas: [
        { key: "korean", strengths: ["발음이 또렷함"], improvements: ["속도 다소 빠름"], suggestions: ["쉬어가기"], evidenceIds: [firstId, "seg-fake-999"] },
        { key: "participation", strengths: ["질문으로 참여 유도"], improvements: [], suggestions: [], evidenceIds: [firstId] },
        { key: "structure", strengths: [], improvements: ["정리 단계 약함"], suggestions: [], evidenceIds: [] }, // 근거 없음 → 관측불가 처리 대상
        { key: "culture", strengths: ["문화 용어 설명"], improvements: [], suggestions: [], evidenceIds: [firstId] },
      ],
      // LLM이 지표를 바꾸려 시도(무시돼야 함)
      metrics: { wpm: 99999, speechRatioPct: 100 },
      meta,
    };
  },
};
