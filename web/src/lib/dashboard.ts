// 강사 대시보드(홈) 순수 로직 — 활동일수, 변화 그래프 버킷, 오늘의 응원.
// 원칙: 확정 리포트 실점수만 그래프에 집계(임의 점수 없음). 없는 값은 null.

// ── 활동 시간 D+ ──────────────────────────────────────────
export function daysSince(startDate: string | null, today = new Date()): number | null {
  if (!startDate) return null;
  const s = new Date(startDate + "T00:00:00");
  if (isNaN(s.getTime())) return null;
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const ms = t.getTime() - s.getTime();
  return ms < 0 ? 0 : Math.floor(ms / 86400000);
}
export function activityLabel(startDate: string | null, today = new Date()): { dPlus: number; human: string } | null {
  const d = daysSince(startDate, today);
  if (d === null) return null;
  const s = new Date(startDate + "T00:00:00");
  let years = today.getFullYear() - s.getFullYear();
  let months = today.getMonth() - s.getMonth();
  let days = today.getDate() - s.getDate();
  if (days < 0) months -= 1;
  if (months < 0) { months += 12; years -= 1; }
  if (years < 0) { years = 0; months = 0; }
  const parts: string[] = [];
  if (years > 0) parts.push(`${years}년`);
  if (months > 0) parts.push(`${months}개월`);
  if (parts.length === 0) parts.push(`${d}일`);
  return { dPlus: d, human: parts.join(" ") };
}

// ── 변화 그래프: 확정 리포트 → 시간 버킷별 중영역 평균 ──────
export type Gran = "weekly" | "monthly" | "yearly";
// 한 리포트의 중영역별 평균 점수(서버에서 rubric로 산출해 전달)
export type EvalPoint = { date: string; subs: Record<string, number | null> };

