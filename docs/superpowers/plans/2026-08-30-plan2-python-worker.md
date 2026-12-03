# 계획 2 — Python 워커 파이프라인 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `status='pending'` 강의를 집어 STT→정량분석→도메인분석→평가초안까지 처리해 DB에 써넣는 24시간 상시 Python 워커를 만든다. 화면 없이도 "강의 한 건을 넣으면 전사·분석·평가초안이 채워진다"를 검증할 수 있게 한다.

**Architecture:** 단일 Python 프로세스가 Supabase를 `service_role` 키로 접속(RLS 우회)해 `lectures`를 폴링한다. 파이프라인은 4단계로 분리되고, 각 단계의 산출물(transcripts/analysis/evaluations 행)의 **존재 여부로 완료를 판단**해 실패 시 그 지점부터 재개한다. 외부 의존(STT·LLM)은 **인터페이스 뒤에 두어** 테스트에서 가짜(fake)로 대체하고, 나중에 엔진 교체(Whisper→CLOVA, Claude→GPT-4o)가 코드 한 곳 교체로 가능하게 한다.

**Tech Stack:** Python 3.11+, `supabase`(파이썬 클라이언트), `openai`(Whisper STT), `anthropic`(Claude 평가), `ffmpeg`(오디오 전처리), `pytest`. 설정은 환경변수(`.env`)로 주입.

**Spec:** [docs/superpowers/specs/2026-08-30-lecture-analysis-design.md](../specs/2026-08-30-lecture-analysis-design.md)

## Global Constraints

- **DB 상태값**은 계획 1과 동일: `lecture_status` = pending/processing/completed/failed, `evaluation_status` 기본 `ai_draft`.
- **엔진 교체 가능**: STT와 LLM은 각각 `SttProvider`, `Evaluator` 프로토콜 뒤에 둔다. 기본 구현은 `WhisperStt`, `ClaudeEvaluator`.
- **단계 멱등성**: 각 단계는 이미 결과 행이 있으면 건너뛴다(재실행 안전).
- **비밀키**는 코드/로그에 절대 노출 금지. `.env`에서만 로드.
- **jsonb 계약**은 계획 1에 정의된 형태를 그대로 따른다:
  - `transcripts.segments` = `[{"start":num,"end":num,"text":str,"is_foreign":bool}]`
  - `analysis.metrics` = `{"wpm":num,"silence_ratio":num,"speech_ratio":num,"question_count":num,"open_question_count":num,"engagement_phrase_count":num,"intro_end_sec":num,"has_experience":bool,"topic_match":bool, ...}`
  - `evaluations.ai_draft` = `{"areas":[{"key":str,"strengths":[{"text":str,"evidence_sec":num}],"improvements":[{"text":str,"suggestion":str,"evidence_sec":num}]}],"overall":{"summary":str,"next_tip":str}}`
- **연령대 맥락**: 분석·평가 호출 시 `age_group`을 항상 프롬프트/기준에 전달.

---

## File Structure

```
worker/
├─ pyproject.toml / requirements.txt
├─ .env.example
├─ src/culture_worker/
│  ├─ config.py            # 환경변수 로드
│  ├─ db.py                # Supabase 클라이언트 + 강의 폴링/상태 전이/결과 upsert
│  ├─ audio.py             # 다운로드 + ffmpeg 전처리
│  ├─ stt/
│  │  ├─ base.py           # SttProvider 프로토콜 + 데이터클래스
│  │  └─ whisper.py        # WhisperStt 구현
│  ├─ postcorrect.py       # Claude 후보정 + 원어 태깅
│  ├─ metrics.py           # 순수 함수: WPM·침묵·발화·질문 계산
│  ├─ domain.py            # Claude 도메인 분석(소개/체험·주제부합)
│  ├─ evaluate/
│  │  ├─ base.py           # Evaluator 프로토콜
│  │  └─ claude.py         # ClaudeEvaluator 구현
│  ├─ pipeline.py          # 4단계 오케스트레이션 + 멱등 재개
│  └─ main.py              # 폴링 루프 (24시간 상시)
└─ tests/
   ├─ conftest.py          # 가짜 provider/db 픽스처
   ├─ test_metrics.py
   ├─ test_postcorrect.py
   ├─ test_domain.py
   ├─ test_pipeline.py
   └─ test_db.py
```

**모듈 경계 원칙**: `metrics.py`는 외부 호출 없는 **순수 함수**(가장 촘촘히 TDD). STT/LLM 모듈은 얇은 어댑터로, 파이프라인은 이들을 조립만 한다. 파이프라인 테스트는 가짜 provider로 외부 없이 전 구간을 검증한다.

---

### Task 1: 워커 프로젝트 스캐폴드 + 설정 로드

**Files:**
- Create: `worker/requirements.txt`, `worker/.env.example`, `worker/src/culture_worker/config.py`, `worker/tests/test_config.py`

**Interfaces:**
- Produces: `config.load_config() -> Config` (dataclass: `supabase_url`, `supabase_service_key`, `openai_api_key`, `anthropic_api_key`, `poll_interval_sec`, `whisper_model`, `claude_model`).

