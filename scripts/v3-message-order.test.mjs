import test from 'node:test';
import assert from 'node:assert/strict';
import { outgoing } from '../app/v3/pages/drafts.js';

const scope = JSON.stringify(['viewer', 'computer', 'project', 'chat']);
function setup(t) {
  const data = Object.create(null);
  globalThis.localStorage = Object.defineProperties(data, {
    getItem: { value: k => data[k] ?? null }, setItem: { value: (k,v) => data[k] = v }, removeItem: { value: k => delete data[k] },
  });
  t.after(() => { delete globalThis.localStorage; });
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100 });
  return outgoing(scope, () => true);
}
test('presses behind a slow check are visible and retractable, Stop invalidates the whole unposted line', async t => {
  const box = setup(t), gate = Promise.withResolvers(), calls = [];
  const later = box.line(async (p, valid) => {
    await gate.promise;
    if (!valid()) return false;
    box.issue(p); calls.push(p.text); return true;
  }, () => true, () => false);
  const send = text => { const p = { text }; assert.ok(box.stage(p)); return later(p); };
  const first = send('inspect'); await send('backup'); await send('withdraw'); await send('replace');
  const rows = () => box.list().map(q => box.row(q)).filter(r => !r.sending);
  assert.deepEqual(rows(), []);
  t.mock.timers.tick(1000);
  assert.deepEqual(rows().map(r => r.text), ['backup','withdraw','replace']);
  assert.ok(rows().every(r => r.acts.some(([key]) => key === 'drop')));
  box.remove(box.list()[2]); box.pause();
  assert.deepEqual(rows().map(r => r.status), ['Paused','Paused','Paused']);
  gate.resolve(); await first; await later(); assert.deepEqual(calls, []);
  await send('after stop'); assert.deepEqual(calls, ['after stop']);
  await later(box.list()[0], null, true); assert.deepEqual(calls, ['after stop','inspect']);
});

test('a thousand interleaved presses, cuts, reconnects, Stops and withdrawals follow the visible order', async t => {
  const box = setup(t), engine = [], expected = [], waiting = [];
  let seed = 23121, online = false;
  const next = n => (seed = seed * 16807 % 2147483647) % n;
  const later = box.line(async p => {
    if (!online) return 'wait';
    box.issue(p); engine.push(p.text); return true;
  }, () => online, () => false);
  for (let i = 0; i < 1000; i++) {
    if (!next(4)) t.mock.timers.tick(1000);
    const action = next(10);
    if (action < 5) {
      const p = { text: 'request ' + i };
      assert.ok(box.stage(p)); waiting.push(p.text); await later(p);
    } else if (action === 5) online = false;
    else if (action === 6) {
      box.pause(); waiting.length = 0;
      for (const p of box.list()) { assert.equal(box.row(p).status, 'Paused'); box.remove(p); }
    } else if (action === 7 && waiting.length) {
      const n = next(waiting.length); box.remove(box.list()[n]); waiting.splice(n, 1);
    } else { online = true; await Promise.all([later(), later()]); }
    if (online) expected.push(...waiting.splice(0));
    assert.deepEqual(box.list().map(q => box.row(q).text), waiting);
    assert.deepEqual(engine, expected);
  }
  assert.ok(engine.length > 300); assert.equal(engine.length, new Set(engine).size);
});

import { messageDraft } from '../app/v3/pages/drafts.js';
test('each New owns its later presses and its next draft, including on reverse creation or reload', t => {
  setup(t);
  const start = '["viewer","pc","project",""]', destination = id => '["viewer","pc","project","' + id + '"]';
  const open = () => outgoing(start, () => true, undefined, undefined, undefined, true);
  const red = open(), blue = open();
  for (const [box, color] of [[red,'red'], [blue,'blue']]) {
    const draft = messageDraft(start, box.group);
    assert.equal(draft.read().text, '');
    draft.write(color, [], []);
    const item = { text: color };
    assert.ok(box.stage(item, draft)); draft.received(draft.key());
    assert.equal(box.group(), item.sendId);
    assert.ok(box.stage({ text: color + ' again' }));
    draft.write(color + ' notes', [], []);
    assert.deepEqual(box.list().map(x => x.text), [color, color + ' again']);
  }
  const reload = open(), untouched = messageDraft(start, reload.group);
  assert.equal(untouched.read().text, '');
  assert.equal(untouched.others().length, 2);
  assert.equal(reload.list().length, 4);
  assert.equal(reload.list().filter(reload.automatic).length, 0);
  untouched.write('no press', [], []);
  for (const [box, color] of [[blue,'blue'], [red,'red']]) {
    const dest = destination(color);
    box.move(dest);
    assert.ok(messageDraft(start, box.group).moveGroup(dest));
    assert.deepEqual(outgoing(dest, () => true).list().map(x => x.text), [color, color + ' again']);
    assert.equal(messageDraft(dest).read().text, color + ' notes');
    assert.equal(messageDraft(start, open().group).read().text, 'no press');
  }
  assert.equal(untouched.others().length, 0);
});

