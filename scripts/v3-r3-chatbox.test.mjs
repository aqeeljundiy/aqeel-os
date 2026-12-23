// aqeelOS v3, round 3 audit (21 Dec 2026), chat and AI box: the phone chat row's ⋯ in its own column, no same-globe tile
// on every chat row, Manage chats at 768 on two full rows, the composer menu (no drop hint on touch, a microphone for
// Dictate, a grab handle), no 0 keys chip, Backups' Restore only when there is a backup, icons that say Back Up Now and
// Update Now, no Ctrl hints on a touch console, and Access without half-empty cards. Each test reads the page sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pages = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3', 'pages');
const src = f => readFileSync(path.join(pages, f), 'utf8');

test('chat list on a phone: the row has no ⋯ column (round 7: press and hold opens the menu)', () => {
  // .cx-row .cx-ra { padding-right: 8px } outranked the phone .cx-ra rule; the phone rule names .cx-row .cx-ra too
  assert.match(src('chat.css'), /@media \(max-width: 640px\)[\s\S]*\.cx-ra, \.cx-row \.cx-ra \{ min-height: 56px; padding-right: 12px;/);
});

test('chat rows: no source tile; a chat from another channel has its logo before the last words', () => {
  const js = src('chat.js');
  assert.doesNotMatch(js, /srcTile\(/);
  assert.match(js, /class="cx-via" role="img" aria-label/);
});

test('Manage chats at 768: search takes the first row so the buttons never wrap alone', () => {
  assert.match(src('chat.css'), /@media \(min-width: 641px\) and \(max-width: 1023px\) \{[^@]*\.cx-mg-tools \.search \{ order: -1; flex: 1 1 100%; max-width: none; \}/);
  assert.match(src('chat.css'), /@media \(min-width: 1024px\) \{ \.cx-mg-tools \.search \{ flex: 0 0 250px; \} \}/, 'the narrow search of a computer never reaches a tablet');
});

test('composer menu: Dictate is a microphone, the drop hint is for a mouse only, the sheet has a grab handle', () => {
  const js = src('chat-composer.js');
  assert.doesNotMatch(js, /Dictate[^\n]*icon\('pulse'\)|'Dictate', icon: 'pulse'/);
  assert.match(js, /\{ label: 'Dictate', icon: 'mic', run: dictate \}/);
  // 23 Dec 2026, the approved boards: the hint left the menu; while you type, the line under the box says the keys, and a phone does not show it
  assert.doesNotMatch(js, /label: 'Paste or drop files here too'/);
  assert.match(js, /hint\.textContent = bad \? c : 'Enter to send, Shift Enter for a new line';/);
  assert.match(js, /addEventListener\('paste'/, 'pasting a picture still works');
  assert.match(src('chat.css'), /@media \(max-width: 640px\)[\s\S]*\.cx-hint \{ display: none; \}/);
  assert.match(src('chat.css'), /\.cx-menu\.as-sheet::before \{ content: ""/);
});

test('AI box overview: no 0 keys chip on the Access row, and About this box pairs with What uses RAM', () => {
  const js = src('box-overview.js');
  assert.match(js, /keys \? tag\(`\$\{keys\} key/);
  // 23 Dec 2026, the approved boards: About this box has its own full-width card; the pair What uses RAM and About this box is gone
  assert.doesNotMatch(js, /\$\{ramCard\}\$\{aboutCard\}<\/div>/);
  assert.match(js, /bx-about/);
});

test('Backups: Restore is in the bar only with a backup, never a dead item in the ⋯ sheet; icons say what they do', () => {
  const js = src('box-backups.js');
  assert.doesNotMatch(js, /No backup to restore yet/);
  // 23 Dec 2026, the approved boards: every backup has its own Restore in the list, so the bar has none and only a real backup offers it
  assert.doesNotMatch(js, /barBtn\(A, 'Restore'/);
  assert.match(js, /btn\('Restore', \{ cls: 'btn-sm', attrs: `data-prep=/);
  assert.match(js, /icon: 'archive', act: 'run'/);
  assert.match(js, /barBtn\(A, 'Back Up Now', \{ \.\.\.o, main: true \}\)/);
  assert.match(src('box-updates.js'), /barBtn\(A, 'Update Now', \{ kind: 'dark', icon: 'download'/);
});

test('Console: no Ctrl hints on a touch screen, and the run button stops a running command there', () => {
  const js = src('box-console.js');
  assert.match(js, /const touch = matchMedia\('\(pointer: coarse\)'\)\.matches;/);
  assert.match(js, /touch \? 'The arrow runs a command\./);
  assert.match(js, /touch \? 'Running\. Stop ends it\.' : 'Running\. Ctrl C stops it\.'/);
  assert.match(js, /if \(state === 'running'\) \{ write\(pr\.textContent \+ ' \^C', 'dim'\); send\(\{ type: 'cancel' \}\); \}/);
});

test('Access: one card when the box sent no user, and How to connect walks the steps beside the facts', () => {
  const js = src('box-access.js');
  assert.doesNotMatch(js, /which user people sign in as/);
  assert.match(js, /\(!user \? card\('Sign-in user', empty\('The box did not send its sign-in user'/);
  assert.match(js, /command\('ssh-keygen -t ed25519'\)/);
});
