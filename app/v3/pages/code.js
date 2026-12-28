// Code, Build (#/code/build, boards "08 Code"): the projects and chats on the person's own computers, the open chat, and a side
// panel with the browser, artifacts, files, changes and terminal. It is laid out as Chat is and uses Chat's own parts, because
// Code is one part of aqeelOS and not an app of its own (owner, 28 Dec 2026).
//   #/code/build/<project>/<chat>      a chat ("new" for one that has not started)
//   #/code/build/<project>/project     that project's own page        #/code/build/manage   every project (code-project.js)
//   #/code/build/from/<id>             a message sent here from Chat ("Open in Code")
import { icon } from '../icons.js';
import { esc, when, plural, t as ms } from '../fmt.js';
import { btn, empty, preMark } from '../ui.js';
import { cssReady, listMenu, ring } from './chat-ui.js';
import { C, store, desk, isPhone, isMac, silent, pcName, chatTitle, busyIn, shownChats, link, APP } from './code-api.js';
import { actions, NEXT } from './code-actions.js';
import { ib, mid, sm, downloads, wireDownloads, sendLink, openApp, noAppHere } from './code-ui.js';
import { openThread } from './code-thread.js';
import { panel } from './code-panel.js';
import { codeSays } from '../fresh.js';
import { brandLogo } from '../cues.js';

const S = { q: '', show: 'all', order: store.get('aq3-cn-order', 'project'), last: {} };
export const SHOW = [['all', 'Every chat'], ['work', 'At work now'], ['you', 'Waiting for me'], ['unread', 'Unread'], ['pin', 'Pinned']];
const fits = (c, k) => k === 'all' || (k === 'work' ? c.busy === 'running' : k === 'you' ? c.busy === 'waiting' : k === 'unread' ? !!c.unread : !!c.pinned);

// what Code on this computer is doing now, for the menu and the page's title
export function buildTitle(projects) {
  const on = projects.filter(busyIn), n = on.reduce((s, p) => s + p.chats.filter(c => c.busy).length, 0);
  return !projects.length ? 'Code has no project on this computer yet' : n ? `${plural(n, 'chat')} ${n === 1 ? 'is' : 'are'} working in ${on.length === 1 ? on[0].name : plural(on.length, 'project')}` : `${plural(projects.length, 'project')} on this computer`;
}

