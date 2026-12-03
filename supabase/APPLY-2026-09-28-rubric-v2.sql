-- ============================================================
-- 루브릭 v2(29항목) 등록 + 활성화 — 2026-09-28
--
-- 증상: 강의를 올려도 채점이 0/0으로 나오고 실패로도 잡히지 않는다.
-- 원인: setup.sql이 심는 v1은 content가 areas 형식이라 items가 없다.
--       코드는 content.items를 읽으므로(stages.ts runEvaluate),
--       items가 비면 evaluate가 skipped:"empty_rubric"으로 조용히 넘어간다.
-- 조치: 29항목 v2를 넣고 활성으로 바꾼다. 내용은 supabase/rubric_v2_content.json 원본 그대로.
--
-- 실행: Supabase 대시보드 → SQL Editor에 붙여넣고 Run. 여러 번 실행해도 안전하다.
-- ※ activate_rubric() RPC는 is_admin() 검사가 있어 SQL Editor에서는 FORBIDDEN이 난다.
--   그래서 RPC가 하는 일(하나만 활성)을 아래에서 직접 한다.
-- ============================================================

insert into public.rubrics (version, title, content, is_active)
values (
  2,
  '다문화 강의 평가 루브릭 v2 (29항목)',
  $rubric${
  "version": 2,
  "title": "다문화 강의 평가 루브릭 v2 (29항목)",
  "gradeScale": ["우수", "양호", "보통", "개선필요"],
  "insufficientLabel": "평가 근거 부족",
  "evaluabilityLegend": {
    "audio_only": "음성(전사)만으로 평가 가능",
    "needs_plan": "음성 + 강의계획서가 있어야 평가 가능",
    "needs_student_audio": "음성 + 학습자 발화가 있어야 평가 가능",
    "audio_limited": "음성만으로는 제한적 평가(음향/영상 필요)"
  },
  "items": [
    {
      "id": "t_att_val_1", "domain": "교사역량", "sub": "태도", "topic": "가치관",
      "name": "특정 문화나 집단에 대한 고정관념·편견을 강화하는 표현을 사용하지 않는다.",
      "intent": "다문화 감수성. 특정 문화·집단을 일반화하거나 우열을 매기는 편향 표현을 피하는지 본다.",
      "audioEvidence": "문화·집단을 언급할 때의 표현 방향성. 단정적 일반화('~는 다 ~하다'), 우열·비하 뉘앙스가 있는지.",
      "positive": ["'어떤 나라는 이런 문화가 있어요'처럼 다양성으로 소개", "'~도 있고 ~도 있어요'로 차이를 존중", "특정 집단을 낮추지 않는 중립적 서술"],
      "negative": ["'~사람들은 원래 다 ~하다'식 단정적 일반화", "문화 간 우열·정상/비정상 비교", "비하·조롱 뉘앙스"],
      "keywords": ["원래", "다 그래", "~사람들은", "당연히", "정상", "이상한"],
      "contextRequired": true,
      "evaluability": "audio_limited",
      "ageDependent": false
    },
    {
      "id": "t_att_val_2", "domain": "교사역량", "sub": "태도", "topic": "가치관",
      "name": "서로 다른 문화를 한국의 문화 및 학습자의 경험과 연결하여 설명한다.",
      "intent": "타문화를 학습자가 아는 한국 문화·일상 경험에 다리 놓아 이해를 돕는지 본다.",
      "audioEvidence": "타문화 소개 후 '한국에서는 ~', '여러분도 ~해봤죠?'처럼 학습자 경험/한국 문화와 대응·비교하는 발화.",
      "positive": ["'한국의 ~와 비슷해요/달라요' 연결", "'여러분 집에서는 어때요?' 경험 소환", "익숙한 예시로 낯선 개념 설명"],
      "negative": ["타문화만 일방적으로 나열하고 연결 없음", "학습자 경험을 묻거나 잇는 발화 부재"],
      "keywords": ["한국에서는", "우리나라", "여러분도", "비슷해요", "달라요", "~처럼"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "t_att_int_1", "domain": "교사역량", "sub": "태도", "topic": "상호작용",
      "name": "학생의 답변과 참여에 대해 긍정적인 피드백을 제공한다.",
      "intent": "학생의 반응·답변에 인정·격려로 반응해 참여 동기를 높이는지 본다.",
      "audioEvidence": "학생 발화(또는 참여) 직후 교사의 인정/칭찬/수용 발화가 이어지는지.",
      "positive": ["'잘했어요', '좋은 생각이에요' 등 구체적 칭찬", "'맞아요, 그리고~'로 답변 수용·확장", "틀린 답도 격려로 감싸기"],
      "negative": ["답변 무시하고 바로 진행", "'틀렸어'처럼 단정적 부정만", "반응 없이 다음 질문"],
      "keywords": ["잘했어요", "좋아요", "맞아요", "그렇지", "훌륭해요", "멋져요"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "t_att_int_2", "domain": "교사역량", "sub": "태도", "topic": "상호작용",
      "name": "학생 간 상호작용을 유도하는 발화를 사용한다.",
      "intent": "학생-학생 상호작용(짝·모둠·서로 묻기)을 촉진하는지 본다.",
      "audioEvidence": "'옆 친구와', '모둠끼리', '서로 물어보세요'처럼 학생 간 활동을 지시·유도하는 발화.",
      "positive": ["'짝꿍과 이야기해보세요'", "'친구 답을 들어볼까요?'", "모둠·팀 활동 지시"],
      "negative": ["교사-학생 일방 문답만 반복", "학생 간 협력 유도 부재"],
      "keywords": ["옆 친구", "짝꿍", "모둠", "친구랑", "서로", "같이 해봐요", "팀"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "t_lang_exp_1", "domain": "교사역량", "sub": "언어", "topic": "설명",
      "name": "학생의 연령 및 발달수준에 적합한 어휘와 표현을 사용한다.",
      "intent": "대상 연령에 맞는 쉬운/적절한 어휘·문장 길이를 쓰는지 본다.",
      "audioEvidence": "문장 길이·어휘 난이도. 유아·초등 저학년일수록 짧고 쉬운 말, 의성어/의태어. 연령 정보 없으면 판단 보류.",
      "positive": ["대상 연령에 맞는 쉬운 단어와 짧은 문장", "어려운 말은 즉시 풀어 설명", "연령대 눈높이 예시"],
      "negative": ["유아에게 추상적·전문 용어를 설명 없이 사용", "지나치게 긴 복문"],
      "keywords": [],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": true
    },
    {
      "id": "t_lang_exp_2", "domain": "교사역량", "sub": "언어", "topic": "설명",
      "name": "모국어로 개념을 제시한 후 한국어로 그 의미를 설명한다.",
      "intent": "모국어 사용 자체가 아니라 '모국어 개념 제시 → 한국어 의미 연결'의 설명 구조를 보는 것.",
      "audioEvidence": "원어 단어 등장 직후 한국어로 뜻·의미를 이어 설명하는 연결 패턴인지. (원어만 쓰고 뜻 설명이 없으면 해당 없음)",
      "positive": ["'중국에서는 OO라고 해요. 한국어로는 OO라는 뜻이에요' 연결", "원어 → 뜻 → 예시 순서", "원어와 한국어를 짝지어 반복"],
      "negative": ["원어만 말하고 뜻 설명 없이 지나감", "한국어 설명 없이 원어 나열", "번역 없는 원어 남발"],
      "keywords": ["~라고 해요", "뜻이에요", "한국어로는", "의미예요", "~라는 말이에요"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "t_lang_tone_1", "domain": "교사역량", "sub": "언어", "topic": "어조",
      "name": "분명한 어조와 발음으로 수업 내용을 전달한다.",
      "intent": "발음 명료도. 학생이 알아듣기 쉬운 또렷한 전달인지 본다.",
      "audioEvidence": "전사의 불명확·[알수없음] 구간 비율, 문장 완결성. 실제 발음 명료도는 음향 분석 필요.",
      "positive": ["전사가 대부분 명확하게 인식됨", "문장을 끝까지 완결"],
      "negative": ["웅얼거림·중간에 끊긴 문장 다수", "전사 불명확 구간이 잦음"],
      "keywords": [],
      "contextRequired": false,
      "evaluability": "audio_limited",
      "ageDependent": false
    },
    {
      "id": "t_lang_tone_2", "domain": "교사역량", "sub": "언어", "topic": "어조",
      "name": "학생에게 존댓말을 사용한다.",
      "intent": "학생을 존중하는 언어 태도. 반말이 아닌 존댓말 어미 사용 여부.",
      "audioEvidence": "문장 어미가 '~요/~습니다/~할까요' 등 존댓말인지, '~해/~야' 반말 비율.",
      "positive": ["'~해요', '~볼까요?' 등 일관된 존댓말", "지시도 '~해보세요'"],
      "negative": ["'~해', '~야' 반말 지시가 잦음", "명령형 반말"],
      "keywords": ["요", "습니다", "볼까요", "하세요", "해요"],
      "contextRequired": false,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "t_lang_tone_3", "domain": "교사역량", "sub": "언어", "topic": "어조",
      "name": "학생을 존중하는 호칭을 사용한다.",
      "intent": "학생을 부르는 호칭이 존중·친근한지(비하·하대가 아닌지) 본다.",
      "audioEvidence": "'여러분', '친구들', '(이름)님/학생' 등 호칭. 하대·비하 호칭 여부.",
      "positive": ["'여러분', '우리 친구들'", "이름을 존중하며 부름"],
      "negative": ["'야', '너희들' 하대", "비하·조롱 호칭"],
      "keywords": ["여러분", "친구들", "우리 친구", "학생"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "t_lang_tone_4", "domain": "교사역량", "sub": "언어", "topic": "어조",
      "name": "높낮이와 억양을 다양하게 사용하여 학생들의 관심을 유도한다.",
      "intent": "단조롭지 않은 억양·강조로 주의를 끄는지 본다.",
      "audioEvidence": "음성의 피치 변화·강조. 전사만으로는 거의 판단 불가(음향 분석 필요).",
      "positive": ["질문·강조 부분의 억양 변화", "감탄·리듬감 있는 전달"],
      "negative": ["평탄·단조로운 어조 지속"],
      "keywords": [],
      "contextRequired": false,
      "evaluability": "audio_limited",
      "ageDependent": false
    },
    {
      "id": "t_lang_tone_5", "domain": "교사역량", "sub": "언어", "topic": "어조",
      "name": "학생이 이해하기 적절한 속도로 말한다.",
      "intent": "학습자가 따라올 수 있는 발화 속도인지 본다. (연령별 기준 상이)",
      "audioEvidence": "발화 속도(WPM)를 연령별 적정 범위와 비교. 연령 정보 없으면 판단 보류.",
      "positive": ["연령대 적정 속도", "중요 부분에서 속도를 늦춤", "쉼을 두어 따라오게 함"],
      "negative": ["연령대 대비 지나치게 빠름", "쉼 없이 몰아치듯 말함"],
      "keywords": [],
      "contextRequired": false,
      "evaluability": "audio_only",
      "ageDependent": true
    },
    {
      "id": "c_op_plan_1", "domain": "수업역량", "sub": "강의운영", "topic": "강의계획",
      "name": "강의계획의 단계와 내용에 따라 수업을 진행한다.",
      "intent": "실제 진행이 강의계획서의 단계·내용과 일치하는지 본다. (계획서 필수)",
      "audioEvidence": "강의계획서의 각 단계·내용이 전사에서 실제로 다뤄졌는지 대응 비교. 계획서가 없으면 평가 불가.",
      "positive": ["계획서의 도입·전개·정리 단계가 순서대로 등장", "계획된 활동·내용이 실제로 진행됨"],
      "negative": ["계획된 단계 누락", "순서가 크게 뒤바뀜"],
      "keywords": [],
      "contextRequired": true,
      "evaluability": "needs_plan",
      "ageDependent": false,
      "planLinked": true,
      "planNote": "계획서에 명시된 항목만 대응 확인. 계획서에 없는 내용을 '벗어남'으로 판단하지 않음. 계획서가 없으면 평가 근거 부족."
    },
    {
      "id": "c_pd_skill_1", "domain": "수업역량", "sub": "교수법", "topic": "강의기술",
      "name": "학생의 연령 및 발달수준에 적합한 교수학습방법을 사용한다.",
      "intent": "연령에 맞는 방법(놀이·노래·시범·토의 등)을 쓰는지 본다.",
      "audioEvidence": "활동 방식이 연령대에 적절한지. 유아=놀이·반복·감각, 고등=토의·탐구. 연령 없으면 보류.",
      "positive": ["유아에 노래·율동·반복 활용", "고학년에 토의·사고 질문"],
      "negative": ["연령에 안 맞는 방식(유아에 장문 강의)"],
      "keywords": [],
      "contextRequired": true,
      "evaluability": "audio_limited",
      "ageDependent": true
    },
    {
      "id": "c_pd_skill_2", "domain": "수업역량", "sub": "교수법", "topic": "강의기술",
      "name": "수업에서 교사의 모델링 또는 시범보이기 전략을 사용한다.",
      "intent": "교사가 직접 보여주고 따라 하게 하는 시범·모델링을 쓰는지 본다.",
      "audioEvidence": "'선생님을 따라 해보세요', '이렇게 해요', 시범 후 학생 수행 유도 발화.",
      "positive": ["'선생님 먼저 할게요, 따라 해보세요'", "동작·발음을 먼저 보여준 뒤 학생이 모방"],
      "negative": ["설명만 하고 시범/모델링 없음"],
      "keywords": ["따라 해", "따라 하", "선생님이 먼저", "이렇게", "보여줄게", "잘 보세요"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "c_pd_skill_3", "domain": "수업역량", "sub": "교수법", "topic": "강의기술",
      "name": "수업의 내용을 정리하고 학생들과 인사까지 끝맺음을 확실하게 한다.",
      "intent": "마무리에서 배운 내용을 정리하고 인사로 수업을 확실히 끝내는지 본다.",
      "audioEvidence": "후반부에 '오늘 배운 것' 정리 발화 + 작별 인사가 있는지.",
      "positive": ["'오늘은 ~를 배웠어요' 정리", "'다음에 또 만나요' 작별 인사"],
      "negative": ["정리 없이 갑자기 끝남", "마무리 인사 없음"],
      "keywords": ["오늘은", "배웠어요", "정리", "안녕", "다음에", "수고했어요", "마쳐요"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "c_pd_skill_4", "domain": "수업역량", "sub": "교수법", "topic": "강의기술",
      "name": "학생의 이해 여부를 확인하며 수업을 진행한다.",
      "intent": "질문 수가 아니라, 이해를 확인하고 필요 시 재설명·수정·다른 방식으로 설명하는 교수행동을 본다.",
      "audioEvidence": "'이해됐어요?', '알겠어요?' 확인 + 반응에 따라 다시 설명/예시 추가/방식 변경이 이어지는지.",
      "positive": ["이해 확인 후 재설명·예시 보강", "'다시 설명해볼게요', '다른 방법으로'", "못 따라오면 속도·방식 조정"],
      "negative": ["확인 없이 일방 진행", "'이해했죠?'만 하고 반응과 무관하게 진행"],
      "keywords": ["이해됐어요", "알겠어요", "알겠죠", "다시 설명", "다른 방법", "따라왔어요"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "c_op_time_1", "domain": "수업역량", "sub": "강의운영", "topic": "강의시간",
      "name": "학생의 반응에 따라 설명·활동 속도를 조절한다.",
      "intent": "학생 반응(이해·흥미)에 맞춰 속도·난이도를 유연하게 조절하는지 본다.",
      "audioEvidence": "학생 반응 직후 교사가 속도·설명량을 바꾸는 대응. 학생 발화가 있어야 정확 판단.",
      "positive": ["'어렵죠? 천천히 다시'", "잘 따라오면 다음으로 빠르게", "반응 보고 반복 여부 결정"],
      "negative": ["학생 반응과 무관하게 일정 속도 고수"],
      "keywords": ["천천히", "어렵죠", "빠르게", "다시 한 번", "잘 따라와서"],
      "contextRequired": true,
      "evaluability": "needs_student_audio",
      "ageDependent": false
    },
    {
      "id": "c_op_time_2", "domain": "수업역량", "sub": "강의운영", "topic": "강의시간",
      "name": "주어진 수업시간에 맞게 수업의 각 단계를 적절하게 배분한다.",
      "intent": "말하기 속도가 아니라, 도입·전개(활동)·정리 등 수업 전체의 시간 구조·배분을 본다.",
      "audioEvidence": "전사의 시간축으로 각 단계(도입/활동/정리) 구간 길이를 추정하고, 계획서의 배분과 비교.",
      "positive": ["도입·활동·정리에 시간이 균형 있게 배분", "특정 단계에 시간이 쏠리지 않음", "계획된 시간 배분과 유사"],
      "negative": ["도입이 너무 길고 정리는 급하게", "활동 시간이 과도하게 짧거나 김"],
      "keywords": [],
      "contextRequired": true,
      "evaluability": "audio_limited",
      "ageDependent": false,
      "planLinked": true,
      "planNote": "계획서의 단계별 시간과 실제 구간을 비교. 계획서 없으면 시간 구조(도입/활동/정리 배분)만 제한적으로 관찰."
    },
    {
      "id": "c_pd_q_1", "domain": "수업역량", "sub": "교수법", "topic": "질문과 토론 촉진",
      "name": "수업 중 학생에게 생각할 시간을 준다.",
      "intent": "질문 후 곧바로 답하지 않고 학생이 생각할 대기 시간(침묵)을 주는지 본다.",
      "audioEvidence": "질문 발화 직후의 침묵/대기 구간 길이. 질문 후 바로 교사가 답을 말하면 부정.",
      "positive": ["질문 후 3~5초 대기", "'생각해보세요' 후 침묵", "기다렸다가 지목"],
      "negative": ["질문하자마자 교사가 즉시 답함", "대기 없이 다음으로"],
      "keywords": ["생각해보세요", "잠깐", "누가 말해볼까"],
      "contextRequired": true,
      "evaluability": "audio_limited",
      "ageDependent": false
    },
    {
      "id": "c_pd_q_2", "domain": "수업역량", "sub": "교수법", "topic": "질문과 토론 촉진",
      "name": "수업내용과 학생의 사전지식, 생활, 경험을 연결한다.",
      "intent": "새 내용을 학생이 이미 아는 것·일상 경험과 잇는 발화를 하는지 본다. (t_att_val_2의 '문화 연결'과 달리 일반 학습내용의 경험 연결)",
      "audioEvidence": "'~해본 적 있어요?', '집에서 ~하죠?'처럼 사전지식·경험을 끌어와 내용과 연결하는 발화.",
      "positive": ["'전에 배운 ~ 기억나요?'", "'여러분 생활에서 ~'", "경험을 물어 내용과 연결"],
      "negative": ["새 내용을 경험과 잇지 않고 일방 전달"],
      "keywords": ["기억나요", "해본 적", "집에서", "전에 배운", "여러분 생활"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "c_pd_q_3", "domain": "수업역량", "sub": "교수법", "topic": "질문과 토론 촉진",
      "name": "학생의 질문에 대해 제때에 정확하게 대답한다.",
      "intent": "학생이 한 질문에 교사가 즉각·정확히 응답하는지 본다. (학생 질문이 있어야 평가 가능)",
      "audioEvidence": "학생 질문 발화 직후 교사의 응답 유무·적절성. 학생 발화가 없으면 평가 불가.",
      "positive": ["학생 질문에 바로 정확히 답", "'좋은 질문이에요' 수용 후 설명"],
      "negative": ["질문 회피·무시", "부정확하거나 나중으로 미룸"],
      "keywords": ["좋은 질문", "그건", "질문이"],
      "contextRequired": true,
      "evaluability": "needs_student_audio",
      "ageDependent": false
    },
    {
      "id": "c_pd_q_4", "domain": "수업역량", "sub": "교수법", "topic": "질문과 토론 촉진",
      "name": "다양한 답변을 유도하는 개방형 질문을 한다.",
      "intent": "예/아니오·정답 하나가 아닌, 여러 답이 가능한 개방형 질문을 하는지 본다.",
      "audioEvidence": "질문 형태. '무엇을/어떻게/왜' 개방형 vs '~이죠?/맞아요?' 폐쇄형 비율.",
      "positive": ["'어떻게 생각해요?', '무엇이 떠올라요?'", "정답이 여럿인 질문"],
      "negative": ["'~이죠?' 확인형·유도형만 반복", "예/아니오 질문 위주"],
      "keywords": ["어떻게", "무엇을", "왜", "어떤", "생각해요"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "c_pd_q_5", "domain": "수업역량", "sub": "교수법", "topic": "질문과 토론 촉진",
      "name": "학생의 사고를 확장시키기 위한 질문을 한다.",
      "intent": "단순 회상이 아니라 이유·가정·적용 등 더 깊은 사고를 요구하는 질문인지 본다.",
      "audioEvidence": "'왜 그럴까?', '만약 ~라면?', '그럼 ~는 어떨까?'처럼 사고를 넓히는 질문.",
      "positive": ["'왜 그렇게 생각해요?'", "'만약 ~라면 어떻게 될까요?'", "적용·추론 질문"],
      "negative": ["사실 확인·암기 질문에 그침"],
      "keywords": ["왜", "만약", "그럼", "다르게", "어떻게 될까"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "c_pd_guide_1", "domain": "수업역량", "sub": "교수법", "topic": "활동안내",
      "name": "학생에게 수업활동의 단계와 절차를 안내한다.",
      "intent": "활동을 하기 전에 순서·방법을 명확히 안내하는지 본다.",
      "audioEvidence": "'먼저 ~하고, 그다음 ~해요'처럼 활동 절차를 순서대로 안내하는 발화.",
      "positive": ["'첫째~, 둘째~' 단계 안내", "활동 전 방법·규칙 설명"],
      "negative": ["절차 없이 바로 활동 시작", "순서가 불명확"],
      "keywords": ["먼저", "그다음", "첫째", "둘째", "이제", "순서대로"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false,
      "planLinked": true,
      "planNote": "계획서의 활동 절차와 실제 안내를 비교(있을 경우). 계획서 없이도 절차 안내 유무는 평가 가능."
    },
    {
      "id": "c_pd_guide_2", "domain": "수업역량", "sub": "교수법", "topic": "활동안내",
      "name": "학생들에게 수업 목표와 활동내용을 명확하게 전달한다.",
      "intent": "오늘 무엇을·왜 배우는지(목표)와 할 활동을 분명히 알리는지 본다.",
      "audioEvidence": "'오늘은 ~를 배울 거예요/할 거예요'처럼 목표·활동을 명시하는 발화. 계획서의 목표와 대응.",
      "positive": ["도입에 학습 목표 제시", "'오늘 목표는 ~'", "활동 내용을 미리 안내"],
      "negative": ["목표 언급 없이 바로 내용", "무엇을 하는지 불명확"],
      "keywords": ["오늘은", "배울 거예요", "할 거예요", "목표", "오늘 우리는"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false,
      "planLinked": true,
      "planNote": "계획서의 학습목표·활동과 실제 안내를 비교. 계획서 없으면 목표 안내 유무만 관찰."
    },
    {
      "id": "c_pd_guide_3", "domain": "수업역량", "sub": "교수법", "topic": "활동안내",
      "name": "학생의 관심을 유도할 수 있는 방식으로 수업을 시작한다.",
      "intent": "도입부에서 흥미·호기심을 끄는 방식(질문·이야기·놀이)으로 시작하는지 본다.",
      "audioEvidence": "수업 초반의 흥미 유발 발화(질문 던지기, 이야기, 수수께끼, 물건 보여주기 언급).",
      "positive": ["'오늘 뭘 가져왔을까요?' 호기심 자극", "이야기·질문으로 시작", "놀이로 도입"],
      "negative": ["곧바로 설명으로 시작", "흥미 유발 없이 진행"],
      "keywords": ["오늘 뭐", "봤어요?", "궁금", "짜잔", "뭘까요"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    },
    {
      "id": "c_pd_induce_1", "domain": "수업역량", "sub": "교수법", "topic": "활동유도",
      "name": "다양한 교재와 교구를 활용하여 수업을 진행한다.",
      "intent": "그림·카드·실물·음악 등 다양한 교구를 쓰는지 본다.",
      "audioEvidence": "'이 그림 보세요', '카드를 뽑아요', '노래를 들어봐요'처럼 교구·자료 사용을 시사하는 언급. (실물은 음성만으로 제한적)",
      "positive": ["여러 교구 언급(그림/카드/실물/음악)", "자료를 활동에 연결"],
      "negative": ["말로만 진행, 교구 언급 없음"],
      "keywords": ["그림", "카드", "사진", "노래", "이거 보세요", "만들어", "색종이"],
      "contextRequired": true,
      "evaluability": "audio_limited",
      "ageDependent": false
    },
    {
      "id": "c_pd_induce_2", "domain": "수업역량", "sub": "교수법", "topic": "활동유도",
      "name": "학생의 관심과 반응을 수업에 반영한다.",
      "intent": "학생이 보인 관심·반응을 받아 수업 내용·전개에 반영하는지 본다.",
      "audioEvidence": "학생 반응 직후 그것을 활용·확장하는 교사 발화. 학생 발화가 있어야 정확 판단.",
      "positive": ["'OO가 말한 것처럼~'으로 이어감", "학생 관심 주제로 예시 전환"],
      "negative": ["학생 반응과 무관하게 준비한 대로만 진행"],
      "keywords": ["말한 것처럼", "그거 좋네요", "OO가", "방금"],
      "contextRequired": true,
      "evaluability": "needs_student_audio",
      "ageDependent": false
    },
    {
      "id": "c_pd_induce_3", "domain": "수업역량", "sub": "교수법", "topic": "활동유도",
      "name": "학생의 주의를 집중시키는 전략을 구사한다.",
      "intent": "주의가 흐트러질 때 집중을 되돌리는 전략(구호·박수·목소리 변화)을 쓰는지 본다.",
      "audioEvidence": "'여기 보세요', '집중!', 박수/구호 유도, 목소리 크기 변화 등 집중 유도 발화.",
      "positive": ["'선생님 여기 보세요'", "'박수 세 번!' 주의 환기", "리듬·구호로 집중"],
      "negative": ["산만해도 그대로 진행", "집중 유도 전략 부재"],
      "keywords": ["여기 보세요", "집중", "박수", "쉿", "선생님을 보세요", "손들어"],
      "contextRequired": true,
      "evaluability": "audio_only",
      "ageDependent": false
    }
  ]
}
$rubric$::jsonb,
  false
)
on conflict (version) do update
  set title = excluded.title,
      content = excluded.content;

-- 하나만 활성 (rubrics_one_active 인덱스가 둘 이상 활성을 막는다 → 해제를 먼저)
update public.rubrics set is_active = false where is_active = true and version <> 2;
update public.rubrics set is_active = true  where version = 2;

-- 확인: 활성 루브릭의 항목 수가 29여야 한다.
select version, title, is_active,
       jsonb_array_length(coalesce(content->'items', '[]'::jsonb)) as 항목수
from public.rubrics order by version;
