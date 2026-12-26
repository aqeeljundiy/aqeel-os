// Connections in the new design does what the classic one did (25 Dec 2026): asking for something another agent has, moving a
// connection to another agent, what a login may do, sharing it, editing an added app, keys nothing reads, an app of one's own.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { askFor, ownerMenu, shareItems, shareSay, canHtml, setCan, ASKABLE } = await import('../app/v3/pages/logins-more.js');

// the app object with the parts these use; it keeps what was sent
const app = (o = {}) => {
  const sent = [], A = { sent, toasts: [], agents: ['default', 'a1'], agentName: a => ({ default: 'Main', a1: 'One' })[a], av: () => '', isAdmin: () => true, toast: t => A.toasts.push(t),
    act: async (b, fn, done) => { try { const v = await fn(); if (done) A.toasts.push(done); return v; } catch (e) { A.toasts.push(e.message); return undefined; } },
    ui: async (p, q = {}) => { sent.push([q.method || (q.body ? 'POST' : 'GET'), p, q.body || q.q]); if (o.fail) throw Error('No'); return o.answer || { ok: true }; },
    form: async () => o.form ?? null, confirm: async () => o.yes !== false, popover: (b, items) => { A.items = items; } };
  return A;
};
const btnOf = on => ({ dataset: { can: 'send' }, a: { 'aria-checked': String(on) }, getAttribute(k) { return this.a[k]; }, setAttribute(k, v) { this.a[k] = String(v); } });

test('asking sends what, for which agent and why; closing the question sends nothing', async () => {
  const A = app({ form: { why: ' It answers customers ' } });
  assert.equal(await askFor(A, { kind: 'mcp', id: 'hubspot', name: 'HubSpot' }, 'a1'), true);
  assert.deepEqual(A.sent, [['POST', '/access/ask', { kind: 'mcp', id: 'hubspot', agent: 'a1', why: 'It answers customers' }]]);
  const B = app(); assert.equal(await askFor(B, { kind: 'key', id: 'K', name: 'K' }, 'a1'), false); assert.equal(B.sent.length, 0);
});
test('the kinds one can ask for are the ones the server takes', () => {
  const k = /const KINDS=\{([^}]+)\}/.exec(read('app/access-requests.mjs'))[1].split(',').map(x => x.split(':')[0]);
  assert.deepEqual([...ASKABLE].sort(), k.sort());
});
test('moving asks first, and moving to the agent that has it does nothing', async () => {
  const x = { key: 'mcp:notion', owner: 'default', users: [{ id: 'default' }] };
  let done = 0; const A = app(); ownerMenu(A, {}, x, 'Notion', () => done++);
  const of = n => A.items.find(i => i.label === n);
  await of('Main').run(); assert.equal(A.sent.length, 0);
  await of('One').run(); assert.deepEqual(A.sent, [['POST', '/connections/owner', { key: 'mcp:notion', agent: 'a1' }]]); assert.equal(done, 1);
  const N = app({ yes: false }); ownerMenu(N, {}, x, 'Notion', () => done++); await N.items.find(i => i.label === 'One').run(); assert.equal(N.sent.length, 0);
});
test('sharing: never for the owner, one change at a time, and the line says what is unusual', async () => {
  const A = app(), res = { owner: 'default', grants: { a1: 'viewer' } };
  assert.deepEqual(shareItems(A, res, 'g1', 'default', () => {}), []); assert.deepEqual(shareItems(A, null, 'g1', 'a1', () => {}), []);
  assert.equal(shareSay(res, 'a1'), 'Never more than read'); assert.equal(shareSay(res, 'default'), '');
  await shareItems(A, res, 'g1', 'a1', () => {}).find(i => i.label === 'May share it').run();
  assert.deepEqual(A.sent, [['POST', '/sharing/share', { type: 'account', id: 'g1', agent: 'a1', level: 'manager' }]]); assert.equal(res.grants.a1, 'manager');
});
test('what a login may do: read always stays, a refused change goes back', async () => {
  assert.match(canHtml({ can: ['read'], enforce: 'gapi' }), /data-can="read" disabled/);
  const c = { id: 'g1', can: ['read'] }, A = app({ answer: { ok: true, can: ['read', 'send'] } }), b = btnOf(false);
  await setCan(A, b, c); assert.deepEqual(A.sent[0][2], { id: 'g1', can: ['read', 'send'] }); assert.deepEqual(c.can, ['read', 'send']); assert.equal(b.a['aria-checked'], 'true');
  const F = app({ fail: true }), b2 = btnOf(true); await setCan(F, b2, c); assert.equal(b2.a['aria-checked'], 'true'); assert.deepEqual(c.can, ['read', 'send']);
});
test('a service that needs an app of one\'s own is recognised with the server\'s own test', () => {
  const re = s => /=(\/client registration.*?\/i)[;\s]/.exec(s.replace(/ = /g, '='))?.[1];
  assert.ok(re(read('app/v3/pages/abilities-kit.js'))); assert.equal(re(read('app/v3/pages/abilities-kit.js')), re(read('app/people.js')));
});
test('a login can be disconnected, and an owner is moved before it is taken away', () => {
  const s = read('app/v3/pages/logins.js');
  assert.match(s, /A\.ui\('\/connected-accounts\/disconnect', \{ body: \{ id: ca \} \}\)/); assert.match(s, /disabled: owns, two: owns \? 'Move it to another agent first'/);
});
