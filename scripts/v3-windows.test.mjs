import test from 'node:test';
import assert from 'node:assert/strict';
import { outgoing, draftCopies } from '../app/v3/pages/drafts.js';
import { repeatNew, openDraft } from '../app/v3/pages/chat-ui.js';
import { timingRow } from '../app/v3/pages/chat-composer.js';
import * as chat from '../app/v3/pages/chat-thread.js';

// Node 22 has no Web Locks. The browser's rules this page uses: in order, shared or alone, a list of who holds what.
if (!navigator.locks) {
  const held = [], waiting = [];
  const free = l => !held.some(h => h.name === l.name && (h.mode === 'exclusive' || l.mode === 'exclusive'));
  function grant() {
    for (const l of [...waiting]) {
      if (!free(l) || waiting.slice(0, waiting.indexOf(l)).some(w => w.name === l.name)) continue;
      waiting.splice(waiting.indexOf(l), 1); held.push(l);
      Promise.resolve().then(() => l.fn(l)).finally(() => { held.splice(held.indexOf(l), 1); queueMicrotask(grant); }).then(l.done, l.fail);
    }
  }
  const locks = {
    request(name, options, fn = options) {
      const l = { name, mode: options.mode || 'exclusive', fn };
      if (options.ifAvailable && (!free(l) || waiting.some(w => w.name === name))) return Promise.resolve(fn(null));
      return new Promise((done, fail) => { waiting.push(Object.assign(l, { done, fail })); grant(); });
    },
    query: async () => ({ held: held.map(({ name, mode }) => ({ name, mode })) }),
  };
  Object.defineProperty(Object.getPrototypeOf(navigator), 'locks', { value: locks, configurable: true }); // as in a browser, so a test can hide it
}
const scope = JSON.stringify(['one', '', 'demo', 'conversation']);
function setup(t) {
  const data = Object.create(null);
  globalThis.localStorage = Object.defineProperties(data, {
    getItem: { value: k => data[k] ?? null }, setItem: { value: (k,v) => data[k] = v }, removeItem: { value: k => delete data[k] },
  });
  t.after(() => { delete globalThis.localStorage; });
  return outgoing(scope, () => true);
}
test('only the writer replays an unread correction with its original id and permission', async t => {
  const box = setup(t), p = { text:'correct', mode:'steer', s:{ allowAll:false } }, run = { done:true, unread:true };
  box.stage(p);
  const u = { steer:'sent', payload:{ ...p, mode:'queue', posted:false } };
  await box.dispatch(p, item => {
    box.issue(item);
    u.payload.stamp = item.stamp;
    assert.ok(box.wait(u.payload,'sent'));
    return true;
  });
  const reader = (await import('../app/v3/pages/drafts.js?reader')).outgoing(scope, () => true);
  assert.equal(reader.row(reader.list()[0]).status,'Paused');
  assert.equal(chat.settleCorrection(run, { steer:'sent', text:p.text }, reader),false);
  assert.equal(chat.settleCorrection(run,u,box),false);
  const posts = [];
  await box.line(q => { posts.push([q.sendId,q.s.allowAll]); return true; }, () => true, () => false)();
  assert.deepEqual(posts,[[p.sendId,false]]);
  chat.settleCorrection(run,u,box);
  assert.deepEqual(box.list(),[]);
});

test('Stop covers unread corrections even when normal completion wins the race or another window stopped it', async t => {
  const box = setup(t);
  const other = (await import('../app/v3/pages/drafts.js?stop')).outgoing(scope, () => true);
  for (const stopper of [box,other]) {
    const p = { text:'also check', mode:'queue', steerFor:'turn' };
    box.stage(p); box.wait(p,'sent');
    stopper.pause();
    const run = { done:true, unread:true, stopWanted:stopper === box };
    assert.equal(chat.settleCorrection(run, {steer:'sent', payload:p}, box),false);
    await box.line(() => assert.fail('restarted'), () => true, () => false)();
    const q = box.list()[0];
    assert.equal(q.sendId,p.sendId); assert.equal(q.state,'paused'); box.remove(q);
  }
});

