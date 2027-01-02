// Models (boards "Models Accounts", "Limits", "Add Account", "Agents", "Pictures", "Phone"): three in-page tabs.
// AI accounts (#/models): the Priority list agents use from the top down (drag, a model per entry, pools of one provider
// with Most room first or In my order), what happens when an account runs low, every account's limits and menu, and what
// happens when a model stops answering (fallbacks, outages, extra keys). Agents' models (#/models/agents) and Pictures
// and teams (#/models/pictures) live in models-agents.js; the Add account dialog in models-add.js.
// Data (old front end accounts-page.js, connect.js): GET /ui/accounts (?fresh=1), PUT /ui/accounts/priority,
// /ui/accounts/group-mode, /ui/accounts/auto, /ui/accounts/label, POST /ui/accounts/use, /ui/accounts/forget,
// DELETE /ui/accounts/<id>, /ui/models/fallbacks, /hapi/credentials/pool, /gapi/api/model/options.
// New version (boards "Abilities and Models", 23 Dec 2026): the headline names what is wrong and one row under the tabs says
// what it stops and repairs it; an account shows its name, then its address. #/models/accounts/signin/<account id> opens the
// sign-in panel of that account at once (no id: of the one that is signed out); other pages' Sign In Again buttons use it.
import { icon } from '../icons.js';
import { brandLogo } from '../cues.js';
import { esc, words, wordsLow, when, clock, listWords, plural, alone } from '../fmt.js';
import { head, card, tag, btn, icbtn, empty, toggle, skLines, skHead, failBox, avatar } from '../ui.js';
import { needCard } from './needs.js';
import { addAccount, provName } from './models-add.js';
import { agentsTab, picturesTab } from './models-agents.js';

