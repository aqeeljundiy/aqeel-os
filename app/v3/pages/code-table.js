// A table you can type in, like a small spreadsheet: pick a cell and type, arrows and Enter move, formulas (=SUM(B2:B9), =B2*C2),
// sorted, filtered or grouped without changing the file. Used by code-data.js.
import { esc, plural } from '../fmt.js';
import { icon } from '../icons.js';
import { btn } from '../ui.js';

export const asNumber = v => { if (typeof v === 'number') return v; const s = String(v ?? '').trim().replace(/[,$€£%\s]/g, ''); return s !== '' && !isNaN(s) ? Number(s) : null; };
export const colName = i => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
const colAt = s => s.toUpperCase().split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const FN = { SUM: a => a.reduce((x, y) => x + y, 0), AVERAGE: a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0), COUNT: a => a.length, MIN: a => (a.length ? Math.min(...a) : 0), MAX: a => (a.length ? Math.max(...a) : 0) };

export function evaluate(formula, rows, seen = new Set()) {
  const src = String(formula).slice(1); let p = 0;
  const cell = (c, r) => { const key = c + ':' + r; if (seen.has(key)) throw Error('loop'); const v = rows[r]?.[c]; if (typeof v === 'string' && v.startsWith('=')) return asNumber(evaluate(v, rows, new Set(seen).add(key))) ?? bad(); return asNumber(v); };
  const bad = () => { throw Error('bad'); };
  const range = (a, b) => { const [, c1, r1] = /^([A-Z]+)(\d*)$/i.exec(a), [, c2, r2] = /^([A-Z]+)(\d*)$/i.exec(b), x = [colAt(c1), colAt(c2)].sort((i, j) => i - j), y = [r1 ? r1 - 1 : 1, r2 ? r2 - 1 : rows.length - 1].sort((i, j) => i - j), out = []; for (let c = x[0]; c <= x[1]; c++) for (let r = y[0]; r <= Math.min(y[1], rows.length - 1); r++) { const v = cell(c, r); if (v != null) out.push(v); } return out; };
  const ws = () => { while (src[p] === ' ') p++; };
  function atom() {
    ws(); if (src[p] === '(') { p++; const v = expr(); ws(); if (src[p++] !== ')') bad(); return v; } if (src[p] === '-') { p++; return -atom(); }
    const m = /^(\d+(\.\d+)?)|^([A-Z]+)\s*\(|^([A-Z]+\d*)(\s*:\s*([A-Z]+\d*))?/i.exec(src.slice(p)); if (!m) bad(); p += m[0].length;
    if (m[1]) return Number(m[1]);
    if (m[3]) { const f = FN[m[3].toUpperCase()] || bad(), l = []; ws(); while (src[p] !== ')') { if (p >= src.length) bad(); const r = /^([A-Z]+\d*)\s*:\s*([A-Z]+\d*)/i.exec(src.slice(p)); if (r) { p += r[0].length; l.push(...range(r[1], r[2])); } else l.push(expr()); ws(); if (src[p] === ',' || src[p] === ';') p++; ws(); } p++; return f(l); }
    const one = /^([A-Z]+)(\d+)$/i.exec(m[4]); if (m[5] || !one) bad(); return cell(colAt(one[1]), one[2] - 1) ?? 0;
  }
  function term() { let v = atom(); for (;;) { ws(); const o = src[p]; if (o !== '*' && o !== '/') return v; p++; const r = atom(); v = o === '*' ? v * r : v / r; } }
  function expr() { let v = term(); for (;;) { ws(); const o = src[p]; if (o !== '+' && o !== '-') return v; p++; const r = term(); v = o === '+' ? v + r : v - r; } }
  try { const v = expr(); ws(); if (p < src.length) bad(); return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : '#ERR'; } catch (e) { return '#ERR'; }
}
// in the file row 1 is the line with the names, as Excel counts; on screen row 1 is the first row of numbers. Formulas are written as you see them
const shift = (f, n) => (String(f).startsWith('=') ? f.replace(/\b([A-Z]{1,3})(\d+)\b(?!\s*\()/gi, (_, c, r) => c + (+r + n)) : f);
export const value = (v, rows) => (typeof v === 'string' && v.startsWith('=') ? evaluate(v, rows) : v ?? '');
// a row with a sum, an average and so on is about the others: it stays at the end and is not counted with them
export const isTotal = r => r.some(v => /^=(SUM|AVERAGE|COUNT|MIN|MAX)\(/i.test(v));
export const order = (rows, c, dir) => rows.map((_, i) => i).slice(1).sort((a, b) => { const t = isTotal(rows[a]) - isTotal(rows[b]); if (t) return t; const x = value(rows[a][c], rows), y = value(rows[b][c], rows), i = asNumber(x), j = asNumber(y); return x === '' ? 1 : y === '' ? -1 : (i != null && j != null ? i - j : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir; });
export const isNumbers = (rows, c) => { let n = 0, all = 0; for (let i = 1; i < rows.length && i < 300; i++) { const v = value(rows[i][c], rows); if (v !== '') { all++; if (asNumber(v) != null) n++; } } return n > 0 && n >= all / 2; };

// host: a box that scrolls. o: { rows(), locked(), change(fn) runs fn as one step you can undo, col(button, c), row(button, r), cell(r, c), see: { filter, sort: { c, dir }, group } }
export function grid(host, o) {
  let at = { r: 1, c: 0 }, limit = 300, ed = null; host.tabIndex = 0; const V = o.see, rows = o.rows;
  function draw() {
    const R = rows(), head = R[0] || [], f = V.filter.trim().toLowerCase(), nums = head.map((_, c) => isNumbers(R, c)), keep = host.scrollTop, left = host.scrollLeft, had = host.contains(document.activeElement); ed = null; const done = () => { host.scrollTo(left, keep); if (had) host.focus({ preventScroll: true }); };
    if (V.group != null && head[V.group] !== undefined) { groups(R, head, nums); return done(); }
    let list = V.sort ? order(R, V.sort.c, V.sort.dir) : R.map((_, i) => i).slice(1); if (f) list = list.filter(i => R[i].some(v => String(value(v, R)).toLowerCase().includes(f)));
    const all = list.length, free = !f && !V.sort ? Math.max(R.length + 1, 11) : R.length; list = list.slice(0, limit); at.c = Math.min(at.c, head.length - 1);
    const line = (i, r) => `<tr data-r="${i}"${r ? '' : ' class="ca-free"'}><td class="ca-rn"><button type="button" data-row="${i}" tabindex="-1" aria-label="Row ${i}"${r ? '' : ' disabled'}>${i}</button></td>${head.map((_, c) => { const raw = r?.[c] ?? '', v = String(value(raw, R)); return `<td data-c="${c}" class="${nums[c] ? 'n' : ''}${i === at.r && c === at.c ? ' on' : ''}${v === '#ERR' ? ' ca-err' : ''}"${String(raw).startsWith('=') ? ` title="${esc((v === '#ERR' ? 'This formula does not work: ' : '') + shift(raw, -1))}"` : ''}>${esc(v)}</td>`; }).join('')}</tr>`;
    host.innerHTML = `<table role="grid" aria-label="The table"><thead><tr><th aria-label="Row"></th>${head.map((k, c) => `<th class="${nums[c] ? 'n' : ''}"><button type="button" data-col="${c}" tabindex="-1" aria-haspopup="menu" aria-expanded="false" title="${esc(k)}, column ${colName(c)}"><span>${esc(k) || 'No name'}</span>${V.sort?.c === c ? icon(V.sort.dir > 0 ? 'up' : 'down') : ''}</button></th>`).join('')}</tr></thead><tbody>${list.map(i => line(i, R[i])).join('')}${all <= limit ? Array.from({ length: Math.max(0, free - R.length) }, (_, i) => line(R.length + i)).join('') : ''}</tbody></table>${!all && f ? '<p class="ca-tmsg">No row has these words</p>' : ''}${all > limit ? `<p class="ca-tmsg">${btn(`Show ${Math.min(500, all - limit)} More Rows`, { attrs: 'data-morerows' })} <span>${limit} of ${plural(all, 'row')} shown</span></p>` : ''}`;
    done();
  }
  function groups(R, head, nums) {
    const g = V.group, m = new Map(); for (const r of R.slice(1)) { if (isTotal(r)) continue; const k = String(value(r[g], R)), e = m.get(k) || { n: 0, s: head.map(() => 0) }; e.n++; head.forEach((_, c) => { if (nums[c] && c !== g) e.s[c] += asNumber(value(r[c], R)) || 0; }); m.set(k, e); }
    const cs = head.map((_, c) => c).filter(c => nums[c] && c !== g);
    host.innerHTML = `<table class="ca-grp"><thead><tr><th>${esc(head[g])}</th><th class="n">Rows</th>${cs.map(c => `<th class="n">Total ${esc(head[c])}</th>`).join('')}</tr></thead><tbody>${[...m].map(([k, e]) => `<tr><td>${esc(k) || 'Empty'}</td><td class="n">${e.n}</td>${cs.map(c => `<td class="n">${Math.round(e.s[c] * 100) / 100}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="ca-tmsg">${btn('Show Every Row', { attrs: 'data-ungroup' })} <span>These are totals. The file has not changed.</span></p>`;
  }
  const td = (r = at.r, c = at.c) => host.querySelector(`tr[data-r="${r}"] td[data-c="${c}"]`);
  function pick(r, c, see = true) { td()?.classList.remove('on'); at = { r, c }; const t = td(); t?.classList.add('on'); if (see) t?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  function step(dr, dc) { const l = [...host.querySelectorAll('tbody tr[data-r]')], i = l.findIndex(x => +x.dataset.r === at.r), n = l[Math.max(0, Math.min(l.length - 1, i + dr))], w = rows()[0].length; if (n) pick(+n.dataset.r, Math.max(0, Math.min(w - 1, at.c + dc))); }
  function set(r, c, v) { const R = rows(); r = Math.min(r, R.length); if (String(R[r]?.[c] ?? '') === v) return r; o.change(() => { if (!R[r]) R[r] = R[0].map(() => ''); R[r][c] = v; }); return r; }
  function edit(first) {
    if (o.locked()) return o.busy(); const t = td(); if (!t || ed) return; const { r, c } = at, was = shift(String(rows()[r]?.[c] ?? ''), -1); let over = false;
    t.insertAdjacentHTML('beforeend', `<input class="ca-ci" value="${esc(first ?? was)}" aria-label="${esc(rows()[0][c])}, row ${r}" autocomplete="off" spellcheck="false">`); ed = t.lastElementChild; ed.focus({ preventScroll: true }); if (first != null) ed.setSelectionRange(first.length, first.length); else ed.select();
    const end = (keep, dr = 0, dc = 0, back) => { if (over) return; over = true; const v = shift(ed?.value.trim() ?? was, 1); ed = null; if (keep) at.r = set(r, c, v); draw(); if (dr || dc) step(dr, dc); else pick(at.r, at.c, false); if (back) host.focus({ preventScroll: true }); };
    ed.onkeydown = e => { e.stopPropagation(); if (e.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); end(true, e.shiftKey ? -1 : 1, 0, true); } else if (e.key === 'Tab') { e.preventDefault(); end(true, 0, e.shiftKey ? -1 : 1, true); } else if (e.key === 'Escape') { e.preventDefault(); end(false, 0, 0, true); } };
    ed.onblur = () => end(true);
  }
  host.addEventListener('mousedown', e => { if (ed && !ed.contains(e.target) && e.target !== ed && host.contains(e.target)) { e.preventDefault(); ed.blur(); host.focus({ preventScroll: true }); } });
  host.addEventListener('click', e => {
    const b = e.target.closest('button'), t = e.target.closest('td[data-c]'); if (e.target.classList?.contains('ca-ci')) return;
    if (b?.dataset.col != null) return o.col(b, +b.dataset.col); if (b?.dataset.row != null) return o.row(b, +b.dataset.row); if (b && 'morerows' in b.dataset) { limit += 500; return draw(); } if (b && 'ungroup' in b.dataset) return o.ungroup();
    if (t) { const r = +t.parentElement.dataset.r, c = +t.dataset.c, same = r === at.r && c === at.c; pick(r, c, false); host.focus({ preventScroll: true }); if (same && (e.detail > 1 || matchMedia('(hover: none)').matches)) edit(); }
  });
  host.addEventListener('dblclick', e => { if (e.target.closest('td[data-c]') && !ed) edit(); });
  host.addEventListener('contextmenu', e => { const t = e.target.closest('td[data-c]'); if (!t || ed || o.locked()) return; e.preventDefault(); pick(+t.parentElement.dataset.r, +t.dataset.c, false); o.cell(t, at.r, at.c); });
  host.addEventListener('keydown', e => {
    if (ed || e.target.closest('button') || V.group != null) return; const k = e.key, mod = e.ctrlKey || e.metaKey, mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageDown: [15, 0], PageUp: [-15, 0] }[k];
    if (mv && !mod) { e.preventDefault(); return step(...mv); } if (k === 'Tab') { const w = rows()[0].length, out = e.shiftKey ? at.c === 0 : at.c === w - 1; if (out) return; e.preventDefault(); return step(0, e.shiftKey ? -1 : 1); }
    if (k === 'Enter' || k === 'F2') { e.preventDefault(); return edit(); } if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); if (o.locked()) return o.busy(); if (rows()[at.r]) { set(at.r, at.c, ''); draw(); } return; }
    if (k.length === 1 && !mod && !e.altKey) { e.preventDefault(); edit(k); }
  });
  host.addEventListener('copy', e => { if (ed || V.group != null) return; e.preventDefault(); e.clipboardData.setData('text/plain', String(value(rows()[at.r]?.[at.c], rows()))); });
  // a piece of a spreadsheet: tabs between the columns, a line for each row
  host.addEventListener('paste', e => {
    if (ed || V.group != null) return; const x = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, ''); if (!x) return; e.preventDefault(); if (o.locked()) return o.busy(); const l = x.split('\n').map(y => y.split('\t')), R = rows(), r0 = Math.min(at.r, R.length);
    o.change(() => { l.forEach((y, i) => { const r = R[r0 + i] ||= R[0].map(() => ''); y.forEach((v, j) => { if (at.c + j < R[0].length) r[at.c + j] = shift(v.trim(), 1); }); }); }); draw();
  });
  return { draw, pick, edit, get at() { return at; }, focus: () => host.focus({ preventScroll: true }), get typing() { return !!ed; } };
}
