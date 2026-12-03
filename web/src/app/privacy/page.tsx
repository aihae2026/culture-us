import Link from "next/link";
import {
  SERVICE_TITLE, PRIVACY_EFFECTIVE_LABEL, PRIVACY_INTRO,
  PURPOSE_LEAD, PURPOSES, PURPOSE_NOTE,
  COLLECTED, VOICE_NOTE_TITLE, VOICE_NOTE, NOT_COLLECTED, AUTO_COLLECTED,
  COLLECTION_LEAD, COLLECTION_METHODS, COLLECTION_NOTE,
  RETENTION_LEAD, RETENTION, RETENTION_NOTE,
  DELETION,
  PROCESSOR_LEAD, PROCESSORS,
  TRANSFER_LEAD, CROSS_BORDER_TRANSFERS, TRANSFER_FIELDS, TRANSFER_NOTE, CONSENT_TRANSFER,
  AI_LEAD, AI_USES, AI_NOTE,
  LEARNER_VOICE,
  RIGHTS_LEAD, RIGHTS, RIGHTS_NOTE,
  SECURITY_LEAD, SECURITY,
  OFFICER_LEAD, PRIVACY_OFFICER, PRIVACY_MANAGER, OFFICER_NOTE,
  CHANGE_NOTICE, CLOSING,
} from "@/lib/privacy";

// 개인정보 처리방침 (법 제30조) — 로그인 없이 볼 수 있어야 하므로 proxy의 공개 경로에 넣었다.
// 본문은 src/lib/privacy.ts 한곳에서 온다. 동의 화면과 다른 말을 하지 않게 하기 위함이다.
// 문장은 기관 확정본을 그대로 쓴다. 여기서 말을 바꾸지 말 것.
export const metadata = { title: "개인정보 처리 방침 · CULTURE:US" };

const H = ({ n, children }: { n: string; children: React.ReactNode }) => (
  <h2 className="text-[17px] font-extrabold mt-9 mb-2.5 scroll-mt-6">
    <span className="text-[#FF7A5C] mr-1.5">{n}</span>{children}
  </h2>
);
const P = ({ children }: { children: React.ReactNode }) => (
  <p className="my-2.5 text-[14.5px] leading-[1.85] text-[#5C534E]">{children}</p>
);
const Card = ({ children }: { children: React.ReactNode }) => (
  <div className="my-3 p-4 rounded-[14px] bg-white border border-[#F1E7DD]">{children}</div>
);
const Bullets = ({ items }: { items: string[] }) => (
  <ul className="m-0 pl-5 text-[14px] leading-[1.9] text-[#5C534E]">
    {items.map((t) => <li key={t}>{t}</li>)}
  </ul>
);

