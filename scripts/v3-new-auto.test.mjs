// aqeelOS, the new version (approved 23 Dec 2026): the other Automations pages and the Channels pages. Made-up names only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const v3 = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3');
const src = f => readFileSync(path.join(v3, 'pages', f), 'utf8');

test('Restart Agents asks first, in one place, and never restarts agents one by one', () => {
  const s = src('schedules.js'), u = src('automations-ui.js');
  assert.match(s, /if \(x\) restartAgents\(A\);/);
  assert.doesNotMatch(s, /agent\/restart/, 'the page restarts without asking again');
  // 23 Dec 2026: the question lives once, in app.js, for Schedules and for search
  assert.match(u, /export const restartAgents = A => A\.restartAll\(\);/);
  const app = readFileSync(path.join(v3, 'app.js'), 'utf8'), f = app.slice(app.indexOf('async function restartAll()')); assert.match(app, /A\.restartAll = \(\) => restartAll\(\);/);
  assert.ok(f.includes('A.confirm(') && f.includes("A.ui('/gateway/restart'"));
  assert.ok(f.indexOf('A.confirm(') < f.indexOf("A.ui('/gateway/restart'"), 'the question comes before the restart');
});
test('beside an open panel the schedules list hides the model and cost columns', () => {
  assert.match(src('automations.css'), /html\.drawer-open \.au-st \.c-model, html\.drawer-open \.au-st \.c-cost \{ display: none; \}/);
});
test('with no schedules there is one New Schedule button, and a member who may not make one gets none', () => {
  const s = src('schedules.js');
  assert.match(s, /stateCard\('No schedules yet\.', canMake \?/);
  assert.match(s, /A\.bar\(schedButtons\(A, false\)\);/);
});
test('a time is read the way people type it', async () => {
  const { typedTime } = await import('../app/v3/pages/automations-sched.js');
  for (const [a, b] of [['7', '07:00'], ['730', '07:30'], ['07:30', '07:30'], ['7.30', '07:30'], [' 21 15 ', '21:15'], ['24:00', ''], ['12:75', ''], ['noon', ''], ['', '']]) assert.equal(typedTime(a), b, a);
});
test('Run rules names what is not saved, and nothing when all is saved', async () => {
  const { unsaved } = await import('../app/v3/pages/automations-sched.js');
  const was = { perHour: 3, perDay: 20, quietPerHour: 1, stopFile: 'x', subjects: { dm: { perHour: 1, perDay: 2, quietPerHour: 0 } } };
  assert.deepEqual(unsaved(was, was), []);
  assert.deepEqual(unsaved({ ...was, perDay: 15 }, was), ['daily limit']);
  assert.deepEqual(unsaved({ ...was, subjects: { dm: { perHour: 2, perDay: 2, quietPerHour: 0 } } }, was), ['hourly limit for messages to people']);
  assert.deepEqual(unsaved({ ...was, subjects: { ...was.subjects, comment: { perHour: 1 } } }, was), ['limits for comments']);
});
test('a draft of a new schedule is kept per signed-in person and cleared once saved', () => {
  const s = src('automations-sched.js');
  assert.match(s, /'aq3-sched-draft-' \+ \(A\.me\?\.username \|\| ''\)/);
  assert.match(s, /if \(!editing\) keepDraft\(A, ''\);\n\s*A\.toast/);
});
test('Run rules says honestly what a pause does while the check is off, and keeps the pause file and both commands', () => {
  const s = src('automations-sched.js'), r = s.slice(s.indexOf('async function rules'));
  assert.match(r, /on \? 'Pausing stops every post at once/);
  for (const x of ["'touch ' + R.stopFile", "'rm ' + R.stopFile", 'data-r="stopFile"', 'data-r="checkUrl"', 'data-x="serial"', 'data-x="on"', 'data-act="alert"', 'data-act="kind"']) assert.ok(r.includes(x), x);
});
test('Sign In Again goes to the login the reason names, and nowhere when no sign-in is the cause', async () => {
  const { signInFor } = await import('../app/v3/pages/automations-ui.js');
  const A = { can: () => true, isAdmin: () => true, href: (...x) => '#/' + x.filter(Boolean).join('/') };
  const rows = [{ key: 'shop-one', name: 'Shopify' }, { key: 'mail', name: 'Gmail' }];
  assert.match(signInFor(A, 'The Shopify login for the shop expired.', rows).href, /shop-one/);
  assert.doesNotMatch(signInFor(A, 'The Shopify login for the shop expired.', []).href, /shop-one/);
  assert.equal(signInFor(A, 'It does not know which sheet to use.', rows), null);
  assert.equal(signInFor({ ...A, can: () => false }, 'The Shopify login for the shop expired.', rows), null, 'a member who may not open Logins gets no button');
});
test('the task board: what needs you first, one button per card, and never a button inside a button', () => {
  const k = src('kanban.js'), c = src('automations-kb.js');
  assert.match(k, /const ORDER = \['blocked', 'review', 'running', 'ready', 'scheduled', 'todo', 'triage', 'done', 'archived'\]/);
  const i = c.indexOf('<a class="au-card-t"'), cardHtml = c.slice(c.lastIndexOf('export ', i), c.indexOf('export const taskFoot'));
  assert.doesNotMatch(cardHtml, /role="button"/);
  assert.match(cardHtml, /<a class="au-card-t" href=/);
  assert.match(k, /if \(t\.closest\('\.au-card-fix'\)\) return;/);
  assert.match(k, /btn\('Start Ready Tasks'/, 'Start Ready Tasks left the page');
  for (const x of ["['lanes', 'By agent']", "['archived', 'Show archived']"]) assert.ok(k.includes(x), x + ' is missing from View');
});
test('one task: the reason and its three buttons on top, and only for someone who may change the agent', () => {
  const s = src('automations-task.js');
  assert.match(s, /acts: may \?/);
  for (const x of ['data-act="give"', "act: 'retry'", 'taskForm(A, all, { assignee: t.assignee, parent: t.id }']) assert.ok(s.includes(x), x);
  assert.doesNotMatch(s, /'Owner'/);
});
test('n8n and Runs itself keep every part', () => {
  const n = src('n8n.js'), r = src('selfruns.js');
  for (const x of ['All Workflows', 'Give It to Another Agent', 'Open in n8n']) assert.ok(n.includes(x), x);
  for (const x of ['Raise the Limit', 'Trusted people.', 'Refused lately.', 'Add a Trusted Person']) assert.ok(r.includes(x), x);
});
test('Channels: one name for every rule, and a check says what the engine said', () => {
  const s = src('channels.js');
  assert.match(s, /\['ask', 'People I approve'.*\['anyone', 'Anyone'.*\['ignored', 'Only people on its list'/);
  assert.doesNotMatch(s, /Nobody new/);
  assert.match(s, /j\.text \|\| \(j\.connected \?/, 'the check answers {connected, text}');
});
test('Channels: a token is tested without saving, and Decline is for one person', () => {
  const s = src('channels.js'), i = s.indexOf("if (b.dataset.act === 'test')"), t = s.slice(i, s.indexOf("if (b.dataset.act === 'save')", i));
  assert.ok(i > 0 && t.length > 50);
  assert.match(t, /\/channels\/test-token/);
  assert.doesNotMatch(t, /method: 'PUT'|save\(/, 'a test saves nothing');
  assert.match(s, /'\/channels\/decline-person', \{ body: \{ agent: p\.agent, platform: p\.platform, id: p\.user_id \} \}/);
  for (const x of ["act: 'decline-all'", 'Decline All', "act: 'approve'"]) assert.ok(s.includes(x), x);
});
test('Channels: nothing is said about the channels of an agent a member may not see', () => {
  assert.match(src('channels.js'), /const none = A\.agents\.filter\(a => \(A\.isAdmin\(\) \|\| \(a !== 'default' && A\.mayEdit\(a\)\)\)/);
});
test('Kirimdev: what is broken comes first, with one dark button and the right repair', async () => {
  const { needsOf } = await import('../app/v3/pages/kirimdev.js');
  const A = { agentName: a => ({ one: 'Agent One', two: 'Agent Two' })[a] || a };
  const line = (agent, business, x = {}) => ({ agent, business, connected: true, delivery: 'webhook', health: { api: { ok: true }, webhook: { state: 'ok' } }, ...x });
  const good = needsOf(A, { account: { ok: true }, lines: [line('one', 'Shop <b>')] }, []);
  assert.deepEqual(good, { broken: [], rows: [] });
  const bad = { api: { ok: true }, webhook: { state: 'failing', text: 'It could not deliver the last 6 messages.' } };
  const x = needsOf(A, { account: { ok: true }, reach: { ok: true }, lines: [line('one', 'Shop A'), line('two', 'Shop B', { health: bad })] }, [{ name: 'Shop C', phone: '+62 1', phoneNumberId: '9' }]);
  assert.deepEqual(x.broken, ['Shop B is not getting its messages.']);
  assert.match(x.rows[0].acts, /btn-dark.*data-act="hook" data-a="two"/); assert.doesNotMatch(x.rows[1].acts, /btn-dark/); assert.match(x.rows[1].acts, /data-pid="9"/);
  // the server reads a line with a broken webhook every 20 seconds, so its messages are late, not lost
  assert.deepEqual(needsOf(A, { account: { ok: true }, lines: [line('two', 'Shop B', { health: bad, delivery: 'poll' })] }, []).broken, ['Shop B gets its messages late.']);
  // a refused key is one problem, not one per line
  const k = needsOf(A, { account: { ok: false, why: 'key', text: 'Refused' }, lines: [line('one', 'A', { health: { api: { ok: false, why: 'key' } } }), line('two', 'B', { health: { api: { ok: false, why: 'key' } } })] }, []);
  assert.equal(k.rows.length, 1); assert.match(k.rows[0].acts, /Change Key/);
});
test('Kirimdev: questions stay before anything reaches a customer, and saving one thing never drops another', () => {
  const s = src('kirimdev.js');
  for (const x of ["title: 'Send this reply?'", "title: 'Answer every customer?'", "title: 'Release this chat?'", '`Disconnect ${l.business || l.persona}?`']) assert.ok(s.includes(x), x);
  assert.match(s, /until: x\.until, min: x\.min, on: x\.on/, 'a promo code keeps its end date');
  assert.match(s, /s\.testers \|\| l\?\.testers/, 'testers come with their numbers');
  assert.match(s, /people, dropOthers: false/);
  assert.match(s, /\[\{ days: w0\?\.days .*\.\.\.rest\]/, 'the days and the other hours windows stay');
  for (const x of ['Renew webhook secret', 'Send a test message', 'Pick a Group', 'Add a Tester', 'Add a Label', 'Highest card amount', 'Returning customers sheet', 'Card fee, in percent']) assert.ok(s.includes(x), x);
});
