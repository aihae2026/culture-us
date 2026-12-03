# T1 권한 테스트 — 익명 / 강사A / 강사B / 관리자의 직접 API 접근·금지 작업 검증
# (마이그레이션 2026-09-09-t1-permissions.sql 적용 후 실행)
#
# ⚠️ 접속 정보와 계정 비밀번호를 이 파일에 적지 않는다.
#    예전에는 실제 관리자 비밀번호가 여기 그대로 박혀 있었고, 저장소를 공유하는 순간
#    누구나 관리자로 로그인할 수 있는 상태였다. 전부 환경변수로 옮겼고,
#    값이 없으면 실행을 거부한다(빈 값으로 조용히 도는 것이 더 위험하다).
#
# 실행 방법:
#   bash / macOS / Linux
#     export SUPABASE_URL="https://<프로젝트>.supabase.co"
#     export SUPABASE_ANON_KEY="<anon 키>"
#     export T1_ADMIN_EMAIL="..."      && export T1_ADMIN_PASSWORD="..."
#     export T1_TEACHER_A_EMAIL="..."  && export T1_TEACHER_A_PASSWORD="..."
#     export T1_TEACHER_B_EMAIL="..."  && export T1_TEACHER_B_PASSWORD="..."
#     python supabase/tests/t1_permissions_test.py
#
#   PowerShell
#     $env:SUPABASE_URL="https://<프로젝트>.supabase.co"; $env:SUPABASE_ANON_KEY="<anon 키>"
#     $env:T1_ADMIN_EMAIL="..."; $env:T1_ADMIN_PASSWORD="..."   (나머지도 같은 방식)
#     python supabase/tests/t1_permissions_test.py
#
# 이 테스트는 실제 계정으로 로그인하고 데이터를 만들어 본다. 운영 데이터가 있는
# 프로젝트보다는 테스트 프로젝트에서 돌리는 것을 권한다.
import os, sys, json, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")

def env(name):
    """환경변수를 읽되, 없으면 무엇을 넣어야 하는지 알려주고 멈춘다."""
    v = (os.environ.get(name) or "").strip()
    if not v:
        print(f"❌ 환경변수 {name} 가 없습니다. 파일 위쪽의 '실행 방법'을 참고해 설정한 뒤 다시 실행하세요.")
        sys.exit(2)
    return v

URL = env("SUPABASE_URL").rstrip("/")
ANON = env("SUPABASE_ANON_KEY")
A = (env("T1_TEACHER_A_EMAIL"), env("T1_TEACHER_A_PASSWORD"))
ADMIN = (env("T1_ADMIN_EMAIL"), env("T1_ADMIN_PASSWORD"))
B = (env("T1_TEACHER_B_EMAIL"), env("T1_TEACHER_B_PASSWORD"))

results = []
def rec(name, ok, detail=""):
    results.append((name, ok, detail)); print(("  ✅" if ok else "  ❌") + f" {name}" + (f" — {detail}" if detail else ""))

