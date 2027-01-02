// The parts every aqeelOS page is built from, drawn from the ElkiyaCraft boards "Apps9 aqeelOS": the page head, the row of
// figures, cards, scopes, tables (two-line rows, sorting, columns that step back on narrow cards), tags, avatars, switches,
// meters, key-value lists for side panels, empty states and grey loading lines.
import { icon, mark } from './icons.js';
import { esc, initials, toneOf } from './fmt.js';

// a page's headline: its state in a few words, one short line under it, and how the page works behind the small i (how is plain text)
export const howBtn = how => `<button class="how" type="button" data-how="${esc(how)}" aria-label="How this page works" aria-haspopup="dialog" aria-expanded="false">${icon('info')}</button>`;
export const head = (title, sub = '', how = '', cls = '') => `<div class="head${cls ? ' ' + cls : ''}">${how ? `<div class="head-t"><h2>${title}</h2>${howBtn(how)}</div>` : `<h2>${title}</h2>`}${sub ? `<p>${sub}</p>` : ''}</div>`;
// a page that counts again after it was drawn changes its headline in place; the i stays
export const setHead = (el, title, sub) => { const h = el.querySelector('.head h2'), p = el.querySelector('.head > p'); if (h) h.textContent = title; if (sub === undefined || !h) return; if (p) { p.textContent = sub; p.hidden = !sub; } else if (sub) h.closest('.head').insertAdjacentHTML('beforeend', `<p>${esc(sub)}</p>`); };

// The row of figures: [{ k, v, chg, tone, href, sub }]
export const stats = cells => `<div class="card stats" style="--n:${cells.length}">${cells.map(c => {
  const tag = c.href ? 'a' : 'div';
  return `<${tag} class="stat"${c.href ? ` href="${esc(c.href)}"` : ''}><span class="k">${c.k}</span><span class="fig"><span class="num${c.tone ? ' ' + c.tone : ''}">${c.v}</span>${c.chg || ''}</span>${c.sub ? `<span class="sub">${c.sub}</span>` : ''}</${tag}>`;
}).join('')}</div>`;
// a change chip: tone pos (green), neg (red) or plain grey
export const chg = (text, tone) => (text ? `<span class="chg"${tone ? ` data-tone="${tone}"` : ''}>${text}</span>` : '');

export function card(title, content, o = {}) {
  return `<section class="card${o.cls ? ' ' + o.cls : ''}"${o.id ? ` id="${o.id}"` : ''}>${title != null ? `<div class="card-head"><h3>${title}</h3>${o.right || ''}</div>` : ''}${o.flush ? content : `<div class="card-body">${content}</div>`}${o.foot ? `<div class="card-foot">${o.foot}</div>` : ''}</section>`;
}
// colour only where something needs you (cau, neg) or is moving right now (go, blue); every other state is plain text
const MOVING = /^(Starting|Running|Working|Publishing|Installing|Loading|Checking|Connecting|Updating|Restarting|In progress|Doing)\b/i;
export const tag = (text, tone) => { const t = (!tone || tone === 'blue') && MOVING.test(text) ? 'go' : tone; return `<span class="tag"${t ? ` data-tone="${t}"` : ''}>${esc(text)}</span>`; };
export const count = (n, hot) => `<span class="count${hot ? ' hot' : ''}">${n}</span>`;
// scopes: a row of chips that pick what a list shows, each with its count: [[value, label, n]]
export const scopes = (name, items, on) => `<div class="scopes" role="tablist" data-scope="${name}">${items.map(([v, l, n]) => `<button type="button" role="tab" class="scope" data-v="${esc(v)}" aria-selected="${v === on}">${esc(l)}${n ? `<span class="cnt">${n}</span>` : ''}</button>`).join('')}</div>`;
export const seg = (name, items, on, label) => `<div class="seg" role="tablist" aria-label="${esc(label || name)}" data-seg="${name}">${items.map(([v, l]) => `<button type="button" role="tab" data-v="${esc(v)}" aria-selected="${v === on}">${l}</button>`).join('')}</div>`;
export const btn = (label, o = {}) => `<${o.href ? 'a' : 'button'} class="btn${o.kind ? ' btn-' + o.kind : ''}${o.cls ? ' ' + o.cls : ''}"${o.href ? ` href="${esc(o.href)}"${o.blank ? ' target="_blank" rel="noopener"' : ''}` : ' type="button"'}${o.act ? ` data-act="${o.act}"` : ''}${o.attrs ? ' ' + o.attrs : ''}${o.title ? ` title="${esc(o.title)}"` : ''}>${o.icon ? icon(o.icon) : ''}<span>${label}</span></${o.href ? 'a' : 'button'}>`;
export const icbtn = (ic, label, o = {}) => `<button class="icbtn${o.ring ? ' bd' : ''}${o.cls ? ' ' + o.cls : ''}" type="button" aria-label="${esc(label)}" title="${esc(label)}"${o.act ? ` data-act="${o.act}"` : ''}${o.attrs ? ' ' + o.attrs : ''}>${icon(ic)}</button>`;
export const searchBox = (placeholder, value = '', id = 'q') => `<label class="search bar-search">${icon('search')}<input type="search" id="${id}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" value="${esc(value)}" autocomplete="off"></label>`;
// an on or off switch; disabled when the person may not change it
export const toggle = (on, attrs = '', label = '') => `<button type="button" role="switch" class="sw" aria-checked="${!!on}"${label ? ` aria-label="${esc(label)}"` : ''} ${attrs}><i></i></button>`;

