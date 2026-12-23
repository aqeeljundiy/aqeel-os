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
  assert.equal(N.agentNeed(A, 'x', { eng: eng('startup_failed') }).fix.href, '#/system/logs/x');
  assert.equal(N.agentNeed(A, 'x', { eng: null }).fix.label, 'Try Again');
  assert.equal(N.agentNeed(A, 'x', { eng: eng('running', { telegram: { state: 'connected' } }), health: { problems: [] } }), null, 'a healthy agent needs nobody');
});
test('a second problem is named, never hidden behind the first', () => {
  const p = { kind: 'group', title: 'Two groups wait for an answer' };
  assert.match(N.agentNeed(A, 'x', { eng: eng('running'), health: { problems: [p, p, p] } }).say, /Two more problems are on Health\.$/);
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
test('Replace Key opens the form of the refused key, for the right agent', () => {
  const k = src('pages/keys.js');
  assert.match(k, /A\.agents\.includes\(r\.arg\?\.\[0\]\) \? r\.arg\[0\]/);
  assert.match(k, /if \(bad\.length === 1\) edit\(A, agent, bad\[0\], load, env\[bad\[0\]\]\)/);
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