const TABS = [['', 'Accounts'], ['agents', 'Agents'], ['pictures', 'Images & teams']];
// one status, said the same way everywhere (old ACCT_WORD)
export const WORD = { ok: 'Connected', out: 'Needs sign-in', dead: 'Needs sign-in', limit: 'At its limit', rejected: 'Not working', credit: 'Out of credit', refused: 'Refused', checking: 'Checking' };
// a model's name for people: claude-opus-5-5 is Opus 5.5, gpt-5.5 is GPT 5.5
export const mid = m => (typeof m === 'string' ? m : m?.id || '');
const LABELS = {};
export const mname = id => {
  if (!id) return '';
  if (LABELS[id]) return LABELS[id];
  const s = String(id).replace(/^.*\//, '').replace(/^claude-/, '').replace(/-\d{8}$/, '');
  return s.replace(/^gpt/i, 'GPT').replace(/(\d)-(\d)/g, '$1.$2').split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
};
export const learn = providers => { for (const p of providers || []) for (const m of p.models || []) if (typeof m === 'object' && m.id && m.label) LABELS[m.id] = m.label; };
// a phone shows the tab row scrolled so the open tab is in view
export const showTab = el => { const n = el.querySelector('.md-tabs'), a = n?.querySelector('[aria-current]'); if (a && n.scrollWidth > n.clientWidth) n.scrollLeft = Math.max(0, a.offsetLeft - n.offsetLeft - 16); };
export const sentenceName = s => String(s || '').replace(/\.$/, '');
// a Claude account is named by its plan and whose it is (board: "Claude Max, Aqeel's"), unless someone renamed it
const PLAN = { pro: 'Pro', max: 'Max', team: 'Team', enterprise: 'Enterprise', free: 'Free' };
const planName = a => { const p = PLAN[String(a.plan || '').toLowerCase()] || ''; const x = /(\d+)x/.exec(a.tier || ''); return 'Claude' + (p ? ' ' + p : '') + (p === 'Max' && x ? ' ' + x[1] + 'x' : ''); };
const poss = n => n + (/s$/i.test(n) ? '’' : '’s');
const GENERIC = /^(main account|claude account|claude)$/i;
// which account an agent is on: the engine says "claude-subscription", the AI accounts say which Claude account that is
export const routeKey = (d, n) => { const x = d?.route?.[n]; if (!x) return ''; if (/^p:claude/.test(x.entry) && d.assign?.[n]) return 'claude:' + d.assign[n]; return x.entry; };

// the in-page tabs and the crumb; every tab draws under them
export async function render(A, r, el) {
  await A.css('models');
  const tab = ['agents', 'pictures'].includes(r.arg[0]) ? r.arg[0] : '';
  A.crumb(TABS.find(t => t[0] === tab)[1]);
  // the first tab is the section itself, so on a phone there is nothing to go back to
  if (!tab) { const c = document.querySelector('#crumb'); c?.querySelector('.crumb-back')?.remove(); c?.classList.remove('deep'); }
  const tabs = `<nav class="seg seg-nav md-tabs" aria-label="Models">${TABS.map(([id, l]) => `<a href="${id ? A.href('models', id) : A.href('models')}"${id === tab ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
  if (!A.isAdmin()) {
    A.bar('');
    el.innerHTML = tabs + `<p class="note md-lock">${icon('lock')}<span>Only admins can change this. An admin picks the models and the accounts; you see what you used on Usage.</span></p>`
      + `<div class="card">${empty('Your usage is on its own page', 'It shows what you used today and this month, by model', 'pulse', '', btn('Open Usage', { href: A.href('system', 'usage') }))}</div>`;
    return;
  }
  const P = { A, r, el, tabs };
  const out = await (tab === 'agents' ? agentsTab(P) : tab === 'pictures' ? picturesTab(P) : accountsTab(P));
  showTab(el);
  return out;
}

// ------------------------------------------------------------------ the accounts behind the page
// every account as one source: Claude accounts, the engine's providers, and the ones that signed out
export function sources(d, claudeModels = [], me = null) {
  const L = d.labels || {};
  const status = (key, was) => { const k = d.keys?.[key]?.state; return k === 'rejected' || k === 'credit' ? k : ({ connected: 'ok', checking: 'checking', 'needs-signin': 'out', dead: 'dead', limit: 'limit' })[d.states?.[key]] || was; };
  const claude = (d.accounts || []).map(a => {
    const u = a.usage || {};
    const ws = [['Session (5 h)', u.session, 'account'], ['This week', u.week, 'account'], ['This week, Opus', u.opus, 'model'], ['This week, Sonnet', u.sonnet, 'model']].filter(([, w]) => w).map(([label, w, scope]) => ({ label, used: w.used, resets: w.resets, scope }));
    const owner = a.ownerName || (me && me.name && a.email && me.email && me.email === a.email ? me.name : '');
    // plan and person (audit round 2): "Claude Max 20x, Aqeel’s"; with no name known, the address it signed in with
    const own = L['claude:' + a.id] || (a.label && !GENERIC.test(a.label) ? a.label : ''), name = own || planName(a) + (owner ? ', ' + poss(owner) : a.email ? ', ' + a.email : '');
    // short: the name alone, for a line that shows the address under it (mail)
    const short = own || planName(a) + (owner ? ', ' + poss(owner) : '');
    return { key: 'claude:' + a.id, id: a.id, kind: 'claude', main: !!a.main, name, short, mail: a.email || '', sub: a.email ? 'Signed in as ' + a.email : 'Claude', models: claudeModels, status: a.refused ? 'refused' : status('claude:' + a.id, a.partial ? 'checking' : a.signedIn ? 'ok' : 'out'), windows: ws, note: a.usage ? '' : a.usageError || '' };
  });
  const prov = (d.providers || []).map(p => {
    const key = 'p:' + p.slug, kind = /antigravity/.test(p.slug) ? 'google' : /openai-codex/.test(p.slug) ? 'chatgpt' : 'key';
    return { key, kind, extra: p.slug.includes('#'), name: L[key] || p.label || (p.name + (p.email ? ', ' + p.email : '')), short: L[key] || p.label || p.name, mail: p.email || '', sub: p.email ? 'Signed in as ' + p.email : p.name, models: (p.models || []).map(mid), status: status(key, /^(rejected|credit)$/.test(d.keys?.[key]?.state) ? d.keys[key].state : 'ok'), keyNote: d.keys?.[key]?.message || '', windows: (p.windows || []).map(w => ({ label: w.scope === 'image' ? 'Pictures' : w.label, used: w.used, resets: w.resets, scope: w.scope || 'account' })), details: p.details || [] };
  });
  const gone = (d.signedOut || []).filter(x => x.key.startsWith('p:') && !prov.some(p => p.key === x.key)).map(x => ({ key: x.key, kind: 'key', name: L[x.key] || x.name, short: L[x.key] || x.name, mail: '', sub: x.name, models: [], status: 'out', windows: [], gone: true, since: x.since }));
  const out = [...claude, ...prov, ...gone];
  for (const s of out) {
    const own = s.windows.filter(w => w.scope === 'account'), a = own.length ? own : s.windows.filter(w => w.scope === 'model');
    s.used = a.length ? Math.max(...a.map(w => w.used)) : null;
    s.ok = s.status === 'ok' || s.status === 'checking' || s.status === 'limit';
  }
  return out;
}
// what is wrong with an account that cannot answer: its key (Replace Key) or its sign-in (Sign In Again)
export const isKey = s => s.status === 'rejected' || s.status === 'credit';
// "This week’s limit resets Fri at 05:00": a clock alone said nothing about a reset days away
export function resetSay(w, now = Date.now()) {
  const d = new Date(typeof w.resets === 'number' && w.resets < 1e12 ? w.resets * 1000 : w.resets), day = x => new Date(x).setHours(0, 0, 0, 0), days = Math.round((day(d) - day(now)) / 864e5);
  const what = /^this week/i.test(w.label) ? w.label.replace(/^this week,? ?/i, 'This week’s ').trim() : 'The ' + w.label.toLowerCase().replace(/ \(.*\)/, '');
  return `${what} limit resets ${days <= 0 ? '' : days === 1 ? 'tomorrow ' : days < 7 ? d.toLocaleDateString('en-GB', { weekday: 'long' }) + ' ' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' '}at ${clock(d)}`;
}
export const nameShort = s => sentenceName(s.short || s.name);
// the line under an account's name: its address, else the provider when the name does not say it already
const under = s => s.mail || (s.sub && s.kind !== 'claude' && sentenceName(s.sub) !== nameShort(s) ? s.sub : '');
// one account that cannot answer, as a headline (AI accounts and Agents' models say the same)
// "1 of 2 AI accounts is signed out": the headline on Models and on Agents and accounts
export const outTitle = (n, all) => (all === 1 ? 'Your AI account is signed out' : `${n} of ${all} AI accounts ${n === 1 ? 'is' : 'are'} signed out`);
export const badTitle = s => (s.status === 'credit' ? `${nameShort(s)} is out of credit` : isKey(s) ? `${nameShort(s)} is not working` : s.kind === 'claude' && s.main ? 'The main Claude account is signed out' : `${nameShort(s)} is signed out`);
// Claude refuses the account itself (its plan ended or a payment is due): signing in again does not help, paying does
export const isRefused = s => s.status === 'refused';
export const repairBtn = (s, dark) => isRefused(s) ? btn('Open Billing', { kind: dark ? 'dark' : '', href: 'https://claude.ai/settings/billing', blank: true, attrs: `aria-label="${esc('Open the billing page for ' + nameShort(s))}"` }) : btn(isKey(s) ? 'Replace Key' : 'Sign In Again', { kind: dark ? 'dark' : '', act: 'md-re', attrs: `data-key="${esc(s.key)}" aria-label="${esc((isKey(s) ? 'Replace the key of ' : 'Sign in again to ') + nameShort(s))}"` });
const kindOf = key => (key.startsWith('claude:') ? 'claude' : /antigravity/.test(key) ? 'google' : /openai-codex/.test(key) ? 'chatgpt' : 'other');
const MORE_OF = { claude: 'Claude', google: 'Google AI Pro', chatgpt: 'ChatGPT' };

// A pool exception belongs to a single account + model. Always send the remaining list,
// including [] when the last account rejoins. Omitting it preserves the old exceptions.
export function priorityBody(groups) {
  const priority = groups.flatMap(g => g.members.map(e => ({ key: e.key, model: e.model || '' })));
  const solo = groups.filter(g => g.alone).map(g => g.members[0].key + '|' + (g.members[0].model || ''));
  return { priority, solo };
}
export function joinGroup(groups, index) {
  const source = groups[index];
  if (!source?.alone || source.members.length !== 1) return null;
  const pool = groups.find(g => g.kind === source.kind && !g.alone);
  if (!pool) return null;
  return groups.filter(g => g !== source).map(g => g === pool ? { ...g, members: [...g.members, ...source.members] } : g);
}
export function accountSummary(src) {
  if (!src.length) return 'No AI account yet';
  const ready = src.filter(s => s.status === 'ok').length;
  if (ready === src.length) return `${plural(ready, 'AI account')} ${ready === 1 ? 'works' : 'work'} for your agents`;
  if (src.every(s => s.status === 'checking')) return 'Checking AI accounts';
  if (src.every(s => s.status === 'limit')) return src.length === 1 ? 'Your AI account is at its limit' : 'All AI accounts are at their limits';
  return `${ready} of ${src.length} AI accounts ready`;
}

// ------------------------------------------------------------------ AI accounts
async function accountsTab({ A, r, el, tabs }) {
  let fresh = false;
  const bar = A.bar(btn('Add Account', { icon: 'plus', act: 'md-add', attrs: 'data-main' }));
  bar.querySelector('[data-act="md-add"]').addEventListener('click', () => addAccount(A, { done: load }));
  el.innerHTML = skHead() + tabs + `<div class="wide-l"><div class="stack"><div class="card">${skLines(6)}</div><div class="card">${skLines(4)}</div></div><div class="stack"><div class="card">${skLines(4)}</div><div class="card">${skLines(4)}</div></div></div>`;
  let d, src, byKey, opts, groups, asked = r.arg[0] === 'accounts' && r.arg[1] === 'signin';

  async function load() {
    let fb, pool;
    try {
      [d, opts, fb, pool] = await Promise.all([A.ui('/accounts', { q: fresh ? { fresh: 1 } : {} }), A.g('/api/model/options').catch(() => ({ providers: [] })), A.ui('/models/fallbacks').catch(() => null), A.h('/credentials/pool').catch(() => null)]);
    } catch (e) { if (r.alive()) el.innerHTML = tabs + failBox('the AI accounts', e); return; }
    fresh = false;
    if (!r.alive()) return;
    learn(opts.providers);
    const claudeModels = (opts.providers || []).filter(p => /^claude/.test(p.slug)).flatMap(p => (p.models || []).map(mid));
    src = sources(d, claudeModels, A.me); byKey = Object.fromEntries(src.map(s => [s.key, s]));
    const pri = (d.priority || []).filter(e => byKey[e.key]);
    groups = (d.groups || pri.map(e => ({ id: e.key + '|' + e.model, kind: e.key, model: e.model, pool: false, alone: false, members: [e] })))
      .map(g => ({ ...g, members: g.members.filter(e => byKey[e.key]) })).filter(g => g.members.length);
    draw(fb, pool);
    if (asked) { asked = false; openAsked(r.arg[2]); }
  }
  // the address other pages' Sign In Again buttons go to: that account's panel, or the one that is signed out
  function openAsked(id) {
    const tidy = () => { if (/\/accounts\/signin(\/|$)/.test(location.hash)) history.replaceState(null, '', A.href('models')); };
    const s = id ? byKey[id] || byKey['claude:' + id] || byKey['p:' + id] || src.find(x => x.id === id) : src.find(x => !x.ok && !isKey(x)) || src.find(x => !x.ok);
    if (s && isRefused(s)) tidy(); // paying helps, not signing in: its card on top of the page has the button
    else if (s) addAccount(A, { again: s, done: load, closed: tidy }); else { tidy(); A.toast(id ? 'That AI account is not here any more' : 'Every AI account is signed in'); }
  }
  const usedBy = k => Object.keys(d.route || {}).filter(n => routeKey(d, n) === k);
  const stateTag = s => s.status === 'out' || s.status === 'dead' ? tag(WORD[s.status], 'cau') : isKey(s) || isRefused(s) ? tag(WORD[s.status], 'neg')
    : s.status === 'limit' ? tag('At its limit', 'cau') : s.status === 'checking' ? tag('Checking', 'grey') : s.used != null && s.used >= 80 ? tag('Near its limit', 'cau') : usedBy(s.key).length ? tag('In use', 'pos') : tag('Ready', 'grey');
  const barHtml = s => `<span class="md-bar${s.used == null ? ' none' : ''}" data-tone="${s.used >= 90 ? 'neg' : s.used >= 80 ? 'cau' : 'blue'}"><i style="--f:${s.used == null ? 0 : Math.min(1, s.used / 100)}"></i></span><span class="md-pct num">${s.used != null ? s.used + '%' : s.ok ? (s.kind === 'key' ? 'No limits' : 'Unknown') : 'Unknown'}</span>`;
  // round 8: every account and model shows its maker's logo (owner, 21 Dec 2026: "everything is text")
  const mark = (s, size) => brandLogo([s.kind, s.key, s.name, s.sub], size, 'key');
  const modelBtn = (gi, mi, model, s) => `<button class="btn md-mbtn" type="button" data-pm="${gi}:${mi}" aria-haspopup="menu">${model ? brandLogo([model, s?.kind], 16, false) : ''}<span>${esc(model ? mname(model) : 'Each agent’s model')}</span>${icon('down', 'chev')}</button>`;
  const who = s => { const u = usedBy(s.key); if (isKey(s) && !u.length) return 'No agent uses it now'; return u.length ? 'In use by ' + listWords(u.map(n => A.agentName(n))) : s.ok ? 'Ready, no agent on it now' : s.status === 'out' || s.status === 'dead' ? 'Signed out' + (s.since ? ' at ' + clock(s.since) : '') : WORD[s.status]; };

  const row = (g, gi, e, mi, n) => {
    const s = byKey[e.key];
    return `<div class="md-row" draggable="${mi == null || !g.pool ? 'true' : 'false'}" data-g="${gi}"${mi != null ? ` data-m="${mi}"` : ''}>
      <span class="md-grip" aria-hidden="true">${icon('grip')}</span><span class="md-n num">${n}</span>
      <span class="md-name md-nl">${mark(s, 32)}<span class="two"><span>${esc(nameShort(s))}</span>${under(s) ? `<small>${esc(under(s))}</small>` : ''}</span></span>
      ${s.models.length ? modelBtn(gi, mi ?? 0, e.model, s) : '<span></span>'}
      <span class="md-use">${barHtml(s)}</span>
      <span class="md-st">${stateTag(s)}</span>
      <button class="icbtn" type="button" data-menu="${esc(s.key)}" data-entry="${gi}:${mi ?? 0}" aria-label="More for ${esc(s.name)}">${icon('more')}</button></div>`;
  };
  const providerName = g => g.kind === 'claude' ? 'Claude' : MORE_OF[byKey[g.members[0].key]?.kind] || byKey[g.members[0].key]?.short || 'provider';
  const separate = (g, gi) => g.alone ? `<div class="md-separate"><span>${icon('info')}Separate account</span>${groups.some(x => !x.alone && x.kind === g.kind) ? `<button type="button" class="txtbtn" data-join="${gi}">Join ${esc(providerName(g))} pool</button>` : ''}</div>` : '';
  const poolHead = (g, gi) => {
    const s0 = byKey[g.members[0].key], name = providerName(g);
    return `<div class="md-pool" data-g="${gi}" draggable="true"><span class="md-grip" aria-hidden="true">${icon('grip')}</span>${mark(s0, 24)}
      <span class="md-pool-t">${esc(name)} pool. ${g.mode === 'room' ? 'The account with the most room goes first.' : 'Used in your order, top to bottom.'}</span>
      ${g.canRoom === false ? '' : `<div class="seg seg-sm" role="tablist" aria-label="How the ${esc(name)} accounts are picked">${[['room', 'Most room first'], ['order', 'In my order']].map(([m, l]) => `<button type="button" role="tab" data-pool-mode="${m}" data-kind="${esc(g.kind)}" aria-selected="${g.mode === m}">${l}</button>`).join('')}</div>`}
      <span class="count md-cnt">${g.members.length}</span></div>`;
  };

  function draw(fb, pool) {
    const outs = src.filter(x => x.status === 'out' || x.status === 'dead');
    const auto = d.auto || {};
    let n = 0;
    const list = groups.map((g, gi) => { if (g.members.length > 1) { n++; return `<div class="md-grp">${poolHead(g, gi)}${g.members.map((e, mi) => row(g, gi, e, mi, n)).join('')}</div>`; } n++; return separate(g, gi) + row(g, gi, g.members[0], null, n); }).join('');
    const left = src.filter(s => !(d.priority || []).some(e => e.key === s.key));
    // accounts that exist but are not in Priority: say what agents do now, and add them all in one go
    const notIn = [...src.filter(s => s.ok), ...src.filter(s => !s.ok)].filter(s => !(d.priority || []).some(e => e.key === s.key) && !s.gone);
    const priCard = card('OS priority', list ? `<div class="md-list" id="mdList">${list}</div>` : notIn.length ? `<div class="md-pri-hint"><p class="md-why">${notIn.length === 1 ? 'Your account is not' : notIn.length === 2 ? 'Neither account is' : 'None of the ' + wordsLow(notIn.length) + ' accounts is'} in Priority yet, so each agent stays on the account it was given and nothing moves when one runs low. Add ${notIn.length === 1 ? 'it' : 'them'} to set the order: ${esc(notIn.map(s => sentenceName(s.name)).join(', then '))}.</p>${btn(notIn.length === 1 ? 'Add to Priority' : 'Add All in This Order', { act: 'md-pri-all', cls: 'btn-sm' })}</div>` : empty('Nothing in Priority yet', 'Add an AI account first', 'sort'), {
      flush: true, right: left.length && list ? `<button class="txtbtn" type="button" data-act="md-pri-add">${icon('plus')}<span>Add to Priority</span></button>` : '',
      foot: list ? `<span>Applies to agents that follow OS priority. ${A.phone() ? 'Open the 3 dots on a row to move it.' : 'Drag a row to change the order.'}</span>` : '',
    });
    const pctBtn = (id, v, unit) => `<button class="btn" type="button" id="${id}" aria-haspopup="menu"><span>At ${v}% ${unit}</span>${icon('down', 'chev')}</button>`;
    const lowCard = card('If an account runs low', `<div class="md-rows">
      <div class="md-r"><span class="md-k">Switch automatically</span><div class="md-v md-inline"><span>When an account reaches its limit, its agents move to the next account that has room</span>${toggle(auto.on, 'id="mdAuto"', 'Switch automatically')}</div></div>
      <div class="md-r"><span class="md-k">Which limit</span><div class="md-v"><div class="seg" role="tablist" aria-label="Which limit counts" id="mdBasis">${[['session', 'Session'], ['week', 'Week'], ['either', 'Either one']].map(([v, l]) => `<button type="button" role="tab" data-v="${v}" aria-selected="${(auto.basis || 'either') === v}">${l}</button>`).join('')}</div></div></div>
      <div class="md-r"><span class="md-k">When</span><div class="md-v">${pctBtn('mdTh', +auto.threshold || 90, 'used')}<small>A reply in progress finishes on the old account first</small></div></div>
      <div class="md-r"><span class="md-k">Go back up the list</span><div class="md-v md-inline"><span>When an account higher up has room again, agents go back to it for new chats</span>${toggle(auto.backHome !== false, 'id="mdBack"', 'Go back up the list')}</div></div>
    </div>`);
    // a model that stops answering: each agent's fallback models, outages and the engine's extra keys
    const fbRows = (fb?.agents || []).filter(x => x.models?.length && !x.agent.includes('--') && A.agents.includes(x.agent));
    const keys = (pool?.providers || []).map(p => [p.provider || p.name, (p.entries || p.keys || []).length]).filter(x => x[1]);
    const chain = x => x.models.map(mname).join(', then ');
    // round 9 (21 Dec 2026): each fallback model, failing provider and extra key carries its maker's logo
    const chainHtml = x => x.models.map(m => `<span class="md-lm">${brandLogo(m, 16, false)}${esc(mname(m))}</span>`).join(', then ');
    const same = fbRows.length && fbRows.every(x => chain(x) === chain(fbRows[0]));
    const fbCard = card('When a model stops answering', `<div class="md-rows">
      <div class="md-r"><span class="md-k">Fallbacks</span><div class="md-v">${fb == null ? '<span>The fallback models could not be read right now</span>' : !fbRows.length ? '<span>No agent has a fallback yet. Add a second AI account, another provider works best, and the next check fills them in.</span>'
        : same ? `<span>${chainHtml(fbRows[0])}</span><small>The same for every agent</small>` : `<ul class="md-fb">${fbRows.map(x => `<li>${A.av(x.agent, 20)}<b>${esc(A.agentName(x.agent))}</b><span>${chainHtml(x)}</span></li>`).join('')}</ul>`}</div></div>
      <div class="md-r"><span class="md-k">Outages</span><div class="md-v"><span>${(fb?.outages || []).length ? alone(fb.outages.map(o => `<span class="md-lm">${brandLogo(o.brand, 16, false)}${esc(o.brand)}</span> keeps failing${o.since ? ' since ' + esc(when(o.since)) : ''}, so ${esc(listWords(o.moved || []) || 'its agents')} ${(o.moved || []).length === 1 ? 'uses' : 'use'} ${esc(listWords(o.to || []) || 'their fallback')} until it works again.`).join(' ')) : 'No provider failed lately'}</span></div></div>
      <div class="md-r"><span class="md-k">Extra keys</span><div class="md-v md-inline"><span>${keys.length ? listWords(keys.map(([p, c]) => `<span class="md-lm">${brandLogo(p, 16, 'key')}${esc(plural(c, provName(p) + ' key'))}</span>`)) + ' the engine moves through when one hits its limit' : 'No extra keys. Add one and the engine moves to it when a key hits its limit.'}</span><button class="btn btn-sm" type="button" data-act="md-xkey">${icon('plus')}<span>Add a Key</span></button></div></div>
    </div>`);
    // every account's limits, one card each
    const acctCard = s => {
      const u = usedBy(s.key), out = !s.ok;
      // the repair itself stands once, on top of the page; the card says what is missing
      const body = out ? (isKey(s) ? '' : isRefused(s) ? '<p class="md-why">Its plan has ended or a payment is due, so Claude does not answer on it</p>' : '<p class="md-why">Sign it in again to use this account and see its limits</p>')
        : s.windows.length ? `<div class="md-meters">${s.windows.map(w => `<div class="meter"><div class="meter-top"><span>${esc(w.label)}</span><span class="num">${w.used}%</span></div><span class="meter-bar" data-tone="${w.used >= 90 ? 'neg' : w.used >= 80 ? 'cau' : 'blue'}"><i style="--f:${Math.max(0.01, Math.min(1, w.used / 100))}"></i></span></div>`).join('')}</div>${s.windows[0].resets ? `<p class="md-why">${esc(resetSay(s.windows[0]))}</p>` : ''}`
          : `<p class="md-why">${esc(s.note || (s.kind === 'key' ? 'This provider does not report limits, so the key is used in your order' : 'Its limits show after its first check'))}</p>`;
      return `<section class="card md-acct"><div class="md-acct-h">${mark(s, 32)}<span class="two"><span>${esc(nameShort(s))}</span>${s.mail ? `<small>${esc(s.mail)}</small>` : ''}<small>${esc(who(s))}</small></span>${s.ok && !(s.used >= 80) ? '' : stateTag(s)}<button class="icbtn" type="button" data-menu="${esc(s.key)}" aria-label="More for ${esc(s.name)}">${icon('more')}</button></div>${body}${(s.details || []).map(x => `<p class="md-why">${esc(x)}</p>`).join('')}</section>`;
    };
    const signedClaude = src.some(s => s.kind === 'claude'); // a signed-out Claude account has its own Sign In Again, so no second sign-in card
    const claudeCard = signedClaude ? '' : card('Sign in with a Claude account', `<p class="md-why">A Claude Pro or Max account gives your agents Opus and Sonnet. aqeelOS opens claude.ai and you paste back the code it shows</p><div>${btn('Sign In with Claude', { act: 'md-claude', cls: 'btn-sm' })}</div>`, { cls: 'md-claude' });
    const readAt = (d.accounts || []).map(a => a.usageAt).filter(Boolean).sort().pop();
    // what really happens to a signed-out account's agents (audit round 3): they move only when Switch automatically is on
    // and another account in Priority works; otherwise they cannot answer until it is signed in again
    const pri = d.priority || [], nextOk = k => auto.on ? pri.map(e => byKey[e.key]).find(x => x && x.key !== k && x.status === 'ok') : null;
    const agentWords = u => { const all = A.agents.filter(n => !n.includes('--')).length; return u.length > 2 && u.length >= all ? 'all ' + wordsLow(u.length) + ' agents' : u.length > 3 ? A.agentName(u[0]) + ', ' + A.agentName(u[1]) + ' and ' + wordsLow(u.length - 2) + ' more agents' : listWords(u.map(n => A.agentName(n))); };
    const outWhy = x => {
      const name = sentenceName(byKey[x.key]?.name || x.name), u = usedBy(x.key), nx = nextOk(x.key);
      if (!u.length) return name + ' is signed out. No agent is on it now.';
      if (nx) return name + ' is signed out. ' + agentWords(u).replace(/^a/, 'A') + (u.length === 1 ? ' uses ' : ' use ') + sentenceName(nx.name) + ' until an admin signs it in again.';
      const aw = agentWords(u);
      return name + ' is signed out, so ' + (aw.startsWith('all ') ? 'none of the ' + aw.slice(4) + ' can answer' : aw + ' cannot answer') + ' until an admin signs it in again. ' + (auto.on ? 'No other account in Priority works.' : 'Switch automatically is off, so ' + (u.length === 1 ? 'it stays' : 'they stay') + ' on this account.');
    };
    const lead = !pri.length ? 'Each agent stays on the account it was given. Add the accounts to Priority to set an order.'
      : auto.on ? 'Agents use the accounts from the top of Priority down. When one runs low they move to the next' + (auto.backHome !== false ? ', and they go back up when it has room again.' : '.')
      : 'Agents use the accounts from the top of Priority down. Switch automatically is off, so an agent stays on its account when it runs low.';
    // what is wrong, on top: signed-out accounts first, then keys a provider refused. The first repair is the page's dark button
    const bad = [...outs, ...src.filter(isRefused), ...src.filter(isKey)], keys0 = bad.filter(isKey), unpaid = bad.filter(isRefused), solo = bad.length === 1 && !keys0.length;
    const setUp = `${words(src.length)} AI ${src.length === 1 ? 'account is' : 'accounts are'} set up`;
    const keyWord = n0 => (keys0.every(x => x.status === 'rejected') ? `${plural(n0, 'key')} ${n0 === 1 ? 'was' : 'were'} rejected` : keys0.every(x => x.status === 'credit') ? `${plural(n0, 'account')} ${n0 === 1 ? 'is' : 'are'} out of credit` : `${plural(n0, 'key')} ${n0 === 1 ? 'does' : 'do'} not work`);
    // short, the state first (23 Dec 2026): which account it is stands in the card under the tabs
    const nOut = bad.length - keys0.length, title = !bad.length ? accountSummary(src) : unpaid.length === bad.length ? `Claude refuses ${unpaid.length} of ${src.length} AI accounts` : unpaid.length ? `${bad.length} AI accounts need you` : !keys0.length ? outTitle(nOut, src.length)
      : nOut ? `${bad.length} AI accounts need you` : keyWord(keys0.length);
    const line = !bad.length || !keys0.length ? '' : setUp;
    // alone, the headline has said which account it is, so its row says what that stops; several name themselves
    const needOf = x => {
      if (isKey(x)) return [badTitle(x), alone(`${x.keyNote ? sentenceName(x.keyNote) + '. ' : ''}${x.status === 'credit' ? 'Add credit at the provider, or replace the key.' : 'Replace it with a new key.'}`)];
      if (isRefused(x)) {
        const u = usedBy(x.key), nx = nextOk(x.key), one = u.length === 1;
        const how = !u.length ? 'No agent is on it now.' : nx ? `${agentWords(u).replace(/^a/, 'A')} ${one ? 'moves' : 'move'} to the next account by ${one ? 'itself' : 'themselves'}.` : `${agentWords(u).replace(/^a/, 'A')} cannot answer until it is paid.`;
        return [`Claude refuses ${nameShort(x)}`, ['Its plan has ended or a payment is due.', how, x.mail ? `Pay for it signed in as ${x.mail}.` : ''].filter(Boolean).join(' ')];
      }
      if (!solo) return [`${nameShort(x)} needs a sign-in`, outWhy(x)];
      const u = usedBy(x.key), nx = nextOk(x.key), acc = `The account is ${sentenceName(x.name)}.`;
      if (!u.length) return ['No agent uses it now', `${acc} Sign in again to use it.`];
      if (nx) return [`Its agents use ${sentenceName(nx.name)} until you sign in`, acc];
      return ['Agents that use it cannot answer until you sign in', `${acc} ${auto.on ? 'No other account in Priority works.' : 'Switch automatically is off, so agents stay on it.'}`];
    };
    bar.querySelector('[data-act="md-add"]')?.classList.toggle('btn-dark', !bad.length);
    el.innerHTML = head(esc(title), esc(line), src.length ? lead : '') + tabs
      + needCard(bad.map((x, i) => { const [t, w] = needOf(x); return { tone: 'neg', title: t, text: w, acts: repairBtn(x, i === 0) }; }))
      + (src.length ? `<div class="wide-l md-grid"><div class="stack">${priCard}${lowCard}${fbCard}</div><div class="stack"><div class="md-cap md-cap-r"><span>Every account’s limits${readAt ? ', read ' + esc(String(when(readAt)).replace(/^[A-Z]/, c => c.toLowerCase())) : ''}</span><button class="txtbtn" type="button" data-act="md-refresh">${icon('refresh')}<span>Check Again</span></button></div>${src.map(acctCard).join('')}${claudeCard}</div></div>`
        : `<div class="card">${empty('No AI account yet', 'Agents need one account to answer. Sign in or paste a key.', 'key', '', btn('Add Account', { act: 'md-add2' }))}</div>`);
    showTab(el);
    wire();
  }

  // ---- changes
  const reread = () => { fresh = false; return load(); };
  const savePri = async (gs, msg) => {
    // A partial provider response must never remove accounts from the actual list.
    if ((d.priority || []).some(e => !byKey[e.key])) return A.toast('Some accounts are unavailable. Refresh before changing priority.', 'neg');
    const body = priorityBody(gs);
    if (new Set(body.priority.map(e => e.key + '|' + e.model)).size !== body.priority.length) return A.toast('This account and model are already in priority.', 'neg');
    if (body.priority.length > 20) return A.toast('Priority already has 20 entries.', 'neg');
    const res = await A.act(null, () => A.ui('/accounts/priority', { method: 'PUT', body }), msg || 'Priority saved');
    if (res !== undefined) reread();
  };
  const copy = () => groups.map(g => ({ ...g, members: g.members.map(e => ({ ...e })) }));
  const saveAuto = async () => {
    const a = d.auto || {};
    const body = { on: el.querySelector('#mdAuto').getAttribute('aria-checked') === 'true', threshold: +a.threshold || 90, backHome: el.querySelector('#mdBack').getAttribute('aria-checked') === 'true', backFree: +a.backFree || 20, basis: el.querySelector('#mdBasis [aria-selected="true"]')?.dataset.v || 'either' };
    const res = await A.act(null, () => A.ui('/accounts/auto', { method: 'PUT', body }), 'Saved');
    if (res !== undefined) d.auto = { ...a, ...body };
    return res;
  };
  function menuFor(btnEl, s) {
    const [gi, mi] = btnEl.dataset.entry ? btnEl.dataset.entry.split(':').map(Number) : [groups.findIndex(g => g.members.some(e => e.key === s.key)), -1], more = MORE_OF[s.kind];
    const group = groups[gi], canOrder = mi >= 0 && group?.members.length > 1 && !group.pool;
    const shift = delta => {
      const gs = copy(), members = gs[gi].members;
      members.splice(mi + delta, 0, members.splice(mi, 1)[0]); savePri(gs);
    };
    const items = [
      ...(more ? [{ label: 'Add another ' + more + ' account', icon: 'plus', run: () => addAccount(A, { provider: s.kind === 'claude' ? 'claude' : s.kind === 'google' ? 'antigravity-subscription' : 'openai-codex', done: load }) }, '-'] : []),
      { label: isKey(s) ? 'Replace key' : s.ok ? 'Reconnect' : 'Sign in again', icon: 'refresh', disabled: !!s.extra, run: () => addAccount(A, { again: s, done: load }) },
      { label: 'Rename', icon: 'note', run: () => rename(s) },
      { label: 'Choose agents', icon: 'users', run: () => chooseAgents(s) }, '-',
      ...(canOrder ? [{ label: 'Move up in pool', icon: 'up', disabled: mi === 0, run: () => shift(-1) },
        { label: 'Move down in pool', icon: 'down', disabled: mi === group.members.length - 1, run: () => shift(1) }] : []),
      ...(gi < 0 ? [{ label: 'Add to Priority', icon: 'plus', run: () => savePri([...copy(), { members: [{ key: s.key, model: '' }] }], s.name + ' is at the bottom of Priority') }]
        : [{ label: 'Move up in priority', icon: 'updown', disabled: gi === 0, run: () => { const l = copy(); [l[gi], l[gi - 1]] = [l[gi - 1], l[gi]]; savePri(l); } },
          { label: 'Move down in priority', icon: 'updown', disabled: gi >= groups.length - 1, run: () => { const l = copy(); [l[gi], l[gi + 1]] = [l[gi + 1], l[gi]]; savePri(l); } }]), '-',
      s.kind === 'claude' && s.main ? { label: 'Remove', two: 'The main account stays', icon: 'trash', disabled: true } : { label: 'Remove', icon: 'trash', danger: true, run: () => remove(s) },
    ];
    A.popover(btnEl, items, { title: sentenceName(s.name) });
  }
  async function rename(s) {
    const v = await A.prompt({ title: 'Rename ' + sentenceName(s.name), label: 'Name', value: s.name, yes: 'Rename' });
    if (v == null || v === s.name) return;
    if ((await A.act(null, () => A.ui('/accounts/label', { method: 'PUT', body: { key: s.key, label: v } }), 'Renamed to ' + v)) !== undefined) reread();
  }
  async function remove(s) {
    const body = s.kind === 'claude' ? 'It is signed out and removed from the AI box. Its agents move to the next account in Priority.' : s.gone ? 'Its card and its note go. Connect it again any time to bring it back.' : s.extra ? 'Only this account goes. Its agents move to the next account in Priority.' : 'Its key or sign-in is deleted from the AI box. Its agents move to the next account in Priority.';
    if (!(await A.confirm({ title: 'Remove ' + sentenceName(s.name) + '?', body, yes: 'Remove Account', no: 'Cancel' }))) return;
    const slug = s.key.slice(2);
    const go = async () => {
      if (s.kind === 'claude') return A.ui('/accounts/' + encodeURIComponent(s.id), { method: 'DELETE' });
      if (s.gone) return A.ui('/accounts/forget', { body: { key: s.key } });
      if (s.extra) { const [base, id] = slug.split('#'); return base === 'openai-codex' ? A.ui('/pools/chatgpt/' + encodeURIComponent(id), { method: 'DELETE' }) : A.ui('/antigravity/remove', { body: { id } }); }
      if (s.kind === 'google') return A.ui('/antigravity/logout', { method: 'POST' });
      if (s.kind === 'chatgpt') return A.h('/providers/oauth/' + encodeURIComponent(slug), 'default', { method: 'DELETE' });
      await A.ui('/connect/key', { method: 'DELETE', body: { provider: slug } }); return A.ui('/accounts/forget', { body: { key: s.key } }).catch(() => null);
    };
    if ((await A.act(null, go, sentenceName(s.name) + ' is removed')) !== undefined) { fresh = true; load(); }
  }
  // Choose agents: every agent with a switch, on when it is on this account now; turning one off moves it to the next account
  function chooseAgents(s) {
    const route = d.route || {}, ags = Object.keys(route).filter(n => A.agents.includes(n));
    const spare = src.filter(x => x.key !== s.key && x.status === 'ok'), next = (d.priority || []).map(e => spare.find(x => x.key === e.key)).find(Boolean) || spare[0];
    const want = {};
    const dr = A.drawer({
      title: 'Agents on ' + esc(sentenceName(s.name)), sub: isRefused(s) ? 'Claude refuses this account, so agents can only leave it' + (next ? '. Turning one off moves it to ' + esc(sentenceName(next.name)) + '.' : '') : s.ok ? 'Takes effect on each agent’s next message' + (next ? '. Turning one off moves it to ' + esc(sentenceName(next.name)) + '.' : '') : esc(sentenceName(s.name)) + ' needs signing in first, so no agent can move onto it',
      body: ags.length ? `<div class="md-pick">${ags.map(n => { const on = routeKey(d, n) === s.key; return `<div class="md-pick-r">${A.av(n, 28)}<span class="two"><span>${esc(A.agentName(n))}</span><small>${on ? 'On this account' : 'On ' + esc(sentenceName(byKey[routeKey(d, n)]?.name || 'another account'))}</small></span>${toggle(on, `data-ag="${esc(n)}"${!(s.ok || (isRefused(s) && on)) || (on && !next) ? ' disabled' : ''}`, 'Use ' + s.name + ' for ' + A.agentName(n))}</div>`; }).join('')}</div>` : empty('No agents yet', '', 'users'),
      foot: `<button class="btn" type="button" data-close>Cancel</button>${s.ok || isRefused(s) ? `<button class="btn btn-dark" type="button" id="mdAgGo" disabled>Apply</button>` : `<button class="btn btn-dark" type="button" id="mdAgRe">Sign In Again</button>`}`,
    });
    dr.querySelectorAll('[data-ag]').forEach(t => t.addEventListener('click', () => {
      if (t.disabled) return; const on = t.getAttribute('aria-checked') !== 'true'; t.setAttribute('aria-checked', on);
      const n = t.dataset.ag, was = routeKey(d, n) === s.key; if (on === was) delete want[n]; else want[n] = on;
      dr.querySelector('#mdAgGo').disabled = !Object.keys(want).length;
    }));
    dr.querySelector('#mdAgRe')?.addEventListener('click', () => { A.closeDrawer(); addAccount(A, { again: s, done: load }); });
    dr.querySelector('#mdAgGo')?.addEventListener('click', async e => {
      const res = await A.act(e.currentTarget, async () => { for (const [n, on] of Object.entries(want)) await A.ui('/accounts/use', { body: { profile: n, key: on ? s.key : next.key, model: '' } }); return true; }, 'Saved. It applies from each agent’s next message.');
      if (res !== undefined) { A.closeDrawer(); reread(); }
    });
  }

  // the page element outlives every redraw: its old click handler goes first, else two answer one press and a menu opens and closes at once
  let clicks = null;
  function wire() {
    clicks?.abort(); clicks = new AbortController();
    const list = el.querySelector('#mdList');
    el.querySelector('#mdAuto')?.addEventListener('click', async e => { const t = e.currentTarget; t.setAttribute('aria-checked', t.getAttribute('aria-checked') !== 'true'); if ((await saveAuto()) === undefined) t.setAttribute('aria-checked', t.getAttribute('aria-checked') !== 'true'); });
    el.querySelector('#mdBack')?.addEventListener('click', async e => { const t = e.currentTarget; t.setAttribute('aria-checked', t.getAttribute('aria-checked') !== 'true'); if ((await saveAuto()) === undefined) t.setAttribute('aria-checked', t.getAttribute('aria-checked') !== 'true'); });
    el.querySelector('#mdBasis')?.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; el.querySelectorAll('#mdBasis [data-v]').forEach(x => x.setAttribute('aria-selected', x === b)); saveAuto(); });
    el.querySelector('#mdTh')?.addEventListener('click', e => A.popover(e.currentTarget, [70, 80, 85, 90, 95].map(v => ({ label: 'At ' + v + '% used', on: v === (+d.auto?.threshold || 90), run: async () => { d.auto = { ...d.auto, threshold: v }; if ((await saveAuto()) !== undefined) el.querySelector('#mdTh span').textContent = 'At ' + v + '% used'; } })), { alignLeft: true, checks: true, title: 'When' }));
    el.addEventListener('click', e => {
      const m = e.target.closest('[data-menu]'); if (m) { const s = byKey[m.dataset.menu]; if (s) menuFor(m, s); return; }
      const re = e.target.closest('[data-act="md-re"]'); if (re) { const s = byKey[re.dataset.key] || { key: re.dataset.key, name: (d.signedOut || []).find(x => x.key === re.dataset.key)?.name || 'this account', kind: kindOf(re.dataset.key) }; addAccount(A, { again: s, done: load }); return; }
      if (e.target.closest('[data-act="md-claude"]')) { addAccount(A, { provider: 'claude', done: load }); return; }
      if (e.target.closest('[data-act="md-add2"]')) { addAccount(A, { done: load }); return; }
      const rf = e.target.closest('[data-act="md-refresh"]'); if (rf) { fresh = true; rf.disabled = true; rf.querySelector('span').textContent = 'Checking'; Promise.all([A.isAdmin() && A.ui('/connect/check', { body: {} }), A.g('/api/model/options', undefined, { q: { refresh: 1 } })].map(p => p && p.catch(() => null))).then(load); return; }
      if (e.target.closest('[data-act="md-pri-all"]')) { const l = [...src.filter(s => s.ok), ...src.filter(s => !s.ok)].filter(s => !s.gone && !(d.priority || []).some(e2 => e2.key === s.key)); savePri([...copy(), ...l.map(s => ({ members: [{ key: s.key, model: '' }] }))], 'Priority saved. Agents use the accounts from the top down.'); return; }
      if (e.target.closest('[data-act="md-xkey"]')) { extraKey(); return; }
      const join = e.target.closest('[data-join]');
      if (join) {
        const gi = Number(join.dataset.join), g = groups[gi], next = joinGroup(groups, gi);
        if (!next) return;
        const name = providerName(g), pool = next.find(x => !x.alone && x.kind === g.kind);
        const effect = pool.mode === 'room' ? 'The pool will choose the account with the most room.' : 'It will be last in this pool. The other accounts keep their order.';
        const account = sentenceName(byKey[g.members[0].key].name);
        A.confirm({ title: 'Join the ' + name + ' pool?', body: account + ' will join this pool. ' + effect + ' Automatic switching will be checked again.', yes: 'Join pool', no: 'Cancel' }).then(ok => { if (ok && join.isConnected && r.alive()) savePri(next, account + ' joined the ' + name + ' pool'); });
        return;
      }
      const pm = e.target.closest('[data-pool-mode]');
      if (pm) { if (pm.getAttribute('aria-selected') === 'true') return; A.act(null, () => A.ui('/accounts/group-mode', { method: 'PUT', body: { kind: pm.dataset.kind, mode: pm.dataset.poolMode } }), pm.dataset.poolMode === 'room' ? 'The account with the most room goes first' : 'Used in your order, top to bottom').then(x => x !== undefined && reread()); return; }
      const mb = e.target.closest('[data-pm]');
      if (mb) {
        const [gi, mi] = mb.dataset.pm.split(':').map(Number), g = groups[gi], s = byKey[g.members[mi].key];
        const setM = async model => {
          const shared = g.members.length > 1 && g.mode === 'room';
          if (model && !(await A.confirm({ title: 'Set ' + mname(model) + ' for ' + (shared ? 'this pool' : 'this account') + '?', body: 'This can change the default model of any agent that switches here. Choose “Each agent’s model” to keep compatible agent defaults.', yes: 'Set model', no: 'Cancel' }))) return;
          if (!r.alive() || !mb.isConnected) return;
          const l = copy(); if (shared) l[gi].members.forEach(x => { x.model = model; }); else l[gi].members[mi].model = model; savePri(l, model ? sentenceName(s.name) + ' uses ' + mname(model) + ' now' : sentenceName(s.name) + ' keeps each agent’s model'); };
        A.popover(mb, [{ label: 'Each agent’s model', on: !g.members[mi].model, run: () => setM('') }, '-', ...s.models.map(id => ({ label: mname(id), av: brandLogo([id, s.kind], 16, false), on: g.members[mi].model === id, run: () => setM(id) }))], { alignLeft: true, checks: true, title: g.pool ? 'Model for the whole pool' : 'Model on ' + sentenceName(s.name) });
        return;
      }
      const pa = e.target.closest('[data-act="md-pri-add"]');
      if (pa) A.popover(pa, src.filter(s => !(d.priority || []).some(x => x.key === s.key)).map(s => ({ label: sentenceName(s.name), two: s.sub, av: mark(s, 24), run: () => savePri([...copy(), { members: [{ key: s.key, model: '' }] }], sentenceName(s.name) + ' is at the bottom of Priority') })), { title: 'Add to Priority' });
    }, { signal: clicks.signal });
    // drag a row (or a whole pool) onto another to change the order
    if (!list) return;
    let from = null;
    list.querySelectorAll('[draggable="true"]').forEach(x => {
      x.addEventListener('dragstart', e => { from = { g: +x.dataset.g, m: x.dataset.m != null ? +x.dataset.m : null }; x.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.dataset.g); e.stopPropagation(); });
      x.addEventListener('dragend', () => { x.classList.remove('drag'); list.querySelectorAll('.over').forEach(o => o.classList.remove('over')); from = null; });
      x.addEventListener('dragover', e => { if (!from) return; e.preventDefault(); x.classList.add('over'); });
      x.addEventListener('dragleave', () => x.classList.remove('over'));
      x.addEventListener('drop', e => {
        e.preventDefault(); e.stopPropagation(); x.classList.remove('over'); if (!from) return;
        const to = +x.dataset.g, toM = x.dataset.m != null ? +x.dataset.m : null, f = from; from = null; const l = copy();
        if (f.m != null && f.g === to && toM != null) { const ms = l[to].members; ms.splice(toM, 0, ms.splice(f.m, 1)[0]); savePri(l); return; }
        if (f.g === to) return;
        const [g] = l.splice(f.g, 1); l.splice(to, 0, g); savePri(l);
      });
    });
  }
  // the engine's extra keys for one provider: it moves to the next when one hits its limit
  async function extraKey() {
    const v = await A.form({ title: 'Add an extra key', sub: 'The engine moves to it when a key of the same provider hits its limit', fields: [{ name: 'provider', label: 'Provider', placeholder: 'openrouter', required: true }, { name: 'key', label: 'Key', type: 'password', required: true }, { name: 'label', label: 'Name', placeholder: 'Work account' }], yes: 'Add Key' });
    if (!v) return;
    if ((await A.act(null, () => A.h('/credentials/pool', 'default', { body: { provider: v.provider.trim(), api_key: v.key.trim(), label: v.label.trim() || undefined } }), 'Key added')) !== undefined) reread();
  }

  await load();
}
