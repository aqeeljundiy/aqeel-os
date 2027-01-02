// Abilities › Apps (board apps10_aqeelos_abilities_apps): the catalog of connected apps (MCP) as a grid for the agent
// picked in the header bar. Data: GET /hapi/mcp/catalog, /hapi/mcp/servers. Connect: an app whose address the catalog
// gives is added with POST /hapi/mcp/servers {name, url, auth, bearer_token}; others with POST /hapi/mcp/catalog/install
// {name, env, enable}. Sign in: POST /ui/mcp/start-signin {agent, name}.
// New version (boards "Abilities and Models", 23 Dec 2026): search first, the whole description, every app with its logo and its real
// name (pictures.js), Connect beside the name on a phone, and the apps from outside the catalog in a row under the grid.
import { icon } from '../icons.js';
import { esc, plural, wordsLow, alone } from '../fmt.js';
import { head, card, btn, tag, empty, skHead, skLines, scopes, field } from '../ui.js';
import { bar, dot } from './lib.js';
import { appTitle, appKind, APP_KINDS } from '../pictures.js';
import { appLogo, startSignIn, agentPick, abAgent, drawerOf, ctl, ctlSearch, wireCtl, radios, plainName } from './abilities-kit.js';

const S = { q: '', cat: 'all' };
const catOf = e => e.category || appKind(e.name, e.title);

export async function render(A, r, el) {
  await A.css('abilities');
  // #/abilities/mcp/connect/<app>/<agent>: a flow sends you to the one app it needs, with the way to connect it open (flow-host.js)
  const [go, want, whose] = r.arg || [], agent = go === 'connect' && A.agents.includes(whose) ? abAgent(A, whose) : abAgent(A);
  const pick = agentPick(A, agent, a => { abAgent(A, a); render(A, r, el); });
  bar(A, { buttons: btn('Add by Address', { href: A.href('abilities', 'logins', 'add', 'address'), icon: 'plus', attrs: 'data-main aria-label="Add an app by its address"' }) }); // round 3: on a phone the icon is all that shows, and + says Add; the link icon said nothing
  el.innerHTML = skHead() + `<div class="ap-grid">${`<div class="card ap-card">${skLines(3)}</div>`.repeat(6)}</div>`;
  let cat, have;
  let cx = null;
  try { [cat, have, cx] = await Promise.all([A.h('/mcp/catalog', agent), A.h('/mcp/servers', agent).catch(() => ({ servers: [] })), A.ui('/connections').catch(() => null)]); } catch (e) { if (r.alive()) el.innerHTML = A.fail('the app catalog', e); return; }
  if (!r.alive()) return;
  const mine0 = new Set((Array.isArray(have) ? have : have.servers || []).map(s => s.name));
  // one card per app: the catalog can list the same app twice (audit 21 Dec: two Tebar cards); the one in use wins
  const seen = new Map();
  // "Tebar" and "Tebar (API key)" are one app with two ways in: one card, the way is picked in its drawer
  const baseT = e => String((e.title && e.title !== e.name ? e.title : appTitle(e.name)) || e.title || e.name).replace(/\s*\([^)]*\)\s*$/, '').trim();
  for (const e of cat.entries || []) { const k = baseT(e).toLowerCase(); seen.set(k, [...(seen.get(k) || []), e]); }
  for (const [k, ws] of seen) { const pick = ws.find(w => mine0.has(w.name)) || ws.find(w => !/\(/.test(w.title || '')) || ws[0]; seen.set(k, { ...pick, title: baseT(pick), ways: ws }); }
  const list = [...seen.values()], mine = new Map((Array.isArray(have) ? have : have.servers || []).map(s => [s.name, s]));
  const cats = [...new Set(list.map(catOf))].sort((a, b) => (APP_KINDS.indexOf(a) + 1 || 90) - (APP_KINDS.indexOf(b) + 1 || 90) || a.localeCompare(b));
  const wanted = go === 'connect' && want && list.find(e => (e.ways || [e]).some(w => w.name === want) || baseT(e).toLowerCase() === want.toLowerCase());
  if (go === 'connect' && want) { S.q = wanted ? '' : want.toLowerCase(); S.cat = 'all'; }
  let paint = () => {
    const shown = list.filter(e => (S.cat === 'all' || catOf(e) === S.cat) && (!S.q || (e.title + ' ' + e.name + ' ' + e.description).toLowerCase().includes(S.q)));
    const used = e => (e.ways || [e]).map(w => mine.get(w.name)).find(Boolean);
    const n = list.filter(used).length;
    // apps Connections counts that are not in this catalog (audit round 3: "uses none of the 10 apps" next to Connections'
    // Apps 1, which was Code on people's computers): name them here so both pages agree
    const extra = (cx?.rows || []).filter(x => x.type === 'app' && !list.some(e => (e.ways || [e]).some(w => w.name === (x.id || x.name))));
    el.innerHTML = head(esc(n ? `${A.agentName(agent)} uses ${n} of ${plural(list.length, 'app')}` : `${plural(list.length, 'app')} to connect`), n ? '' : esc(`${A.agentName(agent)} uses none of them yet`), 'An app gives the agent tools inside another service, like reading a CRM or posting in Slack. Connect asks only for what the app needs.')
      + ctl(ctlSearch('Find an app', S.q), pick.html, cats.length > 1 ? scopes('apc', [['all', 'All', list.length], ...cats.map(c => [c, c, list.filter(e => catOf(e) === c).length])], S.cat) : '')
      + (shown.length ? `<div class="ap-grid">${shown.map(e => { const s = used(e); const st = s ? (s.enabled === false ? tag('Off', 'grey') : s.auth === 'oauth' && s.signed_in === false ? tag('Needs sign-in', 'cau') : tag('Connected', 'pos')) : '';
        return `<section class="card ap-card"><div class="ap-top">${appLogo([e.name, e.title], 32, `${e.description || ''} ${catOf(e)}`)}<span class="two ab-grow"><span>${esc(e.title || e.name)}</span><small>${esc(catOf(e))}</small></span>${st}</div><p>${esc(alone(e.description || ''))}</p>
          <div class="ap-foot">${s ? (s.auth === 'oauth' && s.signed_in === false ? btn('Sign In', { attrs: `data-signin="${esc(s.name)}"` }) : btn('Manage', { href: A.href('abilities', 'logins') })) : btn('Connect', { attrs: `data-connect="${esc(e.name)}"` })}</div></section>`; }).join('')}</div>`
        : card(null, empty(S.q ? `No app matches ${esc(S.q)}` : 'The catalog is empty', 'Try fewer letters, or add an app by its address', 'search', '', btn('Add by Address', { href: A.href('abilities', 'logins', 'add', 'address') }))))
      + (extra.length ? `<a class="card ap-extra" href="${A.href('abilities', 'logins', 'apps')}">${icon('link')}<span class="two ab-grow"><span>${esc(extra.length === 1 ? `${plainName(extra[0].name)} in Connections` : `Also on Connections: ${wordsLow(extra.length)} apps from outside the catalog`)}</span><small>${esc(extra.length === 1 && extra[0].kind === 'code' ? 'Connect in Code on your computer' : 'Added outside the catalog')}</small></span>${icon('right', 'chev')}</a>` : '');
  };
  const paint0 = paint; paint = () => { paint0(); wireCtl(el, { pick, onSearch: q => { S.q = q; paint(); } }); };
  paint();
  if (wanted && !(wanted.ways || [wanted]).some(w => mine.has(w.name))) { r.arg = []; connect(A, agent, wanted, () => render(A, r, el)); }
  el.onclick = async e => {
    const c = e.target.closest('[data-scope="apc"] [data-v]'); if (c) { S.cat = c.dataset.v; paint(); return; }
    const si = e.target.closest('[data-signin]'); if (si) { const x = list.find(y => (y.ways || [y]).some(w => w.name === si.dataset.signin)); return startSignIn(A, si, { agent, name: si.dataset.signin, label: x?.title || si.dataset.signin }, () => render(A, r, el)); }
    const b = e.target.closest('[data-connect]'); if (b) connect(A, agent, list.find(x => x.name === b.dataset.connect), () => render(A, r, el));
  };
}

