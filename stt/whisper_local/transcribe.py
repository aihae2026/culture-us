# T4 로컬 Whisper 러너 — provider='whisper-local' (오디오 외부 전송 없음)
# 사용:  set SUPABASE_URL=... & set SUPABASE_SERVICE_ROLE_KEY=...  (또는 export)
#        python stt/whisper_local/transcribe.py <lecture_id> [audio_path]
# 동작:  강의/용어집 조회 → 오디오 다운로드 → faster-whisper 전사(initial_prompt=용어집)
#        → T2 정본 구간 저장(transcripts) → 강의 처리중 → (job 엔진 있으면) transcribe 완료 표시.
# ⚠️ service_role 키는 로컬 env로만. 코드/로그/브라우저에 노출 금지. 학생 음성은 외부로 안 보냄.
import json, os, sys, tempfile, urllib.request, urllib.error
try: sys.stdout.reconfigure(encoding="utf-8")
except Exception: pass
sys.path.insert(0, os.path.dirname(__file__))
import core  # noqa

URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
BUCKET = "lecture-audio"
if not URL or not KEY:
    print("환경변수 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 필요"); sys.exit(2)

def rest(method, path, body=None, prefer=None):
    req = urllib.request.Request(URL + path,
        data=(json.dumps(body).encode() if body is not None else None), method=method,
        headers={"apikey": KEY, "Authorization": "Bearer " + KEY, "Content-Type": "application/json",
                 **({"Prefer": prefer} if prefer else {})})
    with urllib.request.urlopen(req, timeout=60) as r:
        raw = r.read().decode(); return json.loads(raw) if raw.strip() else None

def download(path, dest):
    req = urllib.request.Request(f"{URL}/storage/v1/object/{BUCKET}/{path}",
        headers={"apikey": KEY, "Authorization": "Bearer " + KEY})
    with urllib.request.urlopen(req, timeout=300) as r, open(dest, "wb") as f:
        while True:
            b = r.read(1 << 18)
            if not b: break
            f.write(b)

def main():
    if len(sys.argv) < 2:
        print("usage: transcribe.py <lecture_id> [audio_path]"); sys.exit(2)
    lecture_id = sys.argv[1]

    lec = rest("GET", f"/rest/v1/lectures?id=eq.{lecture_id}&select=id,audio_path,instructor_id")
    if not lec: print("강의 없음"); sys.exit(1)
    audio_path = sys.argv[2] if len(sys.argv) > 2 else lec[0].get("audio_path")
    if not audio_path: print("audio_path 없음"); sys.exit(1)

    # 용어집 → initial_prompt (실제 힌트만): 승인된 공통 + 내 개인(승인). 원문 강제 치환 아님.
    inst = lec[0]["instructor_id"]
    personal = rest("GET", f"/rest/v1/glossaries?instructor_id=eq.{inst}&scope=eq.personal&status=eq.approved&select=term") or []
    common = rest("GET", "/rest/v1/glossaries?scope=eq.common&status=eq.approved&select=term") or []
    seen, hint_terms = set(), []
    for g in list(common) + list(personal):   # 공통 우선, 중복 제거(소문자 기준)
        k = (g.get("term") or "").strip().lower()
        if k and k not in seen:
            seen.add(k); hint_terms.append(g["term"].strip())
    prompt = core.build_initial_prompt(hint_terms)
    print(f"initial_prompt: {prompt[:80]}{'…' if len(prompt) > 80 else ''}")

    tmp = None
    try:
        fd, tmp = tempfile.mkstemp(suffix=os.path.splitext(audio_path)[1] or ".wav"); os.close(fd)
        print("오디오 다운로드…"); download(audio_path, tmp)

        from faster_whisper import WhisperModel
        print("모델 로드(large-v3, int8, CPU)…")
        model = WhisperModel("large-v3", device="cpu", compute_type="int8")
        print("전사 중(언어 자동감지)…")
        segments_iter, info = model.transcribe(
            tmp, initial_prompt=prompt or None,
            condition_on_previous_text=False,          # 반복 루프 방지
            vad_filter=False,                            # 무음 삭제 안 함(원본 시간축 유지)
        )
        segs = core.to_segments(segments_iter)
        lang = info.language                             # Whisper가 감지한 언어(임의 생성 아님)
        print(f"감지 언어: {lang}, 구간 수: {len(segs)}")

        # T2 정본 저장(원문 segments). corrected_segments/화자는 관리자 확인에서.
        payload = {"lecture_id": lecture_id, "segments": segs, "full_text": core.full_text(segs),
                   "language": lang, "schema_version": 1}
        # upsert (lecture_id unique)
        rest("POST", "/rest/v1/transcripts?on_conflict=lecture_id", payload,
             prefer="resolution=merge-duplicates,return=minimal")
        rest("PATCH", f"/rest/v1/lectures?id=eq.{lecture_id}", {"status": "processing"})
        print("저장 완료: transcripts.segments / language")
    finally:
        if tmp and os.path.exists(tmp):
            try: os.remove(tmp)
            except Exception: pass

if __name__ == "__main__":
    main()
