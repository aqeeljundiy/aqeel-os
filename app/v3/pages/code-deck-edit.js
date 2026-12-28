// The slide in the middle of the slides editor: type in any text, press a part to pick it (Shift adds more), drag it with lines that
// snap, pull its corners, turn it, crop a picture, move it with the arrow keys. A slide stays data: what the layout places keeps its
// change in slide.style[key] (dx, dy, w, h, rot, font, size, colour ...), free parts are slide.items with their own x, y, w, h. All
// sizes are in hundredths of the slide's width (cqw), so they are the same on every screen and in the export.
import { slideBlock, fieldCss, itemCss, cropCss, ratioOf } from './code-deck-render.js';

export const getAt = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
export function setAt(o, p, v) { const ks = p.split('.'); let a = o; for (let i = 0; i < ks.length - 1; i++) { const k = ks[i]; if (a[k] == null || typeof a[k] !== 'object') a[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; a = a[k]; } a[ks.at(-1)] = v; }
const r2 = n => Math.round(n * 100) / 100, HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'], isItem = k => /^items\.\d+$/.test(k || '');

// o: { deck(), at(), ds(), resolve(src), locked(), save(ms), picked(), open(kind) } ; frame: the element that holds the slide
export function slideEditor(frame, o) {
  let sel = null, group = [], cropping = false, editing = false, shownAt = -1, nudge = 0, cropT = 0; const bin = new AbortController(), on = { signal: bin.signal };
  const S = () => o.deck().slides[o.at()], itemAt = k => S().items?.[+String(k).split('.')[1]], keyOf = n => (n.dataset.field || n.dataset.box || '').split('.').slice(2).join('.'), boxKey = n => (n.dataset.box || '').split('.').slice(2).join('.');
  const mEl = () => sel?.mel || sel?.el, mKey = () => sel?.mkey || sel?.key, nodeOf = k => frame.querySelector(`[data-box="slides.${o.at()}.${k}"]`) || frame.querySelector(`[data-field="slides.${o.at()}.${k}"]`);
  const movers = () => { const l = sel ? [{ el: mEl(), key: mKey() }] : []; for (const g of group) if (!l.some(x => x.key === g.key)) l.push(g); return l.filter(x => x.el && frame.contains(x.el)); };
  // the text box a key belongs to; its look is in the item (fmt), the look of a layout's text in slide.style
  const textItem = k => { const m = /^(items\.\d+)(\.text)?$/.exec(k || ''); return m && itemAt(m[1])?.type === 'text' ? m[1] : null; };
  const own = k => { const s = S(); s.style ??= {}; return (s.style[k] ??= {}); }, styleOf = () => { if (!sel) return null; const t = textItem(sel.key); return t ? (itemAt(t).fmt ??= {}) : own(sel.key); };
  const tidy = () => { const s = S(); if (!s?.style) return; for (const k in s.style) { const x = s.style[k]; for (const f in x) if (x[f] == null) delete x[f]; if (!Object.keys(x).length) delete s.style[k]; } if (!Object.keys(s.style).length) delete s.style; };
  const keep = ms => { tidy(); o.save(ms); };
  function restyle(k, n = nodeOf(k)) {
    if (!n) return; if (isItem(k)) { const it = itemAt(k); n.style.cssText = itemCss(it); const im = n.querySelector('img'); if (im) im.style.cssText = cropCss(it.crop); return; }
    const st = S().style?.[k] || {}; n.style.cssText = fieldCss(st); if (st.crop) { const im = n.tagName === 'IMG' ? n : n.querySelector('img'); if (im) im.style.cssText = fieldCss(im === n ? st : {}) + ';' + cropCss(st.crop); }
  }

  // ---------- the frame around what is picked ----------
  const over = document.createElement('div'); over.className = 'ca-sel'; over.hidden = true; over.innerHTML = `${HANDLES.map(h => `<i class="ca-h" data-h="${h}"></i>`).join('')}<i class="ca-rot" title="Turn it. Shift goes in steps of 15°"></i>`;
  const lines = document.createElement('div'), ghosts = document.createElement('div'); lines.className = 'ca-lines'; ghosts.className = 'ca-ghosts';
  const slideBox = () => frame.querySelector('.slide')?.getBoundingClientRect(), unit = () => (slideBox()?.width || 1) / 100, rotOf = k => Number(isItem(k) ? itemAt(k)?.rot : S().style?.[k]?.rot) || 0;
  function boxOf(n, k) { const f = frame.getBoundingClientRect(), r = n.getBoundingClientRect(), rot = rotOf(k); if (!rot) return { l: r.left - f.left, t: r.top - f.top, w: r.width, h: r.height, rot: 0 }; const w = n.offsetWidth, h = n.offsetHeight; return { l: r.left - f.left + r.width / 2 - w / 2, t: r.top - f.top + r.height / 2 - h / 2, w, h, rot }; }
  const lay = (el, b) => Object.assign(el.style, { left: b.l + 'px', top: b.t + 'px', width: b.w + 'px', height: b.h + 'px', rotate: b.rot ? b.rot + 'deg' : '' });
  function place() {
    const l = movers(); if (!l.length) { over.hidden = true; ghosts.replaceChildren(); return; } const one = l.length === 1; let b;
    if (one) b = boxOf(l[0].el, l[0].key); else { const f = frame.getBoundingClientRect(), rs = l.map(m => m.el.getBoundingClientRect()), x = Math.min(...rs.map(r => r.left)), y = Math.min(...rs.map(r => r.top)); b = { l: x - f.left, t: y - f.top, w: Math.max(...rs.map(r => r.right)) - x, h: Math.max(...rs.map(r => r.bottom)) - y, rot: 0 }; }
    over.hidden = false; lay(over, b); over.classList.toggle('many', !one); over.classList.toggle('typing', editing); over.classList.toggle('crop', cropping); ghosts.replaceChildren(...(one ? [] : l.map(m => { const i = document.createElement('i'); lay(i, boxOf(m.el, m.key)); return i; })));
  }
  const cqw = l => { const u = unit(), s = slideBox(), rs = l.map(m => m.el.getBoundingClientRect()), x = Math.min(...rs.map(r => r.left)), y = Math.min(...rs.map(r => r.top)); return { x: (x - s.left) / u, y: (y - s.top) / u, w: (Math.max(...rs.map(r => r.right)) - x) / u, h: (Math.max(...rs.map(r => r.bottom)) - y) / u }; };

  // ---------- moving: snaps to the margins, the middle and the other parts; Alt moves freely ----------
  function snaps(l) {
    const u = unit(), s = slideBox(), H = s.height / u, xs = [7.5, 50, 92.5, 0, 100], ys = [6.5, H / 2, H - 5.5, 0, H];
    for (const n of frame.querySelectorAll('.slide [data-field],.slide [data-box]')) { if (l.some(m => n === m.el || n.contains(m.el) || m.el.contains(n))) continue; const q = n.getBoundingClientRect(); if (!q.width && !q.height) continue; xs.push((q.left - s.left) / u, (q.left - s.left + q.width / 2) / u, (q.right - s.left) / u); ys.push((q.top - s.top) / u, (q.top - s.top + q.height / 2) / u, (q.bottom - s.top) / u); }
    return { xs, ys };
  }
  function snap(b, dx, dy, to) {
    const best = (pos, ts) => { let m = null; for (const t of ts) for (const p of pos) { const d = t - p; if (Math.abs(d) <= .9 && (!m || Math.abs(d) < Math.abs(m.d))) m = { d, t }; } return m; };
    const x = best([b.x + dx, b.x + dx + b.w / 2, b.x + dx + b.w], to.xs), y = best([b.y + dy, b.y + dy + b.h / 2, b.y + dy + b.h], to.ys), u = unit(), s = slideBox(), f = frame.getBoundingClientRect();
    lines.innerHTML = (x ? `<i style="left:${s.left - f.left + x.t * u}px;top:${s.top - f.top}px;height:${s.height}px;width:1px"></i>` : '') + (y ? `<i style="top:${s.top - f.top + y.t * u}px;left:${s.left - f.left}px;width:${s.width}px;height:1px"></i>` : ''); return [dx + (x?.d || 0), dy + (y?.d || 0)];
  }
  const startOf = m => (isItem(m.key) ? { ...itemAt(m.key) } : { ...(S().style?.[m.key] || {}) });
  function moveTo(m, s0, dx, dy) { if (isItem(m.key)) { const it = itemAt(m.key); it.x = r2((s0.x || 0) + dx); it.y = r2((s0.y || 0) + dy); } else { const st = own(m.key); st.dx = r2((s0.dx || 0) + dx); st.dy = r2((s0.dy || 0) + dy); if (Math.abs(st.dx) < .05) delete st.dx; if (Math.abs(st.dy) < .05) delete st.dy; } restyle(m.key, m.el); }
  const follow = (e, move, end) => { const stop = new AbortController(); addEventListener('pointermove', move, { signal: stop.signal }); const up = () => { stop.abort(); end(); }; addEventListener('pointerup', up, { signal: stop.signal }); addEventListener('pointercancel', up, { signal: stop.signal }); };
  function drag(e) {
    if (o.locked()) return; const l = movers(); if (!l.length) return; e.preventDefault(); const u = unit(), sx = e.clientX, sy = e.clientY, s0 = l.map(startOf), b = cqw(l), to = snaps(l); let moved = false;
    follow(e, v => { let dx = (v.clientX - sx) / u, dy = (v.clientY - sy) / u; if (!moved && Math.hypot(v.clientX - sx, v.clientY - sy) < 3) return; moved = true; if (!v.altKey) [dx, dy] = snap(b, dx, dy, to); l.forEach((m, i) => moveTo(m, s0[i], dx, dy)); place(); }, () => { lines.replaceChildren(); if (moved) keep(); });
  }
  function resize(e, h) {
    if (o.locked()) return; const m = movers()[0]; if (!m) return; e.preventDefault(); e.stopPropagation(); const u = unit(), sx = e.clientX, sy = e.clientY, s0 = startOf(m), n = m.el, item = isItem(m.key), w0 = item ? s0.w || 20 : s0.w || n.offsetWidth / u, h0 = item ? s0.h || 10 : s0.h || n.offsetHeight / u, ratio = w0 / (h0 || 1);
    const media = item ? ['image', 'ellipse', 'icon'].includes(itemAt(m.key).type) : /(chart|image)$/.test(m.key), a = rotOf(m.key) * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    follow(e, v => {
      const X = (v.clientX - sx) / u, Y = (v.clientY - sy) / u, dx = X * cos + Y * sin, dy = -X * sin + Y * cos; let w = w0, hh = h0; if (h.includes('e')) w = w0 + dx; if (h.includes('w')) w = w0 - dx; if (h.includes('s')) hh = h0 + dy; if (h.includes('n')) hh = h0 - dy;
      if (h.length === 2 && v.shiftKey !== media) { if (Math.abs(w - w0) / w0 > Math.abs(hh - h0) / h0) hh = w / ratio; else w = hh * ratio; } w = Math.max(item ? .5 : 5, Math.min(item ? 200 : 100, w)); hh = Math.max(item ? .2 : 2, Math.min(180, hh)); const ox = h.includes('w') ? w0 - w : 0, oy = h.includes('n') ? h0 - hh : 0;
      if (item) Object.assign(itemAt(m.key), { w: r2(w), h: r2(hh), x: r2((s0.x || 0) + ox), y: r2((s0.y || 0) + oy) }); else { const st = own(m.key); st.w = r2(w); if (h !== 'e' && h !== 'w') st.h = r2(hh); st.dx = r2((s0.dx || 0) + ox); st.dy = r2((s0.dy || 0) + oy); } restyle(m.key, n); place();
    }, () => { keep(); o.picked(); });
  }
  function turn(e) {
    if (o.locked()) return; const m = movers()[0]; if (!m) return; e.preventDefault(); e.stopPropagation(); const r = m.el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    follow(e, v => { let a = Math.atan2(v.clientY - y, v.clientX - x) * 180 / Math.PI + 90; if (v.shiftKey) a = Math.round(a / 15) * 15; a = Math.round(((a + 540) % 360 - 180) * 10) / 10; if (Math.abs(a) < 1.5) a = 0; (isItem(m.key) ? itemAt(m.key) : own(m.key)).rot = a || undefined; restyle(m.key, m.el); place(); }, () => keep());
  }
  over.addEventListener('pointerdown', e => { const h = e.target.dataset?.h; if (h) resize(e, h); else if (e.target.classList.contains('ca-rot')) turn(e); else if (!cropping) drag(e); });
  // crop: drag the picture inside its box, scroll to come closer
  const holder = m => (isItem(m.key) ? itemAt(m.key) : own(m.key));
  frame.addEventListener('pointerdown', e => {
    if (!cropping) return; const m = movers()[0], img = m && (m.el.tagName === 'IMG' ? m.el : m.el.querySelector('img')); if (!img) return; e.preventDefault(); e.stopPropagation(); const h = holder(m), c = { x: 50, y: 50, zoom: 1, ...h.crop }, sx = e.clientX, sy = e.clientY, r = m.el.getBoundingClientRect();
    follow(e, v => { const lim = n => r2(Math.max(0, Math.min(100, n))); h.crop = { ...c, x: lim(c.x - (v.clientX - sx) / r.width * 100 / c.zoom), y: lim(c.y - (v.clientY - sy) / r.height * 100 / c.zoom) }; restyle(m.key, m.el); }, () => keep());
  }, { capture: true, ...on });
  frame.addEventListener('wheel', e => { const m = cropping && movers()[0]; if (!m) return; e.preventDefault(); zoomCrop(e.deltaY < 0 ? 1.08 : 1 / 1.08); }, { passive: false, ...on });
  const zoomCrop = k => { const m = movers()[0], h = m && holder(m); if (!h) return; const c = { x: 50, y: 50, zoom: 1, ...h.crop }; c.zoom = r2(Math.max(1, Math.min(4, c.zoom * k))); h.crop = c; restyle(m.key, m.el); clearTimeout(cropT); cropT = setTimeout(() => keep(), 300); };

  // ---------- picking and typing ----------
  const pick = (s, g = []) => { sel = s; group = g; if (cropping && !isPicture()) cropping = false; o.picked(); place(); };
  const isPicture = () => { const m = movers()[0]; return !!m && (isItem(m.key) ? itemAt(m.key)?.type === 'image' : /(^|\.)image$/.test(m.key) && !!S().image); };
  function reselect(k, others = []) { const n = nodeOf(k); if (!n) return pick(null); const box = n.dataset.box && !n.dataset.field ? null : n.closest('[data-box]'); pick(n.dataset.box && !n.dataset.field ? { el: n, key: keyOf(n), box: true } : { el: n, key: keyOf(n), ...(box ? { mel: box, mkey: boxKey(box) } : {}), ...(n.dataset.box ? { box: true } : {}) }, others.map(x => ({ key: x, el: nodeOf(x) })).filter(m => m.el)); }
  function commit(f) { const path = f.dataset.field, old = getAt(o.deck(), path), t = (f.dataset.box ? f.innerText : f.textContent).replace(f.dataset.box ? /[ \t]+/g : /\s+/g, ' ').trim(); if (t === String(old ?? '')) return; setAt(o.deck(), path, t); keep(); }
  function draw() {
    const again = shownAt === o.at() && sel ? [mKey() === sel.key ? sel.key : sel.key, group.map(g => g.key)] : null; shownAt = o.at(); const s = S(); sel = null; group = []; if (!s) { frame.replaceChildren(); return; }
    frame.innerHTML = slideBlock(s, { index: o.at(), total: o.deck().slides.length, deck: o.deck(), ds: o.ds(), resolve: o.resolve }); const locked = o.locked(); frame.classList.toggle('locked', locked);
    if (!locked) for (const f of frame.querySelectorAll('[data-field]')) {
      f.contentEditable = 'true'; f.spellcheck = true;
      f.addEventListener('focus', () => { editing = true; const box = f.closest('[data-box]'); pick({ el: f, key: keyOf(f), ...(box ? { mel: box, mkey: boxKey(box) } : {}), ...(f.dataset.box ? { box: false } : {}) }); }); f.addEventListener('blur', () => { editing = false; commit(f); place(); }); f.addEventListener('input', place);
      f.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !f.dataset.box) { e.preventDefault(); if (!nextPoint(f)) f.blur(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); f.textContent = getAt(o.deck(), f.dataset.field) ?? ''; f.blur(); } });
      f.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
    }
    frame.append(over, lines, ghosts); over.hidden = true; if (again) reselect(...again); else o.picked();
  }
  // Enter in a list goes to the next point and makes one after the last; an empty point goes away
  function nextPoint(f) {
    const m = /^(slides\.\d+\..*bullets)\.(\d+)$/.exec(f.dataset.field); if (!m) return false; const l = getAt(o.deck(), m[1]), i = +m[2]; if (!Array.isArray(l)) return false; const t = f.textContent.trim(); editing = false; l[i] = t;
    if (!t) l.splice(i, 1); else if (l.length < 12) l.splice(i + 1, 0, ''); else return false; keep(); draw(); frame.querySelector(`[data-field="${m[1]}.${t ? i + 1 : Math.max(0, i - 1)}"]`)?.focus(); return true;
  }
  // a press picks (Shift adds); a text box is typed in once it is picked; a layout's text at once
  frame.addEventListener('pointerdown', e => {
    if (o.locked() || cropping || e.target.closest('.ca-sel') || !e.target.closest('.slide')) return; const f = e.target.closest('[data-field]'), b = e.target.closest('[data-box]');
    if (e.shiftKey && !editing) { const n = b || f; if (!n) return; e.preventDefault(); const k = b ? boxKey(b) : keyOf(f); if (!sel) return pick({ el: n, key: k, box: true }); if (mKey() === k) return; const i = group.findIndex(g => g.key === k); return pick(sel, i >= 0 ? group.filter((_, x) => x !== i) : [...group, { el: n, key: k }]); }
    if (b && (!f || f.dataset.box)) { const k = boxKey(b); if (f && sel && mKey() === k && !group.length) return; e.preventDefault(); document.activeElement?.blur?.(); if (!(sel && (mKey() === k || group.some(g => g.key === k)))) pick({ el: b, key: k, box: true }); frame.focus({ preventScroll: true }); return drag(e); }
    if (!f && !b) { document.activeElement?.blur?.(); pick(null); frame.focus({ preventScroll: true }); }
  }, on);
  frame.addEventListener('dblclick', e => { const b = e.target.closest('.ca-sel') ? mEl() : e.target.closest('[data-box]'); if (!b?.dataset.box || o.locked()) return; if (b.dataset.box.endsWith('.chart')) o.open('chart'); else if (b.dataset.field) b.focus(); else if (isPicture()) { cropping = true; o.picked(); place(); } }, on);
  frame.tabIndex = 0;
  frame.addEventListener('keydown', e => {
    if (!sel || editing || o.locked()) return; const l = movers(), stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (/^Arrow/.test(e.key)) { stop(); const s = e.shiftKey ? 2 : .4, dx = { ArrowRight: s, ArrowLeft: -s }[e.key] || 0, dy = { ArrowDown: s, ArrowUp: -s }[e.key] || 0; for (const m of l) moveTo(m, startOf(m), dx, dy); place(); clearTimeout(nudge); nudge = setTimeout(() => keep(), 300); }
    else if (/^(Delete|Backspace)$/.test(e.key)) { stop(); api.remove(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { stop(); if (!api.twice()) o.open('twice'); } else if (e.key === 'Escape') { stop(); if (cropping) { cropping = false; o.picked(); place(); } else pick(null); } else if (e.key === 'Enter' && sel.el.isContentEditable) { stop(); sel.el.focus(); }
  }, { capture: true, ...on });
  const ro = new ResizeObserver(() => place()); ro.observe(frame);

  const api = {
    draw, place, get editing() { return editing; }, get cropping() { return cropping; }, crop(x) { cropping = x; o.picked(); place(); }, zoomCrop,
    get sel() { return sel; }, count: () => movers().length, items: () => movers().filter(m => isItem(m.key)).map(m => itemAt(m.key)), isPicture, key: () => mKey() || '', clear() { pick(null); shownAt = -1; },
    // is the picked thing text, and how it looks now
    isText: () => !!sel && (!sel.box || !!textItem(sel.key)), look: () => { const s = styleOf(), c = getComputedStyle(sel.el); tidyLater(); return { font: s.font || '', size: parseFloat(c.fontSize) / (slideBox()?.width || 1) * 100, color: s.color || c.color, bold: parseInt(c.fontWeight) >= 600, italic: c.fontStyle === 'italic', align: s.align || '' }; },
    format(patch) { const st = styleOf(); if (!st) return; Object.assign(st, patch); for (const k of Object.keys(st)) if (st[k] == null) delete st[k]; const t = textItem(sel.key); if (t) restyle(t); else { tidy(); sel.el.style.cssText = fieldCss(S().style?.[sel.key] || {}); } keep(); place(); o.picked(); },
    plain() { const t = textItem(sel.key); if (t) { delete itemAt(t).fmt; restyle(t); } else { const st = S().style?.[sel.key]; if (st) for (const k of ['font', 'size', 'color', 'bold', 'italic', 'align']) delete st[k]; restyle(sel.key, sel.el); } keep(); place(); o.picked(); },
    setItems(patch) { for (const m of movers().filter(x => isItem(x.key))) { Object.assign(itemAt(m.key), patch); restyle(m.key, m.el); } keep(); o.picked(); },
    align(how) {
      const l = movers(); if (!l.length) return; const H = slideBox().height / unit(), ref = l.length === 1 ? { x: 0, y: 0, w: 100, h: H } : cqw(l);
      if (/^dist/.test(how)) { if (l.length < 3) return; const X = how === 'dist-h', rows = l.map(m => [m, cqw([m])]).sort((a, b) => (X ? a[1].x - b[1].x : a[1].y - b[1].y)), gap = ((X ? ref.w : ref.h) - rows.reduce((s, [, b]) => s + (X ? b.w : b.h), 0)) / (rows.length - 1); let at = X ? ref.x : ref.y; for (const [m, b] of rows) { const d = at - (X ? b.x : b.y); moveTo(m, startOf(m), X ? d : 0, X ? 0 : d); at += (X ? b.w : b.h) + gap; } }
      else for (const m of l) { const b = cqw([m]), d = { left: ref.x - b.x, hcenter: ref.x + ref.w / 2 - b.x - b.w / 2, right: ref.x + ref.w - b.x - b.w, top: ref.y - b.y, vcenter: ref.y + ref.h / 2 - b.y - b.h / 2, bottom: ref.y + ref.h - b.y - b.h }[how] || 0, X = /left|hcenter|right/.test(how); moveTo(m, startOf(m), X ? d : 0, X ? 0 : d); }
      place(); keep();
    },
    order(front) { const s = S(), z = front ? Math.max(2, ...(s.items || []).map(i => i.z ?? 2), ...Object.values(s.style || {}).map(x => x.z ?? 0)) + 1 : -1; for (const m of movers()) { (isItem(m.key) ? itemAt(m.key) : own(m.key)).z = z; restyle(m.key, m.el); } keep(); },
    // where it is and how large, in pixels of a slide that is 1920 wide
    box() { const m = movers()[0]; if (!m) return null; const b = cqw([m]), k = 19.2; return { x: Math.round(b.x * k), y: Math.round(b.y * k), w: Math.round(b.w * k), h: Math.round(b.h * k), rot: rotOf(m.key) }; },
    setBox(f, v) { const m = movers()[0]; if (!m || !Number.isFinite(v)) return; const n = v / 19.2, it = isItem(m.key) ? itemAt(m.key) : null; if (f === 'x') moveTo(m, startOf(m), n - cqw([m]).x, 0); else if (f === 'y') moveTo(m, startOf(m), 0, n - cqw([m]).y); else if (f === 'rot') (it || own(m.key)).rot = v || undefined; else (it || own(m.key))[f] = r2(it ? Math.max(.2, n) : f === 'w' ? Math.max(5, Math.min(100, n)) : Math.max(2, n)); restyle(m.key, m.el); place(); keep(); },
    home() { for (const m of movers()) { if (isItem(m.key)) continue; const st = S().style?.[m.key]; if (st) for (const k of ['dx', 'dy', 'w', 'h', 'rot', 'z']) delete st[k]; restyle(m.key, m.el); } place(); keep(); },
    moved: () => movers().some(m => !isItem(m.key) && ['dx', 'dy', 'w', 'h', 'rot', 'z'].some(k => S().style?.[m.key]?.[k] != null)),
    insert(it) { const s = S(), H = 100 / ratioOf(o.deck()); const d = { image: { x: 35, y: H / 2 - 12, w: 30, h: 24 }, text: { text: 'Your text', x: 30, y: H / 2 - 3, w: 40, h: 6 }, line: { x: 30, y: H / 2, w: 40, h: 2, line: '#0b0c10', lw: .15 }, arrow: { x: 30, y: H / 2, w: 40, h: 2, line: '#0b0c10', lw: .15 }, icon: { x: 45, y: H / 2 - 5, w: 10, h: 10 } }[it.type] || { x: 40, y: H / 2 - 8, w: 20, h: 16 }; (s.items ??= []).push({ ...d, ...it }); o.save(0); draw(); const n = nodeOf('items.' + (s.items.length - 1)); if (!n) return; pick({ el: n, key: 'items.' + (s.items.length - 1), box: true }); frame.focus({ preventScroll: true }); if (it.type === 'text') { n.focus(); document.getSelection()?.selectAllChildren(n); } },
    remove() { const s = S(), ks = movers().filter(m => isItem(m.key)).map(m => +m.key.split('.')[1]).sort((a, b) => b - a); if (!ks.length) return false; for (const i of ks) s.items.splice(i, 1); if (!s.items.length) delete s.items; sel = null; group = []; o.save(); draw(); return true; },
    twice() { const s = S(), its = movers().filter(m => isItem(m.key)).map(m => itemAt(m.key)); if (!its.length) return false; const n0 = s.items.length; for (const it of its) s.items.push({ ...structuredClone(it), x: r2((it.x || 0) + 2), y: r2((it.y || 0) + 2) }); o.save(); draw(); const l = its.map((_, i) => ({ key: 'items.' + (n0 + i), el: nodeOf('items.' + (n0 + i)) })); pick({ ...l[0], box: true }, l.slice(1)); return true; },
    leave() { bin.abort(); ro.disconnect(); clearTimeout(nudge); clearTimeout(cropT); },
  };
  const tidyLater = () => queueMicrotask(tidy);
  return api;
}
