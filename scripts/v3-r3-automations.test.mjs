// aqeelOS v3, round 3 audit (21 Dec 2026), Automations and System pages: one date format for schedule runs, Save Rules
// with a save icon, task runs shown at their end time, a task board that opens on the columns that need you, n8n account
// words, true webhook headings with the full address, a plain Runs itself hint, Usage reuse from the shown numbers and
// balanced columns, Run rules balanced, Settings on a phone, friendly log words, an Expired key tag and People chevrons.
// Each test reads the page sources, the way v3-pages.test.mjs does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pages = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3', 'pages');
const src = f => readFileSync(path.join(pages, f), 'utf8');

test('schedule run times use one format: "Thu 24 Dec, 07:00", or today/tomorrow with a comma', async () => {
  const s = src('schedules.js'), d = src('automations-sched.js');
  assert.match(s, /return \(cap \? w\.charAt\(0\)\.toUpperCase\(\) \+ w\.slice\(1\) : w\) \+ ', ' \+ clock\(d\)/, 'dayWord does not always add ", hh:mm"');
  assert.doesNotMatch(d, /dayName|\bdm\(/, 'the schedule pages still build dates their own way');
  assert.doesNotMatch(s, /'Next ' \+ dayWord/, 'the row still says "Next tomorrow"');
});

test('Save Rules is in the save bar, which shows only when something typed is not saved', () => {
  // 23 Dec 2026, approved board "Run rules": the dark button in the top bar is gone
  assert.match(src('automations-sched.js'), /saveBar\(el, \{ yes: 'Save Rules'/);
});

test('Run rules: posting and its limits stand together on the left, what already went out on the right', () => {
  // 23 Dec 2026, approved board "Run rules": the limits table sits under the switch that turns it on
  const d = src('automations-sched.js');
  assert.ok(d.indexOf('<h3>Limits by hour, day, night and kind</h3>') < d.indexOf('<h3>Recent posts</h3>') && d.includes('<h3>Limits by hour, day, night and kind</h3>'), 'the limits table left its switch');
});

test('a task run shows the time it ended, the time of its outcome', () => {
  assert.match(src('automations-task.js'), /when\(x\.ended_at \|\| x\.started_at\)/);
});

// 23 Dec 2026, the new version (approved drawing): the columns that need you no longer need a scroll, they are the first two
test('the task board opens with the columns that need you in full view', () => {
  const k = src('kanban.js'), css = src('automations.css');
  assert.match(k, /const ORDER = \['blocked', 'review', /);
  assert.match(k, /bd\.scrollLeft = sx \?\? 0;/);
  assert.match(css, /@media \(min-width: 640px\) and \(max-width: 1023px\) \{ \.au-board \{ grid-auto-columns: minmax\(200px, 1fr\); \} \}/, 'tablet columns are not narrower');
});

test('n8n says "n8n account", never owner', () => {
  const n = src('n8n.js');
  assert.match(n, /n8n account email/); assert.match(n, /n8n account password/);
  assert.doesNotMatch(n, /Owner email|Owner password|has no owner yet|'Owner'/);
});

test('webhooks: the heading follows Direct webhooks, and the sheet shows the full address', () => {
  const w = src('webhooks.js');
  assert.match(w, /one \? 'It delivers the event as it is' : 'They deliver the event as it is'/);
  assert.match(w, /\} an agent, and \$\{direct\} \$\{direct === 1 \? 'delivers' : 'deliver'\} the event as it is`/, 'a mix says how many of each');
  assert.match(w, /<span>Address<\/span>\$\{copyLine\(link\(s\)\)\}/);
  assert.doesNotMatch(w, /copyLine\(link\(s\), short\(s\)\)/);
});

test('Runs itself no longer sends people to Access for an agent account', () => {
  const r = src('selfruns.js');
  assert.doesNotMatch(r, /AI box, Access/);
  assert.match(r, /aqeelOS makes that account for every new agent/);
});

test('Usage: reuse is cached over every token sent, the numbers shown under it', () => {
  const u = src('usage.js');
  assert.match(u, /sent = \(T\.read \|\| 0\) \+ \(T\.cached \|\| 0\) \+ \(T\.written \|\| 0\), reuse = sent \? \(T\.cached \|\| 0\) \/ sent/);
  // 23 Dec 2026, the approved new version: "were reused" in place of the word cache, and one column with the rest folded, so no columns to balance
  assert.match(u, /\$\{big\(T\.cached \|\| 0\)\} of \$\{big\(sent\)\} tokens were reused/);
  assert.match(src('system.css'), /\.head:has\(\+ #u-tools\) h2, \.head:has\(\+ #u-tools\) p \{ text-wrap: pretty; \}/);
});

test('Settings on a phone: no YAML button in the row, the groups are one picker', () => {
  const s = src('settings.js');
  // 23 Dec 2026, the approved new version: the picker carries the agent's picture (agentPick)
  assert.match(s, /A\.phone\(\) \? `\$\{agentPick\(A, agent, \{ cls: 'sy-fill' \}\)\}/);
  assert.match(s, /A\.phone\(\) \? \[\{ label: 'Edit as YAML'/, 'on a phone it is in More');
  assert.match(s, /pick\('cat', q \? 'Pick a group' : curL/);
  assert.match(s, /label: 'Edit as YAML', icon: 'doc', run: \(\) => yaml\(A, agent, load\)/);
});

test('Logs show a chat without its id and an error without its web code; Copy keeps the raw lines', () => {
  const l = src('logs.js');
  assert.match(l, /lines\.map\(l => logLine\(friendly\(l\)\)\)/);
  assert.match(l, /copy\(A, lines\.join\('\\n'\)/);
});

test('an expired key says Expired; Google Sheets has its brand name', () => {
  const k = src('keys.js');
  assert.match(k, /\['Expired', 'neg'\]/); assert.match(k, /SHEETS: 'Sheets'/);
});

// 23 Dec 2026, the approved new version: on a phone a person is a card, and the whole card opens Edit Access
test('People cards open on a phone; Sign Out Everywhere uses the sign-out icon', () => {
  const p = src('people.js');
  assert.match(p, /A\.phone\(\) \? `<div class="rows" id="sy-people">\$\{all\.map\(u => prow\(/);
  assert.match(p, /mayOpen\(u\) \? ` data-open=/, 'only a person who may be changed opens');
  assert.match(p, /label: 'Sign Out Everywhere', icon: 'logout'/);
});
