// Abilities › Connections (boards apps10_aqeelos_abilities_connections, _addconn, _phone): everything an agent can
// reach in one list: apps, logins it uses as you, skills, plugins and keys. Addresses: #/abilities/logins, .../add.
// Data (old front end connections.js, google-connect.js, slack-connect.js, microsoft-connect.js, addons.js):
// GET /ui/connections (?check=1), /ui/connections/detail?key=, /ui/google/state, /ui/slack/state, /ui/microsoft/state,
// /ui/addons. Changes: POST /ui/connections/{level,add,remove,owner,disconnect}, /ui/mcp/start-signin,
// /ui/{google,microsoft}/{connect,check} and DELETE .../account, POST /ui/slack/connect, POST /ui/connected-accounts/add,
// /hapi/mcp/servers, POST|DELETE /ui/addons/block.
import { brandLogo } from '../cues.js';
import { pic as picFor, topicPic, topicSvg } from '../pictures.js';
import { icon } from '../icons.js';
import { esc, plural, wordsLow, words, ago, alone } from '../fmt.js';
import { head, card, btn, tag, empty, note, skHead, skLines, table, scopes, seg, kv, field, tryAgain } from '../ui.js';
import { bar, dot } from './lib.js';
import { keyFix, fixBtn, causeOf, onDay, low } from './needs.js';
import { keyOf, keyName } from './key-panel.js';
import { nice } from './keys.js';
import { ASKABLE, askFor, othersCard, ownerMenu, shareOf, shareSay, shareItems, canHtml, setCan, editApp, unusedKeys, purpose } from './logins-more.js';
import { duplicate, renameId, nameIt, nameable } from './abilities-share.js';
import { isTebar, tebarHook } from './tebar-hook.js';
import { signInAt, googleForm } from './logins-signin.js';
import { appLogo, line, pickField, wireSelects, selVal, abAgent, agentPick, wireCopy, drawerOf, remark, ctl, ctlSearch, wireCtl, plainName, friendly, sharedWord, copyRow, guide, said, wideBar, startSignIn, explain, labelOf } from './abilities-kit.js';

const TYPES = [['need', 'Needs you'], ['all', 'All'], ['app', 'Apps'], ['account', 'Logins'], ['skill', 'Skills'], ['plugin', 'Plugins'], ['key', 'Keys']];
// round 8: the plain icon a connection shows when its app has no logo of its own
const KIND = { app: 'App', account: 'Login', skill: 'Skill', plugin: 'Plugin', key: 'Key' };
const LV = { read: 'Read only', edit: 'Can edit', draft: 'Ask first', full: 'Can use', on: 'On', off: 'Off' };
// round 4: Google showed "Rejected by Google" with a green Saved tag while the headline said none needs you. A connection whose
// own words say the service refused it is not working, and it needs a person.
export const refused = r => /\b(rejected|revoked|expired|invalid|unauthori[sz]ed|refused)\b/i.test([r.why, r.what, r.error, r.state].filter(Boolean).join(' '));
const needs = r => !r.busy && (r.registered === false || r.status === 'signin' || refused(r));
// Google and the rest say "expired" in the key check's own words (GET /ui/keys/identity, admins); without them it is "Not working"
const expired = (r, id) => /expired/i.test([r.why, r.what, r.error, id?.detail].filter(Boolean).join(' '));
const stTag = (r, id) => r.status === 'signin' ? tag('Needs sign-in', 'cau') : refused(r) ? tag(expired(r, id) ? 'Expired' : 'Not working', 'neg') : r.status === 'paused' ? tag('Paused', 'grey') : r.status === 'off' ? tag('Off', 'grey') : r.registered === false ? tag('Not approved', 'cau') : r.type === 'key' ? tag('Saved', 'pos') : r.type === 'skill' || r.type === 'plugin' ? tag('On', 'pos') : tag('Working', 'pos');
const envOf = r => String(r.id || '').split('@')[0];
// a key is called by its service, "Google Sheets", or by the name a person gave it; a slug is written for people
const nameOf = r => r.type === 'key' ? (r.labelled || !/^[A-Z][A-Z0-9_]*$/.test(envOf(r)) ? plainName(r.name) : nice(envOf(r)).replace(/ key$/, '')) : r.type === 'skill' || r.type === 'plugin' ? (r.labelled ? r.name : friendly(r.id || r.name)) : plainName(r.name);
// what it is, in one line; for a refused key who refused it
const sayOf = r => { if (r.type === 'key' && /refused this key/.test(r.why || '')) return r.why; const m = r.type === 'key' && /^Rejected by ([^·]+?)\s*(?:·|$)/.exec(r.what || ''); return m ? `${m[1]} refused this key` : alone(plainName(r.what || r.service || '')); };
// its own logo; else what it is about, so a list of skills is not one icon repeated (pictures.js)
const picOf = r => (r.type === 'app' && r.kind !== 'code' ? appLogo([r.service, nameOf(r)], 28) : r.kind === 'code' ? topicPic('monitor', 28) : picFor([r.type === 'skill' || r.type === 'plugin' ? r.id : r.service, nameOf(r)], r.what || '', 28, r.type === 'key' ? 'key-round' : 'puzzle'));
const maySign = (A, r) => A.isAdmin() || !!r.may?.level;
// it signed in before and that ended, or nobody ever signed in
const signWord = r => (r.why || r.lastUsed || (r.users || []).some(u => u.signed !== false) ? 'Sign In Again' : 'Sign In');
const S = { t: 'all', q: '' };
// the address picks the chip: #/abilities/logins opens on Logins (audit round 2), #/abilities/logins/<kind> on that kind
const URL_T = { all: 'all', apps: 'app', logins: 'account', skills: 'skill', plugins: 'plugin', keys: 'key', need: 'need' };
const T_URL = Object.fromEntries(Object.entries(URL_T).map(([k, v]) => [v, k]));

const ABOUT = 'Everything an agent can reach: apps, logins it uses as you, skills, plugins and keys.';
const list3 = l => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);
// "All six agents use it.", "Donna and Ads Bot use it."
const whoUses = (A, users, total) => { const u = (users || []).filter(y => y.level !== 'off'), n = u.length; return !n ? 'No agent uses it now' : n === 1 ? `${A.agentName(u[0].id)} uses it` : n === total ? `All ${wordsLow(n)} agents use it` : n < 4 ? `${list3(u.map(y => A.agentName(y.id)))} use it` : `${words(n)} agents use it`; };

