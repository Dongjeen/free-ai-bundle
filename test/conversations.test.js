import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleFrom, migrate, upsertMessage, removeConv, groupByDay } from '../site/conversations.js';

test('titleFrom trims whitespace and cuts long text', () => {
  assert.equal(titleFrom('  파스타 면\n몇 분 삶아?  '), '파스타 면 몇 분 삶아?');
  assert.equal(titleFrom('가'.repeat(40)), '가'.repeat(30) + '…');
  assert.equal(titleFrom('   '), '새 대화');
});

test('migrate turns old single history into one conversation', () => {
  const old = [{ role: 'user', content: '환율 알려줘' }, { role: 'assistant', content: '...' }];
  const convs = migrate(old, 1000);
  assert.equal(convs.length, 1);
  assert.equal(convs[0].title, '환율 알려줘');
  assert.deepEqual(convs[0].messages, old);
  assert.equal(convs[0].updated, 1000);
  assert.deepEqual(migrate([], 1), []);
  assert.deepEqual(migrate(null, 1), []);
});

test('upsertMessage creates a conversation on first message, then appends', () => {
  let convs = [];
  let r = upsertMessage(convs, null, { role: 'user', content: '첫 질문' }, 10, () => 'c1');
  assert.equal(r.id, 'c1');
  assert.equal(r.convs[0].title, '첫 질문');
  r = upsertMessage(r.convs, 'c1', { role: 'assistant', content: '답' }, 20);
  assert.equal(r.convs[0].messages.length, 2);
  assert.equal(r.convs[0].updated, 20);
  assert.equal(r.convs[0].created, 10);
});

test('removeConv drops the conversation', () => {
  const convs = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(removeConv(convs, 'a').map(c => c.id), ['b']);
});

test('groupByDay: newest first, 오늘/어제/이전', () => {
  const now = new Date(2026, 11, 16, 15).getTime();
  const at = (d, h) => new Date(2026, 11, d, h).getTime();
  const groups = groupByDay([
    { id: 'old', updated: at(10, 9) }, { id: 'y', updated: at(15, 23) },
    { id: 't1', updated: at(16, 1) }, { id: 't2', updated: at(16, 14) },
  ], now);
  assert.deepEqual(groups.map(g => [g.label, g.items.map(c => c.id)]), [
    ['오늘', ['t2', 't1']], ['어제', ['y']], ['이전', ['old']],
  ]);
});