def api(method, path, token, body=None):
    r = urllib.request.Request(URL + path, data=(json.dumps(body).encode() if body is not None else None), method=method)
    r.add_header("apikey", ANON); r.add_header("Authorization", "Bearer " + token); r.add_header("Content-Type", "application/json")
    r.add_header("Prefer", "return=representation")
    try:
        with urllib.request.urlopen(r) as resp:
            raw = resp.read().decode(); return resp.status, (json.loads(raw) if raw.strip() else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()

def login(email, pw):
    r = urllib.request.Request(URL + "/auth/v1/token?grant_type=password", data=json.dumps({"email": email, "password": pw}).encode(), method="POST")
    r.add_header("apikey", ANON); r.add_header("Content-Type", "application/json")
    try:
        d = json.loads(urllib.request.urlopen(r).read().decode()); return d["access_token"], d["user"]["id"]
    except urllib.error.HTTPError as e:
        return None, None

def signup(email, pw, meta):
    r = urllib.request.Request(URL + "/auth/v1/signup", data=json.dumps({"email": email, "password": pw, "data": meta}).encode(), method="POST")
    r.add_header("apikey", ANON); r.add_header("Content-Type", "application/json")
    try:
        return 200, json.loads(urllib.request.urlopen(r).read().decode())
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()

print("== 익명(anon) ==")
st, d = api("GET", "/rest/v1/lectures?select=id", ANON)
rec("익명: 강의 목록 조회 시 노출 없음", isinstance(d, list) and len(d) == 0, f"{len(d) if isinstance(d,list) else d}건")
st, d = api("GET", "/rest/v1/profiles?select=id", ANON)
rec("익명: 프로필 노출 없음", isinstance(d, list) and len(d) == 0)
st, d = api("POST", "/rest/v1/lectures", ANON, {"instructor_id": "00000000-0000-0000-0000-000000000000", "title": "x", "age_group": "elementary", "topic_id": 1})
rec("익명: 강의 생성 거부", st in (401, 403) or (isinstance(d, str) and "policy" in d.lower()), f"status={st}")

print("== 강사 A (han) ==")
tokA, uidA = login(*A)
if not tokA:
    rec("강사A 로그인", False, "로그인 실패 — 자격 확인 필요");
else:
    rec("강사A 로그인", True)
    st, d = api("GET", "/rest/v1/lectures?select=id,title,status", tokA)
    rec("강사A: 본인 강의 조회됨", isinstance(d, list), f"{len(d) if isinstance(d,list) else d}건")
    lecs = d if isinstance(d, list) else []
    # 금지: 본인 role 변경
    st, d = api("PATCH", f"/rest/v1/profiles?id=eq.{uidA}", tokA, {"role": "admin"})
    blocked = st in (401, 403) or (isinstance(d, str) and "role" in d.lower())
    rec("강사A: 본인 role 변경 차단", blocked, f"status={st}")
    if not blocked:  # 자가복구
        api("PATCH", f"/rest/v1/profiles?id=eq.{uidA}", tokA, {"role": "instructor"}); print("     (되돌림)")
    # 허용: 프로필 이름 수정
    st, d = api("PATCH", f"/rest/v1/profiles?id=eq.{uidA}&select=name", tokA, {"name": "홍길동"})
    rec("강사A: 프로필 이름 수정 허용", st == 200 and isinstance(d, list))
    if lecs:
        lid = lecs[0]["id"]; orig_status = lecs[0]["status"]
        # 금지: 강의 status 변경 (워커 전용 컬럼)
        st, d = api("PATCH", f"/rest/v1/lectures?id=eq.{lid}", tokA, {"status": "completed"})
        blocked = st in (401, 403) or (isinstance(d, str) and "status" in d.lower())
        rec("강사A: 강의 status 변경 차단", blocked, f"status={st}")
        if not blocked:
            api("PATCH", f"/rest/v1/lectures?id=eq.{lid}", tokA, {"status": orig_status}); print("     (되돌림)")
        # 허용: 강의 제목 수정
        st, d = api("PATCH", f"/rest/v1/lectures?id=eq.{lid}&select=title", tokA, {"title": lecs[0]["title"]})
        rec("강사A: 강의 제목 수정 허용", st == 200)
        # 금지: 전사 원본(segments) 덮어쓰기
        st, d = api("PATCH", f"/rest/v1/transcripts?lecture_id=eq.{lid}", tokA, {"segments": []})
        blocked = st in (401, 403) or (isinstance(d, str) and "segments" in d.lower())
        rec("강사A: 전사 원본(segments) 덮어쓰기 차단", blocked, f"status={st}")

print("== 강사 B (신규 가입, role=admin 시도) ==")
st, d = signup(*B, {"role": "admin", "name": "테스트B"})
tokB, uidB = login(*B)
if tokB:
    stx, prof = api("GET", f"/rest/v1/profiles?id=eq.{uidB}&select=role", tokB)
    role = prof[0]["role"] if isinstance(prof, list) and prof else "?"
    rec("가입 role 고정: metadata=admin 이어도 instructor", role == "instructor", f"role={role}")
    # 격리: 강사B는 강사A의 강의를 볼 수 없음
    if tokA and lecs:
        stx, dd = api("GET", f"/rest/v1/lectures?id=eq.{lecs[0]['id']}&select=id", tokB)
        rec("강사B: 강사A 강의 접근 불가(격리)", isinstance(dd, list) and len(dd) == 0)
else:
    rec("강사B 가입/로그인", False, f"가입 status={st} — 이메일 확인 필요 설정일 수 있음(수동 확인). 응답: {str(d)[:120]}")

print("== 관리자 ==")
tokAd, uidAd = login(*ADMIN)
if tokAd:
    rec("관리자 로그인", True)
    st, d = api("GET", "/rest/v1/lectures?select=id", tokAd)
    rec("관리자: 전체 강의 조회", isinstance(d, list) and len(d) >= (len(lecs) if tokA else 0))
    # 금지: 관리자도 API로 본인 role 변경 불가 (role은 service_role만)
    st, d = api("PATCH", f"/rest/v1/profiles?id=eq.{uidAd}", tokAd, {"role": "instructor"})
    blocked = st in (401, 403) or (isinstance(d, str) and "role" in d.lower())
    rec("관리자: API로 role 변경 차단(service_role만 허용)", blocked, f"status={st}")
    if not blocked:
        api("PATCH", f"/rest/v1/profiles?id=eq.{uidAd}", tokAd, {"role": "admin"}); print("     (되돌림)")
else:
    rec("관리자 로그인", False)

print("\n== 요약 ==")
ok = sum(1 for _, o, _ in results if o)
print(f"통과 {ok}/{len(results)}")
print("※ 테스트 계정 t1-test-b@culture.test 는 Supabase Authentication에서 삭제해도 됩니다.")
sys.exit(0 if ok == len(results) else 1)