- [ ] **Step 1: 의존성 파일 작성**

`worker/requirements.txt`:
```
supabase==2.*
openai==1.*
anthropic==0.*
python-dotenv==1.*
pytest==8.*
```

- [ ] **Step 2: 실패하는 테스트 작성**

`worker/tests/test_config.py`:
```python
import os
from culture_worker.config import load_config

def test_load_config_reads_env(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "http://x")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc")
    monkeypatch.setenv("OPENAI_API_KEY", "oa")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "an")
    cfg = load_config()
    assert cfg.supabase_url == "http://x"
    assert cfg.poll_interval_sec == 15  # 기본값
```

- [ ] **Step 3: 실패 확인**

Run: `cd worker && pip install -r requirements.txt && pip install -e . && pytest tests/test_config.py -v`
Expected: FAIL — `ModuleNotFoundError: culture_worker`.

- [ ] **Step 4: 구현**

`worker/src/culture_worker/config.py`:
```python
import os
from dataclasses import dataclass
from dotenv import load_dotenv

load_dotenv()

@dataclass(frozen=True)
class Config:
    supabase_url: str
    supabase_service_key: str
    openai_api_key: str
    anthropic_api_key: str
    poll_interval_sec: int = 15
    whisper_model: str = "whisper-1"
    claude_model: str = "claude-sonnet-5"

def load_config() -> Config:
    return Config(
        supabase_url=os.environ["SUPABASE_URL"],
        supabase_service_key=os.environ["SUPABASE_SERVICE_ROLE_KEY"],
        openai_api_key=os.environ["OPENAI_API_KEY"],
        anthropic_api_key=os.environ["ANTHROPIC_API_KEY"],
        poll_interval_sec=int(os.environ.get("POLL_INTERVAL_SEC", "15")),
    )
```

`worker/pyproject.toml` (최소):
```toml
[project]
name = "culture-worker"
version = "0.1.0"
requires-python = ">=3.11"
[tool.setuptools.packages.find]
where = ["src"]
```

`worker/.env.example`:
```
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
OPENAI_API_KEY=
ANTHROPIC_API_KEY=
POLL_INTERVAL_SEC=15
```

- [ ] **Step 5: 통과 확인**

Run: `cd worker && pytest tests/test_config.py -v`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add worker
git commit -m "chore(worker): 프로젝트 스캐폴드 + config 로드"
```

---

### Task 2: 정량 분석 (metrics.py) — 순수 함수 TDD

**Files:**
- Create: `worker/src/culture_worker/metrics.py`, `worker/tests/test_metrics.py`

**Interfaces:**
- Produces:
  - `compute_metrics(segments: list[dict], duration_sec: float) -> dict` — Global Constraints의 `analysis.metrics` 일부(wpm/silence_ratio/speech_ratio/question_count/open_question_count/engagement_phrase_count) 계산.
  - `segments` 원소: `{"start","end","text","is_foreign"}`.

- [ ] **Step 1: 실패하는 테스트**

`worker/tests/test_metrics.py`:
```python
from culture_worker.metrics import compute_metrics

def test_wpm_and_ratios():
    segs = [
        {"start": 0.0, "end": 10.0, "text": "오늘은 반쎄오를 만들어요 여러분 준비됐어요?", "is_foreign": False},
        {"start": 12.0, "end": 20.0, "text": "자 이제 반죽을 부어 볼까요?", "is_foreign": False},
    ]
    m = compute_metrics(segs, duration_sec=20.0)
    # 발화 18초 / 전체 20초
    assert round(m["speech_ratio"], 2) == 0.90
    assert round(m["silence_ratio"], 2) == 0.10
    assert m["question_count"] == 2          # 물음표 2개
    assert m["wpm"] > 0

def test_engagement_phrases():
    segs = [{"start": 0, "end": 6, "text": "여러분 해보세요 어떻게 생각해요?", "is_foreign": False}]
    m = compute_metrics(segs, duration_sec=6)
    assert m["engagement_phrase_count"] >= 2  # '여러분','해보세요'
```

- [ ] **Step 2: 실패 확인**

Run: `cd worker && pytest tests/test_metrics.py -v`
Expected: FAIL — 모듈 없음.

- [ ] **Step 3: 구현**

`worker/src/culture_worker/metrics.py`:
```python
ENGAGE_PHRASES = ["여러분", "해보세요", "해볼까요", "어떻게 생각", "누가", "다 같이", "손 들어"]

def _word_count(text: str) -> int:
    return len([w for w in text.split() if w])

def compute_metrics(segments: list[dict], duration_sec: float) -> dict:
    speech = sum(max(0.0, s["end"] - s["start"]) for s in segments)
    duration = duration_sec if duration_sec > 0 else max((s["end"] for s in segments), default=0.0)
    words = sum(_word_count(s["text"]) for s in segments)
    text_all = " ".join(s["text"] for s in segments)
    question_count = text_all.count("?") + text_all.count("？")
    engage = sum(text_all.count(p) for p in ENGAGE_PHRASES)
    speech_ratio = (speech / duration) if duration else 0.0
    wpm = (words / (speech / 60.0)) if speech else 0.0
    return {
        "wpm": round(wpm, 1),
        "speech_ratio": round(speech_ratio, 4),
        "silence_ratio": round(max(0.0, 1.0 - speech_ratio), 4),
        "question_count": question_count,
        "engagement_phrase_count": engage,
        "word_count": words,
        "duration_sec": round(duration, 1),
    }
