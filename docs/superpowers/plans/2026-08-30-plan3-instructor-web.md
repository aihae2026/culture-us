# 계획 3 — 강사 화면(Next.js) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 강사가 로그인해 강의를 업로드하고, 처리 상태를 보고, 관리자가 확정한 리포트(오디오+전사+4영역 평가)를 열람하고, 전사 오류·의견을 남길 수 있는 웹앱을 만든다.

**Architecture:** Next.js(App Router) + TypeScript + Tailwind. Supabase Auth로 로그인, `@supabase/ssr`로 서버/클라이언트 양쪽에서 세션 유지. 데이터는 RLS가 걸린 Supabase에 강사 본인 토큰으로 직접 질의(별도 API 서버 불필요). 화면 마크업·색·타이포는 아래 **Global Constraints의 팔레트·폰트 규격**을 기준으로 구현한다.

**Tech Stack:** Next.js 14+, React, TypeScript, Tailwind CSS, `@supabase/supabase-js`, `@supabase/ssr`, `recharts`(추이 그래프), Vitest(단위 테스트).

**Spec:** [docs/superpowers/specs/2026-08-30-lecture-analysis-design.md](../specs/2026-08-30-lecture-analysis-design.md)
**Visual reference:** 목업 파일과 게시 목업 링크는 제출용 정리 때 제거했다. 시각 규격은 아래 Global Constraints에 남아 있다.

## Global Constraints

- **브랜드**: 로고 워드마크 `CULTURE:US`. 팔레트(목업 기준): 배경 `#FFF9F3`, 카드 `#FFFFFF`, 주요색 코랄 `#FF7A5C`(hover `#F2603F`), 강점 초록 `#17B26A`/`#E9F9F1`, 개선 앰버 `#F79009`/`#FEF3E0`, 텍스트 `#3D342F`/`#6B615B`, 보더 `#F1E7DD`. 폰트: 로고·큰 숫자 `Jua`, 본문 `Noto Sans KR`.
- **역할 라우팅**: 로그인 후 `profiles.role`이 `instructor`면 강사 화면, `admin`이면 관리자 화면(계획 4)으로.
- **가시성**: 강사는 `evaluations.status='confirmed'`인 리포트만 볼 수 있다(RLS가 강제; UI도 "검토중"으로 표시).
- **연령대 라벨**: preschool=미취학 아동, elementary=초등학생, middle=중학생, high=고등학생.
- **접근성**: 클릭 대상 최소 44px, 폼 라벨 연결.
- **환경변수**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`만 클라이언트 노출(service_role 절대 금지).

---

## File Structure

```
web/
├─ package.json, tsconfig.json, tailwind.config.ts, next.config.mjs
├─ .env.local.example
├─ src/
│  ├─ lib/
│  │  ├─ supabase/client.ts      # 브라우저 클라이언트
│  │  ├─ supabase/server.ts      # 서버 컴포넌트/액션 클라이언트
│  │  └─ format.ts               # 연령대·상태·시간 라벨 (단위 테스트 대상)
│  ├─ middleware.ts              # 세션 갱신 + 미인증 보호
│  ├─ components/
│  │  ├─ TopNav.tsx
│  │  ├─ StatusBadge.tsx
│  │  ├─ AudioPlayer.tsx         # 타임스탬프 클릭 → seek
│  │  └─ TrendChart.tsx          # recharts 4영역 추이
│  └─ app/
│     ├─ layout.tsx, globals.css
│     ├─ login/page.tsx
│     ├─ (instructor)/dashboard/page.tsx
│     ├─ (instructor)/lectures/new/page.tsx
│     ├─ (instructor)/lectures/new/actions.ts   # 업로드 서버 액션
│     ├─ (instructor)/reports/[id]/page.tsx
│     ├─ (instructor)/reports/[id]/Feedback.tsx
│     └─ (instructor)/account/page.tsx
└─ tests/
   └─ format.test.ts
