// Abilities, the parts every kind has (25 Dec 2026, brought over from the classic design: people.js, labels.js): a skill or
// a plugin copied to other agents, a second copy on the same agent, an app's own id, and the name and line people read.
// Data: GET /ui/share/used?kind=. Changes: POST /ui/share, /ui/share/duplicate, /ui/share/rename-mcp, PUT /ui/labels.
import { esc } from '../fmt.js';
import { btn, tag, toggle, skLines, note } from '../ui.js';
import { drawerOf, line, loadNames } from './abilities-kit.js';

const listOf = l => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);
export const slug = s => String(s || '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
// the agents this person may copy a skill or a plugin to
export const copyTargets = (A, from) => (A.mayEdit(from, 'skills') ? A.agents.filter(a => a !== from && A.mayEdit(a, 'skills')) : []);

// x: { kind: 'skill' | 'plugin', name: its id, label: what people call it, from: the agent that has it }
export async function copyToAgents(A, x, done) {
  const others = copyTargets(A, x.from), pick = new Set();
  const dr = drawerOf(A, { title: `Copy ${esc(x.label)}`, sub: esc(`From ${A.agentName(x.from)}, with its settings`), label: 'Copy to other agents', body: skLines(4) });
  const body = dr.querySelector('.drawer-body'), foot = dr.querySelector('.drawer-foot');
  const has = await A.ui('/share/used', { q: { kind: x.kind } }).then(m => m?.[x.name] || [], () => []);
  body.innerHTML = `<div class="ab-form">${note('Each agent gets its own copy. A later change stays on the agent you change.', 'info')}
    <div class="ch-rows">${others.map(a => line(A.av(a, 24), esc(A.agentName(a)), esc(A.agentTitle(a) || ''), has.includes(a) ? tag('Has it', 'grey') : toggle(false, `data-to="${esc(a)}"`, 'Copy to ' + A.agentName(a)))).join('')}</div></div>`;
  foot.innerHTML = `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Copy', { kind: 'dark', act: 'copy', attrs: 'disabled' })}`;
  const send = (to, replace) => A.ui('/share', { body: { kind: x.kind, name: x.name, from: x.from, to, ...(replace ? { replace: true } : {}) } });
  dr.onclick = async e => {
    const t = e.target.closest('[data-to]');
    if (t) { const on = t.getAttribute('aria-checked') !== 'true'; t.setAttribute('aria-checked', on); pick[on ? 'add' : 'delete'](t.dataset.to); foot.querySelector('[data-act="copy"]').disabled = !pick.size; return; }
    const b = e.target.closest('[data-act="copy"]'); if (!b || b.disabled) return;
    let r = await A.act(b, () => send([...pick])); if (r === undefined) return;
    // an agent with a copy of its own (maybe changed, maybe switched off): replaced only when the person says so
    const own = (r.failed || []).filter(f => f.exists).map(f => f.agent);
    let bad = (r.failed || []).filter(f => !f.exists), ok = r.done || [];
    if (own.length && await A.confirm({ title: 'Replace the copy they have?', body: `${listOf(own.map(a => A.agentName(a)))} already ${own.length === 1 ? 'has its' : 'have their'} own copy, maybe changed or switched off. This one takes its place.`, yes: 'Replace' })) {
      r = await A.act(b, () => send(own, true)); if (r) { ok = [...ok, ...(r.done || [])]; bad = [...bad, ...(r.failed || [])]; }
    }
    if (bad.length) A.toast(`${ok.length ? `Copied to ${listOf(ok.map(a => A.agentName(a)))}. ` : ''}${bad.map(f => `${A.agentName(f.agent)} did not get it: ${f.error}`).join('. ')}`, 'neg');
    else if (ok.length) A.toast(`Copied to ${listOf(ok.map(a => A.agentName(a)))}`);
    if (ok.length) { A.closeDrawer(); done?.(); }
  };
}

// a second copy on the same agent, to change separately (two logins of one app, a skill with other instructions)
export async function duplicate(A, x, done) {
  const v = await A.prompt({ title: `Make a second copy of ${x.label}`, label: x.kind === 'mcp' ? 'Name of the copy. It starts with the same settings' : 'Name of the copy. You can change it separately', value: x.name + '-2', yes: 'Make the Copy' });
  const to = slug(v); if (!to) return;
  const j = await A.act(null, () => A.ui('/share/duplicate', { body: { kind: x.kind, agent: x.from, name: x.name, to } }));
  if (j) { A.toast(`${j.name} is added`); done?.(j.name); }
}

// the id an agent uses for an app: its tools are named after it, so it is apart from the name people read
export async function renameId(A, x, done) {
  const v = await A.prompt({ title: `Change the ID of ${x.label}`, label: `The word ${A.agentName(x.from)} uses for it. Its sign-in goes along`, value: x.name, yes: 'Change' });
  const to = slug(v); if (!to || to === x.name) return;
  if (await A.act(null, () => A.ui('/share/rename-mcp', { body: { agent: x.from, from: x.name, to } }), `Its ID is ${to} now. The agent uses it from its next message`) !== undefined) done?.(to);
}

// what people read; both left empty brings its own name back
const NAMED = ['skill', 'mcp', 'plugin', 'ca', 'google', 'ads', 'key', 'channel', 'kirimdev', 'agent'];
export const nameable = (A, kind) => A.isAdmin() && NAMED.includes(kind);
export async function nameIt(A, x, done) {
  const v = await A.form({ title: 'Name and description', sub: `Only what people read changes. Agents still use its ID, ${x.id}.`, yes: 'Save', fields: [
    { name: 'name', label: 'Name', value: x.name || '', hint: 'Leave both empty to go back to its own name' }, { name: 'description', label: 'What it does, in one line', type: 'textarea', rows: 2, value: x.description || '' }] });
  if (!v) return;
  const name = v.name.trim(), description = v.description.trim();
  if (await A.act(null, () => A.ui('/labels', { method: 'PUT', body: { kind: x.kind, id: x.id, name, description } }), name || description ? 'Saved' : 'Its own name is back') === undefined) return;
  await loadNames(A); done?.();
}
