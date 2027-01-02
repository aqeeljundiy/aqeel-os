// The live screen beside the chat (frame board "Live Screen"): what the agent sees, from the AI box's screen or from
// your own browser, docked on the right of the chat (drag its left edge to resize) or popped out into its own tab.
// Take over to click and type yourself; Done hands it back. The same panel shows Flows (src 'flows', flow-host.js). Server calls:
//   AI box      /ui/screens/<agent> (running, waking, asleep), /ui/screens/<agent>/start, the noVNC page /screen/vnc.html
//   my browser  /ui/local-browser/frame?session=&title= (a picture every 1.5 s), /ui/local-browser/focus?session=
import { icon } from '../icons.js';
import { esc } from '../fmt.js';
import { tag } from '../ui.js';
import { ring, copy, cssReady } from './chat-ui.js';
import { mountTab } from './flow-host.js';

const W = { get: () => +localStorage.getItem('aq3-screen-w') || 480, set: v => localStorage.setItem('aq3-screen-w', String(Math.round(v))) };

const vncSrc = (agent, control) => '/screen/vnc.html?autoconnect=0&reconnect=1&reconnect_delay=1500&resize=scale&show_dot=1&path=' + encodeURIComponent('screen/websockify?agent=' + agent) + '&view_only=' + (control ? 0 : 1);