import { corrects } from '../app/v3/pages/chat-thread.js';
import { needsAfter } from '../app/v3/pages/code-thread.js';
test('the press identifies a correction before the run number exists and a lower permission always wins', () => {
  const p = { expectedRun: 'press', s: { allowAll: true } }, run = { payload: { sendId: 'press' }, allowAll: true };
  assert.ok(corrects(p, run, true));
  run.id = 'engine';
  assert.ok(corrects(p, run, true)); assert.ok(!corrects(p, run, false));
  assert.ok(!corrects(p, { ...run, done: true }, true));
  assert.ok(!corrects(p, { ...run, payload: { sendId: 'other' } }, true));
  const msg = { ...p, mode: 'full', runMode: 'full', how: 'steer' }, view = { sendId: 'press', id: 'engine', canSteer: true };
  assert.equal(needsAfter(msg, view, 'full', 'full'), false);
  assert.equal(needsAfter(msg, { ...view, sendId: 'another' }, 'full', 'full'), true);
  assert.equal(needsAfter(msg, view, 'full', 'ask'), true);
});

import { confirmed } from '../app/v3/pages/code-thread.js';
test('new evidence retires only its own row on history load, helper queue update or correction progress', () => {
  const chat = { messages: [{ sendId: 'start' }], after: [{ key: 'later' }] };
  const runs = [{ events: new Map([['progress', { type: 'steer', sendId: 'fix', state: 'sent' }]]) }];
  for (const id of ['start','later','fix']) assert.ok(confirmed(id, chat, runs));
  assert.ok(!confirmed('other', chat, runs));
  assert.ok(!confirmed(undefined, chat, runs));
  assert.ok(!confirmed('fix', chat, []));
});

import { chatReceipt } from '../app/v3/pages/chat-thread.js';
test('Chat needs a strictly covered press and can never forget evidence of a handoff', () => {
  const unknown = {state:'unknown', since:3000};
  for (const at of [undefined, null, 0, 2999, 3000, '3001']) assert.notEqual(chatReceipt({at},unknown).state, 'unknown');
  const p = {at:3001};
  for (const since of [undefined, null, 0, NaN, '3000']) assert.notEqual(chatReceipt(p, { ...unknown, since }).state, 'unknown');
  assert.equal(chatReceipt(p,unknown).state,'unknown');
  assert.equal(chatReceipt(p,{ state:'handed' }).state,'handed');
  assert.equal(chatReceipt(JSON.parse(JSON.stringify(p)),unknown).state,'handed');
  assert.equal(chatReceipt(p,{ state:'started' }).state,'started');
});

import { migratePicture } from '../app/v3/pages/pictures.js';
import { store } from '../app/v3/pages/drafts.js';
test('a legacy picture revision is shortened only after its owner-scoped transaction commits', async t => {
  setup(t);
  let abort = true, wrote;
  const before = globalThis.indexedDB;
  globalThis.indexedDB = { open() {
    const req = { result: { close() {}, transaction() {
      const tx = { objectStore: () => ({ put(blob, key) { wrote = { blob, key }; } }), error: Error('full') };
      queueMicrotask(() => abort ? tx.onabort() : tx.oncomplete()); return tx;
    } } };
    queueMicrotask(() => req.onsuccess()); return req;
  } };
  t.after(() => { if (before) globalThis.indexedDB = before; else delete globalThis.indexedDB; });
  const file = { name:'old.png', url:'data:image/png;base64,YWJj' }, draft = {text:'one', files:[{...file}]};
  store.set('revision', draft);
  const migrate = () => migratePicture('viewer', file, () => true, () => 'revision', store);
  await assert.rejects(migrate(), /full/);
  assert.deepEqual(store.get('revision'),draft); assert.equal(file.url,draft.files[0].url);
  abort = false; await migrate();
  assert.deepEqual(wrote.key,['viewer',file.picture]);
  assert.equal(wrote.blob.type,'image/png'); assert.equal(await wrote.blob.text(),'abc');
  assert.deepEqual(store.get('revision'),{text:'one',files:[{name:file.name,picture:file.picture}]});
  assert.equal(file.url, undefined); URL.revokeObjectURL(file.thumb);
});

import { toItems } from '../app/v3/pages/chat-thread.js';
test('steps keep the action and discard private fields before making any summary or details', () => {
  const args = { action: 'read', _aq_origin: ['private'], list: [{ n: 2, _aq_future: 'private' }], run: 'private' };
  const items = toItems([
    { role:'assistant', content:'', tool_calls:[{ id:'a', function:{ name:'notify', arguments:JSON.stringify(args) } }] },
    { role:'tool', tool_call_id:'a', content:JSON.stringify({ value:'OK', _aq_context:'private' }) },
  ]);
  assert.deepEqual(items[0].steps[0].args, { action:'read', list:[{ n:2 }] });
  assert.doesNotMatch(JSON.stringify(items), /private|_aq_/);
});
