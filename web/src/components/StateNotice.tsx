// 로딩 / 빈 데이터 / 오류 / 접근 거부를 구분해 보여주는 공용 표시
export type StateKind = "loading" | "empty" | "error" | "denied";

const MAP: Record<StateKind, { icon: string; title: string; desc: string }> = {
  loading: { icon: "⏳", title: "불러오는 중…", desc: "잠시만 기다려 주세요." },
  empty: { icon: "📭", title: "아직 데이터가 없어요", desc: "" },
  error: { icon: "⚠️", title: "불러오지 못했어요", desc: "잠시 후 다시 시도해 주세요." },
  denied: { icon: "🔒", title: "접근 권한이 없어요", desc: "이 내용을 볼 수 있는 계정으로 로그인해 주세요." },
};

export default function StateNotice({ kind, title, desc, className = "" }: { kind: StateKind; title?: string; desc?: string; className?: string }) {
  const base = MAP[kind];
  return (
    <div className={`py-10 text-center ${className}`} role={kind === "error" ? "alert" : undefined} aria-busy={kind === "loading"}>
      <div className="text-3xl mb-2">{base.icon}</div>
      <div className="text-sm font-bold text-[#6B615B]">{title ?? base.title}</div>
      {(desc ?? base.desc) && <div className="text-[13px] text-[#A69C95] mt-1">{desc ?? base.desc}</div>}
    </div>
  );
}
