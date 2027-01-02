// A message sent in the first seconds, before the model list is here, goes by itself when the list arrives (2 Jan 2027: it
// was refused, and the model menu took the keys of the next words). Chat and Code take the press the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outgoing } from '../app/v3/pages/drafts.js';
import { apart } from '../app/v3/pages/chat-thread.js';

const src = f => readFileSync(new URL('../app/v3/pages/' + f, import.meta.url), 'utf8');
const scope = JSON.stringify(['one', 'pc', 'project', 'new']);
function store(t) {
  const data = Object.create(null);
  globalThis.localStorage = Object.defineProperties(data, {
    getItem: { value: k => data[k] ?? null }, setItem: { value: (k, v) => data[k] = v }, removeItem: { value: k => delete data[k] },
  });
  t.after(() => { delete globalThis.localStorage; });
}

test('it stands in the line while the list loads, and is delivered with the model the list gave', async t => {
  store(t);
  for (const fresh of [true, false]) {
    const box = outgoing(scope, () => true, undefined, undefined, undefined, fresh), p = { text: 'first', s: { body: {}, choice: null }, early: true };
    let here; const list = new Promise(r => { here = r; }), got = [];
    assert.ok(box.stage(p, null));
    const later = box.line(async (q, valid, prepare) => { assert.ok(await prepare()); got.push([q.text, q.s.body.model, q.early]); return true; }, () => true, () => false);
    const done = later(p, async () => { await list; Object.assign(p.s, { body: { model: 'kite' }, choice: { model: 'kite' } }); delete p.early; return true; });
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(got, []);
    const row = box.row(box.list()[0]);
    assert.equal(row.text, 'first'); assert.equal(row.status, 'Waiting for the model list');
    assert.deepEqual(row.acts.map(a => a[0]), ['copy', 'drop']);
    here(); await done;
    assert.deepEqual(got, [['first', 'kite', undefined]]);
    assert.deepEqual(box.list(), []);
  }
});

test('a list without a usable model keeps the message and says so', async t => {
  store(t);
  const box = outgoing(scope, () => true), p = { text: 'first', early: true };
  box.stage(p, null);
  const later = box.line(async (q, valid, prepare) => { if (!await prepare()) throw Error('Choose an available model.'); return true; }, () => true, () => false);
  await later(p, async () => null);
  const row = box.row(box.list()[0]);
  assert.equal(row.status, 'Not sent'); assert.match(row.note, /Choose an available model/);
  assert.ok(row.acts.some(a => a[0] === 'edit'));
});

test('only a list that is here can refuse a press, and the model is never guessed', () => {
  const chat = src('chat-composer.js'), code = src('code-comp.js');
  assert.match(chat, /if \(!s\.choice && info\.models\) \{ A\.toast\('Choose an available model or refresh the list\.', 'neg'\)/);
  // a chosen model that is gone must not turn into the agent's own one
  assert.match(chat, /return settle\(s\) && allowedModel\(info\.models, s\.choice\);/);
  assert.match(chat, /info\.models = null; info\.ready = fresh\.ready\.then/, 'a refresh counts as loading too');
  assert.match(code, /const early = !pick\?\.m && !!x\.busy && !x\.list\.length;\n\s+if \(!pick\?\.m && !early\) return A\.toast\(noModel\(\), 'neg'\);/);
  assert.match(code, /const now = found\(\); if \(!now\?\.m\) throw Error\(noModel\(\)\);/);
});

test('the model is the one of the press: not one chosen while its files go up, and not left open when the computer is off', () => {
  const chat = src('chat-composer.js'), i = chat.indexOf('await info.ready; if (settle(s))'), j = chat.indexOf('await Promise.all(files.map(a => a.ready));\n      payload.files');
  assert.ok(i > 0 && j > i);
  const thread = src('code-thread.js'), off = thread.slice(thread.indexOf('if (pc.sendVersion == null) return false;'), thread.indexOf('await C.wait(pc'));
  assert.match(off, /if \(!p\.provider\) \{ const \{ m, effort \} = comp\.choice\(osModels\(session, pc, p\.agents\?\.\[0\] \|\| ''\)\.list\); if \(!m\) throw Error\('Choose an available model\.'\)/);
});

test('the answer to a correction does not stick to the words before it', () => {
  assert.equal(apart('1\n2\nready' + 'second', 'second'), '1\n2\nready\n\nsecond');
  for (const [all, last] of [['second', 'second'], ['one\n\nsecond', 'second'], ['\nsecond', 'second'], ['one two', ''], ['one two', undefined], ['one two', 'three']]) assert.equal(apart(all, last), all);
});

// 2 Jan 2027, seen on a slow line: the Flows page stood empty for 18 s, each of its files asked for after the one before it
test('Flows asks for its files together and says that it loads', () => {
  assert.match(src('flow-host.js'), /Promise\.all\(\[import\('\.\/flow-tab\.js'\), import\('\.\/flow-picture\.js'\), import\('\.\/flow-pick\.js'\), import\('\.\/system-lib\.js'\), A\.css\('\.\.\/flow'\)\]\)/);
  const page = src('flows.js');
  assert.match(page, /preCard\('Loading flows'\)/);
  assert.doesNotMatch(page, /await A\.css/);
});

test('what an answer adds to the chat you are in is read, not new', () => {
  const js = src('chat.js');
  assert.match(js, /if \(sid && answered\) \{ const s = got\.find\(x => includesSession\(x, sid\)\); if \(s\) read\(sid, sessionRow\(s, sid\)\.message_count\); \}/);
  assert.match(js, /onChanged: \(\) => \{ answered = true;/);
  assert.ok(js.indexOf('read(sid, sessionRow(s, sid)') < js.indexOf('save(); draw();'), 'before the list is drawn, so the mark never flashes');
});
