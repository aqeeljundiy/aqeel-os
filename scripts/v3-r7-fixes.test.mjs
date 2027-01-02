// Round 7 (boards "R7 Phone Menu", "R7 Chat Row", "R7 Add A Channel", "R7 Top Bar", 21 Dec 2026). Each check fails if
// its fix is undone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rowPress } from '../app/v3/pages/chat-ui.js';

const v3 = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3');
const read = f => readFileSync(path.join(v3, f), 'utf8').replace(/\r\n/g, '\n');

test('phone menu: More is the one door; sections fold open in place, one at a time, your page ticked', () => {
  const a = read('app.js'), css = read('aqeelos.css');
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*\.bar-menu \{ display: none !important; \}/);   // no ☰ on a phone
  assert.match(a, /class="ms-sec\$\{here \? ' open' : ''\}"/);                                           // your section starts open
  assert.match(a, /el\.querySelectorAll\('\.ms-sec\.open'\)\.forEach\(x => \{ x\.classList\.remove\('open'\)/); // one open at a time
  assert.doesNotMatch(a.slice(a.indexOf('function openMore'), a.indexOf('const cur_r')), /A\.popover\(\$\('#more'\)/); // no flat list
  assert.match(a, /data-act="account"/);                                                                  // the account is in the sheet
  assert.match(css, /\.more-sheet \.ms-sec\.open \.ms-pages \{ grid-template-rows: 1fr; \}/);
});

test('chat row: the time is top right beside the title, the unread count under it', () => {
  const js = read('pages/chat.js'), css = read('pages/chat.css');
  assert.match(js, /<span class="cx-title">\$\{esc\(titleOf\(s\)\)\}<\/span><span class="num cx-when/);
  assert.match(js, /<span class="cx-r2">\$\{via\(s\)\}<span class="cx-say">[^\n]*?<\/span><span class="cx-rm">\$\{mark\}<\/span><\/span>/);
  assert.match(css, /\.cx-row:is\(:hover, :focus-within\) \.cx-when \{ visibility: hidden; \}/);          // ⋯ takes the time's place
  assert.match(css, /\.cx-rmore \{ position: absolute; top: 4px; right: 4px; width: 28px; height: 28px;/);
});

test('chat row on a phone: press and hold opens the menu, and the tap after it does not open the chat', t => {
  assert.match(read('pages/chat.js'), /rowPress\(rowsEl, listen, '\.cx-row'/);
  assert.match(read('pages/code.js'), /rowPress\(rowsEl, listen, '\.cn-p,\.cn-c'/);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const handlers = {}, row = {}, target = { closest: () => row };
  let opened = 0, cancelled = 0, stopped = 0;
  rowPress({}, (_, name, fn) => { handlers[name] = fn; }, '.cx-row', el => {
    assert.equal(el, row); opened++;
  });
  const click = { detail: 1, preventDefault() { cancelled++; }, stopPropagation() { stopped++; } };
  handlers.pointerdown({ pointerType: 'mouse', target });
  t.mock.timers.tick(480); assert.equal(opened, 0);
  handlers.pointerdown({ pointerType: 'touch', target });
  t.mock.timers.tick(479); assert.equal(opened, 0);
  t.mock.timers.tick(1); assert.equal(opened, 1);
  handlers.pointerup(); handlers.click(click);
  assert.equal(cancelled, 1); assert.equal(stopped, 1);
  handlers.pointerdown({ pointerType: 'touch', target }); handlers.pointerup(); handlers.click(click);
  assert.equal(cancelled, 1); assert.equal(stopped, 1);
});

test('channels: no tiles under the list; one last row and the bar button open one picker', () => {
  const js = read('pages/channels.js');
  assert.doesNotMatch(js, /<h3>Add a channel\.<\/h3>/);
  assert.doesNotMatch(js, /ch-kinds-phone/);
  assert.match(js, /tbl \+ more \+ addRow/);
  assert.match(js, /data-pick-row/);
  assert.match(js, /drawerOf\(A, \{ title: 'Add a channel'/);
  assert.match(js, /if \(pick\) \{ e\.preventDefault\(\); pick\(\); \}/);
});

test('top bar: one main action, the rest in ⋯, one Watch button, then the bell', () => {
  const f = read('frame.js'), css = read('aqeelos.css');
  assert.match(f, /const others = wmain \? plain\.filter\(k => k !== wmain\) : \[\];/);
  assert.match(f, /others\.forEach\(k => k\.classList\.add\('fit-hide'\)\)/);
  assert.doesNotMatch(f, /'Box screen'/);
  assert.match(f, /aria-label="Watch an agent work"/);
  assert.match(css, /\.bar > \.bar-more \{ order: 1; margin-left: auto; \}/);   // ⋯ before the main action
});

test('opening another chat keeps the list and its scroll, and does not replay the page (owner, 21 Dec 2026)', () => {
  const a = read('app.js'), js = read('pages/chat.js'), css = read('aqeelos.css');
  assert.match(a, /const soft = calm && hopDir && document\.startViewTransition;/);
  assert.match(a, /A\._cxKeep = chatHop && phone\(\) \? \$\('#page #cx-rows'\)\?\.scrollTop \?\? null : null;/);
  assert.match(a, /if \(work\.dataset\.key !== key\) \{[^}]*work\.innerHTML = content/);
  assert.match(js, /const groups = listGroups\(rows,[\s\S]*patchRows\(rowsEl, old \+ groups/);
  assert.match(read('nav.js'), /const top = box\.scrollTop;[\s\S]+patch\(box, next\.content\);[\s\S]+box\.scrollTop = top/);
  assert.match(js, /if \(A\._cxKeep != null\) \{ if \(S\.top === agent\) rowsEl\.scrollTop = A\._cxKeep;/, 'another agent\'s list starts at its top');
  // a page change fades with no rise from below; a phone pushes a chat in from the right
  assert.match(css, /@keyframes vt-in \{ from \{ opacity: 0; \} \}/);
  assert.match(css, /html\[data-vt="fwd"\]::view-transition-new\(page\) \{ animation: vt-push-in/);
});

test('a count in the More sheet sits at the right edge of its row, not in the middle', () => {
  assert.match(read('aqeelos.css'), /\.more-sheet \.ms-n \{ flex: none; margin-left: auto;/);
});

test('the top bar never folds a picker or a menu: the chat keeps its agent picker and one ⋯ (owner, 21 Dec 2026)', () => {
  assert.match(read('frame.js'), /const plain = acts\.filter\(k => !k\.matches\('\[aria-haspopup\], \.icbtn'\)\);/);
});

// round 12 (owner, 22 Dec 2026: "I think a preloader is better"): there are no grey bars to show in dark mode any more;
// the preloader's pale dots take the dark ground's own colour
test('the loader shows in dark mode: its waiting dots use the dark theme\'s pale dot colour', () => {
  const css = read('aqeelos.css');
  assert.match(css, /\.pre-mk \.mark circle \{ fill: var\(--dot-pale\);/);
  assert.match(css, /--dot-pale: #24304a;/);
});

test('first loads: the preloader floats and takes no room, and the page fades in when it arrives (owner, 21 Dec 2026)', () => {
  const css = read('aqeelos.css'), snap = read('snap.js');
  // round 12: the line is gone; the page preloader sits over the work area instead
  assert.match(css, /\.pg-pre \{ position: absolute; z-index: 5; top: var\(--bar-h\); left: 0; right: 0; bottom: 0;/);
  assert.match(snap, /const comeIn = \(\) => \{ if \(came\) return; came = true; rise\(page\); \};/, 'it comes in once (23 Dec 2026)');
});

test('opening a chat says so with the spinner and the agent picture, and scrollbars are the app\'s own (owner, 21 Dec 2026)', () => {
  const t = read('pages/chat-thread.js'), css = read('aqeelos.css');
  // round 8 replaced the spinner line and grey shapes with kept messages and a thin moving line; 23 Dec 2026 (owner: "the line,
  // I don't really like that") the line went too: the aqeelOS mark waits in the middle, and after 8 seconds it says why
  assert.match(t, /markIn\(tin, 'Opening the chat'\)/);
  assert.match(read('pages/chat-ui.js'), /`\$\{words\}\. The AI box is slow to answer right now\.`; \}, 8000\)/);
  assert.doesNotMatch(t + read('pages/chat.css'), /cx-slow-say/); // the line itself is in the chat only: v3-chats-per-agent.test.mjs
  assert.match(css, /\* \{ scrollbar-width: thin; scrollbar-color: var\(--ring2\) transparent; \}/);
});

// ---------------- round 8 (owner, 21 Dec 2026): logos instead of names, chats open without grey bars
test('round 8: one logo lookup knows the real account and model names', async () => {
  const m = await import('../app/v3/cues.js');
  for (const [n, id] of [['Opus 5.5[1m]', 'claude'], ['GPT 6 Luna', 'openai'], ['Aqeel AntiGravity.', 'gemini'], ['openai-codex', 'openai'], ['mcp_github_create_issue', 'github'], ['Mixture of Agents', '']])
    assert.equal(m.brandOf(n), id, n);
  assert.match(m.brandLogo('claude', 16), /class="chl br sm"/);
  assert.match(m.brandLogo('Mixture of Agents', 32, 'users'), /class="chl gen"/);
  assert.equal(m.brandLogo('Mixture of Agents', 16, false), '');
});
test('round 8: Models, the message box, steps, Abilities, Schedules, usage and the bell use the logos', () => {
  assert.match(read('pages/models.js'), /md-nl">\$\{mark\(s, 32\)\}/);
  assert.match(read('pages/models-add.js'), /brandLogo\(\[p\.id, p\.name\], 32, 'key'\)/);
  assert.match(read('pages/chat-composer.js'), /cmd-group cx-mgh">\$\{brandLogo/);
  assert.match(read('pages/chat-thread.js'), /brandOf\(s\.tool\) \? brandLogo\(s\.tool, 20\)/);
  assert.match(read('pages/abilities-kit.js'), /export const appLogo = \(name, size = 32, about = ''\) => appPic/);
  assert.match(read('pages/schedules.js'), /c-to"><span class="au-logo">\$\{whereLogo\(j\.deliver\)\}/);
  assert.match(read('pages/usage.js'), /brandLogo\(m\.name, 16\)/);
  assert.match(read('frame.js'), /noteMark\(x\)\) \|\|/);   // 23 Dec 2026: an account that stops agents shows its red key instead
});
test('round 8: a chat opens from kept messages, loads before the click, and shows no grey bars while it waits', () => {
  const t = read('pages/chat-thread.js'), c = read('pages/chat.js');
  assert.match(t, /if \(kept\) show\(kept\);/);
  assert.match(c, /prefetchChat\(A, a, id\.join\('\|'\)\)/);
  assert.doesNotMatch(t, /const skeleton = /);
});
test('chat titles drop sender codes, picture lines and chat-app marks (owner, 21 Dec 2026: "[xvr|1339820731] paxel small *")', async () => {
  const { plainTitle } = await import('../app/v3/pages/chat-people.js');
  assert.equal(plainTitle('[xvr|1339820731] paxel small *tolong cek'), 'paxel small tolong cek');
  assert.equal(plainTitle('*Total* 2 * 3 = 6'), 'Total 2 * 3 = 6');
  assert.match(read('pages/chat.js'), /alone\(plainTitle\(s\.title\) \|\| plainTitle\(s\.preview\)/);
  assert.match(read('pages/chat-manage.js'), /const strip = s => plainTitle\(/);
});
