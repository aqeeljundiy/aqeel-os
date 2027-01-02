// The Artifacts tab of the side panel (boards "art", "art-empty", "m-art", "m-down", "d-art"): the slides, documents, designs, charts
// and pictures that Code made in this project, newest first. A press opens one so that it fills the window (code-art-open.js).
import { esc, when } from '../fmt.js';
import { icon } from '../icons.js';
import { btn, searchBox, skLines } from '../ui.js';
import { listMenu, cssReady } from './chat-ui.js';
import { ib, mid } from './code-ui.js';
import { store, link, pcName } from './code-api.js';
import { NEXT } from './code-actions.js';
import { KINDS } from './code-kinds.js';
import { kit, KIND, kindOf } from './code-art-kit.js';
import { thumb } from './code-art-thumb.js';
import { more } from './code-art-more.js';
import { openArt } from './code-art-open.js';
import { library } from './code-media.js';

export function artTab(ctx, tools, body) {
  const A = ctx.A, K = kit(ctx), pid = K.pid, cards = new Map(), seenKey = 'aq3-cn-art:' + pid;
  let list = null, err = null, q = '', kind = 'all', hits = null, lib = null, gone = false, timer = 0, asks = 0, shown = '', openNow = null;
  tools.classList.add('ca-tools');
  // new since you last opened it: a word on the card until then
  let seen = store.get(seenKey, null); const isNew = o => seen && o.mtime > (seen.s?.[o.slug] || seen.at) && /^(Claude|GPT|Gemini)/.test(o.versions?.[0]?.label || '');
  const saw = o => { seen = { at: seen?.at || Date.now(), s: { ...seen?.s, [o.slug]: Math.max(o.mtime, Date.now()) } }; store.set(seenKey, seen); };

  const T = {
    ctx, K, list: () => list || [], restyled: null,
    async reload(quiet) { try { const l = await K.list(); if (gone) return; list = l; err = null; if (!seen) { seen = { at: Date.now(), s: {} }; store.set(seenKey, seen); } ctx.count?.('art', l.length); if (!lib) draw(); } catch (e) { if (gone) return; if (quiet) throw e; err = e; if (!list && !lib) draw(); } },
    async open(slug) { const o = (list || []).find(x => x.slug === slug); if (!o) return A.toast('It is not in the project any more', 'neg'); saw(o); await cssReady(A, 'code-deck'); openNow = await openArt(T, o); return openNow; },
    left(slug) { const o = (list || []).find(x => x.slug === slug); if (o) saw(o); openNow = null; T.restyled = null; if (!gone && !lib) { cards.delete(slug); draw(); } },
    // words for the message box of the chat: on a phone the panel gets out of the way, and an open editor closes
    async toBox(text, E) {
      if (!ctx.chat) return A.toast('Open a chat of this project first, then ask there', 'neg'); if (E && await E.close() === false) return;
      if (A.phone()) (await import('./code-panel.js')).panel.close(); ctx.chat.text(text);
    },
    // a new chat that makes something of this kind, unless the open one is still empty
    async start(id, text, send) {
      if (ctx.c && ctx.c.n !== 0 || send) { NEXT.new = { kind: id, text: send ? '' : text || '' }; if (A.phone()) (await import('./code-panel.js')).panel.close(); A.go(link(A, pid, 'new')); if (send) { for (let i = 0; i < 40 && (ctx.c || !ctx.chat); i++) await new Promise(ok => setTimeout(ok, 100)); await ctx.chat?.say(text); } }
      else T.toBox(text || KINDS.find(k => k.id === id).ideas[0][1]);
    },
  };
  const M = T.M = more(T);

  // ---------- the row on top ----------
  const makeMenu = b => listMenu(b, KINDS.filter(k => !['app', 'task'].includes(k.id)).map(k => ({ label: k.name, sub: k.line, icon: k.ic, run: () => T.start(k.id) })), { width: 280, alignLeft: false, label: 'Make' });
  function head() {
    const few = !list?.length, h = few && list && !err ? '' : `${searchBox('Search artifacts', q, 'ca-q')}<span class="grow"></span><button class="cn-drop" type="button" data-a="kind" aria-haspopup="menu" aria-expanded="false">${kind === 'all' ? 'All kinds' : KIND[kind].name}${icon('down', 'chev')}</button>${btn('Media Library', { attrs: 'data-a="media" title="The pictures and videos of this project"', icon: 'image', cls: 'ca-lib' })}${btn('Make', { icon: 'plus', attrs: 'data-a="make" aria-haspopup="menu" aria-expanded="false"', cls: 'ca-mk' })}`;
    tools.hidden = !h; const key = kind + (h ? 1 : 0); if (tools.dataset.k !== key) { tools.dataset.k = key; tools.innerHTML = h; }
  }
  tools.addEventListener('input', e => { if (e.target.id !== 'ca-q') return; q = e.target.value; hits = null; draw(); clearTimeout(timer); if (q.trim().length > 1) timer = setTimeout(find, 250); });
  tools.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b || lib) return;
    if (b.dataset.a === 'media') return media(); if (b.dataset.a === 'make') return makeMenu(b);
    if (b.dataset.a === 'kind') { const has = [...new Set((list || []).map(o => (KIND[o.kind] ? o.kind : 'design')))]; listMenu(b, [{ label: 'All kinds', on: kind === 'all', note: String(list?.length || 0), run: () => pick('all') }, '-', ...Object.keys(KIND).filter(k => has.includes(k) || k === kind).map(k => ({ label: KIND[k].name, icon: KIND[k].ic, on: k === kind, note: String(list.filter(o => (KIND[o.kind] ? o.kind : 'design') === k).length), run: () => pick(k) }))], { width: 240, alignLeft: false, label: 'Which kinds to show' }); }
  });
  const pick = k => { kind = k; draw(); };
  // the words inside them are searched on the computer, their names here at once
  async function find() { const w = q.trim(), n = ++asks; try { const r = await K.api('/outputs/search' + K.Q({ q: w })); if (!gone && n === asks && q.trim() === w) { hits = new Map((r.results || r.hits || []).map(x => [x.slug, x.snippet || ''])); draw(); } } catch (e) { if (n === asks) { hits = new Map(); draw(); } } }

  // ---------- the cards: one element each, kept, so a new list does not make the pictures blink ----------
  const see = new IntersectionObserver(l => { for (const x of l) if (x.isIntersecting) { see.unobserve(x.target); fill(x.target); } }, { rootMargin: '300px' });
  async function fill(el) {
    const o = el.o, key = el.dataset.key; let t; try { t = await thumb(K, o); } catch (e) { t = { html: `<span class="ca-t-ic">${icon(kindOf(o).ic)}</span>`, sub: kindOf(o).one }; }
    if (gone || el.dataset.key !== key) return; el.sub = t.sub; const box = el.querySelector('.cn-thumb'); box.innerHTML = t.html; t.wire?.(box); under(el);
  }
  const under = el => { const o = el.o, s = hits?.get(o.slug), c = el.querySelector('.two small'); c.textContent = s && q.trim() ? s : [el.sub, when(o.mtime)].filter(Boolean).join(', '); c.title = s || ''; };
  function card(o) {
    let el = cards.get(o.slug);
    if (!el) { el = document.createElement('article'); el.className = 'cn-art ca-card'; el.innerHTML = `<button class="ca-open" type="button"></button><div class="cn-thumb"></div><div class="cn-art-b"><span class="ca-ic"></span><span class="two"><span></span><small></small></span>${ib('more', 'More', 'ca-more', 'aria-haspopup="menu" aria-expanded="false"')}</div>`; cards.set(o.slug, el); }
    el.o = o; const key = o.mtime + '|' + (K.ds()?.id || ''), nw = isNew(o);
    el.querySelector('.ca-open').setAttribute('aria-label', `Open ${o.title}`); el.querySelector('.ca-ic').innerHTML = icon(kindOf(o).ic); const n = el.querySelector('.two > span'); n.innerHTML = `<em>${esc(o.title)}</em>${nw ? '<i class="ca-new">New</i>' : ''}`; n.title = o.title;
    if (el.dataset.key !== key) { el.dataset.key = key; see.unobserve(el); see.observe(el); } under(el); return el;
  }
  const titles = new Map(), title = t => { let el = titles.get(t); if (!el) { el = document.createElement('h3'); el.className = 'ca-title'; el.textContent = t; titles.set(t, el); } return el; };
  function draw() {
    if (gone || lib) return; head(); const w = q.trim().toLowerCase();
    if (err && !list) return put('err', mid('warn', 'The artifacts did not load', `${pcName(ctx.pc)} did not answer. ${err.message}`, btn('Try Again', { attrs: 'data-a="again"' }), 'neg'));
    if (!list) return put('load', skLines(4, 'Reading the artifacts'));
    if (!list.length) return put('none', mid('slides', 'No artifacts yet', 'Slides, documents, designs and charts that Code makes in this project show here', ['deck', 'doc', 'design', 'data'].map(k => btn(KIND[k].one, { icon: KIND[k].ic, attrs: `data-mk="${k}"` })).join('') + btn('Media Library', { kind: 'ghost', icon: 'image', attrs: 'data-a="media"' })));
    const l = list.filter(o => (kind === 'all' || (KIND[o.kind] ? o.kind : 'design') === kind) && (!w || o.title.toLowerCase().includes(w) || hits?.has(o.slug)));
    if (!l.length) return put('no:' + w + kind + !!hits, w && w.length > 1 && !hits ? skLines(4, 'Looking inside them') : mid('search', w ? `Nothing found for “${q.trim()}”` : 'None of this kind', w ? 'The names and the words inside every artifact were searched' : 'Code has not made one in this project yet', btn(w ? 'Clear the Search' : 'Show All Kinds', { attrs: `data-a="${w ? 'clear' : 'all'}"` })));
    let g = body.querySelector('.ca-grid'); if (!g) { put('grid', '<div class="ca-scroll" tabindex="-1"><div class="cn-grid ca-grid"></div></div>'); g = body.querySelector('.ca-grid'); }
    // an artifact belongs to the project; the ones made in the open chat come first
    const mine = ctx.chat?.made?.() || new Set(), own = l.filter(o => mine.has(o.slug)), rest = l.filter(o => !mine.has(o.slug));
    const els = own.length && rest.length ? [title('This chat'), ...own.map(card), title('Project'), ...rest.map(card)] : l.map(card); els.forEach((el, i) => { if (g.children[i] !== el) g.insertBefore(el, g.children[i] || null); }); while (g.children.length > els.length) g.lastChild.remove(); for (const k of cards.keys()) if (!list.some(o => o.slug === k)) cards.delete(k);
  }
  function put(key, h) { if (shown === key && body.firstChild) return; shown = key; body.innerHTML = h; }

  const press = e => {
    if (lib) return; const c = e.target.closest('.ca-card'), b = e.target.closest('[data-a],[data-mk]');
    if (c) return e.target.closest('.ca-more') ? M.menu(e.target.closest('.ca-more'), c.o) : T.open(c.o.slug);
    if (!b) return; if (b.dataset.mk) return T.start(b.dataset.mk);
    if (b.dataset.a === 'media') media(); if (b.dataset.a === 'again') { err = null; draw(); T.reload(); } if (b.dataset.a === 'all') pick('all'); if (b.dataset.a === 'clear') { q = ''; hits = null; tools.dataset.k = ''; draw(); }
  };
  body.addEventListener('click', press);
  const right = e => { const c = e.target.closest('.ca-card'); if (c && !lib) { e.preventDefault(); M.menu(c.querySelector('.ca-more'), c.o); } }; body.addEventListener('contextmenu', right);
  const key = e => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f' && !document.querySelector('.cn-full') && body.offsetParent) { e.preventDefault(); if (lib) back(); tools.querySelector('#ca-q')?.focus(); } };
  document.addEventListener('keydown', key);

  // ---------- the media library in the same place ----------
  T.media = media; function media(path) { shown = ''; lib = library(T, tools, body, back, path); }
  function back() { lib?.leave(); lib = null; shown = ''; tools.dataset.k = ''; tools.className = 'cn-tools ca-tools'; body.className = 'cn-body'; draw(); T.reload(); }

  K.onpic = () => { if (lib) return lib.draw?.(); openNow?.view?.pics?.(); };
  cssReady(A, 'code-art').then(() => cssReady(A, 'code-deck')).then(() => { if (gone) return; draw(); return K.systems().catch(() => {}); }).then(() => T.reload());
  return {
    show: async slug => { if (openNow && !openNow.F.closed) { if (openNow.o.slug === slug) return; await openNow.close(); } if (lib) back(); if (!list?.some(o => o.slug === slug)) await T.reload(); await T.open(slug); },
    go(slug) { if (slug) return this.show(slug); },
    // Code just made it: the list shows it, nothing opens over the chat
    async point(slug) { if (lib) back(); await T.reload(); const el = cards.get(slug); if (!el) return; el.scrollIntoView({ block: 'nearest' }); el.classList.add('ca-now'); setTimeout(() => el.classList.remove('ca-now'), 2400); },
    busy: () => !!lib || !!q || !!(openNow && !openNow.F.closed), pointed() { draw(); },
    changed() { K.fresh(); if (lib) return lib.changed?.(); for (const el of cards.values()) if (['data', 'media', 'design'].includes(el.o.kind)) el.dataset.key = ''; return T.reload(true).then(() => openNow?.view?.reread?.(), () => {}); },
    shown() { if (list && !lib) T.reload(true).catch(() => {}); },
    leave() { gone = true; see.disconnect(); lib?.leave(); openNow?.close(true); clearTimeout(timer); document.removeEventListener('keydown', key); K.leave(); },
  };
}
