// The new version of Chat and the frame around it (23 Dec 2026): the one search, the bell's questions, and the rule that
// Enter alone never restarts the agents.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.window ??= globalThis; globalThis.location ??= { hash: '' };
const box = new Map(); globalThis.localStorage ??= { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: k => box.delete(k) };
const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8');
const { searcher, matches, mark, around, snip } = await import('../app/v3/pages/chat-search.js');
const { needWords, choiceOf, askedIn, accountWords } = await import('../app/v3/pages/chat-bell.js');

// a person with these pages open to them; every request is written down
function person({ pages = [], admin = false, agents = ['one'], edits = agents, data = {} } = {}) {
  const asked = [], get = async p => { asked.push(p); if (data[p] instanceof Error) throw data[p]; return data[p] ?? {}; };
  return { asked, me: { id: 'p1' }, agents, curAgent: () => agents[0], isAdmin: () => admin, can: k => pages.includes(k), mayEdit: a => edits.includes(a), agentName: a => a[0].toUpperCase() + a.slice(1), av: () => '', href: (...x) => '#/' + x.filter(Boolean).join('/'), ui: get, h: (p, a) => get(p + '@' + a), needsNow: () => ({}) };
}
const all = async (A, q) => (await Promise.all(searcher(A).find(q))).flatMap(x => x.hits.map(h => ({ g: x.g, ...h })));

test('search asks only the places whose page the person may open', async () => {
  const A = person({ pages: ['chat'] }); await all(A, 'invoice');
  assert.deepEqual([...new Set(A.asked)].sort(), ['/sessions/search@one', '/sessions@one']);
  const none = person({ pages: [] }); await all(none, 'invoice');
  assert.deepEqual(none.asked, []);
});

test('people, teams and settings are asked for only when those pages are open', async () => {
  const A = person({ pages: ['chat', 'channels/channels', 'automations/schedules'] }); const l = await all(A, 'summary');
  assert.ok(!A.asked.some(p => /people|teams|kanban|mcp|skills/.test(p)));
  assert.ok(!l.some(x => x.g === 'Settings'));
  const B = person({ pages: ['system/people', 'system/settings'], admin: true, data: { '/people': { owner: { name: 'Sari' }, users: [{ name: 'Dodi', email: 'dodi@example.com' }] } } });
  assert.deepEqual((await all(B, 'dodi')).map(x => [x.g, x.label, x.href]), [['People', 'Dodi', '#/system/people']]);
});

test('an agent that is not theirs never shows, also when a list still holds it', async () => {
  const data = { '/channels': { channels: [{ agent: 'one', id: 'telegram', state: 'connected' }, { agent: 'two', id: 'telegram', state: 'connected' }] }, '/cron/jobs@default': { jobs: [{ id: 'a', profile: 'one', name: 'Telegram digest' }, { id: 'b', profile: 'two', name: 'Telegram secrets' }] }, '/pairing@one': { pending: [{ user_name: 'Wati', platform: 'telegram' }] }, '/pairing@two': { pending: [{ user_name: 'Joko', platform: 'telegram' }] } };
  const A = person({ pages: ['channels/channels', 'automations/schedules'], data }), l = await all(A, 'telegram');
  assert.deepEqual(l.map(x => x.label), ['One on Telegram', 'Telegram digest', 'Wati']);
  // people who wait are for who may change the agent
  const B = person({ pages: ['channels/channels'], edits: [], data }); assert.ok(!(await all(B, 'telegram')).some(x => x.label === 'Wati.')); assert.ok(!B.asked.some(p => p.startsWith('/pairing')));
});

test('a place that fails is said, and does not hide the others', async () => {
  const A = person({ pages: ['channels/channels', 'automations/schedules'], data: { '/channels': Object.assign(new Error('no'), { status: 500 }), '/cron/jobs@default': { jobs: [{ id: 'a', profile: 'one', name: 'Stock count' }] } } });
  const r = await Promise.all(searcher(A).find('stock'));
  assert.ok(r.some(x => x.g === 'Channels' && x.failed)); assert.equal(r.find(x => x.g === 'Schedules').hits.length, 1);
});

test('what you typed is bold, and text from data stays text', () => {
  assert.equal(mark('A <b>refund</b> & more', 'refund'), 'A &lt;b&gt;<b>refund</b>&lt;/b&gt; &amp; more');
  assert.equal(mark('50% (off)', '('), '50% <b>(</b>off)');
  assert.ok(matches('weekly stock', 'The stock', 'comes weekly')); assert.ok(!matches('weekly zebra', 'weekly'));
  assert.equal(snip('ram bridge stopped. >>>Restart<<< it and che'), '... bridge stopped. Restart it and ...');
  assert.equal(snip('A store asks for a >>>refund<<<.'), 'A store asks for a refund.');
  assert.match(around('one two three four five six seven '.repeat(9) + 'needle and more words after it', 'needle', 40), /^\.\.\. .*needle/);
});

test('Enter alone never restarts the agents or signs out', () => {
  const a = src('app.js');
  for (const l of ['Restart agents', 'Sign out', 'Sign out everywhere']) assert.match(a, new RegExp(`label: '${l}'[^}]*last: 1`), l + ' is never chosen by itself');
  assert.match(a, /if \(at < 0\) at = shown\.findIndex\(x => !x\.last\);/);
  assert.match(a, /shown = \(q \? \[\.\.\.base\.filter\(has\), \.\.\.places, \.\.\.extra, \.\.\.COMMANDS\.filter\(c => c\.last && has\(c\)\)\]/);
  assert.match(a, /\.\.\.\(adm \? \[\{ g: 'Commands', label: 'Restart agents'/, 'and only an admin finds it');
});

test('the bell says yes with the smallest yes, and No only when the engine takes one', () => {
  assert.deepEqual(choiceOf({ choices: ['always', 'session', 'once', 'deny'] }), { yes: 'once', no: true });
  assert.deepEqual(choiceOf({ choices: ['session', 'always'] }), { yes: 'session', no: false });
  assert.deepEqual(choiceOf(null), { yes: 'once', no: true });
  assert.equal(askedIn({ req: { description: 'It clears a folder' }, chat: 'Clean up.' }), 'It clears a folder. Asked in Clean up.');
});

test('the bell names what is wrong in plain words', () => {
  const w = needWords({ kind: 'report', agent: 'one', missing: 'the shop login expired', ask: 'Sign in again' }, () => 'Stock Bot');
  assert.equal(w.title, 'The shop login has expired'); assert.equal(w.text, 'Stock Bot is blocked. Sign in again.');
  assert.match(needWords({ kind: 'invite', invite: { name: 'Wati' }, ask: 'x' }).title, /^Wati’s invite link has expired$/);
  assert.match(accountWords({ key: 'claude:main', name: 'Main account' }).title, /signed out$/);
});

test('a chat keeps its own model, and the words you typed go along to another agent', () => {
  const c = src('pages/chat-composer.js'), p = src('pages/chat.js');
  assert.match(c, /Model for this chat/); assert.match(c, /Use for every new chat/);
  assert.match(p, /const pick = a => \{\n      if \(a === agent\) return;\n      if \(!sid\) A\.carryDraft\(agent, a\);/);
});
