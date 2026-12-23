// System › Keys and secrets (board "Apps9 aqeelOS System Keys"): the keys an agent keeps in its .env on the AI box, by
// group (LLM providers, tools, your own keys, other), never shown in full: the eye shows one for 30 seconds. A key's
// account (which account, whether it works, the last 4, what uses it, the same account elsewhere) opens in a drawer.
// Channel tokens live on Channels and other settings on Settings, so they are left out here.
// Data (old front end pages.js PAGES.keys, keys-identity.js): /hapi/env (GET, PUT {key,value}, DELETE {key}),
// /hapi/env/reveal {key}, /ui/keys/identity, POST /ui/keys/identity/check {id}.
import { icon } from '../icons.js';
import { esc, words, wordsLow, ago, dm } from '../fmt.js';
import { head, tag, btn, icbtn, toggle, empty, skHead, sk } from '../ui.js';
import { lower, each, dot } from './lib.js';
import { brandLogo } from '../cues.js';
import { box, kvRows, pick, wireMenus, copy } from './system-lib.js';

const GROUPS = [['provider', 'LLM providers.'], ['tool', 'Tools.'], ['custom', 'Your own keys.'], ['other', 'Other.']];
const ST = { works: ['Works', 'pos'], rejected: ['Rejected', 'neg'], unknown: ['Not checked', 'grey'], unchecked: ['Checking soon', 'grey'] };
// a key the service refused because it ran out says Expired, the word Activity and Schedules use for it
const stOf = x => x && (x.status === 'rejected' && /expired/i.test(x.detail || '') ? ['Expired', 'neg'] : ST[x.status]);
// the friendly name leads; the raw env name stays small under it, for whoever needs to type it
const BRAND = { OPENAI: 'OpenAI', OPENROUTER: 'OpenRouter', ELEVENLABS: 'ElevenLabs', FIRECRAWL: 'Firecrawl', BROWSERBASE: 'Browserbase', GITHUB: 'GitHub', HUBSPOT: 'HubSpot', META: 'Meta', ADS: 'ads', API: 'API', AWS: 'AWS', GOOGLE: 'Google', SHEETS: 'Sheets' };
export const nice = k => { const w = k.replace(/_(API_)?(KEY|TOKEN|SECRET)$/, '').split('_').filter(Boolean).map((x, i) => BRAND[x] || (i ? x.toLowerCase() : x[0] + x.slice(1).toLowerCase())).join(' ');
  return w + (/TOKEN$/.test(k) ? ' token' : ' key'); };
const withKey = l => (/ (key|token)$/i.test(l) ? l : l + ' key');

