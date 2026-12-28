// What changed between two texts: which blocks of a document, and which words inside one block.
import { parse, source } from './code-md.js';

const same = (a, b, eq) => { const n = a.length, m = b.length, w = m + 1, t = new Uint16Array((n + 1) * w); for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * w + j] = eq(a[i], b[j]) ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]); const out = []; let i = 0, j = 0; while (i < n && j < m) if (eq(a[i], b[j])) out.push([i++, j++]); else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++; else j++; return out; };
export const srcOf = b => (b.type === 'ul' || b.type === 'ol' ? b.items.map((t, i) => (b.type === 'ol' ? `${i + 1}. ` : '- ') + t).join('\n') : b.type === 'code' ? '```\n' + b.text + '\n```' : b.type === 'hr' ? '---' : source(b));
const key = b => b.type + '|' + srcOf(b).replace(/\s+/g, ' ').trim();

// [{ i: the block in the new text (null when it was taken away), at: where a taken one stood, was: source or '', b: old block, is: source or '' }]
export function blockDiff(before, after) {
  const a = parse(before), b = parse(after), ka = a.map(key), kb = b.map(key), pairs = [...same(ka, kb, (x, y) => x === y), [a.length, b.length]], out = []; let i = 0, j = 0;
  for (const [x, y] of pairs) { const n = Math.max(x - i, y - j); for (let k = 0; k < n; k++) { const o = i + k < x ? a[i + k] : null, w = j + k < y ? b[j + k] : null; out.push({ i: w ? j + k : null, at: Math.min(j + k, y), was: o ? srcOf(o) : '', b: o, is: w ? srcOf(w) : '' }); } i = x + 1; j = y + 1; }
  return out;
}

// [['=' | '-' | '+', text] ...] by words. Changes with almost nothing between them are one change
export function wordDiff(a, b) {
  const W = /\s+|[,.;!?]+(?=\s|$)|\S+?(?=[,.;!?]*(?:\s|$))/g, wa = a.match(W) || [], wb = b.match(W) || []; if (wa.length > 900 || wb.length > 900) return [['-', a], ['+', b]]; const out = [], put = (k, t) => { if (!t) return; const l = out.at(-1); if (l && l[0] === k) l[1] += t; else out.push([k, t]); }; let i = 0, j = 0;
  for (const [x, y] of [...same(wa, wb, (p, q) => p === q), [wa.length, wb.length]]) { put('-', wa.slice(i, x).join('')); put('+', wb.slice(j, y).join('')); if (x < wa.length) put('=', wa[x]); i = x + 1; j = y + 1; }
  const m = []; for (let k = 0; k < out.length; k++) { const [t, s] = out[k], thin = t === '=' && k && k < out.length - 1 && s.trim().split(/\s+/).filter(Boolean).length < 2 && s.trim().length < 5; if (!thin && t === '=') { m.push(['=', s]); continue; } let d = m.at(-1)?.[0] === '=' || !m.length ? null : m.splice(m.at(-1)[0] === '+' && m.at(-2)?.[0] === '-' ? -2 : -1); const del = (d?.filter(x => x[0] === '-').map(x => x[1]).join('') || '') + (t !== '+' ? s : ''), ins = (d?.filter(x => x[0] === '+').map(x => x[1]).join('') || '') + (t !== '-' ? s : ''); if (del) m.push(['-', del]); if (ins) m.push(['+', ins]); }
  return m;
}
