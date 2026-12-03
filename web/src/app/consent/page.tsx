"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { CONSENT_REQUIRED, CONSENT_OPTIONAL, CONSENT_VERSION } from "@/lib/account";
import { CONSENT_TRANSFER, CROSS_BORDER_TRANSFERS, TRANSFER_FIELDS, PRIVACY_EFFECTIVE_LABEL } from "@/lib/privacy";

// 개인정보·이용 동의(항목 분리, 연1회). 필수 미동의 시 진입 불가.
export default function ConsentPage() {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const alive = useRef(true);
  const [required, setRequired] = useState(false);
  const [transfer, setTransfer] = useState(false);   // 국외 이전은 법상 '별도 동의'
  const [optional, setOptional] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const agree = async () => {
    if (!required) { setErr("개인정보 수집·이용에 동의해야 서비스를 이용할 수 있어요."); return; }
    if (!transfer) { setErr("국외 이전에 동의해야 강의를 전사·분석할 수 있어요. 아래 항목을 확인해 주세요."); return; }
    if (busy) return; setBusy(true); setErr("");
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setBusy(false); router.replace("/login"); return; }
    const { error } = await supabase.from("profiles").update({
      consent_at: new Date().toISOString(), consent_version: CONSENT_VERSION, consent_optional: optional,
    }).eq("id", user.id);
    if (!alive.current) return; setBusy(false);
    if (error) { setErr("저장에 실패했어요. 다시 시도해 주세요."); return; }
    router.replace("/dashboard");
  };

  return (
    <div className="grow bg-[#FFF9F3] flex items-center justify-center px-5 py-10">
      <div className="w-full max-w-[540px] bg-white border border-[#F1E7DD] rounded-[22px] p-5 sm:p-8">
        <h1 className="text-[22px] font-extrabold mb-1.5">이용 동의</h1>
        <p className="text-[14px] text-[#8A817C] mb-2">서비스 이용을 위해 아래 내용에 동의해 주세요. (1년마다 다시 확인해요)</p>
        <p className="text-[13px] text-[#B5560A] mb-6 leading-relaxed">개인정보 처리방침이 {PRIVACY_EFFECTIVE_LABEL}자로 변경되어 동의를 다시 받고 있습니다.</p>

        <label className="flex items-start gap-3 p-4 rounded-xl bg-[#FBF3EC] border border-[#F1E7DD] mb-3 cursor-pointer">
          <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} className="mt-1 w-5 h-5 accent-[#FF7A5C]" />
          <span><span className="text-[15px] font-bold">{CONSENT_REQUIRED.label}</span>
            <span className="block text-[13px] text-[#8A817C] mt-1 leading-relaxed">{CONSENT_REQUIRED.desc}</span>
            <span className="block text-[12px] text-[#6B615B] mt-2">
              {CONSENT_REQUIRED.link}{" "}
              <Link href="/privacy" target="_blank" className="text-[#4F6DDE] font-bold underline">개인정보 처리방침 보기</Link>
            </span></span>
        </label>

        {/* 국외 이전 — 법 제28조의8에 따라 '별도' 동의로 받고, 알려야 할 항목을 모두 적는다.
            특히 '거부 방법과 거부하면 어떻게 되는지'는 예전에 빠져 있던 항목이다. */}
        <div className="p-4 rounded-xl bg-[#FBF3EC] border border-[#F1E7DD] mb-3">
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" checked={transfer} onChange={(e) => setTransfer(e.target.checked)} className="mt-1 w-5 h-5 accent-[#FF7A5C]" />
            <span><span className="text-[15px] font-bold">{CONSENT_TRANSFER.label}</span>
              <span className="block text-[13px] text-[#8A817C] mt-1 leading-relaxed">{CONSENT_TRANSFER.lead}</span></span>
          </label>

          {CROSS_BORDER_TRANSFERS.map((t) => (
            <dl key={t.recipient} className="mt-3 mb-0 grid grid-cols-1 sm:grid-cols-[84px_1fr] gap-x-3 gap-y-1.5 text-[12px] leading-relaxed bg-white border border-[#F1E7DD] rounded-lg p-3">
              {TRANSFER_FIELDS.map((f) => (
                <div key={f.key} className="contents">
                  <dt className="text-[#A69C95] font-bold mt-1.5 sm:mt-0">{f.label}</dt>
                  <dd className="m-0 text-[#6B615B] break-words">{t[f.key]}</dd>
                </div>
              ))}
            </dl>
          ))}

          <p className="m-0 mt-3 text-[12px] leading-relaxed text-[#B5560A]">
            <b>{CONSENT_TRANSFER.refusalTitle}</b> {CONSENT_TRANSFER.refusal}
          </p>
        </div>

        {CONSENT_OPTIONAL.map((o) => (
          <label key={o.key} className="flex items-start gap-3 p-4 rounded-xl bg-white border border-[#F1E7DD] mb-3 cursor-pointer">
            <input type="checkbox" checked={!!optional[o.key]} onChange={(e) => setOptional((s) => ({ ...s, [o.key]: e.target.checked }))} className="mt-1 w-5 h-5 accent-[#4F6DDE]" />
            <span><span className="text-[14px] font-bold">{o.label}</span>
              <span className="block text-[13px] text-[#8A817C] mt-1 leading-relaxed">{o.desc}</span></span>
          </label>
        ))}

        <p className="mt-1 mb-0 text-[12px] text-[#A69C95] text-center">
          자세한 내용은 <a href="/privacy" target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-[#6B615B]">개인정보 처리방침</a>에서 보실 수 있어요.
        </p>

        {err && <p className="text-sm text-[#EF4444] mt-2 mb-1">{err}</p>}
        <button onClick={agree} disabled={busy}
          className="w-full mt-4 py-[14px] bg-[#FF7A5C] hover:bg-[#F2603F] disabled:opacity-60 text-white rounded-[14px] text-[15px] font-bold">
          {busy ? "처리 중…" : "동의하고 시작하기"}
        </button>
      </div>
    </div>
  );
}