export async function render(A, r, el) {
  await A.css('system');
  if (!A.isAdmin()) { el.innerHTML = `<div class="card">${empty('Only admins see keys.', 'Ask an admin to add a key an agent needs.', 'key')}</div>`; return; }
  let adv = localStorage.getItem('aq3-keys-adv') === '1', q = '', agent = A.agents.includes(r.arg?.[0]) ? r.arg[0] : A.agents.includes(sessionStorage.getItem('aq3-keys-agent')) ? sessionStorage.getItem('aq3-keys-agent') : (A.agents[0] || 'default');
  let env = {}, others = {}, ids = [];
  let replace = r.arg?.[1] === 'replace'; // Replace Key on Agents and Schedules: open the form of the key that was refused
  // the bar keeps Add a Key; search, the agent and Show advanced are a row under the heading (the phone top bar rule)
  A.bar(btn('Add a Key', { kind: 'dark', icon: 'plus', attrs: 'id="k-add" data-main', cls: 'sy-barbtn' })).addEventListener('click', e => { if (e.target.closest('#k-add')) edit(A, agent, null, load); });
  const tools = () => `<div class="sy-toolrow"><label class="search sy-search">${icon('search')}<input type="search" id="k-q" placeholder="Find a key" aria-label="Find a key" value="${esc(q)}" autocomplete="off"></label>${pick('agent', 'Showing ' + A.agentName(agent), { icon: 'users' })}<label class="sy-live">${toggle(adv, 'id="k-adv"', 'Show advanced')}<span>Show advanced</span></label></div>`;
  let qt = 0;
  el.addEventListener('input', e => { if (e.target.id !== 'k-q') return; q = lower(e.target.value.trim()); clearTimeout(qt); qt = setTimeout(() => { draw(); const i = el.querySelector('#k-q'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }, 200); });
  el.addEventListener('click', e => { const a = e.target.closest('#k-adv'); if (a) { adv = !adv; localStorage.setItem('aq3-keys-adv', adv ? '1' : '0'); draw(); } });
  wireMenus(A, el, (n, b) => n === 'agent' && A.agents.map(a => ({ label: A.agentName(a), on: a === agent, run: () => { agent = a; sessionStorage.setItem('aq3-keys-agent', a); load(); } })));
  const skel = () => { el.innerHTML = skHead() + GROUPS.slice(0, 2).map(([, t]) => `<section class="card"><div class="card-head"><h3>${t}</h3></div><div class="card-body">${sk(70)}${sk(55)}${sk(62)}</div></section>`).join(''); };
  const load = async () => {
    skel();
    try { [env, ids] = await Promise.all([A.h('/env', agent), A.ui('/keys/identity').then(j => j.items || [], () => [])]); }
    catch (e) { if (r.alive()) el.innerHTML = A.fail('keys', e); return; }
    if (!r.alive()) return;
    draw();
    if (replace) { replace = false; const bad = Object.keys(env).filter(k => env[k].is_set && ids.some(x => (x.key || String(x.id).split('@')[0]) === k && x.status === 'rejected')); if (bad.length === 1) edit(A, agent, bad[0], load, env[bad[0]]); }
    // which other agents have the same key set, for Used by
    others = await each(A.agents.filter(a => a !== agent), a => A.h('/env', a));
    if (r.alive()) draw();
  };
  const keep = ([k, v]) => k !== 'API_SERVER_KEY' && !(/^HERMES_/.test(k) && v.category !== 'provider') && v.category !== 'messaging' && v.category !== 'setting';
  const draw = () => {
    // the heading counts the keys the page lists (advanced ones only while Show advanced is on), so the two agree
    const all = Object.entries(env).filter(keep).filter(([, v]) => adv || !v.advanced || v.is_set);
    const shown = all.filter(([k, v]) => !q || lower(k + ' ' + nice(k) + ' ' + (v.description || '') + ' ' + (v.provider_label || '')).includes(q));
    const set = all.filter(([, v]) => v.is_set).length, unset = all.length - set;
    // a key that is not set is not a problem by itself: the agents may pay through a signed-in account (Models)
    const title = `${words(all.length)} ${all.length === 1 ? 'key is' : 'keys are'} listed for ${esc(A.agentName(agent))}${unset ? `, and ${unset === all.length ? (all.length === 1 ? 'it is' : 'none is') : wordsLow(unset)} ${unset === all.length ? 'set' : unset === 1 ? 'is not set' : 'are not set'}` : ''}.`;
    const sub = 'Kept privately on the AI box and never shown in full. A channel’s tokens are on Channels; sign-ins to AI services are on Models.';
    const groups = GROUPS.map(([g, t]) => [g, t, shown.filter(([, v]) => (v.category || 'other') === g || (g === 'other' && !GROUPS.some(x => x[0] === v.category)))]).filter(x => x[2].length);
    const usedBy = k => [agent, ...Object.entries(others).filter(([, e]) => e?.[k]?.is_set).map(([a]) => a)];
    const idOf = k => ids.find(x => (x.key || String(x.id).split('@')[0]) === k && (!String(x.id).includes('@') || String(x.id).split('@')[1] === agent)) || ids.find(x => (x.key || String(x.id).split('@')[0]) === k);
    const row = ([k, v]) => {
      const id = idOf(k), st = stOf(id);
      const val = v.is_set ? `<span class="sy-val" data-red="${esc(k)}">${esc(v.redacted_value || '••••••••' + (id?.last4 || ''))}</span>` : `<span class="sy-val sy-dim">Not set.</span>`;
      const ub = v.is_set ? usedBy(k) : [];
      return `<tr><td><span class="sy-lg">${brandLogo([v.provider_label, k, String(k).split('_')[0].toLowerCase()], 24, 'key')}<span class="two"><span>${esc(v.provider_label || nice(k))}</span><small class="sy-raw">${esc(k)}</small></span></span></td>
        <td>${val}${st && v.is_set ? ' ' + tag(st[0], st[1]) : ''}</td>
        <td class="wrap sy-dim">${v.is_set ? esc(ub.map(a => A.agentName(a)).join(', ')) : v.category === 'provider' ? 'Nobody. The agents use a signed-in account on Models.' : 'Nobody yet.'}</td>
        <td class="end"><span class="sy-keyacts">${v.is_set ? icbtn('eye', 'Show for 30 seconds', { attrs: `data-show="${esc(k)}"` }) + icbtn('more', 'More for ' + k, { attrs: `data-kmenu="${esc(k)}"` }) : btn('Add', { attrs: `data-addk="${esc(k)}"` })}</span></td></tr>`;
    };
    el.innerHTML = head(title, sub) + tools() + (!shown.length ? `<section class="card">${empty(q ? `No key matches “${esc(q)}”.` : 'No keys yet.', q ? 'Try part of the name, like OPENAI.' : 'Add a key an agent needs, like a service’s API key.', 'key')}</section>`
      : `<div class="stack">${groups.map(([g, t, l]) => box(t, `<div class="tbl-wrap"><table class="tbl sy-keys"><thead><tr><th>Key</th><th>Value</th><th>Used by</th><th class="end"></th></tr></thead><tbody>${l.sort((a, b) => (b[1].is_set - a[1].is_set) || a[0].localeCompare(b[0])).map(row).join('')}</tbody></table></div>`, { flush: true, right: `<span class="sy-dim sy-r">${l.filter(x => x[1].is_set).length} of ${l.length} set</span>` })).join('')}
        ${box('Ask someone for a secret.', '<p class="sy-empty-line" style="padding:0">Need a key someone else holds? Send them a link from Connections, under Abilities: they paste it there, and it is saved without passing through a chat.</p>', { right: btn('Open Connections', { href: A.href('abilities', 'logins') }) })}</div>`);
    A.crumb();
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
    const m = e.target.closest('[data-kmenu]'); if (m) { const k = m.dataset.kmenu, id = ids.find(x => (x.key || String(x.id).split('@')[0]) === k);
      A.popover(m, [
        { label: 'Show for 30 Seconds', icon: 'eye', run: () => reveal(k, el.querySelector(`[data-show="${CSS.escape(k)}"]`)) },
        { label: 'Copy', icon: 'copy', run: async () => { const v = await A.act(null, () => A.h('/env/reveal', agent, { method: 'POST', body: { key: k } })); if (v) copy(A, v.value, `${k} is copied.`); } },
        { label: 'Change', icon: 'note', run: () => edit(A, agent, k, load, env[k]) },
        { label: 'Its Account', icon: 'users', run: () => account(A, k, id, ids, load), disabled: !id, note: id ? '' : 'Not looked up yet' },
        '-',
        { label: 'Delete', icon: 'trash', danger: true, run: async () => {
          if (!await A.confirm({ title: `Delete the ${withKey(env[k]?.provider_label || nice(k))}?`, body: `${A.agentName(agent)} loses ${k}. Anything it runs with this key stops working until you add it again.`, yes: 'Delete Key', no: 'Keep' })) return;
          if (await A.act(null, () => A.h('/env', agent, { method: 'DELETE', body: { key: k } }), `${k} is deleted from ${A.agentName(agent)}.`) !== undefined) load(); } },
      ]); }
  });
  await load();
}

