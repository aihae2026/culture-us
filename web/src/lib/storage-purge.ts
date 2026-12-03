// 파기 대기표 비우기 — storage_deletions에 쌓인 파일을 실제로 지운다.
//
// 왜 이 파일이 따로 있나:
//  - 강의를 지우면 DB 행은 사라지지만 스토리지의 음성 파일은 남는다(둘은 다른 저장소라 한 트랜잭션이 안 된다).
//  - 그래서 delete_lecture가 '지울 파일 경로'를 같은 트랜잭션에서 대기표에 남기고, 여기서 실제로 지운다.
//  - 실패하면 대기표에 그대로 남아 다음에 다시 시도된다. 조용히 누락되는 파일이 없다.
//
// 호출 위치: ① 강사·관리자가 삭제를 누른 직후(즉시 반영) ② 워커가 매시 실행될 때(놓친 것 회수)

// 이 모듈이 실제로 쓰는 기능만 좁게 적는다(테스트에서 가짜로 대체하기 쉽게).
export type PurgeClient = {
  from(table: string): {
    select(cols: string): {
      is(col: string, val: null): {
        order(col: string, opts: { ascending: boolean }): {
          limit(n: number): Promise<{ data: PendingRow[] | null; error: { message: string } | null }>;
        };
      };
    };
    update(patch: Record<string, unknown>): { in(col: string, vals: string[]): Promise<{ error: { message: string } | null }> };
  };
  storage: {
    from(bucket: string): { remove(paths: string[]): Promise<{ error: { message: string } | null }> };
  };
};

export type PendingRow = { id: string; bucket: string; path: string; attempts: number };
export type PurgeResult = { pending: number; purged: number; failed: number; errors: string[] };

export const PURGE_BATCH = 200;

// 버킷별로 묶는다 — 스토리지 삭제는 버킷 단위로 여러 경로를 한 번에 보낼 수 있다.
export function groupByBucket(rows: PendingRow[]): Map<string, PendingRow[]> {
  const m = new Map<string, PendingRow[]>();
  for (const r of rows) {
    if (!r?.bucket || !r?.path) continue;   // 망가진 행은 건너뛴다(전체가 멈추지 않게)
    const arr = m.get(r.bucket) ?? [];
    arr.push(r);
    m.set(r.bucket, arr);
  }
  return m;
}

export async function purgePendingObjects(admin: PurgeClient, limit = PURGE_BATCH): Promise<PurgeResult> {
  const out: PurgeResult = { pending: 0, purged: 0, failed: 0, errors: [] };

  const { data, error } = await admin
    .from("storage_deletions")
    .select("id,bucket,path,attempts")
    .is("purged_at", null)
    .order("requested_at", { ascending: true })
    .limit(limit);
  if (error) { out.errors.push("대기표 조회 실패: " + error.message); return out; }

  const rows = data ?? [];
  out.pending = rows.length;
  if (!rows.length) return out;

  const now = new Date().toISOString();
  for (const [bucket, group] of groupByBucket(rows)) {
    const paths = group.map((r) => r.path);
    const ids = group.map((r) => r.id);
    const { error: rmErr } = await admin.storage.from(bucket).remove(paths);

    if (rmErr) {
      // 지우지 못했다 → purged_at을 비워 둔 채 시도 횟수와 사유만 남긴다. 다음 실행에서 재시도된다.
      out.failed += group.length;
      out.errors.push(`${bucket}: ${rmErr.message}`);
      await admin.from("storage_deletions").update({ last_error: rmErr.message.slice(0, 500) }).in("id", ids);
      continue;
    }

    // 이미 없던 파일도 '지워진 상태'라는 목표는 같으므로 완료로 기록한다(영원히 재시도하지 않게).
    const { error: upErr } = await admin
      .from("storage_deletions")
      .update({ purged_at: now, last_error: null })
      .in("id", ids);
    if (upErr) {
      // 파일은 지워졌는데 기록만 실패 → 다음 실행에서 한 번 더 지우려 시도할 뿐 해는 없다.
      out.errors.push(`${bucket} 기록 실패: ${upErr.message}`);
    }
    out.purged += group.length;
  }
  return out;
}
