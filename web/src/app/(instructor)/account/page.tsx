"use client";
import { useEffect, useRef, useState } from "react";
import TopNav from "@/components/TopNav";
import StateNotice from "@/components/StateNotice";
import { supabaseBrowser } from "@/lib/supabase/client";
import { isDuplicate, type GlossaryTerm as Term } from "@/lib/glossary";
import { COUNTRY_NAMES, languageNamesOf, isValidPair } from "@/lib/countries";
import PasswordChange from "@/components/PasswordChange";
const Card = ({ children }: { children: React.ReactNode }) => (
  <div className="bg-white border border-[#F1E7DD] rounded-[20px] p-7 mb-5">{children}</div>
);

export default function AccountPage() {
  const supabase = supabaseBrowser();
  const alive = useRef(true);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [uid, setUid] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [country, setCountry] = useState("");
  const [nativeLang, setNativeLang] = useState("");
  const [terms, setTerms] = useState<Term[]>([]);
  const [newTerm, setNewTerm] = useState("");
  const [newReading, setNewReading] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    alive.current = true;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!alive.current) return;
      if (!user) { setState("error"); return; }
      setUid(user.id);
      const [{ data: p, error: pe }, { data: g, error: ge }] = await Promise.all([
        supabase.from("profiles").select("name,country,native_language").eq("id", user.id).single(),
        supabase.from("glossaries").select("id,term,reading,note,scope,status,instructor_id").order("created_at"),
      ]);
      if (!alive.current) return; // 늦은 결과 차단
      if (pe || ge) { setState("error"); return; }
      if (p) { setName(p.name ?? ""); setCountry(p.country ?? ""); setNativeLang(p.native_language ?? ""); }
      setTerms((g ?? []) as Term[]);
      setState("ready");
    })();
    return () => { alive.current = false; };
  }, []); // eslint-disable-line

  const flash = (m: string) => { if (!alive.current) return; setMsg(m); setTimeout(() => alive.current && setMsg(""), 2500); };

  // 국가를 바꾸면 언어 선택을 초기화 — 그 나라에 없는 언어가 남아 있으면 안 되므로.
  const changeCountry = (c: string) => {
    setCountry(c);
    if (!languageNamesOf(c).includes(nativeLang)) setNativeLang("");
  };

  const langOptions = languageNamesOf(country);
  // 예전에 자유 입력으로 저장된 값(목록에 없는 값)은 지우지 않고 그대로 보여준다.
  const legacyLang = nativeLang && !langOptions.includes(nativeLang) ? nativeLang : "";

  const saveProfile = async () => {
    if (!uid || busy) return;
    if (country && nativeLang && !isValidPair(country, nativeLang)) {
      flash("선택한 국가에 없는 원어예요. 원어를 다시 골라 주세요."); return;
    }
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ name, country, native_language: nativeLang }).eq("id", uid);
    if (!alive.current) return;
    setBusy(false);
    flash(error ? "저장에 실패했어요. 다시 시도해 주세요." : "프로필을 저장했어요.");
  };

  const addTerm = async (scope: "personal" | "common") => {
    if (!uid || !newTerm.trim() || busy) return;
    // 중복 방지(같은 범위): 클라이언트 1차 확인(서버 유니크 인덱스가 최종 보장)
    const sameScope = terms.filter((t) => t.scope === scope && (scope === "common" || t.instructor_id === uid));
    if (isDuplicate(newTerm, sameScope)) { flash("이미 등록된 단어예요."); return; }
    setBusy(true);
    const status = scope === "common" ? "pending" : "approved"; // 공통은 관리자 승인 대기
    const { data, error } = await supabase.from("glossaries")
      .insert({ instructor_id: uid, term: newTerm.trim(), reading: newReading.trim() || null, note: scope === "common" ? "공통 제안" : "직접 등록", scope, status })
      .select("id,term,reading,note,scope,status,instructor_id").single();
    if (!alive.current) return;
    setBusy(false);
    if (error || !data) { flash(error?.code === "23505" ? "이미 등록된 단어예요." : "추가에 실패했어요."); return; }
    setTerms((t) => [...t, data as Term]);
    setNewTerm(""); setNewReading("");
    flash(scope === "common" ? "공통 용어로 제안했어요(관리자 승인 후 적용)." : "내 용어집에 추가했어요.");
  };

  const delTerm = async (id: string) => {
    if (busy) return;
    setBusy(true);
    const { error } = await supabase.from("glossaries").delete().eq("id", id);
    if (!alive.current) return;
    setBusy(false);
    if (error) { flash("삭제에 실패했어요."); return; }
    setTerms((t) => t.filter((x) => x.id !== id)); // 성공 확인 후 제거
  };

  return (
    <div className="grow bg-[#FFF9F3]">
      <TopNav active="account" />
      <div className="max-w-[680px] mx-auto px-5 sm:px-10 pt-10 pb-12">
        <h1 className="text-[26px] font-extrabold mb-1.5">계정 관리</h1>
        <p className="text-[15px] text-[#8A817C] mb-7">프로필과 나만의 용어집을 직접 관리할 수 있어요.</p>

        {state === "loading" && <Card><StateNotice kind="loading" /></Card>}
        {state === "error" && <Card><StateNotice kind="error" title="계정 정보를 불러오지 못했어요" desc="새로고침하거나 다시 로그인해 주세요." /></Card>}

        {state === "ready" && (
          <>
            <Card>
              <h3 className="text-base font-extrabold mb-4">프로필</h3>
              <div className="mb-5">
                <label className="block text-sm font-bold mb-2">이름</label>
                <input value={name} onChange={(e) => setName(e.target.value)} className="w-full px-4 py-3 bg-[#FBF3EC] border border-[#F1E7DD] rounded-xl text-[15px] outline-none focus:border-[#FF7A5C]" />
              </div>
              <div className="mb-5">
                <label className="block text-sm font-bold mb-2">출신 국가</label>
                <select value={country} onChange={(e) => changeCountry(e.target.value)} className="w-full px-4 py-3 bg-[#FBF3EC] border border-[#F1E7DD] rounded-xl text-[15px] outline-none focus:border-[#FF7A5C]">
                  <option value="">선택</option>
                  {COUNTRY_NAMES.map((c) => <option key={c}>{c}</option>)}
                  {country && !COUNTRY_NAMES.includes(country) && <option key={country}>{country}</option>}
                </select>
              </div>
              <div className="mb-5">
                <label className="block text-sm font-bold mb-2">원어(모국어)</label>
                <select value={nativeLang} onChange={(e) => setNativeLang(e.target.value)} disabled={!country}
                  className="w-full px-4 py-3 bg-[#FBF3EC] border border-[#F1E7DD] rounded-xl text-[15px] outline-none focus:border-[#FF7A5C] disabled:opacity-60">
                  <option value="">{country ? "선택" : "국가를 먼저 선택해 주세요"}</option>
                  {langOptions.map((l) => <option key={l}>{l}</option>)}
                  {legacyLang && <option key={legacyLang}>{legacyLang}</option>}
                </select>
                <p className="mt-2 text-[12.5px] text-[#A69C95] leading-relaxed">
                  강의 중 원어를 섞어 말할 때 AI가 더 정확히 받아적도록 <b>전사 힌트</b>로 쓰여요.
                  {legacyLang && <span className="block mt-1 text-[#B5560A]">지금 값 &lsquo;{legacyLang}&rsquo;은 목록에 없는 예전 값이에요. 위에서 다시 골라 주세요.</span>}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button onClick={saveProfile} disabled={busy} className="px-5 py-2.5 bg-[#FF7A5C] hover:bg-[#F2603F] disabled:opacity-60 transition text-white rounded-xl text-sm font-bold">프로필 저장</button>
                {msg && <span className={`text-sm ${msg.includes("실패") ? "text-[#EF4444]" : "text-[#17B26A]"}`}>{msg}</span>}
              </div>
            </Card>

            <Card>
              <h3 className="text-base font-extrabold mb-1">용어집</h3>
              <p className="text-[13px] text-[#A69C95] mb-4 leading-relaxed">등록한 단어는 AI 전사의 <b>힌트</b>로만 쓰여요(원문을 강제로 바꾸지 않아요). 공통 용어는 관리자 승인 후 모두에게 적용돼요.</p>

              {(() => {
                const personal = terms.filter((t) => t.scope === "personal" && t.instructor_id === uid);
                const commonApproved = terms.filter((t) => t.scope === "common" && t.status === "approved");
                const myPending = terms.filter((t) => t.scope === "common" && t.status === "pending" && t.instructor_id === uid);
                const Row = ({ t, del }: { t: Term; del?: boolean }) => (
                  <div className="flex items-center justify-between px-4 py-2.5 bg-[#FBF3EC] rounded-xl">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-sm font-bold">{t.term}</span>
                      {t.reading && <span className="text-[13px] text-[#3E6FD1] bg-[#EAF2FF] px-2 py-0.5 rounded-md">{t.reading}</span>}
                      {t.status === "pending" && <span className="text-[11px] text-[#B5560A] bg-[#FEF3E0] px-2 py-0.5 rounded-md font-bold">승인 대기</span>}
                    </div>
                    {del && <button onClick={() => delTerm(t.id)} disabled={busy} className="text-xs text-[#C0392B] hover:underline disabled:opacity-50">삭제</button>}
                  </div>
                );
                return (
                  <div className="flex flex-col gap-4 mb-4">
                    <div>
                      <div className="text-[13px] font-bold text-[#8A817C] mb-2">내 용어집 (개인)</div>
                      <div className="flex flex-col gap-2">
                        {personal.length === 0 && <p className="text-sm text-[#A69C95] py-1">아직 없어요.</p>}
                        {personal.map((t) => <Row key={t.id} t={t} del />)}
                      </div>
                    </div>
                    {myPending.length > 0 && (
                      <div>
                        <div className="text-[13px] font-bold text-[#8A817C] mb-2">내 공통 제안 (승인 대기)</div>
                        <div className="flex flex-col gap-2">{myPending.map((t) => <Row key={t.id} t={t} del />)}</div>
                      </div>
                    )}
                    <div>
                      <div className="text-[13px] font-bold text-[#8A817C] mb-2">공통 용어집 (승인됨 · 모두 공용)</div>
                      <div className="flex flex-col gap-2">
                        {commonApproved.length === 0 && <p className="text-sm text-[#A69C95] py-1">아직 없어요.</p>}
                        {commonApproved.map((t) => <Row key={t.id} t={t} />)}
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="flex gap-2 flex-wrap">
                <input value={newTerm} onChange={(e) => setNewTerm(e.target.value)} placeholder="단어 (예: 니하오)" className="flex-1 min-w-[140px] px-4 py-3 bg-[#FBF3EC] border border-[#F1E7DD] rounded-xl text-sm outline-none focus:border-[#FF7A5C]" />
                <input value={newReading} onChange={(e) => setNewReading(e.target.value)} placeholder="원어 표기 (선택)" className="w-40 px-4 py-3 bg-[#FBF3EC] border border-[#F1E7DD] rounded-xl text-sm outline-none focus:border-[#FF7A5C]" />
                <button onClick={() => addTerm("personal")} disabled={busy} className="px-4 bg-[#FFECE6] text-[#F2603F] rounded-xl text-sm font-bold whitespace-nowrap disabled:opacity-60">내 용어집</button>
                <button onClick={() => addTerm("common")} disabled={busy} className="px-4 bg-[#EEF1FB] text-[#4F6DDE] rounded-xl text-sm font-bold whitespace-nowrap disabled:opacity-60">공통 제안</button>
              </div>
            </Card>

            <Card>
              <h3 className="text-base font-extrabold mb-4">비밀번호 변경</h3>
              <PasswordChange />
            </Card>

            {/* 열람·정정·삭제·처리정지·동의철회를 어디에 요청하는지 알 수 있어야 권리가 실제로 행사된다. */}
            <Card>
              <h3 className="text-base font-extrabold mb-2">내 개인정보</h3>
              <p className="m-0 mb-3 text-[13px] leading-relaxed text-[#8A817C]">
                내 정보를 보거나 고치거나 지워 달라고, 또는 이미 한 동의를 거둬들이겠다고 요구하실 수 있어요.
                아래 방침의 연락처로 말씀해 주시면 지체 없이 처리해 드려요.
              </p>
              <a href="/privacy" target="_blank" rel="noopener"
                className="inline-flex items-center px-4 py-2.5 bg-white border border-[#F1E7DD] rounded-xl text-[13px] font-bold text-[#6B615B] hover:bg-[#FBF3EC] transition">
                개인정보 처리방침 보기 →
              </a>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

