const LLM_CONFIG_KEY = 'rag_free_llm_config';

export const FREE_LLM_PROVIDERS = [
  {
    id: 'local',
    name: 'Local Hybrid RAG (Zero Key)',
    model: 'TF-IDF + BM25 RRF',
    keyUrl: null,
    note: 'Instant grounded extraction directly in browser with zero API key.'
  },
  {
    id: 'groq',
    name: 'Groq (Free Tier — GPT-OSS 20B / Llama 3.3)',
    model: 'openai/gpt-oss-20b',
    keyUrl: 'https://console.groq.com/keys',
    note: 'Ultra-fast free API credits (no credit card required).'
  },
  {
    id: 'gemini',
    name: 'Google Gemini (Free Tier — 2.0 Flash)',
    model: 'gemini-2.0-flash',
    keyUrl: 'https://aistudio.google.com/apikey',
    note: 'Generous free tier via Google AI Studio.'
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (:free Models)',
    model: 'meta-llama/llama-3.3-70b-instruct:free',
    keyUrl: 'https://openrouter.ai/keys',
    note: 'Access free community-hosted open models with zero cost.'
  }
];

export function getLlmConfig() {
  try {
    const raw = localStorage.getItem(LLM_CONFIG_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return { provider: 'local', apiKey: '', model: '' };
}

export function saveLlmConfig(config) {
  try {
    if (!config || config.provider === 'local' || !config.apiKey?.trim()) {
      localStorage.setItem(LLM_CONFIG_KEY, JSON.stringify({ provider: 'local', apiKey: '', model: '' }));
    } else {
      localStorage.setItem(
        LLM_CONFIG_KEY,
        JSON.stringify({
          provider: config.provider,
          apiKey: config.apiKey.trim(),
          model: (config.model || '').trim()
        })
      );
    }
  } catch (e) {}
}

const SYSTEM_PROMPT = `You are RAG Knowledge Assistant, an expert document-grounded question answering system.
Answer the user's question concisely and clearly using ONLY the provided document context.
Rules:
1. Grounding: Never invent facts outside the provided context.
2. Citations: Cite key facts inline using the exact tag format [Source: <filename>, Page: <page>, Chunk: <chunk_id>].
3. If the context does not contain enough information, state clearly what is missing.`;

export async function generateWithFreeLlm(question, chunks, llmConfig) {
  if (!llmConfig || !llmConfig.apiKey || llmConfig.provider === 'local') {
    return null;
  }

  const contextStr = chunks
    .slice(0, 4)
    .map(c => `--- Source: ${c.filename}, Page: ${c.page}, Chunk: ${c.chunk_id} ---\n${c.text}`)
    .join('\n\n');

  const { provider, apiKey, model } = llmConfig;

  try {
    if (provider === 'gemini') {
      const mdl = model || 'gemini-2.0-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${mdl}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${SYSTEM_PROMPT}\n\nCONTEXT:\n${contextStr}\n\nQUESTION: ${question}` }] }]
        }),
        signal: AbortSignal.timeout(12000)
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return { text, provider: 'gemini' };
      }
    }

    if (provider === 'groq') {
      for (const groqModel of [...new Set([model, 'openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'qwen/qwen3.8-27b'].filter(Boolean))]) {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model: groqModel,
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: `CONTEXT:\n${contextStr}\n\nQUESTION: ${question}` }
            ],
            temperature: 0.1
          }),
          signal: AbortSignal.timeout(12000)
        });
        if (res.ok) {
          const data = await res.json();
          const text = data?.choices?.[0]?.message?.content?.trim();
          if (text) return { text, provider: 'groq' };
        }
      }
    }

    if (provider === 'openrouter') {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': typeof window !== 'undefined' ? window.location.origin : 'https://murarinaganithin.github.io',
          'X-Title': 'RAG Knowledge Assistant'
        },
        body: JSON.stringify({
          model: model || 'meta-llama/llama-3.3-70b-instruct:free',
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: `CONTEXT:\n${contextStr}\n\nQUESTION: ${question}` }
          ],
          temperature: 0.1
        }),
        signal: AbortSignal.timeout(15000)
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) return { text, provider: 'openrouter' };
      }
    }
  } catch (e) {
    // Graceful fallback to local grounded extractor
  }

  return null;
}
