// Abilities › Connections (boards apps10_aqeelos_abilities_connections, _addconn, _phone): everything an agent can
// reach in one list: apps, logins it uses as you, skills, plugins and keys. Addresses: #/abilities/logins, .../add.
// Data (old front end connections.js, google-connect.js, slack-connect.js, microsoft-connect.js, addons.js):
// GET /ui/connections (?check=1), /ui/connections/detail?key=, /ui/google/state, /ui/slack/state, /ui/microsoft/state,
// /ui/addons. Changes: POST /ui/connections/{level,add,remove,owner,disconnect}, /ui/mcp/start-signin,
// /ui/{google,microsoft}/{connect,check} and DELETE .../account, POST /ui/slack/connect, POST /ui/connected-accounts/add,
// /hapi/mcp/servers, POST|DELETE /ui/addons/block.
import { brandLogo } from '../cues.js';
import { icon } from '../icons.js';
import { esc, plural, wordsLow, words, ago, dm } from '../fmt.js';
import { head, card, btn, tag, empty, note, skHead, skLines, table, scopes, seg, kv, field } from '../ui.js';
import { bar, dot, Count } from './lib.js';
import { logo, line, pickField, wireSelects, selVal, abAgent, agentPick, wireCopy, drawerOf, remark, ctl, ctlSearch, wireCtl, plainName, friendly, sharedWord } from './abilities-kit.js';

const TYPES = [['need', 'Needs you'], ['all', 'All'], ['app', 'Apps'], ['account', 'Logins'], ['skill', 'Skills'], ['plugin', 'Plugins'], ['key', 'Keys']];
// round 8: the plain icon a connection shows when its app has no logo of its own
const KIND_IC = { skill: 'sparkle', plugin: 'bolt', key: 'key', account: 'key' };
const KIND = { app: 'App', account: 'Login', skill: 'Skill', plugin: 'Plugin', key: 'Key' };
const LV = { read: 'Read only', edit: 'Can edit', draft: 'Ask first', full: 'Can use', on: 'On', off: 'Off' };
// round 4: Google showed "Rejected by Google" with a green Saved tag while the headline said none needs you. A connection whose
// own words say the service refused it is not working, and it needs a person.
export const refused = r => /\b(rejected|revoked|expired|invalid|unauthori[sz]ed|refused)\b/i.test([r.why, r.what, r.error, r.state].filter(Boolean).join(' '));
const needs = r => !r.busy && (r.registered === false || r.status === 'signin' || refused(r));
const stTag = r => r.status === 'signin' ? tag('Needs sign-in', 'cau') : refused(r) ? tag('Not working', 'cau') : r.status === 'paused' ? tag('Paused', 'grey') : r.status === 'off' ? tag('Off', 'grey') : r.registered === false ? tag('Not approved', 'cau') : r.type === 'key' ? tag('Saved', 'pos') : r.type === 'skill' || r.type === 'plugin' ? tag('On', 'pos') : tag('Working', 'pos');
const nameOf = r => r.type === 'key' && /^[A-Z][A-Z0-9_]*$/.test(r.name || '') ? r.name.split('_').filter(Boolean).map((w, i) => ['API', 'URL', 'ID', 'AI', 'MCP'].includes(w) ? w : i ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase()).join(' ') : r.type === 'skill' || r.type === 'plugin' ? friendly(r.id || r.name) : plainName(r.name);
const S = { t: 'all', q: '' };
// the address picks the chip: #/abilities/logins opens on Logins (audit round 2), #/abilities/logins/<kind> on that kind
const URL_T = { all: 'all', apps: 'app', logins: 'account', skills: 'skill', plugins: 'plugin', keys: 'key', need: 'need' };
const T_URL = Object.fromEntries(Object.entries(URL_T).map(([k, v]) => [v, k]));

