// The new version, first three pages (boards "05 Before and After", approved 23 Dec 2026): what needs a person is said once
// with the one button that repairs it, each problem is counted once on the page that fixes it, and Schedules has a Runs tab.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const N = await import('../app/v3/pages/needs.js');
const A = { can: () => true, isAdmin: () => true, href: (...p) => '#/' + p.join('/') };
const ERR = 'Stopped at step 2 of 5: the Google Sheets key had expired.';
const eng = (state, platforms = {}) => ({ gateway_state: state, gateway_running: state !== 'startup_failed', gateway_platforms: platforms });

test('a failure\'s own words pick the repair: a key, a sign-in, or just run it again', () => {
  assert.equal(N.causeOf(ERR), 'key');
  assert.equal(N.causeOf('Invalid API key provided'), 'key');
  assert.equal(N.causeOf('The account is signed out'), 'signin');
  assert.equal(N.causeOf('The page took too long to load'), '');
  assert.equal(N.causeOf('Press the Enter key to continue'), '', 'the word key alone is not a key problem');
  assert.deepEqual(N.scheduleFix(A, 'default', 'a1', ERR).map(x => x.label), ['Replace Key', 'Run Again']);
  assert.equal(N.scheduleFix(A, 'default', 'a1', ERR)[0].href, '#/system/keys/default/replace');
  assert.deepEqual(N.scheduleFix(A, 'default', 'a1', 'It took too long').map(x => x.label), ['Run Again']);
});
test('a person who may not open Keys gets Run Again, never a button that leads nowhere', () => {
  assert.deepEqual(N.scheduleFix({ ...A, can: () => false }, 'default', 'a1', ERR).map(x => x.label), ['Run Again']);
});
test('failed means failed, switched on and not running again', () => {
  assert.equal(N.failedNow({ last_status: 'error' }), true);
  assert.equal(N.failedNow({ last_status: 'error', enabled: false }), false);
  assert.equal(N.failedNow({ last_status: 'error', state: 'paused' }), false);
  assert.equal(N.failedNow({ last_error: 'x', state: 'running' }), false);
  assert.equal(N.failedNow({ last_status: 'ok' }), false);
});
test('the day a run failed reads as a person says it', () => {
  const now = new Date(2026, 11, 23, 12).getTime(), at = (d, h = 6) => new Date(2026, 11, d, h).getTime();
  assert.equal(N.onDay(at(23), now), 'today');
  assert.equal(N.onDay(at(22, 23), now), 'yesterday');
  assert.equal(N.onDay(at(21), now), 'on Monday');
  assert.equal(N.onDay(at(12), now), 'on 12 Dec');
});
test('each agent says why it needs you, with one repair', () => {
  const failed = { problems: [{ kind: 'schedule', title: 'A schedule failed: Weekly report', job: { id: 'a1', name: '[Client reports] Weekly report', error: ERR, at: Date.now() } }] };
  const d = N.agentNeed(A, 'default', { eng: eng('running', { telegram: { state: 'connected' } }), health: failed });
  assert.equal(d.tag, 'Schedule failed'); assert.equal(d.say, 'The weekly report failed today. ' + ERR); assert.equal(d.fix.label, 'Replace Key');
  const t = N.agentNeed(A, 'ads-bot', { eng: eng('degraded', { telegram: { state: 'disconnected' } }) });
  assert.equal(t.tag, 'Telegram is down'); assert.equal(t.fix.href, '#/channels/channels/add/telegram/ads-bot');
  assert.equal(N.agentNeed(A, 'x', { eng: eng('startup_failed') }).fix.href, '#/system/logs/x/errors');
  assert.equal(N.agentNeed(A, 'x', { eng: null }).fix.label, 'Try Again');
  assert.equal(N.agentNeed(A, 'x', { eng: eng('running', { telegram: { state: 'connected' } }), health: { problems: [] } }), null, 'a healthy agent needs nobody');
});
test('a second problem is named, never hidden behind the first', () => {
  const p = { kind: 'group', title: 'Two groups wait for an answer' };
  assert.match(N.agentNeed(A, 'x', { eng: eng('running'), health: { problems: [p, p, p] } }).say, /2 more problems are on Health\.$/);
});
test('the menu counts each problem on the page that fixes it, and a section is the sum of its pages', () => {
  const f = src('frame.js');
  assert.match(f, /own\.filter\(p => p\.kind !== 'account'\)\.length/, 'a signed-out AI account is counted on Models, not again on Health');
  assert.match(f, /A\.setCount\('models', own\.filter\(p => p\.kind === 'account'\)\.length, true\)/);
  assert.match(f, /A\.setPageCount\('channels', 'channels'/);
  assert.match(f, /A\.setPageCount\('automations', 'schedules', l\.filter\([^;]*m\.failedNow\(x\)\)\.length\)/, 'the menu and the page share one rule');
  assert.match(f, /A\.setPageCount\('automations', 'kanban', n\)/);
  assert.match(src('pages/schedules.js'), /A\.setPageCount\('automations', 'schedules', jobs\.filter\(failedNow\)\.length\)/);
});
// 23 Dec 2026, the approved Keys page: the address opens the Replace Key panel (key-panel.js), no longer the small form
test('Replace Key opens the panel of the refused key, for the right agent', () => {
  const k = src('pages/keys.js');
  assert.match(k, /A\.agents\.includes\(r\.arg\?\.\[0\]\) \? r\.arg\[0\]/);
  assert.match(k, /if \(replace\) \{ replace = false; const x = keyOf\(ids, agent, ''\); if \(x\) swap\(x\);/);
  assert.match(k, /const swap = x => keyPanel\(A, \{ x, agent,/);
});
test('Schedules: what failed and why stands on top, with its repair, and the page has a Runs tab', () => {
  const s = src('pages/schedules.js');
  assert.match(s, /schedTabs\(A, 'list'\) \+ `<div id="s-need">/);
  assert.match(s, /title: failedTitle\(j\.name, j\.last_run_at\), text: failedText\(j\.last_error\)/);
  assert.match(src('pages/automations-sched.js'), /a === 'runs' \? \(await import\('\.\/schedules-runs\.js'\)\)\.runs/);
});
test('Runs lists every schedule\'s runs newest first, and gives an error only to the run it belongs to', async () => {
  const { allRuns } = await import('../app/v3/pages/schedules-runs.js');
  const jobs = [{ id: 'a', profile: 'default', name: 'A', last_error: ERR }, { id: 'b', profile: 'x', name: 'B' }];
  const l = allRuns(jobs, { runs: { 'default|a': { runs: [{ t: 100, end: 'error' }, { t: 300, end: 'error' }] }, 'x|b': { runs: [{ t: 200, end: 'completed' }] } } });
  assert.deepEqual(l.map(o => o.x.t), [300, 200, 100]);
  assert.deepEqual(l.map(o => o.why), [ERR, '', ''], 'the older failure had its own reason, which is not known here');
  assert.deepEqual(l.map(o => o.failed), [true, false, true]);
});
test('one schedule: the repair stands with the reason, and nothing that was on the page is gone', () => {
  const d = src('pages/automations-sched.js');
  for (const x of ['When', 'Sends to', 'Next run', 'This month', 'Summary', 'How it runs', 'Starts by', 'Script', 'Skills', 'Tool groups', 'Remembers', 'Uses results of', 'Works in']) assert.ok(d.includes(`['${x}',`), x + ' is still shown');
  for (const x of ['Edit', 'Copy to another agent', 'Delete']) assert.ok(d.includes(`label: '${x}'`), x + ' is still in the menu');
  assert.match(d, /failed \? fixBtn\(f\[0\], true\)/);
});

test('Chat: a chat that waits or works says so in its row, in plain words', () => {
  assert.equal(N.askWords('approve'), 'It needs your yes to run a command');
  assert.equal(N.askWords('secret', 'The Telegram token.'), 'It asks for a secret: The Telegram token');
  assert.equal(N.stepWords('Check the leads sheet', 3, 4, ''), 'Check the leads sheet, step 3 of 4');
  assert.equal(N.stepWords('', 0, 0, 'Read a Google Sheet'), 'Read a Google Sheet');
  assert.equal(N.stepWords('', 0, 0, ''), 'It is thinking');
  const c = src('pages/chat.js');
  assert.match(c, /const RANK = \{ you: 0, run: 1, '': 2 \};/, 'they stand first');
  assert.match(c, /st === 'you' \? 'Needs you' : 'Working'/);
  assert.match(c, /s\.person \? `\$\{s\.person\}'s chat` : s\.said/, 'the last words stand under the title; the list is one agent\'s, so they no longer start with its name');
  assert.match(src('frame.js'), /poll\('chatnow'/, 'the menu counts waiting chats on every page');
});
test('Chat: the message box keeps every setting it had, behind plus and "This chat."', () => {
  const c = src('pages/chat-composer.js');
  for (const x of ['Add Files or Pictures', 'Send a Secret', 'Dictate', 'Tools', 'Folder', 'Account limit', 'Model', 'How hard it thinks', 'Permission']) assert.ok(c.includes(`label: '${x}'`), x);
  // 23 Dec 2026: the choice goes through setEffort, so a chat can have its own
  assert.match(c, /if \(ef\) \{ setEffort\(ef\.dataset\.e\); again\(\);/, 'the model row names the choice just made');
  assert.match(c, /const setRow = h => \{ if \(h !== shownRow\)/, 'a repaint never swaps a button under a finger');
  assert.match(src('pages/chat-thread.js'), /if \(html !== runShown\)/, 'Stop stays the same button while the time counts');
  assert.doesNotMatch(src('pages/chat.css'), /\[data-rb=stop\] \{ display: none/, 'Stop is always in the strip on a phone');
});
test('Chat: a reply whose step failed says so in its last line', () => {
  assert.match(src('pages/chat-thread.js'), /Finished, but \$\{plural\(r2\.failed, 'step'\)\} failed/);
  assert.match(src('pages/chat-thread.js'), /failed: ai\.steps\.filter\(s => s\.failed\)\.length, model: ai\.model/, 'also right after it ran, not only after a reload');
});

test('Agents: a member never gets a repair button that leads nowhere, and reads who can repair it', () => {
  const M = { ...A, isAdmin: () => false, me: { agents: { 'ads-bot': 'chat', 'support-desk': 'edit' } } };
  const eng = st => ({ gateway_state: st, gateway_platforms: { telegram: { state: 'disconnected' } } });
  const chat = N.agentNeed(M, 'ads-bot', { eng: eng('degraded') }), edit = N.agentNeed(M, 'support-desk', { eng: eng('degraded') });
  assert.equal(chat.fix, null); assert.match(chat.say, /An admin can repair it\.$/);
  assert.equal(edit.fix.label, 'Reconnect'); assert.doesNotMatch(edit.say, /admin/);
  assert.equal(N.agentNeed(M, 'ads-bot', { eng: null }).fix.label, 'Try Again', 'asking again is open to everyone');
  const slow = N.agentNeed(M, 'support-desk', { eng: { gateway_state: 'degraded', gateway_platforms: {} } });
  assert.equal(slow.fix, null, "a member's Health page does not show the engine");
});

test('Chat on a phone: the send arrow shows in dark mode and a message never covers the text field', () => {
  const css = src('pages/chat.css');
  assert.match(css, /html\.dark \.cx-send\.dark \{ color: #0b1020; \}/);
  assert.match(css, /html\.cx-thread \.toasts \{ top: calc\(64px \+ env\(safe-area-inset-top\)\); bottom: auto; \}/);
});

test('Replace Key finds the key a failure means, and names it as Keys and secrets does', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };   // the page modules read a saved choice while they load
  const K = await import('../app/v3/pages/key-panel.js');
  const g = { id: 'GOOGLE_SHEETS_API_KEY@1', name: 'GOOGLE_SHEETS_API_KEY', service: 'Google', status: 'rejected', agents: ['default', 'x'] }, h = { id: 'HUBSPOT_TOKEN@2', name: 'HUBSPOT_TOKEN', service: 'HubSpot', status: 'rejected', agents: ['default'] };
  assert.equal(K.keyOf([g, h], 'default', ERR), g);
  assert.equal(K.keyOf([g, h], 'x', 'The key was refused'), g, 'its only refused key');
  assert.equal(K.keyOf([g, h], 'default', 'The key was refused'), null, 'two refused keys and no name: never a guess');
  assert.equal(K.keyOf([{ ...g, status: 'works' }], 'default', ERR), null, 'a key that works is not replaced from here');
  assert.equal(K.keyName(g), 'Google Sheets key'); assert.equal(K.keyName(h), 'HubSpot token');
  assert.match(N.keyFix(A, 'default', ERR, 'a1').attrs, /data-replace="default".*data-again="default\|a1"/);
});
test('something that did not load says so once, in one sentence, with Try Again', async () => {
  const U = await import('../app/v3/ui.js');
  assert.equal(U.didNotLoad('the chats'), 'The chats did not load'); assert.equal(U.didNotLoad('usage'), 'The usage did not load');
  assert.equal(U.didNotLoad('Kirimdev'), 'Kirimdev did not load'); assert.equal(U.didNotLoad('this schedule'), 'This schedule did not load');
  assert.match(U.failBox('the chats', new Error('No answer')), /No answer\. Check the connection[\s\S]*data-retry[\s\S]*Try Again/);
  assert.match(src('app.js'), /const failHtml = failBox;/, 'one card for every page');
});

test('Keys and secrets is only in the menu of admins, because its page and routes answer nobody else', () => {
  const app = src('app.js'), rule = app.slice(app.indexOf('const rule = {'), app.indexOf('return !!rule[key]'));
  assert.doesNotMatch(rule, /'system\/keys':/);
  assert.match(app, /if \(A\.isAdmin\(\)\) return true;/);
});
