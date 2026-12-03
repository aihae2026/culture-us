# 클라우드 이전 — 조사 결과와 계획

2026-09-15 작성. **여기 적힌 것은 전부 실제로 돌려 확인한 것이다.** 추정은 추정이라고 적는다.

---

## 결론 먼저

**권한 규칙 56개와 보안 함수 30개는 다시 쓰지 않아도 된다.** 그대로 옮겨진다.

가장 위험하다고 봤던 부분이 사라졌으므로, 이전 난이도가 크게 낮아졌다.

---

## 왜 그런가

정책 56개가 기대는 Supabase 고유 기능은 **`auth.uid()` 하나뿐**이다.

```
auth.uid()            63회 참조
public.is_admin()     74회 참조  ← 우리가 만든 함수. 속은 auth.uid()
public.is_suspended()  3회 참조  ← 마찬가지
```

즉 `auth.uid()`만 일반 PostgreSQL에서 만들어 주면 나머지는 평범한 SQL이라 그대로 돈다.
그 호환 계층이 [`supabase/gcp/00-compat.sql`](../supabase/gcp/00-compat.sql)이다.

## 실측 검증 (PostgreSQL 16.13, 2026-09-15)

`00-compat.sql` → `setup.sql`을 새 DB에 올리고 실제로 확인했다.

| 상황 | 결과 |
|---|---|
| 사용자를 안 심음 | 아무것도 안 보임 ✅ |
| 강사A로 조회 | A의 강의만 ✅ |
| 강사B로 조회 | B의 강의만 ✅ |
| 깨진 값을 심음 | 아무것도 안 보임 ✅ |
| A가 B의 강의 수정 시도 | `UPDATE 0` (막힘) ✅ |
| 트랜잭션 종료 후 | 값이 남지 않음 ✅ |

재현: [`supabase/gcp/01-rls-proof.sql`](../supabase/gcp/01-rls-proof.sql)

### 검증에서 드러난 것 (안 했으면 사고 났을 것들)

1. **`auth.users`에 `raw_user_meta_data`가 필요하다** — 가입 트리거가 이름을 꺼내 쓴다.
2. **`auth`·`storage` 스키마 사용 권한을 역할에 줘야 한다** — 없으면 "권한 없음" 오류.
3. **사용자 심기와 질의는 같은 트랜잭션이어야 한다** — `set_config(..., true)`는 트랜잭션 한정.
   깜빡하면 **데이터가 새는 게 아니라 안 보인다**(안전한 쪽으로 실패). 이 성질은 유지할 것.

---

## 마이그레이션 파일로 새 DB를 만들 수 있다 (2026-11-11 수정)

**예전에는 되지 않았다.** `migrations/` 파일을 날짜순으로 새 DB에 돌리면 중간에 멈췄다 —
09-09 파일이 09-13에 추가될 컬럼을 참조하는 식의 앞뒤 뒤바뀜이 세 군데 있었다.
그래서 이전 방법으로 '운영 DB를 그대로 떠서 옮기기'를 적어 두었다.