export async function render(A, r, el) {
  await A.css('abilities'); await A.css('channels');
  if (r.arg[0] === 'add') return addPage(A, r, el);
  const be = bar(A, { buttons: (A.isAdmin() ? btn('Added by People', { icon: 'users', act: 'people' }) : '') + btn('Check Now', { icon: 'refresh', act: 'check' }) + btn('Add', { kind: 'dark', icon: 'plus', href: A.href('abilities', 'logins', 'add'), attrs: 'data-main' }) });
  el.innerHTML = skHead() + `<div class="card">${skLines(3)}</div><div class="card">${skLines(8)}</div>`;
  let d, paint = () => {};
  const load = async q => { d = await A.ui('/connections', { q }); };
  try { await load(); } catch (e) { if (r.alive()) el.innerHTML = A.fail('the connections', e); return; }
  if (!r.alive()) return;
  be.querySelector('[data-act="check"]').onclick = async e => { if (await A.act(e.currentTarget, () => load({ check: 1 }), 'Checked.') !== undefined) paint(); };
  be.querySelector('[data-act="people"]')?.addEventListener('click', () => people(A));
  S.t = URL_T[r.arg[0]] || 'account';
  paint = () => {
    const rows = d.rows || [], need = rows.filter(needs), cnt = k => k === 'all' ? rows.length : k === 'need' ? need.length : rows.filter(x => x.type === k).length;
    // a chip with nothing in it is not shown, so the page never opens on one
    if (S.t !== 'all' && !cnt(S.t)) S.t = 'all';
    const pool = (S.t === 'all' ? rows : S.t === 'need' ? need : rows.filter(x => x.type === S.t)).filter(x => !S.q || [nameOf(x), x.service, x.what, x.ownerName, A.agentName(x.owner)].join(' ').toLowerCase().includes(S.q));
    // round 4: the table said Nobody for Code on people's computers while the drawer said Each person; one wording for both
    const shared = x => x.kind === 'code' ? 'Each person, on their own computer' : sharedWord(A, x.users, (d.agents || A.agents).length);
    const title = need.length ? `${words(need.length)} ${need.length === 1 ? 'connection needs' : 'connections need'} you.` : `${Count(rows.length, 'connection')}, and none needs you.`;
    const sub = 'Everything an agent can reach: apps, logins it uses as you, skills, plugins and keys. Open one to choose which agents may use it and how much.';
    const tbl = pool.length ? table([{ l: 'Connection' }, { l: 'Kind', mid: 1 }, { l: 'Belongs to', mid: 1 }, { l: 'Shared with', mid: 1 }, { l: 'State', end: 1 }],
      pool.map(x => ({ a: `data-open="${esc(x.key)}" tabindex="0"`, cls: 'click', c: [`<span class="who">${logo([x.service, nameOf(x)], 28, KIND_IC[x.type] || 'bolt')}<span class="two"><span>${esc(nameOf(x))}</span><small>${esc(dot(plainName(x.what || x.service || '')).replace(/\.$/, ''))}</small></span></span>`, KIND[x.type] || esc(x.type), esc(x.owner ? A.agentName(x.owner) : x.ownerName || 'Nobody'), esc(shared(x)), stTag(x)] })))
      : `<div class="card-body">${empty(S.q ? `Nothing matches ${esc(S.q)}.` : 'Nothing here yet.', S.q ? 'Try fewer letters.' : 'Add an app, a login or a key to start.', 'link')}</div>`;
    el.innerHTML = head(esc(title), sub)
      + ctl(scopes('cx', TYPES.filter(([k]) => k === 'all' || cnt(k)).map(([k, l]) => [k, l, cnt(k)]), S.t), ctlSearch('Find a connection', S.q))
      + (need.length ? card('Needs you.', `<div class="ch-rows">${need.map(x => line(logo([x.service, nameOf(x)], 28, KIND_IC[x.type] || 'bolt'), esc(x.status === 'signin' ? `${nameOf(x)} needs a new sign-in.` : refused(x) ? `${nameOf(x)} is not working.` : `${nameOf(x)} waits for your OK.`), esc(dot(plainName(x.why || x.what || '')))
        , x.status === 'signin' ? btn('Sign In', { attrs: `data-signin="${esc(x.key)}"` }) : btn('Open', { attrs: `data-open="${esc(x.key)}"` }))).join('')}</div>`, { flush: true, right: `<span class="count">${need.length}</span>` }) : '')
      + (d.partial ? `<div class="cn-note">${note('Some agents did not answer, so this list may miss a few of their connections.', 'warn', 'cau')}</div>` : '')
      + card('Every connection.', tbl, { flush: true, right: `<span class="ch-meta">${pool.length} of ${rows.length}</span>`, cls: 'ab-cxlist' });
  };
  const paint0 = paint; paint = () => { paint0(); wireCtl(el, { onSearch: q => { S.q = q; paint(); } }); remark(el); };
  paint();
  el.onclick = async e => {
    const sc = e.target.closest('[data-scope="cx"] [data-v]'); if (sc) { S.t = sc.dataset.v; history.replaceState(null, '', A.href('abilities', 'logins', T_URL[S.t])); paint(); return; }
    const si = e.target.closest('[data-signin]'); if (si) return signIn(A, si, d.rows.find(x => x.key === si.dataset.signin));
    const o = e.target.closest('[data-open]'); if (o) panel(A, o.dataset.open, async () => { await load({ fresh: 1 }).catch(() => {}); if (r.alive()) paint(); }, el);
  };
  el.onkeydown = e => { if (e.key === 'Enter' && e.target.matches('tr[data-open]')) e.target.click(); };
}

