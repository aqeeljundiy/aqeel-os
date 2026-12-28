// Between the text on the page and the Markdown in the file: you type in normal text with bold, italic and links, the file stays Markdown.
import { inline } from './code-md.js';
import { esc } from '../fmt.js';

export const rich = t => inline(t).map(s => { const x = esc(s.text); return s.cite ? `<a class="ca-cite" data-cite="${s.cite}" contenteditable="false">[${s.cite}]</a>` : s.link ? `<a href="${esc(s.link)}" target="_blank" rel="noopener noreferrer">${x}</a>` : s.code ? `<code>${x}</code>` : s.bold ? `<strong>${x}</strong>` : s.italic ? `<em>${x}</em>` : x; }).join('');
export const plain = t => inline(t).map(s => (s.cite ? `[${s.cite}]` : s.text)).join('');

const around = (m, t) => { const x = /^(\s*)([\s\S]*?)(\s*)$/.exec(t); return x[2] ? x[1] + m + x[2] + m + x[3] : t; };
export function toMd(n, inside = '') {
  let s = ''; for (const c of n.childNodes) {
    if (c.nodeType === 3) { s += c.data.replace(/\u00a0/g, ' ').replace(/\u200b/g, ''); continue; } if (c.nodeType !== 1 || c.dataset.skip != null) continue; const t = c.tagName;
    if (t === 'BR') s += c.nextSibling ? ' ' : ''; else if (c.dataset.cite) s += `[${c.dataset.cite}]`; else if (/^(B|STRONG)$/.test(t) && !inside) s += around('**', toMd(c, 'b')); else if (/^(I|EM)$/.test(t) && !inside) s += around('*', toMd(c, 'i')); else if (t === 'CODE' && !inside) s += around('`', c.textContent); else if (t === 'A' && c.getAttribute('href') && !inside) { const x = toMd(c, 'a').trim(); if (x) s += `[${x}](${c.getAttribute('href')})`; } else s += (/^(DIV|P)$/.test(t) && s ? ' ' : '') + toMd(c, inside);
  } return inside ? s : s.replace(/\s*\n\s*/g, ' ');
}
export const caretAt = (x, y) => { if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y); const p = document.caretPositionFromPoint?.(x, y); if (!p) return null; const r = new Range(); r.setStart(p.offsetNode, p.offset); return r; };
export const setCaret = (n, end = true) => { const s = getSelection(); s.selectAllChildren(n); if (end) s.collapseToEnd(); else s.collapseToStart(); };
// the Markdown before and after the caret
export function halves(n) { const s = getSelection(); if (!s.rangeCount) return [toMd(n), '']; const r = s.getRangeAt(0), a = r.cloneRange(), b = r.cloneRange(), box = x => { const d = document.createElement('div'); d.append(x); return toMd(d).trim(); }; r.deleteContents(); a.selectNodeContents(n); a.setEnd(r.startContainer, r.startOffset); b.selectNodeContents(n); b.setStart(r.startContainer, r.startOffset); return [box(a.cloneContents()), box(b.cloneContents())]; }
export const atStart = n => { const s = getSelection(); if (!s.isCollapsed || !s.rangeCount) return false; const r = s.getRangeAt(0).cloneRange(); r.selectNodeContents(n); r.setEnd(s.anchorNode, s.anchorOffset); return !r.toString(); };
export const atEnd = n => { const s = getSelection(); if (!s.isCollapsed || !s.rangeCount) return false; const r = s.getRangeAt(0).cloneRange(); r.selectNodeContents(n); r.setStart(s.anchorNode, s.anchorOffset); return !r.toString().trim(); };
