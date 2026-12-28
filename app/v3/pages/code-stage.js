// A page of the project inside an editor: a design you change by hand, a dashboard, the built app. Web pages can only be framed by the
// computer they are on, so it goes through a page of that computer (code/stage.js) which carries the messages of code/preview-edit.js
// both ways. From another computer or a phone it is a picture instead, and "Ask Code" still changes the page.
import { esc } from '../fmt.js';
import { btn, preMark } from '../ui.js';
import { mid } from './code-ui.js';
import { listMenu } from './chat-ui.js';
import { APP } from './code-api.js';

const PAGES = APP.replace(/\d+$/, p => +p + 1);
export const pageUrl = (K, path) => `${PAGES}/preview/${K.pid}/${path.split('/').map(encodeURIComponent).join('/')}`;

// o: { path, first(): what the page hears before it is shown, on(message) of the page, live(yes): can it be changed here, plain: no zoom }
export function stage(E, host, o = {}) {
  const { K, ctx } = E, path = o.path || E.o.path; let f = null, live = false, gone = false, zoom = 1, own = false, frames = [], w = 0, h = 0, t = 0, pic = '', asked = 0;
  host.classList.add('ca-page'); const wait = words => { host.querySelector('.ca-wait')?.remove(); if (words) host.insertAdjacentHTML('beforeend', `<div class="ca-wait" role="status">${preMark(40)}<span>${esc(words)}</span></div>`); };
  const send = m => f?.contentWindow?.postMessage(m, APP), post = m => send({ aq: 'page', m });
  const S = {
    post, get live() { return live; }, get frames() { return frames; }, get zoom() { return zoom; },
    setZoom(z, auto) { zoom = Math.max(.1, Math.min(2, Math.round(z * 100) / 100)); own = !auto; post({ cba: 'zoom', value: zoom }); o.on?.({ cba: 'zoomed', value: zoom }); },
    // a design with frames is made to fit; a page that flows (a dashboard) already does
    fit() { if (host.clientWidth < 80) return; const a = host.clientWidth - 24, b = host.clientHeight - 24; S.setZoom(frames.length ? Math.min(1, a / (w || a), b / (h || b)) : 1, true); },
    zoomMenu(b) { listMenu(b, [{ label: 'Fit to the Window', on: !own, run: S.fit }, '-', ...[.25, .5, .75, 1, 1.5, 2].map(z => ({ label: Math.round(z * 100) + '%', on: own && z === zoom, run: () => S.setZoom(z) }))], { width: 200, alignLeft: false, label: 'Zoom' }); },
    reload() { if (gone) return; if (!ctx.pc?.here) return picture(); if (f && live) return send({ aq: 'open', src: `/preview/${K.pid}/${path.split('/').map(encodeURIComponent).join('/')}` }); if (!f) open(); },
    outside() { window.open(pageUrl(K, path), '_blank', 'noopener'); },
    leave() { gone = true; clearTimeout(t); clearInterval(back); removeEventListener('message', heard); ro.disconnect(); f?.remove(); if (pic) URL.revokeObjectURL(pic); },
  };
  function heard(e) {
    if (e.origin !== APP || !f || e.source !== f.contentWindow || !e.data?.cbaStage) return; const d = e.data;
    if (d.type === 'ready') { clearTimeout(t); t = setTimeout(() => picture(true), 15000); if (!live && Date.now() - asked > 3000) { asked = Date.now(); send({ aq: 'open', src: `/preview/${K.pid}/${path.split('/').map(encodeURIComponent).join('/')}` }); } }
    else if (d.type === 'error') picture(true);
    else if (d.type === 'open') { clearTimeout(t); if (!live) { live = true; wait(''); f.classList.add('on'); o.live?.(true); } post({ cba: 'zoom', value: zoom }); for (const m of o.first?.() || []) post(m); }
    else if (d.type === 'page') { const m = d.m; if (m.cba === 'zoomed') { zoom = m.value; own = true; } if (m.cba === 'frames') { frames = m.list || []; w = m.width || 0; h = m.height || 0; if (!own) S.fit(); else post({ cba: 'zoom', value: zoom }); } o.on?.(m); }
  }
  function open() {
    wait(o.words || 'Opening the page'); f = Object.assign(document.createElement('iframe'), { className: 'ca-live', title: E.o.title, src: APP + '/stage', allow: 'local-network-access; clipboard-read; clipboard-write; fullscreen' });
    f.onload = () => send({ aq: 'hello' }); host.append(f); t = setTimeout(() => picture(true), 9000);   // an older copy on the computer does not have this page yet
  }
  // no live page here: how it looks, made on the computer
  async function picture(tried) {
    clearTimeout(t); f?.remove(); f = null; live = false; o.live?.(false); if (gone) return; if (!pic) wait(`Making a picture of it on ${ctx.pc?.here ? 'this computer' : ctx.pc?.name || 'the computer'}`);
    try {
      const r = await K.api('/output/export' + K.Q({ slug: E.o.slug, format: 'png' }), undefined, { raw: true }); if (gone) return; const old = pic; pic = URL.createObjectURL(new Blob([r.bytes], { type: r.type || 'image/png' }));
      wait(''); host.querySelector('.ca-still')?.remove(); host.insertAdjacentHTML('afterbegin', `<div class="ca-still" tabindex="0"><img src="${pic}" alt="${esc(E.o.title)}"><p>${tried ? 'This is a picture. The page itself did not open, so it cannot be changed by hand now.' : `This is a picture. To change it by hand, open aqeelOS on ${esc(ctx.pc?.name || 'the computer itself')}.`} Ask Code can change it from here.</p>${tried ? btn('Try Again', { attrs: 'data-again' }) : ''}</div>`);
      host.querySelector('[data-again]')?.addEventListener('click', () => { host.querySelector('.ca-still').remove(); URL.revokeObjectURL(pic); pic = ''; open(); }); if (old) URL.revokeObjectURL(old);
    } catch (e) { if (gone) return; wait(''); host.querySelector('.ca-still')?.remove(); host.insertAdjacentHTML('afterbegin', `<div class="ca-still">${mid('warn', 'The page did not open', `${esc(e.message)}. Try again in a moment.`, btn('Try Again', { attrs: 'data-again' }), 'neg')}</div>`); host.querySelector('[data-again]').onclick = () => { host.querySelector('.ca-still').remove(); S.reload(); }; }
  }
  let size = host.clientWidth; const ro = new ResizeObserver(() => { if (Math.abs(host.clientWidth - size) > 8) { size = host.clientWidth; if (live && !own) S.fit(); } });
  // Code on this computer was away for a moment (an update, a restart): the page comes alive again by itself
  let away = false; const back = setInterval(() => { const here = !!ctx.pc?.here; if (!here) away = true; else if (away) { away = false; if (!live && !f) { host.querySelector('.ca-still')?.remove(); open(); } } }, 1500);
  addEventListener('message', heard); ro.observe(host); S.reload(); return S;
}
