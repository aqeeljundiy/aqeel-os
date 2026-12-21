// Round 9 lane C, the chat list one agent at a time (board "R9 Chat Agent Filter", 21 Dec 2026). The owner: "why are we
// seeing all of the chats from all of the agents? ... Isn't this harder to read?" He approved the board: "Build both as
// drawn, keep them apart" (the top bar's agent picker never filters the list).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the title menu picks whose chats show: All agents, then each agent with its picture and number, kept on this browser', () => {
  const js = src('pages/chat.js');
  assert.match(js, /who: ls\.get\('aq3-chat-who', ''\)/);
  assert.match(js, /<div class="cmd-group">Agent\.<\/div>\$\{whoRow\('', 'who:'\)\}\$\{A\.agents\.map\(a => whoRow\(a, 'who:' \+ a\)\)/);
  assert.match(js, /esc\(all \? 'All agents' : A\.agentName\(a\)\)/);
  assert.match(js, /all \? `<span class="cx-alltile">\$\{icon\('users'\)\}<\/span>` : A\.av\(a, 24\)/);   // a picture, never a first letter
  assert.match(js, /S\.rows && n > 0 \? `<small class="note-r num">/);   // no 0-count numbers
  assert.match(js, /ls\.set\('aq3-chat-who', S\.who\)/);
  assert.match(js, /cls: 'cx-kindmenu'/);
});

test('the list shows only the chosen agent, and the counts are the ones Manage chats counts', () => {
  const js = src('pages/chat.js');
  assert.match(js, /S\.rows\.filter\(s => \(!S\.who \|\| s\.agent === S\.who\)/);
  assert.match(js, /S\.per = \{ \.\.\.S\.per, \.\.\.totals \}/);   // totals[a] is the engine's j.total, as chat-manage.js sums it
  assert.match(js, /totals\[a\] = j\.total \?\? got\.length/);
  assert.match(src('pages/chat-manage.js'), /total: M\.q \? l\.length : p\.list\.total \?\? l\.length/);
  assert.match(js, /for \(const a of w\.failed\) delete S\.per\[a\]/);   // an agent that did not answer shows no number
  assert.match(js, /kept\.set\('per:' \+ scope, S\.per\)/);   // the numbers show at once next time, with the kept list
});

test('filtered, the title, search and a blue line say whose chats they are, with one tap back to every agent', () => {
  const js = src('pages/chat.js');
  assert.match(js, /const WHO = \{ chats: n => `\$\{n\}'s chats`, runs: n => `\$\{n\}'s scheduled runs`, all: n => `All of \$\{n\}'s` \}/);
  assert.match(js, /`Search \$\{A\.agentName\(S\.who\)\}'s/);
  assert.match(js, /<span class="cx-only-t">Only \$\{esc\(nm\)\}'s/);
  assert.match(js, /<button class="cx-all" type="button" data-l="all">Show All Agents<\/button>/);
  assert.match(js, /if \(e\.target\.closest\('\[data-l="all"\]'\)\) \{ setWho\(''\); return; \}/);
  assert.match(js, /has no scheduled runs yet\./);
  const css = src('pages/chat.css');
  assert.match(css, /\.cx-only \{ display: flex;[^}]*background: var\(--tint\)/);
  assert.match(css, /@media \(max-width: 640px\) \{\n  \.cx-only \{ min-height: 44px; \}\n  \.cx-all \{ height: 44px;/);   // phone taps
  assert.match(css, /\.pop\.as-sheet \.pop-item\.cx-who \{ height: 44px; \}/);
});

test('the top bar agent picker stays apart from the list filter; New chat follows the filter', () => {
  const js = src('pages/chat.js');
  const pick = js.match(/const pick = a => \{[^\n]*\};/)[0];
  assert.doesNotMatch(pick, /S\.who|aq3-chat-who/);
  assert.match(js, /href="\$\{A\.href\('chat', S\.who \|\| agent, 'new'\)\}" aria-label="New chat"/);
  assert.match(js, /if \(S\.who && !A\.agents\.includes\(S\.who\)\) \{ S\.who = '';/);   // an agent that is gone filters nothing
});
