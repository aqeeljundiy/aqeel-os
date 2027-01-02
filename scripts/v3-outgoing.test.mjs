import test from 'node:test';
import assert from 'node:assert/strict';
import { messageRow, deliveryRows } from '../app/v3/pages/chat-ui.js';
import { outgoing, messageDraft, limitedPermission } from '../app/v3/pages/drafts.js';

const scope = (user = 'one', chat = 'old') => JSON.stringify([user, 'pc', 'project', chat]);
function setup(t) {
  const data = Object.create(null);
  globalThis.localStorage = Object.defineProperties(data, {
    getItem: { value: k => data[k] ?? null }, setItem: { value: (k,v) => data[k] = v }, removeItem: { value: k => delete data[k] },
  });
  t.after(() => { delete globalThis.localStorage; });
  return outgoing(scope(), () => true);
}
test('an interrupted press stays paused across documents, scoped to the right account and chat', async t => {
  const a = setup(t), p = { text: 'fix', model: 'model', mode: 'ask', attachments: [{ id: 'file' }] };
  assert.ok(a.stage(p));
  const sent = a.row(a.list()[0]);
  assert.equal(sent.text, 'fix'); assert.equal(sent.status, 'Sending'); assert.ok(sent.sending);
  const { outgoing: otherPage } = await import('../app/v3/pages/drafts.js?other');
  const b = otherPage(scope(), () => true);
  const paused = b.row(b.list()[0]);
  assert.equal(paused.text, 'fix'); assert.equal(paused.status, 'Paused'); assert.ok(!paused.sending);
  for (const s of [scope('two'), scope('one', 'new')]) assert.deepEqual(outgoing(s, () => true).list(), []);
  await a.dispatch(p, () => 'wait');
  assert.ok(a.automatic(p)); assert.ok(!b.automatic(b.list()[0]));
  const stale = a.list()[0];
  await b.dispatch(b.list()[0], q => { assert.equal(q.sendId, p.sendId); return true; });
  assert.equal(await a.dispatch(stale, () => assert.fail()), false);
  assert.deepEqual(a.list(), []);
});
test('a failed admission and the next draft survive separately until that exact receipt', async t => {
  const a = setup(t), p = { text: 'fix' }, draft = messageDraft(scope());
  draft.write('fix',[],[]); assert.ok(a.stage(p)); draft.received(draft.key());
  let release;
  const pending = a.dispatch(p, () => new Promise(resolve => { release = resolve; }));
  draft.write('next', [{ name: 'cart.png', id: '1' }], []);
  assert.equal(await a.dispatch(a.list()[0], () => assert.fail()), false);
  release(false); assert.equal(await pending, false);
  const failed = a.list()[0];
  assert.equal(a.row(failed).text, 'fix'); assert.equal(a.row(failed).status, 'Not sent');
  assert.equal(failed.text, 'fix'); assert.equal(failed.sendId, p.sendId);
  await a.dispatch(failed, () => true);
  assert.equal(a.list().length, 0); assert.equal(draft.read().text, 'next');
  assert.equal(draft.read().attachments[0].id, '1');
});
test('edit parks an occupied draft and a full store cannot start a send', t => {
  setup(t);
  const d = messageDraft(scope());
  d.write('next', [], []); d.write('failed', [], [], {}, null);
  assert.equal(d.others()[0].value.text, 'next'); assert.equal(d.read().text, 'failed');
  const full = outgoing(scope(), () => true, { get() {}, set() {} });
  assert.equal(full.stage({text:'blocked'}),false);
});
test('a duplicate loses the race, discard wins before reconnect, sign-out blocks a late failure', async t => {
  setup(t);
  let current = true;
  const a = outgoing(scope(), () => current);
  const p = {text:'offline'};
  a.stage(p); await a.dispatch(p, () => 'wait');
  const stale = a.list()[0];
  a.remove(p);
  assert.equal(await a.dispatch(stale, () => assert.fail()), false);
  a.stage(p);
  await a.dispatch(p, (q, valid) => { current = false; for (const k of Object.keys(localStorage)) delete localStorage[k]; assert.ok(!valid()); return false; });
  assert.deepEqual(Object.keys(localStorage), []);
});
test('a replay takes the lesser permission in either direction', () => {
  const modes = ['plan','ask','auto','full'];
  for (const [i,a] of modes.entries()) for (const [j,b] of modes.entries()) assert.equal(limitedPermission(a,b),modes[Math.min(i,j)]);
  assert.equal(limitedPermission(undefined,'full'),'plan');
});

