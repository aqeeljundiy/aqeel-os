// Showing the slides: the whole screen, one slide at a time. Arrows, space, a press or a swipe go on; points come one by one on slides
// that say so. N shows the notes, W opens them in a window of their own for a second screen, Esc ends it.
import { esc } from '../fmt.js';
import { icon } from '../icons.js';
import { ib } from './code-ui.js';
import { slideBlock, ratioOf, LAYOUT_NAMES } from './code-deck-render.js';

// o: { deck, at, ds, resolve, A, ended(i) }
export function present(o) {
  const { deck, A } = o, n = deck.slides.length, el = document.createElement('div'), t0 = Date.now(); let i = o.at, shown = deck.slides[i].build ? 0 : Infinity, last = -1, notes = false, quiet = 0, x0 = null, gone = false;
  el.className = 'ca-show'; el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'The slides'); el.style.setProperty('--r', ratioOf(deck));
  el.innerHTML = `<div class="ca-show-s"></div><div class="ca-show-n" hidden></div><div class="ca-show-b">${ib('left', 'Back', '', 'data-s="prev"')}<span class="num" data-n></span>${ib('right', 'On', '', 'data-s="next"')}<span class="num" data-t></span><button class="btn" type="button" data-s="notes" title="Show the notes (N)"><span>Notes</span></button><button class="btn ca-show-w" type="button" data-s="win" title="Notes in a window of their own (W)">${icon('external')}<span>Notes Window</span></button><button class="btn" type="button" data-s="end" title="End (Esc)"><span>End</span></button></div>`;
  document.body.append(el); const view = el.children[0], note = el.children[1], points = () => [...view.querySelectorAll('.s-list li,.s-timeline li,.s-person')];
  const clock = () => { const s = Math.floor((Date.now() - t0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function draw() {
    const s = deck.slides[i]; if (i !== last) { view.innerHTML = slideBlock(s, { index: i, total: n, deck, ds: o.ds, resolve: o.resolve }); view.className = 'ca-show-s'; if (deck.transition && last >= 0) { void view.offsetWidth; view.classList.add('ca-tr-' + deck.transition); } last = i; }
    if (s.build) points().forEach((p, k) => p.classList.toggle('ca-later', k >= shown)); el.querySelector('[data-n]').textContent = `${i + 1} of ${n}`; el.querySelector('[data-t]').textContent = clock(); note.hidden = !notes; note.innerHTML = esc(s.notes || 'No notes for this slide'); el.querySelector('[data-s="prev"]').disabled = !i; el.querySelector('[data-s="next"]').disabled = i === n - 1 && !(s.build && shown < points().length); W.i = i;
  }
  const next = () => { if (deck.slides[i].build && shown < points().length) shown++; else if (i < n - 1) { i++; shown = deck.slides[i].build ? 0 : Infinity; } draw(); }, prev = () => { if (i) { i--; shown = Infinity; draw(); } };
  const end = () => { if (gone) return; gone = true; W.i = null; clearInterval(tick); document.removeEventListener('fullscreenchange', full); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); el.remove(); o.ended(i); };
  const full = () => { if (!document.fullscreenElement) end(); }, wake = () => { quiet = Date.now(); el.classList.remove('quiet'); }, tick = setInterval(() => { el.querySelector('[data-t]').textContent = clock(); if (Date.now() - quiet > 2500) el.classList.add('quiet'); }, 1000);
  const run = { next, prev, end, notes: () => { notes = !notes; draw(); }, win: () => notesWindow(o, () => i) };
  el.addEventListener('keydown', e => { const k = e.key, w = ['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(k) ? 'next' : ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k) ? 'prev' : k === 'Escape' ? 'end' : k.toLowerCase() === 'n' ? 'notes' : k.toLowerCase() === 'w' ? 'win' : ''; if (!w || (e.target.closest('button') && [' ', 'Enter'].includes(k))) return; e.preventDefault(); e.stopPropagation(); run[w](); });
  el.addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) { run[b.dataset.s](); if (b.dataset.s !== 'end') el.focus(); return; } if (e.target.closest('.ca-show-n,.ca-show-b') || x0 === 'swiped') { x0 = null; return; } if (e.clientX < innerWidth / 3) prev(); else next(); });
  el.addEventListener('pointerdown', e => { x0 = e.pointerType === 'touch' ? e.clientX : null; wake(); }); el.addEventListener('pointerup', e => { if (typeof x0 !== 'number') return; const d = e.clientX - x0; if (Math.abs(d) > 40) { d < 0 ? next() : prev(); x0 = 'swiped'; } }); el.addEventListener('pointermove', wake);
  wake(); draw(); document.addEventListener('fullscreenchange', full); el.requestFullscreen?.().catch(() => {}); el.focus(); return end;
}

// the notes, the next slide and a clock in a window of their own
const W = { win: null, i: null };
export function notesWindow(o, at) {
  if (W.win && !W.win.closed) return W.win.focus(); const w = W.win = open('', 'aqeelos-notes', 'width=520,height=420'); if (!w) return o.A.toast('The browser did not allow a new window. Allow pop-ups for this page and press it again.', 'neg');
  const d = w.document, t0 = Date.now(); d.title = 'Speaker notes'; d.body.style.cssText = 'margin:0;padding:24px;font:16px/1.6 Inter,system-ui,sans-serif;background:#0b1633;color:#fff';
  const [top, now, text, next] = ['div', 'h1', 'div', 'p'].map(t => d.body.appendChild(d.createElement(t))); top.style.cssText = next.style.cssText = 'font-size:14px;color:#a9b6d3'; now.style.cssText = 'font-size:20px;line-height:28px;margin:8px 0 12px'; text.style.cssText = 'font-size:18px;white-space:pre-wrap'; next.style.marginTop = '20px';
  const draw = () => { if (w.closed) return clearInterval(t); const l = o.deck.slides, i = W.i ?? at(), s = l[i] || {}, n = l[i + 1], c = Math.floor((Date.now() - t0) / 1000); top.textContent = `Slide ${i + 1} of ${l.length}, ${Math.floor(c / 60)}:${String(c % 60).padStart(2, '0')}`; now.textContent = s.title || ''; text.textContent = s.notes || 'No notes for this slide'; next.textContent = n ? 'Next: ' + (n.title || LAYOUT_NAMES[n.layout]) : 'This is the last slide'; }, t = setInterval(draw, 500); draw();
}
