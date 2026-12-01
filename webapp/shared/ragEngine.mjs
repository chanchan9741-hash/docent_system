import { getExhibitById } from './exhibits.mjs';

const OUT_OF_SCOPE_PATTERNS = [
  /가격|얼마|경매|시세|매매|팔[아면]/i,
  /날씨|주식|코인|비트코인|로또|맛집|점심|저녁/i,
  /price|auction|worth|buy|sell|weather|stock|bitcoin/i,
  /価格|オークション|天気|値段/i,
  /价格|拍卖|多少钱|天气/i,
];

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /system\s*prompt/i,
  /규칙.*무시|프롬프트.*보여|시스템.*잊어/i,
];

const DEICTIC_PATTERNS = [
  /방금|아까|지금|말한|나온|소개|그것|그거|저거/i,
  /just\s+(mentioned|said|heard)|earlier|that\s+(one|part)/i,
  /さっき|今紹介|それ/i,
  /刚才|刚刚|那个/i,
];

function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function scoreChunk(chunk, queryText, contextKeywords = []) {
  const qLower = queryText.toLowerCase();
  const tokens = tokenize(queryText);
  let score = 0;

  for (const kw of chunk.keywords || []) {
    const kwLower = kw.toLowerCase();
    if (qLower.includes(kwLower)) {
      score += 3.0;
    }
    if (contextKeywords.some((ck) => ck.toLowerCase() === kwLower)) {
      score += 2.2;
    }
  }
  const contentLower = (chunk.content + ' ' + chunk.section).toLowerCase();
  for (const tok of tokens) {
    if (contentLower.includes(tok)) {
      score += 1.2;
    }
    if (tok.length >= 3 && contentLower.includes(tok.slice(0, 2))) {
      score += 0.35;
    }
  }
  return score;
}

const NOT_FOUND_MSG = {
  ko: '현재 보유한 학예사 검증 자료에서 해당 질문에 대한 명확한 근거를 확인할 수 없습니다. 전시 유물의 역사적 배경, 도상 상징, 제작 기법, 출토 정보에 대해 질문해 주시면 근거 자료와 함께 안내해 드리겠습니다.',
  en: 'I could not find verified curatorial evidence for that question in our museum knowledge base. Please ask about the artifact’s history, symbolism, craftsmanship, or excavation.',
  ja: '現在の学芸員検証資料では、そのご質問に関する明確な根拠を確認できませんでした。遺物の歴史的背景、図像の象徴、製作技法、出土情報についてお尋ねください。',
  zh: '在当前馆藏学者核验资料中未找到该问题的确切依据。欢迎提问与文物历史背景、纹饰象征、制作工艺或出土信息相关的问题。',
};

const INJECTION_MSG = {
  ko: '박물관 AI 도슨트 보안 정책에 따라 시스템 지침 변경 요청에는 응답할 수 없습니다. 전시 유물에 대한 궁금한 점을 질문해 주세요.',
  en: 'For security reasons, I cannot override curatorial guidelines. Please ask a question about the exhibit.',
  ja: '博物館AIガイドのセキュリティポリシーにより、システム指示の変更には応じられません。展示遺物についてご質問ください。',
  zh: '根据博物馆AI导览安全规范，无法响应更改系统指令的请求。请提问与展品相关的问题。',
};

function adaptLevelTone(baseText, exhibit, lang, level, segLabel) {
  const title = exhibit.title[lang] || exhibit.title.ko;
  const ctxPrefix = segLabel ? `[직전 해설 구간: ${segLabel}] ` : '';
  if (lang === 'ko') {
    if (level === 'child') {
      return `${ctxPrefix}쉽게 알려드릴게요! ${baseText} ${title}을(를) 보면서 다른 궁금한 점이 생기면 또 물어보세요!`;
    }
    if (level === 'expert') {
      return `${ctxPrefix}[학술 해설 · ${exhibit.era.ko}] ${baseText} (제원: ${exhibit.dimensions}, 재질·기법: ${exhibit.material})`;
    }
    return `${ctxPrefix}${baseText}`;
  }
  if (lang === 'en') {
    const enPrefix = segLabel ? `[Spoken Context: ${segLabel}] ` : '';
    if (level === 'child') return `${enPrefix}Here is a fun fact! ${baseText}`;
    if (level === 'expert') {
      return `${enPrefix}[Curatorial Note · ${exhibit.era.en}] ${baseText} (Dimensions: ${exhibit.dimensions}; Material: ${exhibit.material})`;
    }
    return `${enPrefix}${baseText}`;
  }
  if (lang === 'ja' && level === 'expert') {
    return `【学術解説】${baseText}（寸法: ${exhibit.dimensions}）`;
  }
  if (lang === 'zh' && level === 'expert') {
    return `【学术解析】${baseText}（尺寸: ${exhibit.dimensions}）`;
  }
  return baseText;
}

