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

// ---------- which agents get a skill (admins): every agent and new ones, or only the ones picked ----------
// The agent that made it and the main agent always keep it. GET /ui/skills-policy/who?skill=, PUT /ui/skills-policy
// {skill, agents: null | [names]}. An agent that gets it has a copy at once; one that loses it has it put aside, not deleted.
export const skillKey = s => (s.category ? s.category + '/' : '') + s.name;
export const skillRule = (pol, s) => { const r = pol?.restricted || {}; return r[skillKey(s)] || Object.entries(r).find(([k]) => k.split('/').pop() === s.name)?.[1] || null; };
export const skillOpen = (pol, s) => !Array.isArray(pol?.open) || pol.open.some(k => k.split('/').pop() === s.name);
// what a choice changes, in words, before it is saved
export function skillChange(A, all, who, every, pick) {
  const has = new Set(who.holders || []), want = every ? all : all.filter(a => a === who.owner || pick.has(a)), say = l => listOf(l.map(a => A.agentName(a)));
  const gain = want.filter(a => !has.has(a)), lose = every ? [] : all.filter(a => a !== 'default' && has.has(a) && !want.includes(a));
  return [gain.length ? `${say(gain)} ${gain.length === 1 ? 'gets' : 'get'} it at once` : '', lose.length ? `${say(lose)} ${lose.length === 1 ? 'loses' : 'lose'} it` : ''].filter(Boolean).join('. ') || 'Nobody gets it or loses it now';
}
export async function whoGets(A, s, label, done) {
  const key = skillKey(s), all = A.agents.filter(a => !a.includes('--'));
  const d = drawerOf(A, { title: `Who can use ${esc(label)}`, sub: 'The main agent always has it', label: 'Who can use it', body: skLines(5) }), body = d.querySelector('.drawer-body'), foot = d.querySelector('.drawer-foot');
  let pol, who; try { [pol, who] = await Promise.all([A.ui('/skills-policy'), A.ui('/skills-policy/who', { q: { skill: key } })]); } catch (e) { body.innerHTML = A.fail('who has it', e); return; }
  const rule = skillRule(pol, s), pick = new Set((rule || who.holders || []).filter(a => a !== 'default')); let every = !rule && skillOpen(pol, s);
  const was = JSON.stringify([every, [...pick].sort()]), others = all.filter(a => a !== 'default');
  const paint = () => {
    body.innerHTML = `<div class="ab-form"><div class="ab-swrow"><span class="two"><span>Every agent</span><small>New agents get it too</small></span>${toggle(every, 'data-every', 'Every agent')}</div>
      ${every ? '' : `<div class="ch-rows">${others.map(a => line(A.av(a, 24), esc(A.agentName(a)), esc(a === who.owner ? 'Made it, so it always has it' : A.agentTitle(a) || ''), a === who.owner ? tag('Always', 'grey') : toggle(pick.has(a), `data-get="${esc(a)}"`, `${A.agentName(a)} can use it`))).join('') || '<p class="ch-quiet">There is no other agent yet</p>'}</div>`}
      <p class="ch-quiet" data-change>${esc(skillChange(A, all, who, every, pick))}</p></div>`;
    foot.innerHTML = `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save', { kind: 'dark', act: 'save', attrs: JSON.stringify([every, [...pick].sort()]) === was ? 'disabled' : '' })}`;
  };
  paint();
  d.onclick = async e => {
    if (e.target.closest('[data-every]')) { every = !every; return paint(); }
    const t = e.target.closest('[data-get]'); if (t) { const a = t.dataset.get; pick.has(a) ? pick.delete(a) : pick.add(a); return paint(); }
    const b = e.target.closest('[data-act="save"]'); if (!b || b.disabled) return;
    if (await A.act(b, () => A.ui('/skills-policy', { method: 'PUT', body: { skill: key, agents: every ? null : [...pick] } }), 'Saved') !== undefined) { A.closeDrawer(); done?.(); }
  };
}
