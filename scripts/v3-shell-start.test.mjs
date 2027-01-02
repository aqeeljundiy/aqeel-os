// Cold launch with stalled requests. The app never needs a real session, network or Electron here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { refreshBadges } from '../app/v3/nav.js';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const src = read('app/v3/app.js'), desktop = read('code/desktop/main.cjs');
const next = () => new Promise(resolve => setImmediate(resolve));

function boot() {
  const me = Promise.withResolvers(), ids = Promise.withResolvers(), profiles = Promise.withResolvers(), frameRead = Promise.withResolvers();
  const log = [], nodes = {}, $ = selector => nodes[selector] ||= { dataset: {} };
  const A = { api: () => me.promise, ui: () => ids.promise, h: () => profiles.promise, paintMe() {}, crumb() {}, can: k => k !== 'private' };
  const location = { hash: 'chat' }, render = () => log.push('render ' + location.hash);
  const code = src.slice(src.indexOf('let opening ='), src.indexOf('async function render()')) +
    src.slice(src.indexOf('async function start()')).replace("import('./frame.js')", 'frameRead.promise');
  const result = runInNewContext(code, { A, $, location, frameRead, navigator: {}, cur: {}, window: {}, framed: false,
    localStorage: { getItem: () => '1', setItem() {} }, backToLive: () => false, forget(explicit) { assert.equal(explicit, false); }, ownDrafts() {}, restoreCounts() {}, noAgent() {},
    route: () => ({ key: location.hash, sec: { label: location.hash, mod: async () => log.push('import ' + location.hash) } }),
    desktopStyle() {}, placeTabPill() {}, closeSheets() {}, drawNav() {}, render, failHtml: () => 'error',
    drawSignin: () => log.push('signin'), showApp: on => log.push(on ? 'visible' : 'hidden'), drawTabs: () => log.push('tabs'),
    loader: { reveal: () => log.push('reveal'), step() {}, done() {} } });
  const finish = async () => {
    ids.resolve({}); profiles.resolve(null); frameRead.resolve({ initFrame() {}, startFrame: () => log.push('counts') }); await result;
  };
  return { me, result, A, $, log, location, finish };
}

test('the web menu opens at the rights check while identities, profiles and frame are stalled', async () => {
  const { me, log, $, location, finish } = boot();
  await next(); assert.deepEqual(log, []);
  me.resolve({ id: 'demo', admin: true }); await next();
  assert.deepEqual(log, ['visible', 'tabs', 'import chat', 'reveal']);
  assert.equal($('#account').disabled, true); assert.equal($('#page').dataset.destination, 'chat');
  location.hash = 'settings'; await finish();
  assert.equal($('#account').disabled, false);
  assert.deepEqual(log.slice(4), ['counts', 'render settings'], 'no second tab rebuild, only the current route renders');
});

test('denied or malformed account checks never expose the menu, and abandoned startup cannot render', async () => {
  for (const value of [null, {}, { id: 'demo' }, '<html>', { status: 401 }]) {
    const b = boot();
    if (value?.status) b.me.reject(value); else b.me.resolve(value);
    await b.result; assert.deepEqual(b.log, value?.status ? ['hidden', 'signin'] : ['hidden']);
  }
  const b = boot(); b.location.hash = 'private'; b.me.resolve({ id: 'demo', admin: false }); await next();
  assert.equal(b.$('#page').dataset.destination, undefined);
  b.A.me = null; await b.finish(); assert.deepEqual(b.log, ['visible', 'tabs', 'reveal']);
});

test('the web splash leaves immediately and a queued animation cannot restart it', () => {
  const frames = [], classes = new Set(['ld']), el = { isConnected: true, querySelector: () => ({}), querySelectorAll: () => [], remove() { this.isConnected = false; } };
  const loader = runInNewContext(src.slice(src.indexOf('const loader ='), src.indexOf('// ---------- the fade')) + '\nloader', {
    document: { documentElement: { classList: { contains: c => classes.has(c), remove: (...names) => names.forEach(c => classes.delete(c)) } } },
    $: () => el, mark() {}, performance, setInterval() {}, clearInterval() {}, setTimeout() {}, requestAnimationFrame: f => frames.push(f) });
  loader.reveal(); assert.equal(classes.size, 0); assert.equal(el.isConnected, false);
  frames.shift()(performance.now()); assert.equal(frames.length, 0);
});

test('web counts patch the existing sidebar and phone badges without rebuilding the menu', () => {
  const A = { me: { id: 'demo' }, counts: {} };
  const button = key => ({ dataset: { k: key }, badge: { textContent: '1' }, querySelector() { return this.badge; } });
  const link = button('box'), more = button(''); more.id = 'more';
  const $ = id => ({ querySelectorAll: () => [id === '#nav' ? link : more] });
  runInNewContext(src.slice(src.indexOf('A.setCount ='), src.indexOf('A.setPageCount =')), {
    A, $, window: {}, cur: { r: {} }, refreshBadges, TABS: () => [], moreN: () => A.counts.box.n });
  A.setCount('box', 5, true);
  assert.equal(link.badge.textContent, 5); assert.equal(more.badge.textContent, 5);
});

test('a saved desktop address overlaps Code startup with the remote window, first-time setup stays serial', async () => {
  for (const HOME_URL of ['', 'https://demo.invalid']) {
    const log = [], page = Promise.withResolvers(), engine = Promise.withResolvers();
    const ready = runInNewContext(desktop.slice(desktop.indexOf('app.whenReady().then('), desktop.indexOf('const showWin=')), {
      HOME_URL, app: { whenReady: () => Promise.resolve() }, TEST: true, DEV: false, makeTray() {},
      ctl: { listen(p, h, fn) { log.push('control'); fn(); }, address: () => ({ port: 1 }) },
      open() { log.push('window'); return page.promise; }, startCode() { log.push('engine'); return engine.promise; },
      attach() { log.push('attach'); } });
    await next();
    if (!HOME_URL) { assert.deepEqual(log, ['control', 'window']); page.resolve(); await next(); }
    assert.deepEqual(log, ['control', 'window', 'engine']);
    engine.resolve(); await next(); assert.deepEqual(log, ['control', 'window', 'engine', 'attach']);
    page.resolve(); await ready;
  }
});
