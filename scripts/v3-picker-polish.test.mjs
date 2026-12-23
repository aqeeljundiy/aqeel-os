// The agent picker after it became one choice with the list filter (owner's notes, 22 Dec 2026): "Biomarkers Support" was cut
// to "Biomarkers Supp..." with room in the top bar, the picker's rows had no avatars unlike every other list of agents, and
// "Manage chats 349" read as the filtered agent's count while the list showed one agent's 100 chats.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../app/v3/' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the picker has room for a two-word agent name', () => {
  assert.match(read('pages/chat.css'), /^\.cx-agent \{ max-width: 280px; \}/m);
});

test('the picker shows each agent with its avatar', () => {
  assert.match(read('pages/chat-ui.js'), /\$\{x\.lead \|\| ''\}\$\{x\.icon \? icon\(x\.icon\) : ''\}/);
  // 23 Dec 2026, drawing of the agent picker on a phone: the picture is 32 there
  assert.match(read('pages/chat.js'), /on: a === agent, lead: A\.av\(a, ph \? 32 : 24\),/);
});

test('with the list on one agent, Manage chats says its total is every agent\'s', () => {
  assert.match(read('pages/chat.js'), /textContent = S\.who \? "Manage every agent's chats" : 'Manage chats';/);
});
