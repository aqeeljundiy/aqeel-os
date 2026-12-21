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

test('the held copy sits in the work area, still and above the preloader, and goes in one 150 ms crossfade', () => {
  const snap = read('snap.js'), css = read('aqeelos.css');
  assert.match(snap, /const XF = 150;/);
  assert.match(snap, /const HOLD = 300;/);
  assert.match(snap, /timers\.push\(setTimeout\(letGo, HOLD\)\);/);
  assert.match(snap, /hold\.inert = true/);
  assert.match(css, /\.page-hold \{ position: absolute; z-index: 6;[^}]*pointer-events: none;[^}]*view-transition-name: none; \}/);
  assert.match(css, /\.page-hold\.hold-out \{ animation: xf-out \.15s ease both; \}/);
  assert.match(css, /\.xf-in \{ animation: xf-in \.15s ease both; \}/);
});

test('one fade only: no second fade when the live page replaces its kept copy or ends the hold', () => {
  const snap = read('snap.js');
  assert.match(snap, /if \(hold\) \{ letGo\(\); return; \}\n    if \(fromSnap && !wasPre\) return;/);
});
