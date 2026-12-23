// Agents (board "Apps10 aqeelOS Agents", list, admin panels and states, 21 Dec 2026): every agent as a card or a row
// with its picture, status, name, title, what it is for, who owns it and who it is shared with; a search; the admin
// panels (agents without their own user, recently deleted, setup not finished). #/agents/profiles/new is the wizard
// (agents-new.js) and #/agents/profiles/<id>/<tab> one agent's six tabs (agents-edit.js).
// Data (old front end people.js, pages.js, all-agents.js): /hapi/profiles, /ui/agents (owner, shared, private),
// /ui/health/agents and /ui/agent-setup (admins), /ui/agent-trash, /ui/install (agentUsers).
import { icon } from '../icons.js';
import { esc, plural, words, wordsLow } from '../fmt.js';
import { head, tag, btn, icbtn, card, empty, table, seg, scopes } from '../ui.js';
import { Count, arr, wirePick } from './lib.js';
import { statusOf, splitNotes, agentHome, readText } from './agents-lib.js';
import { statuses, agentState } from './box-lib.js';
import { agentNeed, startReasons, fixBtn, runAgain, footNote, groupTitle } from './needs.js';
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

// round 9 (the owner, 21 Dec: "suddenly it just shows up, which is kind of weird ... bugging the placements"): the page drew six
// grey card shapes, waited for every agent (the slowest set the time), then swapped the whole page, so everything jumped.
// Board "Apps9 aqeelOS R9 Agents Loading": every card is drawn at once, full size, from what is known (names, pictures, titles,
// and the descriptions and owners kept from the last visit); only each state waits, saying Asking, and fills in as that agent
// answers. A thin line moves at the top while anyone is asked. One with no answer in 8 s says so on its own card, with Try Again.
const KEEP = 'aq3-agents-kept', LATE = 8e3;
const ASK = ['Asking', 'ask'], NOANS = ['Not answering', 'neg', 'It does not answer.'];
const kept = () => { try { return JSON.parse(localStorage.getItem(KEEP) || '{}') || {}; } catch (e) { return {}; } };

