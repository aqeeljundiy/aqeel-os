import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { savedChat } from '../app/v3/pages/code.js';
import { updateNeeded } from '../app/v3/pages/code-bell.js';
import { failBox, whyFailed } from '../app/v3/ui.js';

const read = name => readFileSync(new URL('../app/v3/' + name, import.meta.url), 'utf8');
const app = read('app.js'), code = read('pages/code.js'), agent = read('pages/chat.js'), ui = read('pages/chat-ui.js');
test('a saved Code preview needs a fresh account check and exact project and chat, even after the wait', async () => {
  const who = { id: 'one' }, route = { pc: 'mine', project: 'x', chat: 'c' };
  const d = { project: 'x', id: 'c', syncedAt: Date.now() - 900000, messages: [{ role: 'user', text: '<draft>' }, { role: 'tool', text: 'secret' }] };
  let live = true, calls = 0;
  const A = { me: who, can: k => k === 'code/build', session: { current: id => id === who.id }, ui: async (path, o) => {
    calls++; assert.equal(path, '/code/work/chat'); assert.deepEqual(o, { fresh: true, q: { pc: 'mine', chat: 'c' } }); return d;
  } };
  const read = () => savedChat(A, who, () => live, route);
  const copy = await read(); assert.match(copy, /15 min ago/); assert.match(copy, /&lt;draft&gt;/); assert.doesNotMatch(copy, /secret|<draft>|<button/);
  const old = read(); A.me = { ...who }; assert.equal(await old, ''); assert.equal(await read(), ''); assert.equal(calls, 2);
  A.me = who; const away = read(); live = false; assert.equal(await away, '');
  live = true; d.project = 'other'; assert.equal(await read(), ''); d.project = 'x'; d.id = 'other'; assert.equal(await read(), '');
  d.id = 'c'; A.ui = async () => { throw Error('Access is off'); }; assert.equal(await read(), '');
  A.session.current = () => false; A.ui = () => assert.fail('Do not read on another sign-in'); assert.equal(await read(), '');
});

test('project counts include chats already drawn in Needs you, with no duplicate rows', () => {
  const c = { a0: 'x', S: { more: new Set() }, moreKey: k => k, foldMarks: () => '', icon: () => '', esc: x => x, chatRow: () => '<a>Other</a>' };
  runInNewContext(code.slice(code.indexOf('const projRow'), code.indexOf('const DAYS')) + 'this.draw = projRow;', c);
  const draw = (count, closed = false, rows = []) => c.draw({ id: 'x', name: 'Store' }, rows, { closed: () => closed }, false, count);
  assert.match(draw(0), /No chats yet/); assert.match(draw(3), /3 above in Needs you/);
  assert.doesNotMatch(draw(3), /No chats yet/); assert.match(draw(3, true, [{}]), /cx-when">4</);
  assert.doesNotMatch(draw(3, false, [{}]), /above in Needs you/);
});

test('both filters carry the words to a named list and both phone titles open full details', () => {
  for (const screen of [agent, code]) {
    assert.match(screen, /Filter by name/); assert.equal(screen.match(/searchMessages\(q/g)?.length, 2, 'below no match and below the names found'); assert.match(screen, /class="cx-head-copy" aria-haspopup="dialog"|class="cx-head-copy" type="button" aria-haspopup="dialog"/);
  }
  assert.match(ui, /export const searchMessages = [^\n]*data-l="messages"[^\n]*Search messages<\/button>` : ''\)/);
  assert.match(ui, /A.openSearch\(list.querySelector\('input\[type=search\]'\).value\)/);
  assert.match(app, /id="cmd-results" role="listbox" aria-label="Search results"/);
  assert.match(app, /input.setAttribute\('aria-activedescendant'/);
  assert.match(ui, /esc\(title.querySelector\('small'\).textContent\)/);
});

test('search lands on index zero or focuses the matched Agent message, including after a redraw', () => {
  let hit, look, focused;
  const A = { me: {} }, location = { hash: '#/chat' }, target = { viewer: A.me, href: location.hash, index: 0, q: 'bright green' };
  class MutationObserver { constructor(fn) { look = fn; } observe() {} disconnect() {} }
  const document = { body: {} }; document.activeElement = document.body;
  const c = { A, location, document, MutationObserver, setTimeout() {}, clearTimeout() {}, requestAnimationFrame: f => f() };
  runInNewContext(app.slice(app.indexOf('function revealMessage'), app.indexOf('let cmd = null')), c);
  const row = () => ({ textContent: 'Bright   green', dataset: { u: '0' }, isConnected: true, closest: () => null, focus() { focused = document.activeElement = this; }, scrollIntoView() {}, classList: { add() {} } });
  let current = row(); const page = { querySelectorAll: () => [current] };
  c.revealMessage(page, { around: i => { hit = i; } }, target); assert.equal(hit, 0);
  c.revealMessage(page, { alive: () => true }, target); assert.equal(focused, current); assert.equal(current.tabIndex, -1);
  current.isConnected = false; document.activeElement = document.body; current = row(); look(); assert.equal(focused, current);
});

test('an expired import reloads the page and mixed versions identify the side that needs the update', () => {
  const stale = Error('Failed to fetch dynamically imported module: /app/v3/old/agents.js');
  assert.match(whyFailed(stale), /updated/); assert.match(failBox('Agents', stale), /data-reload-page/);
  assert.doesNotMatch(failBox('Agents', stale), /connection|Try Again/); assert.match(failBox('Agents', Error('Failed to fetch')), /data-retry/);
  assert.match(app, /\[data-reload-page\].*location.reload\(\)/);
  const pc = { name: 'My computer' }, current = { sendVersion: 1, reviewVersion: 1 };
  assert.match(updateNeeded(pc), /server/); assert.match(updateNeeded({ ...pc, sendVersion: 0, reviewVersion: 0 }), /Code on My computer/);
  assert.equal(updateNeeded({ ...pc, ...current }), ''); assert.equal(updateNeeded({ ...pc, here: true }, current), '');
  assert.match(updateNeeded({ ...pc, here: true }, {}), /this computer/);
});
