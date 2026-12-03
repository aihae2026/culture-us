import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { recomputeMetrics } from "@/lib/recompute";

// B-7 지표 재계산: 관리자가 전사·화자를 고친 뒤 호출. 코드(computeMetrics)로 지표를 다시 계산해 저장.
// - 읽기는 호출자(관리자) 세션(RLS). 쓰기는 save_analysis_metrics(SECURITY DEFINER, is_admin 재검증).
// - 숫자는 클라이언트가 준 값이 아니라 DB의 교정본에서 서버가 다시 계산(변조 방지).
export async function POST(req: Request) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });
  const { data: prof } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (prof?.role !== "admin") return NextResponse.json({ error: "관리자만 재계산할 수 있어요." }, { status: 403 });

  let lectureId = "";
  try { const b = await req.json(); lectureId = (b.lectureId ?? "").trim(); } catch { /* noop */ }
  if (!lectureId) return NextResponse.json({ error: "lectureId가 필요해요." }, { status: 400 });

  // 지표는 전부 전사(교정본 우선)와 강의 길이만으로 나온다 → 오디오를 다시 받을 필요가 없다.
  // 전사 '작업본'은 열 권한에서 막혀 있어 관리자 전용 함수로만 읽는다.
  // (2026-11-17-published-snapshot.sql — 강사에게는 공개 스냅샷만 보인다.)
  const [{ data: lecture }, { data: reviewJson }] = await Promise.all([
    supabase.from("lectures").select("duration_seconds").eq("id", lectureId).maybeSingle(),
    supabase.rpc("admin_get_review", { p_lecture_id: lectureId }),
  ]);
  const transcript = ((reviewJson ?? null) as {
    transcript?: { corrected_segments?: unknown; segments?: unknown } | null;
  } | null)?.transcript ?? null;

  const r = recomputeMetrics(transcript, lecture?.duration_seconds ?? null);
  // 계산할 전사가 없으면 '성공'이 아니다. 예전엔 ok:true 로 돌려줘서 호출부가 성공으로
  // 읽었고, 지표가 낡은 채로 공개까지 이어질 수 있었다. (2차 검토 3-1)
  if ("skipped" in r) {
    return NextResponse.json(
      { ok: false, skipped: r.skipped, error: "재계산할 전사가 없어요." },
      { status: 422 },
    );
  }

  const { error } = await supabase.rpc("save_analysis_metrics", {
    p_lecture_id: lectureId,
    p_metrics: r.metrics,
    p_metrics_meta: { recomputedAt: new Date().toISOString(), source: "correction", segmentCount: r.segmentCount },
  });
  if (error) {
    const status = error.message.includes("FORBIDDEN") ? 403 : 500;
    return NextResponse.json({ error: "재계산 저장 실패: " + error.message }, { status });
  }
  return NextResponse.json({ ok: true, segmentCount: r.segmentCount });
}
