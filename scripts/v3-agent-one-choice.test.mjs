// The top bar's agent picker and the chat list's agent filter are one choice (owner, 22 Dec 2026, circling the picker: "can we
// just make this thing ... also filter out the chat"). Round 9 had kept them apart. Nothing is cut: "All agents" is in both menus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../app/v3/' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const chat = read('pages/chat.js'), app = read('app.js');

// 23 Dec 2026, the approved boards: what you typed goes along to the agent you pick (carry), the rest is the same
test('picking an agent in the top bar also filters the list to it', () => {
  assert.match(chat, /const pick = a => \{ carry\(a\); S\.agent = a; ls\.set\('aq3-chat-agent', a\); S\.who = a; ls\.set\('aq3-chat-who', a\);/);
});

test('picking an agent in the list filter also sets who you talk to, and opens its new chat on a computer', () => {
  assert.match(chat, /if \(a && a !== agent\) \{ S\.agent = a; ls\.set\('aq3-chat-agent', a\); if \(!phone\) A\.go\(A\.href\('chat', a, 'new'\)\); \}/);
});

test('"All agents" is in the top bar picker too, and only widens the list', () => {
  assert.match(chat, /<div class="cmd-group">Chat list\.<\/div>\$\{whoRow\('', 'all'\)\}/);
  assert.match(chat, /else if \(x\.dataset\.i === 'all'\) setWho\(''\);/);
});

test('a chat of another agent moves the filter to it; with the list on all agents it stays there', () => {
  assert.match(chat, /if \(S\.who && S\.who !== agent\) \{\n    if \(a0\) \{ S\.who = agent;/);
});

test('the tab highlight does not throw when the frame has no More tab', () => {
  assert.match(app, /const more = \$\('#more'\); if \(more\) \{/);
});