```

---

### Task 1: Next.js + Tailwind + Supabase 스캐폴드

**Files:** Create `web/` (create-next-app), `web/.env.local.example`, `web/src/lib/supabase/client.ts`, `web/src/lib/supabase/server.ts`, `web/tailwind.config.ts`(팔레트 토큰)

**Interfaces:**
- Produces: `createBrowserClient()`(client.ts), `createServerClient()`(server.ts) 팩토리. Tailwind에 브랜드 색 토큰 등록.

- [ ] **Step 1: 앱 생성**

Run: `npx create-next-app@latest web --typescript --tailwind --app --src-dir --no-eslint`
그리고: `cd web && npm i @supabase/supabase-js @supabase/ssr recharts && npm i -D vitest`

- [ ] **Step 2: 환경변수 예시**

`web/.env.local.example`:
```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>
```

- [ ] **Step 3: Supabase 클라이언트**

`web/src/lib/supabase/client.ts`:
```ts
import { createBrowserClient } from "@supabase/ssr";
export const supabaseBrowser = () =>
  createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
```
`web/src/lib/supabase/server.ts`:
```ts
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
export const supabaseServer = () => {
  const store = cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => store.getAll(), setAll: (xs) => xs.forEach(({name,value,options}) => store.set(name,value,options)) } },
  );
};
```

- [ ] **Step 4: Tailwind 팔레트**

`web/tailwind.config.ts`의 `theme.extend.colors`에 브랜드 토큰 추가:
```ts
colors: { brand: { DEFAULT: "#FF7A5C", dark: "#F2603F", soft: "#FFECE6" },
  paper: "#FFF9F3", ink: "#3D342F", muted: "#6B615B", line: "#F1E7DD",
  good: "#17B26A", goodbg: "#E9F9F1", warn: "#F79009", warnbg: "#FEF3E0" }