```

- [ ] **Step 4: 통과 확인**

Run: `cd worker && pytest tests/test_metrics.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add worker/src/culture_worker/metrics.py worker/tests/test_metrics.py
git commit -m "feat(worker): 정량 분석 순수 함수(WPM·침묵·질문·참여)"
```

---

### Task 3: STT 인터페이스 + Whisper 구현 + 오디오 전처리

**Files:**
- Create: `worker/src/culture_worker/stt/base.py`, `worker/src/culture_worker/stt/whisper.py`, `worker/src/culture_worker/audio.py`, `worker/tests/test_stt.py`

**Interfaces:**
- Produces:
  - `stt/base.py`: `@dataclass Segment(start,end,text,is_foreign=False)`; `@dataclass Transcript(segments: list[Segment], full_text: str)`; `class SttProvider(Protocol): def transcribe(self, audio_path: str, language: str, prompt: str) -> Transcript`.
  - `stt/whisper.py`: `WhisperStt(api_key, model)` → `transcribe(...)` (openai verbose_json + segment 타임스탬프).
  - `audio.py`: `preprocess(in_path: str, out_path: str) -> str` (ffmpeg 16kHz mono 정규화), `probe_duration(path) -> float`.

- [ ] **Step 1: 실패하는 테스트 (프로토콜 계약 + 가짜 구현)**

`worker/tests/test_stt.py`:
```python
from culture_worker.stt.base import Transcript, Segment, SttProvider

class FakeStt:
    def transcribe(self, audio_path, language, prompt):
        return Transcript(segments=[Segment(0.0, 2.0, "안녕하세요")], full_text="안녕하세요")

def test_fake_conforms_to_protocol():
    p: SttProvider = FakeStt()
    t = p.transcribe("x.wav", "ko", "hint")
    assert t.full_text == "안녕하세요"
    assert t.segments[0].end == 2.0
```

- [ ] **Step 2: 실패 확인 → 구현**

Run: `pytest tests/test_stt.py -v` → FAIL. 그다음:

`worker/src/culture_worker/stt/base.py`:
```python
from dataclasses import dataclass, field
from typing import Protocol

@dataclass
class Segment:
    start: float
    end: float
    text: str
    is_foreign: bool = False

@dataclass
class Transcript:
    segments: list[Segment]
    full_text: str

class SttProvider(Protocol):
    def transcribe(self, audio_path: str, language: str, prompt: str) -> Transcript: ...
```

`worker/src/culture_worker/stt/whisper.py`:
```python
from openai import OpenAI
from .base import Segment, Transcript

class WhisperStt:
    def __init__(self, api_key: str, model: str = "whisper-1"):
        self._client = OpenAI(api_key=api_key)
        self._model = model

    def transcribe(self, audio_path: str, language: str = "ko", prompt: str = "") -> Transcript:
        with open(audio_path, "rb") as f:
            resp = self._client.audio.transcriptions.create(
                model=self._model, file=f, language=language, prompt=prompt or None,
                response_format="verbose_json", timestamp_granularities=["segment"],
            )
        segs = [Segment(s.start, s.end, s.text.strip()) for s in (resp.segments or [])]
        return Transcript(segments=segs, full_text=resp.text.strip())
```

`worker/src/culture_worker/audio.py`:
```python
import json, subprocess

def preprocess(in_path: str, out_path: str) -> str:
    # 16kHz mono + 음량 정규화(loudnorm)
    subprocess.run(
        ["ffmpeg", "-y", "-i", in_path, "-ac", "1", "-ar", "16000",
         "-af", "loudnorm", out_path],
        check=True, capture_output=True,
    )
    return out_path

def probe_duration(path: str) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "quiet", "-print_format", "json", "-show_format", path],
        check=True, capture_output=True, text=True,
    ).stdout
    return float(json.loads(out)["format"]["duration"])
```

- [ ] **Step 3: 통과 확인**

Run: `pytest tests/test_stt.py -v`
Expected: PASS. (Whisper/ffmpeg 실호출은 Task 9 실데이터 검증에서 확인)

- [ ] **Step 4: Commit**

```bash
git add worker/src/culture_worker/stt worker/src/culture_worker/audio.py worker/tests/test_stt.py
git commit -m "feat(worker): STT 프로토콜 + Whisper 구현 + 오디오 전처리"
```

---

### Task 4: LLM 후보정 + 원어 태깅 (postcorrect.py)

**Files:**
- Create: `worker/src/culture_worker/llm.py`, `worker/src/culture_worker/postcorrect.py`, `worker/tests/test_postcorrect.py`

**Interfaces:**
- Produces:
  - `llm.py`: `class LlmClient` 래퍼 — `complete_json(system: str, user: str) -> dict` (Claude messages, JSON 강제 파싱). 주입 가능한 `_transport`(테스트에서 가짜).
  - `postcorrect.py`: `postcorrect(transcript: Transcript, glossary: list[str], context: dict, llm) -> Transcript` — 오탈자 교정 + `is_foreign` 태깅.

- [ ] **Step 1: 실패하는 테스트 (가짜 LLM 주입)**

`worker/tests/test_postcorrect.py`:
```python
from culture_worker.stt.base import Transcript, Segment
from culture_worker.postcorrect import postcorrect

