import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paramSize, isExcluded, rankGroq, rankGemini, rankOpenRouter } from '../site/rank.js';

test('paramSize reads sizes, experts and unknown', () => {
  assert.equal(paramSize('llama-3.3-70b-versatile'), 70);
  assert.equal(paramSize('openai/gpt-oss-120b'), 120);
  assert.equal(paramSize('llama3-70b-8192'), 70);
  assert.equal(paramSize('meta-llama/llama-4-maverick-17b-128e-instruct'), 17 * 128);
  assert.equal(paramSize('qwen/qwen3-235b-a22b:free'), 235);
  assert.equal(paramSize('moonshotai/kimi-k2-instruct'), null);
});

test('isExcluded drops weak and non-chat models', () => {
  for (const id of ['gemini-2.5-flash-lite', 'gpt-4o-mini', 'x-nano', 'tiny-llm', 'mistral-small-3', 'llama-3.1-8b-instant', 'whisper-large-v3', 'llama-guard-4-12b', 'gemini-2.5-flash-image', 'gemini-tts', 'text-embedding-004', 'openai/gpt-oss-20b'])
    assert.equal(isExcluded(id), true, id);
  for (const id of ['openai/gpt-oss-120b', 'qwen/qwen3-32b', 'moonshotai/kimi-k2-instruct', 'gemini-3-flash'])
    assert.equal(isExcluded(id), false, id);
});

test('rankGroq: MoE first, then bigger, unknown size last, inactive dropped', () => {
  const ids = rankGroq([
    { id: 'llama-3.3-70b-versatile', active: true },
    { id: 'openai/gpt-oss-120b', active: true },
    { id: 'llama-3.1-8b-instant', active: true },
    { id: 'moonshotai/kimi-k2-instruct', active: true },
    { id: 'qwen/qwen3-32b', active: true },
    { id: 'old-90b', active: false },
    { id: 'groq/compound', active: true },
  ]);
  assert.deepEqual(ids, ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'qwen/qwen3-32b', 'moonshotai/kimi-k2-instruct']);
});

test('rankGemini: splits pro, newest version first, latest alias first, stable before preview', () => {
  const g = (name, m = ['generateContent']) => ({ name: 'models/' + name, supportedGenerationMethods: m });
  const r = rankGemini([
    g('gemini-2.5-flash'), g('gemini-3-flash-preview'), g('gemini-3-flash'), g('gemini-flash-latest'),
    g('gemini-3-pro-preview'), g('gemini-2.5-pro'), g('gemini-2.5-flash-lite'),
    g('text-embedding-004', ['embedContent']), g('gemma-3-27b-it'), g('gemini-2.5-flash-preview-tts'),
  ]);
  assert.deepEqual(r.main, ['models/gemini-flash-latest', 'models/gemini-3-flash', 'models/gemini-3-flash-preview', 'models/gemini-2.5-flash']);
  assert.deepEqual(r.pro, ['models/gemini-3-pro-preview', 'models/gemini-2.5-pro']);
});

test('rankOpenRouter: only :free text models, known size first, newest first', () => {
  const m = (id, created, out = ['text']) => ({ id, created, architecture: { output_modalities: out } });
  const ids = rankOpenRouter([
    m('a/big-70b:free', 100), m('b/newer-120b:free', 200), m('c/paid-400b', 300),
    m('d/small-7b:free', 400), m('e/mystery:free', 500), m('f/img-90b:free', 600, ['image']),
  ]);
  assert.deepEqual(ids, ['b/newer-120b:free', 'a/big-70b:free', 'e/mystery:free']);
});
