// 강사 리포트 화면에 넣을 데이터를 만든다.
//
// 왜 공용으로 빼는가:
//   관리자는 자기가 고친 내용이 강사에게 **실제로 어떻게 보이는지** 볼 방법이 없었다.
//   검토 화면은 항목을 편집하는 화면이라 강사가 보는 모습과 다르다.
//   미리보기를 따로 만들되 데이터 조립을 베껴 쓰면, 한쪽만 고쳐졌을 때
//   '미리보기와 실제가 다른' 상태가 된다 — 미리보기의 존재 이유가 사라진다.
//   그래서 두 화면이 이 함수 하나를 같이 쓴다.
//
// 다른 점은 딱 하나, **어느 평가본을 쓰는가**뿐이다(source).

import { AGE_LABEL } from "./mock";
import { formatClock } from "./format";
import { mergeItems, type RubricContent, type ItemResult, type EvalDoc } from "./rubric";
import { normalizeSegments, validateSegments, validateEvalDoc } from "./schema";
import type { ReportData } from "@/app/(instructor)/reports/[id]/ReportView";

/** 공개본만 볼지, 아직 공개 전인 작업본까지 볼지 */
export type ReportSource =
  | "published"   // 강사용: 확정(confirmed)된 final 만. 확정 전이면 보여주지 않는다.
  | "draft";      // 관리자 미리보기용: review_draft > final > ai_draft (검토 화면과 같은 우선순위)

export type BuildFail =
  | "not_found"      // 없는 강의이거나 접근 권한 없음(구분하지 않는다 — 존재 여부가 새면 안 된다)
  | "not_ready"      // 아직 확정 전
  | "error";         // 조회 실패

export type BuildResult = { ok: true; data: ReportData } | { ok: false; kind: BuildFail };

// supabase 클라이언트 중 이 함수가 쓰는 부분만.
type Db = {
  from: (t: string) => {
    select: (q: string) => {
      eq: (c: string, v: string | number) => { maybeSingle: () => Promise<{ data: unknown; error: unknown }> };
    };
  };
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  storage: { from: (b: string) => { createSignedUrl: (p: string, s: number) => Promise<{ data: { signedUrl: string } | null }> } };
};

function durationLabel(sec: number | null): string {
  if (!sec) return "-";
  return `${Math.floor(sec / 60)}분 ${sec % 60}초`;
}

type LectureRow = {
  id: string; title: string; age_group: string; lecture_date: string | null;
  duration_seconds: number | null; audio_path: string | null; audio_deleted: boolean | null;
  topic: { name: string } | null;
};
type EvalRow = {
  final: unknown; ai_draft?: unknown; review_draft?: unknown;
  status: string; rubric_id: string | null;
};
// 공개 스냅샷(published_*)과 작업본(segments·corrected_segments·metrics)은 서로 다른 열이다.
// 강사 경로에서는 작업본 열이 DB 열 권한에서 막혀 있어 아예 내려오지 않는다. (2차 검토 1-4)
type TranscriptRow = {
  published_segments?: unknown; segments?: unknown; corrected_segments?: unknown;
};
type AnalysisRow = {
  published_metrics?: Record<string, number | null | undefined> | null;
  metrics?: Record<string, number | null | undefined> | null;
};