function windows(t, close) {
  const listeners = new Set();
  globalThis.addEventListener = (name, fn) => { if (name === 'storage') listeners.add(fn); };
  globalThis.removeEventListener = (name, fn) => listeners.delete(fn);
  t.after(() => { close.forEach(fn => fn()); delete globalThis.addEventListener; delete globalThis.removeEventListener; });
  return () => { for (const fn of listeners) fn({ key:Object.keys(localStorage)[0] }); };
}
test('the conversation lock chooses the oldest live author across windows, skipping a closed one', async t => {
  const a = setup(t), close = [], wake = windows(t, close), calls = [];
  const other = async i => (await import('../app/v3/pages/drafts.js?window'+i)).outgoing(scope, () => true);
  const b = await other(1), c = await other(2);
  const line = box => box.line(p => { calls.push(p.text); return true; }, () => true, () => false);
  const first = line(a), second = line(b), third = line(c);
  close.push(...[a,b,c].map(box => box.watch(() => {})));
  const press = (box,text) => { const p = { text }; assert.ok(box.stage(p)); return p; };
  const x = press(a,'back up'), y = press(b,'closed'), z = press(c,'replace');
  await third(z); assert.deepEqual(calls,[]);
  close[1](); await first(x); await third();
  assert.deepEqual(calls,['back up','replace']);
  assert.equal(a.row(a.list()[0]).status,'Paused');
  wake();
  assert.equal(a.list()[0].sendId,y.sendId);
});

test('a correction the turn has read is never offered again, and one nobody can vouch for is kept', async t => {
  const box = setup(t), sent = () => { const p = { text:'use\nblue', mode:'queue', steerFor:'turn' }; box.stage(p); box.wait(p,'sent'); return p; };
  // The window that wrote it is gone. Another one sees the turn end.
  const other = (await import('../app/v3/pages/drafts.js?reload')).outgoing(scope, () => true);
  sent(); chat.finishCorrections({ id:'turn', done:true, unread:true, ai:{} }, [], other); assert.equal(box.list().length,1);
  chat.finishCorrections({ id:'another', done:true, unread:false, ai:{} }, [], other); assert.equal(box.list().length,1);
  chat.finishCorrections({ id:'turn', done:true, unread:false, ai:{} }, [], other); assert.deepEqual(box.list(),[]);
  // An error says nothing about what was read.
  const p = sent(); assert.equal(chat.settleCorrection({ id:'turn', done:true, ai:{ error:{} } }, { payload:p }, box),false);
  assert.equal(box.list()[0].state,'paused');
  const mark = '[OUT-OF-BAND USER MESSAGE - from the person]\n', q = box.list()[0], at = new Date(q.at + 2000).toISOString();
  const holds = m => chat.holdsCorrection([{ role:'user', content:'use blue', timestamp:at }, m], q);
  assert.ok(holds({ role:'user', content: mark + 'use\nblue', timestamp:at }));
  assert.ok(holds({ role:'tool', content: '{"output":"12 files"}\n\n' + mark + 'use\nblue\n[/OUT-OF-BAND USER MESSAGE]', timestamp:at }));
  assert.ok(holds({ role:'tool', content: JSON.stringify({ output: mark + 'use\nblue' }), timestamp:at }));
  assert.ok(!holds({ role:'user', content: mark + 'use red', timestamp:at }));
  assert.ok(!holds({ role:'user', content: mark + 'use\nblue', timestamp:new Date(q.at - 3600e3).toISOString() }));
});

test('without Web Locks an inherited press stays paused until one explicit send', async t => {
  const a = setup(t), b = (await import('../app/v3/pages/drafts.js?legacy')).outgoing(scope, () => true);
  Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  t.after(() => { delete navigator.locks; });
  const p = { text:'offline' }, calls = [];
  assert.ok(a.stage(p));
  const send = b.line(q => { calls.push(q.sendId); return true; }, () => true, () => false);
  await send();
  assert.equal(b.row(b.list()[0]).status,'Paused'); assert.deepEqual(calls,[]);
  await send(b.list()[0], null, true);
  await a.line(() => assert.fail('duplicate'), () => true, () => false)();
  assert.deepEqual(calls,[p.sendId]);
});

