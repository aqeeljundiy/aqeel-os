// The small picture and the line under the name of an artifact's card (board "Artifacts"): the first slide, the first lines of a
// document, the first screen of a design, the bars of a chart, a picture. Read when the card comes into view, kept until it changes.
import { esc, plural } from '../fmt.js';
import { icon } from '../icons.js';
import { slideBlock, ratioOf } from './code-deck-render.js';
import { kindOf, typeOf, inside, parseCsv, isVideo, isPic } from './code-art-kit.js';

const words = md => (md.replace(/^---[\s\S]*?---/, '').match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || []).length;

const none = o => `<span class="ca-t-ic">${icon(kindOf(o).ic)}</span>`;

// { html, sub, wire(el) }
export async function thumb(K, o) {
  const type = typeOf(o);
  if (type === 'deck') {
    let d; try { d = JSON.parse(await K.read(o.path)); } catch (e) { return { html: none(o), sub: 'Slides' }; }
    const n = d.slides?.length || 0; if (!n) return { html: none(o), sub: 'No slides yet' };
    await Promise.all([d.slides[0].image, d.slides[0].background, ...(d.slides[0].items || []).map(x => x?.src)].map(x => inside(o, x?.src || x)).filter(Boolean).map(p => K.url(p).catch(() => {})));
    return { html: `<div class="ca-t-deck${ratioOf(d) < 1.2 ? ' tall' : ''}" style="aspect-ratio:${ratioOf(d)}" inert>${slideBlock(d.slides[0], { index: 0, total: n, deck: d, ds: K.ds(), resolve: x => { const p = inside(o, x); return p ? K.pic(p) : ''; } })}</div>`, sub: plural(n, 'slide') };
  }
  if (type === 'doc') {
    const t = await K.read(o.path), head = /^#{1,3}\s+(.+)$/m.exec(t)?.[1]?.replace(/[*_`[\]]/g, '') || o.title, n = words(t);
    return { html: `<div class="ca-t-doc" aria-hidden="true"><b>${esc(head)}</b><i></i><i></i><i style="width:72%"></i><i style="margin-top:6px;width:40%"></i><i></i><i style="width:88%"></i></div>`, sub: n ? plural(n, 'word') : 'Empty' };
  }
  if (type === 'media') {
    const meta = await K.json(`outputs/${o.slug}/output.json`, {}), l = (meta.files || []).filter(f => inside(o, f)), pics = l.filter(isPic), vids = l.filter(isVideo), p = pics[0] ? await K.url(inside(o, pics[0])).catch(() => null) : null;
    const sub = [vids.length ? (vids.length === 1 ? 'Video' : plural(vids.length, 'video')) : '', pics.length ? plural(pics.length, 'picture') : ''].filter(Boolean).join(', ') || 'Pictures';
    return { html: p?.url && !(vids.length && vids.length >= pics.length) ? `<img class="ca-t-pic" src="${p.url}" alt="" draggable="false">` : vids.length ? '<span class="ca-t-vid"><i class="cn-play"></i></span>' : none(o), sub };
  }
  if (type === 'data') {
    const files = (await K.files().catch(() => [])).filter(p => p.startsWith(`outputs/${o.slug}/`) && /\.csv$/i.test(p)), ch = await K.json(`outputs/${o.slug}/charts.json`, []), c = Array.isArray(ch) ? ch.find(x => x?.series?.length) : null;
    let v = c ? (c.series[0].values || []).map(Number) : null, sub = Array.isArray(ch) && ch.length ? plural(ch.length, 'chart') : 'Chart';
    if (files.length) { const rows = parseCsv(await K.read(files[0]).catch(() => '')); if (rows.length > 1) { sub = plural(rows.length - 1, 'row'); if (!v) { const i = rows[0].findIndex((_, k) => rows.slice(1, 9).every(r => r[k] !== '' && !isNaN(String(r[k]).replace(/[,\s]/g, '')))); if (i >= 0) v = rows.slice(1).map(r => +String(r[i]).replace(/[,\s]/g, '')); } } }
    v = (v || []).filter(x => x >= 0).slice(0, 6); const top = Math.max(...v, 0);
    return { html: top ? `<div class="cn-bars" aria-hidden="true">${v.map(x => `<i style="height:${Math.max(4, Math.round(x / top * 88))}px"></i>`).join('')}</div>` : none(o), sub };
  }
  // a page: its first screen, drawn by the browser in a frame that runs no scripts
  const src = await K.read(o.path).catch(() => ''), n = (src.match(/class="[^"]*\bframe\b/g) || []).length, opts = /\bOption [AB]\b/.test(src);
  return { html: src.trim() ? '<iframe class="ca-t-page" title="" tabindex="-1" aria-hidden="true" sandbox="allow-same-origin" scrolling="no"></iframe>' : none(o), sub: n > 1 ? plural(n, opts ? 'option' : 'screen') : n ? '1 screen' : kindOf(o).one, wire: el => { const f = el.querySelector('iframe'); if (f) still(K, o, src, f, el); } };
}

// a page of the project as a still picture of its first frame (or its top), fitted into the box
async function still(K, o, src, f, box) {
  const doc = new DOMParser().parseFromString(src, 'text/html');
  doc.querySelectorAll('script,iframe,object,embed,base,meta[http-equiv],video,audio').forEach(x => x.remove());
  for (const l of doc.querySelectorAll('link')) { const p = /stylesheet/.test(l.rel) && inside(o, l.getAttribute('href')); if (p) { const s = doc.createElement('style'); s.textContent = await K.read(p).catch(() => ''); l.replaceWith(s); } else l.remove(); }
  await Promise.all([...doc.querySelectorAll('img')].slice(0, 12).map(async i => { const p = inside(o, i.getAttribute('src')); i.removeAttribute('srcset'); i.removeAttribute('loading'); if (p) try { i.src = (await K.url(p)).url; } catch (e) { i.removeAttribute('src'); } else if (!/^data:/.test(i.getAttribute('src') || '')) i.removeAttribute('src'); }));
  f.addEventListener('load', () => { try {
    const d = f.contentDocument, t = d.querySelector('.frame') || d.body, W = 1440; f.style.width = W + 'px'; f.style.height = '1600px'; d.documentElement.style.overflow = 'hidden'; const r = t.getBoundingClientRect(), whole = t === d.body, w = whole ? W : r.width, h = whole ? 900 : r.height, bw = box.clientWidth, bh = box.clientHeight;
    const k = whole ? bw / w : Math.min((bw - 32) / w, (bh - 24) / h); f.style.transform = `translate(${(bw - w * k) / 2 - (whole ? 0 : r.left * k)}px,${(whole ? 0 : (bh - h * k) / 2 - r.top * k)}px) scale(${k})`;
    if (!whole) f.style.clipPath = `inset(${r.top}px ${W - r.left - w}px ${Math.max(0, 1600 - r.top - h)}px ${r.left}px round 8px)`; f.classList.add('on');
  } catch (e) { f.remove(); box.innerHTML = none(o); } }, { once: true });
  f.srcdoc = '<!doctype html>' + doc.documentElement.outerHTML;
}