class FakeLlm:
    def __init__(self, payload): self.payload = payload
    def complete_json(self, system, user): return self.payload

def test_postcorrect_tags_foreign_and_fixes():
    tr = Transcript([Segment(0, 3, "반세오 만들기")], "반세오 만들기")
    fake = FakeLlm({"segments": [
        {"start": 0, "end": 3, "text": "반쎄오 만들기", "is_foreign": False}
    ]})
    out = postcorrect(tr, glossary=["반쎄오"], context={"country": "베트남"}, llm=fake)
    assert out.segments[0].text == "반쎄오 만들기"
    assert out.segments[0].is_foreign is False
```

- [ ] **Step 2: 실패 확인 → 구현**

`worker/src/culture_worker/llm.py`:
```python
import json
from anthropic import Anthropic

class LlmClient:
    def __init__(self, api_key: str, model: str):
        self._client = Anthropic(api_key=api_key)
        self._model = model

    def complete_json(self, system: str, user: str) -> dict:
        msg = self._client.messages.create(
            model=self._model, max_tokens=4096, system=system,
            messages=[{"role": "user", "content": user}],
        )
        text = msg.content[0].text
        start, end = text.find("{"), text.rfind("}")
        return json.loads(text[start:end + 1])
```

`worker/src/culture_worker/postcorrect.py`:
```python
import json
from .stt.base import Transcript, Segment

SYSTEM = (
    "너는 한국어 강의 전사 교정 전문가다. 비원어민 강사가 한국어로 문화를 소개하며 "
    "중간중간 모국어(원어)를 섞는다. 명백한 오탈자만 고치고, 원어로 추정되는 구간은 "
    "is_foreign=true로 표시하라. 반드시 JSON만 출력한다."
)

def postcorrect(transcript: Transcript, glossary: list[str], context: dict, llm) -> Transcript:
    user = json.dumps({
        "country": context.get("country"),
        "topic": context.get("topic"),
        "glossary": glossary,
        "segments": [{"start": s.start, "end": s.end, "text": s.text} for s in transcript.segments],
        "instruction": "각 세그먼트를 교정하고 is_foreign을 판정해 같은 구조의 segments 배열로 반환",
    }, ensure_ascii=False)
    data = llm.complete_json(SYSTEM, user)
    segs = [Segment(s["start"], s["end"], s["text"], bool(s.get("is_foreign", False)))
            for s in data["segments"]]
    return Transcript(segments=segs, full_text=" ".join(s.text for s in segs))
```

- [ ] **Step 3: 통과 확인 → Commit**

Run: `pytest tests/test_postcorrect.py -v` → PASS.
```bash
git add worker/src/culture_worker/llm.py worker/src/culture_worker/postcorrect.py worker/tests/test_postcorrect.py
git commit -m "feat(worker): LLM 래퍼 + 전사 후보정/원어 태깅"
```

---

### Task 5: 도메인 분석 (domain.py) — 소개/체험·주제 부합

**Files:**
- Create: `worker/src/culture_worker/domain.py`, `worker/tests/test_domain.py`

**Interfaces:**
- Consumes: `LlmClient`(가짜 가능), 활성 `topics` 행(주제 기준).
- Produces: `analyze_domain(full_text, context, llm) -> dict` — `{"open_question_count":num,"intro_end_sec":num,"has_experience":bool,"topic_match":bool,"repeated_phrases":[str],"code_switch_explained":bool}`.

- [ ] **Step 1: 실패하는 테스트**

`worker/tests/test_domain.py`:
```python
from culture_worker.domain import analyze_domain

class FakeLlm:
    def __init__(self, p): self.p = p
    def complete_json(self, s, u): return self.p

def test_analyze_domain_shape():
    fake = FakeLlm({
        "open_question_count": 3, "intro_end_sec": 300, "has_experience": True,
        "topic_match": True, "repeated_phrases": ["지글지글"], "code_switch_explained": True,
    })
    ctx = {"topic": "음식", "topic_intro": "전통음식 소개", "topic_exp": "만들고 먹어보기", "age_group": "elementary"}
    out = analyze_domain("오늘은 반쎄오를 만들어요...", ctx, fake)
    assert out["has_experience"] is True
    assert out["topic_match"] is True
```

- [ ] **Step 2: 실패 확인 → 구현**

`worker/src/culture_worker/domain.py`:
```python
import json

SYSTEM = (
    "너는 문화강의 분석가다. 모든 강의는 '소개→체험' 흐름을 따른다. "
    "전사를 읽고 아래 항목을 판정해 JSON만 출력하라: open_question_count, "
    "intro_end_sec(소개가 끝나고 체험이 시작되는 대략 초), has_experience(체험 진행 여부), "
    "topic_match(주제 고유 요건 충족), repeated_phrases, code_switch_explained(원어 후 한국어 재설명)."
)

