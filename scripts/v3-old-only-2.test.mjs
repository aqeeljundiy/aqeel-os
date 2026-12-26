// The last functions only the classic design had (25 Dec 2026): what a Google account is for, Code in Usage, Team view said in
// words and in the chat, engine restarts in Activity, installing the Claude sign-in. No server: the pure parts and their requests.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
globalThis.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} }; globalThis.addEventListener ||= () => {};
globalThis.document ||= { documentElement: { classList: { contains: () => false, add() {}, remove() {}, toggle() {} }, style: {} }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, setAttribute() {}, append() {}, addEventListener() {} }), body: { append() {} } };
globalThis.matchMedia ||= () => ({ matches: false, addEventListener() {} });
const at = p => new URL('../app/v3/' + p, import.meta.url), src = p => readFileSync(at(p), 'utf8');
const [M, U, Act] = await Promise.all(['logins-more', 'usage', 'activity'].map(n => import(at(`pages/${n}.js`))));
const base = { act: async (_, f) => f(), agentName: a => ({ default: 'Donna', shop: 'Shop' })[a] || a, av: () => '', me: { id: 'u1' }, toast() {} };

test('What a Google account is for goes to every agent of it you may change, with each one\'s own file name', async () => {
  const sent = []; let form;
  const A = { ...base, mayEdit: a => a !== 'locked', form: async o => { form = o; return { label: ' Work ', note: ' Client emails ' }; }, ui: async (p, o) => { if (o.method === 'PUT') { sent.push([o.q.agent, o.body]); return { ok: true }; } return { accounts: o.q.agent === 'default' ? [{ name: '', email: 'Work@example.com', label: '', note: '' }, { name: 'x', email: 'other@example.com' }] : [{ name: 'shop', email: 'work@example.com', label: 'Shop', note: 'Orders' }] }; } };
  await M.purpose(A, { id: 'work@example.com', owner: 'default', users: [{ id: 'default' }, { id: 'shop' }, { id: 'locked' }] });
  assert.equal(form.fields[1].value, 'Orders', 'the note that is there is shown');
  assert.deepEqual(sent, [['default', { name: '', label: 'Work', note: 'Client emails' }], ['shop', { name: 'shop', label: 'Work', note: 'Client emails' }]]);
  let said = ''; await M.purpose({ ...A, toast: t => { said = t; }, form: () => assert.fail('nothing to name') }, { id: 'work@example.com', owner: 'locked', users: [] }); assert.match(said, /No agent you may change/);
});
test('Usage counts Code apart: runs by person, agent and project, and what agents did on computers', () => {
  const o = (runs, input) => ({ runs, input, output: 0, cache: 2e6 });
  assert.equal(U.codeUse(base, null), null); assert.equal(U.codeUse(base, { byPerson: {}, bridge: [] }), null);
  const [say, html] = U.codeUse(base, { byPerson: { u1: o(3, 5e6), u2: o(1, 9e6) }, byAgent: { '(no agent)': o(4, 14e6) }, byProject: { site: o(4, 14e6) }, people: { u2: { name: 'Sari' } }, bridge: [{ agent: 'shop', tool: 'project_read_file', what: '<b>.md', userName: 'Sari', device: 'Laptop', project: 'site', ok: false, note: 'outside the project', time: Date.now() }] });
  assert.match(say, /^4 runs in Code/); assert.ok(html.indexOf('Sari') < html.indexOf('You'), 'the most used first'); assert.match(html, /No agent/);
  assert.match(html, /Shop: read file &lt;b&gt;\.md/); assert.match(html, /Refused: outside the project/);
});
test('Activity says why agents restarted and that memory ran low, in plain words', () => {
  assert.match(Act.eventItem({ t: 1, kind: 'restart', why: 'restart from the app' }).text, /^Someone pressed Restart\. Channels reconnected/);
  assert.match(Act.eventItem({ t: 1, kind: 'restart-self', why: '' }).text, /on its own/); assert.match(Act.eventItem({ t: 1, kind: 'restart', why: 'new patch' }).text, /^New patch\. /);
  assert.equal(Act.eventItem({ t: 1, kind: 'memory', why: '91% of RAM in use' }).title, 'The AI box was low on memory'); assert.equal(Act.kindOf(Act.eventItem({ t: 1, kind: 'restart', why: '' })), 'other');
});
test('Team view is named for what it does, and everybody who chats is told', () => {
  const s = src('pages/settings.js'); assert.doesNotMatch(s, /A second model reads risky steps/); assert.match(s, /The main agent can review everyone’s chats for admins/);
  for (const f of ['pages/chat-composer.js', 'pages/chat-thread.js']) assert.match(src(f), /A\.teamView[^\n]*\n?[^\n]*\n?[^\n]*Admins can review chats here/);
  assert.match(src('frame.js'), /'\/supervision'/); assert.match(src('frame.js'), /'\/help\/peek'/);
});
test('A Claude sign-in on a server without the Claude app offers to install it first', () => {
  const s = src('pages/models-add.js'); assert.ok(s.indexOf("A.ui('/install/claude')") < s.indexOf('x = await F.start()')); assert.match(s, /'\/install\/claude', \{ body: \{\} \}/);
});
