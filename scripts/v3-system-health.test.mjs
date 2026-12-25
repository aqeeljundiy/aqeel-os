// The second half of System › Health and the file search in the new version (25 Dec 2026): what each agent sends and uses, the last
// deploy check, code changes, Efficiency, the line of the fixer, files in the folders below. Heavy reads come after the page is drawn.
// All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const store = {}; globalThis.localStorage ??= { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
const src = f => fs.readFileSync(new URL('../app/v3/pages/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const [M, F, H, Fi] = await Promise.all(['health-more', 'fixer-line', 'health', 'files'].map(f => import('../app/v3/pages/' + f + '.js')));
const NAMES = { default: 'Ada', two: 'Grace' }, MB = 1048576, GB = 1073741824, now = Date.now();
const A = { agents: Object.keys(NAMES), agentName: id => NAMES[id] || id, av: id => `<i data-av="${id}"></i>`, can: () => true, isAdmin: () => true, phone: () => false, href: (...p) => '#/' + p.join('/') };
const page = src('health.js');

test('What an agent sends with every message, and what to look at', () => {
  assert.equal(M.sizeSay(null), '');
  assert.match(M.sizeSay({ total: 41200, budget: 20000, over: 21200, level: 'warn' }), /^Sends .+ with every message, .+ over its budget of /);
  const f = M.agentFacts({ agent: 'two', drops: { n: 5, recovered: 3, failed: 2, top: 'overloaded' } }, { limit: 16 * GB, used: 9 * GB, agents: { two: { now: 640 * MB, growing: { from: 300 * MB, to: 640 * MB, days: 5, perDay: 400 * MB } } } }, { agents: { two: { size: { total: 41200, budget: 20000, over: 21200, level: 'warn' }, map: { state: 'failed', on: true } } } });
  assert.equal(f.length, 4); assert.ok(f.every(x => x[1]), 'each of these needs a look');
  assert.match(f[2][0], /grew every day for 5 days.*is full in about 18 days/);
  assert.equal(f[3][0], '5 failed messages this week, 3 answered after trying again by itself. Mostly: the AI model was busy');
});
test('The map card: a proposal has its button, maps can be turned on for everyone, nothing known draws nothing', () => {
  const G = { enabled: { all: false, agents: ['default'] }, agents: { default: { size: { total: 9000, budget: 20000, over: 0, level: 'ok' }, proposal: { saves: 9100, sections: [{ id: 's1', title: 'Prices', bytes: 5200 }] } } } };
  const c = M.usesCard(A, [{ agent: 'default', name: 'Ada' }], { mem: null, graph: G });
  assert.match(c.body, /data-gmove="default"/); assert.match(c.body, /data-gall/); assert.match(c.body, /On for Ada only/); assert.equal(c.look, 0);
  assert.equal(M.usesCard(A, [{ agent: 'two', name: 'Grace' }], { mem: null, graph: null }), null);
});
test('Moving sections asks first and names each one; No changes nothing', async () => {
  const sent = [], graph = { agents: { default: { proposal: { saves: 9100, sections: [{ id: 's1', title: 'Prices', bytes: 5200 }, { id: 's2', title: 'Addresses', bytes: 3900 }] } } } }; let asked, yes = false;
  const B = { ...A, confirm: async o => { asked = o; return yes; }, act: (b, fn) => fn(), ui: async (p, o) => { sent.push([p, o.body]); return { moved: ['s1', 's2'] }; }, toast() {} };
  assert.equal(await M.moveToMap(B, 'default', graph), false); assert.deepEqual(sent, []);
  assert.equal(asked.list.length, 2); assert.match(asked.body, /kept as a backup/);
  yes = true; assert.equal(await M.moveToMap(B, 'default', graph), true);
  assert.deepEqual(sent, [['/health/graph/accept', { agent: 'default', ids: ['s1', 's2'] }]]);
});
test('The last deploy check: passed, or what happened after it failed', () => {
  assert.equal(M.deploySay(null), null);
  assert.deepEqual(M.deploySay({ ok: true, at: now - 7200e3, sha: 'b3f8682f0c11' }).slice(0, 2), ['pos', 'The last deploy check']);
  assert.match(M.deploySay({ ok: true, at: now - 7200e3, sha: 'b3f8682f0c11' })[2], /^Passed 2 h ago, version b3f8682$/);
  assert.match(M.deploySay({ ok: false, at: now, undo: { ok: true } })[2], /The version before it was put back by itself/);
  assert.match(M.deploySay({ ok: false, at: now, undo: { ok: false } })[2], /failed too/);
  assert.match(M.deploySay({ ok: false, at: now })[2], /Nothing was put back/);
});
test('Code changes: a server behind GitHub is not somebody\'s edit', () => {
  assert.ok(M.behind({ kind: 'hand', name: 'behind-main' })); assert.ok(!M.behind({ kind: 'hand', name: 'x.patch' }));
  assert.match(M.changeSay({ kind: 'hand', name: 'x.patch' }), /puts the old files back/);
  assert.match(M.changeSay({ kind: 'drift' }), /or it is lost/);
  assert.equal(M.changeSay({ kind: 'pr', state: 'pr', pr: 'https://x' }), '');
  assert.match(M.changeSay({ kind: 'pr', state: 'error', why: 'GitHub said no.' }), /GitHub said no\. It tries again/);
});
test('Efficiency: shares, the headline, and each agent with its own picture by its id', () => {
  assert.deepEqual([1, .62, .034, .001, 0].map(M.share), ['100%', '62%', '3.4%', 'Under 1%', '0%']);
  const d = { at: now, d7: { total: { runs: 9 }, agents: [{ agent: 'two', name: 'Grace', runs: 6, reuse: 84, share: .62, kinds: [] }, { agent: 'default', name: 'Renamed since', runs: 3, reuse: 90, share: .38, kinds: [] }] }, h24: { agents: [] }, flags: [], biggest: [], accounts: [] };
  assert.equal(M.effTitle(d, 'd7'), 'Grace uses the most, 62%'); assert.equal(M.effTitle(d, 'h24'), 'No model use in 24 hours');
  assert.equal(M.effTitle({ d7: { agents: [{ name: 'Grace', share: 1 }] } }, 'd7'), 'Grace uses all of it');
  const h = M.effHtml(A, d, 'd7'); assert.match(h, /data-av="two"/); assert.match(h, /data-av="default"/);
});
test('Heavy reads: never with the first load, never on a timer, Efficiency only when its tab is opened', () => {
  const first = page.slice(page.indexOf('Promise.all'), page.indexOf(']);', page.indexOf('Promise.all')));
  for (const p of ['/health/graph', '/health/memory', '/live-test', '/health/efficiency']) { assert.ok(page.includes(`'${p}'`), p + ' is read'); assert.ok(!first.includes(p), p + ' waits until the page is drawn'); }
  assert.doesNotMatch(page + src('health-more.js'), /setInterval/);
});
test('The fixer: what it waits for, and the four lists of its line', () => {
  assert.equal(F.whyWaits({ line: [] }), '');
  assert.match(F.whyWaits({ paused: { by: 'Kim', at: now } }), /^Paused by Kim at \d\d:\d\d\. Nothing new starts/);
  assert.match(F.whyWaits({ line: [{ why: 'line' }], cap: { used: 20, cap: 20, resetAt: now + 6e4 } }), /^All 20 fix runs of today are used/);
  assert.equal(F.whyWaits({ line: [{ why: 'proof' }], cap: { used: 20, cap: 20, resetAt: now } }), '', 'proof runs do not wait for tomorrow');
  const is = { fixer: { now: { id: 'n' }, line: [{ id: 'a' }], skipped: [{ id: 'b' }], stuck: [{ id: 'c' }] }, items: [{ id: 'n', state: 'fixing' }, { id: 'a', state: 'queued' }, { id: 'd', state: 'stopped' }, { id: 'e', state: 'fixed' }, { id: 'f', state: 'needs_human' }] };
  const L = F.lineLists(is); assert.deepEqual([L.line, L.skipped, L.stuck, L.other].map(l => l.map(i => i.id).join()), ['a', 'b', 'c', 'd']); assert.equal(F.lineCount(is), 4);
});
test('A member sees the fixer on their own agents, what waits for them first', () => {
  const t = H.mineLine({ agentName: 'Ada', stateText: 'Waits for you', needsYou: true, need: 'Sign in again', updated: now - 7200e3 });
  assert.match(t, /Sign in again/); assert.match(t, /Ada, Waits for you, 2 h ago/);
});
test('File search: the folders below, never the folder itself, with one kind of slash', () => {
  assert.deepEqual(Fi.below(null), { list: [], more: false });
  const x = Fi.below({ more: true, results: [{ rel: '.', path: '/w/a' }, { rel: 'notes\\plan.md', path: '/w\\notes\\plan.md', dir: false }] });
  assert.deepEqual([x.more, x.list.length, x.list[0].rel, x.list[0].path], [true, 1, 'notes/plan.md', '/w/notes/plan.md']);
  assert.match(src('files.js'), /'\/files\/search'/);
});
