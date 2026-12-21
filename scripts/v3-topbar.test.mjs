// aqeelOS v3 top bar (21 Dec 2026, owner on the phone bar: "hella cramped"): on a phone the bar holds the menu or a back
// arrow, the title, one action and the bell. The things-stuck count goes into the bell, extra page buttons fold into one
// "⋯", the star left, the agent's screen and my browser are on every page (old core.js topbar), the menu highlight is
// measured against the menu (it lit Agents while Usage was open), and the loader always leaves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3');
const read = f => readFileSync(path.join(root, f), 'utf8');

test('the bar has a ⋯ for folded page buttons, and a phone fold that keeps one action', () => {
  assert.match(read('index.html'), /id="bar-more"/);
  const f = read('frame.js');
  assert.match(f, /function foldBar\(\)/);
  assert.match(f, /\[data-main\]/);
  assert.match(f, /if \(k === keep \|\| \(!fold && k === main\)\) k\.classList\.add\('ph-main'\)/);
  const css = read('aqeelos.css');
  assert.match(css, /\.bar-extra \.ph-hide \{ display: none !important; \}/);
  assert.match(css, /\.bar-tools \.tb-wide, \.bar-tools \.tb-stuck \{ display: none; \}/);
});

test('on a phone the stuck count is inside the bell; the star is gone; the screen buttons are on every page', () => {
  const f = read('frame.js');
  assert.match(f, /n = ph \? s \+ b : b/);
  assert.match(f, /data-stuck/);
  assert.doesNotMatch(f, /data-tb="theme"/);
  // round 7: both live views sit behind one Watch button
  assert.match(f, /data-tb="watch"/); assert.match(f, /m\.toggleScreen\(A, 'box'\)/); assert.match(f, /m\.toggleScreen\(A, 'mine'\)/);
});

test('a detail page shows a back arrow and no dropdown on a phone', () => {
  assert.match(read('app.js'), /crumb-back/);
  assert.match(read('aqeelos.css'), /\.crumb\.deep > :not\(\.cur\):not\(\.crumb-back\) \{ display: none; \}/);
});

test('the menu highlight is measured against the menu, and the loader leaves without animation frames', () => {
  const a = read('app.js');
  assert.match(a, /cur\.getBoundingClientRect\(\)\.top - nav\.getBoundingClientRect\(\)\.top/);
  assert.doesNotMatch(a, /translateY\(\$\{cur\.offsetTop\}px\)/);
  assert.match(a, /done\(\) \{ if \(!finished\) setTimeout\(kill, 1500\)/);
});

test('one day ago reads yesterday, never "1 days ago"', async () => {
  const { ago } = await import(pathToFileURL(path.join(root, 'fmt.js')).href);
  assert.equal(ago(Date.now() - 864e5), 'yesterday');
  assert.equal(ago(Date.now() - 3 * 864e5), '3 days ago');
});

test('a picked menu option always gets a check mark', () => {
  assert.match(read('app.js'), /\$\{it\.on \? icon\('check', 'pop-check'\) : ''\}/);
});

test('initials take the first consonant after the first letter', async () => {
  const { initials } = await import('../app/v3/fmt.js');
  assert.equal(initials('Aqeel'), 'AQ');
  assert.equal(initials('Donna'), 'DN');
  assert.equal(initials('Fixer'), 'FX');
  assert.equal(initials('Ads Bot'), 'AB');
});

test('the needs-you rows get their buttons even under the phone stuck row', () => {
  const src = readFileSync(new URL('../app/v3/frame.js', import.meta.url), 'utf8');
  assert.match(src, /nt-group nt-needs/);
  assert.doesNotMatch(src, /\.nt-group:first-child \.st-item/);
});

test('a scope tab never shows a 0 count', async () => {
  const { scopes } = await import('../app/v3/ui.js');
  const html = scopes('x', [['a', 'All', 3], ['b', 'Built in', 0]], 'a');
  assert.match(html, /All<span class="cnt">3<\/span>/);
  assert.doesNotMatch(html, /cnt">0</);
});

test('a narrow bar beside the chat list drops the parent link so the title fits', () => {
  const css = readFileSync(new URL('../app/v3/aqeelos.css', import.meta.url), 'utf8');
  assert.match(css, /container: bar \/ inline-size/);
  assert.match(css, /@container bar \(max-width: 560px\)[\s\S]*?\.crumb \.up, \.crumb \.sl \{ display: none; \}/);
});

test('a phone sheet does not repeat a title its first heading already shows', () => {
  const src = readFileSync(new URL('../app/v3/app.js', import.meta.url), 'utf8');
  assert.match(src, /phone\(\) && o\.title && items\[0\]\?\.head !== o\.title/);
});
