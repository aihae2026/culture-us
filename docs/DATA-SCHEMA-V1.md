# 공통 데이터 규격 v1 (T2)

- 시각(time)은 **원본 기준 초(sec) 숫자**로 통일. 화면 표시(mm:ss)는 포맷 시점에만 변환.
- 제공되지 않은 **confidence·언어는 임의 생성 금지** → `null`.
- 오류는 강제 캐스팅/0으로 숨기지 않음 → 검증에서 오류로 수집·노출.
- 정본 타입·검증: `web/src/lib/schema.ts`. 등급/평가결과 타입: `web/src/lib/rubric.ts`.

## 1) 전사 구간 (Segment) — 정본

| 필드 | 타입 | 설명 |
|---|---|---|
| `id` | string | 구간 ID (안정 참조용). 없으면 정규화 시 `seg-<index>` 생성 |
| `start` | number(초) | 시작 시각(원본 기준). 결손 시 NaN → 검증 오류(0으로 숨기지 않음) |
| `end` | number(초) | 끝 시각. `end >= start` |
| `text` | string | 표시 텍스트(교정본이면 교정값) |
| `role` | `"teacher"\|"student"\|"unknown"` | 화자 역할. 불명확 시 `unknown` |
| `speaker` | string \| null | 화자 ID. 미제공 시 null |
| `lang` | string \| null | 언어. **STT 제공 시에만**, 미제공 시 null |
| `isForeign` | boolean | 원어(코드스위칭) 추정 |

## 2) 전사 문서 (transcripts 행)

| DB 컬럼 | 타입 | 의미 |
|---|---|---|
| `segments` | jsonb[] | **STT 원문**(워커=service_role만 기록, 덮어쓰기 금지) |
| `corrected_segments` | jsonb[] \| null | **사람(관리자) 교정본**(관리자만) |
| `correction_log` | jsonb[] | **수정 이력** `[{at, by, count, note?}]` |
| `language` | text \| null | 문서 언어(STT 제공값). 미제공 시 null |
| `schema_version` | int | 입력(스키마) 버전 (현재 1) |
| `full_text` | text | 전체 텍스트(검색·프롬프트용) |

→ **원문·교정본·이력 3가지를 분리.** 화면에는 `corrected_segments ?? segments` 노출.

## 3) 평가 문서 (evaluations.ai_draft / final) — 정본

`{ rubricVersion:number, items: ItemResult[], overall:{summary, score?} }`

`ItemResult` = `{ id, status:"evaluated"|"insufficient", score:number|null(0~100), grade:"우수|양호|보통|개선필요"|null, summary, positiveEvidence:Evidence[], negativeEvidence:Evidence[], reasoning, feedback }`

`Evidence` = `{ text?, sec?:number(초), segmentId? }` — 근거 앵커는 **초(sec)** 또는 **segmentId**. 둘 중 하나면 검증 대상(존재/범위 확인), 둘 다 없으면 일반 근거(허용).

## 4) DB(snake) ↔ 화면 DTO(camel) 필드명 매핑 (불일치 해소)

| DB | 화면/정본 | 비고 |
|---|---|---|
| `is_foreign` | `isForeign` | `normalizeSegment`이 흡수 |
| `speech_ratio`,`silence_ratio` | `speechRatio`,`silenceRatio` | 지표 매핑 |
| `corrected_segments` | (표시용) `segments` 우선순위 | 교정본 우선 |
| `lecture_date` | `dateLabel` | 표시 포맷 |

→ 화면은 **정본 정규화(normalizeSegments)** 를 거쳐 필드명을 일원화.

## 5) 검증(오류 미은폐) — `schema.ts`

- `validateSegments(segs)` → 구간 id 누락/중복, text 타입, **start/end 누락·음수·역전(잘못된 시각)**, role 값
- `validateEvidence(ev, segs, duration)` → **없는 segmentId**, 범위 벗어난/구간에 없는 **잘못된 시각**
- `validateEvalDoc(doc, segs, duration, rubricItemIds)` → rubricVersion, 항목 id 누락/중복, **루브릭에 없는 항목 id**, status/score(0~100)/grade 값, 근거 검증

**금지**: 오류를 try/catch로 삼켜 0/기본값으로 대체하지 않음. 결손 시각은 NaN으로 남겨 검증에서 드러냄.

## 6) 하위호환

- 기존 `segments`(id/role/lang 없음)는 `normalizeSegment`이 `seg-<i>` id, `role="unknown"`, `lang=null`로 채워 **화면 호환 유지**(값을 지어내지 않고 결손은 결손으로).
