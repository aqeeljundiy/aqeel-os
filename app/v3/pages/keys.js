// System › Keys and secrets (board "Apps9 aqeelOS System Keys"): the keys an agent keeps in its .env on the AI box, by
// group (AI services, tools, your own keys, other), never shown in full: the eye shows one for 30 seconds. A key's
// account (which account, whether it works, the last 4, what uses it, the same account elsewhere) opens in a drawer.
// New version 23 Dec 2026: a key its service refuses stands on top with what it stopped and Replace Key (key-panel.js), which
// #/system/keys/<agent>/replace opens at once. A value is said by its last four letters and digits.
// Channel tokens live on Channels and other settings on Settings, so they are left out here.
// Data (old front end pages.js PAGES.keys, keys-identity.js): /hapi/env (GET, PUT {key,value}, DELETE {key}),
// /hapi/env/reveal {key}, /ui/keys/identity, POST /ui/keys/identity/check {id}.
import { icon } from '../icons.js';
import { esc, wordsLow, ago, listWords, plural, alone, clock } from '../fmt.js';
import { head, tag, btn, icbtn, toggle, empty, skHead, sk } from '../ui.js';
import { lower, each, dot } from './lib.js';
import { pic } from '../pictures.js';
import { box, rows, lead, kvRows, agentPick, wireMenus, copy, needBlock, quietBar } from './system-lib.js';
import { causeOf, failedNow, low, onDay } from './needs.js';
import { keyPanel, keyName, keyOf } from './key-panel.js';

const GROUPS = [['provider', 'AI services'], ['tool', 'Tools'], ['custom', 'Your own keys'], ['other', 'Other']];
const ST = { works: ['Working', 'pos'], rejected: ['Not working', 'neg'], unknown: ['Not checked', 'grey'], unchecked: ['Checking soon', 'grey'] };
// a key the service refused because it ran out says Expired, the word Activity and Schedules use for it
const stOf = x => x && (x.status === 'rejected' && /expired/i.test(x.detail || '') ? ['Expired', 'neg'] : ST[x.status]);
// the friendly name leads; the raw env name stays small under it, for whoever needs to type it
const BRAND = { OPENAI: 'OpenAI', OPENROUTER: 'OpenRouter', ELEVENLABS: 'ElevenLabs', FIRECRAWL: 'Firecrawl', BROWSERBASE: 'Browserbase', GITHUB: 'GitHub', HUBSPOT: 'HubSpot', META: 'Meta', ADS: 'ads', API: 'API', AWS: 'AWS', GOOGLE: 'Google', SHEETS: 'Sheets' };
export const nice = k => { const w = k.replace(/_(API_)?(KEY|TOKEN|SECRET)$/, '').split('_').filter(Boolean).map((x, i) => BRAND[x] || (i ? x.toLowerCase() : x[0] + x.slice(1).toLowerCase())).join(' ');
  return w + (/TOKEN$/.test(k) ? ' token' : ' key'); };
// "Ends in a91c", or only that it is set when the last four are not known
const ends = (v, x) => { const l = x?.last4 || /(?:^|[^A-Za-z0-9])([A-Za-z0-9]{4})$/.exec(v?.redacted_value || '')?.[1]; return l ? `Ends in ${l}` : 'Set'; };
// ["1 key has expired", "3 keys are not set"]
export function keysTitle({ agent, all, unset, bad }) {
  const no = unset ? `${plural(unset, 'key')} ${unset === 1 ? 'is' : 'are'} not set` : '', n = bad.length;
  if (n) return [`${plural(n, 'key')} ${bad.every(x => stOf(x)[0] === 'Expired') ? (n === 1 ? 'has expired' : 'have expired') : n === 1 ? 'is not working' : 'are not working'}`, no];
  // a key that is not set is not a problem by itself: the agents may pay through a signed-in account (Models)
  return all > unset ? [`${plural(all - unset, 'key')} set for ${agent}`, no.replace(' key', ' more key')] : [`No key is set for ${agent}`, no];
}
// who holds this very key: "All six agents have this key."
export function holdSay(A, ids) {
  const l = ids.filter(a => A.agents.includes(a)), n = l.length;
  return !n ? '' : n > 2 && n === A.agents.length ? `All ${wordsLow(n)} agents have this key` : n === 1 ? (A.agents.length > 1 ? `Only ${A.agentName(l[0])} has this key` : '') : `${listWords(l.map(a => A.agentName(a)))} have this key`;
}
// what stopped because of it: failed schedules whose own words mean this key. "the weekly report stopped on Monday"
export function stoppedBy(x, jobs, items) {
  const l = jobs.filter(j => { const a = j.profile || j.agent || 'default', e = j.last_error || j.error || ''; return failedNow(j) && causeOf(e) === 'key' && keyOf(items, a, e)?.id === x.id; });
  const nm = j => 'the ' + low(String(j.name || 'schedule').replace(/^\s*\[[^\]]*\]\s*/, '').replace(/\.$/, ''));
  return !l.length ? '' : l.length > 2 ? `${wordsLow(l.length)} schedules stopped` : `${listWords(l.map(nm))} stopped${l.length === 1 ? ` ${onDay(l[0].last_run_at) || 'last time'}` : ''}`;
}
// how a one-time secret link ended (secret-links.mjs audit events)
const ENDED = { saved: ['Saved', 'pos'], expired: ['Not used', 'grey'], cancelled: ['Cancelled', 'grey'], replaced: ['Replaced', 'grey'], interrupted: ['Cut off', 'cau'] };
const withKey = l => (/ (key|token)$/i.test(l) ? l : l + ' key');