async function signIn(A, b, x) {
  if (!x) return;
  const j = await A.act(b, () => A.ui('/mcp/start-signin', { body: { agent: x.owner || 'default', name: x.id || x.name } }));
  if (j?.url) window.open(j.url, '_blank', 'noopener'); else if (j) A.toast('Sign in on the AI box’s screen. The agent never sees the password.');
}

async function panel(A, key, done, root) {
  const dr = drawerOf(A, { title: 'Connection.', body: skLines(6), mark: root && [root, 'data-open', key] });
  const body = dr.querySelector('.drawer-body'), foot = dr.querySelector('.drawer-foot');
  let x;
  try { x = await A.ui('/connections/detail', { q: { key } }); } catch (e) { body.innerHTML = A.fail('this connection', e); return; }
  const h = dr.querySelector('.drawer-head h3'); if (h) h.textContent = nameOf(x);
  const lv = x.levels === 'onoff' ? ['on', 'off'] : x.kind === 'google' ? ['read', 'edit', 'draft', 'full'] : ['read', 'draft', 'full'];
  const paint = () => {
    const may = x.may || {};
    // round 3: Shared with on every connection; Code on people's computers says what it really is, with its computers
    const code = x.kind === 'code', devs = x.code?.devices || [];
    const sharedWith = code ? 'Each person, on their own computer' : sharedWord(A, x.users, A.agents.length);
    body.innerHTML = `<div class="ab-form">${kv([['State', stTag(x)], ['Kind', KIND[x.type] || esc(x.type)], ['Belongs to', esc(x.owner ? A.agentName(x.owner) : x.ownerName || 'Nobody')], ['Shared with', esc(sharedWith)], x.account ? ['Account', esc(x.account)] : null, x.lastUsed ? ['Last used', esc(ago(x.lastUsed))] : null])}
      ${code ? `<h4 class="ch-sub">Computers.</h4>${devs.length ? `<div class="ch-rows">${devs.map(v => line('', esc(plainName(v.name || v.label || v.id || 'A computer')), esc(v.person || v.owner ? 'Used by ' + (v.person || v.owner) + '.' : ''))).join('')}</div>` : '<p class="ch-quiet">No computer is connected to Code yet. Each person connects apps inside Code on their own computer, and they show here.</p>'}
        <p class="ch-quiet">${x.code?.live?.connected ? 'Code Live is connected.' : 'Code Live is not connected.'}</p>` : ''}
      ${x.levels !== 'none' ? `<h4 class="ch-sub">Who can use it.</h4><div class="ch-rows">${(x.users || []).map(u => line(A.av(u.id, 24), esc(A.agentName(u.id)), '', may.level ? `<button class="btn ab-pick" type="button" data-lv="${esc(u.id)}" aria-haspopup="menu"><span>${esc(LV[u.level] || u.level)}</span>${icon('down', 'chev')}</button>` : esc(LV[u.level] || u.level))).join('') || '<p class="ch-quiet">No agent uses it yet.</p>'}</div>
        ${may.add ? `<div>${btn('Give It to an Agent', { kind: 'ghost', icon: 'plus', act: 'add' })}</div>` : ''}` : ''}
      ${x.what && !code ? `<p class="ch-quiet">${esc(dot(x.what))}</p>` : ''}
      ${(x.recent || []).length ? `<h4 class="ch-sub">Recent actions.</h4><div class="ch-rows">${x.recent.slice(0, 8).map(a => line(A.av(a.agent, 20), esc(dot(a.text)), esc(`${A.agentName(a.agent)}, ${ago(a.at)}.`))).join('')}</div>` : ''}</div>`;
    // the board's actions: Test, Edit, Pause or Resume, Reconnect, Disconnect; each only where the server has a way to do it
    const ca = x.caId || (String(x.key).startsWith('ca:') ? String(x.key).slice(3) : '');
    const oauth = x.kind === 'mcp' || x.auth === 'oauth';
    // Disconnect only where the server can (an app added by address, not one that lives in its own place): never a dead button
    const canDisc = A.isAdmin() && x.type === 'app' && x.kind === 'mcp' && !x.own;
    foot.innerHTML = `${canDisc ? btn('Disconnect', { kind: 'danger-ghost', act: 'disc' }) : ''}<span class="grow"></span>`
      + (x.type === 'skill' ? btn('Edit', { href: A.href('abilities', 'skills') }) : x.type === 'key' ? btn('Edit', { href: A.href('system', 'keys') }) : code ? btn('Open Code', { href: A.href('code') }) : '')
      + (ca && A.isAdmin() ? btn(x.status === 'paused' ? 'Resume' : 'Pause', { act: 'pause' }) : '')
      + (x.type !== 'skill' && !code ? btn('Test', { act: 'test' }) : '')
      + (x.status === 'signin' ? btn('Sign In', { kind: 'dark', act: 'signin' }) : oauth ? btn('Reconnect', { act: 'signin' }) : '');
  };
  paint();
  dr.onclick = async e => {
    const l = e.target.closest('[data-lv]');
    if (l) return A.popover(l, lv.map(k => ({ label: LV[k], run: async () => { if (await A.act(null, () => A.ui('/connections/level', { body: { key, agent: l.dataset.lv, level: k } }), 'Saved.') !== undefined) { x.users.find(u => u.id === l.dataset.lv).level = k; paint(); done(); } } })).concat(['-', { label: 'Take it away', danger: true, run: async () => { if (await A.act(null, () => A.ui('/connections/remove', { body: { key, agent: l.dataset.lv } }), 'Taken away.') !== undefined) { x.users = x.users.filter(u => u.id !== l.dataset.lv); paint(); done(); } } }]));
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'add') { const others = A.agents.filter(a => !(x.users || []).some(u => u.id === a)); if (!others.length) return A.toast('Every agent has it already.'); A.popover(b, others.map(a => ({ label: A.agentName(a), av: A.av(a, 18), run: async () => { if (await A.act(null, () => A.ui('/connections/add', { body: { key, agent: a } }), 'Given.') !== undefined) { x.users = [...(x.users || []), { id: a, level: lv[0] }]; paint(); done(); } } }))); }
    if (b.dataset.act === 'signin') signIn(A, b, x);
    if (b.dataset.act === 'test') {
      const ca = x.caId || (String(x.key).startsWith('ca:') ? String(x.key).slice(3) : '');
      const j = await A.act(b, async () => { if (ca && A.isAdmin()) await A.ui('/connected-accounts/check', { body: { id: ca } }); return A.ui('/connections/detail', { q: { key, fresh: 1 } }); });
      if (j) { x = j; paint(); A.toast(x.status === 'signin' ? 'It needs a new sign-in.' : x.status === 'off' ? 'It is off.' : 'Checked. It answers.', x.status === 'signin' ? 'neg' : undefined); }
    }
    if (b.dataset.act === 'pause') {
      const ca = x.caId || String(x.key).slice(3), on = x.status !== 'paused';
      if (await A.act(b, () => A.ui('/connected-accounts/pause', { body: { id: ca, on } }), on ? 'Paused. Agents cannot use it until you resume it.' : 'Resumed.') !== undefined) { x.status = on ? 'paused' : 'on'; paint(); done(); }
    }
    if (b.dataset.act === 'disc' && await A.confirm({ title: `Disconnect ${nameOf(x)}?`, body: 'Every agent loses it at once. Chats that used it keep their answers.', yes: 'Disconnect' })
      && await A.act(b, () => A.ui('/connections/disconnect', { body: { key } }), 'Disconnected.') !== undefined) { dr.querySelector('[data-close]')?.click(); done(); }
  };
}

