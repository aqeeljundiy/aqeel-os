// Find and replace in a document, and the marks on words that have a comment. Both only paint (CSS highlights), the text stays as it is.
import { ib } from './code-ui.js';
import { btn } from '../ui.js';

const HL = typeof Highlight !== 'undefined' && globalThis.CSS?.highlights;
export const paint = (name, ranges) => { if (!HL) return; if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges)); else CSS.highlights.delete(name); };
const nodes = root => { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentElement.closest('[data-skip]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) }), l = []; let n; while ((n = w.nextNode())) l.push(n); return l; };
// where a quote stands, also when part of it is bold or it runs over 2 paragraphs: spaces do not count
export function rangeOf(root, quote) { const q = String(quote).replace(/\s+/g, ''); if (!q) return null; let t = ''; const at = []; for (const n of nodes(root)) for (let i = 0; i < n.data.length; i++) if (/\S/.test(n.data[i])) { t += n.data[i]; at.push([n, i]); } const k = t.indexOf(q); if (k < 0) return null; const r = new Range(); r.setStart(...at[k]); r.setEnd(at[k + q.length - 1][0], at[k + q.length - 1][1] + 1); return r; }

// o: { paper, replace(list of { i, item, nth }, text) , locked() }. i and item name the block, nth the match in it
export function finder(bar, o) {
  let hits = [], at = 0; bar.innerHTML = `<input class="input" data-q placeholder="Find" aria-label="Find"><span class="cn-dim num" data-n></span>${ib('up', 'The one before (Shift Enter)', '', 'data-f="-1"')}${ib('down', 'The next one (Enter)', '', 'data-f="1"')}<input class="input" data-r placeholder="Replace with" aria-label="Replace with">${btn('Replace', { attrs: 'data-f="one"' })}${btn('Replace All', { attrs: 'data-f="all"' })}${ib('x', 'Close', '', 'data-f="x"')}`;
  const q = bar.querySelector('[data-q]'), r = bar.querySelector('[data-r]'), n = bar.querySelector('[data-n]');
  const now = () => { n.textContent = !q.value ? '' : hits.length ? `${at + 1} of ${hits.length}` : 'Not found'; paint('ca-find', hits); paint('ca-now', hits[at] ? [hits[at]] : []); bar.querySelectorAll('button:not([data-f="x"])').forEach(b => { b.disabled = !hits.length || (/one|all/.test(b.dataset.f) && o.locked()); }); };
  function look() { hits = []; const s = q.value.toLowerCase(); if (s) for (const t of nodes(o.paper)) { const d = t.data.toLowerCase(); for (let i = d.indexOf(s); i >= 0; i = d.indexOf(s, i + s.length)) { const x = new Range(); x.setStart(t, i); x.setEnd(t, i + s.length); hits.push(x); } } at = Math.min(at, Math.max(0, hits.length - 1)); now(); }
  const jump = d => { if (!hits.length) return; at = (at + d + hits.length) % hits.length; now(); hits[at].startContainer.parentElement.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  // the same match in the Markdown of its block: the nth in it
  const place = x => { const b = x.startContainer.parentElement.closest('[data-i]'), li = x.startContainer.parentElement.closest('[data-item]'), box = li || b; return { i: +b.dataset.i, item: li ? +li.dataset.item : null, nth: hits.filter(h => box.contains(h.startContainer)).indexOf(x) }; };
  const api = { look, get open() { return !bar.hidden; }, show(t) { bar.hidden = false; if (t && t.length < 80 && !/\n/.test(t)) q.value = t; at = 0; look(); q.focus(); q.select(); }, close() { bar.hidden = true; hits = []; paint('ca-find', []); paint('ca-now', []); } };
  bar.addEventListener('click', e => { const f = e.target.closest('[data-f]')?.dataset.f; if (!f) return; if (f === 'x') api.close(); else if (f === 'one') o.replace(q.value, r.value, place(hits[at])); else if (f === 'all') o.replace(q.value, r.value, null, hits.length); else jump(+f); });
  q.addEventListener('input', () => { at = 0; look(); }); bar.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); api.close(); } if (e.key === 'Enter' && e.target === q) { e.preventDefault(); jump(e.shiftKey ? -1 : 1); } if (e.key === 'Enter' && e.target === r) { e.preventDefault(); bar.querySelector('[data-f="one"]').click(); } });
  return api;
}
export const swap = (raw, q, to, nth) => { let k = -1; return raw.replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => (nth == null || ++k === nth ? to : m)); };
