// The editor that fills the window (boards "Slides, a document, a design, data, open to edit"): one head with the way back, the
// name, its version, undo, share and download; under it the tools of that kind, the thing itself and a column beside it.
// The kinds of editor fill it in (code-deck.js, code-doc.js, code-design.js, code-data.js).
import { icon } from '../icons.js';
import { esc } from '../fmt.js';
import { btn } from '../ui.js';
import { ring } from './chat-ui.js';
import { reply } from './chat-md.js';
import { ib, whoAv, whoName } from './code-ui.js';

// o: { ic, name, ver, can: {undo, redo}, share, download, main: html, close() }. The answer: { el, head, tools, body, side, set(o), close() }.
// Presses in the head arrive at o.on(what, button): back, name, undo, redo, more, share, download, and data-h of your own buttons.
export function full(A, o) {
  const el = document.createElement('div'); el.className = 'cn-full'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', o.name);
  el.innerHTML = `<div class="cn-fh"></div><div class="cn-ft" hidden></div><div class="cn-fb"></div>`;
  const [head, tools, body] = el.children, back = document.activeElement; let s = { ...o }, shown = '';
  const draw = () => {
    const c = s.can || {}, h = `${ib('back', 'Back to the chat', '', 'data-h="back"')}${icon(s.ic)}<button class="cn-drop cn-fn" type="button" data-h="name" aria-haspopup="menu" aria-expanded="false"><b>${esc(s.name)}</b>${icon('down', 'chev')}</button><span class="cn-dim cn-fver">${esc(s.ver || '')}</span><span class="grow"></span>${s.can ? ib('undo', 'Undo', '', `data-h="undo"${c.undo ? '' : ' disabled'}`) + ib('redo', 'Do it again', '', `data-h="redo"${c.redo ? '' : ' disabled'}`) : ''}${ib('more', 'More', '', 'data-h="more" aria-haspopup="menu" aria-expanded="false"')}${s.share === false ? '' : btn('Share', { attrs: 'data-h="share"' })}${s.download === false ? '' : btn('Download', { icon: 'download', attrs: 'data-h="download" aria-haspopup="menu" aria-expanded="false"' })}${s.main || ''}`;
    if (h !== shown) head.innerHTML = shown = h;
  };
  draw(); head.addEventListener('click', e => { const b = e.target.closest('[data-h]'); if (b && !b.disabled) { if (b.dataset.h === 'back') return api.close(); s.on?.(b.dataset.h, b); } });
  // Esc closes it, unless something inside is open or being typed in; Ctrl Z and Ctrl Y (Shift Ctrl Z) are undo and redo outside a field
  const key = e => {
    if (document.querySelector('.cx-menu, .cn-dialog, dialog[open], .dialog')) return; const typing = e.target.closest?.('input,textarea,[contenteditable="true"]'), mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (e.key === 'Escape' && !typing && !e.defaultPrevented) { e.preventDefault(); api.close(); }
    else if (mod && !typing && s.can && (k === 'z' || k === 'y')) { e.preventDefault(); s.on?.(k === 'y' || e.shiftKey ? 'redo' : 'undo'); }
  };
  document.addEventListener('keydown', key); document.body.append(el); document.documentElement.classList.add('cn-fullon'); el.tabIndex = -1; el.focus({ preventScroll: true });
  let gone = false;
  const api = { el, head, tools, body, set(x) { s = { ...s, ...x }; draw(); }, get closed() { return gone; },
    // o.leave may refuse (return false) while something is not saved
    async close(force) { if (gone) return; if (!force && (await s.leave?.()) === false) return; gone = true; document.removeEventListener('keydown', key); el.remove(); if (!document.querySelector('.cn-full')) document.documentElement.classList.remove('cn-fullon'); s.close?.(); if (back?.isConnected) back.focus({ preventScroll: true }); } };
  return api;
}

