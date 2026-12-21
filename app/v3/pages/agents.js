// Agents (board "Apps10 aqeelOS Agents", list, admin panels and states, 21 Dec 2026): every agent as a card or a row
// with its picture, status, name, title, what it is for, who owns it and who it is shared with; a search; the admin
// panels (agents without their own user, recently deleted, setup not finished). #/agents/profiles/new is the wizard
// (agents-new.js) and #/agents/profiles/<id>/<tab> one agent's six tabs (agents-edit.js).
// Data (old front end people.js, pages.js, all-agents.js): /hapi/profiles, /ui/agents (owner, shared, private),
// /ui/health/agents and /ui/agent-setup (admins), /ui/agent-trash, /ui/install (agentUsers).
import { icon } from '../icons.js';
import { esc, plural, wordsLow } from '../fmt.js';
import { head, tag, btn, icbtn, card, empty, sk, skHead, table, seg, scopes } from '../ui.js';
import { Count, arr, wirePick } from './lib.js';
import { statusOf, splitNotes, agentHome, readText } from './agents-lib.js';
import { statuses, agentState } from './box-lib.js';
// round 5: the state's tone as the ring on the agent's picture (cues.js picTile)
const RING = { cau: 'you', neg: 'fail', grey: 'off', blue: 'run' };

// kept for pages that read an agent's notes (MEMORY.md or USER.md) as a list
export async function readNotes(A, id, file) {
  try { return splitNotes(await readText(A, id, agentHome(A, id) + '/memories/' + file)); }
  catch (e) { if (e.status === 404) return []; throw e; }
}

// round 4 (live, 21 Dec): Pc ziomu showed the engine's raw error ("plugin enabled: hermes_cli.plugins_admission.AdmissionRefused: ...").
// The step that failed is said in plain words; the engine's text stays out of the card.
export function setupWords(failed) {
  const f = (failed || []).map(String).filter(Boolean);
  if (!f.length) return 'A step did not finish. Press Finish Setup to try again.';
  const plain = f.slice(0, 2).map(t => /AdmissionRefused|changed since this selection was read/i.test(t) ? 'The engine changed its plugin list while this agent was being set up.'
    : /[\w.]+(Error|Exception|Refused):|Traceback|hermes_cli\./.test(t) ? 'A setup step failed inside the engine.' : t.replace(/\s*\.?$/, '.'));
  return [...new Set(plain)].join(' ') + ' Press Finish Setup to try again.';
}
export async function render(A, r, el) {
  await A.css('agents');
  const [a0] = r.arg;
  if (a0 === 'new' && !A.agents.includes('new')) return (await import('./agents-new.js')).render(A, r, el);
  if (a0) return (await import('./agents-edit.js')).render(A, r, el, a0);
  return list(A, r, el);
}