export async function render(A, r, el) {
  await A.css('system');
  if (!A.isAdmin()) { el.innerHTML = `<div class="card">${empty('Only admins see keys', 'Ask an admin to add a key an agent needs', 'key')}</div>`; return; }
  let adv = localStorage.getItem('aq3-keys-adv') === '1', q = '', agent = A.agents.includes(r.arg?.[0]) ? r.arg[0] : A.agents.includes(sessionStorage.getItem('aq3-keys-agent')) ? sessionStorage.getItem('aq3-keys-agent') : (A.agents[0] || 'default');
  let env = {}, others = {}, ids = [], jobs = [], links = {};
  let replace = r.arg?.[1] === 'replace'; // Replace Key on Agents and Schedules: open the panel of the key that was refused
  // the bar keeps Add a Key; search, the agent and Show advanced are a row under the heading (the phone top bar rule)
  A.bar(btn('Add a Key', { kind: 'dark', icon: 'plus', attrs: 'id="k-add" data-main', cls: 'sy-barbtn' })).addEventListener('click', e => { if (e.target.closest('#k-add')) edit(A, agent, null, load); });
  const tools = () => `<div class="sy-toolrow"><label class="search sy-search">${icon('search')}<input type="search" id="k-q" placeholder="Find a key" aria-label="Find a key" value="${esc(q)}" autocomplete="off"></label>${agentPick(A, agent)}<label class="sy-live">${toggle(adv, 'id="k-adv"', 'Show advanced')}<span>Show advanced</span></label></div>`;
  el.addEventListener('click', async e => { const c = e.target.closest('[data-slx]'); if (c && await A.act(c, () => A.ui('/secret-links/cancel', { body: { id: c.dataset.slx } }), 'The link is cancelled') !== undefined) { links = await A.ui('/secret-links').catch(() => links); draw(); } });
  let qt = 0;
  el.addEventListener('input', e => { if (e.target.id !== 'k-q') return; q = lower(e.target.value.trim()); clearTimeout(qt); qt = setTimeout(() => { draw(); const i = el.querySelector('#k-q'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }, 200); });
  el.addEventListener('click', e => { const a = e.target.closest('#k-adv'); if (a) { adv = !adv; localStorage.setItem('aq3-keys-adv', adv ? '1' : '0'); draw(); } });
  wireMenus(A, el, (n, b) => n === 'agent' && A.agents.map(a => ({ label: A.agentName(a), av: A.av(a, 20), on: a === agent, run: () => { agent = a; sessionStorage.setItem('aq3-keys-agent', a); load(); } })));
  const skel = () => { el.innerHTML = skHead() + GROUPS.slice(0, 2).map(([, t]) => `<section class="card"><div class="card-head"><h3>${t}</h3></div><div class="card-body">${sk(70)}${sk(55)}${sk(62)}</div></section>`).join(''); };
  const load = async () => {
    skel();
    try { [env, ids, jobs, links] = await Promise.all([A.h('/env', agent), A.ui('/keys/identity', { fresh: true }).then(j => j.items || [], () => []), A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).then(j => (Array.isArray(j) ? j : j?.jobs || []), () => []), A.ui('/secret-links').catch(() => ({}))]); }
    catch (e) { if (r.alive()) el.innerHTML = A.fail('keys', e); return; }
    if (!r.alive()) return;
    draw();
    if (replace) { replace = false; const x = keyOf(ids, agent, ''); if (x) swap(x); else if (!refused().length) A.toast(`None of ${A.agentName(agent)}’s keys is refused now`); }
    // which other agents have the same key set, for Used by
    others = await each(A.agents.filter(a => a !== agent), a => A.h('/env', a));
    if (r.alive()) draw();
  };
  const keep = ([k, v]) => k !== 'API_SERVER_KEY' && !(/^HERMES_/.test(k) && v.category !== 'provider') && v.category !== 'messaging' && v.category !== 'setting';
  const idOf = k => ids.find(x => x.name === k && (x.agents || []).includes(agent)) || ids.find(x => x.name === k);
  // the keys of this agent that their service refuses
  const refused = () => ids.filter(x => x.status === 'rejected' && (x.agents || []).includes(agent) && env[x.name]?.is_set);
  const swap = x => keyPanel(A, { x, agent, why: x.status === 'rejected' ? x.detail || '' : '', done: load });
  const draw = () => {
    // the heading counts the keys the page lists (advanced ones only while Show advanced is on), so the two agree
    const all = Object.entries(env).filter(keep).filter(([, v]) => adv || !v.advanced || v.is_set);
    const shown = all.filter(([k, v]) => !q || lower(k + ' ' + nice(k) + ' ' + (v.description || '') + ' ' + (v.provider_label || '')).includes(q));
    const unset = all.filter(([, v]) => !v.is_set).length;
    const bad = refused().filter(x => all.some(([k]) => k === x.name)), isBad = k => bad.some(x => x.name === k);
    const [title, line] = keysTitle({ agent: A.agentName(agent), all: all.length, unset, bad });
    const how = 'Kept privately on the AI box and never shown in full. A channel’s tokens are on Channels; sign-ins to AI services are on Models.';
    const groups = GROUPS.map(([g, t]) => [g, t, shown.filter(([, v]) => (v.category || 'other') === g || (g === 'other' && !GROUPS.some(x => x[0] === v.category)))]).filter(x => x[2].length);
    const usedBy = k => [agent, ...Object.entries(others).filter(([, e]) => e?.[k]?.is_set).map(([a]) => a)];
    const setFor = k => { const l = usedBy(k); return l.length > 2 && l.length === A.agents.length ? `All ${wordsLow(l.length)} agents` : l.map(a => A.agentName(a)).join(', '); };
    const need = needBlock(!bad.length ? '' : `<section class="card nd-card"><div class="rows">${bad.map((x, i) => { const st = stOf(x), hurt = stoppedBy(x, jobs, ids);
      return `<div class="r"><span class="nd-ic" data-tone="neg">${icon('warn')}</span><span class="two"><span>The ${esc(keyName(x))} ${st[0] === 'Expired' ? 'has expired' : 'is not working'}</span><small>${esc(alone(`${x.service || 'The service'} refused it${hurt ? `, so ${hurt}` : ''}. ${holdSay(A, x.agents || [])}`))}</small><small class="sy-keyline"><span class="sy-val" data-red="${esc(x.name)}">${esc(ends(env[x.name], x))}</span>${tag(st[0], st[1])}<span class="sy-raw">${esc(x.name)}</span></small></span><span class="nd-acts">${icbtn('eye', 'Show for 30 seconds', { attrs: `data-show="${esc(x.name)}"` })}${icbtn('more', 'More for ' + x.name, { attrs: `data-kmenu="${esc(x.name)}"` })}${btn('Replace Key', { kind: i ? '' : 'dark', attrs: `data-swap="${esc(x.name)}"` })}</span></div>`; }).join('')}</div></section>`);
    const row = ([k, v]) => {
      const id = idOf(k), st = stOf(id);
      const val = v.is_set ? `<span class="sy-val" data-red="${esc(k)}">${esc(ends(v, id))}</span>` : `<span class="sy-val sy-dim">Not set</span>`;
      return `<tr><td><span class="sy-lg">${pic([v.provider_label, k, String(k).split('_')[0].toLowerCase()], '', 24, 'key-round')}<span class="two"><span>${esc(v.provider_label || nice(k))}</span><small class="sy-raw">${esc(k)}</small></span></span></td>
        <td>${val}${st && v.is_set ? ' ' + tag(st[0], st[1]) : ''}</td>
        <td class="wrap sy-dim">${v.is_set ? esc(setFor(k)) : v.category === 'provider' ? 'Nobody. The agents use a signed-in account on Models.' : 'Nobody yet'}</td>
        <td class="end"><span class="sy-keyacts">${v.is_set ? icbtn('eye', 'Show for 30 seconds', { attrs: `data-show="${esc(k)}"` }) + icbtn('more', 'More for ' + k, { attrs: `data-kmenu="${esc(k)}"` }) : btn('Add', { attrs: `data-addk="${esc(k)}"` })}</span></td></tr>`;
    };
    el.innerHTML = head(esc(title), line, how) + tools() + need + (!shown.length ? `<section class="card">${empty(q ? `No key matches “${esc(q)}”` : 'No keys yet', q ? 'Try part of the name, like OPENAI' : 'Add a key an agent needs, like a service’s API key', 'key')}</section>`
      : `<div class="stack">${groups.filter(([, , l]) => l.some(([k]) => !isBad(k))).map(([g, t, l]) => box(t, `<div class="tbl-wrap"><table class="tbl sy-keys"><thead><tr><th>Key</th><th>Value</th><th>Set for</th><th class="end"></th></tr></thead><tbody>${l.filter(([k]) => !isBad(k)).sort((a, b) => (b[1].is_set - a[1].is_set) || a[0].localeCompare(b[0])).map(row).join('')}</tbody></table></div>`, { flush: true, right: `<span class="sy-dim sy-r">${l.filter(x => x[1].is_set).length} of ${l.length} set${(n => (n ? `, ${wordsLow(n)} ${n === 1 ? 'is' : 'are'} above` : ''))(l.filter(([k]) => isBad(k)).length)}</span>` })).join('')}
        ${linksBox()}</div>`);
    A.crumb(); quietBar(bad.length > 0);
  };
  // one-time secret links (secret-links.mjs): open ones can be cancelled, and what became of the last ones; never a value
  const linksBox = () => {
    const past = (links.audit || []).filter(x => x.event !== 'created').slice(0, 5), open = links.open || [];
    return box('Secret links', `<p class="sy-empty-line">Someone else holds a key, or you are on your phone? Ask the agent for a secret link. The key is pasted there, works once within 30 minutes, and never passes through a chat.</p>${open.length || past.length ? rows([...open.map(x => ({ lead: lead('link', 'blue'), main: esc(x.label || nice(x.name)), sub: esc(`${nice(x.name)} for ${x.agentName}, open until ${clock(x.exp)}`), right: btn('Cancel', { cls: 'btn-sm', attrs: `data-slx="${esc(x.id)}"` }) })),
        ...past.map(x => ({ lead: lead(x.event === 'saved' ? 'check' : 'x', x.event === 'saved' ? 'pos' : ''), main: esc(nice(x.name)), sub: esc(`${x.agentName}, ${ago(x.at)}`), right: tag(...(ENDED[x.event] || [x.event, 'grey'])) }))], { cls: 'sy-links' }) : ''}`, { flush: true });
  };
  const reveal = async (k, b) => {
    const c = el.querySelector(`[data-red="${CSS.escape(k)}"]`); if (!c) return;
    if (c.dataset.was != null) { hide(c, b); return; }
    const v = await A.act(b, () => A.h('/env/reveal', agent, { method: 'POST', body: { key: k } })); if (!v) return;
    c.dataset.was = c.textContent; c.textContent = v.value; c.classList.add('shown');
    if (b) { b.innerHTML = icon('lock'); b.setAttribute('aria-label', 'Hide the value'); }
    c._t = setTimeout(() => hide(c, b), 30000);
  };
  const hide = (c, b) => { c.textContent = c.dataset.was; delete c.dataset.was; c.classList.remove('shown'); clearTimeout(c._t); if (b?.isConnected) { b.innerHTML = icon('eye'); b.setAttribute('aria-label', 'Show for 30 seconds'); } };
  el.addEventListener('click', e => {
    const s = e.target.closest('[data-show]'); if (s) return reveal(s.dataset.show, s);
    const a = e.target.closest('[data-addk]'); if (a) return edit(A, agent, a.dataset.addk, load, env[a.dataset.addk]);
    const w = e.target.closest('[data-swap]'); if (w) return swap(idOf(w.dataset.swap));
    const m = e.target.closest('[data-kmenu]'); if (m) { const k = m.dataset.kmenu, id = idOf(k), many = (id?.agents || []).filter(a => A.agents.includes(a)).length > 1;
      A.popover(m, [
        { label: 'Show for 30 Seconds', icon: 'eye', run: () => reveal(k, el.querySelector(`[data-show="${CSS.escape(k)}"]`)) },
        { label: 'Copy', icon: 'copy', run: async () => { const v = await A.act(null, () => A.h('/env/reveal', agent, { method: 'POST', body: { key: k } })); if (v) copy(A, v.value, `${k} is copied`); } },
        ...(id ? [{ label: 'Replace Key', icon: 'refresh', run: () => swap(id) }] : []),
        ...(!id || many ? [{ label: many ? `Change for ${A.agentName(agent)} Only` : 'Change', icon: 'note', run: () => edit(A, agent, k, load, env[k]) }] : []),
        { label: 'Its Account', icon: 'users', run: () => account(A, id, { all: ids, hurt: stoppedBy(id, jobs, ids), again: load, swap: () => swap(id), del: b => del(k, b) }), disabled: !id, note: id ? '' : 'Not looked up yet' },
        '-',
        { label: 'Delete', icon: 'trash', danger: true, run: () => del(k) },
      ]); }
  });
  const del = async (k, b = null) => {
    if (!await A.confirm({ title: `Delete the ${withKey(env[k]?.provider_label || nice(k))}?`, body: `${A.agentName(agent)} loses ${k}. Anything it runs with this key stops working until you add it again.`, yes: 'Delete Key', no: 'Keep' })) return;
    if (await A.act(b, () => A.h('/env', agent, { method: 'DELETE', body: { key: k } }), `${k} is deleted from ${A.agentName(agent)}`) !== undefined) { if (b) A.closeDrawer(); load(); }
  };
  await load();
}

