import { PROVIDERS, listModels, chat, classifyError } from './providers.js';
import { ask } from './router.js';
import { migrate, upsertMessage, removeConv, groupByDay } from './conversations.js';

const $ = id => document.getElementById(id);
const ORDER = ['groq', 'gemini', 'openrouter'];
const MODEL_TTL = 6 * 60 * 60 * 1000;
const HISTORY_SENT = 12;

// ---- 저장소 (막혀 있으면 메모리로) ----
const mem = {};
const store = {
  get(k, d) { try { const v = localStorage.getItem('fab:' + k); return v ? JSON.parse(v) : d; } catch { return k in mem ? mem[k] : d; } },
  set(k, v) { mem[k] = v; try { localStorage.setItem('fab:' + k, JSON.stringify(v)); } catch {} },
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

const state = {
  settings: store.get('settings', {}),
  convs: store.get('convs', null),
  currentId: store.get('current', null),
  blocked: store.get('blocked', {}),
  models: store.get('models', { at: 0, ranked: {}, errors: {} }),
  usage: store.get('usage', { day: today(), counts: {} }),
  busy: false,
};
for (const p of ORDER) state.settings[p] = { key: '', enabled: true, model: 'auto', ...state.settings[p] };
if (state.usage.day !== today()) state.usage = { day: today(), counts: {} };
if (!Array.isArray(state.convs)) {               // 예전 버전 기록 옮기기
  state.convs = migrate(store.get('history', []), Date.now());
  state.currentId = state.convs[0]?.id || null;
  store.set('history', []);
}
const current = () => state.convs.find(c => c.id === state.currentId);
Object.defineProperty(state, 'history', { get: () => current()?.messages || [] });
function addMessage(msg, id) {
  const r = upsertMessage(state.convs, id, msg, Date.now());
  state.convs = r.convs;
  return r.id;
}

const save = () => {
  for (const k of ['settings', 'convs', 'blocked', 'models', 'usage']) store.set(k, state[k]);
  store.set('current', state.currentId);
};

// ---- 텍스트 렌더링 (항상 이스케이프 후 최소한의 서식만) ----
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function render(text) {
  const parts = String(text).split(/```[\w-]*\n?([\s\S]*?)```/g);
  return parts.map((part, i) => {
    if (i % 2) return `<pre><code>${esc(part.replace(/\n$/, ''))}</code></pre>`;
    return part.split(/\n{2,}/).filter(s => s.trim()).map(para => '<p>' + esc(para)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/^#{1,6}\s*(.+)$/gm, '<b>$1</b>')
      .replace(/\n/g, '<br>') + '</p>').join('');
  }).join('');
}
const shortModel = m => m.replace(/^models\//, '').replace(/:free$/, '');

// ---- 화면 ----
function renderUsage() {
  const c = state.usage.counts;
  const active = ORDER.filter(p => state.settings[p].key);
  $('usage').textContent = active.length
    ? '오늘 사용: ' + active.map(p => `${PROVIDERS[p].label} ${c[p] || 0}회`).join(' · ')
    : '설정에서 무료 API 키를 넣으면 시작할 수 있어요';
}

function renderLog(pendingText) {
  const log = $('log');
  if (!state.history.length && !pendingText) {
    log.innerHTML = `<div class="empty"><h2>간단한 질문은 여기서</h2>
      <p>무료 AI를 차례로 시도해서, 막히면 다음 곳이 대신 답해요.</p>
      <div class="flow"><span>Groq</span><span>Gemini</span><span>OpenRouter</span><span>답변</span></div>
      <p>어려운 작업은 Claude에게 맡기세요.</p></div>`;
    return;
  }
  log.innerHTML = state.history.map((m, i) => {
    if (m.role === 'user') return `<div class="msg user">${render(m.content)}</div>`;
    if (m.role === 'error') return `<div class="msg err">${esc(m.content)}</div>`;
    return `<div class="msg ai">${render(m.content)}
      <div class="meta"><span>${esc(PROVIDERS[m.provider]?.label || m.provider)} · ${esc(shortModel(m.model || ''))}</span>
      <button type="button" data-copy="${i}">복사</button></div></div>`;
  }).join('') + (pendingText ? `<div class="msg ai pending">${esc(pendingText)}</div>` : '');
  log.scrollTop = log.scrollHeight;
}

function modelsFor(p) {
  const r = state.models.ranked[p];
  if (!r) return [];
  return Array.isArray(r) ? r : [...(r.main || []), ...(r.pro || [])];
}

function renderSettings() {
  $('providerCards').innerHTML = ORDER.map(p => {
    const s = state.settings[p], list = modelsFor(p), err = state.models.errors[p];
    const first = list.find(m => !(state.blocked[`${p}|${m}`] > Date.now()));
    let status = '키를 넣으면 모델 목록을 불러와요';
    if (s.key && err) status = err;
    else if (s.key && list.length) status = `자동 선택: ${shortModel(first || list[0])}` + (first ? '' : ' (오늘 한도 소진)') + ` · 후보 ${list.length}개`;
    else if (s.key) status = '모델 목록 확인 중이거나 쓸 수 있는 모델이 없어요';
    const opts = ['<option value="auto">자동 (쓸만한 것 중 효율 좋은 순)</option>',
      ...list.map(m => `<option value="${esc(m)}"${m === s.model ? ' selected' : ''}>${esc(shortModel(m))}</option>`)];
    if (s.model !== 'auto' && !list.includes(s.model)) opts.push(`<option value="${esc(s.model)}" selected>${esc(shortModel(s.model))}</option>`);
    return `<section class="card" data-p="${p}">
      <div class="card-head"><b>${PROVIDERS[p].label}</b>
        <label class="toggle"><input type="checkbox" data-f="enabled"${s.enabled ? ' checked' : ''}> 사용</label></div>
      <label>API 키<input type="password" data-f="key" value="${esc(s.key)}" autocomplete="off" spellcheck="false" placeholder="여기에 붙여넣기"></label>
      <label>모델<select data-f="model">${opts.join('')}</select></label>
      <div class="status${err && s.key ? ' bad' : ''}">${esc(status)} · 오늘 ${state.usage.counts[p] || 0}회</div>
      <a href="${PROVIDERS[p].keyUrl}" target="_blank" rel="noopener">무료 키 받으러 가기 ↗</a>
    </section>`;
  }).join('');
}

// ---- 모델 목록 ----
async function refreshModels(force, only) {
  if (!force && Date.now() - state.models.at < MODEL_TTL && ORDER.every(p => !state.settings[p].key || state.models.ranked[p])) return;
  await Promise.all((only ? [only] : ORDER).map(async p => {
    const s = state.settings[p];
    if (!s.key || !s.enabled) return;
    try {
      state.models.ranked[p] = await listModels(p, s.key);
      delete state.models.errors[p];
    } catch (e) {
      const kind = classifyError(e.status, e.body);
      state.models.errors[p] = kind === 'auth' ? '키가 올바르지 않아요. 다시 확인해 주세요' : '모델 목록을 못 불러왔어요 (잠시 후 다시 시도)';
    }
  }));
  state.models.at = Date.now();
  save();
  if (!$('settings').hidden) renderSettings();
}

// ---- 질문 보내기 ----
async function send(text) {
  if (state.busy || !text.trim()) return;
  state.busy = true; $('send').disabled = true;
  const convId = state.currentId = addMessage({ role: 'user', content: text.trim() }, state.currentId);
  const here = () => state.currentId === convId;
  renderLog('답할 AI를 고르는 중…'); renderSide(); save();
  try {
    await refreshModels(false);
    const messages = state.convs.find(c => c.id === convId).messages.filter(m => m.role === 'user' || m.role === 'assistant').slice(-HISTORY_SENT)
      .map(({ role, content }) => ({ role, content }));
    const r = await ask(messages, {
      ranked: state.models.ranked, settings: state.settings, blocked: state.blocked, now: Date.now,
      chat: (p, k, m, msgs) => chat(p, k, m, msgs),
      classify: e => classifyError(e.status, e.body),
      onTry: it => here() && renderLog(`${PROVIDERS[it.provider].label} · ${shortModel(it.model)} 에게 묻는 중…`),
    });
    state.usage.counts[r.provider] = (state.usage.counts[r.provider] || 0) + 1;
    for (const n of r.notes) state.models.errors[n.provider] = '키가 올바르지 않아요. 다시 확인해 주세요';
    addMessage({ role: 'assistant', content: r.text, provider: r.provider, model: r.model }, convId);
  } catch (e) {
    for (const n of e.notes || []) state.models.errors[n.provider] = '키가 올바르지 않아요. 다시 확인해 주세요';
    const msg = e.code === 'none'
      ? '쓸 수 있는 무료 AI가 없어요. 설정에서 API 키를 하나 이상 넣어주세요.'
      : e.code === 'exhausted'
        ? '지금은 모든 무료 모델이 막혔어요 (한도 소진이나 오류). 잠시 후 다시 시도하거나, 급하면 Claude를 쓰세요.'
        : '알 수 없는 오류가 났어요: ' + (e.message || e);
    addMessage({ role: 'error', content: msg }, convId);
    if (e.code === 'none') openSettings();
  } finally {
    state.busy = false; $('send').disabled = false;
    save(); if (here()) renderLog(); renderSide(); renderUsage();
  }
}

// ---- 대화 목록 ----
function renderSide() {
  const groups = groupByDay(state.convs, Date.now());
  $('convList').innerHTML = groups.length ? groups.map(g => `<div class="conv-group">${g.label}</div>` + g.items.map(c =>
    `<div class="conv${c.id === state.currentId ? ' active' : ''}">
      <button type="button" class="open" data-open="${esc(c.id)}" title="${esc(c.title)}">${esc(c.title)}</button>
      <button type="button" class="del" data-del="${esc(c.id)}" aria-label="삭제: ${esc(c.title)}">삭제</button></div>`).join('')).join('')
    : '<p class="conv-empty">아직 대화가 없어요</p>';
}
function openSide() { $('side').classList.add('open'); $('scrim').hidden = false; }
function closeSide() { $('side').classList.remove('open'); $('scrim').hidden = true; }
function selectConv(id) { state.currentId = id; save(); renderLog(); renderSide(); closeSide(); }

// ---- 설정 창 ----
function openSettings() { renderSettings(); $('settings').hidden = false; }
function closeSettings() { $('settings').hidden = true; renderUsage(); }

{
  $('composer').addEventListener('submit', e => {
    e.preventDefault();
    const t = $('input').value; $('input').value = ''; $('input').style.height = '';
    send(t);
  });
  $('input').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) {
      e.preventDefault(); $('composer').requestSubmit();
    }
  });
  $('input').addEventListener('input', e => { e.target.style.height = ''; e.target.style.height = e.target.scrollHeight + 'px'; });
  $('newChat').addEventListener('click', () => { selectConv(null); $('input').focus(); });
  $('openSide').addEventListener('click', openSide);
  $('closeSide').addEventListener('click', closeSide);
  $('scrim').addEventListener('click', closeSide);
  let pendingDel = null, delTimer = 0;
  $('convList').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.open) return selectConv(b.dataset.open);
    const id = b.dataset.del; if (!id) return;
    if (pendingDel !== id) {                     // 첫 번째 누름: 확인 요청
      renderSide(); pendingDel = id; clearTimeout(delTimer);
      const btn = $('convList').querySelector(`[data-del="${CSS.escape(id)}"]`);
      btn.textContent = '정말 삭제'; btn.classList.add('confirm');
      delTimer = setTimeout(() => { pendingDel = null; renderSide(); }, 3000);
      return;
    }
    pendingDel = null; clearTimeout(delTimer);
    state.convs = removeConv(state.convs, id);
    if (state.currentId === id) state.currentId = null;
    save(); renderLog(); renderSide();
  });
  $('openSettings').addEventListener('click', openSettings);
  $('closeSettings').addEventListener('click', closeSettings);
  $('settings').addEventListener('click', e => { if (e.target === $('settings')) closeSettings(); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('settings').hidden) closeSettings(); else closeSide();
  });
  $('providerCards').addEventListener('change', async e => {
    const card = e.target.closest('[data-p]'); if (!card) return;
    const p = card.dataset.p, f = e.target.dataset.f;
    state.settings[p][f] = f === 'enabled' ? e.target.checked : e.target.value.trim();
    if (f === 'key') { delete state.models.ranked[p]; delete state.models.errors[p]; state.settings[p].model = 'auto'; }
    save();
    if (f === 'key' || f === 'enabled') { renderSettings(); await refreshModels(true, p); }
    renderUsage();
  });
  $('refreshModels').addEventListener('click', async e => { e.target.disabled = true; await refreshModels(true); e.target.disabled = false; renderSettings(); });
  $('clearBlocks').addEventListener('click', () => { state.blocked = {}; save(); renderSettings(); });
  $('log').addEventListener('click', async e => {
    const i = e.target.dataset.copy; if (i === undefined) return;
    try { await navigator.clipboard.writeText(state.history[i].content); e.target.textContent = '복사됨'; }
    catch { e.target.textContent = '복사 안 됨'; }
    setTimeout(() => { e.target.textContent = '복사'; }, 1500);
  });

  // 지난 차단 기록 정리
  const now = Date.now();
  for (const k of Object.keys(state.blocked)) if (state.blocked[k] <= now) delete state.blocked[k];
  save();
  renderUsage(); renderLog(); renderSide();
  if (!ORDER.some(p => state.settings[p].key)) openSettings();
  else refreshModels(false);
}
