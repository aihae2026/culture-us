# 계획 4 — 관리자 화면(Next.js) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 관리자가 전체 제출·처리 현황을 보고, AI 평가 초안을 검토·수정해 확정(강사에게 공개)하고, 강사 계정과 평가 기준(루브릭·주제)을 관리할 수 있는 화면을 만든다.

**Architecture:** 계획 3과 같은 Next.js 앱 내부의 `(admin)` 라우트 그룹. 관리자 전용 동작 중 **계정 생성**처럼 서비스 권한이 필요한 작업은 **서버 라우트(Route Handler)에서 `service_role` 키로만** 수행하고 클라이언트엔 노출하지 않는다. 조회·확정 등 RLS로 커버되는 작업은 관리자 토큰으로 직접 질의한다. 화면은 목업 `AdminDashboard.dc.html`, `AdminReview.dc.html`(쿨톤 슬레이트/블루 테마)을 이식한다.

**Tech Stack:** 계획 3과 동일 스택 + 서버 전용 `@supabase/supabase-js`(service_role) 관리 클라이언트.

**Spec:** [docs/superpowers/specs/2026-08-30-lecture-analysis-design.md](../specs/2026-08-30-lecture-analysis-design.md)
**Visual reference:** 목업 파일은 제출용 정리 때 제거했다. 시각 규격은 plan3의 Global Constraints를 따른다.

## Global Constraints

- **관리자 테마(목업 기준)**: 배경 `#F6F7FB`, 카드 `#FFFFFF`/보더 `#EAECF2`, 주요색 `#4F6DDE`, 텍스트 `#2B2F38`, 로고 마크 다크 `#2B2F38` + `관리자` 배지. 강점/개선 색은 강사 화면과 동일.
- **확정 규칙**: 관리자가 `evaluations.final`을 채우고 `status='confirmed'`, `confirmed_by`, `confirmed_at`을 기록해야 강사에게 공개. `ai_draft`는 절대 덮어쓰지 않고 보존.
- **계정 생성은 서버에서만**: `service_role` 키는 서버 Route Handler 환경변수(`SUPABASE_SERVICE_ROLE_KEY`)로만 사용. 클라이언트 번들 유입 금지.
- **루브릭 버전 규칙**(계획 1): 활성 루브릭은 항상 1개. 새 버전 저장 시 `version` 증가·기존 비활성화·신규 활성화를 한 트랜잭션처럼 처리.
- **관리자 가드**: 모든 `(admin)` 경로는 `profiles.role='admin'` 확인, 아니면 `/dashboard`로 리다이렉트.

---

## File Structure

```
web/src/app/(admin)/
├─ layout.tsx                    # 관리자 가드 + 관리자 TopNav(쿨톤)
├─ admin/page.tsx                # 전체 현황 대시보드
├─ admin/reviews/[id]/page.tsx   # 피드백 검토·확정
├─ admin/reviews/[id]/ReviewEditor.tsx
├─ admin/instructors/page.tsx    # 강사 계정 관리
├─ admin/instructors/actions.ts  # (server) 계정 생성/삭제 via service_role
├─ admin/rubric/page.tsx         # 루브릭·주제 관리
web/src/app/api/admin/create-instructor/route.ts   # service_role 계정 생성
web/src/components/AdminTopNav.tsx
web/src/lib/supabase/admin.ts    # 서버 전용 service_role 클라이언트
```

---

### Task 1: 관리자 레이아웃 + 가드 + 쿨톤 내비

**Files:** Create `web/src/app/(admin)/layout.tsx`, `web/src/components/AdminTopNav.tsx`

**Interfaces:**
- Produces: `(admin)` 레이아웃 — 서버에서 role 확인 후 admin 아니면 redirect. `AdminTopNav`(전체 현황/피드백 검토/강사 관리/평가 기준 + 관리자 배지).

- [ ] **Step 1: 가드 레이아웃**

`(admin)/layout.tsx`(서버 컴포넌트):
```tsx
const supabase = supabaseServer();
const { data: { user } } = await supabase.auth.getUser();
if (!user) redirect("/login");
const { data: prof } = await supabase.from("profiles").select("role,name").eq("id", user.id).single();
if (prof?.role !== "admin") redirect("/dashboard");
return (<div className="min-h-screen bg-[#F6F7FB]"><AdminTopNav name={prof.name} />{children}</div>);
```

- [ ] **Step 2: AdminTopNav** — 목업 이식(다크 로고 마크 + `CULTURE:US` + `관리자` 배지 + 4개 메뉴).

- [ ] **Step 3: 검증** — 관리자 계정으로 `/admin` 접근 가능, 강사 계정으로 접근 시 `/dashboard`로 리다이렉트 확인.

- [ ] **Step 4: Commit**

