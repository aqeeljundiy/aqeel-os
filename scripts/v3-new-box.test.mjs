// aqeelOS v3, new version (23 Dec 2026), AI box: what needs a person on Overview, Agents running and Maintenance, the reason an engine
// did not start, and the day of each backup. The parts are run with made-up agents, schedules and hooks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startReason, startReasons, agentRows, scheduleRows, lateRow, hookRows, chmodOf, toolRows, maintNeeds, needsN, maintLine, maintTitle, downTitle, needRows } from '../app/v3/pages/box-needs.js';
import { nameAt, backupSay } from '../app/v3/pages/box-backups.js';
import { dayLong, relAt, whyFailed } from '../app/v3/pages/box-lib.js';

const src = f => readFileSync(new URL('../app/v3/pages/' + f, import.meta.url), 'utf8');
const NAMES = { default: 'Mira', depot: 'Depot', scout: 'Scout' };
const A = { agents: Object.keys(NAMES), agentName: a => NAMES[a] || a, agentTitle: () => 'Packs "orders" <now>', av: () => '<i></i>', href: (...p) => '#/' + p.filter(Boolean).join('/'), isAdmin: () => true };
const up = { gateway_running: true, gateway_state: 'running', gateway_platforms: { telegram: { state: 'connected' } } };
const job = (o = {}) => ({ id: 'j1', name: 'Stock count', profile: 'depot', enabled: true, last_status: 'error', last_error: 'stopped at step 1 of 3: the sheet was gone', last_run_at: new Date().toISOString(), ...o });

test('the reason an engine did not start is its log\'s newest word, and never a path, a key or a long dump', () => {
  assert.equal(startReason(['2026-01-02 03:04:05 ERROR gateway: The engine could not start: the port is taken', '2026-01-03 03:04:05 ERROR gateway: The engine could not start: the config file has a mistake on line 7.']), 'Its settings file has a mistake on line 7');
  assert.equal(startReason(['ERROR could not start: /srv/made-up/settings.env is missing']), '');
  assert.equal(startReason(['ERROR failed to start: bad key sk-abc123']), '');
  assert.equal(startReason(['ERROR cannot start: value ' + 'A1b2'.repeat(8)]), '');
  assert.equal(startReason(['ERROR could not start: <img src=x onerror=1>']), '');
  assert.equal(startReason(['ERROR could not start: ' + 'word '.repeat(60)]), '');
  assert.equal(startReason(['INFO all good']), '');
  assert.equal(startReason(null), '');
});

test('the log is only read for an agent that could not start, and a failed read leaves the reason out', async () => {
  const asked = [];
  const B = { ...A, h: async (p, a) => { asked.push([p, a]); throw new Error('no'); } };
  assert.deepEqual(await startReasons(B, { default: up, depot: up, scout: up }), {});
  assert.deepEqual(asked, []);
});