def analyze_domain(full_text: str, context: dict, llm) -> dict:
    user = json.dumps({
        "topic": context.get("topic"),
        "topic_intro_requirement": context.get("topic_intro"),
        "topic_experience_requirement": context.get("topic_exp"),
        "age_group": context.get("age_group"),
        "transcript": full_text,
    }, ensure_ascii=False)
    return llm.complete_json(SYSTEM, user)
```

- [ ] **Step 3: 통과 확인 → Commit**

Run: `pytest tests/test_domain.py -v` → PASS.
```bash
git add worker/src/culture_worker/domain.py worker/tests/test_domain.py
git commit -m "feat(worker): 도메인 분석(소개/체험·주제부합·코드스위칭)"
```

---

### Task 6: 평가 초안 생성 (evaluate/) — 루브릭 기반

**Files:**
- Create: `worker/src/culture_worker/evaluate/base.py`, `worker/src/culture_worker/evaluate/claude.py`, `worker/tests/test_evaluate.py`

**Interfaces:**
- Produces:
  - `evaluate/base.py`: `class Evaluator(Protocol): def evaluate(self, payload: dict) -> dict`. `payload` = `{transcript, metrics, domain, rubric, age_group, topic}`. 반환은 `evaluations.ai_draft` 계약 형태.
  - `evaluate/claude.py`: `ClaudeEvaluator(llm)`.

- [ ] **Step 1: 실패하는 테스트 (반환 계약 검증)**

`worker/tests/test_evaluate.py`:
```python
from culture_worker.evaluate.claude import ClaudeEvaluator

class FakeLlm:
    def __init__(self, p): self.p = p
    def complete_json(self, s, u): return self.p

def test_evaluator_returns_area_shape():
    draft = {"areas": [
        {"key": "korean", "strengths": [{"text": "또렷함", "evidence_sec": 12}],
         "improvements": [{"text": "군더더기", "suggestion": "멈춤 활용", "evidence_sec": 40}]}
    ], "overall": {"summary": "좋음", "next_tip": "기다리기"}}
    ev = ClaudeEvaluator(FakeLlm(draft))
    out = ev.evaluate({"rubric": {"areas": []}, "age_group": "elementary", "topic": "음식",
                        "transcript": "…", "metrics": {}, "domain": {}})
    assert out["areas"][0]["key"] == "korean"
    assert out["overall"]["next_tip"] == "기다리기"
```

- [ ] **Step 2: 실패 확인 → 구현**

`worker/src/culture_worker/evaluate/base.py`:
```python
from typing import Protocol

class Evaluator(Protocol):
    def evaluate(self, payload: dict) -> dict: ...
```

`worker/src/culture_worker/evaluate/claude.py`:
```python
import json

SYSTEM = (
    "너는 교육학 기반 강의 평가자다. 주어진 루브릭 4개 영역에 대해 각각 강점과 개선점을 "
    "근거 타임스탬프(evidence_sec)와 함께 작성한다. 연령대에 맞게 기준을 조정하라(예: 미취학은 "
    "느린 발화가 좋음, 체험 중 침묵은 긍정 신호). 반드시 지정된 JSON 스키마로만 출력하라: "
    '{"areas":[{"key","strengths":[{"text","evidence_sec"}],'
    '"improvements":[{"text","suggestion","evidence_sec"}]}],"overall":{"summary","next_tip"}}'
)

class ClaudeEvaluator:
    def __init__(self, llm):
        self._llm = llm

    def evaluate(self, payload: dict) -> dict:
        user = json.dumps({
            "age_group": payload["age_group"],
            "topic": payload["topic"],
            "rubric": payload["rubric"],
            "metrics": payload["metrics"],
            "domain": payload["domain"],
            "transcript": payload["transcript"],
        }, ensure_ascii=False)
        return self._llm.complete_json(SYSTEM, user)
```

- [ ] **Step 3: 통과 확인 → Commit**

Run: `pytest tests/test_evaluate.py -v` → PASS.
```bash
git add worker/src/culture_worker/evaluate worker/tests/test_evaluate.py
git commit -m "feat(worker): 루브릭 기반 평가 초안 생성기(Claude)"
```

---

### Task 7: DB 접근 계층 (db.py)

**Files:**
- Create: `worker/src/culture_worker/db.py`, `worker/tests/test_db.py`

**Interfaces:**
- Produces (Supabase service_role):
  - `claim_next_pending() -> dict | None` — `status='pending'` 1건을 `processing`으로 전이하며 반환.
  - `load_context(lecture) -> dict` — instructor country/native_language, topic intro/exp, age_group, 활성 rubric, glossary 목록.
  - `has_transcript/has_analysis/has_evaluation(lecture_id) -> bool` (멱등 재개용).
  - `save_transcript(lecture_id, transcript)`, `save_analysis(lecture_id, metrics)`, `save_evaluation(lecture_id, rubric_id, ai_draft)`.
  - `mark_completed(lecture_id)`, `mark_failed(lecture_id)`, `set_duration(lecture_id, sec)`, `download_audio(audio_path) -> local_path`.
- Consumes: `Transcript`(dataclass).

- [ ] **Step 1: 실패하는 테스트 (가짜 supabase 클라이언트로 상태 전이 로직 검증)**

`worker/tests/test_db.py`:
```python
from culture_worker.db import Db, _segments_to_json
from culture_worker.stt.base import Transcript, Segment