// o: { agent, name, src: 'box'|'mine'|'flows', flow, sid(), title(), onSrc(src), onClose() }
function screenPanel(A, o) {
  const el = document.createElement('section');
  el.className = 'cx-scr'; el.setAttribute('aria-label', 'Live screen');
  let big = false, flows = null, flow = o.flow || '', turn = 0;
  const setW = w => A.sizePanel(Math.round(Math.min(innerWidth * .65, w)));
  // wide: over the chat and its list, like Code's side panel
  const resize = () => { el.classList.toggle('is-big', big); document.documentElement.classList.toggle('scr-open', !big); if (big) A.sizePanel(0); else setW(W.get()); };
  resize(); addEventListener('resize', resize);
  let boxAt = 0, boxScr; let src = o.src, st = null, control = false, frame = null, quiet = 0, shown = false, timer = 0, busy = false, setup = false;
  el.innerHTML = `<div class="cx-scr-grip" role="separator" aria-orientation="vertical" aria-label="Drag to resize the screen" tabindex="0"></div>
    <div class="cx-scr-in"><div class="cx-scr-h"></div><div class="cx-scr-v"></div><div class="cx-scr-f"></div></div>`;
  const head = el.querySelector('.cx-scr-h'), view = el.querySelector('.cx-scr-v'), foot = el.querySelector('.cx-scr-f');

  const state = () => {
    if (src === 'box') {
      if (!st) return { tag: tag('Connecting', 'blue') };
      if (st.error) return { tag: tag('Not available', 'neg') };
      if (st.waking) return { tag: tag('Waking', 'blue') };
      if (!st.running) return { tag: tag('Off', 'grey') };
      return { tag: control ? tag('You are in control', 'cau') : tag('Live', 'pos') };
    }
    if (!frame) return { tag: tag('Connecting', 'blue') };
    return { tag: frame.tag };
  };
  const drawHead = () => {
    const tabs = `<div class="seg" role="tablist" aria-label="What to show">${[['flows', 'Flows'], ['box', 'AI box'], ['mine', 'My browser']].map(([v, l]) => `<button type="button" role="tab" data-src="${v}" aria-selected="${src === v}"${v === 'flows' ? ` aria-label="Flows" title="Flows"` : ''}>${v === 'flows' ? icon('bolt') + (src === v ? l : '') : l}</button>`).join('')}</div>`;
    const shut = name => `<button class="icbtn" type="button" data-s="close" aria-label="${name}" title="${name}">${icon('x')}</button>`;
    if (src === 'flows') { head.innerHTML = `${tabs}<span class="grow"></span>${A.phone() ? '' : `<button class="icbtn" type="button" data-s="big" aria-label="${big ? 'Restore panel' : 'Expand panel'}" title="${big ? 'Restore panel' : 'Expand panel'}">${icon(big ? 'panel' : 'expand')}</button>`}${shut('Close panel')}`; return; }
    const s = state(), addr = src === 'mine' ? frame?.url : '';
    head.innerHTML = `${tabs}${s.tag}<span class="grow"></span>
      <button class="icbtn" type="button" data-s="copy" aria-label="Copy the page address" title="Copy the page address"${addr ? '' : ' disabled'}>${icon('copy')}</button>
      <button class="icbtn" type="button" data-s="pop" aria-label="Open in its own tab" title="Open in its own tab">${icon('external')}</button>
      ${shut('Close the screen')}`;
  };
  const say = (title, text, btn = '', spin = false) => {
    const h = `<div class="cx-scr-say">${spin ? ring(20) : ''}<b>${esc(title)}</b><span>${esc(text)}</span>${btn}</div>`;
    if (view.dataset.h !== h) { view.dataset.h = h; view.innerHTML = h; }
  };

  // ---------- the AI box's screen ----------
  async function boxRefresh() {
    try { st = await A.ui('/screens/' + encodeURIComponent(o.agent)); } catch (e) { st = { error: e.status === 403 ? `Only an admin can watch ${o.name}'s screen` : e.message || 'The AI box did not answer' }; }
    // the screen list can say running while the box itself has no screen up (noVNC answers 502): the box's own view wins,
    // so the panel shows Off with Turn On Now, as the AI box page does
    if (st && st.running && !st.waking) {
      if (!boxAt || Date.now() - boxAt > 15000) { boxAt = Date.now(); boxScr = await A.ui('/box').then(b => b.screens ?? null, () => undefined); }
      const aw = boxScr && boxScr.awake;
      if (boxScr === null || (aw && typeof aw === 'object' && !Object.keys(aw).length)) st = { ...st, running: false };
    }
    if (!el.isConnected) return;
    drawHead(); drawBox();
  }
  function drawBox() {
    if (!st) { say('Reaching the AI box', `Looking for ${o.name}'s screen`, '', true); foot.innerHTML = ''; return; }
    if (st.error) { say('The screen is not available', st.error); foot.innerHTML = ''; return; }
    if (st.waking) { say('Waking the screen', 'Starting the screen, about 10 seconds. Its tabs open again by themselves.', '', true); foot.innerHTML = ''; return; }
    if (!st.running) { say('The screen is off', 'The screen sleeps after 15 minutes without work', `<button class="btn btn-dark" type="button" data-s="on">Turn On Now</button>`); foot.innerHTML = ''; return; }
    const want = vncSrc(o.agent, control);
    const ifr = view.querySelector('iframe');
    if (!ifr || ifr.dataset.src !== want) { view.dataset.h = ''; view.innerHTML = `<iframe title="${esc(o.name)}'s screen" src="${esc(want)}" data-src="${esc(want)}" allow="clipboard-read; clipboard-write"></iframe>`; }
    // the browser button stands down here: a phone's top row has no room for a sixth button
    const web = `<button class="icbtn bd" type="button" data-s="browser" aria-label="Open a browser on this screen" title="Open a browser on this screen">${icon('globe')}</button>`;
    foot.innerHTML = control ? `<span>${esc(o.name)} waits until you press Done</span>${web}<button class="btn btn-dark" type="button" data-s="done">Done</button>`
      : `<span>You see what ${esc(o.name)} does</span>${web}<button class="btn btn-dark" type="button" data-s="take">Take Over</button>`;
  }

  // ---------- your own browser ----------
  async function mineTick() {
    if (busy || document.hidden || !el.isConnected) return; busy = true;
    try {
      let f = {};
      try { f = await A.ui('/local-browser/frame', { q: { session: o.sid() || '', title: o.title() || '' } }); } catch (e) { f = { error: e.message }; }
      if (!el.isConnected || src !== 'mine') return;
      const silent = f.error || f.timeout || (f.connected && !f.none && !f.inactive && !f.data);
      if (f.error) frame = { tag: tag('Not answering', 'neg') }, say('aqeelOS cannot be reached right now', 'Check your internet connection. It tries again by itself.');
      else if (silent) {
        if (++quiet < 3 && !shown) { frame = { tag: tag('Connecting', 'blue') }; say('Connecting', 'Reaching your Chrome', '', true); }
        else if (!shown) { frame = { tag: tag('Not answering', 'neg') }; say('Your browser is not answering', 'Chrome is open but the helper is quiet, or Chrome is asleep', `<button class="btn" type="button" data-s="again">${icon('refresh')}<span>Check Again</span></button>`); }
      } else if (!f.connected) { quiet = 0; frame = { tag: tag('Not connected', 'neg') }; if (setup) drawSetup(); else say('Your browser is not connected', 'The aqeelOS helper is not installed. Agents can work in your own Chrome once it is set up.', `<button class="btn btn-dark" type="button" data-s="setup">Set It Up</button>`); }
      else if (f.none) { quiet = 0; frame = { tag: tag('Nobody uses it', 'grey') }; say('No agent works in your browser now', 'When an agent asks where to work, pick My browser. Its tab shows up here.'); }
      else if (f.inactive) { quiet = 0; frame = { tag: tag('In the background', 'grey'), url: f.url }; say('The agent’s tab is in the background', 'Its tab is hidden, so the picture is still', `<button class="btn" type="button" data-s="focus">Show Tab</button>`); }
      else if (f.data) {
        quiet = 0; shown = true; frame = { tag: tag('Live', 'pos'), url: f.url };
        let img = view.querySelector('img');
        if (!img) { view.dataset.h = ''; view.innerHTML = `<div class="cx-scr-addr">${esc(f.url || '')}</div><img alt="The agent's tab in your browser">`; img = view.querySelector('img'); }
        img.src = f.data; const ad = view.querySelector('.cx-scr-addr'); if (ad) ad.textContent = f.url || f.title || '';
      }
      foot.innerHTML = shown && f.data ? `<span>${esc(o.name)} is working${f.title ? ' in ' + esc(f.title) : ''}</span><button class="btn btn-dark" type="button" data-s="focus">Take Over</button>` : '';
      drawHead();
    } finally { busy = false; }
  }
  const drawSetup = () => { view.dataset.h = ''; view.innerHTML = `<div class="cx-scr-setup"><b>Let agents use your Chrome</b><ol><li>Install the aqeelOS helper. Download it below and load it in Chrome's Extensions page.</li><li>Sign in to it with your aqeelOS username</li><li>Keep one Chrome window open. Agents open their own tab in it.</li></ol><div class="cx-scr-acts"><a class="btn" href="/ui/local-browser/extension.zip" download>${icon('down')}<span>Download the Helper</span></a><button class="btn btn-dark" type="button" data-s="again">${icon('refresh')}<span>Check Connection</span></button></div></div>`; };

  // ---------- switching, clicks and resizing ----------
  function start() {
    clearInterval(timer); flows?.leave(); flows = null; const mine = ++turn;
    view.dataset.h = ''; view.innerHTML = ''; foot.innerHTML = ''; quiet = 0; shown = false; frame = null; control = false;
    if (src !== 'flows' && big) { big = false; resize(); }
    el.classList.toggle('is-flows', src === 'flows'); el.setAttribute('aria-label', src === 'flows' ? 'Flows' : 'Live screen');
    drawHead();
    if (src === 'flows') {
      const was = flow;
      mountTab(view, A, { agent: o.agent, chat: () => o.sid() || '', flow, gone: () => mine !== turn, onAway: () => { if (matchMedia('(max-width: 1023px)').matches) o.onClose(); } }).then(t => { if (mine !== turn) return t?.leave(); flows = t; if (flow !== was) t?.open(flow); }, () => { if (mine === turn) { view.innerHTML = `<div class="cx-scr-say"><b>Flows did not open</b><span>aqeelOS was updated while it was open, or the connection broke</span><button class="btn" type="button" data-s="flows">Try Again</button></div>`; } });
      return;
    }
    if (src === 'box') { st = null; drawBox(); boxRefresh(); timer = setInterval(() => { if (!document.hidden) boxRefresh(); }, 5000); }
    else { say('Connecting', 'Reaching your Chrome', '', true); mineTick(); timer = setInterval(mineTick, 1500); }
  }
  el.addEventListener('click', async e => {
    const s = e.target.closest('[data-src]'); if (s) { src = s.dataset.src; o.onSrc && o.onSrc(src); start(); return; }
    const b = e.target.closest('[data-s]'); if (!b) return;
    const a = b.dataset.s;
    if (a === 'close') o.onClose();
    else if (a === 'big') { big = !big; resize(); drawHead(); }
    else if (a === 'flows') start();
    else if (a === 'copy') { if (frame?.url) copy(A, frame.url, 'Copied the page address'); }
    else if (a === 'pop') window.open(src === 'box' ? vncSrc(o.agent, false) : '/' + location.hash, '_blank', 'noopener');
    else if (a === 'on') { await A.act(b, () => A.ui('/screens/' + encodeURIComponent(o.agent) + '/start', { body: {} })); boxAt = 0; boxRefresh(); }
    else if (a === 'browser') { await A.act(b, () => A.ui('/screen/browser', { method: 'POST', q: { agent: o.agent }, body: {} }), 'A browser opens on the screen'); }
    else if (a === 'take') { control = true; drawHead(); drawBox(); }
    else if (a === 'done') { control = false; drawHead(); drawBox(); }
    else if (a === 'focus') { await A.act(b, () => A.ui('/local-browser/focus', { method: 'POST', q: { session: o.sid() || '' }, body: {} })); }
    else if (a === 'setup') { setup = true; drawSetup(); }
    else if (a === 'again') { quiet = 0; setup = false; say('Connecting', 'Reaching your Chrome', '', true); mineTick(); }
  });
  const grip = el.querySelector('.cx-scr-grip');
  grip.addEventListener('pointerdown', e => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId); el.classList.add('drag');
    const x0 = e.clientX, w0 = el.getBoundingClientRect().width, max = Math.max(360, innerWidth * 0.65);
    const mv = ev => setW(Math.min(max, Math.max(320, w0 - (ev.clientX - x0))));
    const up = () => { el.classList.remove('drag'); W.set(el.getBoundingClientRect().width); grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); };
    grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up);
  });
  grip.addEventListener('keydown', e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const w = Math.min(900, Math.max(320, el.getBoundingClientRect().width + (e.key === 'ArrowLeft' ? 24 : -24))); setW(w); W.set(w); });
  start();
  return { el, src: () => src, setSrc(v) { if (v !== src) { src = v; start(); } },
    // point Flows at one flow, or at the list with ''
    flow(id) { flow = id || ''; if (src !== 'flows') return this.setSrc('flows'); if (flow) flows?.open(flow); else flows?.list(); }, refresh() { flows?.refresh?.(); },
    destroy() { turn++; removeEventListener('resize', resize); A.sizePanel(0); flows?.leave(); flows = null; clearInterval(timer); leave(el); } };
}

