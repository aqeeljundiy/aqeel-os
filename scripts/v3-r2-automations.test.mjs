// aqeelOS v3, round 2 audit (21 Dec 2026), Automations: the task board opens at its first column with a scroll cue, one
// priority chip per card, bordered buttons under "What went wrong.", 44 px phone tabs, run rules whose headline matches the
// limits and whose pause file always shows its commands, Runs itself without a repeated empty state, a "⋯" on webhook rows
// on a phone, and schedule folder costs that add up to the month total. Each test reads the page sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pages = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3', 'pages');
const src = f => readFileSync(path.join(pages, f), 'utf8');

test('the task board opens at its first column and has arrow buttons as a scroll cue', () => {
  const k = src('kanban.js'), css = src('automations.css');
  assert.doesNotMatch(k, /querySelector\('\[data-col="blocked"\]'\)/, 'the board scrolls itself to Blocked again');
  // round 3 changed where it opens: with work that needs you it ends at Blocked and Review (v3-r3-automations.test.mjs)
  assert.match(k, /bd\.scrollLeft = sx \?\? openAt\(bd\)/, 'the board does not open at its first column');
  assert.match(k, /if \(!need\) return 0;/, 'with nothing to do the board does not open at its first column');
  assert.match(k, /data-kbnav="1"/, 'no button to show more columns');
  // round 3: the arrows moved to the filter row and show by their hidden flag
  assert.match(k, /nv\[0\]\.hidden = !l_; nv\[1\]\.hidden = !r_;/, 'the arrow button does not show when columns are cut');
  assert.match(css, /\.au-kb-nav\[hidden\] \{ display: none; \}/);
});

test('a task card shows one priority chip, not severity next to it', () => {
  const kb = src('automations-kb.js');
  const card = kb.slice(kb.indexOf('export function card'), kb.indexOf('export function taskForm'));
  assert.doesNotMatch(card, /sev/, 'the card shows the severity chip again');
  assert.match(card, /tag\(prio\(t\.priority\), prioTone\(t\.priority\)\)/);
});

test('the buttons under "What went wrong." are all bordered', () => {
  const t = src('automations-task.js');
  const row = t.slice(t.indexOf('What went wrong.'), t.indexOf("['Agent'"));
  assert.doesNotMatch(row, /kind: signIn \? 'ghost'|btn btn-ghost btn-sm" type="button" data-act="give"/, 'a borderless button sits in the row again');
});

test('the phone tabs on the task board are 44 px tall', () => {
  assert.match(src('automations.css'), /\.au-ph-scopes \.scope \{ min-height: 44px; \}/);
});

test('run rules: the headline matches the limits, the pause file always has its commands, Save Rules has an icon', () => {
  const s = src('automations-sched.js'), rules = s.slice(s.indexOf('async function rules'));
  assert.doesNotMatch(rules, /has no posting limits yet/, 'the headline says there are no limits beside a table of limits');
  assert.match(rules, /has limits, but posting checks are off/);
  assert.doesNotMatch(rules, /No file set/, 'the pause file shows "No file set" again');
  assert.match(rules, /if \(!s\.rules\.stopFile\) s\.rules\.stopFile = PAUSE/, 'no pause file is offered when none is set');
  assert.match(rules, /copyLine\('touch ' \+ R\.stopFile\)/);
  // 23 Dec 2026, approved board "Run rules": switches save at once, and Save Rules stands in the one save bar that shows when a typed value changes
  assert.match(rules, /saveBar\(el, \{ yes: 'Save Rules'/);
});

test('Runs itself does not repeat its headline in an empty state', () => {
  const s = src('selfruns.js');
  assert.match(s, /'No agent can run itself yet\.'/);
  assert.doesNotMatch(s, /empty\('No agent can run itself\./, 'the Agents card repeats the headline');
});

test('webhook rows on a phone end in a 44 px "⋯"', () => {
  assert.match(src('webhooks.js'), /class="icbtn au-wh-more"/);
  assert.match(src('automations.css'), /\.au-wh-more \{ flex: none; width: 44px; height: 44px;/);
});

test('schedules: folder costs show on a phone and the month total is the sum of the folders as shown', () => {
  const s = src('schedules.js');
  assert.match(s, /total = Object\.values\(byF\)\.reduce\(\(s, c\) => s \+ shown\(c\), 0\)/, 'the total is rounded apart from the folders');
  const css = src('automations.css'), last = css.lastIndexOf('.au-fc { display: inline; }');
  assert.ok(last > css.lastIndexOf('.au-fc { display: none; }'), 'folder costs are hidden on a phone while the footnote names them');
});
