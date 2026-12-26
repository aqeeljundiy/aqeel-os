// Changing stored chats (27 Dec 2026): the engine refuses a change without a revision and every "many at once" call while it runs,
// so Rename, Delete Selected, Clear empty, Delete old and Import did nothing. Here a stand-in engine refuses the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { renameChat, deleteChat, deleteMany, emptyChats, importChats, oldChats } from '../app/v3/pages/chat-change.js';

const err = (status, message) => Object.assign(new Error(message), { status });
function engine({ chats = {}, empty = null, answering = [], down = () => false } = {}) {
  const log = [];
  return { log, chats,
    async g(path, agent, o = {}) {
      const id = decodeURIComponent(path.split('/').pop()); log.push(o.method + ' ' + agent + ' ' + id); await new Promise(r => setTimeout(r, 1));
      if (down(id)) throw err(502, 'The engine did not answer');
      if (!chats[id]) throw err(404, 'Session not found');
      if (answering.includes(id)) throw err(409, 'session_active_turn');
      if (o.method === 'DELETE') { delete chats[id]; return { deleted: true }; }
      Object.assign(chats[id], o.body); return {};
    },
    async h(path, agent, o = {}) {
      log.push((o.method || (o.body ? 'POST' : 'GET')) + ' ' + path);
      if (/mutation-snapshot$/.test(path)) return { exists: false, runtime_revision: 4 };
      if (path === '/sessions/empty/count') return { count: empty ?? Object.values(chats).filter(c => !c.n).length };
      if (path === '/sessions/prune') { if (!o.body.dry_run) throw err(409, 'Exclusive maintenance refused'); const b = o.body; return { sessions: Object.entries(chats).filter(([, c]) => ('max_messages' in b ? !c.n : c.days > b.older_than_days)).map(([id]) => ({ id })) }; }
      if (path === '/sessions/import') { if (!o.body.request_id || o.body.expected_revision == null) throw err(409, 'client_upgrade_required'); return { imported: o.body.sessions.length }; }
      throw err(409, 'client_upgrade_required');
    } };
}

test('a rename and a delete go to the running engine, one chat at a time', async () => {
  const A = engine({ chats: { 'a b': { n: 1 }, busy: { n: 1 } }, answering: ['busy'] });
  await renameChat(A, 'x', 'a b', 'New name'); assert.equal(A.chats['a b'].title, 'New name');
  assert.equal(await deleteChat(A, 'x', 'a b'), 'deleted'); assert.equal(await deleteChat(A, 'x', 'a b'), 'gone', 'deleted already is done, not an error');
  assert.equal(await deleteChat(A, 'x', 'busy'), 'running'); assert.ok(A.chats.busy, 'a chat that is answering stays');
  assert.deepEqual(A.log, ['PATCH x a b', 'DELETE x a b', 'DELETE x a b', 'DELETE x busy']);
});
test('an import names the revision it was made for', async () => {
  const A = engine(); assert.equal((await importChats(A, 'x', [{ id: 's1' }, { id: 's2' }])).imported, 2);
  await assert.rejects(importChats(A, 'x', [{ title: 'no id' }]), /No chat in that file has an id/);
});
test('a clean-up takes what the engine picks, and empty chats only when the engine counts the same', async () => {
  const chats = { e1: { n: 0, days: 1 }, e2: { n: 0, days: 400 }, full: { n: 3, days: 400 } };
  assert.deepEqual((await emptyChats(engine({ chats }), 'x')).map(s => s.id), ['e1', 'e2']);
  assert.deepEqual(await emptyChats(engine({ chats, empty: 1 }), 'x'), [], 'one of them still holds text: nothing of this agent goes');
  assert.deepEqual((await oldChats(engine({ chats }), 'x', 90)).map(s => s.agent + s.id), ['xe2', 'xfull']);
});
test('many chats: all counted, a running one kept, Stop stops, and an engine that is down ends it', async () => {
  const many = () => Object.fromEntries(Array.from({ length: 30 }, (_, i) => ['c' + i, { n: 1 }])), list = A => Object.keys(A.chats).map(id => ({ agent: 'x', id }));
  let A = engine({ chats: many(), answering: ['c7'] }), seen = 0;
  assert.deepEqual(await deleteMany(A, list(A), n => { seen = n; }), { deleted: 29, running: 1, failed: 0, left: 0, why: '' }); assert.equal(seen, 30); assert.deepEqual(Object.keys(A.chats), ['c7']);
  A = engine({ chats: many() }); let on = true; const r = await deleteMany(A, list(A), n => { if (n === 9) on = false; }, () => on);
  assert.equal(r.deleted + r.left, 30); assert.ok(r.deleted < 13 && Object.keys(A.chats).length === r.left, 'nothing more goes after Stop');
  A = engine({ chats: many(), down: () => true }); const d = await deleteMany(A, list(A));
  assert.ok(d.failed >= 5 && d.failed < 9 && d.left > 20); assert.match(d.why, /did not answer/); assert.equal(Object.keys(A.chats).length, 30);
});
test('no page uses the ways the engine refuses', () => {
  const dir = new URL('../app/v3/pages/', import.meta.url);
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js') && f !== 'chat-change.js')) {
    const s = fs.readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(s, /A\.h\(['`]\/sessions\/(bulk-delete|prune|import|empty['`])/, f); assert.doesNotMatch(s, /A\.h\(`\/sessions\/\$\{[^}]*\}`,[^\n]{0,60}method: '(PATCH|DELETE)'/, f);
  }
});
