import { STATUS } from "@/lib/mock";

export default function StatusBadge({ status }: { status: keyof typeof STATUS }) {
  const s = STATUS[status] ?? STATUS.pending;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-[5px] rounded-full text-xs font-bold ${s.cls}`}>
      {s.label}
    </span>
  );
}
