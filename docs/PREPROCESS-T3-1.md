# T3-1 — 필요한 전처리만 Vercel Python으로 분리

> ⛔ **이 방식은 더 이상 쓰지 않는다 (2026-09-18 제거).** 아래에 적힌 `web/api/` 파이썬 전처리와
> `web/vercel.json`은 저장소에서 삭제했다. 침묵 측정을 '질문 뒤 대기'로 바꾸면서 모든 지표가
> 전사만으로 나오게 되어(2026-09-17) 호출하는 곳이 한 곳도 남지 않았기 때문이다.
> 현재 처리는 전부 `web/scripts/worker/`(TypeScript, Cloud Run Job)에서 한다.
> 아래 내용은 **당시의 설계와 실측 기록**으로만 남긴다.

## 재사용 범위(실제 코드 확인 결과)
- 저장소에 **재사용 가능한 전처리 파이썬 코드는 없음**. 남은 파이썬은 `activate_v2.py`(루브릭 활성화·REST), `t1_permissions_test.py`(권한 테스트)뿐. 과거 STT는 임시 스크립트라 소실. 그 산출물 `transcript_demo2.json`도 제출용 정리 때 제거했다(코드에서 참조하지 않는 파일이었다).
- 따라서 전처리는 **새로 최소 구현**. 새 호스팅/상시 모델 서버 없이 **Vercel Python Function**(같은 호스팅)만 추가.

## 구성
| 파일 | 역할 |
|---|---|
| `web/api/preprocess.py` | Vercel 함수 핸들러(내부 인증·경로 검증·다운로드·전처리·complete/fail) |
| `web/api/_pre/core.py` | 스트리밍 전처리 코어(ffprobe 검증·에너지/VAD·분할 계획) |
| `web/api/_pre/measure.py` | 로컬 실측(시간/메모리/임시파일/동시실행) |
| `web/api/_pre/test_core.py` | 순수 로직 테스트 |
| `web/api/requirements.txt` | webrtcvad-wheels (ffmpeg는 §배포) |
| `web/vercel.json` | 함수 런타임/maxDuration 60s/메모리 1024MB |

## 안전(주입 차단·최소 권한)
- **내부 인증**: `Authorization: Bearer <worker_invoke>` 필수(없으면 401). 내부 비밀은 서버 env로만.
- **작은 작업 정보만**: 입력은 `{job_id, token, lecture_id, object_path}`. 임의 URL 입력 없음.
- **허용 객체만**: `object_path`가 DB `lectures.audio_path`와 **정확히 일치**할 때만 진행(임의 경로 차단).
- **셸 미사용**: ffmpeg/ffprobe는 `subprocess`에 **인자 리스트**로만 전달(셸 명령 주입 불가).
- **service_role 키·내부 비밀**: 서버(Function) 환경변수로만. 브라우저/로그 노출 금지.

## 비용·처리 조건 충족
- **형식 변환 생략**: 원본이 16k mono s16le면 `needsConversion=false`(데모 파일이 이미 그러함).
- **전체 PCM 미적재**: ffmpeg 파이프에서 30ms(960B) 프레임씩 읽어 소비 → 피크 메모리 ~3MB(8분 파일).
- **원본 무변형**: 파일을 자르거나 무음 삭제하지 않음. 시간축·채널 유지. 산출물은 '메타데이터'만.
- **에너지 침묵 ≠ VAD 비음성**: RMS dBFS 기반 `energySilence`와 webrtcvad 기반 `vadNonspeech`를 **각각** 산출(데모: 침묵 184구간 vs 비음성 135구간으로 실제 상이).
- **재실행 금지**: 전처리는 T3 `validate`(전처리) 단계 결과로 저장. 전사/프롬프트 수정은 이후 단계라 전처리를 재실행하지 않음(단계 유니크).
- **다운로드/결과 재사용**: 결과는 job.result에 저장되어 재사용.

## 실측(로컬, 승인된 데모 8분 파일 demo2.wav)
| 항목 | 단일 | 동시 2개 |
|---|---|---|
| 오디오 길이 | 470.5s(7.8분) | 동일 |
| 벽시계 시간 | **1.66s** | 5.12s |
| 피크 메모리(py) | **3.19MB** | 3.30MB |
| 최대 프레임 | 960B | 960B |
| 새 임시파일 | **0개** | 0개 |
| 변환 필요 | false | false |

- 1시간 추정: 약 12.6s(단일) → maxDuration 60s 내. 메모리는 길이와 무관하게 ~3MB(스트리밍).
- 실행: `python web/api/_pre/measure.py <file> [budget_s] [concurrency]`

## 제한·초과 시 정책
- 시간 예산(`PRE_TIME_BUDGET_S`, 기본 45s), 용량(`PRE_MAX_BYTES`, 기본 300MB), 단일 임시파일, 동시 상한은 T3 `job_config`(validate 단계)로 제어.
- **초과 시 반복 재시도하지 않음**: `limitExceeded=true`면 `complete/fail` 대신 **분할 계획**(`split_plan`: ffmpeg -ss/-t 시간 분할 청크 수) 반환.

## ④ 미구현 · 실측 필요(배포 환경)
- **ffmpeg/ffprobe 배포 환경 실행 검증**: Vercel Python 런타임엔 ffmpeg가 없음 → 정적 바이너리 제공 필요.
  - 방법 A: 정적 `ffmpeg`,`ffprobe`를 `web/api/_pre/bin/`에 두고 `FFMPEG_BIN`/`FFPROBE_BIN` env 지정.
  - 방법 B: 빌드 스텝에서 정적 빌드 내려받아 배치.
  - 검증: 배포 후 `GET /api/preprocess`(내부 인증 헤더)로 `healthcheck.ok=true` 확인.
- **승인된 1시간 파일 실측**: 현재 데모는 8분. 1시간 파일로 배포 환경에서 시간/메모리 재측정 필요(추정은 12.6s).
- **실제 STT/분석 배선**: 전처리 결과(침묵/VAD/코덱/길이)를 STT·지표에 연결하는 부분은 T3-2 이후.
- **호출 배선**: Cron/pg_net 또는 Edge worker가 `/api/preprocess`를 내부 비밀로 호출하도록 연결(현재 코드/문서만).
