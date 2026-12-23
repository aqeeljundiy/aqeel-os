// round 12 (board "Apps9 aqeelOS R12 Preloader", owner 22 Dec 2026): "I think a preloader is better. Also this loading
// line, I don't like it." No grey bars, no line over the page: the aqeelOS mark loads every page and card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = f => readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('no grey bars: .sk is a hidden loading marker with no fill, in light and dark', () => {
  const css = read('aqeelos.css');
  assert.match(css, /\.sk \{ display: block; height: 12px; border-radius: 4px; \}/);
  assert.doesNotMatch(css, /\.sk \{[^}]*linear-gradient/);
  assert.doesNotMatch(css, /html\.dark \.sk \{/);
});

test('no loading line over the page', () => {
  assert.doesNotMatch(read('aqeelos.css'), /\.page-wait/);
  assert.doesNotMatch(read('snap.js'), /page-wait|SHOW_WAIT/);
});

test('the mark is the loader: a page preloader, a card preloader and a small mark by the page name', () => {
  const ui = read('ui.js'), snap = read('snap.js'), html = read('index.html'), css = read('aqeelos.css');
  assert.match(ui, /export const preMark = \(size = 56\)/);
  assert.match(ui, /export const skLines = \(n, note\) => preCard\(note \|\| 'Loading'\);/);
  assert.match(snap, /pre\.className = 'pg-pre'/);
  assert.match(snap, /Loading \$\{esc\(label\)\}/);
  assert.match(snap, /tick\.innerHTML = preMark\(16\) \+ '<span class="bar-pre-t">Updating<\/span>'/);
  assert.match(html, /<span class="bar-pre" id="bar-pre" role="status" hidden><\/span>/);
  // shown the moment the old page goes (240 ms, 23 Dec 2026), so a fast page never flashes it and no blank page comes between
  assert.match(css, /\.pg-pre \{[^}]*animation: pre-in \.16s ease \.24s both;/);
  assert.match(css, /\.pre-card \{[^}]*animation: pre-in \.2s ease \.3s both;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n  \.pre-mk \.mark circle \{ animation: none; \}/);
});

test('a waiting card gets the mark over its body, and it clears when its data arrives', () => {
  const snap = read('snap.js'), css = read('aqeelos.css');
  assert.match(snap, /if \(own\) \{ if \(body > 0 \|\| !bars\) \{ own\.remove\(\); c\.classList\.remove\('card-wait'\); \} return; \}/);
  assert.match(css, /\.card-wait > \.pre-card\.pc-auto \{[^}]*background: var\(--card\);/);
});

test('the chat list waits with the mark, not grey rows', () => {
  const chat = read('pages/chat.js');
  assert.match(chat, /markIn\(rowsEl, `Loading \$\{A\.agentName\(agent\)\}'s \$\{runs \? 'scheduled runs' : 'chats'\}`\)/);
  assert.doesNotMatch(chat, /cx-sk-row/);
});
