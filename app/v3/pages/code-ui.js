// The parts every page of Code is drawn with (boards "08 Code", 28 Dec 2026): Code's own picture, a step, the files an answer
// changed, a window with a form, the choices for when Code asks, and the message in the middle of an empty place.
// The look is aqeelOS's own (aqeelos.css, chat.css); code.css has only what Code adds (cn-*).
import { icon } from '../icons.js';
import { esc, plural, when } from '../fmt.js';
import { btn, two } from '../ui.js';
import { brandLogo } from '../cues.js';
import { ring, dialog, listMenu } from './chat-ui.js';
import { BRAND, OWN_APP } from '../brand.js';
import { isMac } from './code-api.js';

export const ib = (ic, label, cls = '', attrs = '') => `<button class="icbtn${cls ? ' ' + cls : ''}" type="button" aria-label="${esc(label)}" title="${esc(label)}"${attrs ? ' ' + attrs : ''}>${icon(ic)}</button>`;
export const sm = (label, o = {}) => btn(label, { ...o, cls: 'btn-sm' + (o.cls ? ' ' + o.cls : '') });
export const codeAv = (size = 28) => `<span class="av cn-av" style="--sz:${size}px">${icon('code')}</span>`;
// who answered or works: an agent's own picture, else Code's
export const whoAv = (A, agent, size = 28) => (agent && A.ids[agent] ? A.av(agent, size) : codeAv(size));
export const whoName = (A, agent) => (agent && A.ids[agent] ? A.agentName(agent) : 'Code');
export const pm = (a, d) => (a || d ? `<span class="cn-pm">${a ? `<b>+${a}</b>` : ''}${d ? `<i>−${d}</i>` : ''}</span>` : '');
export const mid = (ic, title, text = '', acts = '', tone = '') => `<div class="cn-mid"><span class="icbox"${tone ? ` data-tone="${tone}"` : ''}>${ic === 'ring' ? ring(20) : icon(ic)}</span><b>${esc(title)}</b>${text ? `<small>${esc(text)}</small>` : ''}${acts ? `<div class="cn-row">${acts}</div>` : ''}</div>`;
export const took = ms => { const s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60); return s < 60 ? s + ' s' : m < 60 ? m + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : '') : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };
export const saveAs = (url, name) => { const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); };
export const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 60) || 'untitled';

// ---------- models: a name people know, its maker's logo ----------
const HARNESS = { claude: 'claude', codex: 'openai', gemini: 'gemini' };
export const modelLogo = (m, size = 16) => brandLogo([m?.name || '', String(m?.id || '').split('::').pop(), HARNESS[m?.harness] || ''].filter(Boolean), size, 'cpu');
// "Claude Opus 5.6 · Claude" is the engine's own way to say it; people read "Opus 5.6"
export const modelName = n => String(n || '').replace(/ · New\b/, '').replace(/ · .*$/, '').replace(/^Claude (?=\w)/, '').replace(/^Default \((.+)\)$/, '$1')
  // a raw id (an answer from a computer that is off now): claude-opus-5-6 reads Opus 5.6
  .replace(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/, (x, a, b, c) => a[0].toUpperCase() + a.slice(1) + ' ' + b + (c ? '.' + c : ''))
  // gpt-6-sol reads GPT 6 Sol, gemini-3.8-flash reads Gemini 3.8 Flash
  .replace(/^(gpt|gemini)-\d[\w.-]*$/, x => x.split('-').map(w => (w === 'gpt' ? 'GPT' : w[0].toUpperCase() + w.slice(1))).join(' ')).trim() || 'Default model';
