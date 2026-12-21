// Round 10 (21 Dec 2026): the checker's findings after round 9. Each check fails if its fix is undone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../app/v3/' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = read('aqeelos.css');
const phone = css.slice(css.indexOf('/* round 10 (21 Dec 2026, checker lane E)'));

test('phone taps: tabs, chips, small buttons, pickers and group rows reach 44 px', () => {
  assert.match(phone, /\.seg button, \.seg-nav a, \.scope \{ height: 44px; min-height: 44px; min-width: 44px; \}/);
  assert.match(phone, /\.btn-sm::after, \.txtbtn::after, \.card-head \.btn::after \{ content: ""; position: absolute; inset: -8px -2px; \}/);
  assert.match(phone, /\.ab-sel, \.sy-pick, \.input, select\.input \{ min-height: 44px; \}/);
  assert.match(phone, /\.sy-act \.r \.two a::after \{ content: ""; position: absolute; inset: 0; \}/);
  assert.match(phone, /\.tbl tr\.grp button \{ height: 44px;/);
  assert.match(read('pages/automations.css'), /\.au-st tr\.grp \.au-fr-b \{ height: 44px; \}/);
});

test('nothing runs past the phone edge: chip rows and drawer buttons wrap (Usage keeps its one scrolling row, round 2)', () => {
  assert.match(phone, /\.ab-ctl > \.scopes \{ flex-wrap: wrap; overflow: visible; \}/);
  assert.match(phone, /\.drawer-foot \{ flex-wrap: wrap; \}/);
});

test('no "Owner" on screen and no arrow inside a sentence', () => {
  for (const f of ['pages/people.js', 'pages/agents-new.js', 'pages/box-overview.js', 'pages/code.js', 'frame.js'])
    assert.doesNotMatch(read(f).split('\n').filter(l => !l.trim().startsWith('//')).join('\n'), /['>(]Owner[\s.'<]/, f);
  assert.doesNotMatch(read('pages/keys.js').split('\n').slice(1).join('\n'), /Abilities › Connections/);
});

test('every native select is drawn as the app picker, keeping its value and change events', () => {
  const app = read('app.js');
  assert.match(app, /function asPicker\(sel\)/);
  assert.match(app, /sel\.hidden = true; sel\.after\(b\)/);
  assert.match(app, /sel\.dispatchEvent\(new Event\('change', \{ bubbles: true \}\)\)/);
  assert.match(app, /new MutationObserver\(l => l\.forEach\(m => m\.addedNodes\.forEach\(n => n\.nodeType === 1 && pickAll\(n\)\)\)\)/);
});