export async function render(A, r, el) {
  await Promise.all([cssReady(A, 'chat'), cssReady(A, 'chat-screen'), cssReady(A, 'code')]);
  if (!r.alive()) return;
  const html = document.documentElement, X = actions(A), [a0, a1] = r.arg;
  C.start(A);
  if (a0 === 'manage' || a1 === 'project') {
    html.classList.remove('cx-on', 'cx-thread'); panel.close(true);
    const { projectPage, managePage } = await import('./code-project.js'); if (!r.alive()) { C.stop(); return; }
    const leave = a0 === 'manage' ? managePage(A, r, el, X) : projectPage(A, r, el, X);
    return () => { leave?.(); C.stop(); };
  }
  if (a0 === 'from') return handoff(A, r, el, a1);
  const phone = A.phone(), show = !phone || !!a0;
  html.classList.add('cx-on', 'cn-on'); html.classList.toggle('cx-thread', phone && !!a0);
  el.innerHTML = `<div class="cx cn${phone && a0 ? ' open' : ''}">
    <aside class="cx-list" aria-label="Projects and chats">
      <div class="cx-lh"><span data-l="who"></span><span class="grow"></span><button class="icbtn cx-compose" type="button" data-l="new" aria-label="New chat" title="New chat">${icon('compose')}</button></div>
      <div class="cx-lt"><label class="search">${icon('search')}<input type="search" id="cn-q" placeholder="Search projects and chats" aria-label="Search projects and chats" autocomplete="off" value="${esc(S.q)}"></label><button class="icbtn cx-filter" type="button" data-l="filter" aria-haspopup="menu" aria-expanded="false" aria-label="Filter" title="Filter">${icon('filter')}</button></div>
      <div class="cx-rows" id="cx-rows"></div>
      <a class="cx-lf" href="${A.href('code', 'build', 'manage')}">${icon('archive')}<span>Manage projects</span><span class="cx-total num"></span>${icon('right', 'chev')}</a>
    </aside>
    <div class="cx-grip" role="separator" aria-orientation="vertical" aria-label="Width of the project list" tabindex="0" title="Drag to widen the list. Double-click puts it back."></div>
    <div class="cx-main"><div class="cx-phead" hidden></div><div class="cx-body"><div class="cx-host"></div></div></div>
  </div>`;
  const root = el.querySelector('.cx'), list = root.querySelector('.cx-list'), rowsEl = root.querySelector('#cx-rows'), host = root.querySelector('.cx-host'), phead = root.querySelector('.cx-phead');
  grip(root);

  let chat = null, chatKey = '', renaming = null, drawn = '', barDrawn = '', hold = null, held = 0;
  // the project and chat of the address. A chat that is gone, or a project of a computer that is not here, says so
  const where = () => (a0 ? C.project(a0) : null);
  const now = () => { const w = where(); return w ? { ...w, c: a1 && a1 !== 'new' ? w.p.chats.find(c => c.id === a1) || null : null } : null; };
  { const w = where(); if (w && C.pc && w.pc.id !== C.pc.id) C.choose(w.pc.id); }

  // ---------- the list ----------
  const open = () => store.get('aq3-cn-open', null);
  const isOpen = (p, i) => { const o = open(); return o?.[p.id] != null ? !!o[p.id] : p.id === a0 || (!a0 && i === 0 && !o); };
  const last = c => (c.n || !c.temporary ? c.at || 0 : Infinity), byPin = (a, b) => (!!b.pinned - !!a.pinned) || (last(a) === last(b) ? 0 : last(b) - last(a));
  const chatRow = (p, c, day) => {
    const st = c.busy === 'waiting' ? 'you' : c.busy ? 'run' : '', on = p.id === a0 && c.id === a1, unread = c.unread && !on;
    if (renaming === c.id) return `<div class="cx-ren" data-c="${esc(c.id)}" data-p="${esc(p.id)}"><input class="input" value="${esc(chatTitle(c))}" aria-label="New name for this chat" spellcheck="false" maxlength="120"><small>Enter saves, Esc cancels</small></div>`;
    const say = st === 'you' ? 'Waits for your yes' : st ? stepNow(c) : day ? p.name : '';
    const mark = st === 'run' ? ring(14) : st === 'you' ? `<span class="cx-mk cau">${icon('key')}</span>` : unread ? '<span class="cx-unread num">1</span>' : c.temporary ? `<span class="cx-mk" title="Temporary chat">${icon('clock')}</span>` : c.pinned ? `<span class="cx-mk">${icon('star')}</span>` : c.timed ? `<span class="cx-mk" title="A schedule made this chat">${icon('clock')}</span>` : '';
    return `<div class="cx-row cn-c${on ? ' on' : ''}${st ? ' is-' + st : ''}${unread ? ' is-new' : ''}" data-c="${esc(c.id)}" data-p="${esc(p.id)}"><a class="cx-ra" href="${link(A, p.id, c.id)}"${on ? ' aria-current="page"' : ''}><span class="cx-rt"><span class="cx-r1"><span class="cx-title">${esc(chatTitle(c))}</span>${mark}<span class="num cx-when${st ? ' now' : ''}">${st ? 'Now' : c.n ? esc(when(c.at)) : ''}</span></span>${say ? `<span class="cx-r2"><span class="cx-say">${esc(say)}</span></span>` : ''}</span></a><button class="cx-rmore icbtn" type="button" data-more aria-haspopup="menu" aria-expanded="false" aria-label="More for ${esc(chatTitle(c))}">${icon('more')}</button></div>`;
  };
  const stepNow = c => (chat && c.id === a1 && chat.step()) || 'Working';
  const projRow = (p, i, o, chats) => {
    const run = busyIn(p), t = run ? 'Now' : p.at ? when(p.at) : '';
    return `<div class="cn-p${p.id === a0 && !o ? ' on' : ''}" data-proj="${esc(p.id)}"><button type="button" data-toggle aria-expanded="${o}">${icon(o ? 'down' : 'right', 'chev')}${icon('folder')}<span class="cn-pn">${esc(p.name)}</span>${p.team ? icon('users', 'cn-mini') : ''}${run && !o ? ring(14) : ''}<span class="num cx-when${run ? ' now' : ''}">${o ? '' : esc(t)}</span></button><button class="cx-rmore icbtn" type="button" data-pmore aria-haspopup="menu" aria-expanded="false" aria-label="More for ${esc(p.name)}">${icon('more')}</button></div>
      ${o ? `<div class="cn-kids">${chats.map(c => chatRow(p, c)).join('') || '<p class="cn-nop">No chats yet</p>'}</div>` : ''}`;
  };
  const DAYS = [['Today', 0], ['Yesterday', 1], ['Previous 7 days', 7], ['Older', 1e9]];
  const dayOf = at => { const a = new Date(), b = new Date(ms(at) || 0); a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0); const d = Math.round((a - b) / 864e5); return DAYS.find(([, n]) => d <= n)[0]; };
  const drawList = force => {
    const pc = C.pc, q = S.q.trim().toLowerCase(), key = JSON.stringify([C.state, C.computers.map(c => [c.id, c.on]), pc?.id, pc?.projects, S.q, S.show, S.order, open(), renaming, !!chat && chat.step(), silent()]);
    if (!force && key === drawn) return; drawn = key;
    // the computer on top; in a phone's top bar it is the page's title
    const who = `<button class="cn-pc" type="button" data-l="pc" aria-haspopup="menu" aria-expanded="false">${icon('laptop')}<b>${esc(pc ? pcName(pc) : C.state === 'load' ? 'Code' : 'No computer')}</b>${pc && !pc.on ? '<span class="cn-pc-s">off</span>' : ''}${icon('down', 'chev')}</button>`;
    document.querySelectorAll('[data-l="who"]').forEach(n => { if (n.innerHTML !== who) n.innerHTML = who; });
    const ps = (pc?.projects || []).filter(p => !p.archived || p.id === a0), none = !ps.length;
    root.querySelector('.cx-total').textContent = pc ? String(C.computers.reduce((s, c) => s + (c.projects || []).filter(p => !p.archived).length, 0) || '') : '';
    root.classList.toggle('cn-bare', none);
    root.querySelector('.cx-filter').setAttribute('aria-pressed', String(S.show !== 'all' || S.order !== 'project'));
    if (none) { rowsEl.innerHTML = `<p class="cn-nop">${C.state === 'load' ? '' : 'Your projects show here'}</p>`; return; }
    const keep = c => fits(c, S.show), hit = (p, c) => !q || (chatTitle(c) + ' ' + p.name).toLowerCase().includes(q);
    const chatsOf = p => shownChats(p).filter(c => (c.n || c.busy || c.id === a1 || p.chats.length === 1 || c.temporary) && keep(c) && hit(p, c)).sort(byPin);
    const nothing = S.q ? empty(`Nothing is called ${esc(S.q.trim())}`, 'Look at another computer, or in Manage projects', 'search') : empty({ work: 'No chat is at work now', you: 'No chat waits for you', unread: 'You have read everything', pin: 'No chat is pinned' }[S.show] || 'No chats yet', 'The filter beside the search shows every chat again', 'chat');
    let h = '';
    if (S.order === 'day') {
      const all = ps.flatMap(p => chatsOf(p).map(c => [p, c])).sort((a, b) => (!!b[1].busy - !!a[1].busy) || (b[1].at || 0) - (a[1].at || 0)); let g = '';
      h = all.slice(0, 300).map(([p, c]) => { const d = c.busy ? 'Now' : dayOf(c.at); return (d !== g ? `<div class="cx-day">${g = d}</div>` : '') + chatRow(p, c, true); }).join('');
    } else {
      const filtered = q || S.show !== 'all', secs = [...new Set(ps.map(p => p.section || ''))].sort((a, b) => !!a - !!b);
      h = secs.map(s => { const l = ps.filter(p => (p.section || '') === s).map((p, i) => { const cs = chatsOf(p); if (filtered && !cs.length) return ''; return projRow(p, i, filtered ? true : isOpen(p, s ? 1 : i), cs); }).join(''); return l ? `<div class="cn-lab"><span>${esc(s || 'Projects')}</span>${s ? '' : ib('plus', 'New project', 'cn-ib', 'data-l="newproject"')}</div>${l}` : ''; }).join('');
    }
    const top = rowsEl.scrollTop; rowsEl.innerHTML = h || `<div class="cx-lempty">${nothing}</div>`; rowsEl.scrollTop = top;
    const ren = rowsEl.querySelector('.cx-ren input'); if (ren) { ren.focus(); ren.select(); }
  };
  const find = n => { const x = n?.closest?.('[data-p]'); if (!x) return null; const w = C.project(x.dataset.p), c = w?.p.chats.find(k => k.id === x.dataset.c); return c ? { ...w, c } : null; };
  const inPlace = c => () => { if (phone || !rowsEl.querySelector(`.cn-c[data-c="${CSS.escape(c.id)}"]`)) { const w = now(); X.rename(w.pc, w.p, c); return; } renaming = c.id; drawList(); };
  const rowMenu = (b, n) => { const x = find(n); if (x) X.chatMenu(b, x.pc, x.p, x.c, { open: x.c.id === a1, rename: phone ? null : inPlace(x.c), at: { beside: true } }); };
  const projMenu = b => { const w = C.project(b.closest('[data-proj]').dataset.proj); if (w) X.projectMenu(b, w.pc, w.p, { at: { beside: true }, gone: () => a0 === w.p.id && A.go(A.href('code', 'build')) }); };
  const newChat = () => { const pc = C.pc, w = where() || { p: (pc?.projects || []).find(p => p.id === S.last[pc.id] && !p.archived) || (pc?.projects || []).find(p => !p.archived) }; if (w?.p) A.go(link(A, w.p.id, 'new')); else X.newProject(pc); };
  const filterMenu = b => { const all = (C.pc?.projects || []).filter(p => !p.archived).flatMap(shownChats), n = k => String(all.filter(c => fits(c, k)).length); const set = f => () => { f(); drawList(); };
    listMenu(b, [{ head: 'Show' }, ...SHOW.map(([k, label]) => ({ label, on: S.show === k, note: k === 'all' ? '' : n(k), run: set(() => { S.show = k; }) })), '-', { head: 'Order' }, ...[['project', 'By project'], ['day', 'By day']].map(([k, label]) => ({ label, on: S.order === k, run: set(() => { S.order = k; store.set('aq3-cn-order', k); }) }))], { width: 240, label: 'Filter the list' }); };
  const listClick = e => {
    const l = e.target.closest('[data-l]');
    if (l?.dataset.l === 'pc') return X.pcMenu(l);
    if (l?.dataset.l === 'filter') return filterMenu(l);
    if (l?.dataset.l === 'new') return newChat();
    if (l?.dataset.l === 'newproject') return X.newProject(C.pc);
    const pm = e.target.closest('[data-pmore]'); if (pm) return projMenu(pm);
    const m = e.target.closest('[data-more]'); if (m) return rowMenu(m, m);
    const tg = e.target.closest('[data-toggle]'); if (tg) { const id = tg.closest('[data-proj]').dataset.proj, was = tg.getAttribute('aria-expanded') === 'true'; store.set('aq3-cn-open', { ...(open() || (a0 ? { [a0]: 1 } : {})), [id]: was ? 0 : 1 }); drawList(); }
  };
  list.addEventListener('click', listClick);
  // press and hold on a touch screen, and the right button of a mouse, open the row's menu
  const heldMenu = n => { const p = n.closest('.cn-p'), c = n.closest('.cn-c'); held = Date.now(); navigator.vibrate?.(8); if (p) projMenu(p.querySelector('[data-pmore]')); else if (c) rowMenu(c.querySelector('[data-more]'), c); };
  rowsEl.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch' || !e.target.closest('.cn-p,.cn-c')) return; const n = e.target; clearTimeout(hold?.t); hold = { x: e.clientX, y: e.clientY, t: setTimeout(() => { hold = null; heldMenu(n); }, 480) }; });
  rowsEl.addEventListener('pointermove', e => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 8) { clearTimeout(hold.t); hold = null; } });
  ['pointerup', 'pointercancel'].forEach(t => rowsEl.addEventListener(t, () => { if (hold) { clearTimeout(hold.t); hold = null; } }));
  rowsEl.addEventListener('click', e => { if (Date.now() - held < 700) { e.preventDefault(); e.stopPropagation(); } }, true);
  rowsEl.addEventListener('contextmenu', e => { if (!e.target.closest('.cn-p,.cn-c')) return; e.preventDefault(); if (Date.now() - held > 700) { heldMenu(e.target); held = 0; } });
  rowsEl.addEventListener('keydown', e => { const i = e.target.closest('.cx-ren input'); if (!i) return; if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renaming = null; drawList(); } if (e.key === 'Enter') { e.preventDefault(); const x = find(i), v = i.value; renaming = null; drawList(); if (x) X.rename(x.pc, x.p, x.c, v); } });
  rowsEl.addEventListener('focusout', e => { if (e.target.closest('.cx-ren') && renaming) { renaming = null; setTimeout(drawList, 0); } });
  root.querySelector('#cn-q').addEventListener('input', e => { S.q = e.target.value; drawList(); });

  // ---------- the bar: project / chat, its menu, Publish, the side panel ----------
  const chatMenu = b => { const w = now(); if (!w) return; if (w.c) X.chatMenu(b, w.pc, w.p, w.c, { open: true, chapters: chat?.chapters(), rename: b.closest('.cx-phead') ? null : inPlace(w.c), at: { alignLeft: false } }); else X.projectMenu(b, w.pc, w.p, { at: { alignLeft: false } }); };
  const drawBar = () => {
    const w = now(), title = w ? (w.c ? chatTitle(w.c) : a1 && a1 !== 'new' ? 'Chat' : 'New chat') : 'Code', key = JSON.stringify([w?.p.name, title, w?.pc.on, !!w?.p.live, panel.isOpen(), panel.listShown()]);
    if (key === barDrawn) return; barDrawn = key;
    if (!show) {   // a phone's list: the computer is the title, a new chat the one action
      A.crumb(); const cr = document.querySelector('#crumb'); if (cr) { cr.innerHTML = '<span data-l="who"></span>'; cr.onclick = listClick; }
      const bar = A.bar(`<button class="icbtn ph-main cx-compose" type="button" data-l="new" aria-label="New chat" title="New chat">${icon('compose')}</button>`); bar.onclick = listClick; drawList(true); return;
    }
    A.crumb(title); const cr = document.querySelector('#crumb');
    if (cr && !phone) {
      cr.classList.add('cn-crumb'); cr.innerHTML = w ? `${panel.isOpen() ? ib('list', panel.listShown() ? 'Hide the projects' : 'Show the projects', 'cn-fold', 'data-fold') : ''}<button type="button" class="cn-up" title="Open the project’s page">${esc(w.p.name)}</button><span class="sl">/</span><button type="button" class="cn-cur"${w.c && w.pc.on ? ' title="Rename this chat"' : ''}>${esc(title)}</button>` : '<span class="cur">Code</span>';
      cr.onclick = e => { if (e.target.closest('[data-fold]')) return panel.list(); const x = now(); if (!x) return; if (e.target.closest('.cn-up')) A.go(link(A, x.p.id, 'project')); else if (e.target.closest('.cn-cur') && x.c && x.pc.on) inPlace(x.c)(); };
    }
    const bar = A.bar(w && !phone ? `<div class="cn-acts">${ib('more', w.c ? 'More for this chat' : 'More for this project', '', 'data-b="more" aria-haspopup="menu" aria-expanded="false"')}${w.pc.on && w.c ? sm(w.p.live ? 'Update Live' : 'Publish', { attrs: 'data-b="publish"' }) : ''}${panel.isOpen() ? '' : ib('panel', 'Open the side panel', '', 'data-b="panel"')}</div>` : '');
    bar.onclick = e => { const b = e.target.closest('[data-b]'), x = now(); if (!b || !x) return; if (b.dataset.b === 'more') chatMenu(b); if (b.dataset.b === 'publish') X.publish(x.pc, x.p); if (b.dataset.b === 'panel') panel.toggle(); };
    phead.hidden = !(phone && a0); if (phead.hidden) return;
    phead.innerHTML = `<a class="icbtn" href="${A.href('code', 'build')}" aria-label="All projects and chats">${icon('back')}</a><b>${esc(title)}</b>${w ? ib('panel', 'Open the side panel', '', 'data-b="panel"') + ib('more', 'More for this chat', '', 'data-b="more" aria-haspopup="menu" aria-expanded="false"') : ''}`;
    phead.onclick = bar.onclick;
  };

  // ---------- the middle: the open chat, or what is in the way of it ----------
  const draw = () => {
    if (!r.alive()) return;
    drawList(); drawBar();
    if (!show && C.pc?.projects?.some(p => !p.archived)) return;   // a phone's list; without projects the page says what to do
    const w = now(), pc = C.pc;
    if (w && (w.c || !a1 || a1 === 'new')) {
      S.last[w.pc.id] = w.p.id; panel.point(A, X, w.pc, w.p, w.c, () => { barDrawn = ''; drawBar(); }, () => chat);
      const key = w.p.id + '|' + (a1 || 'new'); if (chatKey === key) { chat.known(w); return; }
      chat?.leave(); chatKey = key; host.innerHTML = '';
      // a temporary chat is gone once another chat is opened, unless Code still works in it
      const t = S.temp; S.temp = w.c?.temporary ? { pc: w.pc, p: w.p.id, id: w.c.id } : null;
      if (t && t.id !== w.c?.id && !C.project(t.p)?.p.chats.find(x => x.id === t.id)?.busy) C.api(t.pc, '/chat/delete', { projectId: t.p, chatId: t.id }).then(() => C.refresh()).catch(() => {});
      chat = openThread(A, r, host, X, w, { started: (id, text) => { S.last[w.pc.id] = w.p.id; history.replaceState(null, '', link(A, w.p.id, id)); A.redraw(); }, state: () => drawList() });
      return;
    }
    if (chat && chatKey && a0 && C.state === 'on' && !w) { /* the project went away while it was open */ chat.leave(); chat = null; chatKey = ''; }
    const st = !pc ? (desk() && silent() ? 'fail' : C.state === 'load' ? 'load' : C.state === 'fail' ? 'off' : 'none') : a0 ? ((desk() && !C.hello && !silent()) || soon(a0 + '/' + a1) ? 'load' : 'gone') : desk() && pc.here !== true && silent() && !pc.on ? 'fail' : (pc.projects || []).some(p => !p.archived) ? 'pick' : unsent(pc) ? 'unsent' : 'first';
    if (host.dataset.st === st) return; host.dataset.st = st; chatKey = '';
    if (st === 'pick') {   // no chat in the address: the one used last, else a new one in the first project
      const ps = pc.projects.filter(p => !p.archived), p = ps.find(x => x.id === S.last[pc.id]) || [...ps].sort((x, y) => y.at - x.at)[0], c = shownChats(p).filter(x => x.n).sort((x, y) => y.at - x.at)[0];
      host.dataset.st = ''; history.replaceState(null, '', link(A, p.id, c?.id || 'new')); A.redraw(); return;
    }
    host.innerHTML = `<div class="cx-conv">${middle(st, A, pc)}</div>`;
  };
  const soon = k => { if (sought !== k) { sought = k; since = Date.now(); setTimeout(() => { if (r.alive()) A.redraw(); }, 12200); } return Date.now() - since < 12000 && C.computers.some(c => c.on); };
  host.addEventListener('click', e => {
    const g = e.target.closest('[data-go]')?.dataset.go; if (!g) return; const pc = C.pc;
    if (g === 'new') X.newProject(pc); if (g === 'folder') (pc?.here ? X.openFolder(pc) : X.newProject(pc, 'folder')); if (g === 'github') X.newProject(pc, 'github'); if (g === 'team') X.newProject(pc, 'team');
    if (g === 'again') { host.dataset.st = ''; C.reload(); } if (g === 'send') sendLink(A); if (g === 'home') A.go(A.href('code', 'build')); if (g === 'start') location.href = openApp;
    if (g === 'old') oldApp(A, host);
  });
  wireDownloads(A, host);
  const off = C.on(draw), slow = setInterval(draw, 4000);
  draw();
  if (A._cxKeep != null) { rowsEl.scrollTop = A._cxKeep; A._cxKeep = null; }
  if (phone && !a0) phead.hidden = true;

  // Alt N a new chat, Ctrl L the message box, Ctrl Shift F search in the files, Ctrl ` the terminal (the list: Ctrl /)
  const keys = e => {
    if (document.querySelector('.dialog, .cn-full, .cmd') || !C.pc) return; const mod = (e.ctrlKey || e.metaKey) && !e.altKey, go = f => { e.preventDefault(); f(); }, here = !!chat && !!a0;
    if (here && e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-5]$/.test(e.code)) return go(() => panel.nth(+e.code.slice(5)));
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyN') go(() => { const p = here ? a0 : S.last[C.pc.id]; A.go(p ? link(A, p, 'new') : A.href('code', 'build')); });
    else if (mod && !e.shiftKey && e.key.toLowerCase() === 'l' && here) go(() => host.querySelector('.cx-comp textarea')?.focus());
    else if (mod && e.shiftKey && e.key.toLowerCase() === 'f' && here && !e.defaultPrevented) go(() => panel.open('files').then(t => t?.seek?.()));
    else if (mod && e.code === 'Backquote' && here) go(() => (panel.tab() === 'terminal' ? panel.close() : panel.open('terminal')));
  };
  addEventListener('keydown', keys);
  const mq = matchMedia('(max-width: 640px)'), turned = () => { if (r.alive()) A.redraw(); }; mq.addEventListener('change', turned);
  return late => {
    off(); clearInterval(slow); removeEventListener('keydown', keys); mq.removeEventListener('change', turned); chat?.leave(); codeSays(null); C.stop(); if (late) return;
    const cr = document.querySelector('#crumb'); if (cr) { cr.onclick = null; cr.classList.remove('cn-crumb'); }
    const bar = document.querySelector('#bar-extra'); if (bar) bar.onclick = null;
    // from one chat of Code to another the list and the side panel stay; leaving Code puts both away
    if (!A._chatHop) { panel.close(true); A._afterClear = () => html.classList.remove('cx-on', 'cx-thread', 'cn-on'); }
  };
}

