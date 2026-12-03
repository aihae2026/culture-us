// 로그인/동의 순수 로직 — 동의 필요 판정, 동의 항목, 임시 비밀번호 생성.

// v2: 클라우드 STT(해외 제3자, OpenAI) 전송 고지 추가 → 기존 사용자 재동의 유도.
// v3: 국외 이전을 '별도 동의' 항목으로 분리하고 법정 고지 항목(이전받는 자·항목·국가·시기·방법·
//     보유기간·거부 방법과 효과)을 모두 적음. 동의 내용이 바뀌었으므로 전원 재동의.
//     버전이 3이면 '필수 동의 2개(수집·이용 / 국외 이전)를 모두 확인하고 동의했다'는 뜻이다.
// 처리방침·동의 문구가 바뀌면 이 숫자를 올린다. 올리는 즉시 기존 동의자도 다음 접속에서 다시 묻는다.
// 4 — 기관 확정본 처리방침 반영(2026-09-18). 수집 항목·위탁·해외 전송 고지 문구가 바뀌었다.
export const CONSENT_VERSION = 4;
const YEAR_MS = 365 * 24 * 3600 * 1000;

// 동의가 필요한가: 미동의 / 버전 상승 / 1년 초과.
export function needsConsent(consentAt: string | null, consentVersion: number | null, now = new Date()): boolean {
  if (!consentAt) return true;
  if ((consentVersion ?? 0) < CONSENT_VERSION) return true;
  const t = new Date(consentAt).getTime();
  if (Number.isNaN(t)) return true;
  return now.getTime() - t > YEAR_MS;
}

export const CONSENT_REQUIRED = {
  key: "privacy",
  label: "개인정보 수집·이용 동의 (필수)",
  // 문구는 기관 확정본 「개인정보 처리 방침」의 '로그인 시 간략 안내'를 그대로 쓴다.
  desc: "강의 분석을 위해 강의 녹음 파일을 사용합니다. 녹음된 강의는 글로 옮겨지고, AI를 이용해 강의 분석과 피드백 초안을 만듭니다. 이 과정에서 강의 녹음 파일과 분석에 필요한 정보가 미국에 있는 외부 업체로 전송될 수 있습니다. AI가 만든 평가 결과는 담당자가 확인하고 수정한 후 최종 리포트로 제공합니다. 강의 분석 결과는 인사평가나 재계약 등의 결정에 사용하지 않습니다. 동의하지 않으면 서비스를 이용할 수 없습니다.",
  link: "자세한 내용은 「개인정보 처리방침」에서 확인할 수 있습니다.",
};
export const CONSENT_OPTIONAL = [
  { key: "improve", label: "녹음·발음 데이터의 서비스 개선 활용 (선택)", desc: "품질 향상을 위해 비식별 처리 후 활용합니다. 동의하지 않아도 서비스 이용에 지장이 없습니다." },
  { key: "notify", label: "공지·교육 안내 수신 (선택)", desc: "기능 업데이트와 교육 관련 안내를 받습니다." },
];

// 임시 비밀번호 생성: 혼동되는 문자 제외, 대/소/숫자/기호 포함.
export function genTempPassword(len = 12): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789", "!@#$%^&*"];
  const all = sets.join("");
  const rand = (n: number) => {
    if (typeof globalThis.crypto?.getRandomValues === "function") {
      const a = new Uint32Array(1); globalThis.crypto.getRandomValues(a); return a[0] % n;
    }
    return Math.floor(Math.random() * n);
  };
  const out: string[] = sets.map((s) => s[rand(s.length)]); // 각 종류 1개 보장
  while (out.length < Math.max(len, sets.length)) out.push(all[rand(all.length)]);
  // 섞기
  for (let i = out.length - 1; i > 0; i--) { const j = rand(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join("");
}
