// Round 7 (boards "R7 Phone Menu", "R7 Chat Row", "R7 Add A Channel", "R7 Top Bar", 21 Dec 2026). Each check fails if
// its fix is undone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  assert.match(js, /<span class="cx-r2"><span>\$\{esc\(sub\)\}<\/span><span class="cx-rm">\$\{mark\}<\/span><\/span>/);
  assert.match(css, /\.cx-row:is\(:hover, :focus-within\) \.cx-when \{ visibility: hidden; \}/);          // ⋯ takes the time's place
  assert.match(css, /\.cx-rmore \{ position: absolute; top: 4px; right: 4px; width: 28px; height: 28px;/);
});

test('chat row on a phone: press and hold opens the menu, and the tap after it does not open the chat', () => {
  const js = read('pages/chat.js');
  assert.match(js, /e\.pointerType !== 'touch'/);
  assert.match(js, /setTimeout\(\(\) => \{ hold = null; openHeld\(n\); \}, 480\)/);
  assert.match(js, /if \(Date\.now\(\) - held < 700 && e\.target\.closest\('\.cx-ra'\)\) \{ e\.preventDefault\(\);/);
});

test('channels: no tiles under the list; one last row and the bar button open one picker', () => {
  const js = read('pages/channels.js');
  assert.doesNotMatch(js, /<h3>Add a channel\.<\/h3>/);
  assert.doesNotMatch(js, /ch-kinds-phone/);
  assert.match(js, /tbl \+ more \+ addRow/);
  assert.match(js, /data-pick-row/);
  assert.match(js, /drawerOf\(A, \{ title: 'Add a channel\.'/);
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
  assert.match(a, /const soft = cur\.soft && !\(chatHop && !hopDir\) && document\.startViewTransition/);
  assert.match(a, /A\._cxKeep = chatHop \? \$\('#cx-rows'\)\?\.scrollTop \?\? null : null;/);
  assert.match(js, /if \(A\._cxKeep != null\) \{ rowsEl\.scrollTop = A\._cxKeep;/);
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

test('the loading bars show in dark mode', () => {
  assert.match(read('aqeelos.css'), /html\.dark \.sk \{ background: linear-gradient\(90deg, #ffffff0f/);
});

test('first loads: the loading note floats and takes no room, and the page fades in when it arrives (owner, 21 Dec 2026)', () => {
  const css = read('aqeelos.css'), snap = read('snap.js');
  assert.match(css, /\.page-wait \{ position: absolute; z-index: 15;/);
  assert.match(snap, /page\.classList\.add\('page-in'\)/);
  assert.match(css, /\.page\.page-in \{ animation: page-in \.2s/);
});

test('opening a chat says so with the spinner and the agent picture, and scrollbars are the app\'s own (owner, 21 Dec 2026)', () => {
  const t = read('pages/chat-thread.js'), css = read('aqeelos.css');
  assert.match(t, /Opening this chat with \$\{A\.agentName\(agent\)\}\./);
  assert.match(t, /Still opening\. The AI box is slow to answer right now\./);
  assert.match(css, /\* \{ scrollbar-width: thin; scrollbar-color: var\(--ring2\) transparent; \}/);
});