```bash
git add "web/src/app/(admin)/layout.tsx" web/src/components/AdminTopNav.tsx
git commit -m "feat(web/admin): 관리자 레이아웃 + 가드 + 내비"
```

---

### Task 2: 전체 현황 대시보드

**Files:** Create `web/src/app/(admin)/admin/page.tsx`

**Interfaces:**
- Consumes: `lectures`(전체), `evaluations`(검토 대기), `profiles`(강사 수).
- Produces: 요약 타일(전체 강사/이번 달 제출/검토 대기/AI 처리중), 검토 대기 리포트 목록(→검토 링크), AI 처리 현황(처리중 항목), 파이프라인 상태 카운트(대기/처리중/완료/실패).

- [ ] **Step 1: 집계 쿼리** — `lectures`를 status별 카운트, 이번 달 제출 수, `profiles`에서 instructor 수, `evaluations`에서 `status in (ai_draft,in_review)` 목록(강의·강사 조인).

- [ ] **Step 2: 화면** — 목업 `AdminDashboard.dc.html` 이식. 검토 대기 각 행에 "검토하기" → `/admin/reviews/[lecture_id]`.

- [ ] **Step 3: 검증** — 계획 2로 만든 미확정 평가가 "검토 대기"에, 상태 카운트가 실제 DB와 일치하는지 확인.

- [ ] **Step 4: Commit**

```bash
git add "web/src/app/(admin)/admin/page.tsx"
git commit -m "feat(web/admin): 전체 현황 대시보드"
```

---

### Task 3: 피드백 검토·확정 (핵심)

**Files:** Create `web/src/app/(admin)/admin/reviews/[id]/page.tsx`, `web/src/app/(admin)/admin/reviews/[id]/ReviewEditor.tsx`

**Interfaces:**
- Consumes: `lectures`, `transcripts`, `analysis`, `evaluations`(ai_draft), 강의 컨텍스트.
- Produces: 좌측 편집 가능한 초안(4영역 강점/개선점·종합), 우측 참고(강의 정보·지표·전사 미리보기). "확정하고 강사에게 공개" 시 `evaluations.final` 저장 + `status='confirmed'` + `confirmed_by`/`confirmed_at` 기록.

- [ ] **Step 1: 데이터 로드** — 관리자는 RLS상 미확정 평가도 조회 가능. `ai_draft`를 편집 초기값으로.

- [ ] **Step 2: ReviewEditor** (클라이언트)

편집 상태로 `final` 구조(`areas`, `overall`)를 관리. 각 영역 강점/개선점 텍스트 편집. 저장:
```ts
const supabase = supabaseBrowser();
const { data: { user } } = await supabase.auth.getUser();
await supabase.from("evaluations").update({
  final, status: "confirmed", confirmed_by: user!.id, confirmed_at: new Date().toISOString(),
}).eq("lecture_id", lectureId);
router.replace("/admin");
```
"임시 저장"은 `final`만 업데이트하고 `status='in_review'`로.

- [ ] **Step 3: 화면** — 목업 `AdminReview.dc.html` 이식. 상단 "AI 초안·검토 대기" 배지, 안내 배너("확정하면 강사에게 공개"), 확정 버튼(초록).

- [ ] **Step 4: 검증**

미확정 평가를 열어 수정 → "확정" → ① 강사 계정으로 로그인 시 해당 리포트가 이제 보이고 ② 내용이 수정본(final)인지, ③ `ai_draft`는 그대로 보존됐는지 확인.

- [ ] **Step 5: Commit**

```bash
git add "web/src/app/(admin)/admin/reviews"
git commit -m "feat(web/admin): AI 초안 검토·확정(강사 공개)"
```

---

### Task 4: 강사 계정 관리 (서버 service_role)

**Files:** Create `web/src/lib/supabase/admin.ts`, `web/src/app/api/admin/create-instructor/route.ts`, `web/src/app/(admin)/admin/instructors/page.tsx`

**Interfaces:**
- Produces:
  - `admin.ts`: 서버 전용 `supabaseAdmin()` (service_role). **`"server-only"` import로 클라이언트 유입 차단**.
  - Route `POST /api/admin/create-instructor` — 호출자가 admin인지 확인 후 `auth.admin.createUser`로 강사 생성(name/country/native_language 메타 포함, 트리거가 profiles 생성).
  - 강사 목록 화면 — 계정 목록·생성 폼·삭제·역할 표시.

- [ ] **Step 1: 서버 admin 클라이언트**

`web/src/lib/supabase/admin.ts`:
```ts
import "server-only";
import { createClient } from "@supabase/supabase-js";
export const supabaseAdmin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
```

- [ ] **Step 2: 생성 라우트 (호출자 admin 검증 필수)**

