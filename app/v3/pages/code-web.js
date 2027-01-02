// The Browser tab (board "Browser"): the project itself while Code builds it, and any site next to it. It is a real browser on
// the computer that the person and Code share, with its own tabs for each chat. In the aqeelOS app the page is laid over
// this place as a real browser view; everywhere else it comes as pictures and what you press and type goes back.
import { esc, plural } from '../fmt.js';
import { icon } from '../icons.js';
import { btn, preMark } from '../ui.js';
import { menu, listMenu, ring, copy } from './chat-ui.js';
import { C, store, desk, isPhone } from './code-api.js';
import { ib, mid, sm, win, col, inp, cancel } from './code-ui.js';

const KEYS = new Set(['Enter', 'Tab', 'Backspace', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Delete', 'Home', 'End', 'PageUp', 'PageDown']);
const SIZES = [['fit', 'Fit', ''], ['desktop', 'Desktop', '1440'], ['laptop', 'Laptop', '1280'], ['tablet', 'Tablet', '768'], ['mobile', 'Phone', '390']];
const FRAME = { mobile: { pad: 12, radius: 36 }, tablet: { pad: 16, radius: 16 }, laptop: { pad: 12, radius: 8 } };   // the edge drawn around a phone, a tablet and a laptop
const hostOf = u => { try { return new URL(u).host.replace(/^www\./, ''); } catch (e) { return ''; } };
const blank = u => !u || u === 'about:blank' || u.startsWith('chrome-error:');   // the browser's own error page is no page

export function webTab(ctx, tools, body) {
  const A = ctx.A, id = ctx.p.id; let st = { state: '' }, dev = null, err = '', gone = false, on = true, seq = 0, loop = false, busy = '', picking = false, still = '', rect = null, hist = [], asked = '', poll = 0, size = { w: 1280, h: 800 }, fitAt = '';
  body.classList.add('sunk', 'cn-web');
  tools.innerHTML = `${ib('back', 'Back', '', 'data-w="back"')}${ib('refresh', 'Load it again', '', 'data-w="reload"')}<label class="cn-addr"><span class="cn-addr-i"></span><input type="text" aria-label="Address" placeholder="Search or write an address" autocomplete="off" spellcheck="false" enterkeyhint="go"></label><button class="cn-drop" type="button" data-w="size" aria-haspopup="menu" aria-expanded="false"></button>${ib('pick', 'Point at something on the page', '', 'data-w="pick" aria-pressed="false"')}<button class="icbtn" type="button" data-w="tabs" aria-haspopup="menu" aria-expanded="false" aria-label="Open tabs" title="Open tabs"><span class="cn-tabn num">1</span></button>${ib('more', 'More', '', 'data-w="more" aria-haspopup="menu" aria-expanded="false"')}`;
  body.innerHTML = '<div class="cn-stage0"><i class="cn-device" hidden></i><img class="cn-view" alt="The open page" tabindex="0" draggable="false" hidden><div class="cn-outline" hidden><span></span></div></div><div class="cn-say" hidden></div><p class="cn-foot cn-webnote" hidden></p><textarea class="cn-kb" aria-label="Write on the page" autocapitalize="off" autocomplete="off" spellcheck="false" tabindex="-1"></textarea>';
  const stage = body.querySelector('.cn-stage0'), view = body.querySelector('.cn-view'), device = body.querySelector('.cn-device'), outline = body.querySelector('.cn-outline'), say = body.querySelector('.cn-say'), foot = body.querySelector('.cn-webnote'), kb = body.querySelector('.cn-kb');
  const addr = tools.querySelector('input'), addrI = tools.querySelector('.cn-addr-i'), sizeB = tools.querySelector('[data-w="size"]'), tabsN = tools.querySelector('.cn-tabn'), pickB = tools.querySelector('[data-w="pick"]');
  const chat = () => ctx.c?.id || '', own = () => ({ projectId: id, chatId: chat() }), native = () => st.native && desk() && ctx.pc.here && !!(window.aqDesktop.stage || C.hello?.desktop), running = () => st.state === 'running';
  const pref = () => store.get('aq3-cn-size', 'fit');

  // ---------- the project itself: its own page, or its server when it needs one ----------
  const node = () => dev?.info?.kind === 'node', home = () => (node() ? (dev.server?.state === 'running' ? dev.server.url : '') : dev?.preview || '');
  const isHome = u => !!u && [dev?.preview, node() && dev.server?.url].filter(Boolean).some(h => u.startsWith(h) || u + '/' === h);
  const path = u => { const h = [dev?.preview, dev?.server?.url].filter(Boolean).find(x => u.startsWith(x)); return h ? decodeURIComponent(u.slice(h.length).split(/[?#]/)[0]).replace(/^\/|\/$|^index\.html$/g, '') : ''; };
  const nameOf = u => (isHome(u) ? ctx.p.name + (path(u) ? '/' + path(u) : '') : hostOf(u) || u);
  const readDev = async () => { try { dev = await ctx.api('/dev?projectId=' + id); } catch (e) { /* the page still works for sites */ } };

  // ---------- one request of the browser; its answer is how the browser is now ----------
  let generation = 0, request = 0, accepted = 0, ready, wanted = '', missing = 0, frameTimer, put0 = '';
  const valid = gen => !gone && gen === generation;
  function update(x, n) {
    if (!x?.state || n < accepted) return; accepted = n;
    if (st.tab !== x.tab || blank(x.url)) { seq = 0; view.hidden = true; missing = 0; clearTimeout(frameTimer); }   // the page before stays in view until the next one comes
    st = x; err = running() ? '' : x.error || err; draw(); watch();
  }
  const call = async (action, more, quiet) => {
    const gen = generation, n = ++request;
    try { const x = await ctx.api('/browser/' + action, { ...own(), ...more }); if (valid(gen)) { update(x, n); return x; } }
    catch (e) { if (!valid(gen)) return; if (action === 'navigate' || action === 'tab') await status(); if (!quiet && !st.loadError && valid(gen)) A.toast(e.message, 'neg'); }
  };
  const status = async () => {
    const gen = generation, n = ++request;
    try { const x = await ctx.api(`/browser/status?projectId=${id}&chatId=${chat()}`); if (valid(gen)) update(x, n); }
    catch (e) { if (valid(gen) && !st.state) { err = e.message; draw(); } }
  };
  async function begin() {
    const gen = generation;
    if (!dev) await readDev(); if (!valid(gen)) return; draw();
    err = ''; await status(); if (!valid(gen)) return;
    if (!running()) { err = ''; const x = await ctx.api('/browser/start', own()).catch(e => { if (valid(gen)) err = e.message; }); if (!valid(gen)) return; if (x) st = x; if (!running()) { draw(); return; } }
    await call('view', { dpr: Math.max(1, Math.min(2, devicePixelRatio || 1)) }, true); if (!valid(gen)) return; await fit(true);
    if (!valid(gen) || wanted || st.loading || st.loadError) return;
    if (home() && blank(st.url) && !(st.tabs || []).some(t => !blank(t.url))) await visit(home());
    draw(); watch();
  }
  const goHome = () => { const t = (st.tabs || []).find(x => isHome(x.url)); return t ? call('tab', { id: t.id }) : home() ? call(blank(st.url) ? 'navigate' : 'tab', { url: home() }) : draw(); };
  async function visit(u) {
    const gen = generation; busy = u; draw();
    await call('navigate', { url: u }); if (valid(gen) && busy === u) { busy = ''; draw(); watch(); }
  }
  // Reuse the actual tab, including its form state. A later Show can still reopen a page that has since gone away.
  async function look(u) {
    const gen = generation; wanted = u; await ready;
    if (!valid(gen) || !on || wanted !== u) return; await status();
    if (!valid(gen) || !on || wanted !== u) return; wanted = '';
    const tabs = st.tabs || [], t = tabs.find(t => t.id === st.aiTab && t.url === u) || tabs.find(t => t.url === u);
    if (t) { if (t.id !== st.tab) await call('tab', { id: t.id }); else draw(); }
    else if (blank(st.url)) await visit(u); else await call('tab', { url: u });
  }
  // the server of a project: started, stopped, its packages put in
  const server = async (what, b) => { const x = await A.act(b, () => ctx.api('/dev/' + what, { projectId: id })); if (x) { dev = { ...dev, server: x }; draw(); } };

  // ---------- drawing ----------
  const showSay = h => { if (say.dataset.h !== h) { say.dataset.h = h; say.innerHTML = h; } say.hidden = !h; stage.classList.toggle('off', !!h); };
  function sayWhat() {
    const g = st.guard || {}, n = ctx.p.name, s = dev?.server?.state;
    if (g.ask) return mid('globe', `Code wants to open ${g.ask.host}`, 'It asks once for every new site. You can take this back in Settings.', btn('Allow This Site', { attrs: 'data-w="ask-yes"' }) + btn('Not Now', { kind: 'ghost', attrs: 'data-w="ask-no"' }), 'cau');
    if (g.perm) return mid('key', `${hostOf(g.perm.origin)} wants your ${g.perm.what.join(' and ')}`, 'Say yes once and it is remembered for this site in this project', btn('Allow It', { attrs: 'data-w="perm-yes"' }) + btn('Not Now', { kind: 'ghost', attrs: 'data-w="perm-no"' }), 'cau');
    if (g.file) return mid('upload', `${hostOf(g.file.origin)} wants a file`, ctx.pc.here ? 'Only you pick files. Code never picks one for you.' : 'The window to pick it opens on the computer itself', btn('Pick a File', { attrs: 'data-w="file-yes"' }) + btn('Not Now', { kind: 'ghost', attrs: 'data-w="file-no"' }), 'cau');
    if (err && !running()) return mid('warn', 'The browser did not start', err, btn('Try Again', { attrs: 'data-w="again"' }), 'neg');
    if ((busy || st.loading) && (blank(st.url) || st.loadError)) return mid('ring', 'Loading page', nameOf(busy || st.loading));
    if (st.loadError) return mid('warn', 'The page did not load', st.loadError, btn('Try Again', { attrs: 'data-w="retry"' }), 'neg');
    if (blank(st.url) && node() && s !== 'running') {
      if (s === 'starting' || s === 'installing') return `<div class="cn-mid">${preMark(40)}<b>${esc(s === 'starting' ? 'Starting ' + n : 'Getting ' + n + ' ready')}</b>${s === 'installing' ? '<small>It downloads what the project needs, this can take a few minutes</small>' : ''}</div>`;
      if (s === 'failed' || s === 'crashed') return mid('warn', `${n} did not start`, why(dev.server.log), btn('Ask Code to Fix It', { attrs: 'data-w="fix"' }) + btn('Open the Log', { kind: 'ghost', attrs: 'data-w="log"' }), 'neg');
      if (!dev.info.installed) return mid('download', `${n} is not ready yet`, 'It needs a few packages from the internet first', btn('Get It Ready', { attrs: 'data-w="install"' }));
      return mid('laptop', `${n} is not running`, 'Start it to see it here', btn('Start It', { attrs: 'data-w="start"' }));
    }
    if (!running() || !st.url && !dev) return `<div class="cn-mid">${preMark(40)}<b>${esc('Opening ' + n)}</b></div>`;
    if (blank(st.url)) return mid('globe', 'A new tab', 'Write an address above, or go back to your project', btn('Open ' + n, { attrs: 'data-w="home"' }));
    if (!native() && view.hidden) {
      if (!missing) { missing = Date.now(); frameTimer = setTimeout(draw, 8000); }
      if (Date.now() - missing >= 7900) return mid('warn', 'No picture yet', 'Update Code on the computer, then try again.', btn('Try Again', { attrs: 'data-w="retry"' }), 'neg');
      return mid('ring', 'Loading page', nameOf(busy || st.loading || st.url));
    }
    return '';
  }
  const why = log => String(log || '').split('\n').map(l => l.replace(/\x1b\[[0-9;]*m/g, '').trim()).filter(l => /error|EADDRINUSE|not found|cannot|failed/i.test(l) && !/^at /.test(l)).pop()?.slice(0, 160).replace(/.*EADDRINUSE.*?(\d{4,5}).*/, 'Port $1 is used by another program on this computer') || 'Its log says why';
  function draw() {
    if (gone) return; const g = st.guard || {}, u = busy || st.loading || st.retryUrl || st.url || '';
    if (st.width) size = { w: st.width, h: st.height };
    if (document.activeElement !== addr) addr.value = blank(u) ? '' : nameOf(u); addr.title = blank(u) ? '' : u; addrI.innerHTML = busy || st.loading ? ring(14) : icon(isHome(u) || blank(u) ? 'laptop' : 'globe');
    const p = pref(); sizeB.innerHTML = `${esc((SIZES.find(x => x[0] === p) || [0, `${size.w} x ${size.h}`])[1])}${icon('down', 'chev')}`; tabsN.textContent = String(Math.max(1, (st.tabs || []).length));
    showSay(picking ? '' : sayWhat()); layout();
    const robot = g.paused && g.reason === 'robot', t = (st.tabs || []).find(t => t.id === st.aiTab && t.id !== st.tab && !blank(t.url));
    const show = sm('Show', { attrs: 'data-w="aitab"' });
    const f = robot ? `${icon('warn')}<span>A robot check is on Code’s tab. Solve it there and Code goes on by itself.</span>${t ? show : ''}`
      : t && running() && t.url !== put0 ? `${icon('globe')}<span>Code opened ${esc(t.title || nameOf(t.url))}</span>${show}${ib('x', 'Hide this line', '', 'data-w="put"')}` : '';
    if (foot.dataset.h !== f) { foot.dataset.h = f; foot.innerHTML = f; } foot.hidden = !f;
    // a question in here is also said out loud once, because another tab may be open
    const q = g.ask?.host || g.perm?.origin || g.file?.origin || ''; if (q && q !== asked && !on) A.toast('Code has a question in the Browser'); asked = q;
  }
  // where the page goes in this place: as large as fits, in the middle, with an edge for a phone, a tablet and a laptop
  function layout() {
    const W = stage.clientWidth, H = stage.clientHeight; if (!W || !H) return hold(); const p = pref(), f = FRAME[p], all = p === 'fit', m = all ? 0 : 16, pad = f?.pad || 0;
    const k = all ? 1 : Math.min(1, (W - 2 * m - 2 * pad) / size.w, (H - 2 * m - 2 * pad) / size.h), w = all ? W : Math.round(size.w * k), h = all ? H : Math.round(size.h * k);
    rect = { x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w, h, r: all ? 0 : Math.round((f?.radius || 8) * Math.max(.5, k)) };
    Object.assign(view.style, { left: rect.x + 'px', top: rect.y + 'px', width: w + 'px', height: h + 'px', borderRadius: rect.r + 'px' });
    device.hidden = !f || !running(); if (f) Object.assign(device.style, { left: rect.x - pad + 'px', top: rect.y - pad + 'px', width: w + 2 * pad + 'px', height: h + 2 * pad + 'px', borderRadius: rect.r + pad + 'px' });
    if (native() && Math.abs((layout.k || 1) - k) > .01) { layout.k = k; ctx.api('/browser/view', { ...own(), fit: Math.round(k * 1000) / 1000 }).catch(() => {}); } hold();
  }
  // Fit: the page is as wide and high as this place. A phone gets the page as on a phone
  async function fit(force) {
    const p = pref(); if (!running()) return; if (p !== 'fit') { if (force && st.preset !== p && SIZES.some(x => x[0] === p)) await call('view', { preset: p }, true); return; }
    const w = Math.max(320, stage.clientWidth), h = Math.max(240, stage.clientHeight), key = w + 'x' + h; if (!stage.clientWidth || (!force && key === fitAt)) return; fitAt = key;
    await call('view', { preset: 'fit', width: w, height: h }, true);
  }

  // ---------- the real browser view of the app: told where to lie, and hidden while something of aqeelOS is over it ----------
  let held = '';
  // 2 Jan 2027: /link has no preload in sandboxed apps. Older shells without either bridge use pictures.
  const place = r => { if (window.aqDesktop?.stage) window.aqDesktop.stage(r); else if (C.hello?.desktop) C.hold?.(r); };
  // what lies over the page. A panel that fills the window is a dialog too, but it holds the page
  const over = () => [...document.querySelectorAll('.cx-menu, .pop, .cn-dialog, .dialog, .cn-full, .cx-lb, .toast, .cmd, [role="dialog"], [role="menu"], [role="listbox"]')].filter(e => e.offsetWidth && !body.contains(e) && !e.contains(body)).map(e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
  function hold() {
    if (!desk() || !ctx.pc.here) return; const s = stage.getBoundingClientRect(), vis = on && !gone && native() && !picking && say.hidden && s.width > 20 && !document.documentElement.classList.contains('cn-drag') && document.visibilityState !== 'hidden', o = vis ? over() : [];
    const r = rect || { x: 0, y: 0, w: s.width, h: s.height, r: 0 }, stageRect = { x: s.left + r.x, y: s.top + r.y, width: vis ? r.w : 0, height: vis ? r.h : 0, radius: r.r, visible: vis, overlays: [] }, frame = { x: 0, y: 0, width: innerWidth, height: innerHeight, visible: vis, overlays: o, radius: 0 }, key = JSON.stringify([stageRect, frame]);
    if (key === held) return; held = key; window.aqDesktop?.frame?.(frame); place(stageRect);
  }
  const ro = new ResizeObserver(() => { layout(); clearTimeout(ro.t); ro.t = setTimeout(() => fit(), 350); }); ro.observe(stage);

  // ---------- the pictures of the page, one after the other, while this tab is open ----------
  const put = u => { const old = view.dataset.u; view.src = u; view.dataset.u = u.startsWith('blob:') ? u : ''; if (old) URL.revokeObjectURL(old); view.hidden = false; };
  async function watch() {
    const gen = generation; if (loop || native() || !on || gone || !running() || blank(st.url)) return; loop = true;
    try {
      while (on && valid(gen) && running() && !native() && !blank(st.url) && document.visibilityState !== 'hidden') {
        const tab = st.tab, t0 = Date.now();
        const x = await C.api(ctx.pc, `/browser/frame?projectId=${id}&chatId=${chat()}&tab=${tab}&after=${seq}`, undefined, { raw: true, ms: 40000 });
        if (!on || !valid(gen) || tab !== st.tab) continue;
        if (x.bytes?.byteLength) { const first = view.hidden; seq = x.seq || seq + 1; put(URL.createObjectURL(new Blob([x.bytes], { type: x.type || 'image/jpeg' }))); if (first) { clearTimeout(frameTimer); draw(); } } else if (Date.now() - t0 < 1000) await new Promise(r => setTimeout(r, 400));
      }
    } catch (e) { await new Promise(r => setTimeout(r, 1500)); } finally { loop = false; if (!valid(gen) && !gone) watch(); }
  }

  // ---------- pressing, scrolling and writing on the page ----------
  const at = e => { const r = view.getBoundingClientRect(); return { x: (e.clientX - r.left) * size.w / r.width, y: (e.clientY - r.top) * size.h / r.height }; }, soon = (a, b) => ctx.api('/browser/' + a, { ...own(), ...b }).catch(() => {});
  async function picked(e) {
    const p = at(e); pickMode(false);
    try {
      const i = await ctx.api('/browser/inspect', { ...own(), ...p }), what = i.text ? `“${i.text.slice(0, 40)}”` : `the ${i.tag}`;
      if (!ctx.chat) return A.toast('Open a chat first, then point at something', 'neg');
      ctx.chat.point({ label: i.text ? i.text.slice(0, 40) : 'The ' + i.tag, text: `In the side browser (${i.url}), this element: \`${i.selector}\`${i.text ? ` (text: "${i.text}")` : ''}\n\`\`\`html\n${i.html}\n\`\`\`` }); A.toast(`${what[0].toUpperCase() + what.slice(1)} is in your message. Say what to change.`);
    } catch (er) { A.toast(er.message, 'neg'); }
  }
  async function pickMode(v) {
    if (v && !running()) return; picking = v; pickB.setAttribute('aria-pressed', String(v)); pickB.classList.toggle('cn-on', v); view.classList.toggle('picking', v); outline.hidden = true;
    // over the app's real browser view nothing can be drawn, so a picture of the page takes its place while you point
    if (v && native()) { try { const { data } = await ctx.api('/browser/screenshot', own()); if (!picking) return; put('data:image/jpeg;base64,' + data); still = 1; } catch (e) { picking = false; return A.toast(e.message, 'neg'); } } else if (still) { still = ''; view.hidden = true; }
    draw(); hold(); if (v) { A.toast('Press the part you mean. Esc stops.'); view.focus(); }
  }
  let hoverAt = 0, hovering = false, touch = null, noClick = 0;
  view.addEventListener('mousemove', async e => {
    if (!picking || hovering || Date.now() - hoverAt < 120) return; hoverAt = Date.now(); hovering = true;
    try { const i = await ctx.api('/browser/inspect', { ...own(), ...at(e) }), k = rect.w / size.w; if (!picking || !i?.rect) return; Object.assign(outline.style, { left: rect.x + i.rect.x * k + 'px', top: rect.y + i.rect.y * k + 'px', width: i.rect.w * k + 'px', height: i.rect.h * k + 'px' }); outline.firstChild.textContent = `${i.tag}, ${Math.round(i.rect.w)} x ${Math.round(i.rect.h)}`; outline.hidden = false; } catch (er) { /* nothing under the pointer */ } finally { hovering = false; }
  });
  view.addEventListener('mouseleave', () => { outline.hidden = true; });
  view.addEventListener('click', async e => {
    if (Date.now() < noClick) return; if (picking) return picked(e); const coarse = isPhone();
    if (coarse) { reset(); kb.focus({ preventScroll: true }); } else view.focus({ preventScroll: true });
    await call('click', at(e)); if (coarse && document.activeElement === kb && !st.editing) kb.blur();
  });
  view.addEventListener('wheel', e => { e.preventDefault(); if (!picking) soon('scroll', { dx: e.deltaX, dy: e.deltaY, ...at(e) }); }, { passive: false });
  view.addEventListener('keydown', e => {
    if (picking && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return pickMode(false); } if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (KEYS.has(e.key)) { e.preventDefault(); e.stopPropagation(); call('key', { key: e.key }, true); } else if (e.key.length === 1) { e.preventDefault(); e.stopPropagation(); soon('type', { text: e.key }); }
  });
  view.addEventListener('paste', e => { const t = e.clipboardData?.getData('text'); if (t) { e.preventDefault(); call('type', { text: t }); } });
  // a phone: a swipe scrolls the page, a tap on a field opens the phone's keyboard, which writes into a field nobody sees
  view.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') touch = { sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, dx: 0, dy: 0, moved: false, f: 0, e }; });
  view.addEventListener('pointermove', e => {
    if (!touch || e.pointerType !== 'touch') return; const k = size.w / (rect?.w || 1), t = touch; t.dx += (t.x - e.clientX) * k; t.dy += (t.y - e.clientY) * k; t.x = e.clientX; t.y = e.clientY; if (Math.hypot(e.clientX - t.sx, e.clientY - t.sy) > 8) t.moved = true;
    if (t.moved && !t.f) t.f = requestAnimationFrame(() => { t.f = 0; const { dx, dy } = t; t.dx = t.dy = 0; if (dx || dy) soon('scroll', { dx, dy, ...at(t.e) }); });
  });
  const lift = e => { if (touch && e.pointerType === 'touch') { if (touch.moved) noClick = Date.now() + 400; touch = null; } }; view.addEventListener('pointerup', lift); view.addEventListener('pointercancel', lift);
  let making = false, line = Promise.resolve(); const reset = () => { kb.value = ' '; try { kb.setSelectionRange(1, 1); } catch (e) { /* not on this phone */ } }, next = (a, b) => { line = line.then(() => soon(a, b)); };
  const flush = () => { const v = kb.value; if (!v.startsWith(' ')) next('key', { key: 'Backspace' }); (v.startsWith(' ') ? v.slice(1) : v).split('\n').forEach((s, i, l) => { if (s) next('type', { text: s }); if (i < l.length - 1) next('key', { key: 'Enter' }); }); reset(); };
  kb.addEventListener('compositionstart', () => { making = true; }); kb.addEventListener('compositionend', () => { making = false; flush(); }); kb.addEventListener('input', () => { if (!making) flush(); });

  // ---------- the address ----------
  addr.addEventListener('focus', () => { addr.value = blank(st.url) ? '' : st.url; addr.select(); }); addr.addEventListener('blur', draw);
  addr.addEventListener('keydown', async e => {
    if (e.key === 'Escape') { e.stopPropagation(); addr.blur(); } if (e.key !== 'Enter') return; const v = addr.value.trim(); addr.blur(); to(v);
  });
  async function to(v) { if (!v) return; if (v === ctx.p.name) return goHome(); await visit(v); }
  // a phone has no room for the address: it is asked in a small window
  const ask = async () => to(((await A.prompt({ title: 'Go to an address', label: 'Search or write an address', value: blank(st.url) || isHome(st.url) ? '' : st.url, yes: 'Go' })) || '').trim());

  // ---------- the menus ----------
  function tabsMenu(b) {
    const l = order(st.tabs || []); const rows = () => l.map(t => `<div class="cn-tabrow" draggable="true" data-t="${esc(t.id)}"><button type="button" class="pop-item two-l" data-open="${esc(t.id)}"${t.id === st.tab ? ' aria-selected="true"' : ''}>${icon(isHome(t.url) || blank(t.url) ? 'laptop' : 'globe')}<span class="two"><span>${esc(blank(t.url) ? 'New tab' : t.title || nameOf(t.url))}</span><small>${esc(t.id === st.aiTab ? 'Code works here' : blank(t.url) ? 'Nothing open yet' : nameOf(t.url))}</small></span>${t.id === st.tab ? icon('check', 'on') : ''}</button>${ib('x', 'Close this tab', 'cn-ib', `data-shut="${esc(t.id)}"`)}</div>`).join('');
    menu(b, `<div data-l>${rows()}</div><div class="pop-sep"></div><button type="button" class="pop-item" data-new>${icon('plus')}<span>New Tab</span></button>`, (el, close) => {
      let from = '';
      el.addEventListener('click', async e => {
        const s = e.target.closest('[data-shut]'), o = e.target.closest('[data-open]');
        if (e.target.closest('[data-new]')) { close(); await call('tab', {}); ctx.phone ? ask() : addr.focus(); } else if (s) { const i = l.findIndex(t => t.id === s.dataset.shut); l.splice(i, 1); el.querySelector('[data-l]').innerHTML = rows(); await call('tab', { id: s.dataset.shut, close: true }); if (!l.length) close(); } else if (o) { close(); if (o.dataset.open !== st.tab) call('tab', { id: o.dataset.open }); }
      });
      el.addEventListener('dragstart', e => { from = e.target.closest?.('[data-t]')?.dataset.t || ''; }); el.addEventListener('dragover', e => { if (from) e.preventDefault(); });
      el.addEventListener('drop', e => { const to = e.target.closest('[data-t]')?.dataset.t; if (!to || !from || to === from) return; e.preventDefault(); const x = l.splice(l.findIndex(t => t.id === from), 1)[0]; l.splice(l.findIndex(t => t.id === to), 0, x); hist = l.map(t => t.id); el.querySelector('[data-l]').innerHTML = rows(); });
    }, { width: 320, alignLeft: false, label: 'Open tabs' });
  }
  const order = l => [...l].sort((a, b) => { const i = hist.indexOf(a.id), j = hist.indexOf(b.id); return (i < 0 ? 999 : i) - (j < 0 ? 999 : j); });
  const setSize = async p => { store.set('aq3-cn-size', p); fitAt = ''; draw(); if (p === 'fit') await fit(true); else await call('view', { preset: p }); };
  function sizeMenu(b) {
    const p = pref();
    listMenu(b, [...SIZES.map(([k, l, n]) => ({ label: l, note: n, on: p === k, run: () => setSize(k) })), { label: 'Your Own Size', on: p === 'custom', note: p === 'custom' ? `${size.w} x ${size.h}` : '', more: p !== 'custom', run: ownSize }, '-', { label: 'Turn It', icon: 'refresh', disabled: p === 'fit', run: () => call('view', { rotate: true }) }, { label: st.scheme === 'dark' ? 'Show It Light' : 'Show It Dark', icon: 'eye', run: () => call('view', { scheme: st.scheme === 'dark' ? 'light' : 'dark' }) }], { width: 240, alignLeft: false, label: 'Page size' });
  }
  const ownSize = () => win({ title: 'Your own page size', width: 400, body: `<div class="cn-duo"><label class="field"><span>Width</span>${inp('w', { type: 'number', value: String(size.w), focus: true })}</label><label class="field"><span>Height</span>${inp('h', { type: 'number', value: String(size.h) })}</label></div>`, acts: cancel + btn('Show It', { kind: 'dark', attrs: 'data-ok' }), wire(box, end, v) { box.querySelector('[data-ok]').onclick = async () => { const w = +v('w'), h = +v('h'); if (!(w >= 320 && w <= 3840 && h >= 320 && h <= 3840)) return A.toast('Write numbers from 320 to 3840', 'neg'); end(); store.set('aq3-cn-size', 'custom'); await call('view', { preset: 'custom', width: w, height: h }); }; } });
  async function picture() {
    try { const { data } = await ctx.api('/browser/screenshot', own()), f = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], `page-${new Date().toTimeString().slice(0, 5).replace(':', '-')}.jpg`, { type: 'image/jpeg' }); if (ctx.chat) { ctx.chat.add([f]); A.toast('The picture is in your message'); } else { const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); } } catch (e) { A.toast(e.message, 'neg'); }
  }
  function sites() {
    const list = () => st.guard?.sites || [], rows = () => (list().length ? `<div class="cn-list">${list().map(s => `<div class="cn-r">${icon('globe')}<span class="two"><span>${esc(s)}</span></span>${ib('x', 'Take it off the list', '', `data-s="${esc(s)}"`)}</div>`).join('')}</div>` : '<p class="cn-nop">No site yet. Code asks the first time it wants to open one.</p>');
    win({ title: 'Sites Code may open', text: 'Code asks once for every new site. Take one off the list and it asks again.', body: col(`<div data-l>${rows()}</div><div class="cn-inv">${inp('site', { ph: 'docs.google.com', focus: true })}${btn('Add', { attrs: 'data-add' })}</div>`), acts: btn('Done', { kind: 'dark', attrs: 'data-no' }), wire(box, end, v) {
      const set = async l => { await call('guard', { sites: l }); box.querySelector('[data-l]').innerHTML = rows(); };
      box.addEventListener('click', e => { const s = e.target.closest('[data-s]'); if (s) set(list().filter(x => x !== s.dataset.s)); if (e.target.closest('[data-add]') && v('site').trim()) { set([...list(), v('site').trim()]); box.querySelector('[name=site]').value = ''; } });
    } });
  }
  function more(b) {
    const u = st.url || '', bad = st.errors || [], n = (st.guard?.sites || []).length, here = !blank(u), local = isHome(u) || /^(localhost|127\.)/.test(hostOf(u));
    listMenu(b, [...(ctx.phone ? [{ label: 'Go to an Address', icon: 'globe', sub: here ? nameOf(u) : '', run: ask }, { label: 'Open Tabs', icon: 'layers', note: String((st.tabs || []).length || 1), more: true, run: () => tabsMenu(b) }, { label: 'Page Size', icon: 'phone2', note: (SIZES.find(x => x[0] === pref()) || [0, 'Your own'])[1], more: true, run: () => sizeMenu(b) }, { label: 'Back', icon: 'back', disabled: !here, run: () => call('back', {}) }, { label: 'Forward', icon: 'forward', disabled: !here, run: () => call('forward', {}) }, '-'] : []), { label: 'Take a Picture', icon: 'image', disabled: !here, run: picture }, { label: 'Open in Your Browser', icon: 'external', disabled: !here || (local && !ctx.pc.here), run: () => open(u, '_blank', 'noopener') }, { label: 'Copy the Address', icon: 'copy', disabled: !here, run: () => copy(A, u, 'Address copied') }, ...(ctx.phone ? [] : [{ label: 'Forward', icon: 'forward', disabled: !here, run: () => call('forward', {}) }]), '-',
      ...(bad.length ? [{ label: `Send ${plural(bad.length, 'Error')} to Code`, icon: 'warn', run: () => ctx.tell('The preview shows these errors. Please find the cause and fix them:\n' + bad.map(x => `- [${x.kind}] ${x.text}${x.where ? ` (${x.where})` : ''}`).join('\n')) }] : []),
      ...(node() ? [{ label: 'Open the Dev Server', icon: 'terminal', run: () => ctx.open('terminal', 'dev') }, { label: 'Start the Site Again', icon: 'refresh', run: async () => { await server('stop'); await server('start'); } }] : [{ label: 'Open ' + ctx.p.name, icon: 'laptop', on: isHome(u), run: goHome }]), '-',
      { label: 'Sites It May Open', icon: 'lock', note: n ? String(n) : '', run: sites }, { label: 'Clear What the Site Saved', icon: 'trash', disabled: !here, run: async () => { if (await A.confirm({ title: `Clear what ${nameOf(u)} saved?`, body: 'You are signed out of it in this browser and it forgets what you did there. Your files stay.', yes: 'Clear It', no: 'Cancel', danger: true })) { await call('clear', {}); A.toast('Cleared'); } } }], { width: 280, alignLeft: false, label: 'More for this page' });
  }
  const DO = {
    retry: () => { missing = 0; draw(); return st.retryUrl ? visit(st.retryUrl) : watch(); },
    back: () => call('back', {}), reload: b => { b.classList.add('cn-spin'); setTimeout(() => b.classList.remove('cn-spin'), 600); return st.retryUrl ? visit(st.retryUrl) : blank(st.url) ? goHome() : call('reload', {}); }, size: sizeMenu, pick: () => pickMode(!picking), tabs: tabsMenu, more, home: goHome, again: () => { err = ''; st = { state: '' }; draw(); ready = begin(); },
    'ask-yes': () => call('guard', { answer: true }), 'ask-no': () => call('guard', { answer: false }), 'perm-yes': () => call('guard', { perm: true }), 'perm-no': () => call('guard', { perm: false }), 'file-yes': () => call('guard', { file: 'pick' }), 'file-no': () => call('guard', { file: 'cancel' }),
    aitab: () => call('tab', { id: st.aiTab }), put: () => { put0 = (st.tabs || []).find(t => t.id === st.aiTab)?.url || ''; draw(); }, start: b => server('start', b), install: b => server('install', b), log: () => ctx.open('terminal', 'dev'), fix: () => ctx.tell(`The dev server of this project does not start. Its log ends with:\n\`\`\`\n${String(dev?.server?.log || '').slice(-3000)}\n\`\`\`\nFind the cause, fix it and start it again.`),
  };
  const press = e => { const b = e.target.closest('[data-w]'); if (b && !b.disabled) DO[b.dataset.w]?.(b); }; tools.addEventListener('click', press); body.addEventListener('click', press);

  // every 2 s how the browser and the project's server are; while the tab is open only
  let ticks = 0;
  const tick = async () => {
    if (gone) return; if (on && ctx.pc.on && document.visibilityState !== 'hidden') {
      ticks++; const s = dev?.server?.state; if (node() && (['starting', 'installing'].includes(s) || ticks % 5 === 0)) { await readDev(); const n = dev?.server?.state; if (s !== n && n === 'running' && blank(st.url)) await goHome(); if (s === 'installing' && n === 'installed') await server('start'); }
      await status();
    }
    if (!gone) poll = setTimeout(tick, st.loading ? 500 : 2000);
  };
  const overlays = desk() && ctx.pc.here && new MutationObserver(hold);
  if (overlays) overlays.observe(document.body, { childList: true });
  const lay = setInterval(hold, 400), seen = () => { hold(); watch(); }; document.addEventListener('visibilitychange', seen); addEventListener('resize', hold);
  draw(); ready = begin(); ready.finally(() => { if (!gone) poll = setTimeout(tick, 2000); });

  return {
    busy: () => !!(busy || picking || document.activeElement === addr || !blank(st.url) && !isHome(st.url) && st.tab !== st.aiTab),
    look,
    shown() { on = true; if (!ready) ready = begin(); else { layout(); fit(); status(); watch(); hold(); } }, hid() { on = false; if (picking) pickMode(false); hold(); },
    // another chat has tabs of its own
    pointed() {
      generation++; seq = missing = 0; view.hidden = true; st = { state: '' }; busy = wanted = fitAt = err = '';
      clearTimeout(frameTimer); draw(); ready = on ? begin() : null;
    },
    changed(done) { if (done && isHome(st.url) && !node()) call('reload', {}, true); if (done) readDev().then(draw); },
    go(what) { if (what === 'home') goHome(); else if (what) visit(what); },
    leave() { gone = true; clearTimeout(frameTimer); clearTimeout(poll); clearInterval(lay); if (overlays) overlays.disconnect(); ro.disconnect(); clearTimeout(ro.t); document.removeEventListener('visibilitychange', seen); removeEventListener('resize', hold); on = false; held = ''; if (desk() && ctx.pc?.here) { window.aqDesktop?.frame?.({ x: 0, y: 0, width: 0, height: 0, visible: false, overlays: [], radius: 0 }); place({ x: 0, y: 0, width: 0, height: 0, visible: false, overlays: [] }); } if (view.dataset.u) URL.revokeObjectURL(view.dataset.u); },
  };
}
