// 파기 대기표 처리 테스트 — 실행: cd web && npx tsx tests/storage-purge.test.ts
// 핵심: 지우지 못한 파일이 '조용히 완료 처리'되면 안 된다. 그게 이 기능의 존재 이유다.
import { purgePendingObjects, groupByBucket, type PendingRow, type PurgeClient } from "../src/lib/storage-purge";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };

type Call = { kind: string; arg: unknown };
function fakeClient(opts: {
  rows?: PendingRow[]; selectError?: string; removeError?: Record<string, string>; updateError?: string;
}) {
  const calls: Call[] = [];
  const client = {
    from() {
      return {
        select() {
          return { is() { return { order() { return { limit: async () => ({
            data: opts.selectError ? null : (opts.rows ?? []),
            error: opts.selectError ? { message: opts.selectError } : null,
          }) }; } }; } };
        },
        update(patch: Record<string, unknown>) {
          return { in: async (_c: string, ids: string[]) => {
            calls.push({ kind: "update", arg: { patch, ids } });
            return { error: opts.updateError ? { message: opts.updateError } : null };
          } };
        },
      };
    },
    storage: {
      from(bucket: string) {
        return { remove: async (paths: string[]) => {
          calls.push({ kind: "remove", arg: { bucket, paths } });
          const e = opts.removeError?.[bucket];
          return { error: e ? { message: e } : null };
        } };
      },
    },
  };
  return { client: client as unknown as PurgeClient, calls };
}

const row = (id: string, bucket: string, path: string): PendingRow => ({ id, bucket, path, attempts: 0 });

async function main() {
  console.log("== 버킷별 묶기 ==");
  const g = groupByBucket([row("1", "a", "x"), row("2", "b", "y"), row("3", "a", "z")]);
  check("버킷 2개", g.size === 2);
  check("a 버킷 2건", (g.get("a") ?? []).length === 2);
  check("경로 없는 행은 제외", groupByBucket([{ id: "1", bucket: "a", path: "", attempts: 0 }]).size === 0);
  check("버킷 없는 행은 제외", groupByBucket([{ id: "1", bucket: "", path: "x", attempts: 0 }]).size === 0);

  console.log("== 정상 파기 ==");
  {
    const { client, calls } = fakeClient({ rows: [row("1", "lecture-audio", "u/a.mp3"), row("2", "lecture-audio", "u/b.mp3")] });
    const r = await purgePendingObjects(client);
    check("2건 삭제", r.purged === 2 && r.failed === 0);
    const rm = calls.find((c) => c.kind === "remove")!.arg as { bucket: string; paths: string[] };
    check("한 번에 묶어서 삭제 요청", rm.paths.length === 2 && rm.bucket === "lecture-audio");
    const up = calls.find((c) => c.kind === "update")!.arg as { patch: Record<string, unknown>; ids: string[] };
    check("purged_at 기록", typeof up.patch.purged_at === "string" && up.ids.length === 2);
    check("이전 오류 기록은 지움", up.patch.last_error === null);
  }

  console.log("== 삭제 실패 — 완료 처리하면 안 된다 ==");
  {
    const { client, calls } = fakeClient({
      rows: [row("1", "lecture-audio", "u/a.mp3")],
      removeError: { "lecture-audio": "권한 없음" },
    });
    const r = await purgePendingObjects(client);
    check("실패로 집계", r.failed === 1 && r.purged === 0);
    check("오류 사유 보고", r.errors.some((e) => e.includes("권한 없음")));
    const up = calls.find((c) => c.kind === "update")!.arg as { patch: Record<string, unknown> };
    check("purged_at을 찍지 않음(다음에 재시도)", !("purged_at" in up.patch));
    check("실패 사유를 남김", typeof up.patch.last_error === "string");
  }

  console.log("== 여러 버킷 중 하나만 실패 ==");
  {
    const { client } = fakeClient({
      rows: [row("1", "lecture-audio", "a.mp3"), row("2", "lecture-plans", "b.pdf")],
      removeError: { "lecture-plans": "없는 버킷" },
    });
    const r = await purgePendingObjects(client);
    check("성공 1 · 실패 1 (한쪽 실패가 다른 쪽을 막지 않음)", r.purged === 1 && r.failed === 1);
  }

  console.log("== 가장자리 ==");
  {
    const { client, calls } = fakeClient({ rows: [] });
    const r = await purgePendingObjects(client);
    check("대기 0이면 아무 것도 안 함", r.pending === 0 && calls.length === 0);
  }
  {
    const { client } = fakeClient({ selectError: "연결 끊김" });
    const r = await purgePendingObjects(client);
    check("조회 실패는 오류로 보고(조용히 성공 아님)", r.errors.length === 1 && r.purged === 0);
  }
  {
    // 파일은 지워졌는데 기록만 실패 → 삭제는 성공으로 세되 오류는 보고한다.
    const { client } = fakeClient({ rows: [row("1", "lecture-audio", "a.mp3")], updateError: "기록 실패" });
    const r = await purgePendingObjects(client);
    check("기록 실패해도 삭제는 성공 집계 + 오류 보고", r.purged === 1 && r.errors.length === 1);
  }

  console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
  process.exit(fail === 0 ? 0 : 1);
}
main();
