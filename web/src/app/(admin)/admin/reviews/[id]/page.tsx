import Link from "next/link";
import AdminTopNav from "@/components/AdminTopNav";
import { supabaseServer } from "@/lib/supabase/server";
import { AGE_LABEL } from "@/lib/mock";
import { mergeItems, hasUnseenAiDraft, type RubricContent, type ItemResult, type EvalDoc } from "@/lib/rubric";
import { normalizeSegments, validateSegments, validateEvalDoc } from "@/lib/schema";
import ReviewEditor, { type ReviewData } from "./ReviewEditor";
import { lecturePhase, type JobRow } from "@/lib/jobstatus";

function durationLabel(sec: number | null): string {
  if (!sec) return "-";
  return `${Math.floor(sec / 60)}분 ${sec % 60}초`;
}

export default async function AdminReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();

  const { data: lecture } = await supabase
    .from("lectures")
    .select("id,title,age_group,topic_id,instructor_id,lecture_date,duration_seconds,audio_path,audio_deleted,plan_text,attendee_count,institution,self_eval, topic:topics(name), instructor:profiles(name)")
    .eq("id", id).maybeSingle();

  if (!lecture) {
    return (
      <div className="grow bg-[#F6F7FB]"><AdminTopNav active="feedback" />
        <div className="max-w-[720px] mx-auto px-5 sm:px-10 pt-24 text-center">
          <h1 className="text-xl font-extrabold mb-2">강의를 찾을 수 없어요</h1>
          <Link href="/admin/reviews" className="text-[#4F6DDE] font-bold">검토 목록으로</Link>
        </div>
      </div>
    );
  }

  // 평가 초안·전사 작업본·지표를 관리자 전용 함수 하나로 읽는다.
  // 일반 조회는 DB 열 권한에서 이것들이 빠져 있다 — 강사가 REST로 직접 물어도
  // 나오지 않게 하기 위함이다
  // (2026-11-11-evaluation-draft-separation.sql, 2026-11-17-published-snapshot.sql).
  const { data: reviewJson } = await supabase.rpc("admin_get_review", { p_lecture_id: id });
  const bundle = (reviewJson ?? null) as {
    evaluation?: {
      ai_draft?: unknown; final?: unknown; review_draft?: unknown;
      status?: string; version?: number; stale?: boolean;
      rubric_id?: string | null; confirmed_at?: string | null;
    } | null;
    transcript?: { segments?: unknown; corrected_segments?: unknown; correction_log?: unknown } | null;
    analysis?: { metrics?: Record<string, number> } | null;
  } | null;
  const evaluation = bundle?.evaluation ?? null;
  const transcript = bundle?.transcript ?? null;
  const analysis = bundle?.analysis ?? null;

  const [{ data: rubric }, { data: jobsRaw }] = await Promise.all([
    // 평가가 만들어진 rubric_id로 조회(활성 루브릭이 바뀌어도 그 당시 기준 유지). 없으면 활성.
    evaluation?.rubric_id
      ? supabase.from("rubrics").select("content,version").eq("id", evaluation.rubric_id).maybeSingle()
      : supabase.from("rubrics").select("content,version").eq("is_active", true).maybeSingle(),
    // 재채점을 걸어 두었는지 알려면 작업 행이 필요하다(화면 머리의 상태 배지에 사용).
    supabase.from("jobs").select("stage,status,last_error").eq("lecture_id", id),
  ]);

  let audioUrl: string | null = null;
  if (lecture.audio_path) {
    const { data: signed } = await supabase.storage.from("lecture-audio").createSignedUrl(lecture.audio_path, 3600);
    audioUrl = signed?.signedUrl ?? null;
  }

  const rubricContent = (rubric?.content ?? { items: [] }) as unknown as RubricContent;
  // 편집 원본: 관리자 작업본(review_draft) 우선 → 없으면 공개본(final) → AI초안. (공개본과 검수본 분리)
  const src = (evaluation?.review_draft ?? evaluation?.final ?? evaluation?.ai_draft ?? {}) as Partial<EvalDoc>;
  const aiDraft = (evaluation?.ai_draft ?? {}) as Partial<EvalDoc>;

  // [AI 재채점]으로 새로 만들어진 초안인가?
  // 이 우선순위 때문에, 이미 공개한 강의를 재채점하면 새 초안이 ai_draft에 들어가도
  // 화면은 계속 공개본(final)을 보여줘서 재채점 결과를 볼 방법이 아예 없었다.
  // 덮어쓰기는 하지 않는다(관리자가 쓴 내용이 날아가므로) — 있다는 사실만 알리고 불러올지 고르게 한다.
  const aiDraftAt = typeof aiDraft.generatedAt === "string" ? aiDraft.generatedAt : null;
  const newerAiDraft = hasUnseenAiDraft({
    ai_draft: aiDraft as { items?: unknown[]; generatedAt?: unknown },
    review_draft: evaluation?.review_draft, final: evaluation?.final,
    confirmed_at: (evaluation?.confirmed_at ?? null) as string | null,
  });
  const results = (src.items ?? []) as ItemResult[];
  const merged = mergeItems(rubricContent.items ?? [], results);

  // 정본 검증(관리자에게 경고로 노출 — 오류를 숨기지 않음)
  const normSegs = normalizeSegments(transcript?.corrected_segments ?? transcript?.segments);
  const durationSec = lecture.duration_seconds ?? null;
  const rubricIds = new Set((rubricContent.items ?? []).map((it) => it.id));
  // 평가가 아직 시작 전(빈 문서)이면 평가 문서 검증은 생략 — "rubricVersion 누락" 같은 오해성 경고 방지.
  const evalStarted = !!((src.items && src.items.length) || typeof src.rubricVersion === "number");
  const dataWarnings = [...validateSegments(normSegs), ...(evalStarted ? validateEvalDoc(src, normSegs, durationSec, rubricIds) : [])];
  const correctionLog = (transcript?.correction_log ?? []) as { at: string; by: string | null; count: number; note?: string }[];

  // 계획 연계 항목이 실제로 채점되는지 — 워커와 같은 기준으로 판단한다.
  // 관리자가 (강사 × 교육대상 × 교육영역)으로 등록한 계획서 본문이 우선, 없으면 강사가 업로드 때 적은 plan_text.
  let hasPlan = !!(lecture.plan_text && lecture.plan_text.trim());
  if (!hasPlan && lecture.instructor_id && lecture.age_group && lecture.topic_id != null) {
    const { data: pl } = await supabase.from("lecture_plans")
      .select("plan_text").eq("instructor_id", lecture.instructor_id)
      .eq("age_group", lecture.age_group).eq("topic_id", lecture.topic_id)
      .not("plan_text", "is", null).limit(1);
    hasPlan = !!((pl ?? [])[0] as { plan_text?: string } | undefined)?.plan_text?.trim();
  }

  const phase = lecturePhase(((jobsRaw ?? []) as JobRow[]), "", (evaluation?.status ?? null) as string | null);

  const topicObj = lecture.topic as unknown as { name: string } | null;
  const instObj = lecture.instructor as unknown as { name: string } | null;

  const data: ReviewData = {
    lectureId: id,
    title: lecture.title,
    dateLabel: lecture.lecture_date ?? "-",
    ageLabel: AGE_LABEL[lecture.age_group] ?? lecture.age_group,
    topic: topicObj?.name ?? "-",
    instructorName: instObj?.name ?? "-",
    durationLabel: durationLabel(lecture.duration_seconds),
    hasPlan,
    attendeeCount: (lecture.attendee_count ?? null) as number | null,
    institution: (lecture.institution ?? null) as string | null,
    selfEval: (lecture.self_eval ?? {}) as Record<string, string | null>,
    audioUrl,
    audioPurged: !!lecture.audio_deleted,
    transcript: ((transcript?.corrected_segments ?? transcript?.segments) ?? []) as ReviewData["transcript"],
    metrics: (analysis?.metrics ?? {}) as Record<string, number>,
    items: merged,
    overall: src.overall ?? { summary: "" },
    dataWarnings,
    correctionLog,
    version: (evaluation?.version ?? 0) as number,
    stale: !!evaluation?.stale,
    status: (evaluation?.status ?? "ai_draft") as string,
    rescoring: phase.rescoring,
    // 새 AI 초안이 있으면 '불러오기'용으로 함께 보낸다(자동 적용 아님).
    newAiDraft: newerAiDraft
      ? { at: aiDraftAt as string, items: mergeItems(rubricContent.items ?? [], (aiDraft.items ?? []) as ItemResult[]), overall: aiDraft.overall ?? { summary: "" } }
      : null,
    rubricVersion: ((rubric as { version?: number } | null)?.version ?? 1) as number,
  };

  return <ReviewEditor data={data} />;
}