async function edit(A, agent, key, again, v) {
  const label = key ? (v?.provider_label || nice(key)) : '';
  const f = await A.form({ title: key ? `${v?.is_set ? 'Change' : 'Add'} the ${withKey(label)}.` : 'Add a key.', sub: `Saved for ${A.agentName(agent)} on the AI box${key ? ` as ${key}` : ''}. It is never shown in full again.`, fields: [
    ...(key ? [] : [{ name: 'key', label: 'Name', required: true, hint: 'Capitals, digits and _ only, like SHOPIFY_TOKEN.' }]),
    { name: 'value', label: 'Value', type: 'password', required: true }], yes: 'Save Key' });
  if (!f) return;
  const k = key || String(f.key).trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(k)) return A.toast('Use capitals, digits and _ only in the name.', 'neg');
  if (await A.act(null, () => A.h('/env', agent, { method: 'PUT', body: { key: k, value: String(f.value).trim() } }), `${k} is saved for ${A.agentName(agent)}.`) !== undefined) again();
}

function account(A, k, x, all, again) {
  const same = (x.sameAs || []).map(id => all.find(y => y.id === id)?.name).filter(Boolean);
  const st = stOf(x) || ST.unknown;
  const d = A.drawer({ title: esc(x.name || k) + '.', sub: esc(x.account ? `The account is ${x.account}.` : 'The account is not known.'),
    body: kvRows([['State', tag(st[0], st[1])], ['Last 4', x.last4 ? `<span class="mono">…${esc(x.last4)}</span>` : 'Not known.'], ['Scopes', esc(x.scopes || 'Not given by the service.')],
      ['Used by', esc(x.usedBy == null ? 'Still looking.' : x.usedBy.length ? x.usedBy.map(u => u.name || u).join(', ') : 'Nothing uses it.')], ['Same account as', esc(same.join(', ') || 'No other key.')], ['Checked', x.checkedAt ? `${esc(ago(x.checkedAt))}.` : 'Not yet.']]) + (x.detail ? `<p class="card-note">${esc(dot(x.detail))}</p>` : ''),
    foot: `<span class="grow"></span>${btn('Check Again', { icon: 'refresh', attrs: 'id="k-chk"' })}` });
  d.querySelector('#k-chk').onclick = async e => { if (await A.act(e.currentTarget, () => A.ui('/keys/identity/check', { method: 'POST', body: { id: x.id } }), 'Checked.') !== undefined) { A.closeDrawer(); again(); } };
}
