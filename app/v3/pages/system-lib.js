// What the System pages share (boards "Apps9 aqeelOS System"): money in rupiah or US dollars (the engine prices in
// dollars; /ui/fx gives the day's rate), a card with a sentence title and a right-hand part, rows inside a card, a side
// column next to the main one, a dark log box, small selects drawn as buttons that open a menu, and the page loader.
import { icon } from '../icons.js';
import { esc, idr, ok, words, alone } from '../fmt.js';
import { groupTitle, needCard } from './needs.js';

// ---------- money: rupiah by default (the boards), dollars when the person picks them; the choice is kept per browser
// (Usage's own switch); without one, what the person picked in Preferences, else what the install shows by default (25 Dec 2026)
export const cur = () => { const own = localStorage.getItem('aq3-cur') || globalThis.AQ?.currency || 'IDR'; return own === 'IDR' ? 'IDR' : 'USD'; };
export const setCur = c => localStorage.setItem('aq3-cur', c === 'USD' ? 'USD' : 'IDR');
let RATE = +localStorage.getItem('aq3-idr') || 16500;
export async function loadRate(A) {
  try { const r = await A.ui('/fx'); if (ok(r?.IDR)) { RATE = r.IDR; localStorage.setItem('aq3-idr', String(r.IDR)); } } catch (e) { /* the last rate stays */ }
  return RATE;
}
// US dollars here means dollars: lib.js usd() follows the account's own choice, so the switch on Usage did nothing for a person whose
// account shows Rupiah (found 23 Dec 2026)
const usd = v => (v === 0 ? '$0' : v < 0.01 ? '< $0.01' : v < 100 ? '$' + v.toFixed(2) : '$' + Math.round(v).toLocaleString('en-US'));
export const money = v => (!ok(v) ? '—' : cur() === 'USD' ? usd(v) : idr(v * RATE));

// ---------- a card: title (a sentence), what sits right of it, the body; flush keeps rows edge to edge
export function box(title, body, o = {}) {
  return `<section class="card${o.cls ? ' ' + o.cls : ''}"${o.id ? ` id="${o.id}"` : ''}>${title != null ? `<div class="card-head"><h3>${title}</h3>${o.right ? `<span class="grow"></span>${o.right}` : ''}</div>` : ''}${o.flush ? body : `<div class="card-body">${body}</div>`}${o.foot ? `<div class="card-foot">${o.foot}</div>` : ''}</section>`;
}
// rows: [{ main, sub, right, a }] inside a card, each a line with an optional second line
export const rows = (list, o = {}) => `<div class="rows${o.cls ? ' ' + o.cls : ''}">${list.map(r => `<${r.tag || 'div'} class="r${r.cls ? ' ' + r.cls : ''}"${r.a ? ' ' + r.a : ''}>${r.lead || ''}<span class="two"><span>${r.main}</span>${r.sub ? `<small>${r.sub}</small>` : ''}</span>${r.right || ''}</${r.tag || 'div'}>`).join('')}</div>`;
// label and value in a card, the board's "Owner   Aqeel" lines
export const kvRows = list => `<div class="sy-kv">${list.filter(Boolean).map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join('')}</div>`;
export const side = (main, aside) => `<div class="sy-split"><div class="stack">${main}</div><div class="stack">${aside}</div></div>`;

// a select drawn as a button: the board's "Asia/Jakarta, UTC+7" and "Can chat" pickers. Wire with wireMenus.
export const pick = (name, label, o = {}) => `<button type="button" class="btn sy-pick${o.cls ? ' ' + o.cls : ''}" data-pick="${esc(name)}"${o.attrs ? ' ' + o.attrs : ''}${o.disabled ? ' disabled' : ''} aria-haspopup="menu" aria-expanded="false">${o.pic || (o.icon ? icon(o.icon) : '')}<span>${esc(label)}</span>${icon('down', 'chev')}</button>`;
// items(name, button) => popover items; each item's run is called as usual
export function wireMenus(A, root, items) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-pick]'); if (!b || !root.contains(b) || b.disabled) return;
    const list = items(b.dataset.pick, b); if (list && list.length) A.popover(b, list, { alignLeft: true });
  });
}

// ---------- a log box, dark as the boards draw it: time, level, part, message
export const LV = /^(\d{4}-\d{2}-\d{2}[ T])?(\d{2}:\d{2}:\d{2})[,.\d]*\s+(?:-\s+)?(DEBUG|INFO|WARNING|WARN|ERROR|CRITICAL|FATAL)\s+(?:-\s+)?([\w.\-]+)?(?::|\s+-)?\s*(.*)$/;
export function logLine(l) {
  const m = LV.exec(l);
  if (!m) return `<div class="sy-ll one"><span class="sy-lm">${esc(l)}</span></div>`;
  const lv = m[3], tone = /ERROR|CRITICAL|FATAL/.test(lv) ? 'e' : /WARN/.test(lv) ? 'w' : lv === 'DEBUG' ? 'd' : '';
  return `<div class="sy-ll${tone ? ' ' + tone : ''}"><span class="sy-lt">${m[2]}</span><span class="sy-lv">${lv === 'WARNING' ? 'WARN' : lv}</span><span class="sy-lc">${esc((m[4] || '').split('.').pop())}</span><span class="sy-lm">${esc(alone(m[5]))}</span></div>`;
}

