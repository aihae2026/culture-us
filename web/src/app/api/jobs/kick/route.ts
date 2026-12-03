import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { readKickConfig, kickWorker, type FetchLike } from "@/lib/kick";

// POST /api/jobs/kick — 업로드 직후 워커를 즉시 깨운다.
//
// 권한: 로그인만 확인한다. 이 경로로는 '무엇을 처리할지' 지정할 수 없고, 이미 큐에 있는
//       작업을 앞당기는 것뿐이다(등록은 register_upload가 권한 검사를 거쳐 한다).
//
// 항상 200을 돌려준다 — 업로드는 이미 성공했고, 실패해도 정각 실행이 처리하므로
// 강사에게 실패 화면을 띄울 이유가 없다. 실패 사실은 서버 로그에만 남긴다.
//
// 남용 우려: 워크플로에 concurrency group이 걸려 있어 호출이 몰려도 실행은 1개(+대기 1개)로
//       합쳐진다. 즉 반복 호출로 실행 횟수를 늘릴 수 없다.
export async function POST() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });

  const cfg = readKickConfig(process.env as Record<string, string | undefined>);
  if (cfg.kind === "missing") {
    // 설정하지 않은 상태 — 정상. 정각 실행에 맡긴다.
    return NextResponse.json({ ok: true, kicked: false, reason: "not_configured" });
  }
  if (cfg.kind === "invalid") {
    // 설정했는데 틀린 경우는 조용히 넘어가지 않는다. 안 그러면 되는 줄 알고 계속 기다리게 된다.
    console.error("[kick] 설정 오류:", cfg.reason);
    return NextResponse.json({ ok: true, kicked: false, reason: "invalid_config" });
  }

  const res = await kickWorker(cfg.config, fetch as unknown as FetchLike);
  if (!res.ok) console.error("[kick] 즉시 실행 호출 실패:", res.status ?? "-", res.reason ?? "");
  return NextResponse.json({ ok: true, kicked: res.ok });
}
