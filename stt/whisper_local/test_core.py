# T4 로컬 Whisper 코어 테스트 — 실행: python stt/whisper_local/test_core.py
import os, sys
try: sys.stdout.reconfigure(encoding="utf-8")
except Exception: pass
sys.path.insert(0, os.path.dirname(__file__))
import core  # noqa

p, f = 0, 0
def check(name, cond):
    global p, f
    print(("  OK  " if cond else "  FAIL") + " " + name); p += cond; f += (not cond)

# 원어(코드스위칭) 추정: 언어코드는 안 만들고 플래그만
check("한글만 → 원어 아님", core.looks_foreign("우리 몇 살일까요") is False)
check("한자 섞임 → 원어 추정", core.looks_foreign("숫자 一二三 이렇게") is True)
check("키릴 섞임 → 원어 추정", core.looks_foreign("러시아어 Привет 예시") is True)
check("영어 섞임은 원어로 안 봄(라틴)", core.looks_foreign("hello 라고 해요") is False)

# initial_prompt: 용어집 → 실제 힌트
pr = core.build_initial_prompt(["훠궈", "만리장성", "훠궈"])
check("용어 중복 제거", pr.count("훠궈") == 1)
check("빈 목록 → 빈 프롬프트", core.build_initial_prompt([]) == "")
check("접두 문구 포함", pr.startswith("이 강의의 주요 용어"))

# to_segments: T2 정본 + 결손 미은폐
class S:
    def __init__(s, a, b, t): s.start, s.end, s.text = a, b, t
segs = core.to_segments([S(0.0, 2.0, " 안녕 "), S(2.0, 4.0, "一二三")])
check("공백 trim", segs[0]["text"] == "안녕")
check("id 부여", segs[0]["id"] == "seg-0")
check("역할 unknown(강사 단정 금지)", all(s["role"] == "unknown" for s in segs))
check("speaker None, lang None(임의 생성 금지)", segs[0]["speaker"] is None and segs[0]["lang"] is None)
check("한자 세그먼트 is_foreign", segs[1]["is_foreign"] is True)

missing = core.to_segments([S(None, None, "x")])
check("결손 시각은 None(0으로 안 숨김)", missing[0]["start"] is None and missing[0]["end"] is None)
check("full_text 결합", core.full_text(segs) == "안녕 一二三")

print(f"\n요약: 통과 {p}/{p+f}")
sys.exit(0 if f == 0 else 1)