// two models with one name (one model from two accounts, or in two sizes): the words that tell them apart. The message box says the same
export const twin = (m, l) => {
  if (!m.id && l.length > 1) return 'The usual one';
  if (l.filter(x => modelName(x.name) === modelName(m.name)).length < 2) return '';
  const from = String(m.id).split('::');
  return String(m.name).split(' \u00b7 ').slice(1).join(', ') || (from.length > 1 ? from[0].replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()) : '');
};
export const EFFORT = { none: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' };

// ---------- when Code asks (the computer's own four permission modes) ----------
export const MODES = [
  { id: 'ask', label: 'Ask me', sub: 'Before every command', icon: 'lock' },
  { id: 'auto', label: 'Smart', sub: 'Only before risky commands', icon: 'key' },
  { id: 'plan', label: 'Plan first', sub: 'It writes a plan and changes nothing', icon: 'note' },
  { id: 'full', label: 'Allow all', sub: 'It never asks in this project', icon: 'bolt' },
];
export const modeOf = id => MODES.find(m => m.id === id) || MODES[0];
// "Allow all" lets Code run anything on that computer, so it is confirmed each time it is chosen
export const allowAll = (A, pc) => A.confirm({ title: 'Let Code work without asking?', body: `It can then change files and run any command on ${pc} without asking you first. Choose this only for work you trust.`, yes: 'Allow All', no: 'Cancel', danger: true });

// ---------- an answer's parts ----------
export const stepRow = o => `<div class="cx-step${o.fail ? ' fail' : ''}${o.open ? ' open' : ''}"${o.key != null ? ` data-step="${o.key}"` : ''}><button type="button" class="cx-step-h"${o.body ? ` aria-expanded="${!!o.open}"` : ''}><span class="cx-step-i">${icon(o.ic)}</span><span class="two"><span>${esc(o.name)}</span>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span><span class="cx-step-r">${o.run ? ring(14) : ''}${o.pm || ''}${o.right ? `<span class="num">${esc(o.right)}</span>` : ''}${o.body ? icon('down', 'chev') : ''}</span></button>${o.body ? `<div class="cx-step-b">${o.body}</div>` : ''}</div>`;
export const didBtn = (words, open) => `<button type="button" class="cx-did" data-a="did" aria-expanded="${!!open}"><span>${esc(words)}</span>${icon(open ? 'down' : 'right', 'chev')}</button>`;
export const filesCard = (files, stat, o = {}) => `<div class="cn-files"><div class="cn-files-h"><span>${esc(o.title || plural(files.length, 'file') + ' changed')}</span>${o.review === false ? '' : sm('Review', { kind: 'ghost', attrs: 'data-a="review"' })}${o.undo ? sm('Undo', { kind: 'ghost', attrs: 'data-a="undo"' }) : ''}</div>${files.slice(0, o.all ? 999 : 6).map(f => `<button type="button" class="cn-file" data-a="file" data-f="${esc(f)}">${icon('doc')}<span>${esc(f)}</span>${stat?.[f] ? pm(...stat[f]) : ''}</button>`).join('')}${!o.all && files.length > 6 ? `<button type="button" class="cn-file cn-more" data-a="allfiles"><span>${plural(files.length - 6, 'more file')}</span></button>` : ''}</div>`;

// ---------- windows ----------
export const field = (label, inner, hint = '') => `<label class="field"><span>${esc(label)}</span>${inner}${hint ? `<small class="cn-h">${esc(hint)}</small>` : ''}</label>`;
export const inp = (name, o = {}) => `<input class="input" name="${name}" type="${o.type || 'text'}" value="${esc(o.value || '')}" placeholder="${esc(o.ph || '')}" autocomplete="off" spellcheck="false"${o.max ? ` maxlength="${o.max}"` : ''}${o.focus ? ' autofocus' : ''}>`;
export const area = (name, o = {}) => `<textarea class="input" name="${name}" rows="${o.rows || 5}" placeholder="${esc(o.ph || '')}"${o.focus ? ' autofocus' : ''}>${esc(o.value || '')}</textarea>`;
export const radio = (name, value, label, sub, on) => `<button type="button" class="cn-radio" role="radio" data-radio="${name}" data-v="${esc(value)}" aria-checked="${!!on}"><i></i>${two(esc(label), esc(sub || ''))}</button>`;
export const check = (name, label, on, sub = '') => `<button type="button" class="cn-check" role="checkbox" data-check="${name}" aria-checked="${!!on}"><i>${icon('check')}</i>${two(esc(label), esc(sub))}</button>`;
export const sel = (name, words, ic = '') => `<button type="button" class="input cn-sel" data-sel="${name}" aria-haspopup="menu" aria-expanded="false">${ic ? (ic[0] === '<' ? ic : icon(ic)) : ''}<span>${esc(words)}</span>${icon('down', 'chev')}</button>`;
export const cancel = btn('Cancel', { kind: 'ghost', attrs: 'data-no' });
export const col = inner => `<div class="cn-col2">${inner}</div>`;
// a window: {title, text, body, acts, width, wire(box, end, v)}. v(name) reads a field, a radio or a check. Radios and checks work by themselves.
export function win(o) {
  const w = dialog(`<h3>${esc(o.title)}</h3>${o.text ? `<p>${esc(o.text)}</p>` : ''}${o.body || ''}<div class="dialog-acts">${o.acts ?? cancel}</div>`, (box, end) => {
    if (o.width) box.style.width = `min(${o.width}px, calc(100vw - 32px))`;
    box.addEventListener('click', e => {
      const r = e.target.closest('[data-radio]');
      if (r) { box.querySelectorAll(`[data-radio="${r.dataset.radio}"]`).forEach(x => x.setAttribute('aria-checked', String(x === r))); box.dispatchEvent(new CustomEvent('pick', { detail: r.dataset.radio })); }
      const c = e.target.closest('[data-check]'); if (c) { c.setAttribute('aria-checked', String(c.getAttribute('aria-checked') !== 'true')); box.dispatchEvent(new CustomEvent('pick', { detail: c.dataset.check })); }
    });
    // Enter in a one-line field presses the main button
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input.input') && !e.isComposing) { const b = box.querySelector('.dialog-acts .btn-dark, .dialog-acts .btn-danger'); if (b && !b.disabled) { e.preventDefault(); b.click(); } } });
    const v = name => { const f = box.querySelector(`[name="${name}"]`); if (f) return f.value; const r = box.querySelector(`[data-radio="${name}"][aria-checked="true"]`); if (r) return r.dataset.v; const c = box.querySelector(`[data-check="${name}"]`); return c ? c.getAttribute('aria-checked') === 'true' : undefined; };
    o.wire?.(box, end, v);
  }, { cls: 'cn-dialog' + (o.cls ? ' ' + o.cls : ''), label: o.title, onClose: o.onClose });
  return w;
}
export const pickOne = (b, items, on, run, o = {}) => listMenu(b, items.map(x => ({ ...x, on: x.value === on, run: () => { const s = b.querySelector('span'); if (s) s.textContent = x.short || x.label; run(x.value, x); } })), { width: Math.max(240, b.offsetWidth), ...o });

// ---------- the aqeelOS app: its downloads, checked first so a missing build says so ----------
const LINK = OWN_APP ? BRAND.app.id : 'aqeelos';
export const openApp = `${LINK}://code`;
// a system the install's own app is not made for has no button: it would hand out the aqeelOS app under this install's name
const noMac = OWN_APP && !BRAND.app.os.includes('mac');
export const appFor = noMac ? 'For Windows' : 'For Windows or Mac';
// for a person who sits at a system without an app
export const noAppHere = () => (isMac() ? noMac : /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)) ? `There is no app for ${noMac ? 'Mac or Linux' : 'Linux'} yet.` : '';
const dl = (os, main) => OWN_APP && !BRAND.app.os.includes(os) ? '' : `<a class="btn${main ? ' btn-dark' : ''}" href="/ui/code/download/${os}" data-dl="${os}" download><span>Get It for ${os === 'mac' ? 'Mac' : 'Windows'}</span></a>`;
export const downloads = () => (isMac() && !noMac ? dl('mac', true) + dl('windows') : dl('windows', true) + dl('mac'));
export function wireDownloads(A, el) {
  el.addEventListener('click', async e => {
    const a = e.target.closest('a[data-dl]'); if (!a || a.dataset.ok) return; e.preventDefault();
    const x = await A.act(null, () => A.ui('/code/download/' + a.dataset.dl, { q: { check: 1 } }));
    if (x === undefined) return;
    if (x.ok) { a.dataset.ok = '1'; a.click(); delete a.dataset.ok; } else A.toast('The aqeelOS app for ' + (a.dataset.dl === 'mac' ? 'Mac' : 'Windows') + ' is not ready yet. Ask an admin.', 'neg');
  });
}
export async function sendLink(A) {
  const url = location.origin + location.pathname + '#/code';
  if (navigator.share) { try { await navigator.share({ title: 'aqeelOS', text: 'Open this on your computer to install the aqeelOS app', url }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); A.toast('Link copied. Open it on your computer.'); } catch { A.toast('The browser did not allow copying. The address is ' + url, 'neg'); }
}
// since when a computer is off, in words that fit after its name
export const offSince = pc => (pc.off ? 'Not open to a browser' : pc.last ? 'Off since ' + String(when(pc.last)).replace(/^Yesterday/, 'yesterday') : 'Off');
