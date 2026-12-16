import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQueue, ask, nextMidnight } from '../site/router.js';
import { classifyError, chat, listModels, ApiError } from '../site/providers.js';

const ranked = { groq: ['g1', 'g2'], gemini: { main: ['f1'], pro: ['p1'] }, openrouter: ['o1'] };
const all = { groq: { key: 'k' }, gemini: { key: 'k' }, openrouter: { key: 'k' } };
const NOW = new Date(2026, 11, 16, 10).getTime();

test('buildQueue order: groq, gemini main, openrouter, gemini pro', () => {
  assert.deepEqual(buildQueue(ranked, all, {}, NOW).map(i => i.model), ['g1', 'g2', 'f1', 'o1', 'p1']);
});
test('buildQueue skips missing keys, disabled, blocked; honours manual model', () => {
  const s = { groq: { key: 'k', model: 'g2' }, gemini: { key: 'k', enabled: false }, openrouter: { key: '' } };
  assert.deepEqual(buildQueue(ranked, s, { 'groq|g2': NOW + 1 }, NOW), []);
  assert.deepEqual(buildQueue(ranked, s, { 'groq|g2': NOW - 1 }, NOW).map(i => i.model), ['g2']);
});

const err = (status, body = '') => new ApiError(status, body);
const deps = (behaviour, blocked = {}) => ({
  ranked, settings: all, blocked, now: () => NOW,
  classify: e => classifyError(e.status, e.body),
  chat: async (p, k, m) => { const b = behaviour[m]; if (b instanceof Error) throw b; return b ?? `answer from ${m}`; },
});

test('ask falls back and blocks daily-exhausted model until midnight', async () => {
  const blocked = {};
  const r = await ask([{ role: 'user', content: 'hi' }], deps({ g1: err(429, 'tokens per day exceeded') }, blocked));
  assert.equal(r.model, 'g2');
  assert.equal(blocked['groq|g1'], nextMidnight(NOW));
});
test('ask: per-minute 429 blocks for 2 minutes', async () => {
  const blocked = {};
  await ask([], deps({ g1: err(429, 'rate limit reached, try again in 3s') }, blocked));
  assert.equal(blocked['groq|g1'], NOW + 120000);
});
test('ask: 401 skips whole provider and reports it', async () => {
  const r = await ask([], deps({ g1: err(401, 'Invalid API Key') }));
  assert.equal(r.model, 'f1');
  assert.deepEqual(r.notes, [{ provider: 'groq', kind: 'auth' }]);
});
test('ask: everything fails -> exhausted; no keys -> none', async () => {
  const e = err(429, 'quota exceeded, limit: 0');
  await assert.rejects(ask([], deps({ g1: e, g2: e, f1: e, o1: e, p1: e })), { code: 'exhausted' });
  await assert.rejects(ask([], { ...deps({}), settings: {} }), { code: 'none' });
});

test('classifyError', () => {
  assert.equal(classifyError(401), 'auth');
  assert.equal(classifyError(400, 'API key not valid'), 'auth');
  assert.equal(classifyError(429, 'Quota exceeded ... limit: 0'), 'day');
  assert.equal(classifyError(429, 'slow down'), 'minute');
  assert.equal(classifyError(404), 'model');
  assert.equal(classifyError(0, 'network'), 'other');
  assert.equal(classifyError(503), 'other');
});

const fakeFetch = (status, json) => async (url, opts) => { fakeFetch.last = { url, opts }; return { ok: status < 400, status, text: async () => JSON.stringify(json) }; };

test('chat: gemini request shape and answer parsing', async () => {
  const f = fakeFetch(200, { candidates: [{ content: { parts: [{ text: '생각', thought: true }, { text: '안녕' }] } }] });
  const t = await chat('gemini', 'KEY', 'models/gemini-3-flash', [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }], f);
  assert.equal(t, '안녕');
  assert.match(fakeFetch.last.url, /models\/gemini-3-flash:generateContent\?key=KEY$/);
  assert.deepEqual(JSON.parse(fakeFetch.last.opts.body).contents.map(c => c.role), ['user', 'model']);
});
test('chat: openai-style strips <think>, sends bearer only to provider', async () => {
  const f = fakeFetch(200, { choices: [{ message: { content: '<think>hmm</think>\n답' } }] });
  assert.equal(await chat('groq', 'KEY', 'm', [], f), '답');
  assert.equal(fakeFetch.last.url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(fakeFetch.last.opts.headers.Authorization, 'Bearer KEY');
});
test('chat: HTTP error becomes ApiError with body', async () => {
  await assert.rejects(chat('openrouter', 'K', 'm', [], fakeFetch(429, { error: 'daily' })), e => e.status === 429 && /daily/.test(e.body));
});
test('listModels ranks provider output', async () => {
  assert.deepEqual(await listModels('groq', 'K', fakeFetch(200, { data: [{ id: 'openai/gpt-oss-120b' }, { id: 'llama-3.1-8b-instant' }] })), ['openai/gpt-oss-120b']);
});
