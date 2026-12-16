// 여러 대화를 다루는 순수 함수들
export function titleFrom(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '새 대화';
  return t.length > 30 ? t.slice(0, 30) + '…' : t;
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// 예전 버전의 단일 기록을 대화 하나로 옮김
export function migrate(oldHistory, now) {
  if (!Array.isArray(oldHistory) || !oldHistory.length) return [];
  const first = oldHistory.find(m => m.role === 'user');
  return [{ id: newId(), title: titleFrom(first?.content), created: now, updated: now, messages: oldHistory }];
}

// 대화 id가 없으면 새로 만들고, 메시지를 붙임. 반환 {convs, id}
export function upsertMessage(convs, id, msg, now, makeId = newId) {
  let conv = id && convs.find(c => c.id === id);
  if (!conv) {
    conv = { id: makeId(), title: titleFrom(msg.role === 'user' ? msg.content : ''), created: now, updated: now, messages: [] };
    convs = [conv, ...convs];
  }
  conv.messages.push(msg);
  conv.updated = now;
  return { convs, id: conv.id };
}

export const removeConv = (convs, id) => convs.filter(c => c.id !== id);

const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function groupByDay(convs, now) {
  const today = dayStart(now), yesterday = today - 86400000;
  const groups = [{ label: '오늘', items: [] }, { label: '어제', items: [] }, { label: '이전', items: [] }];
  for (const c of [...convs].sort((a, b) => b.updated - a.updated)) {
    const d = dayStart(c.updated);
    groups[d >= today ? 0 : d >= yesterday ? 1 : 2].items.push(c);
  }
  return groups.filter(g => g.items.length);
}