// 날짜 → 버킷 키(정렬 가능한 문자열)
export function bucketKey(dateStr: string, gran: Gran): string {
  const d = new Date(dateStr + "T00:00:00");
  const y = d.getFullYear();
  if (gran === "yearly") return `${y}`;
  if (gran === "monthly") return `${y}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  // weekly: ISO 주 근사(연-주). 월요일 시작.
  const day = (d.getDay() + 6) % 7; // Mon=0
  const monday = new Date(d); monday.setDate(d.getDate() - day);
  const jan1 = new Date(monday.getFullYear(), 0, 1);
  const week = Math.floor((monday.getTime() - jan1.getTime()) / (7 * 86400000)) + 1;
  return `${monday.getFullYear()}-W${String(week).padStart(2, "0")}`;
}

export type Series = { subs: string[]; buckets: { key: string; values: Record<string, number | null> }[] };
// 확정 리포트들 → 버킷별 중영역 평균(값 없으면 null). 임의 생성 없음.
export function aggregateSeries(points: EvalPoint[], gran: Gran, subs: string[]): Series {
  const byBucket = new Map<string, Record<string, number[]>>();
  for (const p of points) {
    if (!p.date) continue;
    const k = bucketKey(p.date, gran);
    const b = byBucket.get(k) ?? {};
    for (const sub of subs) {
      const v = p.subs[sub];
      if (typeof v === "number" && Number.isFinite(v)) (b[sub] ??= []).push(v);
    }
    byBucket.set(k, b);
  }
  const buckets = [...byBucket.keys()].sort().map((key) => {
    const raw = byBucket.get(key)!;
    const values: Record<string, number | null> = {};
    for (const sub of subs) {
      const arr = raw[sub];
      values[sub] = arr && arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null;
    }
    return { key, values };
  });
  return { subs, buckets };
}

// ── 날짜 번호(한국 시간 기준) ────────────────────────────────
// 서버는 보통 UTC라 그냥 날짜를 쓰면 '오늘'이 한국 시간 오전 9시에 바뀐다.
// 아침에 접속한 강사가 어제 것을 보게 되므로 9시간을 더해 한국 날짜로 센다.
export function dayIndexKST(now = new Date()): number {
  return Math.floor((now.getTime() + 9 * 3600 * 1000) / 86400000);
}

// ── 롤링 노출: 많으면 날마다 돌아가며 보여주기 ────────────────
// 공지가 쌓여도 화면은 size개로 유지하되, 조용히 묻히는 공지가 없도록 날마다 창을 옮긴다.
// (전에는 앞에서 4개를 자르기만 해서 오래된 공지는 영영 노출되지 않았다)
export function rollingWindow<T>(items: T[], size: number, dayIndex: number): T[] {
  if (size <= 0) return [];
  if (items.length <= size) return items;           // 다 보여줄 수 있으면 그냥 다
  const len = items.length;
  const start = ((dayIndex % len) + len) % len;     // 음수 방어
  return Array.from({ length: size }, (_, i) => items[(start + i) % len]);
}

// ── 주요 강점·개선점(누적) ──────────────────────────────────
// 대시보드는 '한 강의'가 아니라 '여러 강의에 걸쳐 반복되는 패턴'을 보여주는 자리다.
// (한 강의의 강점·개선점은 이미 각 리포트 화면에 있음 — 여기서 그걸 되풀이하면 의미가 없다)
// 원칙:
//  - 확정(공개)된 리포트의 '실제 평가된' 항목 점수만 집계. 근거부족 항목은 세지 않는다.
//  - 점수를 지어내지 않는다. 평가된 적 없는 항목은 목록에 아예 나오지 않는다.
//  - 낮은 점수를 '강점'이라 부르지 않고, 높은 점수를 '개선점'이라 부르지 않는다(임계값으로 거름).
export type ItemScore = { id: string; score: number; text?: string };
export type ItemStat = {
  id: string; name: string; sub: string;
  count: number;      // 평가된 강의 수
  avg: number;        // 평균 점수(반올림)
  text: string;       // 가장 최근 코멘트(있으면)
};

const STRENGTH_MIN = 70;   // 이 아래는 '강점'이라 부르지 않는다(보통 미만)
const IMPROVE_MAX = 85;    // 이 위는 '개선점'이라 부르지 않는다(우수에 가까움)

// reports: 최신순이 아니어도 됨. 각 리포트의 '평가된 항목'만 넘길 것.
export function summarizeAcrossReports(
  reports: ItemScore[][],
  rubricItems: { id: string; name: string; sub?: string }[],
  n = 3,
): { strengths: ItemStat[]; improvements: ItemStat[]; evaluatedItems: number } {
  const meta = new Map(rubricItems.map((it) => [it.id, it]));
  const acc = new Map<string, { scores: number[]; text: string }>();
  for (const rep of reports) {
    for (const it of rep) {
      if (!Number.isFinite(it.score)) continue;
      if (!meta.has(it.id)) continue;                  // 루브릭에 없는 항목은 무시
      const cur = acc.get(it.id) ?? { scores: [], text: "" };
      cur.scores.push(it.score);
      if (it.text && it.text.trim()) cur.text = it.text.trim(); // 나중 리포트 것이 남음
      acc.set(it.id, cur);
    }
  }

  const stats: ItemStat[] = [...acc.entries()].map(([id, v]) => {
    const m = meta.get(id)!;
    return {
      id, name: m.name, sub: m.sub ?? "",
      count: v.scores.length,
      avg: Math.round(v.scores.reduce((a, b) => a + b, 0) / v.scores.length),
      text: v.text,
    };
  });

  // 점수 높은 순. 동점이면 여러 강의에서 확인된 쪽을 먼저(더 믿을 만하므로).
  const byHigh = [...stats].sort((a, b) => b.avg - a.avg || b.count - a.count);
  const strengths = byHigh.filter((s) => s.avg >= STRENGTH_MIN).slice(0, n);
  const picked = new Set(strengths.map((s) => s.id));
  const improvements = [...stats]
    .sort((a, b) => a.avg - b.avg || b.count - a.count)
    .filter((s) => s.avg <= IMPROVE_MAX && !picked.has(s.id))   // 같은 항목이 양쪽에 나오지 않게
    .slice(0, n);

  return { strengths, improvements, evaluatedItems: stats.length };
}
