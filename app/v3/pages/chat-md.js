// A reply drawn the way the Formatting board draws it, on top of md.js (the shared, safe Markdown reader): code
// blocks get a head with their language and Copy, task lists real check boxes, "> [!WARNING]" a caution banner, a
// line of links becomes link chips, and pictures in a reply open large. The text is always escaped first (md.js).
import { md } from '../md.js';
import { icon } from '../icons.js';
import { esc } from '../fmt.js';
import { attachment, fileChip, pictureHtml } from './chat-media.js';

const CALLOUT = /^\s*>\s*\[!(WARNING|CAUTION|IMPORTANT|NOTE|TIP)\]\s*/i;
export function reply(text, ctx) {
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const out = []; let buf = [];
  const flush = () => { if (buf.length) { out.push(prose(buf.join('\n'), ctx)); buf = []; } };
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
      out.push(`<p class="note cx-callout" data-tone="${tone}">${icon(tone === 'blue' ? 'note' : 'warn')}<span>${prose(q.join('\n').trim(), ctx).replace(/^<p>|<\/p>$/g, '')}</span></p>`);
      continue;
    }
    buf.push(lines[i]);
  }
  flush();
  return out.join('');
}
// Reserve attachment positions before Markdown drops root-relative URLs. Match code
// and whole links first so examples and paths in external links remain untouched.
const REF = /`[^`\n]*`|!?\[([^\]\n]*)\]\(((?:[^()\n]|\([^()\n]*\))+)\)|\[(?:Attached file|Image attached(?: at)?):\s*([^\]\n]+)\]|(^|[\s(])(?:MEDIA:[ \t]*(\/[^\n\x00]{1,2048}?\.(?:png|jpe?g|gif|webp|bmp)(?=$|[\s.,;)!?]))|(?:MEDIA:[ \t]*)?((?:https?:\/\/|#\/agents\/files\/view\/|\/(?!\/))[^\s<>`")\]]+))/gim;
function prose(t, ctx) {
  const slots = [];
  if (ctx?.agent) t = t.replace(/[\u0001\u0002]/g, '').replace(REF, (all, label, link, attached, before, media, bare) => {
    if (all.startsWith('`')) return all;
    const ref = (link || attached || media || bare).trim(), path = bare ? ref.replace(/[.,;:!?]+$/, '') : ref;
    const item = attachment(path, ctx);
    if (!item) return all;
    slots.push({ item, label, literal: all.slice((before || '').length, all.length - ref.length + path.length) });
    return (before || '') + '\u0001' + (slots.length - 1) + '\u0002' + ref.slice(path.length);
  });
  let h = md(t);
  // task lists: md.js marks them with a box character
  h = h.replace(/<li>(☑|☐) /g, (_, b) => `<li class="cx-task">${b === '☑' ? `<span class="cx-cb on"></span>` : '<span class="cx-cb"></span>'}`);
  h = h.replace(/<(ul|ol)>(<li class="cx-task">)/g, '<$1 class="cx-tasks">$2');
  // a paragraph of links only becomes a row of link chips
  h = h.replace(/<p>((?:\s*<a [^>]+>[^<]*<\/a>\s*[,·]?\s*)+)<\/p>/g, (all, inner) => {
    const links = [...inner.matchAll(/<a ([^>]+)>([^<]*)<\/a>/g)];
    if (links.length < 2) return all;
    return `<div class="cx-links">${links.map(([, at, txt]) => { const href = (at.match(/href="([^"]*)"/) || [])[1] || ''; const ic = href.startsWith('#/') ? 'website' : /docs\.google|sheet|\.csv|\.xlsx/i.test(href + txt) ? 'doc' : 'globe'; return `<a class="cx-link" ${at}>${icon(ic)}<span>${txt.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</span></a>`; }).join('')}</div>`;
  });
  // Markdown also finds fences in quotes and code with extra language metadata.
  // Restore those literally. Never inject a component into a tag or attribute.
  return slots.length ? h.replace(/<code>[\s\S]*?<\/code>|<[^>]*>|\u0001(\d+)\u0002/g, (all, i) => {
    if (all.startsWith('<code>')) return all.replace(/\u0001(\d+)\u0002/g, (_, k) => esc(slots[k].literal));
    if (i == null) return all;
    const { item, label } = slots[i];
    ctx.shown?.add(item.path);
    return item.picture ? pictureHtml(item, label) : fileChip(item.path, ctx.agent);
  }) : h;
}
