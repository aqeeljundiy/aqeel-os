// A reply drawn the way the Formatting board draws it, on top of md.js (the shared, safe Markdown reader): code
// blocks get a head with their language and Copy, task lists real check boxes, "> [!WARNING]" a caution banner, a
// line of links becomes link chips, and pictures in a reply open large. The text is always escaped first (md.js).
import { md } from '../md.js';
import { icon } from '../icons.js';
import { esc } from '../fmt.js';

const CALLOUT = /^\s*>\s*\[!(WARNING|CAUTION|IMPORTANT|NOTE|TIP)\]\s*/i;
export function reply(text) {
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const out = []; let buf = [];
  const flush = () => { if (buf.length) { out.push(prose(buf.join('\n'))); buf = []; } };
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const f = lines[i].match(/^\s*(```|~~~)\s*([\w+#.-]*)\s*$/);
    if (f) {
      flush();
      const body = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith(f[1])) body.push(lines[i++]);
      out.push(`<div class="cx-code"><div class="cx-code-head"><span>${esc(f[2] || 'text')}</span><button type="button" class="cx-copy" data-copy-code>${icon('copy')}<span>Copy</span></button></div><pre><code>${esc(body.join('\n'))}</code></pre></div>`);
      continue;
    }
    if (CALLOUT.test(lines[i])) {
      flush();
      const kind = lines[i].match(CALLOUT)[1].toUpperCase(), q = [lines[i].replace(CALLOUT, '')]; i++;
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      i--;
      const tone = kind === 'NOTE' || kind === 'TIP' ? 'blue' : 'cau';
      out.push(`<p class="note cx-callout" data-tone="${tone}">${icon(tone === 'blue' ? 'note' : 'warn')}<span>${md(q.join('\n').trim()).replace(/^<p>|<\/p>$/g, '')}</span></p>`);
      continue;
    }
    buf.push(lines[i]);
  }
  flush();
  return out.join('');
}
function prose(t) {
  let h = md(t);
  // task lists: md.js marks them with a box character
  h = h.replace(/<li>(☑|☐) /g, (_, b) => `<li class="cx-task">${b === '☑' ? `<span class="cx-cb on">${icon('check')}</span>` : '<span class="cx-cb"></span>'}`);
  h = h.replace(/<(ul|ol)>(<li class="cx-task">)/g, '<$1 class="cx-tasks">$2');
  // a paragraph of links only becomes a row of link chips
  h = h.replace(/<p>((?:\s*<a [^>]+>[^<]*<\/a>\s*[,·]?\s*)+)<\/p>/g, (all, inner) => {
    const links = [...inner.matchAll(/<a ([^>]+)>([^<]*)<\/a>/g)];
    if (links.length < 2) return all;
    return `<div class="cx-links">${links.map(([, at, txt]) => { const href = (at.match(/href="([^"]*)"/) || [])[1] || ''; const ic = href.startsWith('#/') ? 'website' : /docs\.google|sheet|\.csv|\.xlsx/i.test(href + txt) ? 'doc' : 'globe'; return `<a class="cx-link" ${at}>${icon(ic)}<span>${txt.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</span></a>`; }).join('')}</div>`;
  });
  // pictures md.js turned into links open in the viewer
  h = h.replace(/<a href="([^"]+\.(?:png|jpe?g|gif|webp|avif|svg))"[^>]*>([^<]*)<\/a>/gi, (_, u, alt) => `<button type="button" class="cx-pic-inline" data-pic="${u}" data-name="${esc(alt)}"><img src="${u}" alt="${esc(alt)}" loading="lazy"></button>`);
  return h;
}