// grey lines while a part loads, the boards' "While the history loads"
export const skRows = n => `<div class="sy-skrows">${Array.from({ length: n }, (_, i) => `<div><span class="sk" style="width:${[60, 44, 70, 52][i % 4]}%"></span><span class="sk" style="width:${[36, 28, 40, 30][i % 4]}%"></span></div>`).join('')}</div>`;
// the error a part shows when its data did not come
export const failRow = (what, e, retry = true) => `<div class="note sy-fail" data-tone="neg">${icon('warn')}<span>${esc(what)} did not load. ${esc(e?.message || 'The server did not answer.')}</span>${retry ? '<button class="btn" type="button" data-retry>Try Again</button>' : ''}</div>`;
// the warning triangle, the tick and the clock the boards put in front of a row
export const lead = (ic, tone) => `<span class="sy-lead"${tone ? ` data-tone="${tone}"` : ''}>${icon(ic)}</span>`;
export const copy = async (A, text, done = 'Copied') => { try { await navigator.clipboard.writeText(text); A.toast(done); } catch (e) { A.toast('Copying is blocked in this browser. Select the text and copy it.', 'neg'); } };

// ---------- a stacked column chart in the shared .ch look: cols [{x, label, parts:[v...]}], series [{name, c}]
export function stackChart(cols, series, f, o = {}) {
  const max = Math.max(...cols.map(c => c.parts.reduce((s, v) => s + v, 0)), 0) || 1;
  const step = niceStep(max / 4), top = step * Math.ceil(max / step || 1);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  return `<div class="ch sy-ch" style="--h:${o.h || 240}px;--zero:100%">
    <div class="ch-y">${ticks.map(t => `<span style="top:${100 - (t / top) * 100}%">${f(t, true)}</span>`).join('')}</div>
    <div class="ch-plot">${ticks.map(t => `<i class="ch-grid${t === 0 ? ' zero' : ''}" style="top:${100 - (t / top) * 100}%"></i>`).join('')}
      <div class="ch-cols">${cols.map((c, i) => { let y = 0; const tot = c.parts.reduce((s, v) => s + v, 0);
        return `<div class="ch-col" tabindex="0" data-tip="${i}" aria-label="${c.label}: ${f(tot)}"><div class="ch-stack" style="--i:${i}">${c.parts.map((v, k) => { const h = (v / top) * 100, b = y; y += h; return v > 0 ? `<i class="ch-seg" style="bottom:${b}%;height:${h}%;background:${series[k].c}"></i>` : ''; }).join('')}</div></div>`; }).join('')}</div>
      <div class="ch-tip" role="tooltip"></div></div>
    <div class="ch-x">${cols.map(c => `<span>${c.x}</span>`).join('')}</div>
    <div class="legend">${series.map(s => `<span><i style="background:${s.c}"></i>${s.name}</span>`).join('')}</div></div>`;
}
const niceStep = v => { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; };
export function wireChart(root, cols, series, f) {
  const tip = root.querySelector('.ch-tip'); if (!tip) return;
  const show = el => { const c = cols[+el.dataset.tip]; const tot = c.parts.reduce((s, v) => s + v, 0);
    tip.innerHTML = `<b>${c.label}</b>${series.map((s, k) => c.parts[k] ? `<div><i style="background:${s.c}"></i><span>${s.name}</span><span class="num">${f(c.parts[k])}</span></div>` : '').join('')}<div><i></i><span>Total</span><span class="num">${f(tot)}</span></div>`;
    const p = el.parentElement.getBoundingClientRect(), r = el.getBoundingClientRect();
    tip.style.left = Math.min(Math.max(r.left - p.left + r.width / 2, 100), p.width - 100) + 'px'; tip.style.top = '24px'; tip.classList.add('show'); };
  root.querySelectorAll('.ch-col').forEach(el => { el.addEventListener('mouseenter', () => show(el)); el.addEventListener('focus', () => show(el)); el.addEventListener('mouseleave', () => tip.classList.remove('show')); el.addEventListener('blur', () => tip.classList.remove('show')); });
}
// the four series colours: the shared three, then grey for the rest
export const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', '#c4cad6'];
// horizontal bars: [[label, value, sub]], f formats the value
export const hbars = (list, f) => { const m = Math.max(...list.map(x => x[1]), 0) || 1; return `<div class="sy-dist">${list.map(([l, v, sub], i) => `<div class="sy-hb"><div><span>${l}</span><span class="num">${f(v)}</span></div><span class="sy-hbar"><i style="width:${Math.max(1, (v / m) * 100).toFixed(1)}%;background:${SERIES[Math.min(i, 3)]}"></i></span>${sub ? `<small>${sub}</small>` : ''}</div>`).join('')}</div>`; };

// ---------- the new version (23 Dec 2026): what needs a person stands on top of every System page ----------
// "Needs you." and its card; nothing at all when nothing waits. rows as needs.js needCard takes them, or a finished card
export const needBlock = x => { const c = Array.isArray(x) ? needCard(x) : x; return c ? `<div class="sy-need">${groupTitle('Needs you')}${c}</div>` : ''; };
// one dark button at a time: with a repair on top or a panel open, the page bar's own button steps back
export const quietBar = on => document.querySelectorAll('#bar-extra [data-main]').forEach(b => b.classList.toggle('btn-dark', !on));
// the agent picker shows the agent's own picture, so nobody reads the wrong agent's page
export const agentPick = (A, agent, o = {}) => pick('agent', 'Showing ' + A.agentName(agent), { ...o, pic: A.av(agent, 20) });
// what a save bar says: "One change is not saved." or "Three changes are not saved."
export const changesSay = n => `${words(n)} ${n === 1 ? 'change is' : 'changes are'} not saved`;
