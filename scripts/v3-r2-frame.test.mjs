// aqeelOS v3 frame, round 2 audit (21 Dec 2026): the phone main action was a white icon on a white bar, titles were cut
// at 768, the menu pill was caught between rows, the hyphen drew wide, badges had three looks, and "Owner" was a label.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const src = f => readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8');

test('a dark main button stays visible on the phone bar', () => {
  assert.match(src('aqeelos.css'), /\.bar-extra \.ph-main\.btn\.btn-dark \.ic \{ color: var\(--ink\); \}/);
});

test('a lone action without an icon goes into the ⋯ sheet instead of an empty square', () => {
  assert.match(src('frame.js'), /acts\.length === 1 && !acts\[0\]\.querySelector\('svg, \.ic-slot'\)/);
});

test('on wider screens buttons fold into ⋯ while they would cut the title, and the fold runs again once the page settles', () => {
  const f = src('frame.js');
  assert.match(f, /k\.classList\.add\('fit-hide'\)/);
  assert.match(f, /setTimeout\(foldBar, 250\)/);
  assert.match(src('aqeelos.css'), /\.bar-more\.fit-on \{ display: grid;/);
});

// 23 Dec 2026: the highlight no longer slides at all, and a menu opening for the first time is not animated (nav.js)
test('the menu shows its open section at once on the first paint', () => {
  assert.match(src('nav.js'), /patch\(nav, box, !first\); first = false;/);
});

test('the body has no tabular digits, which widened every hyphen', () => {
  assert.doesNotMatch(src('aqeelos.css').split('\n').slice(20, 35).join('\n'), /font-variant-numeric: tabular-nums;/);
});

test('one badge look, More carries the counts it holds, and the AI box badge uses the box pages\' rule', () => {
  assert.match(src('aqeelos.css'), /\.tabs \.tab-n \{ background: #e1e6ef; color: var\(--ink\); \}/);
  assert.match(src('app.js'), /const moreN = \(\) =>/);
  assert.match(src('frame.js'), /const all = await m\.statuses\(A\);[^\n]*\n\s*const n = m\.needCount\(all\);/);
  assert.match(src('frame.js'), /if \(Object\.values\(all\)\.every\(v => !v\)\) return;/, 'one lost connection is not counted as every agent down (23 Dec 2026)');
});

test('no "Owner" label on agents, and the chat heading counts the table\'s list', () => {
  assert.doesNotMatch(src('pages/agents.js'), /`Owner: /);
  assert.doesNotMatch(src('pages/agents-edit.js'), /`Owner: /);
  assert.match(src('pages/chat-manage.js'), /S\.total = Math\.max\(data\.total, rows\.length\)/);
});

test('the open chat on a phone has the bell and a left title; menu rows never repeat their section', () => {
  assert.match(src('pages/chat.js'), /data-b="bell"/);
  assert.match(src('app.js'), /label: 'All channels'/);
  assert.match(src('app.js'), /label: 'All agents'/);
});

// round 3 reversed this on Aqeel's word ("Keep four"): with several actions the main one leads the ⋯ sheet instead
test('with several actions on a phone the bar shows only ⋯, the main action first in its sheet', () => {
  const f = src('frame.js');
  // 23 Dec 2026: only a page that asks for it keeps its main action beside ⋯ (Schedules, board "05 Before and After")
  // 23 Dec 2026, the new version (approved drawing): the Task board keeps its plus beside ⋯ too
  assert.match(f, /const keep = main && fold && main\.matches\('\[data-keep-ph\]'\) \? main : null;/);
  // 23 Dec 2026, boards "Abilities and Models": the plus stays on a phone on Skills, Connections and Plugins too; nowhere else
  const PLUS = ['code-project.js', 'kanban.js', 'logins.js', 'plugins.js', 'schedules.js', 'skills.js'];
  assert.deepEqual(readdirSync(new URL('../app/v3/pages/', import.meta.url)).filter(p => p.endsWith('.js') && src('pages/' + p).includes('data-keep-ph') && !PLUS.includes(p)), []);
  assert.match(f, /const rest = \[main, \.\.\.acts\.filter\(k => k !== main\)\]/);
});

test('the rails never show a second count, and Settings keeps its Advanced switch on narrow screens', () => {
  assert.match(src('aqeelos.css'), /html\.rail \.nav-item > \.count, html\.rail \.nav-item > \.count\.hot \{ display: none !important; \}/);
  assert.match(src('aqeelos.css'), /html\.rail \.nav-item\[data-count\]::after \{ content: attr\(data-count\)/);
  assert.doesNotMatch(src('pages/system.css'), /\.sy-cats \.sy-adv \{ display: none; \}/);
});

test('the Health badge counts what Health lists under Needs you, aqeelOS\'s own problems included', () => {
  assert.match(src('frame.js'), /\+ selfN; A\.setCount\('system', A\._healthN, true\)/);
});
