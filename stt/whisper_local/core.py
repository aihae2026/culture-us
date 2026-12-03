# T4 로컬 Whisper 어댑터 코어(순수 로직) — provider='whisper-local'
# 원칙:
#  - 다국어 자동 감지(언어 지정 안 함). 제공되지 않은 언어를 임의 생성하지 않음.
#  - 힌트는 Whisper의 실제 기능 initial_prompt 하나만 사용(용어집 주입).
#  - T2 정본 구간(start/end/text, 시각 초 단위)으로 출력. 결손은 숨기지 않음.
#  - 화자분리 없음: speaker=None, role='unknown'(강사 단정 금지). 화자 확인은 관리자 UI에서.
import re

# 한글/기본 라틴/숫자/공통 문장부호 이외의 '다른 문자체계'가 섞이면 원어(코드스위칭) 추정.
# 언어코드는 만들지 않음(추정만; isForeign 플래그). 예: 한자, 키릴, 아랍, 태국, 가나 등.
_FOREIGN = re.compile(
    "[぀-ヿ"   # 일본어 가나
    "一-鿿"    # 한자(중국어/일본어)
    "Ѐ-ӿ"    # 키릴(러시아 등)
    "؀-ۿ"    # 아랍
    "฀-๿"    # 태국어
    "ऀ-ॿ"    # 데바나가리
    "]"
)

def looks_foreign(text: str) -> bool:
    """세그먼트 텍스트에 비(非)한글 문자체계가 있으면 원어 추정(언어코드는 만들지 않음)."""
    return bool(_FOREIGN.search(text or ""))

def build_initial_prompt(terms) -> str:
    """용어집 term 목록 → Whisper initial_prompt(실제 지원 힌트). 최대 200자 안팎 권장."""
    clean = []
    for t in terms or []:
        t = (t or "").strip().replace("\n", " ")
        if t and t not in clean:
            clean.append(t)
    if not clean:
        return ""
    # Whisper prompt는 자연스러운 문장/나열이 효과적. 과도한 길이 방지.
    joined = ", ".join(clean)
    return ("이 강의의 주요 용어: " + joined)[:900]

def to_segments(raw_segments, prefix="seg"):
    """faster-whisper segment iterator → T2 정본 구간 리스트.
    raw_segments: (start, end, text) 속성을 가진 객체들의 반복자."""
    out = []
    for i, s in enumerate(raw_segments):
        start = getattr(s, "start", None)
        end = getattr(s, "end", None)
        text = (getattr(s, "text", "") or "").strip()
        seg = {
            "id": f"{prefix}-{i}",
            # 결손 시각은 None으로 남겨 상위(JS 정규화)에서 NaN→검증 노출. 0으로 숨기지 않음.
            "start": float(start) if isinstance(start, (int, float)) else None,
            "end": float(end) if isinstance(end, (int, float)) else None,
            "text": text,
            "role": "unknown",       # 화자분리 없음 → 강사 단정 금지
            "speaker": None,
            "lang": None,            # 세그먼트 언어는 제공 안 함 → null(임의 생성 금지)
            "is_foreign": looks_foreign(text),
        }
        out.append(seg)
    return out

def full_text(segments) -> str:
    return " ".join((s.get("text") or "") for s in segments).strip()