test('New on the same route reopens Chat or Code blank, with the first unsent text still selectable', t => {
  setup(t);
  t.after(() => { delete globalThis.location; });
  for (const kind of ['chat','code']) {
    const hash = '#/' + kind + '/project/new', link = kind === 'chat' ? { hash } : {};
    globalThis.location = { hash };
    const draft = () => openDraft(draftCopies(scope, null, kind, null, undefined, () => null));
    const calls = [], A = { go: h => calls.push(h) };
    const event = { target:{ closest: () => link }, preventDefault: () => calls.push('prevent') };
    draft().write({ text:'Red' });
    repeatNew(A,{ ...event, ctrlKey:true }); assert.equal(draft().read().text,'Red');
    repeatNew(A,event);
    assert.deepEqual(calls, kind === 'chat' ? ['prevent',hash] : []);
    const next = draft(); assert.equal(next.read(),null);
    next.write({ text:'Blue' });
    const [red] = next.others(); assert.equal(red.value.text,'Red');
    assert.equal(draft().read().text,'Blue');
    assert.ok(next.select(red.key)); assert.equal(next.read().text,'Red');
  }
});

test('a turn waits for its own acknowledgment, with identical delivery and replay in either order', t => {
  const box = setup(t);
  for (const unread of [true,false]) for (const late of [true,false]) {
    const p = { text:'correction' }; box.stage(p);
    const run = { ai:{}, id:'one' }, u = { runId:run.id, steer:'sending' }, other = { runId:'two', steer:'sent' };
    const items = [run.ai,u,other];
    const finish = () => { run.unread = unread; run.done = true; };
    const ack = () => { u.payload = p; u.steer = 'sent'; box.wait(p,'sent'); };
    (late ? finish : ack)();
    chat.finishCorrections(run,items,box);
    assert.deepEqual(items,[run.ai,u,other]);
    (late ? ack : finish)();
    chat.finishCorrections(run,items,box);
    assert.deepEqual(items,unread ? [run.ai,other] : [u,run.ai,other]);
    if (!unread) assert.equal(u.steer,'delivered');
    assert.deepEqual(box.list().map(q => [q.state,q.sendId]),unread ? [['waiting',p.sendId]] : []);
    box.remove(p);
  }
});

test('a refusal pauses only the batch behind it, including another window, until an explicit send', async t => {
  for (const throws of [false,true]) {
    const box = setup(t), other = (await import('../app/v3/pages/drafts.js?waiting')).outgoing(scope, () => true);
    const gate = Promise.withResolvers(), started = Promise.withResolvers(), calls = [];
    const send = async p => {
      calls.push(p.text);
      if (p.text !== 'backup') return true;
      box.issue(p); started.resolve(); await gate.promise;
      if (throws) throw Object.assign(Error('refused'), { status:503 });
      return false;
    };
    const later = box.line(send, () => true, () => false);
    const press = (text,b=box) => { const p = { text }; b.stage(p); return p; };
    const first = later(press('backup')); await started.promise;
    const replace = press('replace'); await later(replace);
    press('publish',other); gate.resolve(); assert.equal(await first,false);
    assert.deepEqual(calls,['backup']);
    assert.deepEqual(box.list().map(q => q.state),['failed','paused','paused']);
    await later(press('new')); await later(box.list()[1], null, true);
    assert.deepEqual(calls,['backup','new','replace']);
    assert.deepEqual(box.list().map(q => q.text),['backup','publish']);
  }
});

test('an upload keeps its place outside admission, can be discarded, and only explicit Send now passes it', async t => {
  const box = setup(t);
  for (const field of ['files','attachments']) for (const discard of [false,true]) {
    const ready = Promise.withResolvers(), calls = [];
    const first = { text:'sheet', [field]:[{ name:'sheet.csv', pending:'upload' }] };
    const later = box.line(async (p,valid,prepare) => {
      if (prepare) await prepare();
      if (!valid()) return false;
      box.issue(p); calls.push([p.sendId,p.text]); return true;
    }, () => true, () => false);
    box.stage(first);
    const upload = later(first, async () => { await ready.promise; first[field] = [{ id:'ok' }]; });
    const second = { text:'different' }, third = { text:'last' };
    box.stage(second); await later(second); box.stage(third); await later(third);
    assert.deepEqual(calls,[]); assert.ok(!box.busy(first));
    const row = box.row(box.list()[0]);
    assert.ok(row.acts.some(([a]) => a === 'drop')); assert.ok(!row.acts.some(([a]) => a === 'next'));
    await later(box.list()[1],null,true);
    assert.deepEqual(calls,[[second.sendId,'different']]);
    if (discard) await box.remove(box.list()[0]);
    ready.resolve(); await upload; await later();
    assert.deepEqual(calls,[[second.sendId,'different'],...(discard ? [] : [[first.sendId,'sheet']]),[third.sendId,'last']]);
    assert.deepEqual(box.list(),[]);
  }
});

