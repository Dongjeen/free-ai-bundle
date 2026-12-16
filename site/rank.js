// 모델 목록을 받아 "쓸만한 것 중 효율 좋은 순"으로 정렬하는 순수 함수들
const WEAK = /(^|[-_/.])(lite|mini|nano|tiny|small)([-_/.:]|$)/i;
const NOT_CHAT = /whisper|guard|tts|embed|image|imagen|veo|audio|live|robotics|computer-use|aqa|transcribe|speech|playai|orpheus|compound|safeguard|rerank|vision-only/i;
const MIN_SIZE = 30;

export function paramSize(id) {
  const s = id.toLowerCase();
  const moe = s.match(/(\d+(?:\.\d+)?)b-(\d+)e(?![a-z])/);
  if (moe) return Number(moe[1]) * Number(moe[2]);
  const all = [...s.matchAll(/(?<![a-z])(\d+(?:\.\d+)?)b(?![a-z])/g)].map(m => Number(m[1]));
  return all.length ? Math.max(...all) : null;
}

export function isExcluded(id) {
  if (WEAK.test(id) || NOT_CHAT.test(id)) return true;
  const size = paramSize(id);
  return size !== null && size < MIN_SIZE;
}

const isMoE = id => /(\d+b-\d+e|-a\d+b|gpt-oss|moe)/i.test(id);

// 크기 아는 것 먼저(큰 것 우선), 모르는 것 뒤로
function bySize(a, b) {
  const sa = paramSize(a), sb = paramSize(b);
  if ((sa === null) !== (sb === null)) return sa === null ? 1 : -1;
  return (sb ?? 0) - (sa ?? 0);
}

export function rankGroq(models) {
  return models
    .filter(m => m.active !== false && !isExcluded(m.id))
    .map(m => m.id)
    .sort((a, b) => (isMoE(b) - isMoE(a)) || bySize(a, b));
}

export function rankGemini(models) {
  const ok = models.filter(m =>
    /^models\/gemini/.test(m.name) &&
    (m.supportedGenerationMethods || []).includes('generateContent') &&
    !isExcluded(m.name.slice(7)));
  const ver = n => n.includes('latest') ? 999 : Number((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  const unstable = n => /preview|exp/.test(n) ? 1 : 0;
  const sort = list => list.map(m => m.name).sort((a, b) => (ver(b) - ver(a)) || (unstable(a) - unstable(b)) || a.localeCompare(b));
  const isPro = m => /pro|ultra/.test(m.name);
  return { main: sort(ok.filter(m => !isPro(m))), pro: sort(ok.filter(isPro)) };
}

export function rankOpenRouter(models) {
  return models
    .filter(m => m.id.endsWith(':free') &&
      (m.architecture?.output_modalities || ['text']).includes('text') &&
      !isExcluded(m.id.replace(/:free$/, '')))
    .sort((a, b) => {
      const ua = paramSize(a.id) === null, ub = paramSize(b.id) === null;
      if (ua !== ub) return ua ? 1 : -1;
      return (b.created || 0) - (a.created || 0);
    })
    .map(m => m.id);
}