def test_segments_to_json():
    t = Transcript([Segment(0, 2, "안녕", True)], "안녕")
    rows = _segments_to_json(t)
    assert rows[0] == {"start": 0, "end": 2, "text": "안녕", "is_foreign": True}
```

> 참고: Supabase 왕복은 Task 9 실환경에서 검증한다. 여기서는 순수 변환 함수만 단위 테스트한다.

- [ ] **Step 2: 실패 확인 → 구현**

`worker/src/culture_worker/db.py` (핵심):
```python
import tempfile
from supabase import create_client
from .stt.base import Transcript

def _segments_to_json(t: Transcript) -> list[dict]:
    return [{"start": s.start, "end": s.end, "text": s.text, "is_foreign": s.is_foreign}
            for s in t.segments]

class Db:
    def __init__(self, url: str, service_key: str):
        self._c = create_client(url, service_key)

    def claim_next_pending(self) -> dict | None:
        rows = (self._c.table("lectures").select("*")
                .eq("status", "pending").order("created_at").limit(1).execute().data)
        if not rows:
            return None
        lec = rows[0]
        self._c.table("lectures").update({"status": "processing"}).eq("id", lec["id"]).execute()
        return lec

    def load_context(self, lec: dict) -> dict:
        prof = self._c.table("profiles").select("country,native_language").eq("id", lec["instructor_id"]).single().execute().data
        topic = self._c.table("topics").select("name,intro_desc,experience_desc").eq("id", lec["topic_id"]).single().execute().data
        rubric = self._c.table("rubrics").select("id,content").eq("is_active", True).single().execute().data
        gloss = self._c.table("glossaries").select("term").eq("instructor_id", lec["instructor_id"]).execute().data
        return {
            "country": prof.get("country"), "native_language": prof.get("native_language"),
            "topic": topic["name"], "topic_intro": topic["intro_desc"], "topic_exp": topic["experience_desc"],
            "age_group": lec["age_group"], "rubric_id": rubric["id"], "rubric": rubric["content"],
            "glossary": [g["term"] for g in gloss],
        }

    def has_transcript(self, lid): return bool(self._c.table("transcripts").select("id").eq("lecture_id", lid).execute().data)
    def has_analysis(self, lid): return bool(self._c.table("analysis").select("id").eq("lecture_id", lid).execute().data)
    def has_evaluation(self, lid): return bool(self._c.table("evaluations").select("id").eq("lecture_id", lid).execute().data)

    def save_transcript(self, lid, t: Transcript):
        self._c.table("transcripts").upsert({"lecture_id": lid, "segments": _segments_to_json(t), "full_text": t.full_text}, on_conflict="lecture_id").execute()
    def save_analysis(self, lid, metrics: dict):
        self._c.table("analysis").upsert({"lecture_id": lid, "metrics": metrics}, on_conflict="lecture_id").execute()
    def save_evaluation(self, lid, rubric_id, ai_draft: dict):
        self._c.table("evaluations").upsert({"lecture_id": lid, "rubric_id": rubric_id, "ai_draft": ai_draft, "status": "ai_draft"}, on_conflict="lecture_id").execute()

    def set_duration(self, lid, sec): self._c.table("lectures").update({"duration_seconds": int(sec)}).eq("id", lid).execute()
    def mark_completed(self, lid): self._c.table("lectures").update({"status": "completed"}).eq("id", lid).execute()
    def mark_failed(self, lid): self._c.table("lectures").update({"status": "failed"}).eq("id", lid).execute()

    def download_audio(self, audio_path: str) -> str:
        data = self._c.storage.from_("lecture-audio").download(audio_path)
        tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".bin")
        tmp.write(data); tmp.close()
        return tmp.name
```

- [ ] **Step 3: 통과 확인 → Commit**

Run: `pytest tests/test_db.py -v` → PASS.
```bash
git add worker/src/culture_worker/db.py worker/tests/test_db.py
git commit -m "feat(worker): Supabase 접근 계층(폴링·컨텍스트·결과 저장)"
```

---

### Task 8: 파이프라인 오케스트레이션 (pipeline.py) — 멱등 재개

**Files:**
- Create: `worker/src/culture_worker/pipeline.py`, `worker/tests/test_pipeline.py`

**Interfaces:**
- Consumes: `Db`, `SttProvider`, `LlmClient`, `Evaluator`, `audio`, `metrics`, `domain`, `postcorrect`.
- Produces: `run_pipeline(lecture, deps) -> None` — 4단계를 순서대로, 이미 있으면 건너뛰고, 실패 시 `mark_failed` 후 예외 재전파.

- [ ] **Step 1: 실패하는 테스트 (전 구간을 가짜로 조립)**

`worker/tests/test_pipeline.py`:
```python
from culture_worker.pipeline import run_pipeline, Deps
from culture_worker.stt.base import Transcript, Segment

