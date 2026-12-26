// What only the classic design could do until 25 Dec 2026, now in the new one: signing in to an account and hearing how it
// went, who gets a skill, where alerts and reports go, who added a person by hand, what Code has on each computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const { outcome } = await import('../app/v3/pages/logins-signin.js');
const { skillRule, skillOpen, skillChange } = await import('../app/v3/pages/abilities-share.js');
const { splitTopic, placeSay } = await import('../app/v3/pages/teams.js');
const { addedBy, addedSay } = await import('../app/v3/pages/channels.js');
const { codeSay } = await import('../app/v3/pages/logins.js');
const A = { agentName: a => ({ default: 'Donna', ads: 'Ads Bot', desk: 'Support Desk', new: 'New One' })[a] || a };

test('a sign-in waits, works or says why, in the words of Google, Microsoft and Slack alike', () => {
  assert.deepEqual(outcome('google', { waiting: true }), { waiting: true });
  assert.equal(outcome('google', { ok: true, email: 'a@example.com' }).email, 'a@example.com');
  assert.deepEqual(outcome('microsoft', { ok: false, error: 'The account said no. Press Connect again.' }), { error: 'The account said no' }, 'no button that is not there');
  assert.deepEqual(outcome('google', {}), { error: 'The sign-in did not finish' });
  assert.deepEqual(outcome('slack', { status: 'approved' }), { ok: true }); assert.deepEqual(outcome('slack', { status: 'pending' }), { waiting: true });
  assert.match(outcome('slack', { status: 'expired', error: 'too late' }).error, /Slack did not finish the sign-in: too late/);
  assert.doesNotMatch(read('app/v3/pages/logins-signin.js'), /console\.|localStorage|sessionStorage/, 'the address with its code is kept nowhere');
});
test('who gets a skill: the rule is found with or without its folder, and what a choice changes is said before it is saved', () => {
  const s = { name: 'google-ads', category: 'ads' }, all = ['default', 'ads', 'desk', 'new'], who = { owner: 'ads', holders: ['default', 'ads', 'desk'] };
  assert.deepEqual(skillRule({ restricted: { 'ads/google-ads': ['desk'] } }, s), ['desk']); assert.deepEqual(skillRule({ restricted: { 'google-ads': ['desk'] } }, s), ['desk']); assert.equal(skillRule({}, s), null);
  assert.equal(skillOpen({}, s), true); assert.equal(skillOpen({ open: ['ads/google-ads'] }, s), true); assert.equal(skillOpen({ open: [] }, s), false, 'a new skill stays with its maker until it is shared');
  assert.equal(skillChange(A, all, who, true, new Set()), 'New One gets it at once');
  assert.equal(skillChange(A, all, who, false, new Set(['ads'])), 'Support Desk loses it', 'the main agent and the maker always keep it');
  assert.equal(skillChange(A, all, who, false, new Set(['ads', 'desk'])), 'Nobody gets it or loses it now');
  assert.equal(skillChange(A, all, who, false, new Set(['new'])), 'New One gets it at once. Support Desk loses it');
});
test('alerts and reports: the chat and its topic come apart and are said as people know them', () => {
  assert.deepEqual(splitTopic('-1000001:7'), ['-1000001', '7']); assert.deepEqual(splitTopic('-1000001'), ['-1000001', '']); assert.deepEqual(splitTopic(''), ['', '']);
  const D = { channels: [{ id: 't', name: 'Telegram (main)' }] };
  assert.equal(placeSay(D, {}), 'The main agent’s own chat'); assert.equal(placeSay(D, { channel: 't' }), 'Telegram'); assert.equal(placeSay(D, { channel: 't', name: 'Telegram (main), Family group' }), 'Telegram, Family group');
});
test('a person added by hand shows who added them, found by any of their ids, on that channel only', () => {
  const all = { 'default|whatsapp|+628000000001': { by: 'Rina', note: 'Sales team' }, 'default|slack|U0ABC': { by: 'Budi', note: '' } };
  assert.equal(addedSay(addedBy(all, { agent: 'default', platform: 'whatsapp' }, { id: '99@lid', aliases: ['628000000001@s.whatsapp.net'] })), 'Added by Rina: Sales team');
  assert.equal(addedSay(addedBy(all, { agent: 'default', platform: 'slack' }, { id: 'u0abc' })), 'Added by Budi');
  assert.equal(addedBy(all, { agent: 'ads', platform: 'slack' }, { id: 'U0ABC' }), null); assert.equal(addedSay(null), ''); assert.equal(addedBy(undefined, { agent: 'a', platform: 'slack' }, { id: 'x' }), null);
});
test('a computer says what Code has there, and nothing when it has not reported', () => {
  assert.equal(codeSay({}), ''); assert.equal(codeSay({ report: { github: [{ user: 'rina' }], mcp: ['notion', 'figma'] } }), 'GitHub: rina. Apps: notion, figma'); assert.equal(codeSay({ report: {} }), 'GitHub: not signed in. Apps: none');
});
test('the screen can be given a browser, and runs through a shared channel say whose it is', () => {
  assert.match(read('app/v3/pages/chat-screen.js'), /'\/screen\/browser'/);
  for (const f of ['chat-search', 'schedules-runs', 'automations-sched']) assert.doesNotMatch(read(`app/v3/pages/${f}.js`), /whereTo\([^()]*\)(?<!, A\))/, f);
});