// ---------- from any page: openScreen(A, src, o), isOpen(), close(), onScreenChange(fn), screenContext(o) ----------
// src 'box' (the AI box screen), 'mine' (my browser) or 'flows' (o.flow: which one, '' the list). o.agent picks the agent (else the one the frame has, else the
// first). A page that knows its chat tells the panel with screenContext({ agent, sid(), title() }), and clears it with
// screenContext(null) when it leaves; the panel then follows that chat's agent and session.
let open = null, ctx = null; const subs = new Set();
const tell = () => subs.forEach(f => { try { f(open ? open.panel.src() : null); } catch (e) { /* a listener that left */ } });
export const isOpen = () => (open ? open.panel.src() : null);
export const onScreenChange = fn => { subs.add(fn); return () => subs.delete(fn); };
// round 5 (owner: the side panel was not smooth): the panel slides out before it goes; with reduced motion it goes at once
const leave = node => {
  if (!node.isConnected || globalThis.aqDesktop || matchMedia('(prefers-reduced-motion: reduce)').matches) return node.remove();
  node.classList.add('leaving'); let done = false; const end = () => { if (!done) { done = true; node.remove(); } };
  node.addEventListener('animationend', end, { once: true }); setTimeout(end, 320);
};
export function close() {
  if (!open) return;
  open.panel.destroy(); if (open.scrim) leave(open.scrim); removeEventListener('keydown', open.key, true);
  document.documentElement.classList.remove('scr-open'); open = null; tell();
}
export async function openScreen(A, src = 'box', o = {}) {
  A.exitFocus?.();
  await cssReady(A, 'chat-screen');
  const agent = o.agent || ctx?.agent || (A.curAgent && A.curAgent()) || A.agents[0];
  if (open && open.agent === agent) { if (o.flow !== undefined && src === 'flows') open.panel.flow(o.flow); else open.panel.setSrc(src); tell(); return open.panel; }
  close();
  const panel = screenPanel(A, { agent, name: A.agentName(agent), src, flow: o.flow, sid: () => (ctx && ctx.agent === agent ? ctx.sid() : '') || '', title: () => (ctx && ctx.agent === agent ? ctx.title() : '') || '', onSrc: () => tell(), onClose: () => close() });
  let scrim = null;
  if (matchMedia('(max-width: 640px)').matches) { scrim = document.createElement('div'); scrim.className = 'cx-scr-scrim'; scrim.addEventListener('click', close); document.body.append(scrim); }
  const key = e => { if (e.key === 'Escape' && scrim) { e.stopPropagation(); close(); } };
  addEventListener('keydown', key, true);
  document.body.append(panel.el);
  document.documentElement.classList.add('scr-open');
  open = { panel, agent, scrim, key }; tell();
  return panel;
}
// the open chat's agent wrote to a flow: what stands in the panel is read again
export const freshFlows = () => open?.panel.refresh();
export const toggleScreen = (A, src, o) => (isOpen() === src ? close() : openScreen(A, src, o));
export function screenContext(c) {
  const was = ctx?.agent; ctx = c;
  if (open && c && c.agent !== open.agent) { const src = open.panel.src(); close(); openScreen(c.A, src, { agent: c.agent }); }
  else if (!c && was) { /* stays open on the next page, with the same agent */ }
}
