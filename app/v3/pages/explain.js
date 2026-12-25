// What a skill, a tool or a plugin is called and does, in plain words (25 Dec 2026: only the old design had both).
// 1. The names people gave (GET and PUT /ui/labels { kind, id, name, description }): they always win, and admins change them.
// 2. One title and one short summary the server writes with a cheap model and keeps (POST /ui/explain), once for everybody.
//
//   const stop = explain(A, 'skill', items, (id, x) => { ... x.title, x.summary, x.own ... }, { alive: r.alive });
//     items [{ id, name, desc }]; got runs once for each item whose words are known, the known ones first. What is not written yet is
//     asked for again, four times at most; then the item keeps the words it has. Call it after the page is drawn; stop() ends it.
//   rename(A, 'skill', { id, name, summary }, () => draw());   the form of "Name and description", admins only
// Kinds: skill, mcp, plugin, and for names only also ca, google, ads, key, channel, kirimdev, agent (app/labels.mjs).
const KNOWN = new Map(), WAIT = [8000, 12000, 16000, 20000], LOT = 300;   // the server takes 300 items in one question
let own = {}, ownAt = 0;
const key = (kind, id) => kind + ':' + id;
// the names people gave, read at most every half minute
export async function names(A, fresh = false) {
  if (!fresh && Date.now() - ownAt < 30000) return own;
  try { own = (await A.ui('/labels', { fresh })).labels || {}; ownAt = Date.now(); } catch (e) { /* the last names stay */ }
  return own;
}
// the words known now for one item, or null: a person's name first, what is missing from the written ones
export function explained(kind, id) {
  const o = own[key(kind, id)], w = KNOWN.get(key(kind, id));
  return o?.name || o?.description ? { title: o.name || w?.title || '', summary: o.description || w?.summary || '', own: !o.builtIn } : w || null;
}
export function explain(A, kind, items, got, { alive = () => true, wait = WAIT, timer = setTimeout, stop = clearTimeout } = {}) {
  let over = false, t = 0, tries = 0;
  const open = new Map();
  const start = async () => {
    await names(A); if (over || !alive()) return;
    for (const i of items || []) {
      const k = explained(kind, i.id); if (k) got(i.id, k);
      if (!(k?.title && k?.summary) && i.id && (i.name || i.desc)) open.set(String(i.id), { id: String(i.id), name: String(i.name || i.id), desc: String(i.desc || '').slice(0, 600) });
    }
    round();
  };
  const round = async () => {
    if (over || !alive() || !open.size) return;
    const all = [...open.values()]; let pending = false, failed = false;
    for (let k = 0; k < all.length; k += LOT) {
      const a = await A.ui('/explain', { method: 'POST', body: { kind, items: all.slice(k, k + LOT) } }).catch(() => null);
      if (over || !alive()) return;
      if (!a) { failed = true; break; }
      pending ||= !!a.pending;
      for (const [id, x] of Object.entries(a.items || {})) if (open.has(id) && (x?.title || x?.summary)) { open.delete(id); KNOWN.set(key(kind, id), x); got(id, explained(kind, id)); }
    }
    if (open.size && (pending || failed) && tries < wait.length) t = timer(round, wait[tries++]);
  };
  start();
  return () => { over = true; stop(t); };
}
// change what people read; its id stays, so agents and tools that name it keep working
export async function rename(A, kind, { id, name = '', summary = '' }, done) {
  await names(A); const now = explained(kind, id);
  const f = await A.form({ title: 'Name and description', sub: `Only what people read changes. Agents and tools still use ${id}.`, fields: [
    { name: 'name', label: 'Name', value: now?.title || name },
    { name: 'description', label: 'What it does', value: now?.summary || summary, type: 'textarea', rows: 3, hint: 'One line in plain words. Leave both empty to go back to its own name.' }] });
  if (!f) return;
  const body = { kind, id, name: String(f.name || '').trim(), description: String(f.description || '').trim() }, back = !body.name && !body.description;
  const r = await A.act(null, () => A.ui('/labels', { method: 'PUT', body }), back ? 'It has its own name again' : 'Saved');
  if (r === undefined) return;
  if (r?.label) own[key(kind, id)] = r.label; else { delete own[key(kind, id)]; KNOWN.delete(key(kind, id)); }
  done?.(explained(kind, id));
}