test('Chat offers only After for media, files and tools and restores the selected mode when removed', () => {
  for (const [files, tools] of [[[ {picture:'x'} ],[]],[[{path:'y'}],[]],[[],[{}]]]) {
    for (const mode of ['steer','queue']) {
      const label = timingRow(mode,files,tools);
      assert.match(label,/>After</); assert.doesNotMatch(label,/Now|data-mode/);
      assert.ok(timingRow(mode,[],[]).includes('data-mode="' + mode + '" aria-selected="true"'));
    }
  }
});

test('a New window takes its place in the shared line when its permanent address arrives', async t => {
  setup(t); const close = []; windows(t,close);
  const start = outgoing('["one","","demo","new"]', () => true, undefined, undefined, undefined, true);
  const other = (await import('../app/v3/pages/drafts.js?address')).outgoing(scope, () => true);
  close.push(start.watch(() => {}),other.watch(() => {}));
  const first = {text:'same'}, second = {text:'same'}, calls = [];
  const line = box => box.line(q => { calls.push(q.sendId); return true; }, () => true, () => false);
  start.stage(first); start.move(scope,first); other.stage(second);
  const next = line(other);
  await next(second); assert.deepEqual(calls,[]);
  await line(start)(first); await next();
  assert.deepEqual(calls,[first.sendId,second.sendId]);
});

test('Stop during upload preserves the finished attachment for one manual press without reviving the send', async t => {
  const box = setup(t), gate = Promise.withResolvers(), calls = [];
  const p = { text:'invoice', attachments:[{ name:'invoice.csv' }] };
  box.stage(p);
  const later = box.line(q => { calls.push([q.sendId,q.attachments[0].id]); return true; }, () => true, () => false);
  const sending = later(p, async () => { await gate.promise; p.attachments[0].id = 'file'; });
  box.pause(); gate.resolve(); await sending;
  assert.deepEqual(calls,[]);
  const [paused] = box.list();
  assert.equal(paused.state,'paused'); assert.equal(paused.attachments[0].id,'file');
  await later(paused,null,true);
  assert.deepEqual(calls,[[p.sendId,'file']]); assert.deepEqual(box.list(),[]);
});

test('a slow upload goes along when the chat is left and opened again, and when Send now is pressed after Stop', async t => {
  const box = setup(t), line = (b, calls) => b.line(q => { calls.push([q.sendId, q.files[0].path]); return !!q.files[0].path; }, () => true, () => false);
  for (const stop of [false, true]) {
    const gate = Promise.withResolvers(), calls = [], p = { text:'compare', files:[{ name:'prices.csv', pending:'x' }] };
    assert.ok(box.stage(p));
    const first = line(box, calls)(p, async () => { await gate.promise; p.files = [{ name:'prices.csv', path:'/prices.csv' }]; return true; });
    const back = outgoing(scope, () => true), later = line(back, calls); // the same page, another view
    let pressed;
    if (stop) {
      back.pause(); const [row] = back.list(); assert.equal(back.row(row).status, 'Paused');
      pressed = later(row, null, true); await new Promise(setImmediate);
      assert.equal(back.row(back.list()[0]).status, 'Uploading');
    } else await later();
    assert.deepEqual(calls, []); assert.equal(back.list()[0].state, 'staged');
    gate.resolve(); await first; await pressed;
    assert.deepEqual(calls, [[p.sendId, '/prices.csv']]); assert.deepEqual(box.list(), []);
  }
});

test('a press passed because its window was gone stays paused when that window comes back', async t => {
  const a = setup(t), close = [], wake = windows(t, close), calls = [];
  const b = (await import('../app/v3/pages/drafts.js?front')).outgoing(scope, () => true);
  const line = box => box.line(p => { calls.push(p.text); return true; }, () => true, () => false);
  const gone = a.watch(() => {}), later = line(a); close.push(b.watch(() => {}));
  a.stage({ text:'old price' }); gone();
  const p = { text:'new price' }; b.stage(p); await line(b)(p);
  assert.deepEqual(calls, ['new price']);
  close.push(a.watch(() => {})); wake(); await new Promise(done => setTimeout(done, 20));
  assert.deepEqual(calls, ['new price']); assert.equal(a.row(a.list()[0]).status, 'Paused');
  await later(a.list()[0], null, true); assert.deepEqual(calls, ['new price','old price']);
});

