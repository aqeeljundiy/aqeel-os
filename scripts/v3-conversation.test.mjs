// The Mac launcher opens Code with no handoff id. A real handoff must still reach its message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { conversationSwitch, rowPress } from '../app/v3/pages/chat-ui.js';
const app = readFileSync(new URL('../app/v3/app.js', import.meta.url), 'utf8');
test('desktop launch skips the empty handoff while shared links keep their id', () => {
  const route = hash => {
    const ctx = { location: { hash }, history: { replaceState() {} }, ALL_SECS: [{ id: 'code', pages: [{ id: 'build' }] }] };
    return runInNewContext(app.match(/const MOVED = .+;/)[0] + app.slice(app.indexOf('function route()'), app.indexOf('A.href =')) + 'route()', ctx);
  };
  assert.equal(route('#/code/code').key, 'code/build');
  assert.equal(route('#/code/code/').arg.length, 0);
  assert.deepEqual([...route('#/code/code/fixture-key').arg], ['from', 'fixture-key']);
});
test('lifting a long press cannot choose an action in the newly opened sheet', () => {
  const handlers = {}, row = {}, target = { closest: () => row };
  let menus = 0, blocked = 0;
  const cancel = rowPress({}, (_, k, f) => { handlers[k] = f; }, 'button', el => {
    assert.equal(el, row); menus++;
  });
  const touch = { target, pointerType: 'touch', clientX: 10, clientY: 11 };
  const release = () => { handlers.pointerup(); handlers.touchend({ cancelable: true, preventDefault() { blocked++; } }); };
  handlers.pointerdown(touch); release();
  handlers.pointerdown(touch); handlers.pointermove({ clientX: 30, clientY: 11 }); release();
  assert.equal(blocked, 0);
  handlers.pointerdown(touch); handlers.contextmenu({ ...touch, preventDefault() {} }); release();
  assert.equal(menus, 1); assert.equal(blocked, 1);
  handlers.pointerdown(touch); release(); assert.equal(blocked, 1);
  cancel();
});
test('switcher returns to the previous conversation only in this sign-in, with no forwarded prompt', () => {
  const A = { me: {}, href: (...parts) => '#/' + parts.map(encodeURIComponent).join('/'), can: () => true };
  const chat = { key: 'chat', arg: ['demo', 'one', 'message'] }, code = { key: 'code/build', arg: ['project', 'two'] };
  assert.match(conversationSwitch(A, chat), /aria-current="page">Chat<.*>Code</);
  assert.doesNotMatch(conversationSwitch(A, chat), />Agent</);
  assert.match(app, /id: 'build', label: 'Projects'/);
  assert.match(conversationSwitch(A, chat), /href="#\/code\/build"/);
  assert.match(conversationSwitch(A, code), /href="#\/chat\/demo\/one"/);
  assert.match(conversationSwitch(A, chat), /href="#\/code\/build\/project\/two"/);
  A.me = {};
  assert.match(conversationSwitch(A, code), /href="#\/chat"/);
  A.can = k => k === 'chat';
  assert.equal(conversationSwitch(A, chat), '');
});
test('the local project list can arrive first and an old server reply cannot populate the next sign-in', async t => {
  const slow = Promise.withResolvers(), next = Promise.withResolvers(), events = {};
  let iframe, reads=0;
  const data=new Map([['aq3-code-pair',JSON.stringify(['first','here'])]]);
  globalThis.localStorage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  t.after(()=>{delete globalThis.localStorage});
  globalThis.window = { aqDesktop: {} };
  globalThis.document = { createElement: () => (iframe = { style: {}, setAttribute() {}, addEventListener() {}, remove() {}, contentWindow: { postMessage(m) { if (m.aq === 'call') reads++; if (m.aq === 'call') queueMicrotask(() => receive({ type: 'reply', id: m.id, status: 200, json: { projects: [{ id: 'local', chats: [] }] } })); } } }), body: { append() {} } };
  globalThis.addEventListener = (name, fn) => { events[name] = fn; };
  const { C, APP } = await import('../app/v3/pages/code-api.js?conversation');
  const receive = data => events.message({ origin: APP, source: iframe.contentWindow, data: { cba: true, ...data } });
  t.after(() => { C.stop(); delete globalThis.window; delete globalThis.document; delete globalThis.addEventListener; });
  C.start({ me: {id:'first'}, ui: () => slow.promise });
  await receive({ type: 'hello', link: true, paired: true, device: 'here' });
  await new Promise(ok => setImmediate(ok));
  assert.equal(C.pc.projects[0].id, 'local');
  assert.equal(reads,1);
  const previous=iframe;
  C.stop(); C.start({ me: {id:'second'}, ui: () => next.promise });
  assert.notEqual(iframe,previous);
  await receive({ type: 'hello', link: true, paired: true, device: 'here' });
  slow.resolve({ computers: [{ id: 'old' }] });
  await new Promise(ok => setImmediate(ok));
  assert.equal(C.pc, null);
  next.resolve({ computers: [{ id: 'current' }] });
  await C.refresh();
  assert.equal(C.pc.id, 'current');
  assert.equal(reads,1);
  assert.equal(data.has('aq3-code-pair'),false);
  assert.match(C.pairInfo.title,/another account/);
});

test('keyboard and editor preferences remain accessible while Code connects', () => {
  const settings = readFileSync(new URL('../app/v3/pages/code-settings.js', import.meta.url), 'utf8');
  assert.match(settings, /device \+ \(pc && !pairing \? '' : grid\(\[box\('Keyboard and files', local\(\)\)\]/, 'without a computer they stand on the page itself');
  assert.match(settings, /box\('Keyboard and files', local\(\) \+ row\(/, 'else with the other rows');
  assert.match(settings, /pc \|\| k === 'size' \|\| k === 'sendkey'/);
  assert.match(settings, /wireDownloads\(A, el.querySelector\('\[data-dl\]'\).closest\('\.card'\)\)/);
});
