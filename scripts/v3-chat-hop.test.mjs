// Pressing another chat in the list (owner, 21 Dec 2026: "a split second of the frame where the UI is different"):
// leaving one chat for another kept removing the chat layout (cx-on) and clearing the top bar before the new chat drew,
// so for a frame or two the top bar went full width and the chat dropped 48 px (layout shift 0.194 twice, live box).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../app/v3/' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('a hop between chats keeps the chat layout and the top bar until the new chat draws', () => {
  const app = read('app.js'), chat = read('pages/chat.js');
  const hop = app.indexOf('A._chatHop = chatHop;'), leave = app.indexOf('if (cur.leave) { try { cur.leave();');
  assert.ok(hop > 0 && hop < leave, 'the router says it is a hop before the old chat leaves');
  assert.match(app, /if \(!chatHop\) \{ A\.bar\(''\); A\.crumb\(\); \}/);
  // round 11 (22 Dec 2026): leaving Chat drops the layout when the next page clears it (swapNow), not at once
  assert.match(chat, /if \(!A\._chatHop\) A\._afterClear = \(\) => html\.classList\.remove\('cx-on', 'cx-thread'\);/);
  // the manage page still turns the chat layout off itself
  assert.match(chat, /if \(a0 === 'manage' && !A\.agents\.includes\('manage'\)\) \{\n    html\.classList\.remove\('cx-on', 'cx-thread'\);/);
});