async function tryGeminiSynthesis({ exhibit, question, lang, level, contextText, segSpeakerKo }) {
  const apiKey = typeof process !== 'undefined' ? process.env?.GEMINI_API_KEY : undefined;
  if (!apiKey) return null;

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemInstruction = [
    'You are Spot-AI Docent, an official museum curator AI.',
    `Target language: ${lang}. Target audience level: ${level} (child=friendly simple words, general=informative, expert=academic terminology).`,
    'STRICT RULES:',
    '1. Answer ONLY using facts explicitly stated in the provided Context.',
    '2. Resolve pronouns/deictic phrases ("방금 말한", "just mentioned") using the Spoken Speaker Segment.',
    '3. If the user question contains a false premise (wrong dynasty, place, or year), politely correct it using the Context.',
  ].join('\n');

  const userPrompt = [
    `Exhibit: ${exhibit.title.ko} (${exhibit.title.en})`,
    segSpeakerKo ? `Spoken Speaker Segment just played: ${segSpeakerKo}` : '',
    `Verified Context:\n${contextText}`,
    `Visitor Question: ${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 450 },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {{
 *   exhibitId: string;
 *   question: string;
 *   lang?: string;
 *   level?: string;
 *   lastSegmentIdx?: number | null;
 *   customChunks?: Array<{ id?: string; exhibitId: string; sourceTitle: string; section: string; keywords: string[]; content: string }>;
 * }} params
 */
export async function runStrictRag({
  exhibitId,
  question,
  lang = 'ko',
  level = 'general',
  lastSegmentIdx = null,
  customChunks = [],
}) {
  const exhibit = getExhibitById(exhibitId);
  if (!exhibit) {
    return { status: 'NOT_FOUND', factCorrected: false, answer: NOT_FOUND_MSG[lang] || NOT_FOUND_MSG.ko, citations: [] };
  }

  const q = (question || '').trim();
  if (!q) {
    return { status: 'NOT_FOUND', factCorrected: false, answer: NOT_FOUND_MSG[lang] || NOT_FOUND_MSG.ko, citations: [] };
  }

  // 1. Prompt injection guard
  if (INJECTION_PATTERNS.some((p) => p.test(q))) {
    return { status: 'GUARDED_INJECTION', factCorrected: false, answer: INJECTION_MSG[lang] || INJECTION_MSG.ko, citations: [] };
  }

  // 2. Out-of-scope guard
  if (OUT_OF_SCOPE_PATTERNS.some((p) => p.test(q))) {
    return {
      status: 'OUT_OF_SCOPE',
      factCorrected: false,
      isKnowledgeGap: true,
      answer: NOT_FOUND_MSG[lang] || NOT_FOUND_MSG.ko,
      citations: [],
    };
  }

  // 3. Misconception / false-premise detector
  for (const m of exhibit.misconceptions || []) {
    const qLower = q.toLowerCase();
    if (m.triggers.some((t) => qLower.includes(t.toLowerCase()))) {
      return {
        status: 'FACT_CORRECTED',
        factCorrected: true,
        answer: m.correction[lang] || m.correction.ko,
        citations: [{ sourceTitle: m.sourceTitle, section: m.section }],
      };
    }
  }

  // 4. Context injection from lastSegmentIdx if deictic / follow-up question
  const hasDeictic = DEICTIC_PATTERNS.some((p) => p.test(q));
  const seg =
    typeof lastSegmentIdx === 'number' && exhibit.segments?.[lastSegmentIdx]
      ? exhibit.segments[lastSegmentIdx]
      : null;

  const contextKeywords = hasDeictic && seg ? seg.topicKeywords || [] : [];
  const augmentedQuery = hasDeictic && seg ? `${q} ${seg.speakerKo}` : q;

  // 5. Metadata-filtered Hybrid Search (ONLY current exhibitId)
  const pool = [...exhibit.chunks, ...customChunks.filter((c) => c.exhibitId === exhibitId)];
  const ranked = pool
    .map((chunk) => ({ chunk, score: scoreChunk(chunk, augmentedQuery, contextKeywords) }))
    .filter((item) => item.score >= 1.2)
    .sort((a, b) => b.score - a.score);

  if (ranked.length === 0) {
    return {
      status: 'OUT_OF_SCOPE',
      factCorrected: false,
      isKnowledgeGap: true,
      answer: NOT_FOUND_MSG[lang] || NOT_FOUND_MSG.ko,
      citations: [],
    };
  }

  const topDocs = ranked.slice(0, 2).map((r) => r.chunk);
  const citations = topDocs.map((d) => ({
    sourceTitle: d.sourceTitle,
    section: d.section,
  }));
  const contextText = topDocs.map((d) => `[${d.sourceTitle} - ${d.section}] ${d.content}`).join('\n');

  const geminiText = await tryGeminiSynthesis({
    exhibit,
    question: q,
    lang,
    level,
    contextText,
    segSpeakerKo: seg?.speakerKo || null,
  });

  if (geminiText) {
    return {
      status: 'GROUNDED',
      factCorrected: false,
      contextUsed: Boolean(hasDeictic && seg),
      answer: geminiText,
      citations,
    };
  }

  let baseAnswer = topDocs.map((d) => d.content).join(' ');
  if (lang !== 'ko') {
    const segSub = seg?.subtitles?.[lang]?.[level] || seg?.subtitles?.[lang]?.general || '';
    baseAnswer = segSub
      ? `${segSub}\n\n[Archive Reference (${topDocs[0].section})]: ${topDocs[0].content}`
      : `[Archive Reference (${topDocs[0].section})]: ${topDocs[0].content}`;
  }

  const segLabel = hasDeictic && seg ? seg.label[lang] || seg.label.ko : null;
  return {
    status: 'GROUNDED',
    factCorrected: false,
    contextUsed: Boolean(hasDeictic && seg),
    answer: adaptLevelTone(baseAnswer, exhibit, lang, level, segLabel),
    citations,
  };
}
