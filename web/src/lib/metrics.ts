// T5 ① 코드로 계산하는 정량 지표 — LLM이 건드리지 않는 '사실' 값.
// 규칙(명시):
//  - 분모 = 원본 강의 길이(durationSec, ffprobe 기준). STT 구간 합이 아님.
//  - 발화시간 = 화자 구간을 '중첩 병합' 후 합(중복 계산 방지). 단위 = 초.
//  - 속도(WPM) = 언어별 단어수 합 / 발화분. 공백 없는 언어(중국어·일본어·태국어 등)는 문자기반.
//  - '침묵 비율'은 재지 않는다. 실측 결과 교실 녹음에서는 소음 때문에 거의 늘 0에 가깝고,
//    기준을 느슨하게 하면 작게 말하는 소리까지 침묵이 되어 조용한 강사가 불리해진다.
//    대신 루브릭이 실제로 요구하는 것(c_pd_q_1 '생각할 시간을 주는가')만 잰다 → 질문 뒤 대기.
//  - 0 나누기/결손은 0으로 숨기지 않고 null.
import type { Segment } from "./schema";

export type Interval = [number, number];
export type MetricsInput = {
  segments: Segment[];            // T2 정본(교정본 우선)
  durationSec: number | null;     // 원본 길이(분모)
};

export type Metrics = {
  durationSec: number | null;
  speakingSec: number | null;         // 전체 화자 발화(중첩 병합 후)
  teacherSpeakingSec: number | null;   // role=teacher 발화(있을 때만; 없으면 null)
  speechRatioPct: number | null;       // speakingSec/durationSec ×100
  sttGapSec: number | null;            // STT 구간 사이 공백(참고용, '무음' 아님)
  // 질문 뒤 대기 — 루브릭 c_pd_q_1 '수업 중 학생에게 생각할 시간을 준다'의 근거.
  questionWaits: number | null;        // 대기를 잴 수 있었던 질문 수
  waitAvgSec: number | null;           // 그 질문들의 평균 대기(초)
  waitEnough: number | null;           // 그중 3초 이상 기다린 횟수
  wpm: number | null;                  // 언어별 단어수 합 / 발화분
  questions: number | null;            // 강사 발화 중 '질문' 수(화자 구분이 있을 때만)
  engagement: number | null;           // 강사 발화 중 '참여 유도' 수(화자 구분이 있을 때만)
  wordsByLang: Record<string, number>;
  method: Record<string, string>;      // 각 지표의 분모·단위·방법(감사용)
};

// 공백 없는 언어(문자 기반 단어 계산). 나머지는 공백 토큰 기반.
const CJK_LIKE = new Set(["zh", "ja", "th", "lo", "my", "km"]);

export function countWords(text: string, lang: string | null, isForeign: boolean): number {
  const t = (text || "").trim();
  if (!t) return 0;
  // 언어별 속도 기준 구분: 공백 없는 문자체계는 '표의문자/음절' 개수로
  const charBased = (lang != null && CJK_LIKE.has(lang)) ||
    (lang == null && isForeign && /[぀-ヿ一-鿿฀-๿]/.test(t));
  if (charBased) {
    const m = t.match(/[぀-ヿ一-鿿가-힣฀-๿]/g);
    return m ? m.length : t.split(/\s+/).filter(Boolean).length;
  }
  return t.split(/\s+/).filter(Boolean).length;
}

/** 교육학에서 말하는 'wait time' 기준. 질문 뒤 이만큼은 기다려야 학생이 생각을 정리한다. */
export const WAIT_LONG_SEC = 3;
/** 이보다 긴 공백은 '기다림'이 아니라 활동·정리 시간으로 보고 평균에서 뺀다
 *  (한 번의 긴 활동이 평균을 끌어올려 '많이 기다린 강사'로 보이면 안 된다). */
export const WAIT_MAX_SEC = 30;