// Added by people (admins): what each person added, and apps nobody may add
async function people(A) {
  const dr = drawerOf(A, { title: 'Added by people.', sub: 'Everyone may add apps, skills and plugins to the agents they own. Block an app or a host here.', body: skLines(5) });
  const body = dr.querySelector('.drawer-body');
  let d;
  const paint = () => {
    body.innerHTML = `<div class="ab-form"><div class="ch-form">${field({ name: 'block', label: 'Block an app or a host', placeholder: 'notion or example.com' })}<div>${btn('Block', { act: 'block' })}</div></div>
      ${d.blocked.length ? `<div class="ch-rows">${d.blocked.map(b => line(`<span class="icbox" data-tone="neg">${icon('lock')}</span>`, esc(b.value), esc(dot(b.note || 'Blocked')), tag('Blocked', 'neg') + btn('Unblock', { attrs: `data-unblock="${esc(b.value)}"` }))).join('')}</div>` : '<p class="ch-quiet">Nothing is blocked.</p>'}
      <h4 class="ch-sub">Added.</h4>${d.added.length ? `<div class="ch-rows">${d.added.slice(0, 100).map(x => line(logo(x.name, 24), esc(plainName(x.name)), esc([x.by?.name ? `By ${x.by.name}` : '', x.agentName ? `on ${x.agentName}` : ''].filter(Boolean).join(' ') + '.'))).join('')}</div>` : '<p class="ch-quiet">Nobody added anything yet.</p>'}</div>`;
  };
  try { d = await A.ui('/addons'); } catch (e) { body.innerHTML = A.fail('the list', e); return; }
  paint();
  dr.onclick = async e => {
    const u = e.target.closest('[data-unblock]');
    if (u) { const j = await A.act(u, () => A.ui('/addons/block', { method: 'DELETE', q: { value: u.dataset.unblock } }), 'Unblocked.'); if (j) { d.blocked = j.blocked; paint(); } return; }
    const b = e.target.closest('[data-act="block"]'); if (!b) return;
    const v = body.querySelector('[name="block"]').value.trim(); if (!v) return A.toast('Type an app name or a host.', 'neg');
    const j = await A.act(b, () => A.ui('/addons/block', { body: { value: v } }), 'Blocked.'); if (j) { d.blocked = j.blocked; paint(); }
  };
}