export async function render(A, r, el) {
  await A.css('abilities'); await A.css('channels');
  if (r.arg[0] === 'add') return addPage(A, r, el);
  const path = [A.href('abilities', 'logins', 'add')];
  let d, ids = [], stopped = [], paint = () => {};
  const load = async q => {
    d = await A.ui('/connections', { q });
    // "An app at mcp.example.com" says where, not what: the plain line aqeelOS wrote for it says what it does
    const bare = (d.rows || []).filter(x => x.kind === 'mcp' && /^An app at /.test(x.what || ''));
    await explain(A, 'mcp', bare.map(x => ({ id: x.id, name: x.name, desc: x.what }))); for (const x of bare) x.what = labelOf('mcp', x.id)?.description || x.what;
    // admins: which key it is, whether it expired, and the schedules that stopped because of it
    ids = A.isAdmin() && (d.rows || []).some(x => x.type === 'key') ? await A.ui('/keys/identity').then(j => j.items || [], () => []) : [];
    // a key a person named keeps their words, so the row alone does not say the service refused it
    for (const x of d.rows || []) { const i = idOf(x); if (i?.status === 'rejected' && !refused(x)) x.why = `${i.service || 'The service'} refused this key`; }
  };
  const idOf = x => (x.type === 'key' ? ids.find(i => i.id === x.id) : null);
  const drawBar = (state = '') => {
    const be = bar(A, { buttons: (A.isAdmin() ? btn('Added by People', { icon: 'users', act: 'people', attrs: 'data-wide' }) : '') + btn('Check Again', { icon: 'refresh', act: 'check', attrs: 'data-wide' })
      + (state === 'empty' ? '' : btn('Add', { kind: state ? '' : 'dark', icon: 'plus', href: path[0], attrs: 'data-main data-keep-ph aria-label="Add a Connection"' })) });
    wideBar();
    be.querySelector('[data-act="check"]').onclick = async e => { if (await A.act(e.currentTarget, () => load({ check: 1 }), 'Checked') !== undefined && r.alive()) paint(); };
    be.querySelector('[data-act="people"]')?.addEventListener('click', () => people(A));
  };
  drawBar('load'); // plain until it is known that nothing needs a repair
  el.innerHTML = skHead() + `<div class="card">${skLines(3)}</div><div class="card">${skLines(8)}</div>`;
  S.t = URL_T[r.arg[0]] || 'account';
  if (r.arg[0] === 'open') S.t = 'all';
  paint = () => {
    const rows = d.rows || [], need = rows.filter(needs), cnt = k => k === 'all' ? rows.length : k === 'need' ? need.length : rows.filter(x => x.type === k).length, total = (d.agents || A.agents).length;
    drawBar(!rows.length ? 'empty' : need.length ? 'need' : '');
    const part = d.partial === true || d.partial?.length ? `<div class="cn-note">${note('Some agents did not answer, so this list may miss a few of their connections', 'warn', 'cau')}</div>` : '';
    if (!rows.length) { el.innerHTML = head('No connections yet', '', `${ABOUT} Open one to choose which agents may use it and how much.`) + part + said('Add an app, a login or a key to start', btn('Add a Connection', { kind: 'dark', icon: 'plus', href: path[0] })); el.append(more); return; }
    // a chip with nothing in it is not shown, so the page never opens on one
    if (S.t !== 'all' && !cnt(S.t)) S.t = 'all';
    const pool = (S.t === 'all' ? rows : S.t === 'need' ? need : rows.filter(x => x.type === S.t)).filter(x => !S.q || [nameOf(x), x.name, x.service, x.what, x.ownerName, A.agentName(x.owner)].join(' ').toLowerCase().includes(S.q));
    // round 4: the table said Nobody for Code on people's computers while the drawer said Each person; one wording for both
    const shared = x => x.kind === 'code' ? 'Each person, on their own computer' : sharedWord(A, x.users, total);
    const title = need.length ? `${plural(need.length, 'connection')} ${need.length === 1 ? 'needs' : 'need'} you` : plural(rows.length, 'connection');
    const tbl = pool.length ? table([{ l: 'Connection' }, { l: 'Kind', mid: 1 }, { l: 'Belongs to', mid: 1 }, { l: 'Shared with', mid: 1 }, { l: 'State', end: 1 }],
      pool.map(x => ({ a: `data-open="${esc(x.key)}" tabindex="0"`, cls: 'click', c: [`<span class="who">${picOf(x)}<span class="two"><span>${esc(nameOf(x))}</span><small>${esc(sayOf(x).replace(/\.$/, ''))}</small></span></span>`, KIND[x.type] || esc(x.type), esc(x.owner ? A.agentName(x.owner) : x.ownerName || 'Nobody'), esc(shared(x)), stTag(x, idOf(x))] })))
      : `<div class="card-body">${empty(`Nothing matches ${esc(S.q)}`, 'Try fewer letters', 'link')}</div>`;
    el.innerHTML = head(esc(title), need.length ? '' : rows.length === 1 ? 'It works' : 'None needs you', `${ABOUT} Open one to choose which agents may use it and how much.`)
      + (need.length ? needRows(A, need, { idOf, stopped, total }) : '')
      + ctl(ctlSearch('Find a connection', S.q), scopes('cx', TYPES.filter(([k]) => k === 'all' || cnt(k)).map(([k, l]) => [k, l, cnt(k)]), S.t))
      + part + card('Every connection', tbl, { flush: true, right: `<span class="ch-meta">${pool.length} of ${rows.length}</span>`, cls: 'ab-cxlist' });
    el.append(more);
  };
  // under the list, read after it is drawn: for a member what other agents have, for an admin the keys nothing uses
  const more = document.createElement('div'); more.className = 'cn-more';
  const paint0 = paint; paint = () => { paint0(); wireCtl(el, { onSearch: q => { S.q = q; paint(); } }); remark(el); };
  try { await load(); } catch (e) {
    if (!r.alive()) return;
    drawBar('fail'); el.innerHTML = head('The connections did not load', '', ABOUT) + said(`${esc(/^(internal )?server error\.?$/i.test(e.message || '') ? 'The server had an error.' : dot(e.message || 'The server did not answer'))} Check the connection, then try again.`, tryAgain());
    return;
  }
  if (!r.alive()) return;
  paint();
  // the schedules a refused key stopped, from the agents' own problems (GET /ui/health/agents); the page does not wait for them
  if (ids.some(i => i.status === 'rejected')) A.ui('/health/agents').then(h => {
    stopped = (h.agents || []).flatMap(a => (a.problems || []).filter(p => p.kind === 'schedule' && p.job && causeOf(p.job.error) === 'key').map(p => ({ agent: a.id || a.agent, ...p.job, key: keyOf(ids, a.id || a.agent, p.job.error)?.id }))).filter(j => j.key);
    if (stopped.length && r.alive()) paint();
  }).catch(() => {});
  const openRow = key => panel(A, key, async () => { await load({ fresh: 1 }).catch(() => {}); if (r.alive()) paint(); }, el, idOf);
  othersCard(A, r, more); unusedKeys(A, r, more, k => { const x = (d.rows || []).find(y => y.kind === 'mcp' && y.id === k.server); if (x) openRow(x.key); else A.toast('That app is not here any more', 'neg'); });
  // #/abilities/logins/open/<id>: buttons on other pages open that connection's panel at once (its key, its id or its name)
  if (r.arg[0] === 'open') {
    const id = r.arg.slice(1).join('/'), low1 = id.toLowerCase(), x = !id ? (d.rows || []).find(needs) : d.rows.find(y => y.key === id) || d.rows.find(y => [y.id, envOf(y), y.caId].includes(id)) || d.rows.find(y => [y.name, y.service, nameOf(y)].some(n => String(n || '').toLowerCase() === low1));
    if (x) openRow(x.key); else { tidy(A); if (id) A.toast('That connection is not here any more', 'neg'); }
  }
  el.onclick = async e => {
    const sc = e.target.closest('[data-scope="cx"] [data-v]'); if (sc) { S.t = sc.dataset.v; history.replaceState(null, '', A.href('abilities', 'logins', T_URL[S.t])); paint(); return; }
    const si = e.target.closest('[data-signin]'); if (si) return signIn(A, si, d.rows.find(x => x.key === si.dataset.signin), async () => { await load({ check: 1 }).catch(() => {}); if (r.alive()) paint(); });
    const ap = e.target.closest('[data-approve]'); if (ap) return approve(A, ap, d.rows.find(x => x.key === ap.dataset.approve), async () => { await load({ fresh: 1 }).catch(() => {}); if (r.alive()) paint(); });
    const o = e.target.closest('[data-open]'); if (o) openRow(o.dataset.open);
  };
  el.onkeydown = e => { if (e.key === 'Enter' && e.target.matches('tr[data-open]')) e.target.click(); };
}
const tidy = A => { if (/\/logins\/open(\/|$)/.test(location.hash)) history.replaceState(null, '', A.href('abilities', 'logins', 'all')); };

