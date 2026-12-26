// Copying, naming and the Tebar webhook in the new design (25 Dec 2026): what only the classic design could do.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const { slug, copyTargets, duplicate, renameId, nameIt, nameable } = await import('../app/v3/pages/abilities-share.js');
const { friendly, nameWithSlug, loadNames, labelOf } = await import('../app/v3/pages/abilities-kit.js');
const { isTebar } = await import('../app/v3/pages/tebar-hook.js');
const app = (o = {}) => { const sent = []; return { sent, toasts: [], agents: ['default', 'a1', 'a2'], agentName: a => a, isAdmin: () => o.admin !== false, mayEdit: a => (o.edit || ['default', 'a1', 'a2']).includes(a),
  toast(t) { this.toasts.push(t); }, act: async (b, fn) => { try { return await fn(); } catch { return undefined; } }, prompt: async () => o.say ?? null, form: async () => o.form ?? null,
  ui: async (p, q = {}) => { sent.push([q.method || (q.body ? 'POST' : 'GET'), p, q.body]); return o.answer?.[p] ?? { ok: true, name: q.body?.to }; } }; };

test('a skill can go only to agents this person may change, and never back to where it came from', () => {
  assert.deepEqual(copyTargets(app(), 'default'), ['a1', 'a2']); assert.deepEqual(copyTargets(app({ edit: ['default', 'a2'] }), 'default'), ['a2']);
  assert.deepEqual(copyTargets(app({ edit: ['a1', 'a2'] }), 'default'), [], 'not from an agent they may not change');
});
test('a second copy and a new ID: a name is written the way the server takes it, and nothing goes without one', async () => {
  assert.equal(slug('  My Notes 2! '), 'my-notes-2');
  const A = app({ say: 'My Notes 2' }); await duplicate(A, { kind: 'skill', name: 'notes', label: 'Notes', from: 'a1' });
  assert.deepEqual(A.sent, [['POST', '/share/duplicate', { kind: 'skill', agent: 'a1', name: 'notes', to: 'my-notes-2' }]]);
  const B = app({ say: 'crm' }); await renameId(B, { name: 'crm', label: 'CRM', from: 'a1' }); assert.equal(B.sent.length, 0, 'the same ID changes nothing');
  const C = app(); await renameId(C, { name: 'crm', label: 'CRM', from: 'a1' }); await duplicate(C, { kind: 'mcp', name: 'crm', label: 'CRM', from: 'a1' }); assert.equal(C.sent.length, 0, 'cancelled');
});
test('a name people gave shows in the lists; without one the ID is written for people as before', async () => {
  await loadNames(app({ answer: { '/labels': { labels: { 'skill:crm-notes': { name: 'Customer notes' } } } } }));
  assert.equal(friendly('crm-notes', 'skill'), 'Customer notes'); assert.equal(friendly('crm-notes', 'plugin'), 'CRM notes'); assert.equal(friendly('crm-notes'), 'CRM notes');
  assert.match(nameWithSlug('crm-notes', 'skill'), /^Customer notes <small class="ab-slug">crm-notes<\/small>$/); assert.equal(labelOf('skill', 'other'), null);
  assert.deepEqual(['google-ads'].map(friendly), ['Google Ads'], 'as a map callback the position is not a kind');
});
test('naming is for admins, for the kinds the server takes, and both left empty goes back to the default', async () => {
  const kinds = /LABEL_KINDS=\[([^\]]+)\]/.exec(read('app/labels.mjs'))[1].replace(/'/g, '').split(',');
  for (const k of kinds) assert.equal(nameable(app(), k), true, k); assert.equal(nameable(app(), 'code'), false); assert.equal(nameable(app({ admin: false }), 'skill'), false);
  const A = app({ form: { name: ' ', description: '' } }); await nameIt(A, { kind: 'skill', id: 'x' }); assert.deepEqual(A.sent[0], ['PUT', '/labels', { kind: 'skill', id: 'x', name: '', description: '' }]);
});
test('the webhook part shows on the Tebar app only, as in the classic design', () => {
  const t = { kind: 'mcp', type: 'app', id: 'tebar' };
  assert.equal(isTebar(t), true); assert.equal(isTebar({ ...t, id: 'tebar-2' }), true); assert.equal(isTebar({ ...t, own: true }), false); assert.equal(isTebar({ ...t, id: 'tebarkan' }), false); assert.equal(isTebar(null), false);
  assert.doesNotMatch(read('app/v3/pages/tebar-hook.js'), /console\./, 'the secret is never written to the console');
});
test('one of your own model addresses can get a new key, with its address and name kept', () => {
  const s = read('app/v3/pages/models-add.js');
  assert.match(s, /'\/connect\/custom'/); assert.match(s, /if \(!v && !p\.custom\)/); assert.match(s, /\|\| \(p\.base \? p\.name : undefined\)/);
});
test('Keys and secrets shows the one-time links an agent made, and can cancel one', () => {
  const s = read('app/v3/pages/keys.js'), ev = [...read('app/secret-links.mjs').matchAll(/log\(r,'(\w+)'/g)].map(x => x[1]).filter(x => x !== 'created');
  assert.match(s, /'\/secret-links\/cancel'/); assert.ok(ev.length); for (const e of new Set(ev)) assert.match(s, new RegExp(`\\b${e}: \\[`), 'an ending without words: ' + e);
});
