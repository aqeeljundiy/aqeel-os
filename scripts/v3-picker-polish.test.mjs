// The agent picker (owner's notes, 22 Dec 2026): "Customer Care Support" was cut to "Customer Care Supp..." with room to spare, and the
// picker's rows had no avatars unlike every other list of agents. 23 Dec: the picker stands on top of the chat list, which is one
// agent's at a time (v3-chats-per-agent.test.mjs), and Manage chats in its filter menu opens that agent's chats, so its number is theirs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../app/v3/' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the picker has the whole width beside New chat, so a two-word agent name fits', () => {
  const css = read('pages/chat.css');
  assert.doesNotMatch(css, /\.cx-ag \{[^}]*max-width: \d/);
  assert.match(css, /\.cx-lh > \[data-l="who"\][^{]*\{[^}]*min-width: 0/);
});

test('the picker shows each agent with its avatar', () => {
  assert.match(read('pages/chat-ui.js'), /\$\{x\.lead \|\| ''\}\$\{x\.icon \? icon\(x\.icon\) : ''\}/);
  // the approved drawing: 28 on a computer, 32 on a phone
  assert.match(read('pages/chat.js'), /on: a === agent, lead: A\.av\(a, ph \? 32 : 28\),/);
});

test('the number beside Manage chats is this agent\'s', () => {
  assert.match(read('pages/chat.js'), /label: 'Manage chats', icon: 'archive', note: cur\(\)\.rows && cur\(\)\.total \? n0\(cur\(\)\.total\) : ''/);
});