// what needs a person: the reason, who it stops, and the button that repairs it. The first repair is the page's dark button.
function needRows(A, need, { idOf, stopped, total }) {
  let dark = true; const one = () => { const k = dark ? 'dark' : ''; dark = false; return k; };
  const row = (pic, title, text, acts) => `<div class="r">${pic}<span class="two"><span>${esc(title)}</span>${text ? `<small>${esc(text)}</small>` : ''}</span>${acts ? `<span class="nd-acts">${acts}</span>` : ''}</div>`;
  const warn = `<span class="nd-ic" data-tone="neg">${icon('warn')}</span>`;
  return card('Needs you', `<div class="rows">${need.map(x => {
    const look = (kind, label = 'Look at It') => btn(label, { kind, attrs: `data-open="${esc(x.key)}"` });
    if (x.status === 'signin') return row(picOf(x), `${nameOf(x)} needs a ${signWord(x) === 'Sign In' ? '' : 'new '}sign-in`, alone(plainName(x.why || x.what || '')), signBtn(A, x, one) || look());
    if (x.type === 'key') {
      const id = idOf(x), who = (x.users || []).filter(u => u.level !== 'off'), jobs = stopped.filter(j => j.key === x.id), nm = id ? keyName(id) : keyName({ name: envOf(x) });
      const say = dot(whoUses(A, who, total)) + (jobs.length === 1 ? ` The ${low(plainName(jobs[0].name).replace(/^\s*\[[^\]]*\]\s*/, '')).replace(/\.$/, '')} stopped ${onDay(jobs[0].at) || 'last time'} because of it.` : jobs.length ? ` ${words(jobs.length)} schedules stopped because of it.` : '');
      const can = A.isAdmin() && A.can('system/keys') && who.length, f = can && keyFix(A, jobs[0]?.agent || who[0].id, id?.detail || 'The service refused the key', jobs.length === 1 ? jobs[0].id : '');
      return row(warn, `The ${nm} ${expired(x, id) ? 'has expired' : 'is not working'}`, alone(say + (A.isAdmin() ? '' : ' An admin can replace it.')), f ? fixBtn({ ...f, attrs: `${f.attrs} data-key="${esc(envOf(x))}"` }, one()) : look());
    }
    if (refused(x)) return row(warn, `${nameOf(x)} is not working`, alone(plainName(x.why || x.what || '')), signBtn(A, x, one) || look());
    // 23 Dec 2026: the drawing said "No agent can use it until you approve it.", but the server lets the agent use a login it
    // made by itself while it asks (connected-accounts.mjs askAbout); the row says what is true
    return row(picOf(x), `${nameOf(x)} waits for your OK`, `${dot(plainName(x.why || x.what || ''))} It can already be used. ${mayApprove(A, x) ? 'Approve it if you meant it.' : A.isAdmin() ? 'Look at what it may do.' : 'An admin can approve it.'}`.trim(), look('ghost') + (mayApprove(A, x) ? btn('Approve', { attrs: `data-approve="${esc(x.key)}"` }) : ''));
  }).join('')}</div>`, { flush: true, right: `<span class="count">${need.length}</span>`, cls: 'nd-card cn-need' });
}
// the server keeps approving to admins (POST /ui/connected-accounts/approve), and only a login it found by itself waits
const mayApprove = (A, x) => A.isAdmin() && x.registered === false && !!x.caId;
async function approve(A, b, x, done) {
  if (x && await A.act(b, () => A.ui('/connected-accounts/approve', { body: { id: x.caId } }), `${nameOf(x)} is approved`) !== undefined) return done();
}

// the way in differs per kind: a Google account on its own page, an app on its own sign-in page
function signBtn(A, x, one = () => 'dark') {
  if (!maySign(A, x)) return '';
  if (x.kind === 'google') return btn(signWord(x), { kind: one(), href: A.href('abilities', 'logins', 'add', 'google') });
  return btn(signWord(x), { kind: one(), attrs: `data-signin="${esc(x.key)}"` });
}
async function signIn(A, b, x, done) {
  if (!x) return;
  if (x.kind !== 'mcp' && x.auth !== 'oauth') return A.toast('Sign in on the AI box’s screen. The agent never sees the password.');
  return startSignIn(A, b, { agent: x.owner || 'default', name: x.id || x.name, label: nameOf(x) }, done);
}

