// Round 9, lane F (21 Dec 2026 audit: "the page change waits for a frame a background tab never gets; Chat after Channels
// then never draws"). The page change runs swapPage() from app/v3/app.js here against a made-up view transition, so each
// check fails if the fallback is undone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const v3 = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3');
const app = readFileSync(path.join(v3, 'app.js'), 'utf8').replace(/\r\n/g, '\n');

// swapPage and its wait, as they stand in app.js, with a stand-in document whose view transition behaves as told
function load(mode) {
  const from = app.indexOf('const SWAP_WAIT'), fn = app.indexOf('function swapPage', from);
  assert.ok(from >= 0 && fn > from, 'app.js has swapPage and SWAP_WAIT');
  const src = app.slice(from, app.indexOf('\n}\n', fn) + 3);
  const heard = {}, log = [];
  const doc = {
    visibilityState: 'visible', documentElement: { dataset: {} },
    addEventListener: (k, f) => { heard[k] = f; }, removeEventListener: k => { delete heard[k]; },
    startViewTransition(cb) {
      let done, fin;
      const vt = {
        ready: new Promise(() => {}), updateCallbackDone: new Promise(ok => { done = ok; }), finished: new Promise(ok => { fin = ok; }),
        skipTransition() { log.push('skip'); if (mode !== 'never') { cb(); done(); } fin(); },
      };
      vt.run = () => { cb(); done(); fin(); };
      if (mode === 'frame') setTimeout(vt.run, 16);   // a visible tab: the swap comes with the next frame
      doc.vt = vt;
      return vt;
    },
  };
  const swapPage = new Function('document', src + '\nreturn swapPage;')(doc);
  return { swapPage, doc, heard, log };
}
const pageEl = () => ({ innerHTML: '<p>the old page</p>' });

test('a tab that gets no frames still changes page: the old page goes after the wait, the animation is dropped', async () => {
  const { swapPage, log } = load('never'), page = pageEl(), t0 = Date.now();
  let t; const r = await Promise.race([swapPage(page, '', () => true).then(() => 'done'), new Promise(ok => { t = setTimeout(() => ok('stuck'), 2000); })]); clearTimeout(t);
  assert.equal(r, 'done');
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(page.innerHTML, '');
  assert.deepEqual(log, ['skip']);
});

test('the transition answering late never wipes the new page', async () => {
  const { swapPage, doc } = load('never'), page = pageEl();
  await swapPage(page, '', () => true);
  page.innerHTML = '<p>the new page</p>';
  doc.vt.run();
  assert.equal(page.innerHTML, '<p>the new page</p>');
});

test('a visible tab keeps the fade: the swap comes from the transition, nothing is skipped', async () => {
  const { swapPage, log, doc } = load('frame'), page = pageEl();
  await swapPage(page, 'fwd', () => true);
  assert.equal(page.innerHTML, '');
  assert.deepEqual(log, []);
  await new Promise(ok => setTimeout(ok, 0));
  assert.equal(doc.documentElement.dataset.vt, undefined);
});

test('a tab hidden mid-change drops the animation at once', async () => {
  const { swapPage, doc, heard, log } = load('hide'), page = pageEl();
  const p = swapPage(page, '', () => true);
  doc.visibilityState = 'hidden'; heard.visibilitychange();
  await p;
  assert.deepEqual(log, ['skip']);
  assert.equal(page.innerHTML, '');
});

test('render waits on swapPage, and a page change that was overtaken stops there', () => {
  // round 11 (22 Dec 2026) adds swapNow, which drops the old page's layout at the moment it is cleared
  assert.match(app, /if \(soft\) \{ await swapPage\(page, hopDir, \(\) => cur\.n === n, swapNow\); if \(!r\.alive\(\)\) return; \}/);
  assert.doesNotMatch(app, /await vt\.updateCallbackDone/);
});
