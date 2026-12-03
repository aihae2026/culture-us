// 개인화 학습 — 기본 문장 세트, 경로 생성, 허용 파일 검사(순수).

// 발음 등록 기본 문장(앱 제공). 수업에서 자주 쓰는 한국어 표현.
export type Sentence = { id: string; ko: string };
export const SENTENCES: Sentence[] = [
  { id: "greet", ko: "안녕하세요, 오늘도 만나서 반가워요." },
  { id: "start", ko: "오늘은 재미있는 문화를 함께 배워볼까요?" },
  { id: "listen", ko: "선생님 말이 잘 들리나요?" },
  { id: "follow", ko: "선생님을 따라 크게 말해 볼게요." },
  { id: "praise", ko: "정말 잘했어요! 아주 훌륭해요." },
  { id: "ask", ko: "이건 무엇일까요? 아는 사람 있나요?" },
  { id: "wait", ko: "천천히 생각해도 괜찮아요. 기다릴게요." },
  { id: "close", ko: "오늘 배운 것, 집에서도 이야기해 보세요." },
];
export const KINDS = [
  { v: "ko" as const, label: "한국어로 읽기" },
  { v: "native" as const, label: "원어로 말하기" },
];
export type PronKind = "ko" | "native";

// 허용 강의계획서 파일(문서·이미지). 확장자 기준(간단 검사).
const PLAN_EXT = /\.(pdf|hwp|hwpx|doc|docx|ppt|pptx|png|jpg|jpeg|webp)$/i;
export const MAX_PLAN_BYTES = 30 * 1024 * 1024; // 30MB
export function validatePlanFile(name: string, size: number): string | null {
  if (!PLAN_EXT.test(name)) return "PDF·한글·워드·PPT·이미지 파일만 올릴 수 있어요.";
  if (size <= 0) return "빈 파일이에요.";
  if (size > MAX_PLAN_BYTES) return `파일이 너무 커요(최대 ${Math.floor(MAX_PLAN_BYTES / 1024 / 1024)}MB).`;
  return null;
}

// 저장 경로: 본인 폴더 밑(정책과 일치). 특수문자 제거.
export function planPath(uid: string, fileName: string): string {
  const ext = (fileName.split(".").pop() || "dat").toLowerCase().replace(/[^a-z0-9]/g, "");
  return `${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext || "dat"}`;
}
export function pronPath(uid: string, sentenceId: string, kind: PronKind): string {
  const sid = sentenceId.replace(/[^a-z0-9_-]/gi, "");
  return `${uid}/${sid}-${kind}.webm`;
}

// 강의 제목 자동 생성 — 강사가 직접 적지 않는다.
//
// 왜 자동인가: 강사마다 제목 쓰는 방식이 달라 목록에서 서로 비교가 안 됐다.
// ('오늘 수업', '중국숫자', '3반' 같은 식으로 제각각이 된다)
// 업로드할 때 이미 받는 값(교육일자·기관명·교육주제)으로 만들면 형식이 늘 같고,
// 관리자가 29명의 강의를 훑을 때 한눈에 구분된다.
//
// 기관명은 선택 입력이라 비어 있을 수 있다. 그때는 자리를 비우지 않고 아예 뺀다
// (' · · ' 처럼 구분자만 남으면 빠뜨린 것처럼 보인다).
export function lectureTitle(parts: { date?: string | null; institution?: string | null; topic?: string | null }): string {
  const bits = [parts.date, parts.institution, parts.topic]
    .map((x) => (x ?? "").trim())
    .filter(Boolean);
  return bits.join(" · ");
}