// An agent's face: their picture, else two letters on their colour
export function avatar(id, name, size = 24, src, state = '') {
  const s = `--sz:${size}px`;
  if (src) return `<span class="av${state ? ' st-' + state : ''}" style="${s}"><img src="${esc(src)}" alt="" loading="lazy"></span>`;
  return `<span class="av" data-tone="${toneOf(id)}" style="${s}">${esc(initials(name || id))}</span>`;
}
export const who = (id, name, sub, src) => `<span class="who">${avatar(id, name, 24, src)}<span class="two"><span>${esc(name)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</span></span>`;

// Tables. cols: [{ l, end, mid, sort: 'num' | 'text', w }]; rows: [{ c: [cell...], a: 'attributes', cls }]
export function table(cols, rows, o = {}) {
  const cls = c => [c.end && 'end', c.mid && 'mid', c.cls].filter(Boolean).join(' ');
  const th = cols.map((c, i) => `<th class="${cls(c)}"${c.w ? ` style="width:${c.w}px"` : ''}${c.sort ? ` data-sort="${c.sort}" data-i="${i}" tabindex="0" aria-sort="none"` : ''}>${c.sort ? `<span>${c.l}</span>${icon('sort', 'srt')}` : c.l}</th>`).join('');
  if (!rows.length && o.empty) return o.empty;
  const body = rows.map(r => `<tr${r.cls ? ` class="${r.cls}"` : ''}${r.a ? ' ' + r.a : ''}>${r.c.map((x, i) => {
    const cell = x && typeof x === 'object' ? x : { h: x };
    return `<td class="${cls(cols[i] || {})}"${cell.v != null ? ` data-v="${esc(cell.v)}"` : ''}>${cell.h ?? ''}</td>`;
  }).join('')}</tr>`).join('');
  return `<div class="tbl-wrap"${o.id ? ` id="${o.id}"` : ''}><table class="tbl${o.cls ? ' ' + o.cls : ''}"><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div>`;
}
export const two = (a, b) => `<span class="two"><span>${a}</span>${b ? `<small>${b}</small>` : ''}</span>`;
export function wireSort(root) {
  root.querySelectorAll('th[data-sort]').forEach(th => {
    if (th.dataset.wired) return; th.dataset.wired = 1;
    const go = () => {
      const tb = th.closest('table').tBodies[0], i = +th.dataset.i, num = th.dataset.sort === 'num';
      const dir = th.getAttribute('aria-sort') === 'descending' ? 1 : -1;
      th.closest('tr').querySelectorAll('th[data-sort]').forEach(x => x.setAttribute('aria-sort', 'none'));
      th.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending');
      const key = r => { const td = r.cells[i]; const v = td?.dataset.v ?? td?.textContent ?? ''; return num ? (v === '' ? -Infinity : +v) : String(v).toLowerCase(); };
      [...tb.rows].sort((a, b) => (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0) * dir).forEach(r => tb.append(r));
    };
    th.addEventListener('click', go);
    th.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}

// List rows and menu choices can move or disappear during a refresh. Keep
// the same control, then its replacement or the next row in reading order.
const controls = el => [...el.querySelectorAll('button:enabled,a[href],input:enabled,[role=menuitem]:not(button,a)')]
  .filter(b => !b.closest('[hidden],[inert],[aria-disabled=true],.ms-sec:not(.open) .ms-pages') && b.offsetWidth);
export function keepFocus(el) {
  let item, at, name;
  const label = b => b.getAttribute('href') || b.getAttribute('aria-label') || b.textContent.trim();
  const remember = e => { item = e.target; at = controls(el).indexOf(item); name = label(item); };
  const restore = new MutationObserver(() => {
    if (!item || !el.isConnected || document.activeElement !== document.body) return;
    const rows = controls(el), next = rows.includes(item) ? item : rows.find(b => label(b) === name) || rows[Math.min(at, rows.length - 1)];
    item = null; next?.focus({ preventScroll: true });
  });
  restore.observe(el, { subtree: true, childList: true });
  el.addEventListener('focusin', remember);
  const leave = e => {
    if (e.relatedTarget && !el.contains(e.relatedTarget)) item = null;
    else queueMicrotask(() => { if (item === e.target && item.isConnected && document.activeElement === document.body && item.offsetWidth && !item.disabled) item = null; });
  };
  el.addEventListener('focusout', leave);
  return () => { restore.disconnect(); el.removeEventListener('focusin', remember); el.removeEventListener('focusout', leave); };
}
export function menuKeys(el) {
  el.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || !['Home','End','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) return;
    if (e.target.matches('textarea,select,[contenteditable]') || e.target.matches('input') && (!e.target.matches('[type=search]') || !['ArrowUp','ArrowDown'].includes(e.key))) return;
    const rows = controls(el).filter(b => !b.matches('input[type=search]'));
    if (!rows.length) return;
    const i = rows.indexOf(e.target), back = ['ArrowUp','ArrowLeft'].includes(e.key);
    const at = e.key === 'Home' ? 0 : e.key === 'End' ? -1 : back ? Math.max(i, 0) - 1 : (i + 1) % rows.length;
    e.preventDefault(); rows.at(at).focus();
  });
  return keepFocus(el);
}

// A limit meter: label, the amount used, "of what", and how full (0..1)
export function meter(label, used, of, f, tone) {
  const lvl = tone || (f > 0.9 ? 'neg' : f > 0.8 ? 'cau' : 'blue');
  return `<div class="meter"><div class="meter-top"><span>${label}</span><span class="num"><b>${used}</b>${of ? ` <small>${of}</small>` : ''}</span></div><span class="meter-bar" data-tone="${lvl}"><i style="--f:${Math.min(1, Math.max(f || 0, 0.01)).toFixed(4)}"></i></span></div>`;
}
export const kv = rows => `<dl class="kv">${rows.filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
export const note = (text, ic = 'key', tone = 'blue') => `<p class="note" data-tone="${tone}">${icon(ic)}<span>${text}</span></p>`;
export const empty = (title, text, ic = 'archive', tone, action = '') => `<div class="empty"><span class="icbox"${tone ? ` data-tone="${tone}"` : ''}>${icon(ic)}</span><b>${title}</b>${text ? `<small>${text}</small>` : ''}${action}</div>`;
// "The chats did not load." the same sentence everywhere; a name keeps its own words ("Kirimdev did not load.")
export const didNotLoad = what => { const w = String(what || 'page').trim(); return `${/^(the|this|your|its|what|who) /i.test(w) ? w[0].toUpperCase() + w.slice(1) : /^[A-Z]/.test(w) ? w : 'The ' + w} did not load`; };
export const tryAgain = (attrs = 'data-retry') => btn('Try Again', { icon: 'refresh', attrs });
// one card in the place of the content, for an empty page and for one that did not load: a title, one or two sentences, its buttons
export const stateCard = (title, text = '', buttons = '') => `<section class="card"><div class="st-card"><h3>${title}</h3>${text ? `<p>${text}</p>` : ''}${buttons ? `<div class="nd-acts">${buttons}</div>` : ''}</div></section>`;
// Failed module imports stay failed in this document, even on a second visit.
const pageChanged = e => globalThis.navigator?.onLine !== false && /(?:failed to fetch|error loading) dynamically imported module|importing a module script failed/i.test(e?.message || e);
export const failBox = (what, err) => pageChanged(err)
  ? stateCard('This page was updated', 'Reload to open the new version.', btn('Reload', { icon: 'refresh', attrs: 'data-reload-page' }))
  : stateCard(esc(didNotLoad(what)), `${esc(whyFailed(err))} Check the connection, then try again.`, tryAgain());
// why a page or a check failed, as one sentence: an error of the server's own is said as that, never as its bare words
export const whyFailed = (e, who = 'The server') => { if (pageChanged(e)) return 'This page was updated. Reload to continue.'; const m = String((typeof e === 'string' ? e : e?.message) || '').trim(); return !m || /\b(ECONNREFUSED|ECONNRESET|ENETUNREACH|ETIMEDOUT|fetch failed|failed to fetch|networkerror|load failed)\b/i.test(m) ? `${who} did not answer.` : /^(server error|internal server error|bad gateway|the server answered \d+)\b/i.test(m) ? `${who} answered with an error.` : m.replace(/[.!?]?$/, '.'); };
export const sk = (w, h) => `<span class="sk" style="width:${w}${typeof w === 'number' ? '%' : ''}${h ? `;height:${h}px` : ''}"></span>`;
// round 12 (board "Apps9 aqeelOS R12 Preloader", owner 22 Dec 2026: "I think a preloader is better"): no grey bars. The aqeelOS
// mark is the loader: its dots light up in turn, column by column, as on the app's opening screen. A waiting card shows a
// small mark and one sentence; a hidden .sk inside it tells snap.js the page is still loading.
// --i spreads the dots over the 18 steps the wave was drawn for, whatever number of dots an install's own mark has
export const preMark = (size = 56) => `<span class="pre-mk" style="--sz:${size}px" aria-hidden="true">${mark('', (i, n) => ` style="--i:${+(i * 18 / n).toFixed(2)}"${i < n / 2 ? ' class="on"' : ''}`)}</span>`;
export const preCard = (words = 'Loading') => `<div class="pre-card" data-loading role="status">${preMark(24)}<span>${words}</span><span class="sk" style="display:none"></span></div>`;
export const skLines = (n, note) => preCard(note || 'Loading');
export const skHead = () => `<div class="head">${sk('min(440px,80%)', 24)}${sk('min(560px,90%)')}</div>`;
export const skStats = n => `<div class="card stats" style="--n:${n}">${'<div class="stat"><span class="sk" style="width:60%"></span><span class="sk" style="width:40%;height:20px;margin-top:8px"></span></div>'.repeat(n)}</div>`;

// ---------- shared parts from the part sheets (apps10_aqeelos_parts.py, 21 Dec 2026) ----------
// the working ring: a faint circle and a quarter that turns (reduced motion: still)
export const working = (size = 16, cls = '') => `<span class="wring${cls ? ' ' + cls : ''}" style="--sz:${size}px" role="status" aria-label="Working"></span>`;
// a banner: tone neg | cau | blue | pos, an icon, one sentence, up to two buttons ({ label, act | href }) and a close cross
export function banner(text, o = {}) {
  const b = x => x ? (x.href ? `<a class="btn btn-sm" href="${esc(x.href)}">${esc(x.label)}</a>` : `<button class="btn btn-sm${x.ghost ? ' btn-ghost' : ''}" type="button" data-act="${esc(x.act || '')}">${esc(x.label)}</button>`) : '';
  return `<div class="bnr" data-tone="${o.tone || 'cau'}"${o.key ? ` data-key="${esc(o.key)}"` : ''} role="status">${icon(o.icon || 'warn')}<span class="bnr-t">${esc(text)}</span>${b(o.action)}${b(o.action2 && { ...o.action2, ghost: true })}${o.close === false ? '' : `<button class="icbtn bnr-x" type="button" data-close aria-label="Dismiss">${icon('x')}</button>`}</div>`;
}
// a labelled field with a hint or an error under it: { name, label, value, type, hint, err, placeholder, attrs, rows }
export function field(x) {
  const id = x.id || 'f-' + x.name, v = esc(x.value ?? ''), bad = x.err ? ' aria-invalid="true"' : '';
  const ctl = x.type === 'textarea' ? `<textarea class="input" id="${id}" name="${x.name}" rows="${x.rows || 3}"${bad} placeholder="${esc(x.placeholder || '')}" ${x.attrs || ''}>${v}</textarea>`
    : `<input class="input" id="${id}" name="${x.name}" type="${x.type || 'text'}" value="${v}"${bad} placeholder="${esc(x.placeholder || '')}" autocomplete="${x.auto || 'off'}" ${x.attrs || ''}>`;
  return `<label class="field${x.err ? ' bad' : ''}" for="${id}"><span>${esc(x.label)}</span>${ctl}<small class="field-msg">${esc(x.err || x.hint || '')}</small></label>`;
}
// six boxes for a sign-in or email code; wireCode joins them into one value and moves along as you type or paste
export const codeBoxes = (name = 'code', n = 6) => `<div class="code-boxes" data-code="${name}">${Array.from({ length: n }, (_, i) => `<input class="input code-box" inputmode="numeric" maxlength="1" autocomplete="${i ? 'off' : 'one-time-code'}" aria-label="Digit ${i + 1}">`).join('')}<input type="hidden" name="${name}"></div>`;
export function wireCode(root, done) {
  root.querySelectorAll('.code-boxes').forEach(box => {
    const ins = [...box.querySelectorAll('.code-box')], hid = box.querySelector('input[type=hidden]');
    const sync = () => { hid.value = ins.map(i => i.value).join(''); if (hid.value.length === ins.length && done) done(hid.value); };
    ins.forEach((inp, i) => {
      inp.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(-1); if (inp.value && ins[i + 1]) ins[i + 1].focus(); sync(); });
      inp.addEventListener('keydown', e => { if (e.key === 'Backspace' && !inp.value && ins[i - 1]) ins[i - 1].focus(); });
      inp.addEventListener('paste', e => { const t = (e.clipboardData?.getData('text') || '').replace(/\D/g, ''); if (!t) return; e.preventDefault(); t.slice(0, ins.length - i).split('').forEach((c, k) => { ins[i + k].value = c; }); (ins[Math.min(i + t.length, ins.length - 1)]).focus(); sync(); });
    });
  });
}
// a numbered step list: [{ say, done }]
export const steps = list => `<ol class="nsteps">${list.map((s, i) => `<li${s.done ? ' class="done"' : ''}><i>${s.done ? icon('check') : i + 1}</i><span>${s.say}</span></li>`).join('')}</ol>`;
// a key hint: "Ctrl K"
export const keys = k => `<kbd>${esc(k)}</kbd>`;

// ---------- shared parts of the new version (boards "05 Before and After" and the file "aqeelOS | New Version", 23 Dec 2026) ----------
// rare settings folded away under one row that says what is in it; the content stays in the page, so search and links still find it
export const fold = (title, sub, body, o = {}) => `<details class="card fold"${o.id ? ` id="${o.id}"` : ''}${o.open ? ' open' : ''}><summary><span class="two"><span>${title}</span>${sub ? `<small>${sub}</small>` : ''}</span>${o.right || ''}${icon('right', 'chev')}</summary><div class="fold-body">${body}</div></details>`;
// a table's row on a phone: picture, name with its tag, one or two small lines, buttons. Put them in <div class="rows">
export const prow = ({ pic = '', name, tag: tg = '', lines = [], acts = '', end = '', attrs = '' }) => `<div class="nd-prow r"${attrs ? ' ' + attrs : ''}>${pic}<div class="nd-b"><span class="nd-n"><span>${name}</span>${tg}</span>${lines.filter(Boolean).map(l => `<small>${l}</small>`).join('')}${acts ? `<span class="nd-acts">${acts}</span>` : ''}</div>${end}</div>`;
// the row above a list: search, agent, filters 8 px apart, sort, and what stands on the right (List then Grid)
export const toolrow = (left, right = '') => `<div class="toolrow">${left}${right ? `<span class="grow"></span>${right}` : ''}</div>`;
// typed text waits for Save: the bar shows only after a change and goes away once it is saved or discarded. Switches and single choices never use it.
// const bar = saveBar(el, { save: async () => ok, discard: () => {} }); bar.set(true) after a change. save returns undefined when it failed (A.act)
export function saveBar(host, { say = 'You have changes that are not saved', yes = 'Save', save, discard }) {
  let el = null;
  const set = (on, words) => {
    if (!on) { el?.remove(); el = null; return; }
    if (!el) {
      el = document.createElement('div'); el.className = 'savebar'; el.setAttribute('role', 'status');
      el.innerHTML = `<span></span>${btn('Discard', { attrs: 'data-discard' })}${btn(yes, { kind: 'dark', attrs: 'data-save' })}`;
      el.querySelector('[data-discard]').onclick = () => { set(false); discard?.(); };
      el.querySelector('[data-save]').onclick = async e => { const b = e.currentTarget; b.disabled = true; b.classList.add('busy'); const ok = await save(b); if (el) { b.disabled = false; b.classList.remove('busy'); } if (ok !== undefined && ok !== false) set(false); };
      host.append(el);
    }
    el.firstElementChild.textContent = words || say;
  };
  return { set, get on() { return !!el; } };
}
// a time as people type it: 7, 730, 7.30, 07:30 -> 07:30; '' when it is no time
export function typedTime(v) {
  const m = /^\s*(\d{1,2})(?:[:.\s]?(\d{2}))?\s*$/.exec(String(v || '')); if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return '';
  return m[1].padStart(2, '0') + ':' + (m[2] || '00');
}
const USUAL = ['06:00', '07:00', '08:00', '09:00', '10:00', '12:00', '15:00', '17:00', '18:00', '21:00'];
const TIMES = Array.from({ length: 48 }, (_, i) => String(Math.floor(i / 2)).padStart(2, '0') + ':' + (i % 2 ? '30' : '00'));
// the time list at a button (New schedule, and a line's AI hours since 28 Dec 2026): the usual hours first, a field for any other
// time, and every half hour behind the last row (board "New schedule, the time list")
export function pickTime(A, p, cur, set, usual = USUAL) {
  const l = usual.includes(cur) ? usual : [...usual, cur].sort();
  const pop = A.popover(p, [...l.map(t => ({ label: t, on: t === cur, run: () => set(t) })), '-', { label: 'Other times, by half hour', sub: 1, run: () => setTimeout(() => A.popover(p, TIMES.map(t => ({ label: t, on: t === cur, run: () => set(t) })), { role: 'listbox', alignLeft: true, title: 'At what time?' }), 0) }], { role: 'listbox', alignLeft: true, search: 'Type a time, such as 07:30', title: 'At what time?', cls: 'au-times' });
  const f = pop?.querySelector('.pop-search input'); if (!f) return;
  f.type = 'text'; f.inputMode = 'numeric'; f.previousElementSibling.outerHTML = icon('calendar');
  // a full time sets itself with Enter, or with the row that says it; the list itself does not shrink to the letters typed
  const say = document.createElement('button'); say.type = 'button'; say.className = 'pop-item'; say.hidden = true; f.closest('label').after(say);
  say.onclick = e => { e.stopPropagation(); go(); };
  const go = () => { const t = typedTime(f.value); if (!t) return; p.click(); set(t); };
  f.addEventListener('input', () => { const t = typedTime(f.value); pop.querySelectorAll('.pop-item').forEach(b => { b.hidden = false; }); say.hidden = !t; say.innerHTML = `<span>${esc(t ? 'Set ' + t : '')}</span>`; });
  f.addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault(); e.stopImmediatePropagation(); if (typedTime(f.value)) go(); else if (f.value) A.toast('Write a time such as 07:30', 'neg'); }, true);
}

// Closing search restores focus before Chrome dispatches the default edit.
export function takeEnter(e) {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return false;
  e.preventDefault(); return true;
}
