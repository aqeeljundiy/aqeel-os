// Round 6, the chat as an AI chat app (boards "R6 Chat List", "R6 Thread Group Chat", "R6 Thread Edit And Memory",
// 21 Dec 2026) and the impeccable audit of the same day. The server half is in chat-extras.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the chat list head is the agent and a compose icon, with the kind and Refresh behind one filter button', () => {
  const js = src('pages/chat.js');
  assert.doesNotMatch(js, /<span>New Chat<\/span>/);
  assert.doesNotMatch(js, /role="tablist" aria-label="Which chats"/);
  assert.match(js, /export const KINDS = \[\['chats', 'Chats'/);
  assert.match(js, /class="icbtn cx-compose"[^>]*aria-label="New chat"/);
  assert.match(js, /\{ label: 'Refresh the list', icon: 'refresh', note: /);   // when it last answered stands beside it
  assert.match(src('icons.js'), /^D\.compose = /m);
});

test('a group chat is drawn as people with their pictures, and own messages can be edited and sent again', () => {
  const js = src('pages/chat-thread.js');
  assert.match(js, /if \(isGroup\(u\.text\)\) return groupHtml\(u, i\);/);
  assert.match(js, /\/ui\/chat\/pic\?agent=/);
  assert.match(js, /A\.ui\('\/chat\/rewind'/);
  assert.match(js, /if \(prepare && p\.edit && C\.edit\) \{ C\.edit = null; editNote\.hidden = true; \}\s+return later\(p, prepare\);/);
  assert.match(js, /const later = box\.line\(deliver,/);
  assert.match(src('pages/drafts.js'), /await dispatch\(p, \(q, valid\) => deliver\(q, valid, job\?\.prepare, owners\.size > 1\)\)/);
  assert.match(js, /if \(p\.edit\) await rewind\(p, valid\);[\s\S]*acceptedMessage\(accepted => go\(p, accepted\)\)/);
  assert.match(js, /ctx\.row\.source === 'api_server'/);   // never a channel's chat
  assert.match(src('pages/chat-composer.js'), /<span>Memory<\/span><span class="num">\$\{v\}%<\/span>/);   // its own word beside the account limit
});

test('audit fixes: phone tabs fit their words, Health is one switch, the page edge matches the crumb', () => {
  const css = src('aqeelos.css');
  assert.match(css, /\.tab \{ flex: 1 1 auto; padding: 0 12px; \}/);
  assert.match(css, /\.page \{ flex: 1; container: page \/ inline-size; padding: 20px 16px 32px;/);
  assert.match(css, /\.sw::before \{ content: ""; position: absolute; inset: -8px 0; \}/);
  assert.match(src('pages/health.js'), /\$\{seg\('h-tab'/);
  assert.match(src('app.js'), /\$\{on \? icon\('check', 'pop-check'\) : ''\}/);   // the page you are on: a check (round 7 More sheet)
});

test('a restored Chat draft measures wrapping after the textarea has a width', () => {
  const js = src('pages/chat-composer.js');
  assert.match(js, /const grow = .*ta\.scrollHeight/);
  assert.match(js, /if \(ta\.value\) requestAnimationFrame\(grow\);[\s\S]*?ready = true;/);
});
