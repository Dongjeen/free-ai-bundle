// 각 공급자 API를 브라우저에서 직접 호출. 키는 해당 공급자에게만 전송.
import { rankGroq, rankGemini, rankOpenRouter } from './rank.js';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const OPENAI_STYLE = {
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};
const SYSTEM = '사용자가 쓴 언어로, 정확하고 간결하게 답하세요. 필요하면 목록이나 짧은 예시를 쓰세요.';

export const PROVIDERS = {
  groq: { label: 'Groq', keyUrl: 'https://console.groq.com/keys' },
  gemini: { label: 'Gemini', keyUrl: 'https://aistudio.google.com/apikey' },
  openrouter: { label: 'OpenRouter', keyUrl: 'https://openrouter.ai/keys' },
};

export class ApiError extends Error {
  constructor(status, body) { super(`HTTP ${status}`); this.status = status; this.body = body; }
}

async function call(fetchFn, url, opts = {}, ms = 45000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetchFn(url, { ...opts, signal: ctl.signal });
    const text = await r.text();
    if (!r.ok) throw new ApiError(r.status, text);
    return JSON.parse(text);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, String(e && e.message || e));
  } finally { clearTimeout(t); }
}

// 'auth' | 'day' | 'minute' | 'model' | 'other'
export function classifyError(status, body = '') {
  if (status === 401) return 'auth';
  if (status === 403) return /api.?key|unauthori[sz]ed|permission_denied.*key/i.test(body) ? 'auth' : 'day';
  if (status === 429 || status === 402) return /per.?day|daily|perday|limit:\s*0|quota|credits/i.test(body) ? 'day' : 'minute';
  if (status === 400 && /api.?key/i.test(body)) return 'auth';
  if (status === 404 || status === 400) return 'model';
  return 'other';
}

// 반환: 순위 매긴 모델 그룹. gemini는 {main, pro}
export async function listModels(provider, key, fetchFn = fetch) {
  if (provider === 'gemini') {
    const j = await call(fetchFn, `${GEMINI}/models?pageSize=1000&key=${encodeURIComponent(key)}`);
    return rankGemini(j.models || []);
  }
  const j = await call(fetchFn, `${OPENAI_STYLE[provider]}/models`, { headers: { Authorization: `Bearer ${key}` } });
  return provider === 'groq' ? rankGroq(j.data || []) : rankOpenRouter(j.data || []);
}

const clean = s => (s || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();

// messages: [{role:'user'|'assistant', content}]
export async function chat(provider, key, model, messages, fetchFn = fetch) {
  if (provider === 'gemini') {
    const j = await call(fetchFn, `${GEMINI}/${model}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      }),
    });
    const text = clean((j.candidates?.[0]?.content?.parts || []).map(p => p.thought ? '' : p.text || '').join(''));
    if (!text) throw new ApiError(500, 'empty answer');
    return text;
  }
  const j = await call(fetchFn, `${OPENAI_STYLE[provider]}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages: [{ role: 'system', content: SYSTEM }, ...messages] }),
  });
  const text = clean(j.choices?.[0]?.message?.content);
  if (!text) throw new ApiError(500, j.error ? JSON.stringify(j.error) : 'empty answer');
  return text;
}
