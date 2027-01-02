// Parts the Channels and Abilities pages share (helper 6, 21 Dec 2026). Candidates for ui.js once the boards settle:
// the "Showing <agent>" picker, a logo tile from a name, tabs that are links, a dark copy box, a select drawn as a
// button (opens a menu, never a native select on a computer), a radio list, and a status tag for a connection state.
import { icon } from '../icons.js';
import { appPic } from '../pictures.js';
import { esc, toneOf, alone } from '../fmt.js';
import { tag, btn, field } from '../ui.js';
import { dot } from './lib.js';

// tabs that are addresses: [[href, label, n]]; the current one has aria-current
export const linkTabs = (items, on, label = 'Views', cls = '') => `<nav class="seg seg-nav${cls ? ' ' + cls : ''}" aria-label="${esc(label)}">${items.map(([h, l, n]) => `<a href="${esc(h)}"${h === on ? ' aria-current="page"' : ''}>${esc(l)}${n != null ? `<span class="cnt">${n}</span>` : ''}</a>`).join('')}</nav>`;

// tabs that change the page stand alone under the title; what works on the list is the row below them (23 Dec 2026)
export const pageTabs = html => (html ? `<div class="ab-tabs">${html}</div>` : '');
// Buttons In Title Case, for a name inside a button: "Update Ads Weekly Report"
export const titleCase = s => String(s || '').replace(/(^|\s)(\p{Ll})/gu, (m, a, c) => a + c.toUpperCase());
// a computer has room for the page's quiet buttons, so those marked data-wide leave the bar's three dots there; the frame
// folds them again on a tablet and a phone (it leaves anything with data-keep-wide alone, and hides it on a phone)
const WIDE = globalThis.matchMedia?.('(min-width: 1180px)');
export const wideBar = () => { document.querySelectorAll('#bar-extra [data-wide]').forEach(b => b.toggleAttribute('data-keep-wide', !!WIDE?.matches)); };
WIDE?.addEventListener?.('change', wideBar);

// the bar button "Showing Donna" with the agent list; fn(agent) runs on a pick
export function agentPick(A, cur, fn, o = {}) {
  const html = `<button class="btn ab-pick" type="button" data-pick-agent aria-haspopup="menu">${A.av(cur, 18)}<span>${esc((o.prefix ?? (A.phone() ? '' : 'Showing ')) + A.agentName(cur))}</span>${icon('down', 'chev')}</button>`;
  const wire = root => root.querySelector('[data-pick-agent]')?.addEventListener('click', e => A.popover(e.currentTarget, [
    ...(o.all ? [{ label: o.all, on: cur === '*', run: () => fn('*') }, '-'] : []),
    ...A.agents.map(a => ({ label: A.agentName(a), av: A.av(a, 18), on: a === cur, run: () => fn(a) }))]));
  return { html, wire };
}

// an app without a logo of its own shows what it is for, never a letter (owner, 23 Dec 2026; pictures.js)
export const appLogo = (name, size = 32, about = '') => appPic(name, about, size);

// a dark box with something to copy (an address, a command)
export const copyBox = (text, label = 'Copy') => `<div class="ab-copy"><code>${esc(text)}</code><button class="btn btn-sm" type="button" data-abcopy="${esc(text)}">${icon('copy')}<span>${esc(label)}</span></button></div>`;
export function wireCopy(A, root) {
  if (root._copyWired) return; root._copyWired = true;
  root.addEventListener('click', async e => {
    const c = e.target.closest("[data-abcopy]"); if (!c) return;
    try { await navigator.clipboard.writeText(c.dataset.abcopy); A.toast('Copied'); } catch (err) { A.toast('Your browser would not copy it. Select the text and copy it yourself.', 'neg'); }
  });
}