async function list(A, r, el) {
  const admin = A.isAdmin(), canMake = admin || (A.me.caps || []).includes('create');
  let q = '', view = localStorage.getItem('aq3-agents-view') === 'list' ? 'list' : 'grid', scope = 'all';
  // the bar holds only the main action (New Agent); search, Grid or List and the scopes sit on the page under the heading
  const ph = A.phone();
  let qRaw = '';
  A.bar(canMake ? (ph ? `<a class="icbtn" data-main href="${A.href('agents', 'profiles', 'new')}" aria-label="New agent" title="New agent">${icon('plus')}</a>` : btn('New Agent', { kind: 'dark', icon: 'plus', href: A.href('agents', 'profiles', 'new'), cls: 'ag-new', attrs: 'data-main' })) : '');
  el.innerHTML = skHead() + `<p class="sk-note sk-top">Asking each agent for its state. The first time takes a few seconds.</p><div class="ag-grid">${('<div class="card ag-card">' + sk(40, 40) + sk(70) + sk(90) + sk(50) + '</div>').repeat(6)}</div>`;

  const [profs, access, health, setup, trash, inst, eng] = await Promise.all([
    A.h('/profiles').catch(e => ({ _err: e })),
    A.ui('/agents', { q: { names: A.agents.join(',') } }).catch(() => ({})),
    admin ? A.ui('/health/agents').catch(() => null) : null,
    admin ? A.ui('/agent-setup').catch(() => null) : null,
    canMake ? A.ui('/agent-trash').catch(() => null) : null,
    admin ? A.ui('/install').catch(() => null) : null,
    statuses(A).catch(() => null),
  ]);
  if (!r.alive()) return;
  if (profs?._err && !A.agents.length) { el.innerHTML = A.fail('the agents', profs._err); return; }
  const byName = Object.fromEntries(arr(profs, 'profiles').map(p => [p.name, p]));
  const hBy = Object.fromEntries(arr(health, 'agents').filter(x => x.agent).map(x => [x.agent, x]));
  const all = A.agents.map(id => {
    const p = byName[id] || { name: id }, acc = access?.[id] || {}, st = statusOf(p, acc, hBy[id], setup?.agents?.[id], eng ? agentState(eng[id]) : null);
    return { id, p, acc, st, mine: !acc.owner || acc.owner.id === A.me.id, shared: (acc.shared || []).length };
  });
  const need = all.filter(x => x.st[1] === 'neg' || x.st[1] === 'cau');
  const nMine = all.filter(x => x.mine).length, nOther = all.length - nMine;

  function headHtml() {
    const n = all.length, title = ph ? (n === 1 ? 'One agent' : Count(n, 'agent')) : n === 1 ? 'One agent works for the team' : `${Count(n, 'agent')} work for the team`;
    // round 4 (live, 21 Dec): "Every agent is online." while every card said Stopping, and "two need you" while Health and the
    // bell counted seven things. The headline counts agents with a problem, as Health's headline does; "needs you" is Health's
    // count only. Every agent that is not online is named under it, in its card's word.
    const off = all.filter(x => x.st[1] !== 'pos' && !need.includes(x));
    const sub = need.length || off.length ? needWords([...need, ...off]) : 'Every agent is online.';
    return head(esc(need.length ? `${title}, and ${need.length === 1 ? 'one has a problem' : wordsLow(need.length) + ' have a problem'}.` : title + (ph ? ' work for the team.' : '.')), esc(sub));
  }
  // "Finance Clerk could not start. Donna and Ads Bot have 1 channel down." (round 5: the tag names the part that is down)
  function needWords(list) {
    const g = {};
    list.forEach(x => (g[x.st[0]] ||= []).push(A.agentName(x.id)));
    const and = n => n.length < 2 ? n.join('') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1];
    const has = n => (n.length > 1 ? 'have ' : 'has ');
    return Object.entries(g).map(([l, n]) => /down$/i.test(l) ? `${and(n)} ${has(n)}${l}.` : /^has /i.test(l) ? `${and(n)} ${has(n)}${l.slice(4).toLowerCase()}.`
      : /^setup not/i.test(l) ? `Setup is not finished for ${and(n)}.` : `${and(n)} ${/^could/i.test(l) ? '' : n.length > 1 ? 'are ' : 'is '}${l.toLowerCase()}.`).join(' ');
  }
  const ownerName = x => x.acc.owner?.name || A.me.name || 'you';
  // round 2: no "Owner" label: the person's own agents say Yours, the rest say whose they are
  const ownerLine = x => (!x.acc.owner || x.acc.owner.id === A.me.id || x.acc.owner.name === A.me.name ? 'Yours' : `Belongs to ${ownerName(x)}`);
  const sharedLine = x => x.shared ? `Shared with ${plural(x.shared, 'person', 'people')}.` : '';
  // round 3: every card shows its role line, as the phone rows do
  const descHtml = x => {
    const d = (x.p.description || '').trim();
    if (!d) return A.mayEdit(x.id) ? `<button class="ag-add" type="button" data-desc="${esc(x.id)}">${icon('plus')}<span>Add a description</span></button>` : '<p class="ag-job quiet">No description yet.</p>';
    return `<p class="ag-job">${esc(d)}</p>${x.p.description_auto ? `<span class="ag-chip">${icon('sparkle')}<span>Written for you, check it.</span></span>` : ''}`;
  };
  const cardHtml = x => `<article class="card ag-card" data-open="${esc(x.id)}">
    <div class="ag-top">${A.av(x.id, 40, RING[x.st[1]] || "")}${tag(x.st[0], x.st[1])}<span class="grow"></span>${icbtn('more', 'More for ' + A.agentName(x.id), { attrs: `data-more="${esc(x.id)}" aria-haspopup="menu"` })}</div>
    <div class="ag-name"><a href="${A.href('agents', 'profiles', x.id)}">${esc(A.agentName(x.id))}</a>${x.id === 'default' ? tag('Main agent', 'blue') : ''}</div>
    ${A.agentTitle(x.id) ? `<p class="ag-title">${esc(A.agentTitle(x.id))}</p>` : ''}
    <div class="ag-desc">${descHtml(x)}</div>
    <div class="ag-foot"><span class="two"><span>${esc(ownerLine(x))}</span>${x.shared ? `<small>${esc(sharedLine(x))}</small>` : ''}</span>${btn('Chat', { icon: 'chat', href: A.href('chat', x.id), cls: 'btn-sm' })}</div>
  </article>`;
  const rows = l => table([{ l: 'Agent' }, { l: 'Belongs to' }, { l: 'Status', end: true }], l.map(x => ({ a: `data-open="${esc(x.id)}" tabindex="0"`, c: [
    `<span class="who">${A.av(x.id, 24, RING[x.st[1]] || '')}<span class="two"><span>${esc(A.agentName(x.id))}</span><small>${esc(A.agentTitle(x.id) || (x.id === 'default' ? 'Main agent' : ''))}</small></span></span>`,
    esc(ownerName(x)), tag(x.st[0], x.st[1])] })));

  function panels() {
    const out = [];
    const au = inst?.agentUsers;
    if (au && au.ok === false) out.push(`<section class="card ag-panel" data-tone="cau"><div class="card-body"><div class="ag-panel-h">${icon('warn')}<h3>Agents can't work on their own yet.</h3></div>
      <p>${au.seen ? 'The server part that gives each agent its own user stopped.' : 'The server part that gives each agent its own user is not installed.'} Until it runs, agents other than the main agent have no terminal, files or code of their own. The main agent works as usual.</p>
      <div class="ag-cmd"><code>sudo aqeelos agents enable</code><button class="btn btn-sm ag-cmd-copy" type="button" data-copy="sudo aqeelos agents enable">${icon('copy')}<span>Copy</span></button></div></div></section>`);
    return out.join('');
  }
  function below() {
    const out = [], items = arr(trash, 'items'), half = Object.entries(setup?.agents || {}).filter(([, v]) => (v.failed || []).length);
    if (items.length) out.push(card('Recently deleted.', `<div class="rows">${items.map(t => `<div class="r"><span class="icbox">${icon('trash')}</span><span class="two"><span>${esc(A.agentName(t.agent))}</span><small>Deleted ${esc(new Date(t.deleted).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}. Kept for 30 days.</small></span>
      <span class="ag-acts"><button class="btn btn-sm btn-danger-ghost" type="button" data-purge="${esc(t.file)}" data-n="${esc(t.agent)}">Delete Forever</button><button class="btn btn-sm" type="button" data-restore="${esc(t.file)}" data-n="${esc(t.agent)}">Restore</button></span></div>`).join('')}</div>`, { flush: true }));
    if (half.length) out.push(card('Setup not finished.', `<div class="rows">${half.map(([n, v]) => `<div class="r">${A.av(n, 32)}<span class="two"><span>${esc(A.agentName(n))}</span><small>${esc(setupWords(v.failed))}</small></span><button class="btn btn-sm" type="button" data-finish="${esc(n)}">Finish Setup</button></div>`).join('')}</div>`, { flush: true }));
    return out.length ? `<div class="ag-below">${out.join('')}</div>` : '';
  }

  function draw() {
    const shown = all.filter(x => (scope === 'all' || (scope === 'mine' ? x.mine : !x.mine)) && (!q || [A.agentName(x.id), A.agentTitle(x.id), x.id, x.p.description].join(' ').toLowerCase().includes(q)));
    const sc = nMine && nOther ? scopes('agscope', [['all', 'All', all.length], ['mine', 'Mine', nMine], ['shared', 'Shared with me', nOther]], scope) : '';
    const phRows = l => `<section class="card"><div class="rows">${l.map(x => `<a class="r ag-prow" href="${A.href('agents', 'profiles', x.id)}">${A.av(x.id, 40, RING[x.st[1]] || '')}<span class="two"><span>${esc(A.agentName(x.id))}</span><small>${esc([A.agentTitle(x.id) || (x.id === 'default' ? 'Main agent' : ''), (ownerLine(x) === 'Yours' ? 'yours' : 'belongs to ' + ownerName(x))].filter(Boolean).join(', '))}</small></span>${tag(x.st[0], x.st[1])}${icon('right', 'ag-chev')}</a>`).join('')}</div></section>`;
    const body = shown.length ? ph ? phRows(shown) : (view === 'grid' ? `<div class="ag-grid">${shown.map(cardHtml).join('')}</div>` : `<section class="card">${rows(shown)}</section>`)
      : `<section class="card">${empty(esc(`No agent is called ${qRaw}.`), canMake ? 'Check the spelling, or make a new agent.' : 'Check the spelling.', 'search', null, canMake ? `<div class="empty-act">${btn('New Agent', { icon: 'plus', href: A.href('agents', 'profiles', 'new') })}</div>` : '')}</section>`;
    const find = `<label class="search ag-psearch">${icon('search')}<input type="search" id="ag-q" placeholder="Find an agent" aria-label="Find an agent" value="${esc(qRaw)}" autocomplete="off"></label>`;
    const tools = `<div class="ag-tools">${find}${sc ? sc : ''}${ph ? '' : `<span class="grow"></span>${seg('agview', [['grid', 'Grid'], ['list', 'List']], view, 'Show as')}`}</div>`;
    el.innerHTML = headHtml() + panels() + tools + body + (q ? '' : below());
    const pq = el.querySelector('#ag-q');
    if (pq) pq.oninput = () => { qRaw = pq.value.trim(); q = qRaw.toLowerCase(); const at = pq.selectionStart; draw(); const n2 = el.querySelector('#ag-q'); n2.focus(); n2.setSelectionRange(at, at); };
    wirePick(el, '[data-scope="agscope"]', v => { scope = v; draw(); });
    wirePick(el, '[data-seg="agview"]', v => { view = v; localStorage.setItem('aq3-agents-view', v); draw(); });
  }
  draw();

  el.onclick = async e => {
    const t = e.target;
    const more = t.closest('[data-more]');
    if (more) { e.stopPropagation(); return menu(more, more.dataset.more); }
    const d = t.closest('[data-desc]'); if (d) return describe(d.dataset.desc);
    const cp = t.closest('[data-copy]'); if (cp) { navigator.clipboard?.writeText(cp.dataset.copy); A.toast('Command copied.'); return; }
    const rs = t.closest('[data-restore]');
    if (rs) { if (await A.act(rs, () => A.ui('/agent-restore', { body: { file: rs.dataset.restore } }), A.agentName(rs.dataset.n) + ' is back.') !== undefined) location.reload(); return; }
    const pg = t.closest('[data-purge]');
    if (pg) {
      if (!await A.confirm({ title: `Delete ${A.agentName(pg.dataset.n)} forever?`, body: 'Its settings, memory and chats go for good. This cannot be undone.', yes: 'Delete Forever' })) return;
      if (await A.act(pg, () => A.ui('/agent-trash/purge', { body: { file: pg.dataset.purge } }), 'Deleted for good.') !== undefined) list(A, r, el);
      return;
    }
    const fin = t.closest('[data-finish]');
    if (fin) { if (await A.act(fin, () => A.ui('/accounts/setup-agent', { body: { name: fin.dataset.finish } }), 'Setup finished.') !== undefined) list(A, r, el); return; }
    if (t.closest('a, button')) return;
    const open = t.closest('[data-open]'); if (open) A.go(A.href('agents', 'profiles', open.dataset.open));
  };
  el.onkeydown = e => { const tr = e.target.closest('tr[data-open]'); if (tr && e.key === 'Enter') A.go(A.href('agents', 'profiles', tr.dataset.open)); };

  function menu(b, id) {
    A.popover(b, [
      { label: 'Edit agent', icon: 'pen', href: A.href('agents', 'profiles', id) },
      { label: `Chat With ${A.agentName(id)}`, icon: 'chat', href: A.href('chat', id) },
      ...(id !== 'default' && (admin || A.level(id) === 'owner') ? ['-', { label: 'Delete', icon: 'trash', danger: true, run: () => remove(id) }] : []),
    ]);
  }
  async function describe(id) {
    const v = await A.form({ title: `What is ${A.agentName(id)} for?`, sub: 'One or two sentences. People see it on the card.', fields: [{ name: 'd', label: 'Description', type: 'textarea', rows: 3, required: true }], yes: 'Save' });
    if (!v) return;
    const text = v.d.trim(); if (text.split(/\s+/).length < 3) { A.toast('Write at least three words.', 'neg'); return; }
    if (await A.act(null, () => A.h(`/profiles/${encodeURIComponent(id)}/description`, id, { method: 'PUT', body: { description: text } }), 'Description saved.') !== undefined) list(A, r, el);
  }
  async function remove(id) {
    const name = A.agentName(id);
    const v = await A.form({ title: `Delete ${name}?`, sub: `It goes to Recently deleted for 30 days, then for good. Type ${id} to confirm.`, fields: [{ name: 'n', label: 'Internal name', required: true, placeholder: id }], yes: 'Delete' });
    if (!v) return;
    if (v.n.trim() !== id) { A.toast(`That is not ${id}. Nothing was deleted.`, 'neg'); return; }
    if (await A.act(null, () => A.h(`/profiles/${encodeURIComponent(id)}`, id, { method: 'DELETE' }), `${name} deleted. It stays in Recently deleted for 30 days.`) !== undefined) location.reload();
  }
}