// ---------------------------------------------------------------- add a connection
const KINDS = [
  ['catalog', 'link', 'An app from the catalog.', 'Apps that connect in two clicks.'], ['address', 'link', 'An app by its address.', 'A web address or a command on the box.'],
  ['google', 'mail', 'A Google account.', 'Gmail, Drive, Sheets and Calendar.'], ['slack', 'slack', 'Slack.', 'Read and post in your workspace.'],
  ['microsoft', 'globe', 'Microsoft.', 'Outlook, OneDrive and Teams.'], ['login', 'key', 'A login it uses as you.', 'Sites with no app, like Shopee.'],
  ['skill', 'sparkle', 'A skill.', 'Instructions from the catalog or GitHub.'], ['plugin', 'bolt', 'A plugin.', 'Adds tools and pages to aqeelOS.'], ['key', 'lock', 'A key.', 'An API key for a service.']];

async function addPage(A, r, el) {
  A.crumb('Add');
  let agent = abAgent(A);
  const pick = agentPick(A, agent, a => { abAgent(A, a); addPage(A, r, el); });
  A.bar('');
  const kind = r.arg[1] || 'address';
  const go = k => ({ catalog: A.href('abilities', 'mcp'), skill: A.href('abilities', 'skills', 'find'), plugin: A.href('abilities', 'plugins', 'browse'), key: A.href('system', 'keys') })[k] || A.href('abilities', 'logins', 'add', k);
  el.innerHTML = head(esc(`Pick what ${A.agentName(agent)} should connect to.`), 'Each kind asks only for what it needs. The connection belongs to the agent, and you choose which agents may use it.')
    + ctl(pick.html) + `<div class="cn-add"><section class="card cn-kinds"><div class="card-head"><h3>What do you want to connect?</h3></div>${KINDS.map(([k, ic, t, s]) => `<a class="cn-kind" href="${go(k)}"${k === kind ? ' aria-current="page"' : ''}>${['google', 'slack', 'microsoft'].includes(k) ? brandLogo(k, 32) : `<span class="icbox">${icon(ic)}</span>`}<span class="two ab-grow"><span>${t}</span><small>${s}</small></span>${icon('right', 'chev')}</a>`).join('')}</section>
      <div class="stack" id="cx-form">${`<div class="card">${skLines(5)}</div>`}</div></div>`;
  const box = el.querySelector('#cx-form');
  wireCtl(el, { pick });
  if (kind === 'address') return byAddress(A, box, agent);
  if (kind === 'login') return loginForm(A, box, agent);
  if (['google', 'slack', 'microsoft'].includes(kind)) return accountKind(A, box, agent, kind);
}