import { approvalReason, waitingActions } from '../app/v3/pages/code-thread.js';
import { agentRefusal, leftOutNote, waitingCancellation } from '../app/v3/pages/code-api.js';
import { modelName } from '../app/v3/pages/chat-ui.js';
import { publishWarning } from '../app/v3/pages/code-publish.js';
test('a failed check, a refusal, changed access and expiry have distinct explanations', () => {
  assert.equal(approvalReason('check_failed'),'Could not check your access.');
  assert.equal(new Set(['declined','access_changed','expired','check_failed'].map(approvalReason)).size, 4);
  assert.match(agentRefusal('You can’t use that agent.'),/another agent.*owner/);
  assert.equal(agentRefusal('Other error'),'');
  assert.deepEqual(waitingActions({unconfirmed:true,hidden:true,error:'unknown'}),[['copy','Copy'],['drop','Discard']]);
});
test('Chat and Code use readable model names without losing the model variant', () => {
  assert.equal(modelName('claude-opus-5-5'), 'Opus 5.5');
  assert.equal(modelName('gpt-6-sol'), 'GPT 6 Sol');
  assert.equal(modelName('gemini-3.8-flash'), 'Gemini 3.8 Flash');
});
test('only Discard on an unconfirmed handoff can remove the server copy after delivery began', () => {
  const item = { id: 'one', error: 'unknown', hidden: true, prompt: 'private' };
  assert.deepEqual(waitingCancellation('pc', item), { pc: 'pc', id: 'one' });
  assert.deepEqual(waitingCancellation('pc', { ...item, unconfirmed: true }), { pc: 'pc', id: 'one', discard: true });
});
test('one publish decision names risky, missing and omitted files. Archive notices refer to included files', () => {
  const ask = {files:['config.json'], missing:['build/site.js'], leftOut:{ignored:['build'], private:['.env'],unreadable:['data']}, proof:'opaque'};
  const msg = publishWarning(ask);
  assert.doesNotMatch(msg, /publish (it )?anyway/i);
  for(const name of ['config.json may hold a key.', 'build/site.js', '.env', 'data']) assert.ok(msg.includes(name));
  assert.ok(!msg.includes(ask.proof));
  assert.equal(publishWarning({ removed: ['images/cart.svg'] }), 'This update removes images/cart.svg.');
  assert.equal(publishWarning({ removed: [] }), '');
  assert.equal(publishWarning({}), '');
  assert.equal(leftOutNote({notice:['config.json']}),'Included files that may hold a key · config.json');
});

import { restoring } from '../app/v3/pages/drafts.js';
test('an unfinished upload follows the draft through navigation without touching newer text', async t => {
  setup(t);
  const draft = messageDraft(scope()), file = {name:'cart.png',size:76};
  let release;
  file.ready = new Promise(resolve => { release = resolve; });
  draft.track(file, () => true);
  draft.write('cart', [file], []);
  const again = messageDraft(scope());
  const other = restoring(again.read().attachments[0], () => {});
  assert.equal(other,file);
  again.write('invoice', [other], []);
  file.id = '1'.repeat(36)+'.png'; release(); await file.ready;
  const final = messageDraft(scope()).read();
  assert.equal(final.text,'invoice');assert.equal(final.attachments[0].id,file.id);
  assert.equal(final.attachments[0].pending,undefined);
});