// a value the person pastes somewhere else: the whole value under its label, never cut, with Copy (setup guides, 23 Dec 2026)
export const copyRow = (label, value) => `<div class="field ab-cprow"><span>${esc(label)}</span><span class="ab-cp"><code>${esc(value).replace(/([^:/])\/(?=[^/])/g, '$1/<wbr>')}</code><button class="btn btn-sm" type="button" data-abcopy="${esc(value)}" aria-label="${esc('Copy ' + label)}">${icon('copy')}<span>Copy</span></button></span></div>`;
// a card with one sentence and its button, when the headline already says what happened (nothing here yet, it did not load)
export const said = (text, buttons = '') => `<section class="card"><div class="st-card ab-said"><p>${text}</p>${buttons ? `<div class="nd-acts">${buttons}</div>` : ''}</div></section>`;
// numbered steps with what to press beside each: [{ title, say, acts, body, plain }] (plain: a last note without a number)
export const guide = list => { let n = 0; return `<div class="ab-guide">${list.filter(Boolean).map(x => `<div class="ab-gstep">${x.plain ? '' : `<span class="ab-gnum">${++n}</span>`}<div class="ab-gbody"><span>${x.title}</span>${x.say ? `<small>${x.say}</small>` : ''}${x.acts ? `<span class="ab-gacts">${x.acts}</span>` : ''}${x.body ? `<div class="ab-gin">${x.body}</div>` : ''}</div></div>`).join('')}</div>`; };

// a field whose value is picked from a menu: { name, label, value, options: [[v, l, note]], hint }
export const pickField = x => `<div class="field ab-pickf"><span id="lb-${esc(x.name)}">${esc(x.label)}</span><button type="button" class="input ab-sel" data-sel="${esc(x.name)}" data-v="${esc(x.value ?? '')}" aria-haspopup="listbox" aria-labelledby="lb-${esc(x.name)}"><span>${esc((x.options.find(o => String(o[0]) === String(x.value ?? '')) || x.options[0] || ['', ''])[1])}</span>${icon('down', 'chev')}</button>${x.hint ? `<small class="field-msg">${esc(x.hint)}</small>` : ''}</div>`;
// one listener per root, whatever how often a page draws itself again: the last opts and onPick win
export function wireSelects(A, root, opts, onPick) {
  root._sel = { opts, onPick };
  if (root._selWired) return; root._selWired = true;
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-sel]'); if (!b || !root.contains(b)) return;
    const { opts: o, onPick: f } = root._sel, list = o[b.dataset.sel] || [];
    A.popover(b, list.map(([v, l, note]) => ({ label: l, note, on: String(v) === b.dataset.v, run: () => { b.dataset.v = v; b.querySelector('span').textContent = l; f && f(b.dataset.sel, v, b); } })), { role: 'listbox', alignLeft: true });
  });
}
export const selVal = (root, name) => root.querySelector(`[data-sel="${name}"]`)?.dataset.v ?? '';

// radio rows: [[v, title, sub]]
export const radios = (name, items, on) => `<div class="ab-radios" role="radiogroup">${items.map(([v, t, s]) => `<label class="ab-radio"><input type="radio" name="${esc(name)}" value="${esc(v)}"${v === on ? ' checked' : ''}><span class="two"><span>${esc(t)}</span>${s ? `<small>${esc(s)}</small>` : ''}</span></label>`).join('')}</div>`;

// a connection's state as a tag: on, off, failing, waiting
export const stateTag = s => ({ on: tag('Online', 'pos'), working: tag('Working', 'pos'), connected: tag('Connected', 'pos'), off: tag('Off', 'grey'), paused: tag('Paused', 'grey'), wait: tag('Starting', 'blue'), signin: tag('Signed out', 'cau'), fail: tag('Not answering', 'neg'), update: tag('Update ready', 'blue'), broken: tag('Not working', 'neg') }[s] || tag(s, 'grey'));

// a row inside a card body: lead (icon or avatar), a two-line text, and things at the end
export const line = (lead, title, sub, end = '', a = '') => `<div class="ab-line"${a ? ' ' + a : ''}>${lead || ''}<span class="two ab-grow"><span>${title}</span>${sub ? `<small>${sub}</small>` : ''}</span>${end ? `<span class="ab-end">${end}</span>` : ''}</div>`;

// the board's group rows that fold: <tr class="grp"> with a chevron button
export function wireFolds(root) {
  if (root._folds) return; root._folds = 1;
  root.addEventListener('click', e => {
    const b = e.target.closest('tr.grp button[data-fold]'); if (!b) return;
    const open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', open);
    // round 5: opened rows ease in one after another (owner: folders had no motion); closing is instant, as a folder is
    root.querySelectorAll(`tr[data-in="${CSS.escape(b.dataset.fold)}"]`).forEach((tr, i) => { tr.hidden = !open; if (open) { tr.style.setProperty('--i', Math.min(i, 8)); tr.classList.remove('fold-in'); void tr.offsetWidth; tr.classList.add('fold-in'); } });
  });
}

