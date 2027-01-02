import test from 'node:test';
import assert from 'node:assert/strict';
import {
  followUp, historyHtml, includesSession, listHref, locationText, mayStartPrivate, pinKey,
  searchRow, sessionRow, shortTitle, sourceType, unreadCount,
} from '../app/v3/pages/chat-conversations.js';
import { allowedModel, messageMode, supportedEffort } from '../app/v3/pages/chat-composer.js';
import { row as menuRow } from '../app/v3/pages/chat-ui.js';
import { toItems } from '../app/v3/pages/chat-thread.js';

const href = (...p) => '#/' + p.join('/');
const members = [
  { id: 'a', route: 'one', message_count: 3, active: true },
  { id: 'b', route: 'two', message_count: 7, active: true },
  { id: 'c', route: 'one', message_count: 9, boundary: 'Reset' },
];
const row = {
  ...members[0], agent: 'north', conversation: 'location', routeCount: 2, members,
  name: 'Harbour / Planning', source: 'telegram', external: true,
  listInfo: { context: 'Telegram / Topic · 2' }, originalTitle: 'Harbour',
};
const history = {
  ...row, routes: [
    { route: 'one', label: 'Morgan <img>', sessions: [members[0], members[2]] },
    { route: 'two', label: 'Jo', sessions: [members[1]] },
  ],
};

test('a grouped row opens the sender chooser and keeps exact session read markers', () => {
  assert.equal(listHref({ href }, row), '#/chat/north/a/history');
  assert.equal(listHref({ href }, { ...row, routeCount: 1 }), '#/chat/north/a');
  assert.equal(includesSession(row, 'b'), true);
  assert.equal(includesSession(row, 'x'), false);
  assert.equal(sessionRow(row, 'b').route, 'two');
  const seen = { 'north|a': 1, 'north|b': 5, 'south|c': 2 };
  assert.equal(unreadCount(row, seen), 4);
  assert.equal(unreadCount(row, { ...seen, 'north|a': 3 }), 2);
  assert.equal(pinKey(row), pinKey(sessionRow(row, 'c')));
  assert.notEqual(pinKey(row), pinKey({ ...row, conversation: 'other' }));
  assert.notEqual(pinKey(row), pinKey({ ...row, agent: 'south' }));
});

test('short source labels preserve ordinals, accessible names and searchable original titles', () => {
  assert.equal(sourceType(locationText(row), true, row.name), 'Topic · 2');
  assert.equal(sourceType(locationText(row), false, row.name), 'Telegram / Topic · 2');
  assert.equal(sourceType('Telegram / Group', true, 'Telegram group'), '');
  assert.equal(sourceType('Telegram / Group · 2', true, 'Telegram group'), 'No. 2');
  assert.equal(searchRow(row, 'Mine', 'harbour'), true);
  assert.equal(searchRow(row, 'Mine', 'telegram'), true);
  assert.match(shortTitle('The whole harbour planning room / Weekly', 18), /… \/ Weekly$/);
});

test('history is navigation only and does not imply a reset across sender routes', () => {
  const html = historyHtml({ href }, row.agent, history, id => id === 'b' ? 'Needs you' : '');
  for (const m of members) assert.ok(html.includes('#/chat/north/' + m.id + '"'));
  assert.match(html, /Morgan &lt;img&gt;/);
  assert.match(html, /Needs you/);
  assert.equal(html.match(/Reset/g)?.length, 1);
  assert.doesNotMatch(html, /<button|reset command|<img>/);
  const one = { ...history, routes: [history.routes[0]] };
  assert.match(historyHtml({ href }, row.agent, one, () => ''), /reset command/);
  for (const change of [{ person: 'Jo' }, { route: 'two' }, { external: false }, { source: 'slack' }]) {
    assert.doesNotMatch(historyHtml({ href }, row.agent, { ...one, ...change }, () => ''), /reset command/);
  }
});

function fixture(record) {
  const calls = [], destinations = [], drafts = [];
  const A = {
    me: { id: 'reader' }, href, go: p => destinations.push(p),
    async ui(path, opts) {
      calls.push([path, opts]);
      if (record instanceof Error) throw record;
      return record;
    },
  };
  const ask = () => followUp(A, row, d => drafts.push(d), () => true);
  return { A, calls, destinations, drafts, ask };
}