**지금은 파일명 순서대로 전부 적용하면 된다.** 오픈소스 공개를 준비하며 의존 순서를
바로잡았다(빈 PostgreSQL 16에 올려 확인). 설치 순서는 [README의 데이터베이스 준비](../README.md#설치-및-실행-방법)를 따른다.

- Supabase가 아닌 환경이면 `supabase/gcp/00-compat.sql` 을 가장 먼저 적용한다.
- `2026-09-09-t3-cron.sql` 은 `pg_cron` 이 있을 때만 적용된다. 없으면 건너뛰어도 된다
  (이 솔루션의 운영 환경도 pg_cron 대신 Cloud Scheduler를 쓴다).
- 적용 후 `supabase/tests/security_selftest.sql` 로 권한이 제대로 걸렸는지 확인한다.

**데이터를 함께 옮길 때**는 여전히 운영 DB를 떠서(dump) 옮기는 쪽이 빠르다. 스키마만
새로 만들 때 위 방법을 쓴다.

---

## 남은 작업 (실측 기준 재산정)

| 작업 | 상태 |
|---|---|
| 권한 규칙·보안 함수 이전 | ✅ **호환 계층으로 해결** |
| 스키마·데이터 이전 | dump/restore. 지금은 데이터가 거의 없어 쉽다 |
| 파일 저장소 이전 | 경로 규칙은 그대로, 서명 URL 개념도 동일 |
| **API 계층 신설** | 25개 (테이블×동작 조합). 호출 지점 91곳 교체 |
| **로그인 이전** | 가장 어려움. 초대·비밀번호 재설정 흐름 포함 |
| 이어올리기(tus) 재작성 | 방식이 달라 새로 |

### 메일에 대해

- Firebase Auth는 **초대·비밀번호 재설정 메일을 스스로 보낸다.** 별도 메일 서비스가 필요 없다.
- 지금 쓰는 Resend는 도메인 인증까지 끝난 상태이므로 **그대로 두는 편이 낫다.** 옮길 이유가 없다.
- (AWS SES로 옮기면 실사용 승인 심사를 기다려야 한다. 이미 되는 것을 다시 만드는 셈이다.)

---

## 원칙

**각 단계가 그 자체로 동작하는 상태여야 한다.** 절반만 옮긴 채로 밤을 넘기지 않는다.
어느 단계에서 막히면 그 앞 단계까지가 온전히 도는 상태로 두고 멈춘다.

---

# 1단계 — 워커를 Cloud Run으로 ✅ **완료(2026-09-16)**

**결과: 워커가 서울 리전 Cloud Run에서 실제로 돌았고, 10분마다 자동 실행된다.**
GitHub Actions가 멈춰도 전사·채점은 계속된다 — 이번 작업의 목표였다.

## 만들어진 것

| | 값 |
|---|---|
| 프로젝트 | `culture-us-psbfk` (번호 129302880497) |
| 리전 | `asia-northeast3` (서울) |
| 이미지 | `asia-northeast3-docker.pkg.dev/culture-us-psbfk/culture-us/worker:v1` |
| 작업 | Cloud Run Job `culture-us-worker` (타임아웃 3600s · 2 vCPU · 2Gi) |
| 자동 실행 | Cloud Scheduler `culture-us-worker-tick` — **`* * * * *` (1분마다)**, Asia/Seoul |
| 비밀값 | Secret Manager 3개 (SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY · OPENAI_API_KEY) |

## 실측

- 이미지 빌드 **2분 40초**, 첫 시도에 `STATUS: SUCCESS` (Dockerfile 수정 없이 통과)
- 첫 실행 `Container called exit(0)` — Supabase 접속·큐 확인·정상 종료 확인
- **자동 실행 정시성**: 예약 `00:30:00` → 실제 `00:30:01`(UTC). **1초 오차.**
  GitHub Actions 무료 스케줄은 실측 +72분·+117분 지각에 건너뛰기까지 있었다. 옮긴 이유가 이것이다.

## 실제로 밟은 순서 (그대로 재현 가능)

Cloud Shell에서 실행했다. 로컬에 도구를 설치할 필요가 없다.

```bash
# 0) 프로젝트 지정 + 서비스 켜기
gcloud config set project culture-us-psbfk
gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  cloudbuild.googleapis.com secretmanager.googleapis.com \
  cloudscheduler.googleapis.com sqladmin.googleapis.com storage.googleapis.com

# 1) 이미지 저장소
gcloud artifacts repositories create culture-us \
  --repository-format=docker --location=asia-northeast3

# 2) 코드 받기
git clone https://github.com/aihae2026/aihae_final16.git
cd aihae_final16/web

# 3) 빌드
gcloud builds submit --config cloudbuild.worker.yaml

# 4) 비밀값 3개는 웹 콘솔에서 넣었다(아래 '함정' 참고)
#    console.cloud.google.com/security/secret-manager

# 5) 워커가 비밀값을 읽을 수 있게 권한
PROJNUM=$(gcloud projects describe culture-us-psbfk --format='value(projectNumber)')
SA="$PROJNUM-compute@developer.gserviceaccount.com"
for S in SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY OPENAI_API_KEY; do
  gcloud secrets add-iam-policy-binding $S \
    --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor
done

# 6) 작업 만들기
gcloud run jobs create culture-us-worker \
  --image asia-northeast3-docker.pkg.dev/culture-us-psbfk/culture-us/worker:v1 \
  --region asia-northeast3 --task-timeout 3600s --max-retries 1 \
  --memory 2Gi --cpu 2 \
  --set-env-vars STT_LANG=ko \
  --set-secrets SUPABASE_URL=SUPABASE_URL:latest,SUPABASE_SERVICE_ROLE_KEY=SUPABASE_SERVICE_ROLE_KEY:latest,OPENAI_API_KEY=OPENAI_API_KEY:latest

# 7) 한 번 돌려 확인
gcloud run jobs execute culture-us-worker --region asia-northeast3 --wait

# 8) 10분마다 자동 실행
gcloud run jobs add-iam-policy-binding culture-us-worker --region asia-northeast3 \
  --member="serviceAccount:$SA" --role=roles/run.invoker
gcloud scheduler jobs create http culture-us-worker-tick \
  --location asia-northeast3 --schedule "*/10 * * * *" --time-zone "Asia/Seoul" \
  --uri "https://run.googleapis.com/v2/projects/culture-us-psbfk/locations/asia-northeast3/jobs/culture-us-worker:run" \
  --http-method POST --oauth-service-account-email "$SA"
```

## 시간을 잡아먹은 함정들 (다음에 또 겪지 않도록)

1. **Supabase가 보여주는 `API URL`을 그대로 쓰면 안 된다.**
   화면에는 `https://xxxxx.supabase.co/rest/v1/` 로 나오지만, `supabase-js`는
   **주소 본체만** 받아 `/rest/v1/`을 스스로 붙인다. 그대로 넣으면 경로가 두 번 붙어
   고장난다. 넣을 값은 `https://xxxxx.supabase.co` 까지다.

2. **비밀값은 터미널보다 웹 콘솔이 낫다.**
   Cloud Shell에서 `read`로 받으려 했더니 백스페이스가 안 먹고, 여러 줄 명령을
   붙여넣으면 `read`가 다음 줄을 입력으로 삼켜버렸다. Secret Manager 웹 화면의
   입력칸은 평범한 텍스트 상자라 붙여넣기·수정이 자유롭다. **웹 콘솔로 넣을 것.**

3. **서비스 계정 권한 두 가지를 미리 줘야 한다.** 안 주면 실행 시점에야 실패한다.
   - 비밀값 읽기: 각 secret에 `roles/secretmanager.secretAccessor`
   - Scheduler가 Job 실행: Job에 `roles/run.invoker`

4. **`gh auth login`이 중간에 이메일 인증(sudo mode)을 요구한다.** 당황하지 말 것.

5. **OpenAI 키는 목록 화면에서 다시 볼 수 없다.** 만들 때 한 번만 보인다.
   따로 보관해 둔 것이 없으면 새로 만들어야 한다(기존 키는 GitHub 워커가 쓰는 중이므로 삭제 금지).

## 지금 상태: 구글과 GitHub이 둘 다 돈다

의도된 상태다. 작업 큐가 `claim_job`으로 한 건씩 잠그기 때문에 **같은 강의를 두 번
처리하지 않는다.** 먼저 집은 쪽이 처리하고 나머지는 그냥 넘어간다. 그래서 전환 중에도
안전하고, 한쪽이 죽어도 다른 쪽이 계속한다.

---

# 지금의 전체 구성 (2026-09-16 기준)

```
Vercel          웹 화면 — 강사·관리자가 보는 곳
                https://app.edu-psbfk.com  (기관 도메인)
                https://cultureus-challenge.vercel.app  (벌셀 기본 주소)
   ↕
Supabase        데이터 · 로그인 · 파일 보관 (서울)
   ↕
Google Cloud    워커 — 전사 · 채점 (서울, 10분마다)
```

그 밖에: OpenAI(전사·채점 모델) · Resend(메일) · Cloudflare(도메인) · GitHub(코드)

## 워커 코드를 고쳤을 때 — 다시 배포하는 법

워커(`web/scripts/worker/**`)는 **Vercel에 올라가지 않는다.** 깃허브에 올려도 화면만 바뀔 뿐,
Google Cloud에서 도는 워커는 **예전 이미지 그대로**다. 고쳤으면 이미지를 다시 만들어야 한다.

Cloud Shell(`shell.cloud.google.com`)에서:

```bash
gcloud config set project culture-us-psbfk      # 쉘을 새로 열면 풀려 있다

cd ~/aihae_final16 && git pull origin main && cd web

# 태그를 올려서 만든다(v1을 덮어쓰지 않는다 → 문제가 생기면 v1로 되돌릴 수 있다)
gcloud builds submit --config cloudbuild.worker.yaml --substitutions=_TAG=v2

# 작업이 새 이미지를 쓰도록 바꾼다. ⚠️ 이 단계를 빼먹으면 예전 이미지가 계속 돈다.
gcloud run jobs update culture-us-worker \
  --image asia-northeast3-docker.pkg.dev/culture-us-psbfk/culture-us/worker:v2 \
  --region asia-northeast3

gcloud run jobs execute culture-us-worker --region asia-northeast3 --wait
```

되돌리려면 같은 `update` 명령에 `:v1`을 넣으면 된다(빌드 없이 즉시).

## ⚠️ 이 문서의 앞부분에 있던 오류 정정

작업 중 **"웹앱이 배포되어 있지 않다"고 판단해 Cloud Run에 웹 서비스를 하나 더 만들었으나,
사실은 처음부터 Vercel에 배포되어 운영 중이었다.** 저장소에 `vercel.json`이 없어 배포가
없다고 본 것이 원인이다 — Vercel은 그 파일 없이도 배포된다. 확인했어야 했다.

> ⚠️ **다시 한 번 강조.** `web/vercel.json`은 2026-09-18에 제거했다(파이썬 전처리 함수 설정만
> 들어 있었고 그 코드를 지웠으므로). **파일이 없다고 해서 배포가 없는 것이 아니다.**
> 프런트는 Vercel에서 `app.edu-psbfk.com`으로 돌고 있다. 같은 오판을 반복하지 말 것.

- 중복으로 만든 Cloud Run 웹 서비스(`culture-us-web`)는 **삭제했다.** 같은 앱이 두 주소로
  떠 있으면 한쪽만 옛 코드로 남는 사고가 나기 쉽다.
- `web/Dockerfile.web` 과 `web/cloudbuild.web.yaml` 은 **남겨 둔다.** 지금은 쓰지 않지만,
  나중에 프런트까지 옮길 일이 생기면 그대로 쓸 수 있고 검증도 끝난 상태다.
  **지금 프런트는 Vercel이다** — 헷갈리지 말 것.

## 커스텀 도메인 (2026-09-16 연결 완료)

`app.edu-psbfk.com` → Vercel. Cloudflare에 CNAME 한 줄.

| 항목 | 값 |
|---|---|
| Type | CNAME |
| Name | `app` |
| Target | Vercel이 발급한 `xxxx.vercel-dns-0NN.com` |
| **Proxy** | ⚠️ **DNS only(회색 구름)** — 주황(Proxied)이면 연결되지 않는다 |

**`edu-psbfk.com` 본체가 아니라 `app.` 하위로 붙였다.** 본체는 Resend 메일 발송에
쓰이고 있어(SPF/DKIM 인증 완료) 건드리면 메일이 깨질 수 있기 때문이다.

Supabase Authentication → URL Configuration 도 함께 갱신했다.
- Site URL: `https://app.edu-psbfk.com`
- Redirect URLs: `app.edu-psbfk.com/**` 추가(기존 `vercel.app/**` 유지)

---

## 실행 주기를 1분으로 둔 이유 (2026-09-16 결정)

'업로드 즉시 실행'을 제대로 하려면 앱(Vercel)이 Cloud Run Job API를 직접 불러야 하는데,
Vercel은 구글 밖이라 **서비스 계정 키를 Vercel에 두고 관리해야 한다.** 코드 수정과
인증 라이브러리 추가도 따라온다.

그래서 대신 **스케줄러 주기를 1분으로 줄였다.** 최대 대기 60초이고, 전사·채점 자체가
3분 이상 걸리므로 강사 체감으로는 즉시와 다르지 않다. 무엇보다 **관리할 비밀이 늘지 않는다**
— 키가 만료되거나 권한이 꼬이면 조용히 안 돌기 시작하는데, 그게 이 이전의 목적과 반대다.

**실행이 겹쳐도 안전하다.** 처리가 1분을 넘으면 다음 실행이 겹쳐 뜨지만, `claim_job`이
작업마다 리스를 걸어 잠그므로 같은 강의를 두 번 처리하지 않는다. 오히려 밀린 강의가
여러 건일 때는 나눠 처리해 더 빨리 끝난다.

비용은 공개 단가 기준 **월 1만 3천원 안팎으로 추정**(청구서로 확인한 값 아님).
부담되면 `*/3` 또는 `*/5`로 늘리면 된다.

## 남은 것

1. **(보류) 업로드 즉시 실행 대상 교체** — `src/lib/kick.ts`가 지금은 GitHub을 부른다.
   Cloud Run Job 실행으로 바꾼다. ⚠️ 프런트가 Vercel이므로 **Cloud Run Job을 부르려면
   자격 증명이 필요하다**(같은 구글 안이 아니라서 그냥 통하지 않는다). 서비스 계정 키를
   Vercel 환경변수에 두는 방식이 되는데, 키를 하나 더 관리하게 되므로
   **지금처럼 GitHub 호출을 유지하는 편이 나을 수도 있다.** 착수 전에 판단할 것.
2. **GitHub Actions cron 끄기** — 구글 스케줄러와 중복. 급하지 않다(서로 방해하지 않음).
3. (선택) DB·로그인·파일저장 이전 — 권한 규칙 재작성이 불필요함은 위에서 실측으로 확인됨.