export default function PrivacyPolicyPage() {
  return (
    <div className="grow bg-[#FFF9F3]">
      <div className="max-w-[760px] mx-auto px-5 sm:px-8 py-10 sm:py-14">
        <Link href="/login" className="text-[13px] text-[#A69C95] hover:text-[#6B615B]">← 로그인으로</Link>
        <p className="mt-3 mb-1 text-[14px] text-[#6B615B]">{SERVICE_TITLE}</p>
        <h1 className="text-[26px] sm:text-[30px] font-extrabold mb-1.5">개인정보 처리 방침</h1>
        <p className="m-0 text-[13px] text-[#A69C95]">시행일: {PRIVACY_EFFECTIVE_LABEL}</p>

        <div className="mt-6 p-4 sm:p-5 rounded-[14px] bg-[#FBF3EC] border border-[#F1E7DD]">
          {PRIVACY_INTRO.map((t) => <P key={t}>{t}</P>)}
        </div>

        <H n="1.">개인정보를 왜 수집하나요?</H>
        <P>{PURPOSE_LEAD}</P>
        {PURPOSES.map((g) => (
          <Card key={g.title}>
            <div className="text-[14.5px] font-extrabold mb-2 text-[#3D342F]">{g.title}</div>
            <Bullets items={g.items} />
          </Card>
        ))}
        <P><b>{PURPOSE_NOTE}</b></P>

        <H n="2.">어떤 개인정보를 수집하나요?</H>
        <P>서비스 이용을 위해 다음과 같은 정보를 수집합니다.</P>
        <Card>
          <ul className="m-0 pl-5 text-[14px] leading-[1.9] text-[#5C534E]">
            {COLLECTED.map((c) => (
              <li key={c.label}><b>{c.label}</b>: {c.detail}</li>
            ))}
          </ul>
        </Card>
        <div className="my-3 p-4 rounded-[14px] bg-[#FBF3EC] border border-[#F1E7DD]">
          <div className="text-[14.5px] font-extrabold mb-1 text-[#3D342F]">{VOICE_NOTE_TITLE}</div>
          <P>{VOICE_NOTE}</P>
        </div>
        <P>{NOT_COLLECTED}</P>

        <div className="mt-5">
          <div className="text-[15px] font-extrabold mb-1 text-[#3D342F]">{AUTO_COLLECTED.title}</div>
          <P>{AUTO_COLLECTED.lead}</P>
          <Card>
            <ul className="m-0 pl-5 text-[14px] leading-[1.9] text-[#5C534E]">
              <li><b>수집 항목</b>: {AUTO_COLLECTED.items}</li>
              <li><b>수집 목적</b>: {AUTO_COLLECTED.purpose}</li>
            </ul>
          </Card>
        </div>

        <H n="3.">개인정보는 어떻게 수집하나요?</H>
        <P>{COLLECTION_LEAD}</P>
        <Card><Bullets items={COLLECTION_METHODS} /></Card>
        <P>{COLLECTION_NOTE}</P>

        <H n="4.">개인정보를 얼마나 오래 보관하나요?</H>
        <P>{RETENTION_LEAD}</P>
        <div className="overflow-x-auto my-3">
          <table className="w-full min-w-[520px] border-collapse text-[13.5px]">
            <thead>
              <tr className="text-left text-[#A69C95]">
                <th className="font-bold py-2 pr-3 border-b border-[#F1E7DD]">구분</th>
                <th className="font-bold py-2 pr-3 border-b border-[#F1E7DD] whitespace-nowrap">보유 및 이용기간</th>
                <th className="font-bold py-2 border-b border-[#F1E7DD]">보유 및 이용 목적</th>
              </tr>
            </thead>
            <tbody>
              {RETENTION.map((r) => (
                <tr key={r.what} className="align-top">
                  <td className="py-3 pr-3 border-b border-[#F7F0E8] font-bold text-[#3D342F]">{r.what}</td>
                  <td className="py-3 pr-3 border-b border-[#F7F0E8] text-[#B5560A] font-bold">{r.period}</td>
                  <td className="py-3 border-b border-[#F7F0E8] text-[#5C534E] leading-relaxed">{r.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <P>※ {RETENTION_NOTE}</P>

        <H n="5.">개인정보는 어떻게 삭제하나요?</H>
        <P>{DELETION}</P>

        <H n="6.">개인정보를 다른 곳에 제공하나요?</H>
        <P>{PROCESSOR_LEAD}</P>
        <div className="overflow-x-auto my-3">
          <table className="w-full min-w-[520px] border-collapse text-[13.5px]">
            <thead>
              <tr className="text-left text-[#A69C95]">
                <th className="font-bold py-2 pr-3 border-b border-[#F1E7DD]">업체</th>
                <th className="font-bold py-2 pr-3 border-b border-[#F1E7DD]">맡기는 업무</th>
                <th className="font-bold py-2 border-b border-[#F1E7DD] whitespace-nowrap">개인정보가 저장되는 곳</th>
              </tr>
            </thead>
            <tbody>
              {PROCESSORS.map((p) => (
                <tr key={p.name} className="align-top">
                  <td className="py-3 pr-3 border-b border-[#F7F0E8] font-bold text-[#3D342F]">{p.name}</td>
                  <td className="py-3 pr-3 border-b border-[#F7F0E8] text-[#5C534E] leading-relaxed">{p.task}</td>
                  <td className="py-3 border-b border-[#F7F0E8] text-[#5C534E]">{p.where}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <H n="7.">개인정보가 해외로 전송되나요?</H>
        {TRANSFER_LEAD.map((t) => <P key={t}>{t}</P>)}
        {CROSS_BORDER_TRANSFERS.map((t) => (
          <Card key={t.recipient}>
            <div className="text-[15px] font-extrabold mb-2.5">{t.recipient} <span className="text-[#A69C95] font-bold text-[13px]">· {t.country}</span></div>
            <dl className="m-0 grid grid-cols-1 sm:grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-[13px] leading-relaxed">
              {TRANSFER_FIELDS.filter((f) => f.key !== "recipient" && f.key !== "country").map((f) => (
                <div key={f.key} className="contents">
                  <dt className="text-[#A69C95] font-bold mt-1.5 sm:mt-0">{f.label}</dt>
                  <dd className="m-0 text-[#5C534E] break-words">{t[f.key]}</dd>
                </div>
              ))}
            </dl>
          </Card>
        ))}
        <P>※ {TRANSFER_NOTE}</P>
        <div className="my-3 p-4 rounded-[14px] bg-[#FBF3EC] border border-[#F1E7DD]">
          <div className="text-[14.5px] font-extrabold mb-1 text-[#3D342F]">{CONSENT_TRANSFER.refusalTitle}</div>
          <P>{CONSENT_TRANSFER.refusal}</P>
        </div>

        <H n="8.">AI는 어떻게 사용하나요?</H>
        <P>{AI_LEAD}</P>
        <Card><Bullets items={AI_USES} /></Card>
        <P>{AI_NOTE}</P>

        <H n="9.">학습자의 목소리는 어떻게 처리하나요?</H>
        {LEARNER_VOICE.map((t) => <P key={t}>{t}</P>)}

        <H n="10.">개인정보에 대해 어떤 권리를 가지고 있나요?</H>
        <P>{RIGHTS_LEAD}</P>
        <Card><Bullets items={RIGHTS} /></Card>
        <P>{RIGHTS_NOTE}</P>

        <H n="11.">개인정보를 안전하게 보호하기 위해 어떤 조치를 하나요?</H>
        <P>{SECURITY_LEAD}</P>
        <Card>
          <ul className="m-0 pl-5 text-[14px] leading-[1.9] text-[#5C534E]">
            {SECURITY.map((s) => <li key={s.label}><b>{s.label}</b>: {s.detail}</li>)}
          </ul>
        </Card>

        <H n="12.">개인정보 보호책임자는 누구인가요?</H>
        <P>{OFFICER_LEAD}</P>
        <div className="overflow-x-auto my-3">
          <table className="w-full min-w-[420px] border-collapse text-[13.5px]">
            <thead>
              <tr className="text-left text-[#A69C95]">
                <th className="font-bold py-2 pr-3 border-b border-[#F1E7DD]">구분</th>
                <th className="font-bold py-2 pr-3 border-b border-[#F1E7DD]">{PRIVACY_OFFICER.role}</th>
                <th className="font-bold py-2 border-b border-[#F1E7DD]">{PRIVACY_MANAGER.role}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="py-3 pr-3 border-b border-[#F7F0E8] text-[#A69C95] font-bold">이름</td>
                <td className="py-3 pr-3 border-b border-[#F7F0E8] text-[#3D342F] font-bold">{PRIVACY_OFFICER.name}</td>
                <td className="py-3 border-b border-[#F7F0E8] text-[#3D342F] font-bold">{PRIVACY_MANAGER.name}</td>
              </tr>
              <tr>
                <td className="py-3 pr-3 border-b border-[#F7F0E8] text-[#A69C95] font-bold">직위</td>
                <td className="py-3 pr-3 border-b border-[#F7F0E8] text-[#5C534E]">{PRIVACY_OFFICER.title}</td>
                <td className="py-3 border-b border-[#F7F0E8] text-[#5C534E]">{PRIVACY_MANAGER.title}</td>
              </tr>
              <tr>
                <td className="py-3 pr-3 border-b border-[#F7F0E8] text-[#A69C95] font-bold">전화</td>
                <td className="py-3 border-b border-[#F7F0E8]" colSpan={2}>
                  <a href={`tel:${PRIVACY_OFFICER.phone.replace(/-/g, "")}`} className="text-[#4F6DDE] font-bold">{PRIVACY_OFFICER.phone}</a>
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-3 border-b border-[#F7F0E8] text-[#A69C95] font-bold">이메일</td>
                <td className="py-3 border-b border-[#F7F0E8]" colSpan={2}>
                  <a href={`mailto:${PRIVACY_OFFICER.email}`} className="text-[#4F6DDE] font-bold break-all">{PRIVACY_OFFICER.email}</a>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <P>{OFFICER_NOTE}</P>

        <H n="13.">개인정보 처리방침이 변경되면 어떻게 알리나요?</H>
        <P>{CHANGE_NOTICE}</P>

        <p className="mt-10 pt-5 border-t border-[#F1E7DD] text-[14px] text-[#5C534E]">
          {CLOSING}
        </p>
      </div>
    </div>
  );
}
