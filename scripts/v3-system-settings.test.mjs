// Settings, backups and names in the new version (25 Dec 2026): the currency of the whole install, the anonymous usage choice, what a
// backup needs before it is prepared, names and explanations of abilities. All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const store = {}; globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const load = f => import('../app/v3/pages/' + f + '.js');
const [Lib, S, U, B, K] = await Promise.all(['system-lib', 'settings', 'usage-counts', 'box-backups', 'abilities-kit'].map(load));
const NAMES = { default: 'Ada', two: 'Grace' };
const base = { agents: Object.keys(NAMES), agentName: id => NAMES[id] || id, av: id => `<i data-av="${id}"></i>`, act: async (b, fn, ok) => { const v = await fn(); if (ok) said.push(ok); return v; } }; const said = [];

test('Money follows the switch on Usage, then the person, then the install; other codes show in dollars', () => {
  const as = (own, person) => { if (own) store['aq3-cur'] = own; else delete store['aq3-cur']; globalThis.AQ = person ? { currency: person } : undefined; return Lib.cur(); };
  assert.deepEqual([as(null, null), as(null, 'USD'), as(null, 'IDR'), as('IDR', 'USD'), as('USD', 'IDR'), as(null, 'EUR')], ['IDR', 'USD', 'IDR', 'IDR', 'USD', 'USD']);
  delete store['aq3-cur']; delete globalThis.AQ;
  assert.deepEqual([S.moneyWord(), S.moneyWord('IDR'), S.moneyWord('USD'), S.moneyWord('EUR')], ['Rupiah', 'Rupiah', 'US dollars', 'EUR, shown in US dollars']);
});
test('The install\'s currency reaches people who never picked one, and only them', () => {
  const f = src('frame.js'), d = f.slice(f.indexOf('function defaultCurrency('), f.indexOf('\n}', f.indexOf('function defaultCurrency(')));
  assert.match(d, /localStorage\.setItem\('aq3-cur-default', c\); if \(localStorage\.getItem\('hui-currency'\)\) return;/);
  assert.match(f, /prefs\['hui-currency'\]\) A\.currency = prefs\['hui-currency'\];\n\s*else A\.ui\('\/defaults'\)/);
  assert.match(src('pages/settings.js'), /A\.ui\('\/defaults', \{ method: 'POST', body: \{ currency: v \} \}\)/);
});
test('Anonymous usage: each answer in words, and a policy of the organisation cannot be changed', () => {
  const c = (enabled, send) => ({ decided: true, enabled, send });
  assert.deepEqual([U.choiceOf(null), U.choiceOf({ decided: false, enabled: true }), U.choiceOf(c(true, true)), U.choiceOf(c(true, false)), U.choiceOf(c(false, false))], ['', '', 'send', 'local', 'off']);
  assert.match(U.countSay({}), /^Not chosen yet, so nothing is sent$/); assert.match(U.countSay({ managed: true }), /cannot be changed here/); assert.match(U.countSay({ reask: true }), /^Please choose again/);
  assert.match(U.countSay({ _err: Error('The engine is not reachable') }), /did not load\. The engine is not reachable\./);
  const card = U.countsCard(base, { default: c(true, true), two: { managed: true } });
  assert.match(card, /data-av="default"/); assert.match(card, /Never what you or an agent write/);
  assert.equal((card.match(/ disabled/g) || []).length, 1);
});
test('Anonymous usage: a pick saves for that agent only', async () => {
  const sent = []; const A = { ...base, h: async (p, ag, o) => { sent.push([p, ag, o.method, o.body]); return { decided: true, ...o.body }; } }; let got;
  const m = U.countMenu(A, { two: {} }, 'two', (a, v) => { got = [a, v.enabled, v.send]; });
  assert.deepEqual(m.map(x => x.label), ['Share the counts', 'Keep on this box', 'No thanks']);
  await m[1].run(); assert.deepEqual(sent, [['/shared-metrics/consent', 'two', 'PUT', { enabled: true, send: false }]]); assert.deepEqual(got, ['two', true, false]);
});
test('Anonymous usage is read when its group opens, never with the page and never as a pop-up', () => {
  const s = src('pages/settings.js'), first = s.slice(s.indexOf('const load = async'), s.indexOf('const fields ='));
  assert.doesNotMatch(first, /readCounts/); assert.match(s, /cat === 'counts' && !U\) asking \|\|= readCounts\(A\)/);
  assert.doesNotMatch(src('frame.js') + src('app.js'), /shared-metrics/);
});
test('A backup says what it takes before anyone says yes, and why it cannot start', () => {
  const x = { local: false, size: 9.1e9, secs: 1300, measured: true, tmpNeed: 36e9, tmpFree: 120e9, memFree: 9e9, memNeed: 2e9, ok: true };
  assert.match(B.takes(x), /^It downloads 8\.5 GB from Google Drive .*about 22 minutes at the speed of the last time\. It needs 33\.5 GB of free space, and there is 111\.8 GB\. It needs 1\.9 GB of free memory/);
  assert.match(B.takes({ ...x, local: true, memFree: null }), /^It unpacks 8\.5 GB on the box .*about 22 minutes\. It needs 33\.5 GB of free space, and there is 111\.8 GB\. Nothing on the box changes/);
  assert.deepEqual([60, 1300, 7200, 9000].map(B.lasts), ['about a minute', 'about 22 minutes', 'about 2 hours', 'about 2.5 hours']);
  assert.match(B.lacks({ ...x, tmpFree: 9e9 }), /^The box is short on space: it needs 33\.5 GB free, and there is 8\.4 GB\.$/);
  assert.match(B.lacks({ ...x, memFree: 1e9 }), /^The box is short on memory right now/);
  assert.equal(B.lacks({ ...x, why: 'The backup is gone' }), 'The backup is gone.');
  const s = src('pages/box-backups.js'); assert.ok(s.indexOf("'/backups/estimate'") > 0 && s.indexOf("'/backups/estimate'") < s.indexOf("'/backups/prepare', { body"), 'the question comes before the work');
});

test('Explanations: a person\'s own words win, a known one is not asked again, and a slow or failed answer never holds the list', async () => {
  const asked = [], A = answer => ({ ui: async (p, o) => { if (p === '/labels') return { labels: { 'skill:mine': { name: 'My check', description: '' } } }; asked.push(o.body); return answer(); } });
  const ok = A(() => ({ items: { mine: { title: 'Page checker', summary: 'Reads one page' }, a: { title: 'Brief writer', summary: 'Writes the brief' } }, pending: true }));
  await K.loadNames(ok); await K.explain(ok, 'skill', [{ id: 'mine', name: 'mine' }, { id: 'a', name: 'a', desc: 'x'.repeat(900) }, { id: 'b', name: 'b' }, { id: '' }]);
  assert.deepEqual(K.labelOf('skill', 'mine'), { name: 'My check', description: 'Reads one page' }); assert.equal(K.friendly('a', 'skill'), 'Brief writer'); assert.equal(K.labelOf('skill', 'b'), null);
  assert.deepEqual([asked[0].kind, asked[0].items.map(i => i.id), asked[0].items[1].desc.length], ['skill', ['mine', 'a', 'b'], 600]);
  await K.explain(A(() => { throw Error('down'); }), 'skill', [{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }]); assert.deepEqual(asked[1].items.map(i => i.id), ['b']);
  const t0 = Date.now(); await K.explain(A(() => new Promise(() => {})), 'skill', [{ id: 'c', name: 'c' }], 20); assert.ok(Date.now() - t0 < 500);
});