function byAddress(A, box, agent) {
  let how = 'url';
  const paint = () => {
    box.innerHTML = card(null, `<div class="ab-form">${seg('how', [['url', 'Web address'], ['cmd', 'Command']], how, 'How it runs')}
      ${how === 'url' ? field({ name: 'url', label: 'Address', placeholder: 'https://mcp.example.com/sse' }) : field({ name: 'cmd', label: 'Command', placeholder: 'npx -y @notionhq/notion-mcp-server', hint: 'It runs on the AI box.' })}
      ${field({ name: 'name', label: 'Name', placeholder: 'elkiya-crm', hint: 'Letters, numbers, dashes and underscores.' })}
      ${how === 'url' ? field({ name: 'token', label: 'Sign-in header', type: 'password', placeholder: 'Bearer ...', hint: 'Only if the app asks for one. It is kept in Keys and secrets.' }) : ''}
      <p class="ch-check" hidden></p></div>`, { foot: `<span class="grow"></span>${btn('Test', { act: 'test' })}${btn('Connect', { kind: 'dark', act: 'go' })}` });
  };
  paint();
  box.onclick = async e => {
    const v = e.target.closest('[data-seg="how"] [data-v]'); if (v) { how = v.dataset.v; paint(); return; }
    const b = e.target.closest('[data-act="go"],[data-act="test"]'); if (!b) return;
    const val = n => box.querySelector(`[name="${n}"]`)?.value.trim() || '';
    const bad = (n, m) => { const f = box.querySelector(`[name="${n}"]`).closest('.field'); f.classList.add('bad'); f.querySelector('.field-msg').textContent = m; };
    box.querySelectorAll('.field').forEach(f => f.classList.remove('bad'));
    const name = val('name');
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name)) return bad('name', 'Use letters, numbers, dashes and underscores, up to 64.');
    if (how === 'url' && !/^https?:\/\//i.test(val('url'))) return bad('url', 'Start with https://.');
    if (how === 'url' && /docs\.google\.com|drive\.google\.com/i.test(val('url'))) return bad('url', 'That is a Google document, not an app. Connect a Google account instead.');
    if (how === 'cmd' && !val('cmd')) return bad('cmd', 'Type the command that starts the app.');
    const parts = val('cmd').split(/\s+/);
    const body = how === 'url' ? { name, url: val('url'), ...(val('token') ? { auth: 'header', bearer_token: val('token').replace(/^Bearer\s+/i, '') } : {}) } : { name, command: parts[0], args: parts.slice(1) };
    if (b.dataset.act === 'test') {
      // Test adds the app for a moment, asks it for its tools, then takes it away again: nothing stays until Connect
      const ck = box.querySelector('.ch-check'), path = '/mcp/servers/' + encodeURIComponent(name);
      const j = await A.act(b, async () => { await A.h('/mcp/servers', agent, { method: 'POST', body }); try { return await A.h(path + '/test', agent, { method: 'POST', body: {} }); } finally { await A.h(path, agent, { method: 'DELETE' }).catch(() => {}); } });
      if (j) { const n = (j.tools || []).length; ck.hidden = false; ck.dataset.tone = j.ok === false ? 'neg' : 'pos'; ck.innerHTML = icon(j.ok === false ? 'warn' : 'check') + `<span>${esc(j.ok === false ? dot(j.error || 'It did not answer') : `It answers with ${plural(n, 'tool')}.`)}</span>`; }
      return;
    }
    if (await A.act(b, () => A.h('/mcp/servers', agent, { method: 'POST', body }), `${name} connected.`) !== undefined) A.go(A.href('abilities', 'logins'));
  };
}