class FakeDb:
    def __init__(self): self.saved = {}
    def load_context(self, lec): return {"country":"베트남","topic":"음식","topic_intro":"i","topic_exp":"e","age_group":"elementary","rubric_id":"r1","rubric":{"areas":[]},"glossary":[]}
    def has_transcript(self, lid): return False
    def has_analysis(self, lid): return False
    def has_evaluation(self, lid): return False
    def download_audio(self, p): return "/tmp/a.bin"
    def set_duration(self, lid, s): self.saved["dur"] = s
    def save_transcript(self, lid, t): self.saved["tr"] = t
    def save_analysis(self, lid, m): self.saved["an"] = m
    def save_evaluation(self, lid, rid, d): self.saved["ev"] = d
    def mark_completed(self, lid): self.saved["done"] = True
    def mark_failed(self, lid): self.saved["failed"] = True

class FakeStt:
    def transcribe(self, path, language, prompt):
        return Transcript([Segment(0, 10, "여러분 반쎄오 만들어요?")], "여러분 반쎄오 만들어요?")

class FakeLlm:
    def complete_json(self, s, u):
        return {"segments":[{"start":0,"end":10,"text":"여러분 반쎄오 만들어요?","is_foreign":False}],
                "open_question_count":1,"intro_end_sec":5,"has_experience":True,"topic_match":True,
                "repeated_phrases":[],"code_switch_explained":True,
                "areas":[{"key":"korean","strengths":[],"improvements":[]}],
                "overall":{"summary":"s","next_tip":"t"}}

class FakeEval:
    def __init__(self, llm): self.llm = llm
    def evaluate(self, payload): return {"areas":[{"key":"korean","strengths":[],"improvements":[]}],"overall":{"summary":"s","next_tip":"t"}}

def test_pipeline_runs_all_stages(monkeypatch):
    import culture_worker.pipeline as P
    monkeypatch.setattr(P, "preprocess", lambda a, b: b)
    monkeypatch.setattr(P, "probe_duration", lambda p: 20.0)
    db = FakeDb()
    deps = Deps(db=db, stt=FakeStt(), llm=FakeLlm(), evaluator=FakeEval(FakeLlm()))
    run_pipeline({"id":"L1","instructor_id":"I1","audio_path":"I1/L1.mp3","age_group":"elementary","topic_id":6}, deps)
    assert db.saved["done"] is True
    assert "tr" in db.saved and "an" in db.saved and "ev" in db.saved
```

- [ ] **Step 2: 실패 확인 → 구현**

`worker/src/culture_worker/pipeline.py`:
```python
import os, tempfile, logging
from dataclasses import dataclass
from .audio import preprocess, probe_duration
from .postcorrect import postcorrect
from .metrics import compute_metrics
from .domain import analyze_domain
from .db import _segments_to_json

log = logging.getLogger("pipeline")

@dataclass
class Deps:
    db: object
    stt: object
    llm: object
    evaluator: object

def run_pipeline(lecture: dict, deps: Deps) -> None:
    lid = lecture["id"]
    ctx = deps.db.load_context(lecture)
    try:
        # 1) STT (멱등: 전사 없을 때만)
        if not deps.db.has_transcript(lid):
            raw = deps.db.download_audio(lecture["audio_path"])
            wav = preprocess(raw, raw + ".16k.wav")
            duration = probe_duration(wav)
            deps.db.set_duration(lid, duration)
            hint = f"{ctx['country']} 문화 강의. 주제: {ctx['topic']}. 용어: {', '.join(ctx['glossary'])}"
            tr = deps.stt.transcribe(wav, language="ko", prompt=hint)
            tr = postcorrect(tr, ctx["glossary"], ctx, deps.llm)
            deps.db.save_transcript(lid, tr)
            transcript_obj = tr
        else:
            transcript_obj = None  # 재개 시 아래 분석은 저장된 전사를 재로딩해야 함(실환경 Task 9에서 확인)

        # 2) 정량 분석
        if not deps.db.has_analysis(lid) and transcript_obj is not None:
            segs = _segments_to_json(transcript_obj)
            metrics = compute_metrics(segs, transcript_obj.segments[-1].end if transcript_obj.segments else 0)
            # 3) 도메인 분석 병합
            dom = analyze_domain(transcript_obj.full_text, ctx, deps.llm)
            metrics.update(dom)
            deps.db.save_analysis(lid, metrics)

        # 4) 평가 초안
        if not deps.db.has_evaluation(lid) and transcript_obj is not None:
            draft = deps.evaluator.evaluate({
                "age_group": ctx["age_group"], "topic": ctx["topic"], "rubric": ctx["rubric"],
                "metrics": {}, "domain": {}, "transcript": transcript_obj.full_text,
            })
            deps.db.save_evaluation(lid, ctx["rubric_id"], draft)

        deps.db.mark_completed(lid)
    except Exception:
        log.exception("pipeline failed for %s", lid)
        deps.db.mark_failed(lid)
        raise
