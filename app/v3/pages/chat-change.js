// Changing stored chats, in the ways the engine takes since its October 2026 version. It refuses a change that comes without a
// request number and the chat's revision ("client_upgrade_required"), and while it runs it refuses every call that changes many
// chats at once (409, "stop the gateway"). Found 27 Dec 2026: Rename, Delete Selected, Clear empty, Delete old and Import had all
// stopped working. So a name and a delete go to the running engine itself, one chat at a time, and an import names its revision.
const at = (agent, id) => [`/api/sessions/${encodeURIComponent(id)}`, agent];

export const renameChat = (A, agent, id, title) => A.g(...at(agent, id), { method: 'PATCH', body: { title } });

// 'deleted'; 'gone' when it was deleted already; 'running' when it answers right now, and then it stays
export async function deleteChat(A, agent, id) {
  try { await A.g(...at(agent, id), { method: 'DELETE' }); return 'deleted'; }
  catch (e) { if (e.status === 404) return 'gone'; if (e.status === 409) return 'running'; throw e; }
}

const number = () => globalThis.crypto?.randomUUID?.() || 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2);
export async function importChats(A, agent, sessions) {
  const first = sessions[0]?.id; if (!first) throw new Error('No chat in that file has an id, so nothing is imported');
  const now = await A.h(`/sessions/${encodeURIComponent(first)}/mutation-snapshot`, agent, { fresh: true });
  return A.h('/sessions/import', agent, { body: { sessions, profile: agent, request_id: number(), expected_revision: now.runtime_revision } });
}

// the chats a clean-up would take, as the engine itself picks them; nothing is deleted by asking
const wouldGo = async (A, agent, filter) => ((await A.h('/sessions/prune', agent, { body: { ...filter, dry_run: true, profile: agent } })).sessions || []).map(s => ({ agent, id: s.id }));
export const oldChats = (A, agent, days) => wouldGo(A, agent, { older_than_days: days });
// "no messages" by the list, checked against the engine's own count: a shortened chat also says 0 messages while its text is still
// there. When the two differ, that agent's chats stay
export async function emptyChats(A, agent) {
  const [list, c] = await Promise.all([wouldGo(A, agent, { max_messages: 0 }), A.h('/sessions/empty/count', agent, { fresh: true })]);
  return list.length === c.count ? list : [];
}

// deletes a list, three at a time. `say(done)` after each; `go()` false stops before the next one. Five failures in a row end it:
// the engine is not answering, and the rest would fail the same way
export async function deleteMany(A, list, say = () => {}, go = () => true) {
  const out = { deleted: 0, running: 0, failed: 0, left: 0, why: '' }; let i = 0, done = 0, row = 0;
  const work = async () => {
    while (i < list.length && row < 5 && go()) {
      const s = list[i++];
      try { const r = await deleteChat(A, s.agent, s.id); row = 0; if (r === 'running') out.running++; else out.deleted++; }
      catch (e) { row++; out.failed++; out.why = e.message || 'The engine did not answer'; }
      say(++done);
    }
  };
  await Promise.all([work(), work(), work()]);
  out.left = list.length - i;
  return out;
}