test('a read-only chat hands off just the refused item and retains it if the destination cannot save', async t => {
  const source = setup(t), to = scope('one', 'new'), destination = outgoing(to, () => true);
  const p = { text: 'follow up' }, sibling = { text: 'later' };
  assert.ok(source.stage(p)); assert.ok(source.stage(sibling));
  const start = { ...p, from: { id: 'old' } };
  assert.ok(destination.stage({ ...start }));
  assert.equal(source.transfer(start, to), false);
  assert.ok(source.same(p));
  destination.remove(destination.list()[0]);
  assert.ok(source.transfer(start, to));
  assert.deepEqual(source.list(), [sibling]);
  const [saved] = destination.list();
  assert.equal(saved.sendId, p.sendId); assert.equal(saved.from.id, 'old');
  await destination.dispatch(saved, () => true);
  assert.deepEqual(destination.list(), []); assert.deepEqual(source.list(), [sibling]);
});

import { editTarget, toItems } from '../app/v3/pages/chat-thread.js';
test('restoring an edit and rewinding identify the same turn after history changes', () => {
  const original = 'repeat', row = (id, timestamp, content = original) => ({ role: 'user', id, timestamp, content });
  const items = toItems([row('a', 100), row('b', 200), row(null, 300), row('c', 400, 'next')]);
  assert.equal(editTarget(items, { original, turn: 'b' }), items[1]);
  assert.equal(editTarget(items, { original, turn: 300 }), items[2]);
  assert.equal(editTarget(items.slice(2), { original, turn: 'b' }), null);
  assert.equal(editTarget(items, { original: 'changed', turn: 'b' }), null);
  assert.equal(editTarget(items, { original, turns: 3 }), null);
  assert.equal(editTarget(items.slice(2), { original, turns: 3 }), items[2]);
  assert.equal(editTarget([...items, items[2]], { original, turn: 300 }), null);
});