`route.ts`: 먼저 `supabaseServer().auth.getUser()`로 호출자 확인 → `profiles.role='admin'` 아니면 403. 그다음:
```ts
const admin = supabaseAdmin();
const { error } = await admin.auth.admin.createUser({
  email, password: tempPassword, email_confirm: true,
  user_metadata: { name, role: "instructor", country, native_language },
});
```
비밀번호는 임시 발급 후 강사에게 전달(강사가 최초 로그인 후 변경). 응답에 임시 비번 반환(관리자에게만).

- [ ] **Step 3: 강사 목록 화면** — `profiles`(role=instructor) 목록, "신규 강사 추가" 폼(이메일·이름·국가·원어), 삭제 버튼(→ `auth.admin.deleteUser`, 별도 라우트 동일 패턴).

- [ ] **Step 4: 검증**

관리자 화면에서 신규 강사 생성 → `profiles`에 instructor 행 생성 확인 → 그 계정으로 로그인 가능 확인. 삭제 시 계정·프로필 제거 확인. 강사 계정으로 이 라우트 직접 호출 시 403인지 확인.

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/supabase/admin.ts "web/src/app/api/admin/create-instructor" "web/src/app/(admin)/admin/instructors"
git commit -m "feat(web/admin): 강사 계정 생성/삭제(service_role 서버 전용)"
```

---

### Task 5: 루브릭·주제 관리 + 전사 교정 플라이휠

**Files:** Create `web/src/app/(admin)/admin/rubric/page.tsx`, `web/src/app/(admin)/admin/rubric/actions.ts`

**Interfaces:**
- Produces:
  - 루브릭 편집 — 활성 루브릭 `content`(4영역·항목) 수정 → "새 버전으로 저장"(version+1, 기존 비활성, 신규 활성).
  - 주제 편집 — `topics` 8개 소개/체험 설명 수정.
  - 교정 플라이휠 — `feedback_threads`(kind=transcript_error, status=open) 목록에서 "용어집 반영" 시 해당 강사 `glossaries`에 term 추가 + `status='resolved'`.

- [ ] **Step 1: 루브릭 새 버전 저장 (서버 액션)**

```ts
// 트랜잭션 대용: 순서 보장
await supabase.from("rubrics").update({ is_active: false }).eq("is_active", true);
const nextVersion = (currentVersion ?? 0) + 1;
await supabase.from("rubrics").insert({ version: nextVersion, title, content, is_active: true });
```
> 활성 유일 인덱스(계획 1) 때문에 반드시 기존 비활성화 후 삽입.

- [ ] **Step 2: 주제 편집** — `topics` update(intro_desc/experience_desc/name). 관리자 RLS로 허용됨.

- [ ] **Step 3: 교정 플라이휠 UI** — open 상태 transcript_error 목록, "용어집에 반영" 버튼 → `glossaries` insert(instructor_id=해당 강의 강사, term=제보 내용에서 관리자가 입력/확인) + feedback status resolved.

- [ ] **Step 4: 검증**

루브릭 항목 수정 후 새 버전 저장 → `rubrics`에 version=2 is_active=true, version=1 is_active=false 확인. 이후 새로 처리되는 평가가 version 2를 참조하는지(계획 2 워커가 활성 루브릭 사용) 확인. transcript_error 제보를 용어집에 반영 → `glossaries`에 term 추가 확인.

- [ ] **Step 5: Commit**

```bash
git add "web/src/app/(admin)/admin/rubric"
git commit -m "feat(web/admin): 루브릭·주제 관리 + 전사 교정 플라이휠"
```

---

## 완료 기준 (Definition of Done)

- 관리자가 검토 대기 → 초안 수정 → 확정 → 강사 공개까지 관통한다(ai_draft 보존, final 공개).
- 관리자가 강사 계정을 생성/삭제할 수 있고, 그 동작은 서버(service_role)에서만 일어난다.
- 루브릭 새 버전 저장 시 활성 루브릭이 1개로 유지되고, 이후 평가가 새 버전을 사용한다.
- 전사 오류 제보가 강사 용어집에 반영되어 정확도 플라이휠이 작동한다.
- 강사 계정으로 관리자 경로·라우트 접근이 차단된다.

---

## 파일럿 전체 완료 (계획 1~4 통합)

네 계획이 끝나면 파일럿 1~2단계가 완성된다:
1. **계획 1** 데이터 기반(로그인·표·저장소·시드)
2. **계획 2** 워커(업로드 강의 자동 전사·분석·평가초안)
3. **계획 3** 강사 화면(업로드·리포트·소통)
4. **계획 4** 관리자 화면(검토·확정·계정·기준 관리)

이후 3~4단계(대시보드 추이 고도화, 용량 자동관리, 재시도 UX, 화면 다듬기)는 파일럿 운영 중 추가한다.
