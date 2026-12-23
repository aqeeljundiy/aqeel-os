// Usage opens without waiting for the count of chats (owner, 23 Dec 2026: after an update the page took 20 s and more,
// because the server reads every chat again and the whole page waited for that one number). app/v3/pages/usage.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../app/v3/pages/usage.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const load = src.slice(src.indexOf('  const load = async () => {'), src.indexOf('  const draw = () => {'));

// the page's own load, run with stand-in answers that arrive when the test says so
const run = () => {
  const open = [], drawn = [], row = { small: '', body: '' };
  const A = { ui: (p, o = {}) => new Promise((ok, no) => open.push({ k: p + (o.q?.agent ? ' ' + o.q.agent : ''), days: o.q?.days, ok, no })), h: async () => [], fail: () => 'failed' };
  const el = { innerHTML: '', querySelector: q => (q === '#u-talk' ? { querySelector: x => (x === 'summary small' ? { set innerHTML(v) { row.small = v; } } : { set innerHTML(v) { row.body = v; } }) } : null) };
  const page = new Function('A', 'el', 'r', 'esc', 'loadRate', 'loading', 'drawn', `let days = 7, L, P, U, S, M, J = [], top = [], per = {}, turn = 0, talk = null;
    const draw = () => { drawn.push({ days: L.d, counted: U !== undefined }); talk = () => ['chats ' + U?.n, 'body ' + U?.n]; };\n${load}\nreturn { load, pick: d => { days = d; } };`)(A, el, { alive: () => true }, String, async () => 1, () => {}, drawn);
  const answer = async (test, v) => { for (const x of open.filter(test)) x.ok(v?.(x)); await new Promise(s => setTimeout(s, 5)); };
  return { ...page, open, drawn, row, answer };
};
const ledger = x => x.k !== '/usage', value = x => ({ d: x.days, agent: [] });

test('the page draws while the chats are still being counted, and the row fills in when the count comes', async () => {
  const p = run(); p.load(); await p.answer(ledger, value);
  assert.deepEqual(p.drawn, [{ days: 7, counted: false }]);
  assert.equal(p.row.small, '');
  await p.answer(x => x.k === '/usage', () => ({ n: 41 }));
  assert.deepEqual(p.row, { small: 'chats 41', body: 'body 41' });
  assert.equal(p.drawn.length, 1, 'only the row changes, the page is not drawn again');
});

test('a slow answer for the days picked before never lands on the days picked after', async () => {
  const p = run(); p.load(); p.pick(30); p.load();
  await p.answer(x => ledger(x) && [30, 60].includes(x.days) || x.k === '/usage/savings' || x.days === 1, value);
  await p.answer(() => true, x => (x.k === '/usage' ? { n: x.days } : value(x)));
  assert.deepEqual(p.drawn.map(x => x.days), [30]);
  assert.equal(p.row.small || 'chats 30', 'chats 30');
});

test('a count that failed leaves the page as it is, without the Chats row', () => {
  assert.match(src, /U === undefined \? \['Chats', 'Still counting\.'\] : chats == null \? null : \['Chats', n0\(chats\)\]/);
  assert.match(load, /A\.ui\('\/usage', \{ q: \{ days \} \}\)\.catch\(\(\) => null\)/);
});
