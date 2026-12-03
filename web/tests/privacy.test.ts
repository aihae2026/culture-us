// 고지 문구 테스트 — 실행: cd web && npx tsx tests/privacy.test.ts
// 국외 이전은 법(제28조의8 제2항)이 '알려야 할 항목'을 정해 두었다. 한 칸이라도 비면 고지가 성립하지 않는다.
// 나중에 이전받는 곳을 추가할 때 칸을 빠뜨리는 일을 막기 위한 테스트다.
import {
  CROSS_BORDER_TRANSFERS, TRANSFER_FIELDS, CONSENT_TRANSFER,
  RETENTION, PROCESSORS, RIGHTS, PRIVACY_OFFICER, PRIVACY_UPDATED_AT,
  AUDIO_RETENTION_DAYS, AUDIO_RETENTION_LABEL,
} from "../src/lib/privacy";
import { CONSENT_VERSION, CONSENT_REQUIRED, needsConsent } from "../src/lib/account";

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { console.log((c ? "  ✅ " : "  ❌ ") + n); c ? pass++ : fail++; };

console.log("== 국외 이전 고지 항목 ==");
check("이전받는 곳이 최소 1곳 적혀 있다", CROSS_BORDER_TRANSFERS.length >= 1);
check("법정 고지 항목 8칸이 정의되어 있다", TRANSFER_FIELDS.length === 8);
for (const t of CROSS_BORDER_TRANSFERS) {
  for (const f of TRANSFER_FIELDS) {
    const v = t[f.key];
    check(`${t.recipient} — ${f.label} 채워짐`, typeof v === "string" && v.trim().length > 0);
  }
}
check("OpenAI가 포함되어 있다", CROSS_BORDER_TRANSFERS.some((t) => /OpenAI/i.test(t.recipient)));
check("이전 국가가 명시되어 있다", CROSS_BORDER_TRANSFERS.every((t) => t.country.trim().length > 0));

console.log("== 거부 권리 안내 ==");
check("거부 방법·효과 문구가 있다", CONSENT_TRANSFER.refusal.trim().length > 30);
check("거부하면 어떻게 되는지 적혀 있다", /이용하실 수 없습니다|이용할 수 없/.test(CONSENT_TRANSFER.refusal));
// 확정본은 '철회' 대신 '취소'라고 쓴다. 말이 아니라 뜻(되돌릴 수 있음)을 확인한다.
check("철회(취소) 방법이 적혀 있다", /철회|취소/.test(CONSENT_TRANSFER.refusal));
check("철회하면 녹음을 지운다는 안내가 있다", /삭제|파기/.test(CONSENT_TRANSFER.refusal));
check("국외 이전이 별도 항목이다(필수 표기)", CONSENT_TRANSFER.label.includes("필수"));

console.log("== 동의 버전 ==");
check("버전이 4 이상(기관 확정본 반영)", CONSENT_VERSION >= 4);
// 내용이 바뀌면 버전이 올라야 기존 이용자에게 다시 묻는다. 그 동작을 못 박는다.
check("옛 버전 동의자는 재동의 대상", needsConsent(new Date().toISOString(), CONSENT_VERSION - 1) === true);
check("현재 버전 동의자는 재동의 불필요", needsConsent(new Date().toISOString(), CONSENT_VERSION) === false);
check("1년 지나면 재동의", needsConsent(new Date(Date.now() - 400 * 864e5).toISOString(), CONSENT_VERSION) === true);

console.log("== 필수 동의문 ==");
// 확정본은 '전사' 대신 '글로 옮겨지고'라고 풀어 쓴다. 두 표현 모두 받는다.
check("수집 항목이 구체적으로 적혀 있다", /녹음/.test(CONSENT_REQUIRED.desc) && /전사|글로 옮/.test(CONSENT_REQUIRED.desc));
// 해외 전송은 동의문 안에서도 알리고(아래), 별도 동의 항목으로도 받는다(CONSENT_TRANSFER).
check("해외 전송 사실이 동의문에 적혀 있다", /미국|해외/.test(CONSENT_REQUIRED.desc));
check("평가 결과를 인사에 쓰지 않는다고 적혀 있다", /인사평가/.test(CONSENT_REQUIRED.desc));
check("처리방침으로 가는 안내가 있다", /처리방침/.test(CONSENT_REQUIRED.link));

