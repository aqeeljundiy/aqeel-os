// The aqeelOS app loads a new version by itself (28 Dec 2026): its window only hides when closed, so it showed a page five updates old.
// It may never cost anybody words, a file, an answer or an open window, and never reload for ever.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { T, mayLoad, step, codeSays, startFresh } from '../app/v3/fresh.js';

const src = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const quiet = { typed: false, open: false, sending: false, answering: false, hidden: true, away: T.away, still: T.away, code: null };

test('it loads when the window has been away, or untouched, long enough', () => {
  assert.equal(mayLoad(quiet), true);
  assert.equal(mayLoad({ ...quiet, away: T.away - 1 }), false);
  assert.equal(mayLoad({ ...quiet, hidden: false, away: 0, still: T.still - 1 }), false, 'somebody was here a moment ago');
  assert.equal(mayLoad({ ...quiet, hidden: false, away: 0, still: T.still }), true);
});
test('never over typed words, an open window, something on its way or an answer', () => {
  for (const k of ['typed', 'open', 'sending', 'answering']) assert.equal(mayLoad({ ...quiet, [k]: true }), false, k);
});
test('with Code on the screen only when Code says nothing waits there', () => {
  const code = { quiet: true, still: T.still, ago: 0 };
  assert.equal(mayLoad({ ...quiet, code }), true);
  assert.equal(mayLoad({ ...quiet, code: { ...code, quiet: false } }), false, 'words in its box, or an older Code that does not say');
  assert.equal(mayLoad({ ...quiet, code: { ...code, ago: T.code + 1 } }), false, 'its last word is old');
  assert.equal(mayLoad({ ...quiet, hidden: false, still: T.still, code: { ...code, still: 1000 } }), false, 'the hands are in Code, which this page cannot see');
});
test('a build counts on the second check in a row, and is loaded once', () => {
  let s = step('', 'a', 'b', ''); assert.deepEqual([s.ready, s.load], [false, false], 'a go-live may still be put back');
  s = step(s.seen, 'a', 'b', ''); assert.deepEqual([s.ready, s.load], [true, true]);
  assert.deepEqual(step('b', 'a', 'b', 'b'), { seen: 'b', ready: true, load: false }, 'the page kept the old build after a reload: the banner, not a loop');
  assert.equal(step('b', 'a', 'c', '').ready, false, 'yet another build starts the count again');
  assert.deepEqual(step('b', 'a', 'a', ''), { seen: '', ready: false, load: false });
  assert.equal(step('b', 'b', 'a', 'b').seen, 'a', 'a version that was put back is followed too');
});

// the whole of it on a clock: a window, a server and time that are all made up
function world({ app = true, hidden = false } = {}) {
  const on = {}, listen = (k, f) => (on[k] ||= []).push(f), mem = {}, w = { build: 'a', box: 'a', now: 1e6, reloads: 0, banner: '', stop: false, sending: 0, timers: [] };
  w.doc = { hidden, activeElement: null, addEventListener: listen, querySelector: q => (w.stop && q === '.cx-send.stop' || w.shows && q.split(', ').includes(w.shows) ? {} : null), querySelectorAll: () => [], documentElement: { classList: { contains: () => false } } };
  w.win = { aqDesktop: app ? {} : undefined, addEventListener: listen, sessionStorage: { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } }, location: { reload: () => { w.reloads++; w.build = w.keepsOld ? w.build : w.box; } } };
  w.fire = (k, e = {}) => (on[k] || []).forEach(f => f(e));
  const real = { now: Date.now, st: globalThis.setTimeout, f: globalThis.fetch };
  Date.now = () => w.now; globalThis.setTimeout = (f, ms) => { w.timers.push([w.now + ms, f]); return 0; };
  globalThis.fetch = async () => { if (w.box === null) throw new Error('down'); return { ok: true, json: async () => ({ build: w.box }) }; };
  w.back = () => { Date.now = real.now; globalThis.setTimeout = real.st; globalThis.fetch = real.f; codeSays(null); };
  w.pass = async min => { const end = w.now + min * 60e3; for (;;) { w.timers.sort((a, b) => a[0] - b[0]); if (!w.timers.length || w.timers[0][0] > end) break; const [at, f] = w.timers.shift(); w.now = at; f(); for (let i = 0; i < 12; i++) await null; } w.now = end; };
  startFresh({ build: () => w.build, sending: () => w.sending, watching: () => null, onReady: b => { w.banner = b; }, doc: w.doc, win: w.win });
  return w;
}
const run = (name, opt, fn) => test(name, async () => { const w = world(opt); try { await fn(w); } finally { w.back(); } });