// what one computer reports from Code: its GitHub sign-ins and the apps connected there
export const codeSay = v => (v.report ? `GitHub: ${(v.report.github || []).map(g => g.user).join(', ') || 'not signed in'}. Apps: ${(v.report.mcp || []).join(', ') || 'none'}` : '');
async function panel(A, key, done, root, idOf = () => null) {
  const dr = drawerOf(A, { title: 'Connection', body: skLines(6), mark: root && [root, 'data-open', key], onClose: () => tidy(A) });
  const body = dr.querySelector('.drawer-body'), foot = dr.querySelector('.drawer-foot');
  // for an admin a login also has what it may do and who may share it; both are read with it, so nothing moves afterwards
  let x, can = null, res = null; const caId = A.isAdmin() && String(key).startsWith('ca:') ? String(key).slice(3) : '';
  try { [x, can, res] = await Promise.all([A.ui('/connections/detail', { q: { key } }), caId ? A.ui('/connected-accounts').then(j => (j.items || []).find(y => y.id === caId) || null, () => null) : null, caId ? shareOf(A, caId) : null]); } catch (e) { body.innerHTML = A.fail('this connection', e); return; }
  const h = dr.querySelector('.drawer-head h3'), hp = dr.querySelector('.drawer-head p'); if (h) h.textContent = alone(nameOf(x));
  if (hp) { hp.textContent = x.type === 'key' ? 'A key or token, kept hidden on the AI box' : alone(plainName(x.what || '')); hp.hidden = !hp.textContent; }
  const lv = x.levels === 'onoff' ? ['on', 'off'] : x.kind === 'google' ? ['read', 'edit', 'draft', 'full'] : ['read', 'draft', 'full'];
  // the state, and under it the reason in small words
  const stateSay = y => { const why = refused(y) && y.type === 'key' ? sayOf(y) : needs(y) ? alone(plainName(y.why || '')) : ''; return `<span class="ab-state">${stTag(y, idOf(y))}${why ? `<small>${esc(why)}</small>` : ''}</span>`; };
  // someone who cannot give it themselves may ask an admin for it, for another agent of theirs
  const lacks = () => A.agents.filter(a => !(x.users || []).some(u => u.id === a)), mayAsk = () => !A.isAdmin() && !x.may?.add && !x.own && ASKABLE.includes(x.kind) && lacks().length > 0;
  const base = () => A.ui('/connections/detail', { q: { key, fresh: 1 } }).then(y => { x = y; }, () => {}).then(() => { paint(); done(); });
  let acts = [];
  const more = () => foot.querySelector('[data-act="more"], [data-act="only"]');
  const pause = async () => {
    const on = x.status !== 'paused';
    if (await A.act(more(), () => A.ui('/connected-accounts/pause', { body: { id: x.caId || caId, on } }), on ? 'Paused. Agents cannot use it until you resume it.' : 'Resumed') !== undefined) { x.status = on ? 'paused' : 'connected'; paint(); done(); }
  };
  const ads = async on => { if (await A.act(more(), () => A.ui(`/screens/${encodeURIComponent(x.id)}/adspower/${on ? 'start' : 'stop'}`, { body: {} }), on ? 'AdsPower is starting' : 'AdsPower is stopping') !== undefined) base(); };
  const disconnect = async () => {
    const ca = x.caId || caId, out = ca && (x.kind === 'google' || x.service === 'Slack'), who = (x.users || []).map(u => A.agentName(u.id));
    if (!await A.confirm({ title: `Disconnect ${nameOf(x)}?`, body: `${who.length > 1 ? 'Every agent loses it' : (who[0] || 'The agent') + ' loses it'} at once. ${out ? `aqeelOS signs out at ${x.service} and deletes the saved sign-in. ` : ''}To use it again, someone has to connect it again.`, yes: 'Disconnect' })) return;
    const j = await A.act(more(), () => (ca ? A.ui('/connected-accounts/disconnect', { body: { id: ca } }) : A.ui('/connections/disconnect', { body: { key } })));
    if (j === undefined) return;
    A.toast(j.revoked === false ? `Disconnected here. ${x.service} could not be told` : 'Disconnected'); A.closeDrawer(); done();
  };
  const paint = () => {
    const may = x.may || {};
    // round 3: Shared with on every connection; Code on people's computers says what it really is, with its computers
    const code = x.kind === 'code', devs = x.code?.devices || [];
    const sharedWith = code ? 'Each person, on their own computer' : sharedWord(A, x.users, A.agents.length);
    body.innerHTML = `<div class="ab-form cn-panel">${kv([['State', stateSay(x)], ['Kind', KIND[x.type] || esc(x.type)], ['Belongs to', may.owner && !x.ownerFixed && A.agents.length > 1 ? `<button class="btn btn-sm ab-pick" type="button" data-act="owner" aria-haspopup="menu"><span>${esc(x.owner ? A.agentName(x.owner) : 'Nobody')}</span>${icon('down', 'chev')}</button>` : esc(x.owner ? A.agentName(x.owner) : x.ownerName || 'Nobody')], ['Shared with', esc(sharedWith)], x.account ? ['Account', esc(x.account)] : null, x.lastUsed ? ['Last used', esc(ago(x.lastUsed))] : null, x.note ? ['Note', esc(plainName(x.note))] : null])}
      ${code ? `<h4 class="ch-sub">Computers</h4>${devs.length ? `<div class="ch-rows">${devs.map(v => line('', esc(plainName(v.name || v.label || v.id || 'A computer')), esc([v.person || v.owner ? 'Used by ' + (v.person || v.owner) : '', codeSay(v)].filter(Boolean).join('. ')))).join('')}</div>` : '<p class="ch-quiet">No computer is connected to Code yet. Each person connects apps inside Code on their own computer, and they show here.</p>'}
        <p class="ch-quiet">${x.code?.live?.connected ? 'Code Live is connected' : 'Code Live is not connected'}</p>` : ''}
      ${x.levels !== 'none' ? `<h4 class="ch-sub">Who can use it</h4><div class="ch-rows">${(x.users || []).map(u => line(A.av(u.id, 24), esc(A.agentName(u.id)), esc(u.id === x.owner ? 'Owner' : shareSay(res, u.id)), may.level ? `<button class="btn ab-pick" type="button" data-lv="${esc(u.id)}" aria-haspopup="menu"><span>${esc(LV[u.level] || u.level)}</span>${icon('down', 'chev')}</button>` : esc(LV[u.level] || u.level))).join('') || '<p class="ch-quiet">No agent uses it yet</p>'}</div>
        ${may.add ? `<div>${btn('Give It to an Agent', { kind: 'ghost', icon: 'plus', act: 'add' })}</div>` : ''}` : ''}
      ${mayAsk() ? `<div>${btn('Ask for an Agent', { kind: 'ghost', icon: 'plus', act: 'ask' })}</div>` : ''}
      ${can ? canHtml(can) : ''}
      ${isTebar(x) && maySign(A, x) ? `<h4 class="ch-sub">Tebar webhook</h4><div class="ch-rows">${line('', 'What Tebar tells the agent', 'A failed post, an account that needs a new sign-in, a comment', btn('Open', { act: 'hook', cls: 'btn-sm' }))}</div>` : ''}
      ${(x.recent || []).length ? `<h4 class="ch-sub">Recent actions</h4><div class="ch-rows">${x.recent.slice(0, 10).map(a => line(A.av(a.agent, 20), esc(alone(a.text)), esc(`${A.agentName(a.agent)}, ${ago(a.at)}`))).join('')}</div>` : ''}</div>`;
    // the board's actions: Test, Edit, Pause or Resume, Reconnect, Disconnect; each only where the server has a way to do it.
    // Three fit beside each other: Test, the way in, and Edit when it is a page. The rest sit behind More, Disconnect last
    const ca = x.caId || (String(x.key).startsWith('ca:') ? String(x.key).slice(3) : '');
    const oauth = (x.kind === 'mcp' || x.auth === 'oauth') && maySign(A, x);
    // Disconnect only where the server can (an app added by address, or a login agents use as a person; not one that lives in
    // its own place): never a dead button
    const canDisc = A.isAdmin() && (ca || x.type === 'app' && x.kind === 'mcp' && !x.own);
    const canEdit = x.kind === 'mcp' && !x.own && !!x.id && (A.isAdmin() || A.level(x.owner) === 'owner');
    const at = String(x.key).indexOf(':'), kind = String(x.key).slice(0, at), id = String(x.key).slice(at + 1), app = { kind: 'mcp', name: x.id, label: nameOf(x), from: x.owner || x.users?.[0]?.id || 'default' }, gone = () => { A.closeDrawer(); done(); };
    acts = [x.kind === 'google' && [x.owner, ...(x.users || []).map(u => u.id)].some(a => a && A.mayEdit(a)) && { label: 'What It Is For', two: 'Its agents read this', icon: 'chat', run: () => purpose(A, x) },
      nameable(A, kind) && { label: 'Name and Description', icon: 'note', run: () => nameIt(A, { kind, id, name: nameOf(x), description: x.what }, base) },
      canEdit && { label: 'Edit Its Address and Key', icon: 'settings', run: () => editApp(A, x, nameOf(x), () => done()) },
      canEdit && A.isAdmin() && { label: 'Make a Second Copy', two: 'For another login', icon: 'copy', run: () => duplicate(A, app, gone) },
      canEdit && { label: 'Change Its ID', icon: 'key', run: () => renameId(A, app, gone) },
      ca && A.isAdmin() && x.mayPause !== false && { label: x.status === 'paused' ? 'Resume' : 'Pause for Every Agent', icon: x.status === 'paused' ? 'play' : 'pause', run: () => pause() },
      x.kind === 'ads' && A.isAdmin() && { label: x.status === 'off' || x.ads === 'resting' ? 'Start AdsPower' : 'Stop AdsPower', icon: x.status === 'off' || x.ads === 'resting' ? 'play' : 'pause', run: () => ads(x.status === 'off' || x.ads === 'resting') },
      canDisc && { label: 'Disconnect', icon: 'trash', danger: true, run: () => disconnect() }].filter(Boolean);
    const bad = x.type === 'key' && refused(x) && A.isAdmin() && x.users?.length, f = bad && keyFix(A, x.users[0].id, idOf(x)?.detail || 'The service refused the key');
    foot.innerHTML = `${acts.length === 1 && canDisc ? btn('Disconnect', { kind: 'danger-ghost', act: 'only' }) : acts.length ? btn('More', { act: 'more', attrs: 'aria-haspopup="menu"' }) : ''}<span class="grow"></span>`
      + (x.type === 'skill' ? btn('Edit', { href: A.href('abilities', 'skills') }) : x.type === 'key' && A.can('system/keys') ? btn('Edit', { href: A.href('system', 'keys') }) : code ? btn('Open Code', { href: A.href('code') }) : '')
      + (x.kind === 'ads' ? btn('Open Its Screen', { href: A.href('box', 'console', x.id) }) : '')
      + (x.type !== 'skill' && !code && x.kind !== 'ads' ? btn('Test', { act: 'test' }) : '')
      + (mayApprove(A, x) ? btn('Approve', { kind: 'dark', act: 'approve' }) : '')
      + (bad ? fixBtn({ ...f, attrs: `${f.attrs} data-key="${esc(envOf(x))}"` }, true) : x.status === 'signin' ? signBtn(A, x) : oauth ? btn('Reconnect', { attrs: `data-signin="${esc(key)}"` }) : '');
  };
  paint();
  dr.onclick = async e => {
    const cb = e.target.closest('[data-can]'); if (cb && can) return setCan(A, cb, can);
    const l = e.target.closest('[data-lv]');
    const owns = l && l.dataset.lv === x.owner && x.kind !== 'skill';
    if (l) return A.popover(l, lv.map(k => ({ label: LV[k], run: async () => { if (await A.act(null, () => A.ui('/connections/level', { body: { key, agent: l.dataset.lv, level: k } }), 'Saved') !== undefined) { x.users.find(u => u.id === l.dataset.lv).level = k; paint(); done(); } } })).concat(shareItems(A, res, caId, l.dataset.lv, paint), ['-', { label: 'Take It Away', danger: !owns, disabled: owns, two: owns ? 'Move it to another agent first' : '', run: async () => { if (await A.act(null, () => A.ui('/connections/remove', { body: { key, agent: l.dataset.lv } }), 'Taken away') !== undefined) { x.users = x.users.filter(u => u.id !== l.dataset.lv); paint(); done(); } } }]));
    const si = e.target.closest('[data-signin]'); if (si) return signIn(A, si, x, async () => { x = await A.ui('/connections/detail', { q: { key, fresh: 1 } }).catch(() => x); paint(); done(); });
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'only') return acts[0].run();
    if (b.dataset.act === 'more') return A.popover(b, acts, { alignLeft: true, title: nameOf(x) });
    if (b.dataset.act === 'hook') return tebarHook(A, x.owner || x.users?.[0]?.id || 'default');
    if (b.dataset.act === 'owner') return ownerMenu(A, b, x, nameOf(x), base);
    if (b.dataset.act === 'ask') return A.popover(b, lacks().map(a => ({ label: A.agentName(a), av: A.av(a, 18), run: () => askFor(A, { kind: x.kind, id: x.id, name: nameOf(x) }, a) })), { alignLeft: true, title: 'Ask for' });
    if (b.dataset.act === 'approve') return approve(A, b, x, () => { x = { ...x, registered: true }; paint(); return done(); });
    if (b.dataset.act === 'add') { const others = A.agents.filter(a => !(x.users || []).some(u => u.id === a)); if (!others.length) return A.toast('Every agent has it already'); A.popover(b, others.map(a => ({ label: A.agentName(a), av: A.av(a, 18), run: async () => { if (await A.act(null, () => A.ui('/connections/add', { body: { key, agent: a } }), 'Given') !== undefined) { x.users = [...(x.users || []), { id: a, level: lv[0] }]; paint(); done(); } } }))); }
    if (b.dataset.act === 'test') {
      // 23 Dec 2026: Test asks the thing itself (an app its tools, a key its service), it no longer only reads the row again
      const ca = x.caId || (String(x.key).startsWith('ca:') ? String(x.key).slice(3) : '');
      const j = await A.act(b, async () => {
        const t = ca && A.isAdmin() ? await A.ui('/connected-accounts/check', { body: { id: ca } }) : x.kind === 'mcp' ? await A.h(`/mcp/servers/${encodeURIComponent(x.id)}/test`, x.owner || 'default', { method: 'POST', body: {} }) : x.type === 'key' && A.isAdmin() ? await A.ui('/keys/identity/check', { body: { id: x.id } }) : null;
        const y = await A.ui('/connections/detail', { q: { key, fresh: 1 } }); return { t, y };
      });
      if (j) { x = j.y; paint(); done(); const no = j.t?.ok === false ? alone(j.t.error || 'It does not answer') : x.status === 'signin' ? 'It needs a new sign-in' : refused(x) ? 'The service still refuses it' : ''; A.toast(no || (x.status === 'off' ? 'It is off' : 'Checked. It answers.'), no ? 'neg' : undefined); }
    }
  };
}