// The column "Ask Code" beside an editor: the last thing you asked in the open chat, Code's answer or what it does now, and a small
// box. wrap(text) adds what is meant ("On slide 2 of ..."). ctx.chat is the open chat; with none open, or its computer off, it says so.
export function askSide(ctx, host, { ph, wrap = t => t, title = 'Ask Code', close, top = '' }) {
  host.innerHTML = `<div class="cn-sh"><b>${esc(title)}</b>${close ? ib('x', 'Close', '', 'data-ask="x"') : ''}</div>${top}<div class="cn-sc" tabindex="0"></div><div class="cn-sd"><div class="cx-comp"><div class="cn-chips" hidden></div><div class="cx-inrow"><textarea rows="1" placeholder="${esc(ph)}" aria-label="${esc(ph)}"></textarea></div><div class="cx-crow"><div class="cx-ctl"></div><div class="cx-right"><button class="cx-send" type="button" data-ask="send" aria-label="Send" disabled>${icon('send')}</button></div></div></div></div>`;
  const box = host.querySelector('.cn-sc'), ta = host.querySelector('textarea'), send = host.querySelector('[data-ask="send"]'), ctl = host.querySelector('.cx-ctl'), chips = host.querySelector('.cn-chips'); let shown = '', was = '';
  const draw = () => {
    if (!host.isConnected) return clearInterval(t); const c = ctx.chat, x = c?.recent?.() || {}, on = ctx.pc?.on;
    // what the words are about is on the screen already, so its name at the start and its path are left out
    const you = String(x.you || '').replace(/^(In|On) [^\n]{0,400}?\(outputs\/[^)\n]+\)(, |[^:\n]{0,200}: )/, '').replace(/ \(outputs\/[^)\n]+\)/g, '').replace(/^./, c => c.toUpperCase());
    const h = `${you ? `<div class="cx-u"><div class="cx-bub"><p>${esc(you)}</p></div></div>` : ''}${x.now ? `<div class="cx-a">${whoAv(ctx.A, x.agent)}<div class="cx-ab"><div class="cx-who"><b>${esc(whoName(ctx.A, x.agent))}</b><span class="num">Now</span></div><p class="cn-now">${ring(14)}<span>${esc(x.now)}</span></p></div></div>` : x.text ? `<div class="cx-a">${whoAv(ctx.A, x.agent)}<div class="cx-ab"><div class="cx-who"><b>${esc(whoName(ctx.A, x.agent))}</b><span class="num">${esc(x.time)}</span></div><div class="cx-md md">${reply(x.text)}</div></div></div>` : ''}` || `<p class="cn-nop">${!on ? 'The computer is off, so Code cannot change this now' : 'Say what to change. Code answers here and in the chat.'}</p>`;
    if (h !== shown) { box.innerHTML = shown = h; box.scrollTop = box.scrollHeight; }
    const s = on && c?.side, k = s ? s.ctl + s.chips : ''; if (k !== was) { was = k; ctl.innerHTML = s ? s.ctl : ''; chips.innerHTML = s ? s.chips : ''; chips.hidden = !s?.chips; } send.disabled = !ta.value.trim() || !on || !c; send.classList.toggle('dark', !send.disabled);
  };
  const go = async () => { const v = ta.value.trim(); if (!v || send.disabled) return; ta.value = ''; ta.style.height = ''; draw(); await ctx.chat.tell(wrap(v)); draw(); };
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; draw(); });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } });
  host.addEventListener('click', e => { const b = e.target.closest('[data-ask]'); if (!b) { if (e.target.closest('.cx-comp [data-c], .cx-comp [data-unatt], .cx-comp [data-unpoint]')) { ctx.chat?.press(e); draw(); } return; } if (b.dataset.ask === 'send') go(); else close?.(); });
  const t = setInterval(draw, 700); draw();
  return { draw, text: v => { ta.value = v; ta.dispatchEvent(new Event('input')); ta.focus(); } };
}