run('a window that is away loads the new version, once', {}, async w => {
  w.doc.hidden = true; w.fire('visibilitychange'); await w.pass(60); assert.equal(w.reloads, 0, 'nothing new, nothing done');
  w.box = 'b'; await w.pass(5); assert.equal(w.reloads, 1); assert.equal(w.build, 'b'); await w.pass(600); assert.equal(w.reloads, 1);
});
run('typed words keep the page as it is, with the banner, until they are gone', {}, async w => {
  const t = { isConnected: true, value: 'half a sentence', type: 'textarea', matches: () => true };
  w.fire('input', { target: t }); w.box = 'b'; w.doc.hidden = true; w.fire('visibilitychange'); await w.pass(300);
  assert.equal(w.reloads, 0); assert.equal(w.banner, 'b'); t.value = ''; await w.pass(3); assert.equal(w.reloads, 1);
});
run('hands on the page, a running answer and a sending file each hold it back', {}, async w => {
  w.box = 'b'; for (let i = 0; i < 30; i++) { w.fire('pointermove'); await w.pass(5); } assert.equal(w.reloads, 0);
  w.stop = true; await w.pass(60); assert.equal(w.reloads, 0); w.stop = false; w.sending = 1; await w.pass(60); assert.equal(w.reloads, 0); w.sending = 0; await w.pass(3); assert.equal(w.reloads, 1);
});
run('the server console, a waiting file and a recording keep the page as it is', {}, async w => {
  w.box = 'b'; w.doc.hidden = true; w.fire('visibilitychange');
  for (const s of ['.bx-con', '.cx-att', '[data-dt]', '.dialog', '.pop']) { w.shows = s; await w.pass(60); assert.equal(w.reloads, 0, s); }
  w.shows = ''; await w.pass(3); assert.equal(w.reloads, 1);
});
run('the app hears the same answer before it restarts for a new version of itself', {}, async w => {
  assert.equal(w.win.aqQuiet(), false, 'somebody was here a moment ago'); w.doc.hidden = true; w.fire('visibilitychange'); await w.pass(6); assert.equal(w.win.aqQuiet(), true);
  const t = { isConnected: true, value: 'half a sentence', type: 'textarea', matches: () => true }; w.fire('input', { target: t }); assert.equal(w.win.aqQuiet(), false); t.value = ''; assert.equal(w.win.aqQuiet(), true);
});
run('a changed switch holds it back for an hour, not for ever', {}, async w => {
  w.fire('input', { target: { isConnected: true, type: 'select-one', value: 'week', matches: () => true } }); w.box = 'b'; w.doc.hidden = true; w.fire('visibilitychange');
  await w.pass(55); assert.equal(w.reloads, 0); await w.pass(8); assert.equal(w.reloads, 1);
});
run('a page that keeps the old build after the reload is not loaded again and again', {}, async w => { w.keepsOld = true; w.box = 'b'; await w.pass(600); assert.equal(w.reloads, 1); assert.equal(w.banner, 'b'); });
run('a box that does not answer changes nothing', {}, async w => { w.box = null; await w.pass(600); assert.equal(w.reloads, 0); assert.equal(w.banner, ''); });
run('a browser tab never reloads itself', { app: false }, async w => { w.box = 'b'; await w.pass(600); assert.equal(w.reloads, 0); });
run('Code on the screen: not before Code itself says it is quiet', {}, async w => {
  w.box = 'b'; w.doc.hidden = true; w.fire('visibilitychange'); codeSays({}); await w.pass(60); assert.equal(w.reloads, 0);
  for (let i = 0; i < 6; i++) { codeSays({ quiet: true, still: 0 }); await w.pass(1); } assert.equal(w.reloads, 1);
});

test('it is wired: the frame starts it, sends are counted, Code answers, and the app has a new number', () => {
  assert.match(src('app/v3/frame.js'), /startFresh\(\{ build, sending: \(\) => A\.sending, watching: \(\) => scrOpen\(\), onReady: newVersion \}\)/);
  assert.match(src('app/v3/app.js'), /if \(sends\) A\.sending\+\+;\n {2}try \{ r = await fetch\(path, init\); \} finally \{ if \(sends\) A\.sending--; \}/);
  const c = src('app/v3/pages/code.js');
  // The old embedded editor could show a different person's projects. Its controls
  // now live in the page and the hidden /link frame must never take its place.
  assert.doesNotMatch(c, /<iframe|embed=aqeelos|oldApp\(/);
  assert.match(c, /chat = openThread\(A, r, host/);
  assert.match(src('app/v3/pages/code-api.js'), /src: APP \+ '\/link'/);
  assert.match(src('app/v3/fresh.js'), /textarea/);
  assert.match(c, /chat\?\.leave\(\); codeSays\(null\);/);
  assert.match(src('code/studio.js'), /post\(\{type:'pong',quiet:quiet\(\),still:Date\.now\(\)-touched\}\)/);
  const p = JSON.parse(src('code/desktop/package.json')), l = JSON.parse(src('code/desktop/package-lock.json'));
  assert.equal(l.version, p.version); assert.equal(l.packages[''].version, p.version);
});
