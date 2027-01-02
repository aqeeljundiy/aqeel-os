// Flows in Chat and Code (2 Jan 2027, app/v3/pages/flow-host.js): which answers show a flow's card, and how a message says which flow it is about.
// Run: node --test scripts/flows-seams.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flowsOf, mend, aboutLine, aboutOf, keepFlow, keptFlow, flowChats } from '../app/v3/pages/flow-host.js';
import { toItems } from '../app/v3/pages/chat-thread.js';

const src = f => readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8');
const step = (action, o = {}) => ({ tool: 'mcp_aqeelos_notify_flows', done: true, args: { action }, out: '{"sketch":{"flow":"fl_leads01","name":"New leads"}}', ...o });

test('an answer shows a card for a flow it made, changed or tried out, once, and for nothing else', () => {
  assert.deepEqual(flowsOf([step('draft'), step('change'), step('test', { out: 'fl_b2: tried' })]), ['fl_leads01', 'fl_b2']);
  for (const a of ['help', 'list', 'get', 'runs']) assert.deepEqual(flowsOf([step(a)]), [], a);
  assert.deepEqual(flowsOf([step('draft', { failed: true }), step('draft', { done: false }), step('draft', { out: 'nothing' }), { ...step('draft'), tool: 'workflows' }]), []);
  assert.deepEqual(flowsOf(undefined), []);
});

test('a draft the agent put right itself is no failure to read about, one it never got right is', () => {
  const bad = () => step('change', { failed: true, out: 'a6 is not there' }), fail = l => l.filter(s => s.failed).length;
  let l = [bad(), bad(), step('change')]; mend(l); assert.equal(fail(l), 0); assert.deepEqual(flowsOf(l), ['fl_leads01']);
  l = [step('change'), bad()]; mend(l, true); assert.equal(fail(l), 0, 'still working on it'); assert.deepEqual(flowsOf([l[1]]), []); mend(l); assert.equal(fail(l), 1);
  l = [bad(), step('get'), { ...step('change'), done: false }]; mend(l); assert.equal(fail(l), 1, 'reading is not a repair');
  l = [{ tool: 'terminal', done: true, failed: true, args: {} }, step('change')]; mend(l); assert.equal(fail(l), 1, 'only the flow tool');
  const call = (id, a) => ({ role: 'assistant', content: '', tool_calls: [{ id, function: { name: 'mcp_aqeelos_notify_flows', arguments: JSON.stringify({ action: a }) } }] }), res = (id, content) => ({ role: 'tool', tool_call_id: id, content });
  const [, ai] = toItems([{ role: 'user', content: 'x' }, call('1', 'change'), res('1', '{"flow":"fl_a","error":"a6 is not there"}'), call('2', 'change'), res('2', '{"flow":"fl_a"}'), { role: 'assistant', content: 'Done' }]);
  assert.equal(ai.result.failed, 0); assert.equal(ai.steps.length, 2);
});

test('a message about a flow names it in the line that every list, title and search already hides, and the bubble shows only the words', () => {
  const line = aboutLine({ id: 'fl_leads01', name: 'New, "leads" [May] (test)\nx' });
  assert.deepEqual(aboutOf(line), { id: 'fl_leads01', name: 'New "leads" May test x' });
  const [u] = toItems([{ role: 'user', content: `[Use these tools for this: Sheets, ${line}]\n\nmake it 80`, timestamp: 1 }]);
  assert.equal(u.text, 'make it 80'); assert.deepEqual(u.tools, ['Sheets']);
  assert.equal(aboutOf('Sheets'), null); assert.match(aboutLine({ id: 'fl_x' }), /^flows for this flow \(fl_x\)$/);
});

test('Change in Chat hands the flow to that agent\'s chat once', () => {
  keepFlow({ id: 'fl_a', agent: 'donna' }); assert.equal(keptFlow('donna').id, 'fl_a'); assert.equal(keptFlow('donna'), null);
  keepFlow({ id: 'fl_a', agent: 'donna' }); assert.equal(keptFlow('hanna'), null);
});

test('the bolts in the chat list: asked once a minute, per person, and a refusal shows none', async () => {
  let n = 0; const A = { me: { id: 'a' }, ui: async () => { n++; return { flows: [{ chat: 'c1' }, { chat: '' }, {}] }; } };
  assert.deepEqual([...await flowChats(A, 'donna')], ['c1']); await flowChats(A, 'donna'); assert.equal(n, 1);
  const B = { me: { id: 'b' }, ui: async () => { throw Error('no'); } }; assert.equal((await flowChats(B, 'donna')).size, 0, 'never what the person before saw');
});

test('chat and code load the flows screens only when a flow is there', () => {
  for (const f of ['pages/chat.js', 'pages/chat-thread.js', 'pages/chat-screen.js', 'pages/code-panel.js', 'pages/flow-host.js']) assert.doesNotMatch(src(f), /^import .*flow-(tab|cards|picture|pick)/m, f);
  assert.match(src('pages/flow-host.js'), /import\('\.\/flow-tab\.js'\)/); assert.match(src('pages/flow-host.js'), /import\('\.\/flow-cards\.js'\)/);
});
