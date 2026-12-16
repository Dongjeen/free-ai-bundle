// 대기열 만들기 + 실패 시 자동 전환
const PER_PROVIDER = 3;
const MAX_TRIES = 9;

export function nextMidnight(now) {
  const d = new Date(now); d.setHours(24, 0, 0, 0); return d.getTime();
}

// ranked: {groq:[...], gemini:{main,pro}, openrouter:[...]}
// settings: {groq:{key,enabled,model}, ...}  model: 'auto' | 모델 id
// blocked: {'provider|model': untilMs}
export function buildQueue(ranked, settings, blocked, now) {
  const on = p => settings[p]?.enabled !== false && settings[p]?.key;
  const pick = (p, list) => {
    if (!on(p)) return [];
    const manual = settings[p].model;
    const ids = manual && manual !== 'auto' ? [manual] : (list || []);
    return ids.filter(m => !(blocked[`${p}|${m}`] > now)).slice(0, PER_PROVIDER).map(model => ({ provider: p, model }));
  };
  const manualGemini = settings.gemini?.model && settings.gemini.model !== 'auto';
  return [
    ...pick('groq', ranked.groq),
    ...pick('gemini', ranked.gemini?.main),
    ...pick('openrouter', ranked.openrouter),
    ...(manualGemini ? [] : pick('gemini', ranked.gemini?.pro)),
  ];
}

// deps: {ranked, settings, blocked, now(), chat(provider,key,model,messages), classify(err), onTry(item)}
// 반환 {text, provider, model, notes}; 모두 실패하면 Error(code: 'none' | 'exhausted')
export async function ask(messages, deps) {
  const { settings, blocked } = deps;
  const queue = buildQueue(deps.ranked, settings, blocked, deps.now());
  const authFailed = new Set();
  const notes = [];
  if (!queue.length) throw Object.assign(new Error('none'), { code: 'none', notes });
  let tries = 0;
  for (const item of queue) {
    if (authFailed.has(item.provider) || tries >= MAX_TRIES) continue;
    tries++;
    deps.onTry?.(item);
    try {
      const text = await deps.chat(item.provider, settings[item.provider].key, item.model, messages);
      return { text, ...item, notes };
    } catch (err) {
      const kind = deps.classify(err);
      const k = `${item.provider}|${item.model}`;
      const now = deps.now();
      if (kind === 'auth') { authFailed.add(item.provider); notes.push({ provider: item.provider, kind }); }
      else if (kind === 'day' || kind === 'model') blocked[k] = nextMidnight(now);
      else if (kind === 'minute') blocked[k] = now + 2 * 60 * 1000;
    }
  }
  throw Object.assign(new Error('exhausted'), { code: 'exhausted', notes });
}