// Added by people (admins): what each person added, and apps nobody may add
async function people(A) {
  const dr = drawerOf(A, { title: 'Added by people', sub: 'Everyone may add apps, skills and plugins to the agents they own. Block an app or a host here.', body: skLines(5) });
  const body = dr.querySelector('.drawer-body');
  let d;
  const paint = () => {
    body.innerHTML = `<div class="ab-form"><div class="ch-form">${field({ name: 'block', label: 'Block an app or a host', placeholder: 'notion or example.com' })}<div>${btn('Block', { act: 'block' })}</div></div>
      ${d.blocked.length ? `<div class="ch-rows">${d.blocked.map(b => line(`<span class="icbox" data-tone="neg">${icon('lock')}</span>`, esc(b.value), esc(alone(b.note || 'Blocked')), tag('Blocked', 'neg') + btn('Unblock', { attrs: `data-unblock="${esc(b.value)}"` }))).join('')}</div>` : '<p class="ch-quiet">Nothing is blocked</p>'}
      <h4 class="ch-sub">Added</h4>${d.added.length ? `<div class="ch-rows">${d.added.slice(0, 100).map(x => line(picFor(x.name, '', 24), esc(plainName(x.name)), esc([x.by?.name ? `By ${x.by.name}` : '', x.agentName ? `on ${x.agentName}` : ''].filter(Boolean).join(' ')))).join('')}</div>` : '<p class="ch-quiet">Nobody added anything yet</p>'}</div>`;
  };
  try { d = await A.ui('/addons'); } catch (e) { body.innerHTML = A.fail('the list', e); return; }
  paint();
  dr.onclick = async e => {
    const u = e.target.closest('[data-unblock]');
    if (u) { const j = await A.act(u, () => A.ui('/addons/block', { method: 'DELETE', q: { value: u.dataset.unblock } }), 'Unblocked'); if (j) { d.blocked = j.blocked; paint(); } return; }
    const b = e.target.closest('[data-act="block"]'); if (!b) return;
    const v = body.querySelector('[name="block"]').value.trim(); if (!v) return A.toast('Type an app name or a host', 'neg');
    const j = await A.act(b, () => A.ui('/addons/block', { body: { value: v } }), 'Blocked'); if (j) { d.blocked = j.blocked; paint(); }
  };
}