function connect(A, agent, app, done, wi = 0) {
  if (!app) return;
  const ways = app.ways || [app], e = ways[wi] || ways[0];
  const env = e.required_env || [], direct = !!e.url && !env.length;
  const wayLbl = w => /\(([^)]*)\)/.exec(w.title || '')?.[1] || (w.auth_type === 'oauth' ? 'Sign in' : 'A key');
  const d = drawerOf(A, { title: esc(`Connect ${app.title || app.name}`), sub: esc(alone(`${dot(e.description || '')} It is added to ${A.agentName(agent)}.`)),
    body: `<div class="ab-form">${ways.length > 1 ? `<div class="field"><span>How it connects</span>${radios('ap-way', ways.map((w, i) => [String(i), wayLbl(w).replace(/^./, c => c.toUpperCase()), w.auth_type === 'oauth' ? 'You sign in on its own page' : 'You paste a key']), String(wi))}</div>` : ''}${env.map(v => field({ name: v.name, label: v.prompt || v.name, type: 'password', hint: v.help || `Kept in Keys and secrets as ${v.name}` })).join('')}
      ${e.auth_type === 'oauth' ? `<p class="ch-quiet">After Connect, ${esc(e.title || e.name)} opens its own page to sign in. The agent never sees the password.</p>` : ''}</div>`,
    foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Connect', { kind: 'dark', act: 'go' })}` });
  d.onchange = ev => { const w = ev.target.closest('[name="ap-way"]'); if (w) connect(A, agent, app, done, +w.value); };
  d.onclick = async ev => {
    const b = ev.target.closest('[data-act="go"]'); if (!b) return;
    const vals = Object.fromEntries(env.map(v => [v.name, d.querySelector(`[name="${v.name}"]`).value.trim()]));
    const miss = env.filter(v => !vals[v.name]);
    d.querySelectorAll('.field').forEach(f => f.classList.remove('bad'));
    if (miss.length) { miss.forEach(v => { const f = d.querySelector(`[name="${v.name}"]`).closest('.field'); f.classList.add('bad'); f.querySelector('.field-msg').textContent = 'Paste it first'; }); return; }
    // the sign-in tab opens on the click itself: opened after the wait, the browser would block it
    const tab = e.auth_type === 'oauth' ? window.open('about:blank', '_blank') : null;
    const j = await A.act(b, () => direct ? A.h('/mcp/servers', agent, { method: 'POST', body: { name: e.name, url: e.url, auth: e.auth_type === 'oauth' ? 'oauth' : 'header' } }) : A.h('/mcp/catalog/install', agent, { method: 'POST', body: { name: e.name, env: vals, enable: true } }), `${e.title || e.name} connected`);
    if (j === undefined) { tab?.close(); return; }
    A.closeDrawer?.(); done();
    if (e.auth_type === 'oauth') startSignIn(A, null, { agent, name: e.name, label: app.title || e.title || e.name, tab }, done);
  };
}
