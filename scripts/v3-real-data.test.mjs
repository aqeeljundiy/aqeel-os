// What the new version showed only with a real box's data (24 Dec 2026): log lines that end in a line break, one engine that
// lists every agent's channels, sentences that ran together, a reset days away told as a clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = f => readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8');
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const load = f => import('../app/v3/pages/' + f);

test('a real log line is read whole, and only failures count as errors', async () => {
  const { whole, failures, byTime } = await load('logs.js'), { logLine, LV } = await load('system-lib.js');
  const raw = ['2026-12-23 22:38:15,461 INFO tools.manager: tokens reloaded\n', '2026-12-23 22:38:14,100 WARNING net.path: trying again\r\n', '2026-12-23 22:38:16,000 ERROR cron.run: it failed\n'];
  assert.equal(LV.exec(raw[0]), null, 'a line break at the end hides the line');
  const l = byTime(whole(raw));
  assert.deepEqual(l.map(x => LV.exec(x)?.[3]), ['WARNING', 'INFO', 'ERROR']);
  assert.match(logLine(l[1]), /sy-lt">22:38:15<.*sy-lc">manager<.*sy-lm">tokens reloaded</);
  assert.equal(failures(l), 1); assert.deepEqual(whole(undefined), []);
  assert.match(logLine('  File "x.py", line 3'), /class="sy-ll one"/, 'a line without a time takes the whole width');
});

test('one shared engine: each agent tells its own channels only', async () => {
  const { channels, agentState } = await load('box-lib.js');
  const st = { gateway_state: 'running', gateway_platforms: { whatsapp: { state: 'connected' }, telegram: { state: 'connected' }, 'ops:telegram': { state: 'retrying' } } };
  assert.deepEqual(channels(st), { on: ['WhatsApp', 'Telegram'], off: [] });
  assert.equal(agentState(st).label, 'Online');
  for (const f of ['pages/needs.js', 'pages/box-needs.js', 'pages/box-running.js']) assert.doesNotMatch(src(f), /\w\??\.gateway_platforms/);
});

test('a setting keeps its example; a second sentence is left out', async () => {
  const { settingName } = await load('settings.js');
  assert.equal(settingName('Default model (e.g. maker/model-1)'), 'Default model (e.g. maker/model-1)');
  assert.equal(settingName('How long a reply may take. Zero means no limit.'), 'How long a reply may take');
  assert.equal(settingName(), '');
});

test('a limit says the day it resets when that is not today', async () => {
  const { resetSay } = await load('models.js'), now = new Date(2026, 11, 24, 9, 0).getTime(), at = (d, h) => new Date(2026, 11, d, h, 0).getTime();
  assert.equal(resetSay({ label: 'Session (5 h)', resets: at(24, 13) }, now), 'The session limit resets at 13:00');
  assert.equal(resetSay({ label: 'This week', resets: at(25, 5) }, now), 'This week’s limit resets tomorrow at 05:00');
  assert.equal(resetSay({ label: 'This week, Opus', resets: at(28, 5) }, now), 'This week’s Opus limit resets Monday at 05:00');
});

test('two sentences stay two sentences', async () => {
  const { setupWords } = await load('agents.js'), { agentNeed } = await load('needs.js');
  assert.match(setupWords(['plugin enabled: x.AdmissionRefused: changed']), /set up\. Press Finish Setup/);
  const A = { isAdmin: () => true, href: (...p) => '#/' + p.join('/'), agentName: a => a, can: () => true, me: {} };
  const p = t => ({ kind: 'other', title: t }), eng = { gateway_state: 'running', gateway_platforms: {} };
  assert.equal(agentNeed(A, 'a', { eng, health: { problems: [p('Chats yesterday: 4 unhappy'), p('b'), p('c')] } }).say, 'Chats yesterday: 4 unhappy. 2 more problems are on Health.');
  assert.equal(agentNeed(A, 'a', { eng, health: { problems: [p('Chats yesterday: 4 unhappy')] } }).say, 'Chats yesterday: 4 unhappy');
});

test('a team may hold an agent the list leaves out, and is never more than all of them', () => {
  assert.match(src('pages/teams.js'), /all = new Set\(\[\.\.\.D\.agents\.map\(a => a\.id\), \.\.\.covered\]\)\.size/);
});

test('a fixer that is off works on nothing', () => {
  assert.match(src('pages/health.js'), /const fixing = a => fx\.on && items\.some/);
});

test('wide rows give way inside their card', () => {
  assert.match(src('aqeelos.css'), /\.tbl td:has\(> \.with-pic > \.two\)[^}]*max-width: 0/);
  assert.match(src('pages/box.css'), /\.tbl\.bx-run td:nth-child\(3\) \{ white-space: normal/);
  assert.match(src('pages/automations.css'), /tr\[data-space\] > td:not\(:last-child\) \{ white-space: normal/);
  assert.match(src('pages/models.css'), /@container mdlist \(max-width: 760px\)/);
});
