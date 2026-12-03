// 강사 출신 국가 · 원어 목록.
// 왜 목록으로 고정하나: 원어가 자유 입력이라 표기가 제각각이었고("중국어"/"중국"/"만다린"),
// 그러면 전사 힌트로도 통계로도 쓸 수 없다. 국가를 고르면 그 나라에서 쓰는 언어만 고르게 한다.
//
// code: Whisper가 아는 언어 코드. 지금은 '전사 힌트'에만 쓰고, 전사 언어(language)로는 보내지 않는다.
//   - 강의는 한국어로 진행되므로 language=ko가 맞다. 여기에 원어 코드를 넣으면 한국어가 망가진다.
//   - 대신 "강사가 OO어 단어를 섞어 말할 수 있다"는 힌트를 줘서 원어 단어를 더 정확히 받아적게 한다.

export type Language = { name: string; code: string };
export type Country = { name: string; languages: Language[] };

export const COUNTRIES: Country[] = [
  { name: "중국", languages: [{ name: "중국어(표준)", code: "zh" }, { name: "광둥어", code: "yue" }, { name: "조선어", code: "ko" }] },
  { name: "러시아", languages: [{ name: "러시아어", code: "ru" }] },
  { name: "몽골", languages: [{ name: "몽골어", code: "mn" }] },
  { name: "일본", languages: [{ name: "일본어", code: "ja" }] },
  { name: "카자흐스탄", languages: [{ name: "카자흐어", code: "kk" }, { name: "러시아어", code: "ru" }] },
  { name: "우즈베키스탄", languages: [{ name: "우즈베크어", code: "uz" }, { name: "러시아어", code: "ru" }] },
  { name: "베트남", languages: [{ name: "베트남어", code: "vi" }] },
  { name: "필리핀", languages: [{ name: "따갈로그어(필리핀어)", code: "tl" }, { name: "세부아노어", code: "ceb" }, { name: "영어", code: "en" }] },
  { name: "태국", languages: [{ name: "태국어", code: "th" }] },
  { name: "인도네시아", languages: [{ name: "인도네시아어", code: "id" }, { name: "자바어", code: "jw" }] },
  { name: "멕시코", languages: [{ name: "스페인어", code: "es" }] },
  { name: "페루", languages: [{ name: "스페인어", code: "es" }, { name: "케추아어", code: "qu" }] },
  { name: "볼리비아", languages: [{ name: "스페인어", code: "es" }, { name: "케추아어", code: "qu" }, { name: "아이마라어", code: "ay" }] },
  { name: "마다가스카르", languages: [{ name: "말라가시어", code: "mg" }, { name: "프랑스어", code: "fr" }] },
  { name: "모로코", languages: [{ name: "아랍어", code: "ar" }, { name: "베르베르어(타마지트어)", code: "ber" }, { name: "프랑스어", code: "fr" }] },
];

export const COUNTRY_NAMES: string[] = COUNTRIES.map((c) => c.name);

export function languagesOf(country: string | null | undefined): Language[] {
  return COUNTRIES.find((c) => c.name === country)?.languages ?? [];
}

export function languageNamesOf(country: string | null | undefined): string[] {
  return languagesOf(country).map((l) => l.name);
}

// 국가·언어 짝이 목록과 맞는지. (예전에 자유 입력으로 들어간 값은 여기서 false)
export function isValidPair(country: string | null | undefined, language: string | null | undefined): boolean {
  if (!country || !language) return false;
  return languageNamesOf(country).includes(language);
}

// 언어 이름 → Whisper 코드. 목록에 없으면 null(임의 코드 부여 금지).
export function languageCode(language: string | null | undefined): string | null {
  if (!language) return null;
  for (const c of COUNTRIES) {
    const hit = c.languages.find((l) => l.name === language);
    if (hit) return hit.code;
  }
  return null;
}