console.log("== 처리방침 필수 항목 ==");
// 법 제30조가 요구하는 항목이 데이터로 갖춰져 있는지. 빈칸인 채로 공개되는 일을 막는다.
check("보유기간이 항목별로 정해져 있다", RETENTION.length >= 3);
check("보유기간에 '왜'가 함께 적혀 있다", RETENTION.every((r) => r.what.trim() && r.period.trim() && r.why.trim().length > 10));
check("녹음 원본은 기간이 한정되어 있다", RETENTION.some((r) => /녹음/.test(r.what) && /1년/.test(r.period)));
check("위탁받는 곳이 적혀 있다", PROCESSORS.length >= 3 && PROCESSORS.every((p) => p.name && p.task && p.where));
check("데이터베이스가 국내(서울)임을 명시", PROCESSORS.some((p) => /Supabase/.test(p.name) && /서울|대한민국/.test(p.where)));
// 정기 분석은 국내(Cloud Run 서울)에서 돈다. 위탁 표에서 빠지면 고지가 실제와 어긋난다.
check("분석 실행 환경(Google Cloud)이 위탁 표에 있다", PROCESSORS.some((p) => /Google/.test(p.name)));
check("정보주체 권리 5가지가 적혀 있다", RIGHTS.length >= 5);
check("열람·정정·삭제·처리정지·철회가 모두 포함", ["열람", "정정", "삭제", "처리정지", "철회"].every((k) => RIGHTS.some((r) => r.includes(k))));

console.log("== 개인정보 보호책임자 ==");
check("기관·성명·전화·이메일이 모두 있다",
  !!PRIVACY_OFFICER.org && !!PRIVACY_OFFICER.name && !!PRIVACY_OFFICER.phone && !!PRIVACY_OFFICER.email);
check("이메일 형식", /@/.test(PRIVACY_OFFICER.email));
check("전화 형식", /^\d{2,3}-\d{3,4}-\d{4}$/.test(PRIVACY_OFFICER.phone));
check("시행일이 적혀 있다", /^\d{4}-\d{2}-\d{2}$/.test(PRIVACY_UPDATED_AT));

console.log("== 국외이전 목록이 위탁 목록과 어긋나지 않는다 ==");
// 위탁 표에 '국외'라고 적어 놓고 국외이전 표에서 빠지면 고지가 어긋난다.
for (const p of PROCESSORS.filter((x) => /국외|미국/.test(x.where))) {
  const name = p.name.replace(/,.*$/, "").trim();
  check(`${p.name} 은 국외이전 목록에도 있다`, CROSS_BORDER_TRANSFERS.some((t) => t.recipient.includes(name)));
}

console.log("== 보유기간과 자동 파기가 같은 값을 본다 ==");
// 방침에 '1년'이라 적고 코드가 다른 기준으로 지우면 그게 거짓 고지다. 같은 상수를 쓰는지 못 박는다.
check("녹음 보유기간 상수가 1년(365일)", AUDIO_RETENTION_DAYS === 365);
check("방침 문구가 상수에서 온다", RETENTION.some((r) => r.period === AUDIO_RETENTION_LABEL));
check("문구와 일수가 뜻이 맞는다(1년↔365일)", /1년/.test(AUDIO_RETENTION_LABEL) && AUDIO_RETENTION_DAYS >= 365 && AUDIO_RETENTION_DAYS <= 366);
check("보유기간은 최소 1일 이상", AUDIO_RETENTION_DAYS >= 1);

console.log(`\n== 요약 ==\n통과 ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
