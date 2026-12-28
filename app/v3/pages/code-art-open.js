// Opens an artifact so that it fills the window (code-full.js) and gives the editor of its kind what they all need: saving with its
// words in the head, undo and redo, a lock while Code writes, reading again what Code changed, the menu, share and download.
import { full, askSide } from './code-full.js';
import { btn } from '../ui.js';
import { icon } from '../icons.js';
import { mid, ib } from './code-ui.js';
import { listMenu } from './chat-ui.js';
import { preMark } from '../ui.js';
import { kindOf, typeOf } from './code-art-kit.js';

const VIEW = {
  deck: () => import('./code-deck.js').then(m => m.deckView), doc: () => import('./code-doc.js').then(m => m.docView), data: () => import('./code-data.js').then(m => m.dataView),
  design: () => import('./code-design.js').then(m => m.designView), media: () => import('./code-media.js').then(m => m.mediaView),
};

// T: { ctx, K, M, list(), open(slug), reload(), left(slug) }
export async function openArt(T, o) {
  const { ctx, K, M } = T, A = ctx.A, type = typeOf(o); let state = 'saved', on = false, view = null, asked = 0, last = Date.now(), seen = o.mtime;
  const writes = () => !!(ctx.chat?.running?.() || ctx.p?.chats?.some(c => c.busy === 'running'));
  const ver = () => { const n = E.o.versions?.length || 0; return on ? 'Code is writing' : state === 'saving' ? 'Saving' : state === 'later' ? 'Saves when Code is done' : state === 'bad' ? 'Not saved' : n ? `Version ${n}, saved` : 'Saved'; };
  const F = full(A, {
    ic: kindOf(o).ic, name: o.title, ver: '', async on(what, b) {
      if (what === 'name') return M.names(b, E.o, E); if (what === 'share') return M.share(E.o); if (what === 'download') { await view?.flush?.(); return M.download(b, E.o, view); }
      if (what === 'more') return M.menu(b, E.o, E); if (what === 'undo' || what === 'redo') return on ? A.toast('Code is writing. Wait until it is done.') : view?.[what]?.();
      view?.on?.(what, b);
    },
    async leave() { if (view?.flush && await view.flush() === false) return A.confirm({ title: 'Leave without saving?', body: 'The last change could not be saved on the computer. It is lost when you leave.', yes: 'Leave', no: 'Stay', danger: true }); return true; },
    close() { clearInterval(tick); view?.leave?.(); view = null; T.left(E.o.slug); },
  });
  F.el.classList.add('ca-full', 'ca-' + type); F.body.innerHTML = `<div class="ca-wait" role="status">${preMark(40)}<span>Opening ${kindOf(o).one === 'Slides' ? 'the slides' : 'it'}</span></div>`;
  const slow = setTimeout(() => { const s = F.body.querySelector('.ca-wait span'); if (s) s.textContent = `${ctx.pc?.here ? 'This computer' : ctx.pc?.name || 'The computer'} is slow to answer right now`; }, 8000);

  const E = {
    ctx, K, M, T, F, o, get view() { return view; }, get running() { return on; },
    head(x = {}) { F.set({ ...x, name: E.o.title, ver: ver() }); },
    state(s) { state = s; E.head(); }, named(v) { E.o.title = v; E.head(); },
    // text that saves itself a moment after the last change. get() gives the text; known(text): what is on the computer now, done(): it is on the computer. While Code works in the project the computer takes no changes: it tries again until it does
    saver(path, get, ms = 700, done) {
      let t = 0, dirty = false, at = null, going = null, told = false;
      const S = {
        get dirty() { return dirty; }, known(x) { at = x; dirty = false; }, same: x => x === at,
        touch() { dirty = true; E.state('saving'); clearTimeout(t); t = setTimeout(S.flush, ms); },
        async flush() {
          clearTimeout(t); if (going) await going; if (!dirty) return true; const x = get(); if (x === at) { dirty = false; E.state('saved'); return true; }
          going = K.write(path, x).then(() => { at = x; told = false; dirty = get() !== x; if (dirty) S.touch(); else { E.state('saved'); E.count(); done?.(); } return true; }, e => { if (/build to finish/i.test(e.message)) { E.state('later'); t = setTimeout(S.flush, 3000); return false; } E.state('bad'); if (!told) { told = true; A.toast(e.message || 'This could not be saved', 'neg', { label: 'Try Again', run: () => { told = false; S.flush(); } }); } return false; });
          const ok = await going; going = null; return ok;
        },
      };
      return S;
    },
    // the versions are counted again after a save, not more than every few seconds
    count() { clearTimeout(asked); asked = setTimeout(() => look(), 1200); },
    async reread() { await look(); await view?.reread?.(); }, big() { if (view?.big) return view.big(); if (document.fullscreenElement) document.exitFullscreen(); else F.el.requestFullscreen?.().catch(() => A.toast('The browser did not allow full screen', 'neg')); },
    close: force => F.close(force),
    // a column beside it with "Ask Code"; on small windows it is behind a button of the tools (E.sideB) and closes with its cross
    side(o1) { const s = document.createElement('aside'); s.className = 'cn-side ca-side'; F.body.append(s); if (o1) E.ask(s, o1); return s; },
    ask(host, o1) { return E.asks = askSide(ctx, host, { ...o1, close: () => E.showSide(false) }); },
    // on a wide window the column is there until it is closed; on a small one it is away until it is asked for
    sideOn: () => (innerWidth <= 1100 ? F.el.classList.contains('ca-side-on') : !F.el.classList.contains('ca-noside')),
    showSide(x) { const on = x ?? !E.sideOn(); if (innerWidth <= 1100) F.el.classList.toggle('ca-side-on', on); else F.el.classList.toggle('ca-noside', !on); },
    sideB: (label = 'Ask Code', ic = 'chat') => ib(ic, label, 'ca-sideb', 'data-k="side"'),
    // puts words in the box "Ask Code", or in the message box of the chat when this editor has none open
    say(text) { if (!ctx.chat) return A.toast('Open a chat of this project first, then ask there', 'neg'); ctx.chat.say(text); if (E.asks) E.showSide(true); E.asks?.draw(); },
    write(text) { if (E.asks) { E.showSide(true); return E.asks.text(text); } T.toBox(text, E); },
    fail(e, again) { const net = /failed to fetch|networkerror|load failed/i.test(e.message); F.body.innerHTML = mid('warn', 'This did not open', net ? 'The computer did not answer. Try again in a moment.' : e.status === 404 || /not found|no such/i.test(e.message) ? 'The file is not in the project any more. Someone may have deleted or moved it.' : `${e.message}. Try again in a moment.`, btn('Try Again', { attrs: 'data-again' }), 'neg'); F.body.querySelector('[data-again]').onclick = again; },
  };
  async function look() { try { await T.reload(true); const n = T.list().find(x => x.slug === E.o.slug); if (n && !F.closed) { const was = E.o; E.o = n; E.head(); return n.mtime !== was.mtime; } } catch (e) { /* tried again at the next look */ } return false; }
  // while Code writes, look every 2.5 s, else now and then: someone may have changed it on the computer
  const tick = setInterval(async () => {
    const w = writes(); if (w !== on) { on = w; F.el.classList.toggle('ca-busy', on); E.head(); view?.busy?.(on); if (!on) { last = Date.now(); await look(); seen = E.o.mtime; view?.reread?.(); return; } }
    if (Date.now() - last < (on ? 2500 : ctx.pc?.here ? 8000 : 15000) || document.visibilityState !== 'visible' || !ctx.pc?.on) return; last = Date.now();
    await look(); if (E.o.mtime !== seen && !F.closed) { seen = E.o.mtime; view?.reread?.(); }
  }, 800);
  const start = async n => {
    F.body.innerHTML = F.body.querySelector('.ca-wait') ? F.body.innerHTML : `<div class="ca-wait" role="status">${preMark(40)}<span>Opening it</span></div>`;
    try { const f = await VIEW[type](); if (F.closed) return; const v = await f(E); if (F.closed) return v?.leave?.(); view = v; on = writes(); F.el.classList.toggle('ca-busy', on); if (on) view.busy?.(true); E.head(); T.restyled = () => view?.restyle?.(); }
    // a restart of Code on the computer cuts off what was being read: one more try by itself before it says so
    catch (e) { if (!F.closed && n !== 2 && /failed to fetch|did not answer/i.test(e.message)) { await new Promise(r => setTimeout(r, 1500)); if (!F.closed) return start(2); } else if (!F.closed) { console.error(e); E.fail(e, start); } } finally { clearTimeout(slow); }
  };
  E.head(); await start(); return E;
}