export async function buildReportData(db: Db, id: string, source: ReportSource): Promise<BuildResult> {
  const lecRes = await db.from("lectures")
    .select("id,title,age_group,lecture_date,duration_seconds,audio_path,audio_deleted, topic:topics(name)")
    .eq("id", id).maybeSingle();
  if (lecRes.error) return { ok: false, kind: "error" };
  const lecture = lecRes.data as LectureRow | null;
  if (!lecture) return { ok: false, kind: "not_found" };

  // 평가 조회는 경로에 따라 다르다 — 이게 권한 분리의 핵심이다.
  //  강사(published): 공개본(final)만 읽는다. 초안 열은 DB 열 권한에서도 막혀 있어
  //                   이 코드를 우회해 REST로 직접 물어도 나오지 않는다.
  //                   (2026-11-11-evaluation-draft-separation.sql)
  //  관리자(draft)  : 초안이 필요하므로 관리자 전용 함수로 읽는다(함수 안에서 is_admin 확인).
  // 관리자 경로는 평가·전사·지표 작업본을 한 번에 가져온다(admin_get_review).
  // 강사 경로는 공개 스냅샷만 — 작업본 열은 DB 열 권한에서 막혀 있다.
  let evaluation: EvalRow | null;
  let adminBundle: { transcript?: TranscriptRow | null; analysis?: AnalysisRow | null } | null = null;
  if (source === "published") {
    const r = await db.from("evaluations").select("final,status,rubric_id").eq("lecture_id", id).maybeSingle();
    if (r.error) return { ok: false, kind: "error" };
    evaluation = r.data as EvalRow | null;
  } else {
    const r = await db.rpc("admin_get_review", { p_lecture_id: id });
    if (r.error) return { ok: false, kind: "error" };
    const b = (r.data ?? null) as {
      evaluation?: EvalRow | null; transcript?: TranscriptRow | null; analysis?: AnalysisRow | null;
    } | null;
    evaluation = (b?.evaluation ?? null) as EvalRow | null;
    adminBundle = b;
  }
  if (!evaluation) return { ok: false, kind: "not_ready" };

  // 어느 평가본을 보여줄지 — 이것만이 두 화면의 차이다.
  let evalDoc: Partial<EvalDoc>;
  if (source === "published") {
    // 강사에게는 확정된 것만. 확정 전이면 아무것도 보여주지 않는다.
    if (evaluation.status !== "confirmed") return { ok: false, kind: "not_ready" };
    evalDoc = (evaluation.final ?? {}) as Partial<EvalDoc>;
  } else {
    // 관리자 미리보기: 검토 화면과 같은 우선순위(지금 저장돼 있는 작업본 기준).
    evalDoc = (evaluation.review_draft ?? evaluation.final ?? evaluation.ai_draft ?? {}) as Partial<EvalDoc>;
  }

  // 전사·지표: 강사는 공개 스냅샷, 관리자는 위에서 함께 받아 온 작업본.
  //   스냅샷을 따로 두는 이유 — 관리자가 공개 후 전사를 고치는 중에도 강사에게는
  //   '직전에 승인된 내용'이 보여야 한다. 예전엔 지금 값을 그대로 읽어서,
  //   사람이 다시 승인하지 않은 작업본이 강사에게 노출됐다. (2차 검토 1-4)
  const [trRes, anRes, ruRes] = await Promise.all([
    source === "published"
      ? db.from("transcripts").select("published_segments").eq("lecture_id", id).maybeSingle()
      : Promise.resolve({ data: adminBundle?.transcript ?? null, error: null }),
    source === "published"
      ? db.from("analysis").select("published_metrics").eq("lecture_id", id).maybeSingle()
      : Promise.resolve({ data: adminBundle?.analysis ?? null, error: null }),
    // 과거 평가는 그 당시 rubric_id로 조회(활성 루브릭이 바뀌어도 기준·결과 유지)
    evaluation.rubric_id
      ? db.from("rubrics").select("content").eq("id", evaluation.rubric_id).maybeSingle()
      : db.from("rubrics").select("content").eq("is_active", true as unknown as string).maybeSingle(),
  ]);
  const transcript = trRes.data as TranscriptRow | null;
  // 계산 못 한 지표는 0이 아니라 null 로 저장돼 있다 — 타입에도 그대로 적는다.
  const analysisRow = anRes.data as AnalysisRow | null;
  const analysis = {
    metrics: (source === "published" ? analysisRow?.published_metrics : analysisRow?.metrics) ?? undefined,
  } as { metrics?: Record<string, number | null | undefined> };
  const rubric = ruRes.data as { content?: unknown } | null;

  let audioUrl: string | null = null;
  if (lecture.audio_path) {
    const { data: signed } = await db.storage.from("lecture-audio").createSignedUrl(lecture.audio_path, 3600);
    audioUrl = signed?.signedUrl ?? null;
  }

  const rubricContent = (rubric?.content ?? { items: [] }) as RubricContent;
  const merged = mergeItems(rubricContent.items ?? [], (evalDoc.items ?? []) as ItemResult[]);

  // 강사: 공개 스냅샷만. 관리자: 교정본 우선(없으면 원본) → 정본 정규화(필드명 통일)
  const segs = normalizeSegments(
    source === "published"
      ? transcript?.published_segments
      : (transcript?.corrected_segments ?? transcript?.segments),
  );
  const durationSec = lecture.duration_seconds ?? null;
  const m = analysis?.metrics ?? {};

  // 데이터 검증(오류를 숨기지 않고 서버 로그로 노출). 화면은 정규화된 값으로 렌더.
  const rubricIds = new Set((rubricContent.items ?? []).map((it) => it.id));
  const dataErrors = [...validateSegments(segs), ...validateEvalDoc(evalDoc, segs, durationSec, rubricIds)];
  if (dataErrors.length) console.warn(`[report:${id}] 데이터 검증 오류 ${dataErrors.length}건`, dataErrors);

  return {
    ok: true,
    data: {
      lectureId: id,
      title: lecture.title,
      dateLabel: lecture.lecture_date ?? "-",
      ageLabel: AGE_LABEL[lecture.age_group] ?? lecture.age_group,
      topic: lecture.topic?.name ?? "-",
      durationLabel: durationLabel(durationSec),
      audioUrl,
      audioPurged: !!lecture.audio_deleted,
      transcript: segs.map((s) => ({
        t: Number.isFinite(s.start) ? formatClock(s.start) : "--:--",
        sec: s.start, text: s.text, foreign: s.isForeign,
      })),
      hasMetrics: !!analysis,   // 분석 행 자체가 없으면 '미계산'
      metrics: {
        wpm: m.wpm, speechRatio: m.speechRatioPct, questions: m.questions, engagement: m.engagement,
        waitAvgSec: m.waitAvgSec, waitEnough: m.waitEnough, questionWaits: m.questionWaits,
      },
      items: merged,
      overall: evalDoc.overall ?? { summary: "" },
    },
  };
}