test('opening a private draft reads only and reuses only an authorized follow-up', async () => {
  const fresh = fixture(history);
  await fresh.ask();
  assert.deepEqual(fresh.calls, [['/chat/history', { q: { agent: 'north', sid: 'a' } }]]);
  assert.deepEqual(fresh.drafts, [{ id: 'a', title: row.name + ' · Morgan <img>', private: true, route: 'one', conversation: 'location' }]);
  const linked = fixture({ ...history, privateSid: 'linked' });
  await linked.ask();
  assert.deepEqual(linked.destinations, ['#/chat/north/linked']);
  assert.equal(linked.drafts.length, 0);
  assert.ok(await mayStartPrivate(fresh.A, 'north', fresh.drafts[0]));
  assert.equal(await mayStartPrivate(linked.A, 'north', fresh.drafts[0]), false);
});

test('private follow-ups stop on access loss, route mismatch, account change or stale navigation', async () => {
  for (const change of [{ person: 'Jo' }, { route: 'two' }, { routes: [] }, { conversation: 'other' }, { external: false }]) {
    const f = fixture({ ...history, privateSid: 'linked', ...change });
    await assert.rejects(f.ask());
    assert.deepEqual([f.destinations, f.drafts], [[], []]);
    assert.equal(await mayStartPrivate(fixture({ ...history, ...change }).A, 'north', row), false);
  }
  const denied = fixture(Object.assign(Error('Denied'), { status: 403 }));
  await assert.rejects(denied.ask(), { status: 403 });
  const stale = fixture({ ...history, privateSid: 'linked' });
  const request = stale.ask();
  stale.A.me = { id: 'another' };
  await request;
  await followUp(stale.A, row, assert.fail, () => false);
  assert.deepEqual([stale.destinations, stale.drafts], [[], []]);
});

test('models are selected by provider and id and use supported reasoning levels', () => {
  const first = { provider: 'red', id: 'small', current: true, efforts: ['low', 'high'] };
  const models = [first, { provider: 'blue', id: 'small', out: true }];
  assert.equal(allowedModel(models, null), first);
  assert.equal(allowedModel(models, { provider: 'red', model: 'small' }), first);
  assert.equal(allowedModel(models, { provider: 'blue', model: 'small' }), null);
  assert.equal(allowedModel(models, { provider: 'red', model: 'old' }), null);
  assert.equal(allowedModel(null, null), null);
  assert.equal(supportedEffort(first, 'medium'), 'low');
  assert.equal(supportedEffort(first, 'high'), 'high');
  assert.equal(supportedEffort({ ...first, defaultEffort: 'high' }, 'max'), 'high');
});

test('steering cannot discard files, images or selected tools', () => {
  assert.equal(messageMode(false, 'steer', [{}], []), null);
  assert.equal(messageMode(true, 'steer', [], []), 'steer');
  assert.equal(messageMode(true, 'steer', [{ url: 'picture' }], []), 'queue');
  assert.equal(messageMode(true, 'steer', [{ path: 'file' }], []), 'queue');
  assert.equal(messageMode(true, 'steer', [], [{}]), 'queue');
});

test('T3 request text remains readable without its setup instructions', () => {
  const start = '<t3_code_instructions>setup</t3_code_instructions>';
  const items = toItems([start + '<user_request>Plan a trip</user_request>', start, 'Plain text'].map(content => ({ role: 'user', content })));
  assert.deepEqual(items.map(i => i.text), ['Plan a trip', 'T3 Code request', 'Plain text']);
});

test('short menu labels preserve the full action name, index and escaped text', () => {
  const item = menuRow({ label: 'Attach "file" or picture', compact: 'Add <file>', note: 'Up to 5' }, 3);
  assert.match(item, /title="Attach &quot;file&quot; or picture"/);
  assert.match(item, /<span>Add &lt;file&gt;<\/span>/);
  assert.match(item, /data-i="3"/);
  assert.match(item, /Up to 5/);
  assert.doesNotMatch(menuRow({ label: 'Tools' }, 0), /title=/);
});