// the tools row of an editor: one string of buttons, presses arrive with data-k; menus and drops use the same
export function toolbar(E, html, press) {
  const t = E.F.tools; t.hidden = false; if (t.dataset.h !== html) { t.dataset.h = html; t.innerHTML = html; }
  if (!t.dataset.on) { t.dataset.on = 1; t.addEventListener('mousedown', e => { if (e.target.closest('[data-k]') && !e.target.closest('input,select')) e.preventDefault(); }); t.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b && !b.disabled) { if (b.dataset.k === 'side') return E.showSide(); t.press(b.dataset.k, b); } }); }
  t.press = press; return t;
}
export const drop = (k, label, o = {}) => `<button class="cn-drop${o.cls ? ' ' + o.cls : ''}" type="button" data-k="${k}" aria-haspopup="menu" aria-expanded="false"${o.title ? ` title="${o.title}" aria-label="${o.title}"` : ''}${o.disabled ? ' disabled' : ''}>${o.icon ? icon(o.icon) : ''}<span>${label}</span>${icon('down', 'chev')}</button>`;
export const tb = (ic, label, k, on, dis) => ib(ic, label, on ? 'cn-on' : '', `data-k="${k}"${on !== undefined ? ` aria-pressed="${!!on}"` : ''}${dis ? ' disabled' : ''}`);
export const tl = (html, label, k, on, dis) => `<button class="icbtn${on ? ' cn-on' : ''}" type="button" data-k="${k}" aria-label="${label}" title="${label}" aria-pressed="${!!on}"${dis ? ' disabled' : ''}>${html}</button>`;
export const menuAt = (b, items, o = {}) => listMenu(b, items, { width: 240, ...o });
// the pictures of lining things up, for slides and designs
export const svg = d => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
export const AL = { left: ['Left edges', 'M4 3v18M8 7h10v4H8zM8 14h6v4H8z'], hcenter: ['Middles, across', 'M12 3v18M6 7h12v4H6zM9 14h6v4H9z'], right: ['Right edges', 'M20 3v18M6 7h10v4H6zM10 14h6v4h-6z'], top: ['Top edges', 'M3 4h18M7 8v10h4V8zM14 8v6h4V8z'], vcenter: ['Middles, down', 'M3 12h18M7 6v12h4V6zM14 9v6h4V9z'], bottom: ['Bottom edges', 'M3 20h18M7 6v10h4V6zM14 10v6h4v-6z'], 'dist-h': ['Same space across', 'M4 4v16M20 4v16M10 8h4v8h-4z'], 'dist-v': ['Same space down', 'M4 4h16M4 20h16M8 10h8v4H8z'], front: ['To the front', 'M9 9h11v11H9zM15 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h4'], back: ['To the back', 'M4 4h11v11H4zM9 15v4a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-4'] };
export const TA = { left: ['Left', 'M4 6h16M4 10h10M4 14h16M4 18h10'], center: ['In the middle', 'M4 6h16M7 10h10M4 14h16M7 18h10'], right: ['Right', 'M4 6h16M10 10h10M4 14h16M10 18h10'] };