// ---------------------------------------------------------------- add a connection
const KINDS = [
  ['catalog', 'layout-dashboard', 'An app from the catalog', 'Apps that connect in 2 clicks'], ['address', 'link', 'An app by its address', 'A web address or a command on the box'],
  ['google', 'mail', 'A Google account', 'Gmail, Drive, Sheets and Calendar'], ['slack', 'slack', 'Slack', 'Read and post in your workspace'],
  ['microsoft', 'globe', 'Microsoft', 'Outlook, OneDrive and Teams'], ['login', 'users', 'A login it uses as you', 'Sites with no app, like Shopee'],
  ['skill', 'sparkles', 'A skill', 'Instructions from the catalog or GitHub'], ['plugin', 'puzzle', 'A plugin', 'Adds tools and pages to aqeelOS'], ['key', 'key-round', 'A key', 'An API key for a service']];

async function addPage(A, r, el) {
  A.crumb('Add');
  let agent = abAgent(A);
  const pick = agentPick(A, agent, a => { abAgent(A, a); addPage(A, r, el); });
  A.bar('');
  // only what this person can finish: a login is an admin's to add, and the other kinds lead to pages they may open
  const NEED = { catalog: 'abilities/mcp', skill: 'abilities/skills', plugin: 'abilities/plugins', key: 'system/keys' };
  const kinds = KINDS.filter(([k]) => (k === 'login' ? A.isAdmin() : !NEED[k] || A.can(NEED[k])));
  const ph = A.phone(), asked = kinds.some(([k]) => k === r.arg[1]) && !NEED[r.arg[1]] ? r.arg[1] : '', kind = asked || (ph ? '' : 'address');
  const go = k => ({ catalog: A.href('abilities', 'mcp'), skill: A.href('abilities', 'skills', 'find'), plugin: A.href('abilities', 'plugins', 'browse'), key: A.href('system', 'keys') })[k] || A.href('abilities', 'logins', 'add', k);
  const pic = (k, ic) => (['google', 'slack', 'microsoft'].includes(k) ? brandLogo(k, 32) : `<span class="icbox">${topicSvg(ic)}</span>`), who = A.agentName(agent);
  const HEAD = { google: `Connect ${who} to Google`, slack: `Connect ${who} to Slack`, microsoft: `Connect ${who} to Microsoft`, address: ph ? `Connect ${who} to an app` : '', login: ph ? `Give ${who} a login` : '' };
  const SUB = 'Each kind asks only for what it needs. The connection belongs to the agent, and you choose which agents may use it.';
  const list = `<section class="card cn-kinds"><div class="card-head"><h3>What do you want to connect?</h3></div>${kinds.map(([k, ic, t, s]) => `<a class="cn-kind" href="${go(k)}"${k === kind ? ' aria-current="page"' : ''}>${pic(k, ic)}<span class="two ab-grow"><span>${t}</span><small>${s}</small></span>${icon('right', 'chev')}</a>`).join('')}</section>`;
  // on a phone the choice folds to one row, so its form stands right under it
  const c = kinds.find(([k]) => k === kind), chosen = c && `<section class="card cn-pick">${line(pic(c[0], c[1]), c[2], c[3], btn('Change', { href: A.href('abilities', 'logins', 'add') }))}</section>`;
  el.innerHTML = `<div id="cn-head">${head(esc(HEAD[kind] || `What should ${who} connect to?`), '', SUB)}</div>`
    + ctl(pick.html) + `<div class="cn-add">${ph && kind ? chosen : list}${kind ? `<div class="stack" id="cx-form"><div class="card">${skLines(5)}</div></div>` : ''}</div>`;
  const box = el.querySelector('#cx-form'), title = t => { const h = el.querySelector('#cn-head h2'); if (h) h.textContent = t; };
  wireCtl(el, { pick });
  if (kind === 'address') return byAddress(A, box, agent);
  if (kind === 'login') return loginForm(A, box, agent);
  if (kind) return accountKind(A, box, agent, kind, title);
}