test('an agent that does not run comes before one that lost a channel; one that works has no row', () => {
  const rows = agentRows(A, { default: up, depot: { ...up, gateway_platforms: { telegram: { state: 'fatal' } } }, scout: null });
  assert.deepEqual(rows.map(r => r.agent), ['scout', 'depot']);
  assert.equal(rows[0].tone, 'neg');
  assert.match(rows[1].title, /^Depot's Telegram is down$/);
  assert.match(rows[1].acts, /Reconnect/);
  assert.equal(agentRows(A, { default: up, depot: up, scout: up }).length, 0);
});

test('the headline counts agents, and the line under it schedules, for none, one and more', () => {
  assert.deepEqual(downTitle(A, 0, 0), []);
  assert.deepEqual(downTitle(A, 1, 0), ['1 of 3 agents is down']);
  assert.deepEqual(downTitle(A, 2, 1), ['2 of 3 agents are down', '1 schedule failed']);
  assert.deepEqual(downTitle(A, 0, 2), ['2 schedules failed']);
});

test('a failed schedule says its name, the step and the repair; one that is fine has no row', () => {
  const [r] = scheduleRows(A, [job(), job({ id: 'j2', last_status: 'ok', last_error: null })], { open: true });
  assert.match(r.title, /^The stock count failed/i);
  assert.match(r.text, /^Depot's run stopped at step 1 of 3/);
  assert.match(r.acts, /Open the Schedule/);
  assert.match(r.acts, /Run Again/);
  assert.doesNotMatch(scheduleRows(A, [job()])[0].acts, /Open the Schedule/);
  assert.equal(scheduleRows(A, []).length, 0);
});

test('the late clock starts at 200 seconds and leaves schedules that are off alone', () => {
  assert.equal(lateRow(A, [job({ scheduler_heartbeat_age_s: 200 })]), null);
  assert.equal(lateRow(A, [job({ enabled: false, scheduler_heartbeat_age_s: 900 })]), null);
  assert.equal(lateRow(A, [job({ scheduler_heartbeat_age_s: 600 })]).title, 'Schedules start 10 minutes late');
});

test('a hook that is broken offers a command only when it is one plain file', () => {
  assert.equal(chmodOf({ command: '~/hooks/ping.sh' }), 'chmod +x ~/hooks/ping.sh');
  for (const command of ['~/a.sh; rm -rf ~', 'curl x | sh', '$(x)', '~/a b.sh', '']) assert.equal(chmodOf({ command }), '', command);
  const h = o => ({ event: 'post_llm_call', command: '~/hooks/ping.sh', allowed: true, executable: true, ...o });
  assert.equal(hookRows([h()]).length, 0);
  assert.match(hookRows([h({ executable: false })])[0].acts, /data-copy="chmod \+x/);
  assert.match(hookRows([h({ allowed: false })])[0].acts, />Approve</);
  const two = hookRows([h({ allowed: false }), h({ allowed: false, command: '~/hooks/pong.sh' })]);
  assert.equal(two.length, 1); assert.equal(needsN(two), 2);
  assert.doesNotMatch(two[0].acts, />Approve</);
  // a hook that cannot run is not also offered for approval
  assert.equal(hookRows([h({ allowed: false, executable: false })]).length, 1);
});

test('Maintenance: what failed first, then what is broken, the late clock, and what waits; the title counts them and the line names the first', () => {
  const cron = { jobs: [job({ scheduler_heartbeat_age_s: 600 })] };
  const hooks = [{ event: 'post_llm_call', command: '~/w.sh', allowed: false, executable: true }, { event: 'on_error', command: '~/b.sh', allowed: true, executable: false }];
  const { rows } = maintNeeds(A, { cron, hooks, au: null });
  assert.deepEqual(rows.map(r => r.kind + ' ' + r.tone), ['schedule neg', 'hook neg', 'late cau', 'hook cau']);
  assert.deepEqual(maintTitle(rows), ['4 things need you', '1 of them is a report that failed']);
  assert.deepEqual(maintTitle([]), ['The box is tidy', '']);
  assert.deepEqual(maintTitle([], true), ['Some checks did not answer', ''], 'a check that did not answer is not a tidy box');
  assert.match(maintTitle(rows.slice(0, 1))[0], /^The stock count failed/i, 'one thing is named, not counted');
  assert.equal(maintLine([]), '');
  assert.match(maintLine(rows), /^1 schedule failed, schedules start late, and 2 hooks need you$/);
});

test('a schedule that the tool check already names is listed once', () => {
  const au = { agents: [{ agent: 'depot', name: 'Depot', servers: [{ name: 's', label: 'Sheets', state: 'broken' }, { name: 't', label: 'Mail', state: 'repaired' }], jobs: [{ id: 'j1', name: 'Stock count', offer: true }] }], venvs: [] };
  const { rows, quiet } = maintNeeds(A, { cron: { jobs: [job()] }, hooks: [], au });
  assert.equal(rows.filter(r => r.kind === 'schedule').length, 1);
  assert.match(rows.find(r => r.kind === 'tool').acts, /Repair It/);
  assert.equal(quiet.length, 1);
  assert.equal(toolRows(A, null).rows.length, 0);
});

test('names, reasons and roles from the box are escaped in the rows', () => {
  const html = needRows(A, scheduleRows(A, [job({ name: '<b>x</b>', last_error: '<img src=x onerror=1>' })])) + needRows(A, hookRows([{ event: '<i>', command: '"><script>', allowed: false, executable: true }])) + needRows(A, agentRows(A, { default: null, depot: up, scout: up }));
  assert.doesNotMatch(html, /<b>x|<img|<script|<i>,|<now>/);
  assert.equal(needRows(A, []), '');
});

test('a backup has the day in its own name, whatever clock the reader has', () => {
  assert.equal(nameAt('aqeelos-2026-03-04-03-00.tar.gz.enc'), Date.parse('2026-03-03T20:00:00Z'));
  assert.ok(Number.isNaN(nameAt('photos.zip'))); assert.ok(Number.isNaN(nameAt(undefined)));
  assert.match(backupSay('aqeelos-2026-03-04-12-00.tar.gz.enc'), /^the backup from Wednesday 4 March, /);
  assert.match(backupSay('aqeelos-before-restore-2026-03-04-05-06-07.tar.gz'), /^the copy from before the restore of /);
  assert.equal(backupSay('odd-name'), 'the backup odd-name');
  assert.equal(backupSay(''), 'the backup');
});

test('"Last one at yesterday at 03:00" is gone: a day is never put behind another at', () => {
  assert.match(relAt(Date.now() - 864e5), /^yesterday at \d\d:\d\d$/);
  for (const f of ['box-overview.js', 'box-backups.js', 'box-updates.js', 'box-maintenance.js', 'box-running.js']) assert.doesNotMatch(src(f), /\bat \$\{(esc\()?relAt\(/, f);
  assert.equal(dayLong('nonsense'), '');
});

test('the backup list is read after the page knows the reader is an admin, and not at every look', () => {
  const js = src('box-backups.js');
  assert.ok(js.indexOf('!A.isAdmin()') > 0 && js.indexOf('!A.isAdmin()') < js.indexOf("A.ui('/backups/list'"));
  assert.match(js, /if \(key !== seen\) \{ seen = key; readList\(\); \}/);
  assert.equal(js.match(/A\.ui\('\/backups\/list'/g).length, 1);
});

test('a restore still takes two questions: Prepare first, then what changes', () => {
  const js = src('box-backups.js');
  assert.ok(js.indexOf("yes: 'Prepare'") < js.indexOf("A.ui('/backups/prepare'"));
  assert.equal(js.match(/A\.ui\('\/backups\/restore'/g).length, 1);
  assert.ok(js.indexOf('What the agents have now is kept on the box first.') < js.indexOf("A.ui('/backups/restore'"));
});

test('removing an SSH key asks first', () => {
  const js = src('box-access.js');
  assert.match(js, /yes: 'Remove', no: 'Cancel'/);
});

test('a bare server error becomes a sentence', () => {
  assert.equal(whyFailed(new Error('Server error')), 'The server answered with an error.');
  assert.equal(whyFailed(new Error('')), 'The server did not answer.');
  assert.equal(whyFailed('Connect Google first'), 'Connect Google first.');
});