test('a window that sleeps with the line names the tab it waits for, not the connection', async t => {
  const a = setup(t), close = []; windows(t, close);
  const b = (await import('../app/v3/pages/drafts.js?awake')).outgoing(scope, () => true);
  close.push(a.watch(() => {}), b.watch(() => {}));
  const old = { text:'old' }, p = { text:'new' }; a.stage(old); old.net = true; a.wait(old); b.stage(p);
  await b.line(() => assert.fail('passed'), () => true, () => false)();
  const row = b.row(b.list()[0]);
  assert.equal(row.status, 'Waiting for another tab'); assert.equal(row.short, 'Other tab'); assert.deepEqual(row.acts.map(x => x[0]), ['next','copy','drop']);
  assert.equal(a.row(a.list()[0]).status, 'Waiting for connection');
  assert.equal(b.row(b.list()[0], { running:true }).status, 'Waiting for connection');
});

test('of several corrections only the text the engine hands back is sent again', t => {
  const box = setup(t);
  for (const [texts, unread, wanted] of [
    [['Add one carton','Use a large box'], 'Use a large box', [1]],
    [['ship it','ship it'], 'ship it', [1]],
    [['one','two\nthree','four'], 'two\nthree\nfour', [1,2]],
    [['two','one'], 'one\ntwo', [0,1]], // pressed in two windows at once
    [['one','two'], 'two\nfrom a phone', [1]],
  ]) {
    const run = { id:'turn', ai:{}, done:true, unread }, items = [run.ai];
    const rows = texts.map(text => { const p = { text, steerFor:'turn' }; box.stage(p); box.wait(p,'sent'); items.push({ runId:'turn', steer:'sent', text, payload:p }); return p; });
    chat.finishCorrections(run, items, box);
    assert.deepEqual(box.list().map(q => [q.sendId, q.state]), wanted.map(i => [rows[i].sendId, 'waiting']));
    assert.deepEqual(items.filter(u => u.steer === 'delivered').map(u => u.text), texts.filter((_, i) => !wanted.includes(i)));
    box.list().forEach(q => box.remove(q));
  }
  // Text nobody recognizes proves nothing about any of them.
  const p = { text:'one', steerFor:'turn' }; box.stage(p); box.wait(p,'sent');
  chat.finishCorrections({ id:'turn', ai:{}, done:true, unread:'changed' }, [{ runId:'turn', steer:'sent', text:'one', payload:p }], box);
  const row = box.row(box.list()[0]); assert.equal(row.status, 'May have been read'); assert.equal(row.acts[0][1], 'Send again');
});

test('only the whole text of a correction, in the last turn, proves that it was read', t => {
  setup(t);
  const at = new Date().toISOString(), p = { text:'ship it', at: Date.now() }, mark = s => `[OUT-OF-BAND USER MESSAGE - sent while you work]\n${s}\n[/OUT-OF-BAND USER MESSAGE]`;
  const row = (role, content) => ({ role, content, timestamp: at }), asked = row('user', 'Check the order.'), holds = (...rows) => chat.holdsCorrection(rows, p);
  assert.ok(holds(asked, row('user', mark('ship it'))));
  assert.ok(holds(asked, row('user', mark('use the large box\nship it'))));
  assert.ok(holds(asked, row('tool', JSON.stringify({ output:'12 é "files"' + mark('ship it') }))));
  assert.ok(!holds(asked, row('user', mark('do not ship it yet'))));
  assert.ok(!holds(asked, row('tool', '{"output":"ship it"}\n' + mark('use the large box'))));
  assert.ok(!holds(row('user', mark('ship it')), row('assistant', 'Done.'), asked, row('assistant', 'Checking')));
  assert.deepEqual(chat.toItems([asked, row('user', mark('use\nblue'))]).map(x => [x.text, x.steer]), [['Check the order.', null], ['use\nblue', 'delivered']]);
});