function byAddress(A, box, agent) {
  let how = 'url';
  const paint = () => {
    box.innerHTML = card('Connect an app by its address', `<div class="ab-form">${seg('how', [['url', 'Web address'], ['cmd', 'Command']], how, 'How it runs')}
      ${how === 'url' ? field({ name: 'url', label: 'Address', placeholder: 'https://mcp.example.com/sse' }) : field({ name: 'cmd', label: 'Command', placeholder: 'npx -y @notionhq/notion-mcp-server', hint: 'It runs on the AI box' })}
      ${field({ name: 'name', label: 'Name', placeholder: 'elkiya-crm', hint: 'Letters, numbers, dashes and underscores' })}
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
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name)) return bad('name', 'Use letters, numbers, dashes and underscores, up to 64');
    if (how === 'url' && !/^https?:\/\//i.test(val('url'))) return bad('url', 'Start with https://');
    if (how === 'url' && /docs\.google\.com|drive\.google\.com/i.test(val('url'))) return bad('url', 'That is a Google document, not an app. Connect a Google account instead.');
    if (how === 'cmd' && !val('cmd')) return bad('cmd', 'Type the command that starts the app');
    const parts = val('cmd').split(/\s+/);
    const body = how === 'url' ? { name, url: val('url'), ...(val('token') ? { auth: 'header', bearer_token: val('token').replace(/^Bearer\s+/i, '') } : {}) } : { name, command: parts[0], args: parts.slice(1) };
    if (b.dataset.act === 'test') {
      // Test adds the app for a moment, asks it for its tools, then takes it away again: nothing stays until Connect
      const ck = box.querySelector('.ch-check'), path = '/mcp/servers/' + encodeURIComponent(name);
      const j = await A.act(b, async () => { await A.h('/mcp/servers', agent, { method: 'POST', body }); try { return await A.h(path + '/test', agent, { method: 'POST', body: {} }); } finally { await A.h(path, agent, { method: 'DELETE' }).catch(() => {}); } });
      if (j) { const n = (j.tools || []).length; ck.hidden = false; ck.dataset.tone = j.ok === false ? 'neg' : 'pos'; ck.innerHTML = icon(j.ok === false ? 'warn' : 'check') + `<span>${esc(j.ok === false ? alone(j.error || 'It did not answer') : `It answers with ${plural(n, 'tool')}`)}</span>`; }
      return;
    }
    if (await A.act(b, () => A.h('/mcp/servers', agent, { method: 'POST', body }), `${name} connected`) !== undefined) A.go(A.href('abilities', 'logins'));
  };
}

function loginForm(A, box, agent) {
  box.innerHTML = card('Give it a login it uses as you', `<div class="ab-form">${field({ name: 'label', label: 'Site', placeholder: 'seller.shopee.co.id' })}
    ${pickField({ name: 'agent', label: 'Which agent', value: agent, options: A.agents.map(a => [a, A.agentName(a)]) })}
    ${field({ name: 'where', label: 'Where the sign-in is kept on the AI box', placeholder: '~/workspaces/sales/shopee-login.json', hint: 'The agent that made it can tell you. It never sees the password.' })}
    ${field({ name: 'note', label: 'What it is for', placeholder: 'Orders and chats with buyers' })}</div>`, { foot: `${A.can('box/console') ? btn('Open the Screen', { href: A.href('box', 'console') }) : ''}<span class="grow"></span>${btn('Add Login', { kind: 'dark', act: 'go' })}` });
  wireSelects(A, box, { agent: A.agents.map(a => [a, A.agentName(a)]) });
  box.onclick = async e => {
    const b = e.target.closest('[data-act="go"]'); if (!b) return;
    const v = n => box.querySelector(`[name="${n}"]`).value.trim();
    if (!v('label')) return A.toast('Type the site first', 'neg');
    if (await A.act(b, () => A.ui('/connected-accounts/add', { body: { agent: selVal(box, 'agent'), kind: 'other', label: v('label'), where: v('where'), note: v('note'), can: ['read'] } }), 'Login added') !== undefined) A.go(A.href('abilities', 'logins'));
  };
}

// ---- setting up Google, Slack and Microsoft (boards "Set up Google once" and its two siblings, 23 Dec 2026)
// An admin does it once for the install: numbered steps, each with the button that opens the exact page and what to do
// there, and this install's own addresses with Copy. The links, the permissions and the addresses are the ones the older
// front end uses (google-setup.js, slack-connect.js, microsoft-connect.js); the addresses come from the server's own state.
const LEAD = n => `You do this once for everyone. It is free and takes about ${n} minutes.`;
const GC = 'https://console.cloud.google.com/', AZ = 'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade';
const openAt = (label, href) => btn(label, { href, blank: 1, icon: 'external', cls: 'btn-sm' });
const andList = l => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);
export const setupSteps = {
  google: s => guide([
    { title: 'Make a Google Cloud project', say: 'It is free, and no card is needed. Any name works, for example aqeelOS.', acts: openAt('Open Google Cloud', GC + 'projectcreate') },
    { title: 'Set up the sign-in screen', say: 'People see it when they sign in with Google. Pick External.', acts: openAt('Open the Sign-In Screen', GC + 'auth/overview') },
    { title: 'Add your links', say: `Google asks for them before it lets you publish the app. Paste them under App domain${s.site?.domain ? ' and Authorised domains' : ''}, then press Save.${s.site?.domain ? '' : s.site?.local ? ' This aqeelOS runs on this computer, so leave Authorised domains empty.' : ' This aqeelOS has no domain name yet, and Google needs one. Set its address in Settings first.'}`, acts: openAt('Open the Links', GC + 'auth/branding'),
      body: copyRow('Application home page', s.site?.home || '') + copyRow('Privacy policy link', s.site?.home || '') + copyRow('Terms of service link', s.site?.home || '') + (s.site?.domain ? copyRow('Authorised domain', s.site.domain) : '') },
    { title: 'Publish the app', say: 'Under Publishing status, press Publish app, then Confirm. On Testing, Google ends every sign-in after 7 days.', acts: openAt('Open Publishing', GC + 'auth/audience') },
    { title: 'Make the sign-in client', say: 'Pick Web application. Under Authorised redirect URIs, press Add URI and paste the address below. Press Create, then Download JSON at once, because Google shows the secret only once.', acts: openAt('Open the Client', GC + 'auth/clients/create'), body: copyRow('Return address', s.redirect || '') },
    { title: 'Turn on the Google services', say: `Open ${esc(andList((s.apis || []).map(a => a.label)) || 'each service')}, and press Enable on each one`, acts: openAt('Open the Services', GC + 'apis/library') },
    { title: 'Paste the file here', body: field({ name: 'json', label: 'Google client file', type: 'textarea', rows: 6, placeholder: '{"web": {"client_id": ...}}', hint: 'From Google Cloud, APIs and services, Credentials. Paste the whole file.' }) }]),
  slack: s => guide([
    { title: 'Make the app', say: 'This opens Slack with everything filled in. Pick your workspace, press Next, then Create.', acts: (s.createUrl ? openAt('Make the Slack App', s.createUrl) : '') + (s.manifest ? btn('Copy the App Settings', { kind: 'ghost', icon: 'copy', cls: 'btn-sm', attrs: `data-abcopy="${esc(s.manifest)}"` }) : '') },
    { title: 'Install it', say: 'On the app’s page, open Install App and press Install to Workspace, then Allow. If your workspace needs approval, a Slack admin approves it.' },
    { title: 'Copy its keys and paste them here', say: 'Open Basic Information. Under App Credentials, copy the Client ID. Then press Show next to Client Secret and copy that.', body: field({ name: 'id', label: 'Client ID' }) + field({ name: 'sec', label: 'Client secret', type: 'password' }) },
    { plain: 1, title: 'If you made the app by hand', say: `Add ${(s.redirects || []).length > 1 ? 'these addresses' : 'this address'} under OAuth &amp; Permissions, Redirect URLs`, body: (s.redirects || []).map(u => copyRow('Return address', u)).join('') }]),
  microsoft: s => guide([
    { title: 'Register the app', say: 'Open App registrations in the Azure portal and press New registration. Name it aqeelOS. Under Supported account types, pick accounts in any organizational directory and personal Microsoft accounts.', acts: openAt('Open the Azure Portal', AZ) },
    { title: 'Give it the return address', say: 'Under Redirect URI, pick Web and paste this address. Then press Register.', body: copyRow('Return address', s.redirect || '') },
    { title: 'Let it read and send for you', say: `Open API permissions, Add a permission, Microsoft Graph, Delegated permissions. Tick ${(s.permissions || []).length === 1 ? 'this one' : 'these ' + wordsLow((s.permissions || []).length)}, then press Add permissions: ${esc(andList(s.permissions || []))}.` },
    { title: 'Make a secret', say: 'Open Certificates &amp; secrets and press New client secret. Pick 24 months and press Add. Copy its Value right away, because it is hidden later.' },
    { title: 'Paste both here', say: 'The Application (client) ID is on the app’s Overview page', body: field({ name: 'id', label: 'Client ID' }) + field({ name: 'sec', label: 'Client secret', type: 'password' }) + field({ name: 'ten', label: 'Tenant', placeholder: 'common', hint: 'Leave it empty to let any work, school or personal account sign in' }) }])
};
const MINS = { google: 10, slack: 3, microsoft: 5 };

// Google, Microsoft and Slack: the install's app once (admins), then accounts per agent, signed in on the provider's page
async function accountKind(A, box, agent, kind, title) {
  const NAME = { google: 'Google', microsoft: 'Microsoft', slack: 'Slack' }[kind];
  let s, acc = [], change = false; // change: an admin swaps the install's app for another one
  const load = async () => {
    s = await A.ui(`/${kind}/state`);
    acc = kind === 'slack' ? (s.agents || []).filter(a => a.slack?.has).map(a => ({ agent: a.id, name: a.slack.name, ok: !!a.slack.signedIn })) : (s.accounts || []).map(a => ({ ...a, ok: null }));
  };
  const paint = () => {
    if (!s.client || change) {
      if (s.canSetUp === false) { box.innerHTML = card(esc(`Set up ${NAME} once`), `<p class="ch-quiet">An admin sets up ${NAME} for this aqeelOS once. Ask one, then connect your account here.</p>`); return; }
      const bad = kind === 'google' ? s.site?.issue : s.https === false ? `${NAME} only sends people back to an https address. Give this aqeelOS one in Settings first.` : '';
      box.innerHTML = `<section class="card"><div class="card-head"><h3>${esc(change ? `Use another ${NAME} app` : `Set up ${NAME} once`)}</h3></div><p class="ab-lead">${change ? 'Accounts already connected keep working until you sign in to them again' : LEAD(MINS[kind])}</p>${bad ? `<div class="cn-warn">${note(esc(alone(bad)), 'warn', 'cau')}</div>` : ''}${setupSteps[kind](s)}<div class="card-foot">${change ? btn('Remove the App', { kind: 'danger-ghost', act: 'drop' }) : ''}<span class="grow"></span>${change ? btn('Cancel', { act: 'keep' }) : ''}${btn('Save', { kind: 'dark', act: 'client' })}</div></section>`;
      return;
    }
    const n = new Set(acc.map(a => a.agent)).size, out = acc.filter(a => a.ok === false).length;
    title(!acc.length ? `Connect ${A.agentName(agent)} to ${NAME}` : out ? (n === 1 ? `${A.agentName(acc[0].agent)} needs a sign-in to ${NAME}` : `${out} of ${n} agents on ${NAME} ${out === 1 ? 'needs' : 'need'} a sign-in`) : `${plural(n, 'agent')} ${n === 1 ? 'uses' : 'use'} ${NAME}`);
    let dark = true; const say = a => kind === 'slack' ? (a.ok ? 'Signed in to Slack' : 'Not signed in yet, so it cannot read or post') : a.ok === false ? alone(String(a.why || `Its sign-in ended`).replace(/\s*Press Reconnect\.?/, '')) : a.email ? `Signed in as ${a.email}${a.name ? ', named ' + a.name : ''}` : `Signed in to ${NAME}`;
    const end = a => { if (a.ok === null) return tag('Checking', 'grey'); if (a.ok) return tag('Working', 'pos'); const k = dark ? 'dark' : ''; dark = false; return tag(a.quiet ? 'Not checked' : 'Needs sign-in', a.quiet ? 'grey' : 'cau') + btn(kind === 'slack' ? 'Sign In' : 'Sign In Again', { kind: k, attrs: `data-conn="${esc(a.agent)}" data-n="${esc(a.name || '')}" data-re="1"` }); };
    box.innerHTML = card(esc(`${NAME} accounts`), acc.length ? `<div class="ch-rows cn-acc">${acc.map(a => line(A.av(a.agent, 32), esc(A.agentName(a.agent)), esc(say(a)), end(a))).join('')}</div>`
      : `<div class="card-body">${empty(`No ${NAME} account yet`, `Connect one and ${A.agentName(agent)} can use it`, 'link')}</div>`,
    { flush: true, foot: `<button class="txtbtn" type="button" data-conn="${esc(agent)}" data-n="">${icon('plus')}<span>${esc(acc.length ? `Connect Another ${NAME} Account` : `Connect a ${NAME} Account`)}</span></button>${s.canSetUp !== false && A.isAdmin() ? `<span class="grow"></span><button class="txtbtn" type="button" data-act="swap">${esc(`Change the ${NAME} App`)}</button>` : ''}` });
  };
  // Google and Microsoft are asked about each account, so "Working" is what they said and not a guess
  const check = () => { if (kind !== 'slack') for (const a of acc) A.ui(`/${kind}/check`, { body: { agent: a.agent, name: a.name } }).then(j => { a.ok = j.ok !== false; a.why = j.why || j.error; }, () => { a.ok = false; a.quiet = true; a.why = `${NAME} could not be asked about it`; }).then(() => { if (box.isConnected) paint(); }); };
  try { await load(); } catch (e) { box.innerHTML = A.fail(`the ${NAME} settings`, e); return; }
  if (!box.isConnected) return;
  paint(); wireCopy(A, box); if (s.client) check();
  box.onclick = async e => {
    const c = e.target.closest('[data-conn]');
    if (c) {
      const re = !!c.dataset.re, done = () => load().catch(() => {}).then(() => { if (box.isConnected) { paint(); check(); } });
      if (re) return signInAt(A, c, { kind, agent: c.dataset.conn, name: c.dataset.n, reconnect: true, email: acc.find(a => a.agent === c.dataset.conn && (a.name || '') === c.dataset.n)?.email }, done);
      // an agent's second account needs a short name of its own, or the server cannot tell them apart; a shared one counts too
      const second = kind !== 'slack' && [...acc, ...(s.shared || [])].some(a => a.agent === agent && !a.name);
      if (kind === 'google' && s.services) return googleForm(A, agent, s.services, second, done);
      const name = second ? await A.prompt({ title: `Name this ${NAME} account`, label: 'A short name, like work', yes: 'Connect' }) : '';
      if (second && !name) return;
      signInAt(A, c, { kind, agent, name }, done);
      return;
    }
    const ch = e.target.closest('[data-act="swap"],[data-act="keep"]'); if (ch) { change = ch.dataset.act === 'swap'; return paint(); }
    const rm = e.target.closest('[data-act="drop"]');
    if (rm) {
      if (await A.confirm({ title: `Remove the ${NAME} app?`, body: `New ${NAME} sign-ins stop until an admin sets it up again. Accounts already connected keep working.`, yes: 'Remove' }) && await A.act(rm, () => A.ui(`/${kind}/client`, { method: 'DELETE', body: {} }), 'Removed') !== undefined) { change = false; await load().catch(() => {}); if (box.isConnected) paint(); }
      return;
    }
    const b = e.target.closest('[data-act="client"]'); if (!b) return;
    const v = n => box.querySelector(`[name="${n}"]`)?.value.trim() || '';
    const bad = (n, m) => { const f = box.querySelector(`[name="${n}"]`).closest('.field'); f.classList.add('bad'); f.querySelector('.field-msg').textContent = m; box.querySelector(`[name="${n}"]`).focus(); };
    box.querySelectorAll('.field.bad').forEach(f => f.classList.remove('bad'));
    if (kind === 'google' && !v('json')) return bad('json', 'Paste the file from step 5 first');
    if (kind !== 'google' && !v('id')) return bad('id', 'Paste the client ID first');
    if (kind !== 'google' && !v('sec')) return bad('sec', 'Paste the client secret first');
    const body = kind === 'google' ? { json: v('json') } : { client_id: v('id'), client_secret: v('sec'), ...(kind === 'microsoft' ? { tenant: v('ten') } : {}) };
    // the file is checked against this install's own return address before it is kept, as the older front end does
    const j = await A.act(b, async () => { if (kind === 'google') await A.ui('/google/client/check', { body }); return A.ui(`/${kind}/client`, { body }); }, 'Saved');
    if (j === undefined) return;
    if (kind === 'google') A.ui('/google/client/check', { body: { test: true } }).then(t => { if (t.google?.ok === false) A.toast(alone(t.google.why || 'Google does not take this client yet'), 'neg'); }, () => {});
    change = false; await load().catch(() => {}); if (box.isConnected) { paint(); if (s.client) check(); }
  };
}