```
`globals.css`에 Google Fonts(`Jua`, `Noto Sans KR`) import + `body { background:#FFF9F3 }`.

- [ ] **Step 5: 검증**

Run: `cd web && npm run dev` → http://localhost:3000 접속, 기본 페이지 렌더 확인.

- [ ] **Step 6: Commit**

```bash
git add web
git commit -m "chore(web): Next.js+Tailwind+Supabase 스캐폴드, 브랜드 토큰"
```

---

### Task 2: 라벨 유틸 (format.ts) — 단위 TDD

**Files:** Create `web/src/lib/format.ts`, `web/tests/format.test.ts`

**Interfaces:**
- Produces: `ageGroupLabel(g)`, `lectureStatusLabel(s)`, `formatClock(sec)` (mm:ss).

- [ ] **Step 1: 실패 테스트**

`web/tests/format.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { ageGroupLabel, lectureStatusLabel, formatClock } from "../src/lib/format";
describe("format", () => {
  it("age", () => expect(ageGroupLabel("elementary")).toBe("초등학생"));
  it("status", () => expect(lectureStatusLabel("completed")).toBe("완료"));
  it("clock", () => expect(formatClock(738)).toBe("12:18"));
});
```

- [ ] **Step 2: 실패 확인 → 구현**

`web/src/lib/format.ts`:
```ts
export const ageGroupLabel = (g: string) =>
  ({ preschool: "미취학 아동", elementary: "초등학생", middle: "중학생", high: "고등학생" }[g] ?? g);
export const lectureStatusLabel = (s: string) =>
  ({ pending: "대기", processing: "AI 처리중", completed: "완료", failed: "실패" }[s] ?? s);
export const formatClock = (sec: number) => {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
};
```

- [ ] **Step 3: 통과 → Commit**

Run: `cd web && npx vitest run` → PASS.
```bash
git add web/src/lib/format.ts web/tests/format.test.ts
git commit -m "feat(web): 라벨/시간 포맷 유틸 + 테스트"
```

---

### Task 3: 로그인 + 세션 미들웨어 + 역할 라우팅

**Files:** Create `web/src/app/login/page.tsx`, `web/src/middleware.ts`

**Interfaces:**
- Consumes: supabase 클라이언트.
- Produces: `/login`(이메일·비번 → `signInWithPassword`), 로그인 후 `profiles.role`로 `/dashboard`(강사) 또는 `/admin`(관리자) 리다이렉트. 미들웨어는 세션 갱신 + 미인증 시 `/login`으로.

- [ ] **Step 1: 미들웨어**

`web/src/middleware.ts`:
```ts
import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

export async function middleware(req: NextRequest) {
  const res = NextResponse.next();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => req.cookies.getAll(),
      setAll: (xs) => xs.forEach(({ name, value, options }) => res.cookies.set(name, value, options)) } },
  );
  const { data: { user } } = await supabase.auth.getUser();
  const path = req.nextUrl.pathname;
  const isPublic = path.startsWith("/login") || path.startsWith("/_next") || path === "/";
  if (!user && !isPublic) return NextResponse.redirect(new URL("/login", req.url));
  return res;
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
```

- [ ] **Step 2: 로그인 페이지** (목업 `Login.dc.html`의 좌 브랜드 패널 + 우 폼 레이아웃 이식)

`web/src/app/login/page.tsx` — 클라이언트 컴포넌트. 이메일/비번 입력, 제출 시:
```ts
const supabase = supabaseBrowser();
const { error } = await supabase.auth.signInWithPassword({ email, password });
if (!error) {
  const { data: { user } } = await supabase.auth.getUser();
  const { data: prof } = await supabase.from("profiles").select("role").eq("id", user!.id).single();
  router.replace(prof?.role === "admin" ? "/admin" : "/dashboard");
}
```
좌측 패널 문구: "강의를 녹음하면, 성장이 보여요". 계정 안내: "계정은 관리자가 발급해 드려요".

- [ ] **Step 3: 검증**

계획 1 로컬 Supabase에 관리자·강사 계정 시드 후, `/login`에서 각 계정으로 로그인 → 각각 `/dashboard`, `/admin`으로 이동하는지 확인. 미인증 상태로 `/dashboard` 접근 시 `/login`으로 튕기는지 확인.

- [ ] **Step 4: Commit**

```bash
git add web/src/app/login web/src/middleware.ts
git commit -m "feat(web): 로그인 + 세션 미들웨어 + 역할 라우팅"
```

---

### Task 4: 공통 레이아웃 + 상단 내비 + 상태 배지

**Files:** Create `web/src/components/TopNav.tsx`, `web/src/components/StatusBadge.tsx`, `web/src/app/(instructor)/layout.tsx`

**Interfaces:**
- Produces: 강사 레이아웃(상단 CULTURE:US 로고 + 대시보드/내 강의/리포트 + 사용자). `StatusBadge` — 상태별 색(완료=초록, 검토중=파랑, 처리중=앰버).

- [ ] **Step 1: 서버 레이아웃에서 사용자·역할 가드**

`(instructor)/layout.tsx`: 서버 컴포넌트에서 `supabaseServer().auth.getUser()`로 사용자 로드, `profiles.role`이 admin이면 `/admin`으로 redirect, 아니면 `<TopNav user=…/>{children}` 렌더.

- [ ] **Step 2: StatusBadge**

`StatusBadge.tsx`: props `status`. 매핑 — completed→`bg-good/… text` "✓ 완료", in_review/ai_draft→ "관리자 검토중"(파랑), processing→"⏳ AI 처리중"(앰버), pending→"대기".

- [ ] **Step 3: 검증**

`/dashboard` 진입 시 상단 내비가 목업과 동일하게 보이는지, 로고 `CULTURE:US`가 코랄색으로 렌더되는지 확인.

- [ ] **Step 4: Commit**

```bash
git add web/src/components/TopNav.tsx web/src/components/StatusBadge.tsx "web/src/app/(instructor)/layout.tsx"
git commit -m "feat(web): 강사 레이아웃 + 상단 내비 + 상태 배지"
```

---

### Task 5: 강사 대시보드 (제출 목록 + 역량 추이)

**Files:** Create `web/src/app/(instructor)/dashboard/page.tsx`, `web/src/components/TrendChart.tsx`

**Interfaces:**
- Consumes: `lectures`(본인), `evaluations`(확정본, 영역 점수), `topics`.
- Produces: 요약 타일(총 제출/완료/검토중/처리중), `TrendChart`(최근 강의 4영역 흐름), 제출 목록 표(제목·주제·대상·업로드·상태).

- [ ] **Step 1: 데이터 로드 (서버 컴포넌트)**

```ts
const supabase = supabaseServer();
const { data: lectures } = await supabase
  .from("lectures")
  .select("id,title,age_group,created_at,status, topic:topics(name)")
  .order("created_at", { ascending: false });
```
확정 평가에서 영역 점수 추이는 파일럿에선 `evaluations.final->areas`에 관리자가 넣은 점수(있으면)를 사용하되, 없으면 추이 그래프는 "데이터가 쌓이면 표시" 플레이스홀더 카드로 대체(서술형 우선 원칙).

- [ ] **Step 2: 요약 타일 + 표** — 목업 `Dashboard.dc.html` 이식. 상태별 카운트는 `lectures`에서 집계.

- [ ] **Step 3: TrendChart** — `recharts` `LineChart`로 4영역(코랄/초록/파랑/앰버) 선. props로 시계열 배열 받음. 데이터 없으면 빈 상태 안내.

- [ ] **Step 4: 검증**

계획 2로 생성된 강의가 목록에 뜨고, 완료 건은 "완료" 배지, 미확정 건은 "관리자 검토중"으로 표시되는지 확인. 리포트 행 클릭 시 `/reports/[id]`로 이동.

- [ ] **Step 5: Commit**

```bash
git add "web/src/app/(instructor)/dashboard" web/src/components/TrendChart.tsx
git commit -m "feat(web): 강사 대시보드(목록·요약·추이)"
```

---

### Task 6: 강의 업로드 (Storage 업로드 + lecture 생성)

**Files:** Create `web/src/app/(instructor)/lectures/new/page.tsx`, `web/src/app/(instructor)/lectures/new/actions.ts`

**Interfaces:**
- Produces: 업로드 화면(드래그앤드롭 + 제목·연령대·주제 8선택). 제출 시 ① `lectures` insert(status=pending, audio_path 예약) ② Storage `lecture-audio/{instructor_id}/{lecture_id}.{ext}` 업로드 ③ `lectures.audio_path` 업데이트. 이후 워커가 자동 처리.

- [ ] **Step 1: 주제 로드** — 서버에서 `topics`(is_active, sort_order) 조회해 8개 칩 렌더.

- [ ] **Step 2: 업로드 플로우** (클라이언트)

```ts
const supabase = supabaseBrowser();
const { data: { user } } = await supabase.auth.getUser();
const { data: lec } = await supabase.from("lectures")
  .insert({ instructor_id: user!.id, title, age_group, topic_id, status: "pending" })
  .select("id").single();
const ext = file.name.split(".").pop();
const path = `${user!.id}/${lec!.id}.${ext}`;
await supabase.storage.from("lecture-audio").upload(path, file);
await supabase.from("lectures").update({ audio_path: path }).eq("id", lec!.id);
router.replace("/dashboard");
```

- [ ] **Step 3: 화면** — 목업 `Upload.dc.html` 이식(드롭존, 연령대 4선택, 주제 8칩, 제출 버튼). 파일 형식 mp3/wav 제한, 업로드 진행 표시.

- [ ] **Step 4: 검증**

짧은 mp3 업로드 → 대시보드에 "대기"로 나타나고, 워커(계획 2) 실행 시 "완료"로 바뀌는지 엔드투엔드 확인. Storage에 파일이 `{uid}/{lid}.mp3` 경로로 올라갔는지 Studio에서 확인.

- [ ] **Step 5: Commit**

```bash
git add "web/src/app/(instructor)/lectures"
git commit -m "feat(web): 강의 업로드(Storage+lecture 생성)"
```

---

### Task 7: 상세 리포트 (오디오+전사+4영역 평가+지표)

**Files:** Create `web/src/app/(instructor)/reports/[id]/page.tsx`, `web/src/components/AudioPlayer.tsx`

**Interfaces:**
- Consumes: `lectures`, `transcripts`, `analysis`, `evaluations`(confirmed).
- Produces: 목업 `Main.dc.html` 이식 — 오디오 플레이어(타임스탬프 클릭 seek), 전사(원어 태그), 4영역 탭(강점/개선점+근거), 종합 코멘트, 우측 지표 카드.

- [ ] **Step 1: 데이터 로드 + 확정 가드**

서버에서 4테이블 조회. `evaluations`가 없거나 `status!=confirmed`면(강사 RLS상 애초에 안 옴) "관리자 검토중입니다" 안내 화면. 오디오는 `supabase.storage.from('lecture-audio').createSignedUrl(audio_path, 3600)`로 서명 URL 생성.

- [ ] **Step 2: AudioPlayer** (클라이언트)

`<audio ref>` + 재생/일시정지 + 현재시간. 전사 타임스탬프 칩 클릭 시 `audioRef.current.currentTime = sec; play()`. `formatClock`로 시간 표시.

- [ ] **Step 3: 4영역 탭** — `final ?? ai_draft`의 `areas`를 탭으로. 각 영역 강점(초록)/개선점(앰버)+근거 타임스탬프 칩(클릭 시 seek). 종합 코멘트 카드(코랄 그라디언트). 지표 카드는 `analysis.metrics`(WPM 게이지·발화/침묵 바·질문/참여 타일).

- [ ] **Step 4: 검증**

확정된 강의 리포트를 열어 목업과 동일 구성인지, 타임스탬프 클릭 시 오디오가 그 지점으로 이동하는지, 탭 전환이 되는지 확인.

- [ ] **Step 5: Commit**

```bash
git add "web/src/app/(instructor)/reports" web/src/components/AudioPlayer.tsx
git commit -m "feat(web): 상세 리포트(오디오·전사·4영역·지표)"
```

---

### Task 8: 소통·이의신청 + 계정 관리

**Files:** Create `web/src/app/(instructor)/reports/[id]/Feedback.tsx`, `web/src/app/(instructor)/account/page.tsx`

**Interfaces:**
- Produces:
  - `Feedback` — 전사 오류 제보/의견을 `feedback_threads` insert(kind, timestamp_sec, body). 목록 표시.
  - 계정 화면 — 프로필(이름·출신국가·원어) 수정(`profiles` update), 비밀번호 변경(`supabase.auth.updateUser({ password })`).

- [ ] **Step 1: Feedback 컴포넌트**

리포트 하단 "전사 오류 제보하기"/"의견 남기기" → 모달/폼 → insert. `kind`는 버튼별로 `transcript_error`/`comment`. 등록 후 목록 갱신.

- [ ] **Step 2: 계정 화면** — 목업 톤 유지. 프로필 update, 비밀번호 변경 폼.

- [ ] **Step 3: 검증**

오류 제보 등록 → `feedback_threads`에 행 생성(Studio 확인). 프로필 이름 변경 후 새로고침 반영. 비밀번호 변경 후 재로그인 확인.

- [ ] **Step 4: Commit**

```bash
git add "web/src/app/(instructor)/reports/[id]/Feedback.tsx" "web/src/app/(instructor)/account"
git commit -m "feat(web): 소통·이의신청 + 계정 관리"
```

---

## 완료 기준 (Definition of Done)

- 강사가 로그인 → 업로드 → (워커 처리) → 확정 리포트 열람 → 오류 제보까지 브라우저에서 관통된다.
- 미확정 리포트는 강사에게 "검토중"으로만 보인다(확정 후 공개).
- 화면이 Global Constraints의 시각 규격과 일치한다.
- `vitest` 유틸 테스트 통과, 미인증 접근이 `/login`으로 차단된다.