// a chat made a moment ago may not be in the list yet: 12 s pass before the page says it is gone
let sought = '', since = 0;

// ---------- the states with no chat in the middle ----------
// its Code is from before 28 Dec 2026 or was never open since: no list yet, which is not the same as no projects
const unsent = pc => !pc.at && !pc.here && !pc.projects?.length;
const way = (ic, a, b, go) => `<button class="cn-way" type="button" data-go="${go}">${ic === 'github' ? brandLogo(ic, 40) : `<span class="cn-tile">${icon(ic)}</span>`}<span class="two"><span>${a}</span><small>${esc(b)}</small></span></button>`;
function middle(st, A, pc) {
  if (st === 'load') return `<div class="cn-mid" role="status">${preMark(40)}<b>${/code\/build\/[\w-]+\/(?!new)/.test(location.hash) ? 'Opening the chat' : 'Opening your projects'}</b></div>`;
  if (st === 'first') return `<div class="cn-hello"><div class="h"><h2>What do you want to work on?</h2><p>A project is a folder on ${esc(pcName(pc).replace(/^This/, 'this'))}. Code only works inside the folders you add.</p></div><div class="cn-ways">${way('plus', 'Start something new', 'Code makes an empty folder for it', 'new')}${way('folder', 'Open a folder', 'Work on something that is already on the computer', 'folder')}${way('github', 'Get it from GitHub', 'Pick one of your repositories', 'github')}${way('users', 'Get it from your team', 'What somebody shared with you', 'team')}</div></div>`;
  if (st === 'unsent') return mid('laptop', `${pcName(pc)} has not sent its projects yet`, pc.off ? 'It is not open to other devices. You change that on the computer, in Code, Settings, Computers.' : pc.on ? 'aqeelOS updates Code on it by itself, usually within half an hour while the app is open. Your projects then show here.' : 'Open aqeelOS on it once. Your projects then show here, also while it is off.', btn('Check Again', { attrs: 'data-go="again"' }));
  if (st === 'none') return isPhone() ? mid('laptop', 'Code needs a computer for its folders', 'Install aqeelOS on your computer and sign in with this account. Your projects then show here too.', btn('Send the Link to My Computer', { kind: 'dark', attrs: 'data-go="send"' }))
    : `<div class="cn-hello"><div class="h"><h2>Code needs a computer for its folders</h2><p>Install aqeelOS on your computer and sign in with this account. Your projects then show here too. ${noAppHere()}</p></div><div class="cn-dls">${downloads()}</div></div>`;
  if (st === 'gone') return mid('folder', 'This chat is not here any more', C.computers.some(c => c.on) ? 'It was deleted, or its project left Code' : `It was deleted, or ${pcName(pc)} is off and has not sent it yet`, btn('See Every Project', { attrs: 'data-go="home"' }));
  if (st === 'off') return mid('warn', 'Your projects did not open', C.err?.message || 'aqeelOS did not answer', btn('Try Again', { kind: 'dark', attrs: 'data-go="again"' }), 'neg');
  return mid('warn', 'Your projects did not open', `The part of aqeelOS that reads your folders does not answer. Your files are safe. ${isMac() ? 'It starts by itself when you log in to your Mac.' : 'It starts with the aqeelOS app.'}`, btn('Try Again', { kind: 'dark', attrs: 'data-go="again"' }) + btn('Open Code the Old Way', { kind: 'ghost', attrs: 'data-go="old"' }), 'neg');
}
// a helper from before 28 Dec 2026 has no page for the new Code yet (it updates itself within half an hour): until then its own app opens here
function oldApp(A, host) {
  host.innerHTML = `<iframe class="cd-frame" title="Code" allow="local-network-access; clipboard-read; clipboard-write; microphone" src="${APP}/?embed=aqeelos"></iframe>`; const f = host.firstElementChild, post = m => f.contentWindow?.postMessage(m, APP);
  f.addEventListener('load', () => post({ aq: 'hello' }));
  const on = async e => { if (!f.isConnected) { removeEventListener('message', on); return; } if (e.origin !== APP || !e.data?.cba || e.data.link) return; const m = e.data; if (m.type === 'pong') codeSays(m); if (m.type === 'hello') { codeSays({}); if (!m.paired) { try { const x = await A.ui('/code/pair', { body: { name: isMac() ? 'Mac' : 'Windows PC' } }); post({ aq: 'pair', token: x.token, base: location.origin }); } catch (er) { A.toast('Pairing did not work: ' + er.message, 'neg'); } } } };
  addEventListener('message', on);
}
// "Open in Code" in Chat: the message waits in the box of a new chat in the project used last
async function handoff(A, r, el, id) {
  el.innerHTML = `<div class="cx-conv">${mid('ring', 'Bringing your message over')}</div>`;
  let x = null; try { x = await A.ui('/code/handoff', { q: { id } }); } catch (e) { A.toast(e.message, 'neg'); }
  await C.refresh(true).catch(() => {}); for (let i = 0; i < 20 && !C.pc && C.state !== 'fail'; i++) await new Promise(ok => setTimeout(ok, 300));
  C.stop(); if (!r.alive()) return;
  if (x) NEXT.new = { text: x.text, agent: x.agent };
  const ps = (C.pc?.projects || []).filter(p => !p.archived).sort((a, b) => b.at - a.at), p = ps.find(k => k.id === S.last[C.pc?.id]) || ps[0];
  history.replaceState(null, '', p ? link(A, p.id, 'new') : A.href('code', 'build')); A.redraw();
}
// drag the edge of the list, 240 to 480 px, the same width as Chat's list; double-click puts it back
function grip(root) {
  const g = root.querySelector('.cx-grip'), list = root.querySelector('.cx-list'), doc = document.documentElement, clamp = w => Math.max(240, Math.min(480, Math.round(w)));
  const set = w => { if (w) doc.style.setProperty('--cx-list', w + 'px'); else doc.style.removeProperty('--cx-list'); }; set(store.get('aq3-cx-list', 0));
  g.addEventListener('pointerdown', e => {
    if (e.button) return; e.preventDefault(); g.setPointerCapture(e.pointerId); const x0 = e.clientX, w0 = list.getBoundingClientRect().width; doc.classList.add('cx-drag');
    const mv = ev => set(clamp(w0 + ev.clientX - x0)), up = () => { g.removeEventListener('pointermove', mv); doc.classList.remove('cx-drag'); store.set('aq3-cx-list', clamp(list.getBoundingClientRect().width)); };
    g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up, { once: true }); g.addEventListener('pointercancel', up, { once: true });
  });
  g.addEventListener('dblclick', () => { set(0); store.set('aq3-cx-list', 0); });
  g.addEventListener('keydown', e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const w = clamp(list.getBoundingClientRect().width + (e.key === 'ArrowRight' ? 16 : -16)); set(w); store.set('aq3-cx-list', w); });
}