async function list(A, r, el) {
  const admin = A.isAdmin(), canMake = admin || (A.me.caps || []).includes('create');
  let q = '', view = localStorage.getItem('aq3-agents-view') === 'list' ? 'list' : 'grid', scope = 'all';
  // the bar holds only the main action (New Agent); search, Grid or List and the scopes sit on the page under the heading
  const ph = A.phone();
  let qRaw = '';
  A.bar(canMake ? (ph ? `<a class="icbtn" data-main href="${A.href('agents', 'profiles', 'new')}" aria-label="New agent" title="New agent">${icon('plus')}</a>` : btn('New Agent', { icon: 'plus', href: A.href('agents', 'profiles', 'new'), cls: 'ag-new', attrs: 'data-main' })) : '');

  // what is known before anyone answers: the agents (names, pictures, titles) and the last visit's descriptions and owners
  const k0 = kept();
  let profs = k0.profs ? { profiles: k0.profs } : null, access = k0.access || {}, inst = k0.inst || null, health = null, setup = null, trash = null, dead = false;
  const fresh = { profs: false, access: false, health: !admin };
  let needs = k0.needs || {};   // needs[id]: why it needs you, from the last time everyone answered
  const eng = {}, late = {}, timers = {};   // eng[id]: the agent's own /status answer (null: it failed); late[id]: none in 8 s
  let all = [], need = [], nMine = 0, nOther = 0, waiting = true;
  // why an engine could not start, from its own log, as on Agents running and Health. The page waits two seconds for it at most
  const why = {}; let reading = 0;
  const readWhy = id => {
    why[id] = ''; reading++; let done = false; const end = () => { if (!done) { done = true; reading--; if (r.alive()) refresh(); } };
    setTimeout(end, 2000); startReasons(A, { [id]: eng[id] }).then(m => { why[id] = m[id] || ''; if (done && r.alive()) refresh(); end(); }, end);
  };
  function build() {
    const byName = Object.fromEntries(arr(profs, 'profiles').map(p => [p.name, p]));
    const hBy = Object.fromEntries(arr(health, 'agents').filter(x => x.agent).map(x => [x.agent, x]));
    all = A.agents.map(id => {
      const p = byName[id] || { name: id }, acc = access?.[id] || {};
      const st = !(id in eng) ? (late[id] ? NOANS : ASK) : eng[id] === null ? NOANS : statusOf(p, acc, hBy[id], setup?.agents?.[id], agentState(eng[id]));
      return { id, p, acc, st, mine: !acc.owner || acc.owner.id === A.me.id, shared: (acc.shared || []).length };
    });
    if (admin) for (const x of all) if (!(x.id in why) && eng[x.id] && agentState(eng[x.id]).label === 'Could not start') readWhy(x.id);
    waiting = all.some(x => x.st === ASK) || !fresh.health || reading > 0;
    // why each one needs you (needs.js). A new answer moves a card between the two groups only once everyone has answered, so
    // cards never jump while the page fills in; the reasons are kept for the next visit's first paint
    if (!waiting) needs = Object.fromEntries(all.map(x => [x.id, agentNeed(A, x.id, { eng: eng[x.id], why: why[x.id], health: hBy[x.id], setup: setup?.agents?.[x.id], setupSay: setupWords(setup?.agents?.[x.id]?.failed).replace(/ Press Finish Setup to try again\.$/, '') })]).filter(x => x[1]));
    for (const x of all) { x.need = needs[x.id] || null; if (x.need && x.st !== ASK) x.st = [x.need.tag, x.need.tone]; }
    // the headline counts problems only once everyone has answered, so it never says "every agent is online" too early
    need = waiting ? [] : all.filter(x => x.need);
    nMine = all.filter(x => x.mine).length; nOther = all.length - nMine;
  }
  build();

  function headHtml() {
    const n = all.length, title = ph ? (n === 1 ? 'One agent' : Count(n, 'agent')) : n === 1 ? 'One agent works for the team' : `${Count(n, 'agent')} work for the team`;
    // the new version (boards "05 Before and After", 23 Dec 2026): the headline says how many need you, the line under it names
    // the rest in their cards' words; each one that needs you says why on its own card
    const off = all.filter(x => x.st[1] !== 'pos' && !need.includes(x)), on = all.filter(x => x.st[1] === 'pos' && !need.includes(x));
    const sub = waiting ? 'Asking each agent how it is. Each card fills in as its agent answers.' : need.length || off.length ? needWords([...on, ...off]) : 'Every agent is online.';
    return head(esc(need.length ? (n === 1 ? 'Your agent needs you.' : `${words(need.length)} of ${wordsLow(n)} agents ${need.length === 1 ? 'needs' : 'need'} you.`) : title + (ph ? ' work for the team.' : '.')), esc(sub)).replace('<div class="head">', '<div class="head ag-head">');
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
  // the state's slot: Asking (a small turning ring, no grey bar) until the agent answers, then its tag
  const stHtml = x => x.st === ASK ? '<span class="ag-ask" role="status"><span class="ag-spin" aria-hidden="true"></span><span>Asking</span></span>' : tag(x.st[0], x.st[1]);
  const retry = (x, small) => x.st !== NOANS ? '' : small ? icbtn('refresh', 'Try again for ' + A.agentName(x.id), { ring: true, cls: 'ag-retry', attrs: `data-retry="${esc(x.id)}"` })
    : btn('Try Again', { icon: 'refresh', cls: 'btn-sm ag-retry', attrs: `data-retry="${esc(x.id)}"` });
  // the repair of what is wrong, the one dark button of the card
  const fix = (x, cls = 'btn-sm') => fixBtn(x.need?.fix, true, cls);
  // round 3: every card shows its role line, as the phone rows do
  const descHtml = x => {
    const d = (x.p.description || '').trim();
    if (!d) return A.mayEdit(x.id) ? `<button class="ag-add" type="button" data-desc="${esc(x.id)}">${icon('plus')}<span>Add a description</span></button>` : '<p class="ag-job quiet">No description yet.</p>';
    return `<p class="ag-job">${esc(d)}</p>${x.p.description_auto ? `<span class="ag-chip">${icon('sparkle')}<span>Written for you, check it.</span></span>` : ''}`;
  };
  const cardHtml = x => `<article class="card ag-card" data-open="${esc(x.id)}" data-ag="${esc(x.id)}">
    <div class="ag-top">${A.av(x.id, 40, RING[x.st[1]] || '')}<span class="ag-st">${stHtml(x)}</span><span class="grow"></span><span class="ag-rt">${retry(x)}</span>${icbtn('more', 'More for ' + A.agentName(x.id), { attrs: `data-more="${esc(x.id)}" aria-haspopup="menu"` })}</div>
    <div class="ag-name"><a href="${A.href('agents', 'profiles', x.id)}">${esc(A.agentName(x.id))}</a>${x.id === 'default' ? tag('Main agent', 'blue') : ''}</div>
    ${A.agentTitle(x.id) ? `<p class="ag-title">${esc(A.agentTitle(x.id))}</p>` : ''}
    <div class="ag-desc">${x.need ? `<p class="nd-why">${esc(x.need.say)}</p>` : descHtml(x)}</div>
    <div class="ag-foot"><span class="two"><span>${esc(ownerLine(x))}</span>${x.shared ? `<small>${esc(sharedLine(x))}</small>` : ''}</span><span class="nd-acts">${btn('Chat', { icon: 'chat', kind: x.need?.fix ? 'ghost' : '', href: A.href('chat', x.id), cls: 'btn-sm' })}${fix(x)}</span></div>
  </article>`;
  // the list view (board "Agents", 23 Dec 2026): the reason stands on its own line, and every row holds Chat and its repair in the same place
  const rows = l => table([{ l: 'Agent' }, { l: 'Belongs to' }, { l: 'Status' }, { l: '<span class="ag-sr">Actions</span>', end: true }], l.map(x => { const t = A.agentTitle(x.id) || (x.id === 'default' ? 'Main agent' : ''); return { a: `data-open="${esc(x.id)}" data-ag="${esc(x.id)}" tabindex="0"`, c: [
    `<span class="who">${A.av(x.id, 24, RING[x.st[1]] || '')}<span class="two"><span>${esc(A.agentName(x.id))}${x.need && t ? `<span class="ag-role">${esc(t)}</span>` : ''}</span>${x.need || t ? `<small${x.need ? ' class="nd-why"' : ''}>${esc(x.need?.say || t)}</small>` : ''}</span></span>`,
    esc(ownerName(x)), `<span class="ag-st">${stHtml(x)}</span>`,
    `<span class="nd-acts"><span class="ag-rt">${retry(x)}</span>${btn('Chat', { icon: 'chat', kind: 'ghost', href: A.href('chat', x.id), cls: 'btn-sm' })}${fix(x, 'btn-sm ag-fix')}</span>`] }; }));
  const subLine = x => [A.agentTitle(x.id) || (x.id === 'default' ? 'Main agent' : ''), (ownerLine(x) === 'Yours' ? 'yours' : 'belongs to ' + ownerName(x))].filter(Boolean).join(', ');
  const chev = x => x.st === NOANS ? retry(x, true) : icon('right', 'ag-chev');

  // an agent that cannot work on its own yet is told once, quietly, at the foot: it stops nobody today
  function panels() {
    const au = inst?.agentUsers;
    if (!au || au.ok !== false) return '';
    const main = A.agentName('default');
    return footNote(au.seen ? `The part that gives each agent its own terminal and files stopped, so only ${main} has them. Run this on the server to start it again.` : `Only ${main} has a terminal and files so far. Run this on the server to give every agent its own.`, 'sudo aqeelos agents enable');
  }
  function below() {
    const out = [], items = arr(trash, 'items'), half = Object.entries(setup?.agents || {}).filter(([n, v]) => (v.failed || []).length && !A.agents.includes(n)); // one that is on the page has its reason and button on its own card
    if (items.length) out.push(card('Recently deleted.', `<div class="rows">${items.map(t => `<div class="r"><span class="icbox">${icon('trash')}</span><span class="two"><span>${esc(A.agentName(t.agent))}</span><small>Deleted ${esc(new Date(t.deleted).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}. Kept for 30 days.</small></span>
      <span class="ag-acts"><button class="btn btn-sm btn-danger-ghost" type="button" data-purge="${esc(t.file)}" data-n="${esc(t.agent)}">Delete Forever</button><button class="btn btn-sm" type="button" data-restore="${esc(t.file)}" data-n="${esc(t.agent)}">Restore</button></span></div>`).join('')}</div>`, { flush: true }));
    if (half.length) out.push(card('Setup not finished.', `<div class="rows">${half.map(([n, v]) => `<div class="r">${A.av(n, 32)}<span class="two"><span>${esc(A.agentName(n))}</span><small>${esc(setupWords(v.failed))}</small></span><button class="btn btn-sm" type="button" data-finish="${esc(n)}">Finish Setup</button></div>`).join('')}</div>`, { flush: true }));
    return out.length ? `<div class="ag-below">${out.join('')}</div>` : '';
  }

  let drawnSig = '';
  // everything on the page but the states: a late answer that changes none of it redraws nothing
  const sig = () => JSON.stringify([all.map(x => [x.p.description, x.p.description_auto, x.acc.owner, x.shared]), inst?.agentUsers, arr(trash, 'items'), setup?.agents, needs, q, scope, view]);
  function draw() {
    drawnSig = sig();
    const shown = all.filter(x => (scope === 'all' || (scope === 'mine' ? x.mine : !x.mine)) && (!q || [A.agentName(x.id), A.agentTitle(x.id), x.id, x.p.description].join(' ').toLowerCase().includes(q)));
    const sc = nMine && nOther ? scopes('agscope', [['all', 'All', all.length], ['mine', 'Mine', nMine], ['shared', 'Shared with me', nOther]], scope) : '';
    const phRows = l => `<section class="card"><div class="rows">${l.map(x => `<a class="r ag-prow" data-ag="${esc(x.id)}" href="${A.href('agents', 'profiles', x.id)}">${A.av(x.id, 40, RING[x.st[1]] || '')}<span class="two"><span>${esc(A.agentName(x.id))}</span><small>${esc(subLine(x))}</small></span><span class="ag-st">${stHtml(x)}</span><span class="ag-rt">${chev(x)}</span></a>`).join('')}</div></section>`;
    // on a phone the ones that need you open up: the reason, its repair and Chat, all 44 px
    const phNeed = l => `<section class="card"><div class="rows">${l.map(x => `<div class="r nd-prow" data-ag="${esc(x.id)}" data-open="${esc(x.id)}">${A.av(x.id, 40, RING[x.st[1]] || '')}<div class="nd-b"><span class="nd-n"><a href="${A.href('agents', 'profiles', x.id)}">${esc(A.agentName(x.id))}</a><span class="ag-st">${stHtml(x)}</span></span><small>${esc(subLine(x))}</small><span class="nd-why">${esc(x.need.say)}</span><span class="nd-acts">${fix(x, '')}${btn('Chat', { href: A.href('chat', x.id) })}</span></div></div>`).join('')}</div></section>`;
    const show = (l, bad) => ph ? (bad ? phNeed(l) : phRows(l)) : view === 'grid' ? `<div class="ag-grid">${l.map(cardHtml).join('')}</div>` : `<section class="card ag-tbl">${rows(l)}</section>`;
    const bad = shown.filter(x => x.need), good = shown.filter(x => !x.need);
    const body = shown.length ? (bad.length ? groupTitle('Needs you.') + show(bad, true) + (good.length ? groupTitle('No action needed.') : '') : '') + (good.length ? show(good) : '')
      : `<section class="card">${empty(esc(`No agent is called ${qRaw}.`), canMake ? 'Check the spelling, or make a new agent.' : 'Check the spelling.', 'search', null, canMake ? `<div class="empty-act">${btn('New Agent', { icon: 'plus', href: A.href('agents', 'profiles', 'new') })}</div>` : '')}</section>`;
    const find = `<label class="search ag-psearch">${icon('search')}<input type="search" id="ag-q" placeholder="Find an agent" aria-label="Find an agent" value="${esc(qRaw)}" autocomplete="off"></label>`;
    const tools = `<div class="ag-tools">${find}${sc ? sc : ''}${ph ? '' : `<span class="grow"></span>${seg('agview', [['list', 'List'], ['grid', 'Grid']], view, 'Show as')}`}</div>`;
    const had = document.activeElement?.id === 'ag-q' ? el.querySelector('#ag-q').selectionStart : null;
    el.innerHTML = `<div class="ag-line${waiting ? ' on' : ''}" aria-hidden="true"></div>` + headHtml() + tools + body + (q ? '' : below() + panels());
    const pq = el.querySelector('#ag-q');
    if (had != null) { pq.focus(); pq.setSelectionRange(had, had); }
    if (pq) pq.oninput = () => { qRaw = pq.value.trim(); q = qRaw.toLowerCase(); const at = pq.selectionStart; draw(); const n2 = el.querySelector('#ag-q'); n2.focus(); n2.setSelectionRange(at, at); };
    wirePick(el, '[data-scope="agscope"]', v => { scope = v; draw(); });
    wirePick(el, '[data-seg="agview"]', v => { view = v; localStorage.setItem('aq3-agents-view', v); draw(); });
  }
  // an answer changes only that agent's state slot, its ring and the heading: nothing else on the page is touched, so nothing moves
  function patch() {
    for (const x of all) el.querySelectorAll(`[data-ag="${CSS.escape(x.id)}"]`).forEach(n => {
      const av = n.querySelector('.av'), ring = RING[x.st[1]] || '';
      if (av) av.className = av.className.replace(/\s*\bst-\S+/g, '') + (ring ? ' st-' + ring : '');
      const s = n.querySelector('.ag-st'), rt = n.querySelector('.ag-rt'), h = stHtml(x), h2 = n.classList.contains('ag-prow') ? chev(x) : retry(x);
      if (s && s.innerHTML !== h) s.innerHTML = h;
      if (rt && rt.innerHTML !== h2) rt.innerHTML = h2;
    });
    const hd = el.querySelector('.ag-head'), h = headHtml();
    if (hd && hd.outerHTML !== h) hd.outerHTML = h;
    el.querySelector('.ag-line')?.classList.toggle('on', waiting);
  }
  function refresh() {
    if (dead || !r.alive()) return;
    build();
    if (sig() !== drawnSig) draw(); else patch();
    if (!waiting) keep();
  }
  draw();

  // the rest of what the page shows comes in on its own; each piece updates the page when it lands
  const got = (p, f) => p.then(v => { if (!r.alive() || dead) return; f(v); refresh(); });
  const keep = () => { if (fresh.profs && fresh.access) try { localStorage.setItem(KEEP, JSON.stringify({ profs: arr(profs, 'profiles').map(p => ({ name: p.name, description: p.description, description_auto: p.description_auto })), access, needs, inst: inst ? { agentUsers: inst.agentUsers } : null })); } catch (e) { /* private mode or full */ } };
  got(A.h('/profiles').catch(e => ({ _err: e })), v => { if (v?._err) { if (!A.agents.length) { dead = true; el.innerHTML = A.fail('the agents', v._err); } return; } profs = v; fresh.profs = true; keep(); });
  got(A.ui('/agents', { q: { names: A.agents.join(',') } }).catch(() => null), v => { if (v) { access = v; fresh.access = true; keep(); } });
  if (admin) got(A.ui('/health/agents').catch(() => null), v => { health = v; fresh.health = true; });
  if (admin) got(A.ui('/agent-setup').catch(() => null), v => { setup = v; });
  if (canMake) got(A.ui('/agent-trash').catch(() => null), v => { trash = v; });
  if (admin) got(A.ui('/install').catch(() => null), v => { if (v) { inst = v; keep(); } });
  // each agent's state: asked of each agent on its own, so each card fills in as its agent answers. The answer the frame's badge
  // shares (box-lib statuses, 15 s) fills every card at once when it is already there.
  const ask = id => {
    clearTimeout(timers[id]); late[id] = false; delete why[id];
    timers[id] = setTimeout(() => { if (!(id in eng)) { late[id] = true; refresh(); } }, LATE);
    A.h('/status', id, { fresh: true }).then(v => v, () => null).then(v => { clearTimeout(timers[id]); if (!r.alive()) return; eng[id] = v; refresh(); });
  };
  let shared = false;
  got(statuses(A).catch(() => null), m => { if (!m) return; shared = true; A.agents.forEach(id => { if (!(id in eng)) eng[id] = m[id] ?? null; }); });
  setTimeout(() => { if (!shared && r.alive()) A.agents.forEach(id => { if (!(id in eng)) ask(id); }); }, 250);
  const again = id => { delete eng[id]; late[id] = false; refresh(); ask(id); };

  el.onclick = async e => {
    const t = e.target;
    // the repairs of needs.js: run the schedule again, restart the agent (Try Again and Finish Setup are below)
    const job = t.closest('[data-act="nd-run"]');
    if (job) return runAgain(A, job);
    const rst = t.closest('[data-act="nd-restart"]');
    if (rst) { if (await A.act(rst, () => A.ui('/agent/restart', { body: { agent: rst.dataset.ag } }), `${A.agentName(rst.dataset.ag)} is restarting. It answers again in about a minute.`) !== undefined) setTimeout(() => r.alive() && again(rst.dataset.ag), 5000); return; }
    const rt = t.closest('[data-retry]');
    if (rt) { e.preventDefault(); e.stopPropagation(); return again(rt.dataset.retry); }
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
  const remove = async id => { if (await (await import('./agents-edit.js')).deleteAgent(A, id)) location.reload(); };
}