// ── 질문·참여 유도 판정 ──────────────────────────────────────────
// 둘 다 **글자만 보고 세는 값**이다. '좋은 질문인가'를 판단하지 않는다(그건 29항목 채점의 몫).
// 규칙을 일부러 좁게 잡았다: 적게 세는 쪽이 많이 세는 쪽보다 낫다.
// 실제보다 많이 세면 강사는 '나는 질문을 많이 했다'고 잘못 알게 되고, 고칠 기회를 잃는다.
//
// 전사기는 물음표를 자주 빠뜨리므로 물음표만으로는 셀 수 없다 → 의문 종결어미도 함께 본다.
// '~죠', '~지요'는 뺐다. "네 그렇죠." 같은 맞장구까지 질문으로 세게 된다.
const Q_ENDING = /(까요|까|나요|은가요|인가요|을래요|ㄹ래요|어때요|어떨까|뭐예요|뭔가요|무엇일까|누구일까|왜일까)[\s.!~"'\u201d\u2019]*$/;
export function isQuestion(text: string): boolean {
  const s = (text || "").trim();
  if (!s) return false;
  if (/[?？]["'\u201d\u2019\s]*$/.test(s)) return true;
  return Q_ENDING.test(s);
}

// 학습자를 움직이게 하는 말. '같이 해볼까요' 처럼 질문이면서 참여 유도인 문장은 양쪽에 다 센다
// — 서로 다른 것을 재는 지표이므로 한쪽에서 빼면 오히려 왜곡된다.
const ENGAGE_RE = /(해\s?볼까|해\s?봅시다|해\s?보세요|같이|함께|한번|한\s번|따라\s?해|따라\s?읽|손\s?들|말해\s?볼|말해\s?보|발표|대답해|생각해\s?보|누가\s)/;
export function isEngagement(text: string): boolean {
  return ENGAGE_RE.test((text || "").trim());
}

// 중첩 구간 병합(중복 계산 방지). 유효 시각만 사용.
export function mergeIntervals(intervals: Interval[]): Interval[] {
  const valid = intervals
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
    .sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [s, e] of valid) {
    if (out.length && s <= out[out.length - 1][1]) {
      out[out.length - 1][1] = Math.max(out[out.length - 1][1], e);
    } else out.push([s, e]);
  }
  return out;
}

const sumLen = (iv: Interval[]) => iv.reduce((a, [s, e]) => a + (e - s), 0);
const pct = (num: number | null, den: number | null): number | null =>
  num == null || den == null || den <= 0 ? null : Math.round((num / den) * 1000) / 10; // 0 나누기 → null

export function computeMetrics(input: MetricsInput): Metrics {
  const { segments, durationSec } = input;
  const all = segments.map((s) => [s.start, s.end] as Interval);
  const merged = mergeIntervals(all);
  const speakingSec = merged.length ? Math.round(sumLen(merged) * 10) / 10 : (segments.length ? 0 : null);

  const teacherIv = mergeIntervals(segments.filter((s) => s.role === "teacher").map((s) => [s.start, s.end] as Interval));
  const hasTeacher = segments.some((s) => s.role === "teacher");
  const teacherSpeakingSec = hasTeacher ? Math.round(sumLen(teacherIv) * 10) / 10 : null;

  // STT 구간 사이 공백(참고용). '무음'이 아님을 명시 — 실제 무음은 energySilence만.
  const gap = durationSec != null && speakingSec != null ? Math.max(0, Math.round((durationSec - speakingSec) * 10) / 10) : null;

  // 단어수(언어별) + WPM(분모=발화분)
  const wordsByLang: Record<string, number> = {};
  let totalWords = 0;
  for (const s of segments) {
    const w = countWords(s.text, s.lang, s.isForeign);
    const key = s.lang ?? (s.isForeign ? "foreign" : "ko");
    wordsByLang[key] = (wordsByLang[key] ?? 0) + w;
    totalWords += w;
  }
  const speakingMin = speakingSec && speakingSec > 0 ? speakingSec / 60 : null;
  const wpm = speakingMin ? Math.round(totalWords / speakingMin) : null; // 0 나누기 → null

  // 질문·참여 유도는 **강사 발화만** 센다. 화자 구분이 없으면 학습자 말까지 강사 것으로
  // 세게 되므로, 그때는 0이 아니라 null(미계산)이다 — 0은 '안 했다'는 뜻이라 거짓말이 된다.
  const teacherSegs = segments.filter((s) => s.role === "teacher");
  const questions = hasTeacher ? teacherSegs.filter((s) => isQuestion(s.text)).length : null;
  const engagement = hasTeacher ? teacherSegs.filter((s) => isEngagement(s.text)).length : null;

  // 질문 뒤 대기: '강사가 질문한 구간'이 끝난 시각 ~ '다음 발화'가 시작한 시각.
  // 마지막 구간이 질문이면 뒤가 없으므로 세지 않는다(끝을 모르는 값을 지어내지 않는다).
  const ordered = [...segments].filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end))
    .sort((a, b) => a.start - b.start);
  const waits: number[] = [];
  for (let i = 0; i < ordered.length - 1; i++) {
    const cur = ordered[i];
    if (cur.role !== "teacher" || !isQuestion(cur.text)) continue;
    const gap = Math.round((ordered[i + 1].start - cur.end) * 10) / 10;
    if (gap < 0 || gap > WAIT_MAX_SEC) continue;   // 구간이 겹치거나(음수) 활동 시간이면 제외
    waits.push(gap);
  }
  const questionWaits = hasTeacher ? waits.length : null;
  const waitAvgSec = waits.length ? Math.round((waits.reduce((a, b) => a + b, 0) / waits.length) * 10) / 10 : null;
  const waitEnough = hasTeacher ? waits.filter((g) => g >= WAIT_LONG_SEC).length : null;

  return {
    durationSec: durationSec ?? null,
    speakingSec, teacherSpeakingSec,
    speechRatioPct: pct(speakingSec, durationSec),
    sttGapSec: gap,
    questionWaits, waitAvgSec, waitEnough,
    wpm, questions, engagement, wordsByLang,
    method: {
      denominator: "durationSec(ffprobe 원본 길이)",
      speakingSec: "화자 구간 중첩 병합 후 합(초)",
      speechRatioPct: "speakingSec / durationSec ×100",
      wpm: "언어별 단어수 합 / 발화분(공백없는 언어=문자기반)",
      sttGap: "durationSec − speakingSec(참고용, 무음 아님)",
      wait: `강사 질문 구간 끝 ~ 다음 발화 시작(${WAIT_MAX_SEC}초 초과는 활동으로 보고 제외). 기준 ${WAIT_LONG_SEC}초`,
      questions: "강사 발화 중 물음표 또는 의문 종결어미로 끝나는 문장 수(화자 구분 없으면 null)",
      engagement: "강사 발화 중 참여 유도 표현이 들어간 문장 수(화자 구분 없으면 null)",
      nullPolicy: "0 나누기·결손은 0이 아니라 null",
    },
  };
}
