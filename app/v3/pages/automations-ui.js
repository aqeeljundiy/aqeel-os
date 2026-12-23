// The parts the Automations pages share (boards "Apps9 aqeelOS Automations ..."): a label-and-value card, a switch row
// with its two lines, a dark line to copy, a drop-down that looks like a field, folder colours, money and a working ring.
import { icon } from '../icons.js';
import { esc } from '../fmt.js';
import { toggle, btn } from '../ui.js';
import { usd } from './lib.js';
import { causeOf, accountHref, loginHref } from './needs.js';

export const money = usd;
// Restart Agents asks first (board "The question before Restart Agents", 23 Dec 2026): what stops, for how long, and what comes back by
// itself; Cancel has the focus. The question itself is app.js restartAll; until the frame hands it out as A.restartAll it is asked here in the same words.
export async function restartAgents(A) {
  if (A.restartAll) return A.restartAll();
  if (!await A.confirm({ title: 'Restart every agent?', body: 'It takes about 25 seconds. The schedules then start on time again.', list: [['chat', 'Replies in progress finish first.'], ['phone', 'Chats and channels stop for that time, then reconnect by themselves.'], ['updown', 'Every engine stops and starts again.']], yes: 'Restart All', danger: false })) return;
  const r = await A.act(null, () => A.ui('/gateway/restart', { body: {} })); if (r === undefined) return;
  A.toast(r?.waiting ? `Restarting as soon as ${r.waiting === 1 ? 'the reply in progress finishes' : r.waiting + ' replies in progress finish'}.` : 'Restarting the agents. They are back in about 25 seconds.');
}
// "Sign In Again" for words such as "Shop asked for a new sign-in.": the login those words name, opened on Logins, or the AI accounts; null when
// the words name no sign-in or this person may not repair one. rows: the connections, read once by the page that needs them (23 Dec 2026)
export function signInFor(A, text, rows = []) {
  if (causeOf(text) !== 'signin') return null;
  if (/\b(claude|anthropic|openai|chatgpt|codex|gemini|openrouter|ai account)\b/i.test(text)) return A.can('models') ? { label: 'Sign In Again', href: accountHref(A) } : null;
  if (!A.can('abilities/logins')) return null;
  const said = String(text).toLowerCase(), hit = rows.filter(x => [x.label, x.name, x.service].some(n => String(n || '').length > 2 && said.includes(String(n).toLowerCase())));
  return { label: 'Sign In Again', href: loginHref(A, (hit.find(x => x.status === 'signin') || hit[0])?.key) };
}
export const readLogins = A => (A.can('abilities/logins') ? A.ui('/connections').then(d => d?.rows || [], () => []) : Promise.resolve([]));
// the word "Saved." beside a switch or a choice that saved at once; it goes away by itself
export function saidSaved(at, within = false) {
  if (!at) return;
  (within ? at : at.parentElement).querySelector(':scope > .au-saved')?.remove();
  const s = document.createElement('span'); s.className = 'au-saved'; s.setAttribute('role', 'status'); s.innerHTML = icon('check') + '<span>Saved.</span>';
  within ? at.append(s) : at.before(s); setTimeout(() => s.remove(), 2600);
}
// rows of label and value, the boards' "What it does." card: [[label, html, right]]
export const kvCard = rows => `<div class="au-kv">${rows.filter(Boolean).map(([k, v, r]) => `<div class="au-kv-r"><span class="au-kv-k">${k}</span><span class="au-kv-v">${v}</span>${r ? `<span class="au-kv-x">${r}</span>` : ''}</div>`).join('')}</div>`;
// "Showing" and one agent with its picture, or "Showing all agents": the agent filter of every list here (23 Dec 2026). '' = all agents
const showIn = (A, id) => `${id ? A.av(id, 18) : icon('users')}<span>${esc(id ? 'Showing ' + A.agentName(id) : 'Showing all agents')}</span>${icon('down', 'chev')}`;
export const showing = (A, id, act = 'who') => `<button class="btn au-show" type="button" data-act="${act}" aria-haspopup="listbox">${showIn(A, id)}</button>`;
export function showMenu(A, b, { cur, agents = A.agents, all = true, fn }) {
  const it = id => ({ label: id ? A.agentName(id) : 'All agents', av: id ? A.av(id, 18) : '', on: id === cur, run: () => { if (b.isConnected) b.innerHTML = showIn(A, id); fn(id); } });
  A.popover(b, [...(all ? [it(''), '-'] : []), ...agents.map(it)], { role: 'listbox', alignLeft: true });
}
// a switch with what it does in two lines
export const swRow = (title, sub, on, attrs = '') => `<div class="au-sw"><span class="two"><span>${title}</span>${sub ? `<small>${sub}</small>` : ''}</span>${toggle(on, attrs, String(title).replace(/<[^>]+>/g, ''))}</div>`;
// a dark line with a copy button (an address, a secret, a command)
export const copyLine = (text, shown) => `<div class="au-code"><code>${esc(shown ?? text)}</code><button class="icbtn" type="button" data-copy="${esc(text)}" aria-label="Copy" title="Copy">${icon('copy')}</button></div>`;
// a button that opens a list, drawn like a field (the boards' select): value shown, chevron at the end
export const pick = (label, value, attrs = '') => `<label class="field"><span>${label}</span><button class="input au-pick" type="button" aria-haspopup="listbox" ${attrs}><span>${esc(value)}</span>${icon('down')}</button></label>`;
// the working ring: one turn a second, still when motion is reduced
export const ring = () => '<span class="au-ring" aria-hidden="true"></span>';
export const FOLDER_TONES = ['blue', 'green', 'coral', 'purple', 'amber', 'teal', 'grey'];
export const TONE_NAME = { blue: 'Blue', green: 'Green', coral: 'Coral', purple: 'Purple', amber: 'Amber', teal: 'Teal', grey: 'Grey' };
// copy buttons anywhere inside root
export function wireCopy(A, root, sig) {
  root.addEventListener('click', async e => {
    const c = e.target.closest('[data-copy]'); if (!c) return;
    try { await navigator.clipboard.writeText(c.dataset.copy); A.toast('Copied.'); } catch { A.toast('The browser did not allow copying. Select the text and copy it.', 'neg'); }
  }, sig);
}
// a list picker on a field-like button: items [[value, label, sub]]; calls fn(value)
export function wirePick(A, btn, items, cur, fn) {
  btn.addEventListener('click', () => A.popover(btn, items.map(([v, l, s]) => ({ label: l, note: s, on: v === cur(), run: () => { btn.querySelector('span').textContent = l; fn(v); } })), { role: 'listbox', alignLeft: true }));
}
// the header bar's parts: a narrow search, a filter button that shows its value, and on phones a menu for what does not fit
export const searchHtml = (ph, cls = '') => `<label class="search au-bsearch${cls ? ' ' + cls : ''}">${icon('search')}<input type="search" placeholder="${esc(ph)}" aria-label="${esc(ph)}" autocomplete="off" data-q></label>`;
export const fltBtn = (act, ic, label, value) => `<button class="btn au-flt" type="button" data-act="${act}" aria-haspopup="listbox">${icon(ic)}<span>${label ? `<span class="muted">${esc(label)}</span> ` : ''}<b class="au-bv">${esc(value)}</b></span>${icon('down', 'chev')}</button>`;
export const icLink = (ic, label, href) => `<a class="icbtn bd" href="${esc(href)}" aria-label="${esc(label)}" title="${esc(label)}">${icon(ic)}</a>`;
export const icAct = (ic, label, act, dark) => `<button class="icbtn bd${dark ? ' au-icdark' : ''}" type="button" data-act="${act}" aria-label="${esc(label)}" title="${esc(label)}">${icon(ic)}</button>`;
// search, filters and buttons: on a computer all in the header bar; on a phone the bar keeps icons and the page gets the rest
// inPage: search and filters sit above the content on a computer too, leaving the bar to the page's buttons
// one visit's listeners on the page element and the document: start() drops the previous visit's (also when a page
// draws itself again) and returns the cleanup app.js calls on leaving; on() adds a listener tied to the visit
export const visit = () => { let c = null; return { start() { c?.abort(); const k = c = new AbortController(); return () => k.abort(); }, on: (t, ty, fn) => t.addEventListener(ty, fn, { signal: c.signal }), get sig() { return { signal: c.signal }; } }; };
// search, filters and buttons (frame contract, 21 Dec 2026): search, filters and pickers always sit in the page as the
// first row under the heading; the header bar gets only the page's buttons, the main one marked data-main, and on a
// phone the frame folds the rest into its "⋯" sheet. phone and inPage are kept so older calls still work.
export function tools(A, el, { search, filters = '', buttons = '' }) {
  A.bar(buttons); return search || filters ? `<div class="au-ph-tools au-tools">${search ? searchHtml(search) : ''}${filters}</div>` : '';
}
export const wireSearch = fn => document.querySelectorAll('[data-q]').forEach(i => i.addEventListener('input', () => fn(i.value.trim().toLowerCase())));
// buttons for the header bar: whole buttons; the main one (b.main, or the dark one) carries data-main so the frame keeps it
// on a phone and folds the others into its "⋯" sheet (frame contract, 21 Dec 2026)
export const barBtns = (A, list) => list.filter(Boolean).map(b => b.iconOnly && !A.phone() ? `<button class="icbtn" type="button" data-act="${b.act}" aria-label="${esc(b.label)}" title="${esc(b.label)}"${b.main ? ' data-main' : ''}>${icon(b.icon)}</button>`
  : btn(b.label, { kind: b.kind, icon: b.icon, href: b.href, act: b.act, attrs: b.main || b.kind === 'dark' ? 'data-main' : '' })).join('');
// a name as people write it: "shop-ads" reads "Shop ads", "rina" reads "Rina"
export const nameCase = n => String(n || '').replace(/[-_]+/g, ' ').trim().replace(/^./, c => c.toUpperCase());
// a code's end time as milliseconds, whether the server sent seconds, milliseconds or a date
export const msOf = v => (typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : Date.parse(v) || 0);
