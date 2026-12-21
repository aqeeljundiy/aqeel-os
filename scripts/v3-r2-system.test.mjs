// aqeelOS v3 round 2 (21 Dec 2026): the AI box and System fixes. Each test reads the source and fails if a fix is undone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app');
const src = f => readFileSync(path.join(app, f), 'utf8');
const page = f => src(path.join('v3', 'pages', f));

test('Access never shows the PC aqeelOS runs on as the box', () => {
  const s = page('box-access.js');
  assert.match(s, /linuxUser = u => \/\^\[a-z_\]/, 'only a Linux user name counts as the box user');
  assert.doesNotMatch(s, /d\.user \|\| 'root'/, 'no made-up root user');
  assert.doesNotMatch(s, /'the-box'/, 'no made-up host');
  assert.match(s, /The box did not send its sign-in user\./); // round 3 wording (no lone "as." on a phone)
  // the server sends the process user only on the box itself
  assert.match(src('system-routes.mjs'), /env\.SSH_USER\|\|\(LIVE_APP\?/);
});

test('Access keys stack on a phone, so no button is cut', () => {
  assert.match(page('box-access.js'), /cls: 'bx-keys'/);
  assert.match(page('box.css'), /\.tbl\.bx-keys tr \{ display: flex;/);
});

test('What uses RAM agrees with the RAM tile when the box sends no breakdown', () => {
  const s = page('box-overview.js');
  assert.match(s, /The box sent only its total, not what each program uses\./);
  assert.match(s, /meter\('In use', gb\(sm\.used\)/);
});

test('Health: Problems now is the sum of the Problems column, and the table stacks on a phone', () => {
  const s = page('health.js');
  assert.match(s, /const errToday = agents\.reduce\(\(s, a\) => s \+ a\.problems\.length, 0\);/);
  assert.match(s, /class="tbl sy-agtbl"/);
  assert.match(s, /data-l="Problems"/);
  assert.match(page('system.css'), /\.tbl\.sy-agtbl td\[data-l\]::before/);
});

test('Keys: the heading counts the listed keys, Used by shows at every width, raw names second and in Inter', () => {
  const s = page('keys.js');
  assert.match(s, /const all = Object\.entries\(env\)\.filter\(keep\)\.filter\(\(\[, v\]\) => adv \|\| !v\.advanced \|\| v\.is_set\)/);
  assert.doesNotMatch(s, /class="mid[^"]*">Used by|<td class="mid wrap/);
  assert.doesNotMatch(s, /<small class="mono">/);
  assert.match(s, /<small class="sy-raw">/);
});

// round 3 changed this on purpose: on a Monday "from Monday" counted only today, while Usage's week is seven days
test('Activity counts this week as the last seven days, as Usage does', () => {
  const s = page('activity.js');
  assert.match(s, /const mon = new Date\(Date\.now\(\) - 7 \* 864e5\);/);
  assert.doesNotMatch(s, /mon\.setDate\(mon\.getDate\(\) - \(\(mon\.getDay\(\) \+ 6\) % 7\)\)/);
});

test('Logs: one error count, over the lines the picker shows', () => {
  const s = page('logs.js');
  assert.doesNotMatch(s, /last 200 lines/);
  assert.doesNotMatch(s, /lines: 200/);
  assert.match(s, /file: 'errors', lines: o\.lines/);
});

test('People: no login line, no device verb, the search is drawn before the bar', () => {
  const s = page('people.js');
  assert.doesNotMatch(s, /u\.username \|\| u\.email/);
  assert.doesNotMatch(s, /Click a person/);
  assert.ok(s.indexOf("el.innerHTML = skHead() + find();") < s.indexOf('A.bar(btn('), 'the page search exists when the bar is set');
  assert.match(s, /class="search sy-search"/);
});

test('Teams: never "the owner", Send Test is a full tap, the right column is wider', () => {
  const s = page('teams.js');
  assert.doesNotMatch(s.split('\n').filter(l => !l.trim().startsWith('//')).join('\n'), /the owner/);
  assert.match(s, /cls: 'btn-sm sy-tap'/);
  assert.match(s, /sy-split sy-wide/);
  const css = page('system.css');
  assert.match(css, /\.btn\.sy-tap \{ min-height: 44px; \}/);
  assert.match(css, /\.sy-split\.sy-wide \{ grid-template-columns: minmax\(0, 1fr\) 400px; \}/);
});

test('Usage: tabs scroll in one row, schedules by name, a small rise is neutral', () => {
  const s = page('usage.js');
  assert.doesNotMatch(s, /schedule names not recorded/);
  assert.match(s, /jobsOf\(s\.agent\)/);
  assert.match(s, /Math\.abs\(ch\) < 0\.1 \? ''/);
  assert.doesNotMatch(s, /n0\(tokens\) \+ ' tokens'/);
  const css = page('system.css');
  assert.match(css, /\.sy-viewseg \.seg \{ display: inline-flex; flex-wrap: nowrap;/);
  assert.doesNotMatch(css, /\.sy-viewseg \.seg \{ display: grid/);
});

test('Settings: no raw keys or model ids as labels, and the group tabs fade at the edge', () => {
  const s = page('settings.js');
  assert.doesNotMatch(s, /<span class="key">\$\{esc\(f\.k\)\}<\/span>/);
  assert.match(s, /Reset to \$\{esc\(fmtVal\(word\(f\.k, d\)\)\)\}/);
  assert.match(page('system.css'), /\.sy-cats \{ position: static; flex-direction: row; overflow-x: auto; scrollbar-width: none; padding-right: 32px; -webkit-mask-image/);
});

test('Updates and Backups: one button style per row, no dead greyed button', () => {
  const u = page('box-updates.js'), b = page('box-backups.js');
  assert.doesNotMatch(u, /kind: 'ghost'/);
  assert.doesNotMatch(b, /kind: 'ghost'/);
  assert.doesNotMatch(b, /!last\?\.ok \? 'disabled'/);
});