// the agent an Abilities page shows, kept between pages and visits
export const abAgent = (A, set) => {
  if (set) { try { localStorage.setItem('aq3-ab-agent', set); } catch (e) { /* private mode */ } return set; }
  let a = null; try { a = localStorage.getItem('aq3-ab-agent'); } catch (e) { /* private mode */ }
  return A.agents.includes(a) ? a : A.agents[0];
};

// A.drawer reuses one element, so handlers set with on... by an earlier drawer are cleared first
// o.mark = [root, attr, value]: the row behind the drawer stays highlighted while it is open (audit round 3); remark(root)
// puts the highlight back after the list draws itself again
export const remark = root => { const m = root?._mark; if (!m) return; root.querySelectorAll('tr.on, .on[data-open]').forEach(x => x.classList.remove('on')); root.querySelectorAll(`[${m[0]}]`).forEach(x => { if (x.getAttribute(m[0]) === m[1]) x.classList.add('on'); }); };
export function drawerOf(A, o) {
  const mk = o.mark; if (mk) { const [root, attr, v] = mk; root._mark = [attr, v]; remark(root); const was = o.onClose; o = { ...o, onClose: () => { root._mark = null; root.querySelectorAll('.on[' + attr + ']').forEach(x => x.classList.remove('on')); was && was(); } }; }
  const d = A.drawer(o);
  for (const x of [d, d.querySelector('.drawer-body'), d.querySelector('.drawer-foot')]) if (x) { x.onclick = null; x.onchange = null; x.oninput = null; x.onkeydown = null; }
  // A.drawer hides a foot that was empty when it opened, so a foot painted after loading never showed (audit round 3,
  // "the drawers are thin"): show it whenever it has buttons
  const f = d.querySelector('.drawer-foot');
  if (f) { f._abObs?.disconnect(); f.hidden = !f.innerHTML.trim(); (f._abObs = new MutationObserver(() => { f.hidden = !f.innerHTML.trim(); })).observe(f, { childList: true }); }
  return d;
}