async function edit(A, agent, key, again, v) {
  const label = key ? (v?.provider_label || nice(key)) : '';
  const f = await A.form({ title: key ? `${v?.is_set ? 'Change' : 'Add'} the ${withKey(label)}` : 'Add a key', sub: `Saved for ${A.agentName(agent)} on the AI box${key ? ` as ${key}` : ''}. It is never shown in full again.`, fields: [
    ...(key ? [] : [{ name: 'key', label: 'Name', required: true, hint: 'Capitals, digits and _ only, like SHOPIFY_TOKEN' }]),
    { name: 'value', label: 'Value', type: 'password', required: true }], yes: 'Save Key' });
  if (!f) return;
  const k = key || String(f.key).trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(k)) return A.toast('Use capitals, digits and _ only in the name', 'neg');
  if (await A.act(null, () => A.h('/env', agent, { method: 'PUT', body: { key: k, value: String(f.value).trim() } }), `${k} is saved for ${A.agentName(agent)}`) !== undefined) again();
}

// one key's account: what is wrong with it, what it allows, what uses it
function account(A, x, { all, hurt, again, swap, del }) {
  const same = (x.sameAs || []).map(id => all.find(y => y.id === id)).filter(Boolean).map(keyName), st = stOf(x) || ST.unknown, bad = x.status === 'rejected';
  const say = alone([x.detail ? dot(x.detail) : '', hurt ? `${hurt.charAt(0).toUpperCase() + hurt.slice(1)} because of it.` : ''].filter(Boolean).join(' '));
  const d = A.drawer({ title: `The ${esc(keyName(x))}`, sub: esc(x.name),
    body: (say ? `<p class="sy-say">${esc(say)}</p>` : '') + kvRows([['State', tag(st[0], st[1])], ['Value', x.last4 ? `Ends in ${esc(x.last4)}` : 'Set'], ['What it allows', esc(x.scopes || 'Not given by the service')],
      ['Used by', esc(x.usedBy == null ? 'Still looking' : x.usedBy.length ? x.usedBy.map(u => u.name || u).join(', ') : 'Nothing uses it')], ['Same account as', esc(same.join(', ') || 'No other key')], ['Checked', x.checkedAt ? `${esc(ago(x.checkedAt))}` : 'Not yet'], ['Account', esc(x.account || 'Not known')]]),
    foot: `${btn('Delete', { kind: 'danger-ghost', attrs: 'id="k-del"' })}<span class="grow"></span>${btn('Check Again', { attrs: 'id="k-chk"' })}${btn('Replace Key', { kind: bad ? 'dark' : '', attrs: 'id="k-new"' })}` });
  d.querySelector('#k-chk').onclick = async e => { if (await A.act(e.currentTarget, () => A.ui('/keys/identity/check', { method: 'POST', body: { id: x.id } }), 'Checked') !== undefined) { A.closeDrawer(); again(); } };
  d.querySelector('#k-new').onclick = swap;
  d.querySelector('#k-del').onclick = e => del(e.currentTarget);
}
