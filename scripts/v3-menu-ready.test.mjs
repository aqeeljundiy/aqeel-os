// 1 Jan 2027. Cold desktop startup and changes to the numbers in an already open menu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { refreshBadges } from '../app/v3/nav.js';
const src = readFileSync(new URL('../app/v3/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the desktop menu starts after permissions and before profile data, restricted pages are filtered even on the rail', () => {
  const start = src.slice(src.indexOf('async function start()'));
  assert.match(start, /await A\.api\('\/ui\/me'\)[\s\S]+showApp\(true\); drawTabs\(\); openMenu\(\);[\s\S]+await Promise\.all/);
  assert.match(src, /if \(opening\) return openMenu\(\);/);
  assert.match(src, /A\.popover\(a, \[\{ head: r\.sec\.label \}, \.\.\.r\.sec\.pages\.filter\(p => A\.can/);
  assert.doesNotMatch(src, /^import .*from '\.\/(frame|signin)\.js'/m);
});

test('badge changes preserve the row, label, focus target and other counts', () => {
  const old = { textContent: '1', remove() { this.removed = true; } };
  const row = { dataset: { k: 'box' }, querySelector: () => old };
  const nav = { querySelectorAll: () => [row, { dataset: { k: 'other' } }] }, tabs = { querySelectorAll: () => [] };
  refreshBadges(nav, tabs, 'box', { n: 3, hot: true }, [], 0);
  assert.equal(old.textContent, 3); assert.equal(old.className, 'count hot'); assert.equal(row.dataset.count, 3);
  refreshBadges(nav, tabs, 'box', null, [], 0);
  assert.equal(old.removed, true); assert.equal(row.dataset.count, undefined);
});

test('only the same in-flight schedule read can be shared, and a mutation, refresh, failure or account switch separates it', async () => {
  const calls = [], A = { me: {}, warm: { api() { const d = Promise.withResolvers(); calls.push(d); return d.promise; } } };
  runInNewContext(src.slice(src.indexOf('let jobsRead;'), src.indexOf('\n{\n  let t = 0;', src.indexOf('let jobsRead;'))), { A });
  const load = () => A.api('/hapi/cron/jobs?profile=all', { q: { profile: 'all' } });
  const a = load(); assert.equal(load(), a);
  assert.notEqual(A.api('/hapi/cron/jobs?profile=all', { fresh: true }), a);
  A.api('/write', { body: {} }); const b = load(); assert.notEqual(b, a);
  calls[0].resolve([]); await a; assert.equal(load(), b);
  A.me = {}; const c = load(); assert.notEqual(c, b);
  calls.at(-1).reject(new Error('offline')); await assert.rejects(c); assert.notEqual(load(), c);
});

test('counts are scoped to a signed-in account and its current access', () => {
  const A = {}, me = { id: 'demo', admin: false, agents: { sample: 'edit' } };
  const sessionStorage = { getItem: () => JSON.stringify({ scope: JSON.stringify([me.id, false, me.agents, null]), values: { box: { n: 3 }, bad: { n: 'x' } } }) };
  const restore = runInNewContext(src.slice(src.indexOf('const countScope ='), src.indexOf('A.setCount =')) + '\nrestoreCounts', { A, sessionStorage });
  restore(me); assert.equal(A.counts.box.n, 3); assert.equal(A.counts.bad, undefined);
  restore({ ...me, id: 'another' }); assert.deepEqual(Object.keys(A.counts), []);
  restore({ ...me, agents: {} }); assert.deepEqual(Object.keys(A.counts), []);
});

test('the server preloads form modules for visitors and frame plus chat for sessions, in either order', async () => {
  const { v3For, visitorPage } = await import('../app/v2-page.mjs');
  for (const signedIn of [false, true, false]) {
    const html = await (signedIn ? v3For : visitorPage)('/', 'sample');
    const files = [...html.matchAll(/rel="modulepreload" href="\/app\/v3\/_b\/sample\/([^"]+)"/g)].map(m => m[1]);
    assert.ok(files.includes('app.js')); assert.equal(files.length, new Set(files).size);
    assert.equal(files.includes('signin.js'), !signedIn);
    for (const f of ['frame.js', 'pages/chat.js', 'pages/chat-thread.js']) assert.equal(files.includes(f), signedIn);
  }
});
