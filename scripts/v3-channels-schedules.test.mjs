// A schedule that sends through another agent's channel, or a second number (25 Dec 2026). The engine calls such a one "local"; the pages
// must show the real channel and must never save or copy it back as "this app".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withRelay, whereTo, copyTo } from '../app/v3/pages/schedules.js';
import { sharedWays } from '../app/v3/pages/automations-sched.js';

const N = { default: 'Donna', 'ads-bot': 'Ads Bot', fixer: 'Fixer' }, A0 = { agentName: a => N[a] || a };
const RELAYS = { 'ads-bot|j1': { owner: 'default', platform: 'whatsapp' } };

test('the channel is put back on the schedule, and a schedule with its own way out keeps it', () => {
  assert.equal(withRelay({ id: 'j1', profile: 'ads-bot', deliver: 'local' }, RELAYS).deliver, 'relay:default|whatsapp');
  assert.equal(withRelay({ id: 'j1', profile: 'ads-bot', deliver: 'telegram:1' }, RELAYS).deliver, 'telegram:1');
  assert.equal(withRelay({ id: 'j1', profile: 'fixer', deliver: 'local' }, RELAYS).deliver, 'local', 'the same id at another agent is another schedule');
  assert.equal(withRelay({ id: 'j1', profile: 'ads-bot', deliver: 'local' }, null).deliver, 'local', 'not loaded');
});

test('it reads as the app and the agent whose channel it is', () => {
  assert.deepEqual(whereTo('relay:default|whatsapp', {}, A0), ['WhatsApp', 'through Donna']);
  assert.deepEqual(whereTo('relay:default--whatsapp-2|whatsapp', {}, A0), ['WhatsApp 2', 'through Donna']);
  assert.deepEqual(whereTo('local', {}, A0), ['This app', 'Chat, scheduled runs']);
});

test('what an agent may send through besides its own: its second number, a shared one, the main agent to the owner', () => {
  const got = sharedWays(A0, [{ id: 'whatsapp', owner: 'fixer', platform: 'whatsapp', name: 'WhatsApp (main)' }, { id: 'support', owner: 'fixer--whatsapp-2', platform: 'whatsapp', name: 'Support' }, { id: 'whatsapp@ads-bot', owner: 'ads-bot', platform: 'whatsapp', name: 'x' }, { id: 'telegram@you', owner: 'default', platform: 'telegram', toYou: true }], 'fixer');
  assert.deepEqual(got.map(x => [x.id, x.name]), [['relay:fixer--whatsapp-2|whatsapp', 'Support, WhatsApp 2'], ['relay:ads-bot|whatsapp', 'WhatsApp, shared by Ads Bot'], ['relay:default|telegram', 'Telegram to the owner, through Donna']], 'its own first one is in the engine\'s list already');
  assert.deepEqual(sharedWays(A0, null, 'fixer'), []);
});

async function copy(channels) {
  const sent = [], said = [], A = { ...A0, agents: Object.keys(N), agentTitle: () => '', mayEdit: () => true, form: async () => ({ agent: 'fixer', name: 'Copy' }), act: (b, f) => f(), toast: t => said.push(t),
    ui: async () => { if (!channels) throw new Error('down'); return { channels }; }, h: async (p, ag, o) => { sent.push([p, ag, o.body]); return { id: 'n1' }; } };
  await copyTo(A, { id: 'j1', profile: 'ads-bot', name: 'Report', deliver: 'relay:default|whatsapp', schedule: { expr: '0 8 * * *' } }, () => {});
  return { deliver: sent[0][2].deliver, paused: /pause$/.test(sent[1][0]), said: said.at(-1) };
}
test('a copy keeps the channel only when the other agent may use it, and says so when not', async () => {
  const yes = await copy([{ owner: 'default', platform: 'whatsapp' }]); assert.equal(yes.deliver, 'relay:default|whatsapp'); assert.equal(yes.paused, true); assert.doesNotMatch(yes.said, /this app/);
  for (const c of [[{ owner: 'default', platform: 'telegram' }], null]) { const no = await copy(c); assert.equal(no.deliver, 'local'); assert.match(no.said, /this app/); }
});

test('saving a schedule sends where it goes only when that was changed', () => {
  const s = fs.readFileSync(new URL('../app/v3/pages/automations-sched.js', import.meta.url), 'utf8');
  assert.match(s, /if \(editing && s\.deliver === \(j\.deliver \|\| 'local'\)\) delete body\.deliver;/);
  const server = fs.readFileSync(new URL('../app/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /relay:/, 'the server still takes relay:<agent>|<app>');
});
