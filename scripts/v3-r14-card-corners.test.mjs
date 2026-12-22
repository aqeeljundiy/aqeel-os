// round 14 (owner, 22 Dec 2026): "check aqeelOS signed-in screens for corner cropping", then "Fix both".
// Two square grey corners stuck out past a rounded card on phones: the first folder row of Schedules (its head is hidden
// there), and the pressed first row of the Agents list. Both rows now take the card's top corners.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = f => readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const phone = css => css.slice(css.indexOf('/* ---------- phones ---------- */'));

test('on phones the first Schedules folder row is rounded with the card, since the table head is hidden there', () => {
  const css = phone(read('pages/automations.css'));
  assert.match(css, /\.au-st thead \{ display: none; \}/);
  assert.match(css, /\.au-st thead \+ tbody tr\.au-fr td \{ border-top: 0; border-radius: var\(--r-card\) var\(--r-card\) 0 0; \}/);
});

test('a list at the top of a card rounds its first row, so the pressed grey follows the card corner', () => {
  const css = read('aqeelos.css');
  assert.match(css, /\.card > \.rows:first-child > \.r:first-child \{ border-radius: var\(--r-card\) var\(--r-card\) 0 0; \}/);
  assert.match(css, /\.card > \.rows:first-child > \.r:only-child \{ border-radius: var\(--r-card\); \}/);
  assert.match(read('pages/agents.js'), /<section class="card"><div class="rows">\$\{l\.map\(x => `<a class="r ag-prow"/);
});
