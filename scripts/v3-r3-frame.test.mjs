// Round 3 audit of /v3 (21 Dec 2026): the lead's fixes in the shared frame and the agent pages.
// Each test reads the source and fails if its fix is undone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('one source for agent states: Agents and agent detail read the engine, as Health and Agents running do', () => {
  assert.match(src('pages/agents-lib.js'), /export function statusOf\(p, acc, health, setup, eng\)/);
  assert.match(src('pages/agents.js'), /statuses\(A\)\.catch\(\(\) => null\)/);
  assert.match(src('pages/agents.js'), /agentState\(eng\[id\]\)/);
  assert.match(src('pages/agents-edit.js'), /agentState\(eng\)/);
});

test('the same words for a running engine everywhere: Online, not Running or Working', () => {
  assert.match(src('pages/box-lib.js'), /if \(s === 'running'\) return \{ label: 'Online'/);
  assert.doesNotMatch(src('pages/health.js'), /tag\('Working', 'pos'\)/);
  assert.doesNotMatch(src('pages/agents-lib.js'), /\['Offline', 'grey'\]/);
});

test('the account menu reads the engine state and does not call every agent online', () => {
  const f = src('frame.js');
  assert.match(f, /const k = A\._eng\?\.\[id\];/);
  assert.doesNotMatch(f, /label: 'Agents: '/);
  assert.match(f, /icon: 'logout', run: \(\) => A\.signOut\(\)/);
});

test('the Agents subline groups states: "2 are online and 1 is starting"', () => {
  assert.match(src('pages/agents.js'), /function countWords\(list\)/);
});

test('Maintenance lists a schedule whose last run failed, as Schedules does', () => {
  // 23 Dec 2026: the row comes from needs.js, the same words and repairs as on Schedules (tested with data in v3-new-box.test.mjs)
  assert.match(src('pages/box-maintenance.js'), /maintNeeds\(A, /);
  assert.match(src('pages/box-needs.js'), /jobs\.filter\(failedNow\)/);
});

test('the bell counts a stuck item that is also under Needs you once', () => {
  const f = src('frame.js');
  assert.match(f, /const stuckOnly = \(\) => stuck\.items\.filter\(x => !bell\.needs\.some/);
  assert.doesNotMatch(f, /const s = stuck\.items\.length/);
  assert.match(f, /Open it to answer or fix it/);
});

test('Chat\'s phone header shows the same bell, with its count', () => {
  assert.match(src('frame.js'), /A\.bellHtml = bellHtml/);
  assert.match(src('pages/chat.js'), /A\.bellHtml\('data-b="bell"'\)/);
});

// 23 Dec 2026 (owner: "the highlight and the hover flicker sometimes changing between labels"): no highlight that slides over
// the rows between, no menu built again on every click, and nothing moves under the pointer
test('the chosen row is lit itself, also under the pointer, and the rail lights the section of a hidden page', () => {
  const a = src('app.js'), css = src('aqeelos.css');
  assert.doesNotMatch(a + css, /nav-pill|navPill|placePill/);
  for (const k of ['nav-item', 'nav-sub']) assert.match(css, new RegExp(`\\.${k}\\[aria-current="page"\\], \\.${k}\\[aria-current="page"\\]:hover \\{[^}]*background: var\\(--nav-on\\); \\}`));
  assert.match(css, /@media \(min-width: 641px\) \{\s+html:not\(\.rail\) \{ --side-w: clamp\([^}]+var\(--side-user/);
  assert.doesNotMatch(css, /:root \{ --side-w: 64px/);
  assert.match(css, /html\.rail \.nav-item\[data-here\], html\.rail \.nav-item\[data-here\]:hover \{[^}]*var\(--nav-on\)/);
});

test('menu rows are written in place, and a section left behind stays open until the pointer has gone', () => {
  const a = src('app.js'), n = src('nav.js');
  assert.doesNotMatch(a, /\$\('#nav'\)\.innerHTML/);
  assert.match(a, /const paintNav = steadyNav\(\$\('#nav'\), isOpen => \{/);
  assert.match(n, /if \(now && !shut && inside\(\)\) stay\.add\(now\);/);
  assert.match(n, /nav\.addEventListener\('pointerleave'/);
});

test('no search icon in the top bar; the phone search sheet has Cancel and no keyboard shortcuts', () => {
  assert.doesNotMatch(src('frame.js'), /data-tb="search"/);
  const a = src('app.js');
  assert.match(a, /<button class="cmd-cancel" type="button">Cancel<\/button>/);
  assert.match(a, /A\.phone\(\) \? \[\] : \[\{ g: 'Commands', label: 'Keyboard shortcuts'/);
});

test('phone sheets have a grab handle; an empty drawer foot hides by CSS so later buttons show', () => {
  const c = src('aqeelos.css');
  assert.match(c, /\.pop\.as-sheet::before \{ content: "";/);
  assert.match(c, /\.drawer-foot:empty \{ display: none; \}/);
  assert.match(src('app.js'), /\.drawer-foot'\)\.hidden = false;/);
});

test('icons that say what they do: mic, logout, pen, download, save, visits; Models uses the chip', () => {
  const i = src('icons.js');
  for (const n of ['mic', 'logout', 'pen', 'download', 'save', 'visits']) assert.match(i, new RegExp(`D\\.${n} = `));
  assert.match(src('app.js'), /\{ id: 'models', label: 'Models', ic: 'cpu'/);
  assert.match(src('pages/agents.js'), /label: 'Edit agent', icon: 'pen'/);
});

test('Agents: every card has its role line, rows have a chevron, Chat With names the agent', () => {
  const s = src('pages/agents.js');
  assert.match(s, /\$\{A\.agentTitle\(x\.id\) \? `<p class="ag-title">/);
  assert.match(s, /icon\('right', 'ag-chev'\)/);
  assert.match(s, /label: `Chat With \$\{A\.agentName\(id\)\}`/);
  assert.doesNotMatch(s, /\{ l: 'Owner' \}/);
});

test('Running shows channels under the state where its Channels column hides', () => {
  assert.match(src('pages/box-running.js'), /<small class="bx-ch-t">/);
  assert.match(src('pages/box.css'), /@container tbl \(max-width: 720px\) \{ \.bx-run \.bx-ch-t \{ display: block;/);
});

test('Teams number fields are 44 px on the phone; Health\'s report button has the warning icon', () => {
  assert.match(src('pages/system.css'), /\.sy-fixgrid \.input \{ height: 44px; \}/);
  assert.match(src('pages/health.js'), /btn\('Report an Issue', \{ kind: 'dark', icon: 'warn'/);
});

test('the composer\'s model button says when its account is signed out', () => {
  // round 4: still says so, as its own tag after the name (so it is never cut off)
  assert.match(src('pages/chat-composer.js'), /mNote = m\?\.out \? 'Signed out' : ''/);
});