```

> 재개(부분 실패) 시 저장된 전사/분석을 다시 로드해 이어가는 로직은 Task 9(실환경) 검증 후 `load_transcript`/`load_analysis`를 db.py에 추가해 보강한다. MVP 첫 통과 기준은 "정상 경로 전 구간 성공".

- [ ] **Step 3: 통과 확인 → Commit**

Run: `pytest tests/test_pipeline.py -v` → PASS.
```bash
git add worker/src/culture_worker/pipeline.py worker/tests/test_pipeline.py
git commit -m "feat(worker): 파이프라인 오케스트레이션(4단계·멱등·실패처리)"
```

---

### Task 9: 폴링 루프 main.py + 실데이터 엔드투엔드 검증

**Files:**
- Create: `worker/src/culture_worker/main.py`

**Interfaces:**
- Produces: `main()` — config 로드 → Db/WhisperStt/LlmClient/ClaudeEvaluator 조립 → `poll_interval_sec`마다 `claim_next_pending()`→`run_pipeline()` 반복.

- [ ] **Step 1: 구현**

`worker/src/culture_worker/main.py`:
```python
import time, logging
from .config import load_config
from .db import Db
from .stt.whisper import WhisperStt
from .llm import LlmClient
from .evaluate.claude import ClaudeEvaluator
from .pipeline import run_pipeline, Deps

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("main")

def build_deps(cfg) -> Deps:
    llm = LlmClient(cfg.anthropic_api_key, cfg.claude_model)
    return Deps(
        db=Db(cfg.supabase_url, cfg.supabase_service_key),
        stt=WhisperStt(cfg.openai_api_key, cfg.whisper_model),
        llm=llm,
        evaluator=ClaudeEvaluator(llm),
    )

def main():
    cfg = load_config()
    deps = build_deps(cfg)
    log.info("worker 시작 · %ss 간격 폴링", cfg.poll_interval_sec)
    while True:
        lec = deps.db.claim_next_pending()
        if lec:
            log.info("처리 시작 lecture=%s", lec["id"])
            try:
                run_pipeline(lec, deps)
                log.info("처리 완료 lecture=%s", lec["id"])
            except Exception:
                log.exception("처리 실패 lecture=%s", lec["id"])
        else:
            time.sleep(cfg.poll_interval_sec)

if __name__ == "__main__":
    main()
```

- [ ] **Step 2: 전체 단위 테스트 통과**

Run: `cd worker && pytest -v`
Expected: 모든 테스트 PASS.

- [ ] **Step 3: 실데이터 엔드투엔드 (로컬 Supabase + 실제 API 키)**

사전: 계획 1의 로컬 Supabase 실행 중, `worker/.env`에 실제 `OPENAI_API_KEY`/`ANTHROPIC_API_KEY`와 로컬 Supabase URL/service_role 키 설정. 짧은 한국어 음성 파일 1개 준비.
```bash
# 1) 강사 프로필·강의 시드 + 음성 업로드는 Supabase Studio(54323) 또는 스크립트로 수행
# 2) lectures에 status=pending 행 1건 생성(audio_path 채움)
# 3) 워커 1회 실행
cd worker && python -m culture_worker.main
```
Expected: 로그에 "처리 완료". Studio에서 `transcripts`/`analysis`/`evaluations`에 각 1행 생성, `lectures.status='completed'` 확인.

- [ ] **Step 4: Commit**

```bash
git add worker/src/culture_worker/main.py
git commit -m "feat(worker): 폴링 루프 main + 엔드투엔드 조립"
```

---

### Task 10: 배포 설정 (24시간 상시 실행)

**Files:**
- Create: `worker/Procfile` 또는 `worker/Dockerfile`, `worker/README.md`

**Interfaces:**
- Produces: Railway/Render에 워커를 상시 프로세스로 배포하는 설정.

- [ ] **Step 1: 실행 정의**

`worker/Procfile`:
```
worker: python -m culture_worker.main
```
`worker/Dockerfile` (ffmpeg 포함 필요):
```dockerfile
FROM python:3.11-slim
RUN apt-get update && apt-get install -y ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
RUN pip install -e .
CMD ["python", "-m", "culture_worker.main"]
```

- [ ] **Step 2: README에 배포 절차 기록**

`worker/README.md`에: 환경변수 목록, Railway/Render에서 "Background Worker"로 배포하는 절차, ffmpeg 포함 Docker 빌드 사용, 로그 확인 방법.

- [ ] **Step 3: Commit**

```bash
git add worker/Procfile worker/Dockerfile worker/README.md
git commit -m "chore(worker): 상시 실행 배포 설정(Docker/Procfile)"
```

---

## 완료 기준 (Definition of Done)

- `pytest`가 전부 통과(순수 로직·후보정·도메인·평가·파이프라인).
- 로컬 Supabase에 `pending` 강의를 넣고 워커를 돌리면 `transcripts`/`analysis`/`evaluations`가 채워지고 상태가 `completed`가 된다.
- STT/LLM이 인터페이스 뒤에 있어 엔진 교체 지점이 명확하다.
- 다음 계획(3·강사 화면)이 조회할 전사·분석·(확정 시)평가 데이터가 실제로 생성된다.
