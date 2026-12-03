import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabase/server";
import { purgePendingObjects, type PurgeClient } from "@/lib/storage-purge";

// 파기 대기표 즉시 비우기 — 강사·관리자가 강의를 지운 직후 호출한다.
//
// 권한: 로그인만 확인한다. 여기서 지우는 건 '이미 권한 검사를 통과한 삭제'로 대기표에 올라간 것뿐이고
//       (delete_lecture가 권한을 확인한 뒤에만 대기표에 넣는다), 이 경로로 지울 대상을 지정할 수는 없다.
//       즉 로그인한 사람이 할 수 있는 일은 '이미 예약된 파기를 앞당기는 것'뿐이다.
// 놓쳐도 워커가 매시 실행될 때 회수하므로, 실패해도 파일이 영영 남지는 않는다.
export async function POST() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  // 키가 없으면 조용히 넘어간다 — 워커가 나중에 처리한다(삭제 자체는 이미 끝났으므로 사용자를 막지 않는다).
  if (!url || !serviceKey) return NextResponse.json({ ok: true, deferred: true });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const res = await purgePendingObjects(admin as unknown as PurgeClient);
  if (res.errors.length) console.error("[storage-purge]", res.errors.join(" | "));
  return NextResponse.json({ ok: true, purged: res.purged, failed: res.failed });
}
