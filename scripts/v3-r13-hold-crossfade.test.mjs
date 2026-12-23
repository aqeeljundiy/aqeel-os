// round 13 (owner, 22 Dec 2026): the fade between pages "is kind of buggy", and the loading line "crosses the sidebar".
// The old page faded out to a blank page, then the new one faded in a second time, inside a browser page transition drawn
// over the sidebar. Now: the old page holds still until the new one is ready (at most 300 ms), then one crossfade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = f => readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('a page change holds the old page instead of the browser page transition; only the phone chat push slides', () => {
  const app = read('app.js');
  assert.match(app, /const soft = calm && hopDir && document\.startViewTransition;/);
  assert.match(app, /const held = calm && !chatHop && !full\(prev\) && !full\(r\) \? holdPage\(page\) : null;/);
  assert.match(app, /pageStart\(A, location\.hash \|\| '#\/', page, def\.label, held\);/);
});

// 23 Dec 2026 (owner: "it doesnt seem naturally and intutively i know its loading", "its not smooth"): the crossfade showed two
// pages through each other, and the held page looked stuck. Now faint is loading and full strength is ready.
test('the held copy goes faint at the click on its own solid ground, holds at most 240 ms and goes in one step', () => {
  const snap = read('snap.js'), css = read('aqeelos.css');
  assert.match(snap, /const HOLD = 240;/);
  assert.match(snap, /timers\.push\(setTimeout\(letGo, HOLD\)\);/);
  assert.match(snap, /hold\.inert = true/);
  assert.match(snap, /hold\.style\.background = getComputedStyle\(main\)\.backgroundColor;/);
  assert.match(snap, /hold\.remove\(\); hold = null;/);
  assert.match(css, /\.page-hold \{ position: absolute; z-index: 6;[^}]*pointer-events: none;[^}]*view-transition-name: none; \}/);
  assert.match(css, /\.page-hold > \* \{ animation: hold-dim \.12s ease-out both; \}/);
  assert.doesNotMatch(css + snap, /xf-out|xf-in|hold-out/);
});

test('what you last saw is faint until the live page is there, and a page comes in once', () => {
  const snap = read('snap.js'), css = read('aqeelos.css');
  assert.match(css, /\.page-snap \{ pointer-events: none; opacity: \.5; \}/);
  assert.match(snap, /if \(fromSnap\) \{ came = true; if \(!calm\(\)\) page\.animate\(\[\{ opacity: \.5 \}, \{ opacity: 1 \}\]/);
});

test('a page with only its titles waits as a whole, with one mark; one answered card is enough to show it', async () => {
  const { allWait } = await import('../app/v3/snap.js');
  const card = waits => ({ parentElement: { closest: () => null }, querySelector: q => (q === '.pre-card' && waits ? {} : null) });
  const page = (...w) => ({ querySelectorAll: () => w.map(card) });
  assert.equal(allWait(page(true, true)), true);
  assert.equal(allWait(page(true, false)), false);
  assert.equal(allWait(page()), false, 'a page without cards is judged by its words');
});