import { needsAfter, turnMoved, followsTurn } from '../app/v3/pages/code-thread.js';
test('a correction can reach only its bound run within the permission at retry', () => {
  const item = { expectedRun: 'initial', how: 'steer', mode: 'full', runMode: 'full' };
  const view = { id: 'initial', canSteer: true };
  assert.equal(needsAfter(item, view, 'full', 'full'), false);
  assert.equal(needsAfter(item, view, 'full', 'plan'), true);
  assert.equal(needsAfter(item, { ...view, id: 'other' }, 'ask', 'full'), true);
  assert.equal(needsAfter(item, null, null, 'full'), true);
  assert.equal(needsAfter({ ...item, expectedRun: null }, view, 'full', 'full'), true);
  assert.equal(needsAfter(item, { ...view, canSteer: false }, 'full', 'full'), true);
});
test('a text refused because its turn just ended follows that turn, never one that failed or was stopped after the press', () => {
  const run = (state, more) => ({ view: { state }, ...more });
  for (const state of ['running', 'waiting', 'complete']) assert.ok(followsTurn(run(state), 5));
  for (const state of ['failed', 'stopped', 'stopping']) assert.ok(!followsTurn(run(state), 5));
  for (const state of ['running', 'complete', 'stopped']) {
    assert.ok(!followsTurn(run(state, { stopping: true, stoppedAt: 9 }), 5), 'pressed, then stopped');
    assert.ok(followsTurn(run(state, { stopping: true, stoppedAt: 3 }), 5), 'stopped, then pressed');
  }
});
test('the page knows the sentences the computer refuses a finished turn with', async () => {
  const { readFile } = await import('node:fs/promises');
  const said = (await Promise.all(['turns', 'engine', 'workspace-api'].map(f => readFile(new URL(`../code/${f}.mjs`, import.meta.url), 'utf8')))).join('\n')
    .match(/(?<=throw Error\(')(?:Use After|This turn finished)[^']*/g);
  const moved = said.filter(text => turnMoved({ message: text }));
  assert.deepEqual([...new Set(moved)].sort(), ['This turn finished. Send the message again.', 'Use After to send this message.']);
  for (const text of ['This turn changed. Check the chat.', 'This message is no longer waiting.', 'Use After to send your message. Ask the owner.', 'Failed to fetch'])
    assert.ok(!turnMoved({ message: text }), text);
});
test('Chat migrates old lists once with ids the receipt endpoint accepts', t => {
  const a = setup(t), key = 'aq3-keep:code-waiting:' + scope();
  localStorage.setItem(key, JSON.stringify([{ text: 'old' }, { text: 'new' }]));
  assert.ok(a.migrate(key)); assert.equal(localStorage.getItem(key), null);
  const ids = a.list().map(q => q.sendId);
  assert.equal(new Set(ids).size, 2);
  for (const id of ids) assert.match(id, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  assert.ok(a.migrate(key)); assert.deepEqual(a.list().map(q => q.sendId), ids);
});
test('a second tab can observe sending only after the sender holds its lock', async t => {
  const a = setup(t), p = { text: 'one' }, held = [];
  assert.equal(a.stage(p), true);
  assert.equal(a.list()[0].state, 'staged');
  const locks = { async request(name, options, fn) {
    assert.equal(a.list()[0].state, 'staged');
    if (!fn) fn = options;
    held.push(name);
    try { return await fn({ name }); } finally { held.pop(); }
  } };
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  t.after(() => { delete navigator.locks; });
  await a.dispatch(p, () => {
    assert.match(held[0], /^aq3-admit:/);
    assert.equal(held[1], 'aq3-send:' + p.sendId);
    assert.equal(a.list()[0].state, 'sending');
    return true;
  });
  assert.deepEqual(held, []);
  assert.deepEqual(a.list(), []);
});
test('one admission at a time, preserving each press and its revision even during rewind', async t => {
  const a = setup(t), draft = messageDraft(scope()), calls = [];
  draft.write('revision', [], []); const first = { text: 'revision' }, id = messageDraft(scope()).sendId();
  assert.ok(a.stage(first, draft)); assert.equal(first.sendId, id);
  draft.received(draft.key());
  let release;
  const one = a.dispatch(first, () => new Promise(ok => { calls.push('rewind'); release = ok; }));
  draft.write('next', [], []); const next = { text: 'next' };
  assert.ok(a.stage(next, draft)); assert.notEqual(next.sendId, first.sendId);
  const two = a.dispatch(next, p => { calls.push(p.text); return true; });
  assert.deepEqual(calls, ['rewind']); assert.equal(a.list().length, 2);
  release(false); await Promise.all([one,two]);
  assert.deepEqual(calls, ['rewind','next']); assert.equal(a.list()[0].sendId, first.sendId);
});

import { recoverAfter, draftCopies } from '../app/v3/pages/drafts.js';
import { unsent, forget, ownDrafts } from '../app/v3/snap.js';
import { updateNeeded } from '../app/v3/pages/code-bell.js';
test('a lost response is resolved by receipt, including a refusal and an uncertain handoff', async t => {
  setup(t);
  let state, accepted = 0;
  const a = outgoing(scope(), () => true, undefined, async () => ({ state }), () => { accepted++; });
  const send = p => a.dispatch(p, async item => { a.issue(item); throw TypeError('connection lost'); });
  const item = { text: 'once' };
  a.stage(item); state = 'handed'; await send(item);
  assert.equal(item.state, 'uncertain'); assert.deepEqual(a.row(item).acts.map(x => x[0]), ['check','copy','drop']);
  assert.equal(await a.review(item), false);
  assert.equal(item.state, 'uncertain'); assert.deepEqual(a.row(item).acts.map(x => x[0]), ['check','copy','again','drop']);
  state = 'unknown'; assert.equal(await a.review(item), true); assert.equal(item.state, 'failed');
  const id = item.sendId;
  state = 'started'; await send(item);
  assert.equal(item.sendId,id); assert.equal(accepted,1); assert.deepEqual(a.list(),[]);
});
test('expired sign-in preserves an After edit, a completed item moves it exactly once and explicit sign-out clears it', t => {
  setup(t); ownDrafts('one');
  const key = JSON.stringify([...JSON.parse(scope()),'task']);
  const draft = draftCopies(key, null, 'after');
  draft.write({text:'keep me'});
  const box = messageDraft(scope()); box.write('current',[],[]);
  assert.equal(unsent('one'),2); assert.equal(unsent('two'),0);
  forget(false);
  assert.equal(draft.read().text,'keep me');
  ownDrafts('one');
  assert.equal(recoverAfter(scope(),[{key:'task'}]),0);
  assert.equal(recoverAfter(scope(),[]),1);
  assert.equal(recoverAfter(scope(),[]),0);
  assert.equal(box.others()[0].value.text,'keep me'); assert.equal(box.read().text,'current');
  forget(); assert.equal(unsent('one'),0);
});
test('a computer that needs a newer protocol says which side to update before a send', () => {
  assert.match(updateNeeded({ requiredProtocol:7, protocol:6, sendVersion:1, reviewVersion:1 }), /^Code updates itself on this computer within half an hour/);
  assert.equal(updateNeeded({ requiredProtocol:7, protocol:7, sendVersion:1, reviewVersion:1 }), '');
});

test('a local press leaves the queue display to the bubble, keeping a delayed status only until it appears', t => {
  const a = setup(t), p = { text: 'Move it.' };
  assert.ok(a.stage(p));
  let hint;
  const ta = { parentElement: { querySelector: () => hint }, after: el => { hint = el; } };
  const old = globalThis.document;
  globalThis.document = { createElement: () => ({ isConnected: true, dataset: {}, setAttribute() {}, remove() { hint = null; } }) };
  t.after(() => { if (old) globalThis.document = old; else delete globalThis.document; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const draw = id => deliveryRows(ta, a.list().map(p => a.row(p)), key => key === id);
  assert.deepEqual(draw(p.sendId), []); assert.ok(!hint);
  assert.deepEqual(draw(), []); t.mock.timers.tick(999); assert.ok(!hint.textContent);
  draw(); t.mock.timers.tick(1); assert.equal(hint.textContent, 'Sending');
  assert.deepEqual(draw(p.sendId), []); assert.ok(!hint); assert.ok(a.same(p));
});
test('Chat and Code use the same separate text, state and named actions even for a long correction', t => {
  const a = setup(t), text = '<button>' + 'word '.repeat(100) + 'end.';
  const p = { state: 'failed', text, reason: 'Try again', sendId: '1' };
  const row = a.row(p, { after: 'The original job ended.', target: 'Plan only' });
  for (const n of [undefined, 0]) {
    const html = messageRow(row, n);
    assert.match(html, /&lt;button&gt;.*end\.<\/button>/);
    assert.match(html, /class="cx-state".*Not sent\. Plan only\. The original job ended/);
    assert.match(html, />Send after<\/button>/); assert.doesNotMatch(html, /Try again|end\. ·/);
    assert.match(html, /aria-label="Discard"/); assert.match(html, n == null ? /data-q="drop"/ : /data-bar="0:drop"/);
  }
  assert.equal(row.full, text + '\n\nNot sent. Plan only. The original job ended.');
  assert.doesNotMatch(messageRow(a.row({ ...p, state: 'uncertain' }), 1), />Send again</);
  const unknown = messageRow(a.row({ ...p, state: 'uncertain', checked: true }), 1);
  for (const name of ['Check status', 'Copy', 'Discard']) assert.ok(unknown.includes('aria-label="' + name + '"'));
  assert.match(unknown, /May have started\. Check the chat\./); assert.match(unknown, />Send again</);
});