function loginForm(A, box, agent) {
  box.innerHTML = card(null, `<div class="ab-form">${field({ name: 'label', label: 'Site', placeholder: 'seller.shopee.co.id' })}
    ${pickField({ name: 'agent', label: 'Which agent', value: agent, options: A.agents.map(a => [a, A.agentName(a)]) })}
    ${field({ name: 'where', label: 'Where the sign-in is kept on the AI box', placeholder: '~/workspaces/sales/shopee-login.json', hint: 'The agent that made it can tell you. It never sees the password.' })}
    ${field({ name: 'note', label: 'What it is for', placeholder: 'Orders and chats with buyers' })}</div>`, { foot: `${btn('Open the Screen', { href: A.href('box', 'console') })}<span class="grow"></span>${btn('Add Login', { kind: 'dark', act: 'go' })}` });
  wireSelects(A, box, { agent: A.agents.map(a => [a, A.agentName(a)]) });
  box.onclick = async e => {
    const b = e.target.closest('[data-act="go"]'); if (!b) return;
    const v = n => box.querySelector(`[name="${n}"]`).value.trim();
    if (!v('label')) return A.toast('Type the site first.', 'neg');
    if (await A.act(b, () => A.ui('/connected-accounts/add', { body: { agent: selVal(box, 'agent'), kind: 'other', label: v('label'), where: v('where'), note: v('note'), can: ['read'] } }), 'Login added.') !== undefined) A.go(A.href('abilities', 'logins'));
  };
}

