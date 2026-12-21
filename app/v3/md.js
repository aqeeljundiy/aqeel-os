// A small, safe Markdown reader for agent replies: the text is escaped first, then headings, lists, quotes, code,
// tables, bold, italics and links are drawn. Links open only http(s), mailto and the app's own #/ addresses.
import { esc } from './fmt.js';

const safeUrl = u => (/^(https?:|mailto:|#\/)/i.test(u) ? u : '');
function inline(s) {
  const codes = [];
  s = s.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, u) => (safeUrl(u) && !u.startsWith('#') ? `<a href="${esc(u)}" target="_blank" rel="noopener">${alt || 'Picture'}</a>` : alt))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => { const h = safeUrl(u.replace(/&amp;/g, '&')); return h ? `<a href="${esc(h)}"${h.startsWith('#') ? '' : ' target="_blank" rel="noopener"'}>${t}</a>` : t; })
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, a, u) => `${a}<a href="${u}" target="_blank" rel="noopener">${u}</a>`)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
}
const isRow = l => /^\s*\|.*\|\s*$/.test(l);
const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

export function md(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    const fence = l.match(/^\s*(```|~~~)\s*([\w+-]*)/);
    if (fence) {
      const body = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++; out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`); continue;
    }
    if (!l.trim()) { i++; continue; }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (isRow(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = cells(l), aligns = cells(lines[i + 1]).map(c => (/^:?-+:$/.test(c) ? (c.startsWith(':') ? 'mid' : 'end') : ''));
      i += 2; const rows = [];
      while (i < lines.length && isRow(lines[i])) rows.push(cells(lines[i++]));
      const numeric = head.map((_, k) => rows.length && rows.every(r => /^[-+]?[\d.,%\s]+$|^$/.test(r[k] || '')));
      const cl = k => aligns[k] || (numeric[k] ? 'end' : '');
      out.push(`<div class="tbl-wrap"><table class="tbl"><thead><tr>${head.map((c, k) => `<th class="${cl(k)}">${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${head.map((_, k) => `<td class="${cl(k)}">${inline(r[k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*>/.test(l)) {
      const q = []; while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${md(q.join('\n'))}</blockquote>`); continue;
    }
    const li = l.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (li) {
      const ordered = /\d/.test(li[2]), items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (m) { items.push(m[3].replace(/^\[([ xX])\]\s+/, (_, x) => (x.trim() ? '☑ ' : '☐ '))); i++; continue; }
        if (lines[i].trim() && /^\s{2,}/.test(lines[i])) { items[items.length - 1] += ' ' + lines[i].trim(); i++; continue; }
        break;
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(x => `<li>${inline(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`); continue;
    }
    const p = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s|^\s*(```|~~~)|^\s*>|^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i]) && !(isRow(lines[i]) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || ''))) p.push(lines[i++]);
    out.push(`<p>${p.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}