// 21 Dec 2026, the frame's phone contract: the top bar holds actions only (one marked data-main); pickers, search and
// filters sit in the page as the first row under the heading. ctl() draws that row, ctlSearch() its search field,
// wireCtl() wires both after every paint and keeps the caret in the search field when the page draws itself again.
export const ctl = (...parts) => { const p = parts.filter(Boolean).join(''); return p ? `<div class="ab-ctl">${p}</div>` : ''; };
export const ctlSearch = (ph, v = '') => `<label class="search ab-q">${icon('search')}<input type="search" data-abq placeholder="${esc(ph)}" aria-label="${esc(ph)}" value="${esc(v)}" autocomplete="off"></label>`;
export function wireCtl(root, { pick, onSearch } = {}) {
  pick?.wire(root);
  root._abq = onSearch || null;
  if (root._abqWired) return; root._abqWired = true;
  root.addEventListener('input', e => {
    const i = e.target.closest('[data-abq]'); if (!i || !root._abq) return;
    const pos = i.selectionStart; root._abq(i.value.trim().toLowerCase());
    const n = root.querySelector('[data-abq]');
    if (n && n !== document.activeElement) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (err) { /* not a text field */ } }
  });
}
// a name from the engine, written for people: no "hermes-plugin-" prefix, no middle dots
export const plainName = s => String(s || '').replace(/^hermes[-_]plugin[-_]/i, '').replace(/\s*·\s*/g, ', ');
// a slug written for people (audit round 2): google-ads-reports reads "Google Ads reports"; brands and short forms keep
// their own spelling. Show the slug small and second where a person needs it (slugNote).
const WORDS = { google: 'Google', meta: 'Meta', instagram: 'Instagram', facebook: 'Facebook', gmail: 'Gmail', shopify: 'Shopify', shopee: 'Shopee', slack: 'Slack', notion: 'Notion', hubspot: 'HubSpot', github: 'GitHub', telegram: 'Telegram', whatsapp: 'WhatsApp', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn', excel: 'Excel', aqeelos: 'aqeelOS', langfuse: 'Langfuse', ai: 'AI', api: 'API', pdf: 'PDF', seo: 'SEO', url: 'URL', crm: 'CRM', pii: 'PII', mcp: 'MCP', csv: 'CSV', ui: 'UI' };
// what people named a skill or a plugin (labels.json, with the built-in names under it): loadNames reads it once per page
let LABELS = {}; const WROTE = new Map();
export const loadNames = A => A.ui('/labels').then(j => { LABELS = j?.labels || {}; }, () => {});
// a person's own words first, then the plain ones aqeelOS wrote (explain)
export const labelOf = (kind, id) => { const k = `${kind}:${id}`, l = LABELS[k], w = WROTE.get(k); return l || w ? { name: l?.name || w?.title || '', description: l?.description || w?.summary || '' } : null; };
// POST /ui/explain {kind, items: [{id, name, desc}]}: a title and one line in plain words per skill, tool server or plugin, written
// once by a small model and kept. A list waits for the known ones for a moment, so it is drawn once and nothing jumps; what is
// still being written shows the next time the list opens. Call it with the engine's own description, before labelOf replaces it.
export async function explain(A, kind, items, cap = 800) {
  const want = (items || []).filter(i => i.id && (i.name || i.desc) && !WROTE.has(`${kind}:${i.id}`)).map(i => ({ id: String(i.id), name: String(i.name || i.id), desc: String(i.desc || '').slice(0, 600) }));
  const ask = async () => { for (let k = 0; k < want.length; k += 300) { const a = await A.ui('/explain', { body: { kind, items: want.slice(k, k + 300) } }); for (const [id, x] of Object.entries(a?.items || {})) if (x?.title || x?.summary) WROTE.set(`${kind}:${id}`, x); } };
  if (want.length) await Promise.race([ask().catch(() => {}), new Promise(r => setTimeout(r, cap))]);
}
export const friendly = (s, kind) => {
  const named = kind && labelOf(kind, s)?.name; if (named) return named;
  const raw = plainName(s); if (!/^[a-z0-9]+([-_][a-z0-9]+)*$/.test(raw)) return raw;
  const w = raw.split(/[-_]+/).map(x => WORDS[x] || x);
  if (w[0] === w[0].toLowerCase() && !/^aqeelOS$/.test(w[0])) w[0] = w[0].charAt(0).toUpperCase() + w[0].slice(1);
  return w.join(' ').replace(/\bGoogle ads\b/, 'Google Ads').replace(/\bMeta ads\b/, 'Meta Ads');
};
// the friendly name with the slug after it, small, only when they differ
export const nameWithSlug = (s, kind) => { const f = friendly(s, kind), p = plainName(s); return esc(f) + (f !== p ? ` <small class="ab-slug">${esc(p)}</small>` : ''); };
// who has it, said one way on every Abilities page: users = [{id, level}] (level "off" means not using it)
export const sharedWord = (A, users, total) => { const u = (users || []).filter(y => y.level !== 'off'); return !u.length ? 'Nobody' : u.length === total && u.length > 1 ? 'Everyone' : u.length === 1 ? `Only ${A.agentName(u[0].id)}` : u.length > 2 ? `${u.length} agents` : u.map(y => A.agentName(y.id)).join(', '); };

// signing in to an app on its own page. A tab opened after waiting is blocked as a pop-up, so it opens on the click and
// gets its address when the server answers. x: { agent, name, label, tab } (tab: one the caller opened already)
export async function startSignIn(A, b, x, done) {
  const w = x.tab !== undefined ? x.tab : window.open('about:blank', '_blank');
  const j = await A.act(b, () => A.ui('/mcp/start-signin', { body: { agent: x.agent, name: x.name } }));
  const url = String(j?.authorization_url || j?.auth_url || j?.url || '').trim();
  if (!/^https?:\/\//i.test(url)) { w?.close(); if (j && OWN_APP.test(j.error || '') && A.isAdmin()) return ownApp(A, x, done); if (j) A.toast(alone(j.error || 'The app did not give a sign-in page. Try again in a minute'), 'neg'); return; }
  if (w) { w.opener = null; w.location.href = url; } else A.toast('Your browser blocked the sign-in page', 'neg', { label: 'Open It', run: () => window.open(url, '_blank', 'noopener') });
  if (w) A.toast(`Finish on ${x.label}’s page, then come back`);
  const id = j.flow_id || j.id, here = location.hash;
  for (let i = 0; i < 150 && id && location.hash === here; i++) {
    await new Promise(r => setTimeout(r, 2000));
    const s = await A.h('/mcp/oauth/flows/' + encodeURIComponent(id), x.agent, { fresh: true }).catch(() => ({})), st = String(s.status || '');
    if (/complete|success|done|approved/.test(st)) { A.toast(`Signed in to ${x.label}`); return done && done(); }
    if (/fail|error|expired|cancel/.test(st)) return A.toast(`The sign-in did not finish. ${s.error ? dot(s.error) + ' ' : ''}Try again.`, 'neg');
  }
  if (id && location.hash === here) A.toast(`The sign-in to ${x.label} was not finished. Press Sign In to start again`, 'neg');
}

// A service that does not let apps register themselves (Slack, Google, GitHub, Meta) needs an app of the company's own, once:
// its client ID and secret, and the return address to give it. The test is the same as NEEDS_OWN_APP in notify-tools-routes.mjs
const OWN_APP = /client registration|client_id|client id|dynamic(ally)?[ _-]?(client[ _-]?)?regist|registration[ _-]?(is[ _-]?)?not[ _-]?(supported|available|allowed)|registration[ _-]?endpoint/i;
const META = ['Meta', 'https://developers.facebook.com/apps', 'Create an app with the use case Create & manage ads with ads MCP server. Under Facebook Login for Business, Settings, add the return address to Valid OAuth Redirect URIs. The app ID and secret are under App settings, Basic'];
const OWN_HELP = [[/slack/, ['Slack', 'https://api.slack.com/apps', 'Create a new app from scratch. Under OAuth & Permissions add the return address and the permissions the app needs. The client ID and secret are under Basic Information']],
  [/google/, ['Google', 'https://console.cloud.google.com/apis/credentials', 'Create an OAuth client of the kind Web application and add the return address as an authorised redirect URI']],
  [/github/, ['GitHub', 'https://github.com/settings/developers', 'Make a new OAuth app with the return address as its callback URL']], [/meta-ads|facebook/, META]];
export async function ownApp(A, x, done) {
  const [who, link, how] = OWN_HELP.find(([re]) => re.test(String(x.name).toLowerCase()))?.[1] || [x.label, '', 'Create an OAuth app with this service and add the return address to it'];
  const back = await A.ui('/mcp/oauth-redirect', { q: { name: x.name } }).then(j => j.redirect || '', () => '');
  const d = drawerOf(A, { title: esc(`Set up ${x.label} once`), sub: esc(`${who} does not let apps register themselves, so it needs an app of your own`),
    body: `<div class="ab-form">${guide([{ title: esc(`Make an app at ${who}`), say: esc(how), acts: link ? btn(`Open ${who}`, { href: link, blank: 1, icon: 'external', cls: 'btn-sm' }) : '' }, back && { title: 'Give it this return address', body: copyRow('Return address', back) }, { title: 'Paste its client ID and secret here', body: field({ name: 'client_id', label: 'Client ID' }) + field({ name: 'client_secret', label: 'Client secret', type: 'password', hint: 'It is never shown again' }) }])}</div>`,
    foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save and Sign In', { kind: 'dark', act: 'own' })}` });
  wireCopy(A, d);
  d.onclick = async e => {
    const b = e.target.closest('[data-act="own"]'); if (!b) return;
    const v = n => d.querySelector(`[name="${n}"]`).value.trim(); if (!v('client_id')) { d.querySelector('[name="client_id"]').focus(); return A.toast('Paste the client ID first', 'neg'); }
    const tab = window.open('about:blank', '_blank');   // opened on the press itself, or the browser blocks it
    // the engine takes a moment to read the new app before it can give a sign-in page
    if (await A.act(b, async () => { await A.ui('/mcp/oauth-client', { body: { agent: x.agent, name: x.name, client_id: v('client_id'), client_secret: v('client_secret') } }); await new Promise(r => setTimeout(r, 2500)); return 1; }) === undefined) return tab?.close();
    A.closeDrawer(); startSignIn(A, null, { ...x, tab }, done);
  };
}
