import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = file => readFileSync(new URL('../app/v3/' + file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const frame = source('frame.js');
const cut = (start, end) => frame.slice(frame.indexOf(start), frame.indexOf(end, frame.indexOf(start)));
function harness() {
  const timers = new Set(), reads = [], bell = { loaded: false }, document = { hidden: false };
  const A = { me: { id: 1 }, profiles: [{ name: 'demo' }], isAdmin: () => true,
    h: async path => { reads.push(path); return { profiles: [] }; }, ui: async () => null };
  const context = { A, bell, document, setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); },
    fetch: async () => ({ json: async () => ({}) }), build: () => '', paintTools() {}, paintBanner() {}, paintAccount() {} };
  const pieces = [cut('let sameFrame =', '// --------'), cut('async function loadBell()', 'const ms ='),
    'let seenBuild, bans;', cut('async function checkBanners(', '// the task board'), 'function start() {',
    cut('  const current = beginFrame()', '  noBoard = false;'), cut("  poll('banners'", "  poll('board'"), '}',
    '({ beginFrame, start, poll, loadBell })'];
  const api = runInNewContext(pieces.join('\n'), context);
  const tick = () => { const [run] = timers; timers.delete(run); return run(); };
  return { A, timers, reads, bell, document, tick, context, ...api };
}

test('a stale poll cannot overwrite the next sign-in or start another timer', async () => {
  const h = harness(), old = Promise.withResolvers();
  h.A.ui = () => old.promise;
  h.beginFrame(); h.poll('bell', h.loadBell, 100);
  const first = h.tick();
  h.A.me = { id: 1 }; h.beginFrame(); h.poll('bell', h.loadBell, 100);
  old.resolve({ items: [{ id: 42 }] }); await first;
  assert.equal(h.timers.size, 1);
  assert.equal(h.bell.loaded, false);
  h.A.me = null; await h.tick();
  assert.equal(h.timers.size, 0);
});

test('the first banner uses startup profiles and the next check refreshes them', async () => {
  const h = harness();
  h.start(); await h.tick(); assert.deepEqual(h.reads, []);
  h.A.me = { ...h.A.me, name: 'Edited profile' };
  await h.tick(); assert.deepEqual(h.reads, ['/profiles']);
  h.A.profiles = []; h.start(); await h.tick();
  assert.deepEqual(h.reads, ['/profiles', '/profiles']);
});

test('only the background poll keeps running when hidden', async () => {
  const h = harness(), seen = [];
  h.beginFrame(); h.document.hidden = true;
  h.poll('bell', async () => seen.push('bell'), 100);
  h.poll('code', async () => seen.push('code'), 100, 50, true);
  await h.tick(); await h.tick();
  assert.deepEqual(seen, ['code']);
  assert.equal(h.timers.size, 2);
});

test('switching currency reuses the ledger and never restarts a pending date change', () => {
  const js = source('pages/usage.js'), callbacks = [], seen = [];
  const el = { addEventListener: (_, fn) => callbacks.push(fn) };
  let currency = 'USD';
  const click = (seg, v) => {
    const container = { dataset: { seg }, querySelectorAll: () => [] };
    const button = { dataset: { v }, closest: () => container };
    callbacks[0]({ target: { closest: s => s === '#u-re' ? null : button } });
  };
  const ctx = {
    el, localStorage: { setItem() {} }, days: 7, ready: true, cur: () => currency, setCur: c => { currency = c; },
    draw() { seen.push(currency); }, load() { seen.push('load'); ctx.ready = false; }
  };
  runInNewContext(js.slice(js.indexOf('  const bh = el;'), js.indexOf('  // the part of the person')), ctx);
  click('cur', 'IDR'); click('cur', 'IDR'); click('days', '7'); click('days', '30');
  assert.deepEqual(seen, ['IDR', 'load']);
  click('cur', 'USD'); assert.equal(currency, 'USD');
  assert.deepEqual(seen, ['IDR', 'load']);
});

test('a member sees a build change after two checks without making admin reads', async () => {
  const h = harness(), seen = [];
  h.A.isAdmin = () => false;
  h.A.ui = path => { throw new Error(path); };
  Object.assign(h.context, { build: () => 'running', READY: {}, fetch: async path => {
    seen.push(path); return { json: async () => ({ build: 'next' }) };
  } });
  const banner = () => runInNewContext('bans[0]?.key', h.context);
  h.start(); await h.tick(); assert.equal(banner(), undefined);
  await h.tick(); assert.equal(banner(), 'build-next');
  assert.deepEqual(seen, ['/healthz', '/healthz']);
  assert.deepEqual(h.reads, []);
});