// Google, Microsoft and Slack: the install's app once (admins), then accounts per agent, signed in on the provider's page
async function accountKind(A, box, agent, kind) {
  const NAME = { google: 'Google', microsoft: 'Microsoft', slack: 'Slack' }[kind];
  let s;
  const load = async () => { s = await A.ui(`/${kind}/state`); };
  const paint = () => {
    if (!s.client) {
      box.innerHTML = card(esc(`Set up ${NAME} once.`), s.canSetUp === false ? `<p class="ch-quiet">An admin sets up ${NAME} for this aqeelOS once. Ask one, then connect your account here.</p>`
        : `<div class="ab-form">${kind === 'google' ? field({ name: 'json', label: 'Google client file', type: 'textarea', rows: 6, placeholder: '{"web": {"client_id": ...}}', hint: 'From Google Cloud, APIs and services, Credentials. Paste the whole file.' })
          : `${kind === 'slack' && s.createUrl ? `<div>${btn('Make the Slack App', { href: s.createUrl, blank: 1, icon: 'external' })}</div>` : ''}${field({ name: 'id', label: 'Client ID' })}${field({ name: 'sec', label: 'Client secret', type: 'password' })}${kind === 'microsoft' ? field({ name: 'ten', label: 'Tenant', placeholder: 'common' }) : ''}`}</div>`,
        { right: tag('Step 1 of 2', 'blue'), foot: s.canSetUp === false ? '' : `<span class="grow"></span>${btn('Save', { kind: 'dark', act: 'client' })}` });
      return;
    }
    const acc = kind === 'slack' ? (s.agents || []).filter(a => a.slack?.has).map(a => ({ agent: a.id, name: a.slack.name, email: a.slack.signedIn ? 'Signed in' : 'Not signed in yet', bad: !a.slack.signedIn })) : (s.accounts || []);
    // board Add a connection: each account with who may use it, Working or Reconnect, then Connect Another
    const users = a => { const l = a.users || a.agents || (a.agent ? [a.agent] : []); return l.length ? l.map(x => A.agentName(x.id || x)).join(', ') : 'Nobody yet'; };
    box.innerHTML = `<p class="cn-cap">${esc(`${kind === 'google' ? 'A Google account' : NAME}, with who may use it.`)}</p>` + card(null, acc.length ? `<div class="ch-rows">${acc.map(a => line('', esc(a.email || a.name || NAME), esc(users(a)),
      a.bad ? btn(kind === 'slack' ? 'Sign In' : 'Reconnect', { attrs: `data-conn="${esc(a.agent)}" data-n="${esc(a.name || '')}"` }) : tag('Working', 'pos'))).join('')}</div>`
      : `<div class="card-body">${empty(`No ${NAME} account yet.`, `Connect one and ${A.agentName(agent)} can use it.`, 'link')}</div>`,
    { flush: true, foot: `<button class="txtbtn" type="button" data-conn="${esc(agent)}" data-n="">${icon('plus')}<span>${esc(acc.length ? `Connect Another ${NAME} Account` : `Connect a ${NAME} Account`)}</span></button>` });
  };
  try { await load(); } catch (e) { box.innerHTML = card(null, A.fail(`the ${NAME} settings`, e)); return; }
  paint();
  box.onclick = async e => {
    const c = e.target.closest('[data-conn]');
    if (c) { const w = window.open('about:blank', '_blank'); const j = await A.act(c, () => A.ui(`/${kind}/connect`, { body: { agent: c.dataset.conn, name: c.dataset.n || undefined, reconnect: !!c.dataset.n } })); if (j?.url && w) { w.opener = null; w.location.href = j.url; A.toast(`Finish on ${NAME}’s page, then come back.`); } else w?.close(); return; }
    const k = e.target.closest('[data-check]');
    if (k) { const j = await A.act(k, () => A.ui(`/${kind}/check`, { body: { agent: k.dataset.check, name: k.dataset.n } })); if (j) A.toast(j.ok === false ? dot(j.error || j.why || 'It does not answer') : 'It works.', j.ok === false ? 'neg' : ''); return; }
    const b = e.target.closest('[data-act="client"]'); if (!b) return;
    const v = n => box.querySelector(`[name="${n}"]`)?.value.trim() || '';
    const body = kind === 'google' ? { json: v('json') } : { client_id: v('id'), client_secret: v('sec'), ...(kind === 'microsoft' ? { tenant: v('ten') } : {}) };
    if (await A.act(b, () => A.ui(`/${kind}/client`, { body }), 'Saved.') !== undefined) { await load().catch(() => {}); paint(); }
  };
}
