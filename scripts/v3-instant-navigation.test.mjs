// 1 Jan 2027. The desktop shell uses the same pages as the browser. A slow answer must not cost another round of requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { mainStatus, statusReads, statuses } from '../app/v3/pages/box-lib.js';
const read = name => readFileSync(new URL('../app/v3/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the native shell skips the splash even when storage is unavailable, while a first web visit keeps it', () => {
  function boot(desktop, blocked = false) {
    const seen = [], storage = { getItem() { if (blocked) throw Error('off'); }, setItem() {} };
    runInNewContext(read('boot.js'), { window: { aqDesktop: desktop ? {} : undefined }, matchMedia: () => ({ matches: false }),
      document: { documentElement: { classList: { add: c => seen.push(c) } } }, localStorage: storage, sessionStorage: storage, setTimeout() {} });
    return seen;
  }
  assert.deepEqual(boot(true), ['desktop']); assert.deepEqual(boot(true, true), ['desktop']); assert.deepEqual(boot(false), ['ld']);
  assert.match(read('aqeelos.css'), /html\.desktop [^{]+\{\s*transition: none !important; animation: none !important;/);
  const app = read('app.js');
  assert.match(app, /const early = window\.aqDesktop && !chatHop;[\s\S]*?swapNow\(\);[\s\S]*?await def\.mod\(\)/);
  assert.match(read('snap.js'), /!globalThis\.aqDesktop && k\.get\('page:' \+ key\)/);
});

test('the frame and cards share requests, each card resolves independently and a paused agent stays paused', async () => {
  const calls = [], slow = Promise.withResolvers();
  const A = { me: {}, agents: ['default', 'away', 'slow'], ui: async () => ({ paused: ['away'] }),
    h: async (path, id = 'default', opt = {}) => {
      assert.equal(path, '/status'); calls.push([id, !!opt.fresh]);
      if (id === 'slow') return slow.promise;
      if (id === 'away') throw Error('stopped');
      return { active_sessions: 2 };
    } };
  const first = mainStatus(A), all = statuses(A), cards = statusReads(A);
  assert.equal((await cards.get('default')).active_sessions, (await first).active_sessions);
  assert.equal((await cards.get('away')).aq_paused, true);
  assert.equal(calls.length, 3);
  slow.resolve({ gateway_running: true });
  assert.equal((await all).slow.gateway_running, true);
  await statuses(A); assert.equal(calls.length, 3);
  await statuses(A, true); assert.equal(calls.filter(([, fresh]) => fresh).length, 3);
  A.me = {}; await statuses(A); assert.equal(calls.length, 9, 'no cached answers from the previous sign-in');
});

test('a pointer and a click share an old chat refresh, and a late answer cannot replace a newer one', async () => {
  const js = read('pages/chat-thread.js');
  let now = 0;
  const { fetchMsgs, keptMsgs } = runInNewContext(js.slice(js.indexOf('const MSGS ='), js.indexOf('// what a waiting chat asks')).replace('export function', 'function') +
    '\n({ fetchMsgs, keptMsgs })', { Date: { now: () => now } });
  const pending = [], A = { h() { const p = Promise.withResolvers(); pending.push(p); return p.promise; } };
  const load = () => fetchMsgs(A, 'demo', 'chat'), cached = () => keptMsgs('demo', 'chat');
  const first = load(); pending[0].resolve('first'); await first;
  now += 40000; const hover = load(); assert.equal(hover, load()); assert.equal(pending.length, 2);
  now += 6000; const newer = load(); pending[2].resolve('new'); await newer;
  pending[1].resolve('late'); await hover; assert.equal(cached(), 'new');
});

test('chat rows appear before the names lookup, and leaving cancels the deferred list refresh', async () => {
  const s = read('pages/chat.js');
  const bits = s.slice(s.indexOf('const loadList = async'), s.indexOf('const tick = setInterval'));
  const names = Promise.withResolvers(), key = 'kirimdev-' + 'b'.repeat(64), L = { rows: [], ask: 0 };
  const A = { me: { id: 'demo' }, isAdmin: () => true, h: async () => ({ sessions: [{ title: 'One', id: 'one' }, { title: key, id: 'two' }] }) };
  const render = runInNewContext(bits + '\nloadList', { A, agent: 'demo', S: { scope: 'chats' }, listOf: () => L, r: { alive: () => true },
    loadNow: async () => true, lastWords: async () => true, kdNames: () => names.promise, AUTO: [], strip: x => x, LAST: new Map(),
    KD: /^kirimdev-/, kept: { set() {} }, drawList() {}, renaming: false, chat: null, sid: null });
  await render(); assert.equal(L.rows[0].title, 'One'); assert.ok(L.rows[1].kd); assert.equal(L.rows[1].kd.name, undefined);
  names.resolve({ demo: { [key]: { name: 'Shop' } } }); await Promise.resolve(); assert.equal(L.rows[1].kd.name, 'Shop');
  assert.match(s, /return late => \{[^}]+clearTimeout\(refreshTimer\); clearTimeout\(restT\);/);
});
