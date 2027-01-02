// Code, Build (#/code/build, boards "08 Code"): the projects and chats on the person's own computers, the open chat, and a side
// panel with the browser, artifacts, files, changes and terminal. It is laid out as Chat is and uses Chat's own parts, because
// Code is one part of aqeelOS and not an app of its own (owner, 28 Dec 2026).
//   #/code/build/<project>/<chat>      a chat ("new" for one that has not started)
//   #/code/build/<project>/project     that project's own page        #/code/build/manage   every project (code-project.js)
//   #/code/build/from/<id>             a message sent here from Chat ("Open in Code")
import { patchRows } from '../nav.js';
import { keep } from '../snap.js';
import { icon } from '../icons.js';
import { esc, ago, when, plural, t as ms } from '../fmt.js';
import { btn, empty, preMark } from '../ui.js';
import { listGroups, listFolds, foldMarks, conversationList, goNew, rowPress, conversationSwitch, copy, cssReady, listMenu, ring, searchMessages } from './chat-ui.js';
import { C, agentRefusal, detachedMessages, store, desk, isPhone, isMac, silent, pcName, chatTitle, busyIn, shownChats, blocked, link } from './code-api.js';
import { actions, NEXT } from './code-actions.js';
import { ib, mid, sm, win, check, cancel, downloads, wireDownloads, sendLink, openApp, noAppHere } from './code-ui.js';
import { listWaits, updateNeeded } from './code-bell.js';
import { waitIcon, waitLabel, waitingAge } from './chat-bell.js';
import { openThread, exactText, startReading } from './code-thread.js';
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

// A bare Code address should never pick a fresh chat ahead of an approval. An explicit project
// or computer limits the search. Only reopen an id the current authorized list still contains.
export function landing(computers, pc, last, project) {
  const entries = computers.filter(c => !blocked(c)).flatMap(c => (c.projects || [])
    .filter(p => !p.archived && (!project || p.id === project)).map(p => ({ pc: c, p })));
  const waits = entries.filter(w => w.pc.on).flatMap(w => shownChats(w.p).filter(c => c.busy === 'waiting').map(c => ({ ...w, c })));
  if (waits.length) return waits.sort((x, y) => (y.c.at || 0) - (x.c.at || 0))[0];
  const mine = entries.filter(w => w.pc.id === pc?.id);
  const w = mine.find(x => x.p.id === last?.project) || mine.sort((x, y) => (y.p.at || 0) - (x.p.at || 0))[0];
  if (!w) return null;
  const c = w.p.id === last?.project && shownChats(w.p).find(x => x.id === last.chat && !x.temporary);
  return { ...w, c: c || null };
}

// A saved location is a hint, never a grant. Ask the server to check this sign-in,
// computer, project and chat again. No messages are kept in the browser.
export async function savedChat(A, viewer, current, { pc, project, chat }) {
  const allowed = () => viewer?.id && viewer === A.me && A.session?.current(String(viewer.id)) && A.can('code/build') && current();
  if (!allowed() || !pc || !project || !chat || chat === 'new') return '';
  const d = await A.ui('/code/work/chat', { q: { pc, chat }, fresh: true }).catch(() => null);
  if (!allowed() || d?.id !== chat || d.project !== project || !(d.syncedAt > 0) || !Array.isArray(d.messages)) return '';
  const lines = d.messages.filter(m => ['assistant', 'user'].includes(m?.role) && m.text).slice(-6);
  if (!lines.length) return '';
  return `<div class="cx-saved"><p role="status">Saved ${esc(ago(d.syncedAt))} · Updating</p><div inert>${lines.map(m => `<p><b>${m.role === 'user' ? 'You' : 'Code'}</b>${esc(String(m.text).slice(0, 4000))}</p>`).join('')}</div></div>`;
}

export async function render(A, r, el) {
  await Promise.all([cssReady(A, 'chat'), cssReady(A, 'chat-screen'), cssReady(A, 'code')]);
  if (!r.alive()) return;
  const html = document.documentElement, X = actions(A), [a0, chatId] = r.arg, a1 = chatId === 'resume' && r.arg[2] === 'on' ? '' : chatId;
  if (S.viewer !== A.me) Object.assign(S, { viewer: A.me, last: {}, more: new Set(), temp: null, q: '', show: 'all', chosen: null });
  C.start(A);
  if (a0 === 'manage' || a1 === 'project') {
    html.classList.remove('cx-on', 'cx-thread'); panel.close(true);
    const { projectPage, managePage } = await import('./code-project.js'); if (!r.alive()) { C.stop(); return; }
    const leave = a0 === 'manage' ? managePage(A, r, el, X) : projectPage(A, r, el, X);
    return () => { leave?.(); C.stop(); };
  }
  if (a0 === 'from' && a1) return handoff(A, r, el, a1);
  const phone = A.phone(), show = !phone || !!a0;
  html.classList.add('cx-on', 'cn-on'); html.classList.toggle('cx-thread', phone && !!a0);
  if (!phone) S.q = '';
  el.innerHTML = `<div class="cx cn${phone && a0 ? ' open' : ''}">
    <div class="cx-main">${phone && !a0 ? conversationSwitch(A, r) : ''}<div class="cx-phead" hidden></div><div class="cx-body"><div class="cx-host"></div></div></div>
  </div>`;
  const root = el.querySelector('.cx'), host = root.querySelector('.cx-host'), phead = root.querySelector('.cx-phead');
  const { list, rowsEl, listen, leaveList } = conversationList(A, r, root, {
    key: 'code', label: 'Projects and chats',
    compose: `<button class="icbtn cx-compose" type="button" data-l="new" aria-label="New chat" title="New chat">${icon('compose')}</button>`,
    search: `<input type="search" id="cn-q" placeholder="Filter by name" aria-label="Filter by name" autocomplete="off" value="${esc(S.q)}">`,
  });
  const hiddenWaits = document.createElement('button');
  hiddenWaits.type = 'button'; hiddenWaits.className = 'btn btn-sm btn-ghost'; hiddenWaits.hidden = true; rowsEl.before(hiddenWaits);
  const warning = document.createElement('div');
  warning.className = 'cn-nop'; warning.hidden = true; rowsEl.before(warning);
  warning.onclick = e => { if (e.target.closest('[data-pair]')) C.pair(); };
  const viewer = A.me;
  const recovery = document.createElement('div');
  recovery.className = 'cn-recover'; recovery.hidden = true;
  let recovered = '';
  function chooseEarlier(pc, group) {
    const projects = group.projects;
    win({ title: 'Earlier work on this computer', width: 480, text: 'Choose what is yours. The rest stays here for others.',
      body: projects.map((p, i) => check('project' + i, p.name, false)).join('')
        + (group.writing ? check('writing', 'Instructions, prompts, roles, designs and browser sign-ins', false) : ''),
      acts: cancel + btn('Open selected', { kind: 'dark', attrs: 'data-go disabled' }),
      wire(box, end, value) {
        const go = box.querySelector('[data-go]');
        box.addEventListener('pick', () => { go.disabled = !box.querySelector('[data-check][aria-checked=true]'); });
        go.onclick = () => A.act(go, async () => {
          if (A.me !== viewer || !r.alive() || C.here?.id !== pc.id) return end();
          const ids = projects.filter((_, i) => value('project' + i)).map(p => p.id), writing = !!value('writing');
          if (!ids.length && !writing) return;
          try { await C.api(pc, '/project/recover', { id: group.id, projects: ids, writing }); }
          finally { end(); if (A.me === viewer) await C.refresh(true); }
        });
      } });
  }
  function recover() {
    const items = C.computers.flatMap(pc => [
      ...(pc.here && !phone ? pc.earlier || [] : []).map(group => ({ pc, group })),
      ...detachedMessages(pc).map(m => ({ pc, m })),
    ]);
    const key = JSON.stringify(items.map(({ pc, group, m }) => [pc.id, group, m?.id, m?.error, m?.unconfirmed]));
    if (key === recovered) return;
    recovered = key; recovery.hidden = !items.length;
    const active = recovery.contains(document.activeElement);
    recovery.innerHTML = items.map(({ group, m }, i) => {
      const line = group ? (group.unclaimed ? 'Earlier work on this computer' : `Earlier work from ${group.name}`) : m?.unconfirmed ? 'Delivery not confirmed' : m.error || 'Message waiting on aqeelOS';
      const action = label => sm(label, { attrs: `data-recover="${i}" data-action="${label}"` });
      return `<div class="cn-nop"><div>${esc(line)}</div>${group ? action(group.projects ? 'Choose' : 'Open all') : action('Copy') + action(m.unconfirmed ? 'Discard' : 'Delete')}</div>`;
    }).join('');
    if (active) (recovery.querySelector('button') || list.querySelector('button:enabled'))?.focus();
    recovery.onclick = e => {
      const b = e.target.closest('[data-recover]'); if (!b) return;
      const { pc, group, m } = items[b.dataset.recover];
      A.act(b, async () => {
        if (viewer !== A.me || !r.alive()) return;
        if (group) {
          if (group.projects) return chooseEarlier(pc, group);
          if (!await A.confirm({ title: group.unclaimed ? 'This computer has work from before. Is it yours?' : 'Open these projects?', body: group.unclaimed ? 'Open it with this account on this computer. Phone access stays off.' : `From an earlier connection (${group.name}) on this computer. They will be available to your current account.`, yes: group.unclaimed ? 'Yes, open it' : 'Open' }) || viewer !== A.me || !r.alive()) return;
          await C.api(pc, '/project/recover', { id: group.id }); await C.refresh(true);
        } else if (b.dataset.action === 'Copy') {
          const value = await A.ui('/code/work/text', { q: { pc: pc.id, item: m.id }, headers: { 'Cache-Control': 'no-store' } });
          if (viewer === A.me && r.alive() && b.isConnected) copy(A, exactText(value).text, 'Copied');
        } else {
          try { await C.unwait(pc, m); } catch (err) { if (viewer === A.me) await C.refresh(true); throw err; }
        }
      });
    };
  }
  const codeRows = A.codeRows = () => viewer === A.me && C.state === 'on' ? { computers: C.computers } : null;
  const saved = keep(A), chosen = !a0 && S.chosen;
  S.chosen = null;
  const choose = X.choosePc;
  X.choosePc = pc => { if (pc.id !== C.pc?.id && !phone) S.chosen = pc.id; choose(pc); };
  let stopLimit, chat = null, chatKey = '', renaming = null, drawn = '', barDrawn = '';
  // the project and chat of the address. A chat that is gone, or a project of a computer that is not here, says so
  const where = () => {
    const pc = r.arg[2] === 'on' ? C.computers.find(x => x.id === r.arg[3]) : null;
    const w = r.arg[2] === 'on' ? { pc, p: pc?.projects?.find(p => p.id === a0) } : a0 && C.project(a0);
    return w?.p && !blocked(w.pc) ? w : null;
  };
  const now = () => { const w = where(); return w ? { ...w, c: a1 && a1 !== 'new' ? w.p.chats.find(c => c.id === a1) || null : null } : null; };
  let located = !a0, revealChat = !!a1 && a1 !== 'new';

  // ---------- the list ----------
  const folds = () => listFolds(viewer, 'code', C.pc?.id);
  const moreKey = id => JSON.stringify([C.pc?.id, id]);
  const recent = c => (c.n || !c.temporary ? c.at || 0 : Infinity);
  const chatRow = (p, c, day) => {
    const st = !C.pc?.on ? '' : c.busy === 'waiting' ? 'you' : c.busy ? 'run' : '', on = p.id === a0 && c.id === a1, unread = c.unread;
    if (renaming === c.id) return `<div class="cx-ren" data-c="${esc(c.id)}" data-p="${esc(p.id)}"><input class="input" value="${esc(chatTitle(c))}" aria-label="New name for this chat" spellcheck="false" maxlength="120"><small>Enter saves, Esc cancels</small></div>`;
    const say = st === 'you' ? waitLabel(c.waitReason) + ' · ' + p.name : st ? stepNow(c) : day ? p.name : '';
    const mark = st === 'run' ? ring(14) : st === 'you' ? `<span class="cx-mk cau">${icon(waitIcon(c.waitReason))}</span>` : unread ? '<span class="cx-unread num">1</span>' : c.temporary ? `<span class="cx-mk" title="Temporary chat">${icon('clock')}</span>` : c.pinned ? `<span class="cx-mk">${icon('star')}</span>` : c.timed ? `<span class="cx-mk" title="A schedule made this chat">${icon('clock')}</span>` : '';
    const label = [chatTitle(c), p.name, st === 'you' ? waitLabel(c.waitReason) + ', ' + waitingAge(c.since) : st ? say : '', c.pinned ? 'Pinned' : '', unread ? 'Unread' : ''].filter(Boolean).join(', ');
    return `<div class="cx-row cn-c${on ? ' on' : ''}${st ? ' is-' + st : ''}${unread ? ' is-new' : ''}" data-c="${esc(c.id)}" data-p="${esc(p.id)}"><a class="cx-ra" href="${esc(link(A, p.id, c.id))}" aria-label="${esc(label)}" title="${esc(chatTitle(c))}"${on ? ' aria-current="page"' : ''}><span class="cx-rt"><span class="cx-r1"><span class="cx-title">${esc(chatTitle(c))}</span>${mark}<span class="num cx-when${st ? ' now' : ''}">${st === 'you' ? waitingAge(c.since) : !st && c.n ? esc(when(c.at)) : ''}</span></span>${say ? `<span class="cx-r2"><span class="cx-say">${esc(say)}</span></span>` : ''}</span></a><button class="cx-rmore icbtn" type="button" data-more aria-haspopup="menu" aria-expanded="false" aria-label="More for ${esc(chatTitle(c))}">${icon('more')}</button></div>`;
  };
  const stepNow = c => (chat && c.id === a1 && chat.step()) || 'Working';
  const projRow = (p, chats, prefs, filtered, above) => {
    const o = filtered || !prefs.closed('project:' + p.id);
    const marks = foldMarks(chats.some(c => c.busy === 'running'), chats.some(c => c.unread));
    const more = S.more.has(moreKey(p.id)), shown = filtered || more ? chats : chats.slice(0, 5);
    const toggle = !filtered && chats.length > 5 ? `<button type="button" class="cn-more" data-show="${esc(p.id)}" aria-expanded="${more}">${more ? 'Show less' : 'Show more'}</button>` : '';
    return `<div class="cn-p${p.id === a0 && !o ? ' on' : ''}" data-proj="${esc(p.id)}"><button type="button" data-toggle title="${esc(p.name)}" aria-expanded="${o}"${filtered ? ' disabled' : ''}>${icon(o ? 'down' : 'right', 'chev')}${icon('folder')}<span class="cn-pn">${esc(p.name)}</span>${p.team ? icon('users', 'cn-mini') : ''}${!o ? marks : ''}<span class="num cx-when">${o ? '' : chats.length + above}</span></button><button class="cx-rmore icbtn" type="button" data-pmore aria-haspopup="menu" aria-expanded="false" aria-label="More for ${esc(p.name)}">${icon('more')}</button></div>
      ${o ? `<div class="cn-kids" data-kids="1" data-k="kids:${esc(p.id)}">${shown.map(c => chatRow(p, c)).join('') || `<p class="cn-nop">${above ? above + ' above in Needs you' : 'No chats yet'}</p>`}${toggle}</div>` : ''}`;
  };
  const DAYS = [['Today', 0], ['Yesterday', 1], ['Previous 7 days', 7], ['Older', 1e9]];
  const dayOf = at => { const a = new Date(), b = new Date(ms(at) || 0); a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0); const d = Math.round((a - b) / 864e5); return DAYS.find(([, n]) => d <= n)[0]; };
  const drawList = force => {
    if (!r.alive()) return;
    const pc = C.pc, q = S.q.trim().toLowerCase(), key = JSON.stringify([C.state, C.pairInfo, C.computers.map(c => [c.id, c.on, c.here, c.os, c.name, c.off, c.denied, c.sendVersion, c.reviewVersion, c.earlier, c.waiting]), pc?.id, pc?.projects, S.q, S.show, S.order, Math.floor(Date.now() / 60000), folds().state, [...S.more], renaming, chat?.step() || '', silent()]);
    const active = C.computers.filter(x => x.on && !blocked(x)).flatMap(x => (x.projects || []).filter(p => !p.archived).flatMap(shownChats));
    if (C.state !== 'load') {
      A.syncCode?.(listWaits(A, C.computers));
      A.setWorking('code', active.some(x => x.busy === 'running'));
    }
    if (!force && key === drawn) return; drawn = key;
    if (list.dataset.pc !== (pc?.id || '')) { list.dataset.pc = pc?.id || ''; rowsEl.scrollTop = 0; }
    // the computer on top; in a phone's top bar it is the page's title
    const computer = pc && pcName(pc);
    const how = !pc ? '' : pc.off ? 'Sharing off' : !pc.on ? 'Offline' : pc.here ? 'Local' : 'Remote';
    const detail = !pc ? 'Choose a computer' : pc.off ? 'Browser access is turned off' : !pc.on ? 'Reconnect this computer to run commands' : pc.here ? 'Commands run on this computer' : 'Commands run on ' + computer + ' through aqeelOS';
    const who = !pc ? '<span class="cur">Code</span>' : `<button class="cn-pc" type="button" data-l="pc" aria-haspopup="menu" aria-expanded="false" title="${esc(detail)}">${icon('laptop')}<b>${esc(computer)}</b>${how ? `<span class="cn-pc-s">${how}</span>` : ''}${icon('down', 'chev')}</button>`;
    document.querySelectorAll('[data-l="who"]').forEach(n => { if (n._head !== who) { n.innerHTML = who; n._head = who; } });
    document.querySelectorAll('[data-l=new]').forEach(b => { b.hidden = !pc; b.disabled = !pc || blocked(pc); });
    const head = list.querySelector('.cx-lh'); if (head) head.hidden = !pc;
    const ps = (blocked(pc) ? [] : pc?.projects || []).filter(p => !p.archived || p.id === a0), none = !ps.length;
    root.classList.toggle('cn-bare', none);
    if (!(none && phone) && recovery.nextElementSibling !== rowsEl) rowsEl.before(recovery);
    recover();
    const info = C.pairInfo;
    warning.hidden = none || !info || show && !now()?.p;
    if (!warning.hidden) warning.innerHTML = '<strong>' + esc(info.title) + '</strong><p>' + esc(info.text) + '</p>' + btn(info.action, { attrs: 'data-pair' + (info.busy ? ' disabled' : '') });
    list.querySelector('.cx-filter').setAttribute('aria-pressed', String(S.show !== 'all' || S.order !== 'project'));
    hiddenWaits.hidden = true;
    html.classList.toggle('list-has-wait', !none && pc.on && ps.some(p => shownChats(p).some(c => c.busy === 'waiting')));
    if (none) { rowsEl.replaceChildren(); rowsEl.codeKey = ''; return; }
    // On a chat switch, the same list is still on screen. Only its current link changes.
    if (!force && !phone && !q && S.show === 'all' && rowsEl.codeKey === key && a1) {
      const from = rowsEl.querySelector('.cn-c.on'), to = rowsEl.querySelector(`.cn-c[data-p="${CSS.escape(a0)}"][data-c="${CSS.escape(a1)}"]`);
      if (from && to && from.dataset.p === a0 && now()?.p.chats.find(c => c.id === from.dataset.c)?.n) {
        from.classList.remove('on'); from.firstElementChild.removeAttribute('aria-current');
        to.classList.add('on'); to.firstElementChild.setAttribute('aria-current', 'page'); revealChat = false; return;
      }
    }
    rowsEl.codeKey = key;
    if (!show && !info) {
      warning.textContent = updateNeeded(pc);
      warning.hidden = !warning.textContent;
    }
    const keep = c => fits(c, S.show), hit = (p, c) => !q || (chatTitle(c) + ' ' + p.name).toLowerCase().includes(q);
    const chatsOf = p => shownChats(p).filter(c => (c.n || c.busy || c.id === a1 || p.chats.length === 1 || c.temporary) && keep(c) && hit(p, c)).sort((a, b) => recent(b) - recent(a));
    const nothing = q ? empty('No matches', '', 'search', '', searchMessages(q, '')) : empty({ work: 'No chat is at work now', you: 'No chat waits for you', unread: 'You have read everything', pin: 'No chat is pinned' }[S.show] || 'No chats yet', 'Choose Every chat in the filter to see all chats.', 'chat');
    const prefs = folds(), filtered = q || S.show !== 'all';
    const pairs = ps.flatMap(p => chatsOf(p).map(c => [p, c])).sort((x, y) => recent(y[1]) - recent(x[1]));
    const pending = ([, c]) => pc.on && c.busy === 'waiting';
    const waits = pairs.filter(pending), rest = pairs.filter(x => !pending(x));
    if (filtered && pc.on) {
      const missing = ps.flatMap(p => shownChats(p).filter(c => c.busy === 'waiting' && (!keep(c) || !hit(p, c))).map(c => [p, c]));
      if (missing.length) {
        hiddenWaits.hidden = false;
        hiddenWaits.textContent = missing.length === 1 ? '1 waits for you' : missing.length + ' wait for you';
        hiddenWaits.onclick = () => {
          const [p, c] = missing[0];
          S.show = 'you'; S.q = ''; if (phone) list.querySelector('#cn-q').value = ''; drawList(true);
          if (missing.length === 1) A.go(link(A, p.id, c.id)); else rowsEl.querySelector('.is-you a')?.focus();
        };
      }
    }
    let h = waits.length ? '<div class="cx-day">Needs you</div>' + waits.map(([p, c]) => chatRow(p, c, true)).join('') : '';
    if (S.order === 'day') {
      const group = ([, c]) => c.busy === 'running' ? 'Working' : c.pinned ? 'Pinned' : dayOf(c.at);
      const rank = x => ({ Working: 0, Pinned: 1 })[group(x)] ?? 2;
      h += listGroups(rest.sort((a, b) => rank(a) - rank(b)).slice(0, 300), group, prefs, ([p, c]) => chatRow(p, c, true),
        ([, c]) => c.busy === 'running', ([, c]) => c.unread, !!filtered);
    } else {
      const byProject = new Map(ps.map(p => [p, []])), above = new Map();
      for (const [p] of waits) above.set(p, (above.get(p) || 0) + 1);
      for (const [p, c] of rest) byProject.get(p).push(c);
      if (revealChat && where()) {
        revealChat = false;
        if (byProject.get(where().p)?.findIndex(c => c.id === a1) >= 5) S.more.add(moreKey(a0));
      }
      const secs = [...new Set(ps.map(p => p.section || ''))].sort((a, b) => !!a - !!b);
      for (const section of secs) {
        const projects = ps.filter(p => (p.section || '') === section && (!filtered || byProject.get(p).length));
        if (!projects.length) continue;
        h += `<div class="cn-lab">${section ? `<span>${esc(section)}</span>` : `<button type="button" class="cn-add-project" data-l="newproject">${icon('plus')}New project</button>`}</div>`;
        h += projects.map(p => projRow(p, byProject.get(p), prefs, filtered, above.get(p) || 0)).join('');
      }
    }
    patchRows(rowsEl, h ? h + searchMessages(q) : `<div class="cx-lempty">${nothing}</div>`);
    const ren = rowsEl.querySelector('.cx-ren input'); if (ren && ren !== document.activeElement) { ren.focus(); ren.select(); }
  };
  const find = n => { const x = n?.closest?.('[data-p]'); if (!x) return null; const w = C.project(x.dataset.p), c = w?.p.chats.find(k => k.id === x.dataset.c); return c ? { ...w, c } : null; };
  const inPlace = c => () => { if (!list.offsetWidth || phone || !rowsEl.querySelector(`.cn-c[data-c="${CSS.escape(c.id)}"]`)) { const w = now(); X.rename(w.pc, w.p, c); return; } renaming = c.id; drawList(); };
  const rowMenu = (b, n) => { const x = find(n); if (x) X.chatMenu(b, x.pc, x.p, x.c, { open: x.c.id === a1, rename: phone ? null : inPlace(x.c), at: { beside: true } }); };
  const projMenu = b => { const w = C.project(b.closest('[data-proj]').dataset.proj); if (w) X.projectMenu(b, w.pc, w.p, { at: { beside: true }, gone: () => a0 === w.p.id && A.go(A.href('code', 'build')) }); };
  const newChat = () => { const pc = C.pc, w = where() || { p: (pc?.projects || []).find(p => p.id === S.last[pc.id] && !p.archived) || (pc?.projects || []).find(p => !p.archived) }; if (w?.p) A.go(link(A, w.p.id, 'new')); else if (pc) X.newProject(pc); else X.addComputer(); };
  const filterMenu = b => { const all = (C.pc?.projects || []).filter(p => !p.archived).flatMap(shownChats), n = k => String(all.filter(c => fits(c, k)).length); const set = f => () => { f(); drawList(); };
    listMenu(b, [{ label: 'Manage projects', icon: 'archive', sub: phone && C.pc ? `Open earlier work on ${C.pc.name || pcName(C.pc)}.` : '', run: () => A.go(A.href('code', 'build', 'manage')) }, '-', { head: 'Show' }, ...SHOW.map(([k, label]) => ({ label, on: S.show === k, note: k === 'all' ? '' : n(k), run: set(() => { S.show = k; }) })), '-', { head: 'Order' }, ...[['project', 'By project'], ['day', 'By day']].map(([k, label]) => ({ label, on: S.order === k, run: set(() => { S.order = k; store.set('aq3-cn-order', k); }) }))], { width: 240, label: 'Filter the list' }); };
  // Start the read on a primary press. A cancelled press never opens a chat.
  const prepareChat = e => {
    if (!e.defaultPrevented && !e.button && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.target.closest('.cn-c:not(.on) a')) {
      const w = find(e.target);
      if (w?.c && w.pc === C.pc) startReading(A, w);
    }
  };
  listen(rowsEl, 'pointerdown', prepareChat);
  const listClick = e => {
    prepareChat(e);
    const l = e.target.closest('[data-l]');
    if (l?.dataset.l === 'pc') return X.pcMenu(l);
    if (l?.dataset.l === 'filter') return filterMenu(l);
    if (l?.dataset.l === 'new') return newChat();
    if (l?.dataset.l === 'newproject') return X.newProject(C.pc);
    const pm = e.target.closest('[data-pmore]'); if (pm) return projMenu(pm);
    const m = e.target.closest('[data-more]'); if (m) return rowMenu(m, m);
    const more = e.target.closest('[data-show]');
    if (more) {
      const key = moreKey(more.dataset.show);
      if (S.more.has(key)) S.more.delete(key); else S.more.add(key);
      drawList(); return;
    }
    const tg = e.target.closest('[data-toggle],[data-group]');
    if (tg) { folds().set(tg.dataset.group || 'project:' + tg.closest('[data-proj]').dataset.proj, tg.getAttribute('aria-expanded') === 'true'); drawList(); }
  };
  listen(list, 'click', listClick);
  const cancelPress = rowPress(rowsEl, listen, '.cn-p,.cn-c', row => {
    if (row.matches('.cn-p')) projMenu(row.querySelector('[data-pmore]'));
    else rowMenu(row.querySelector('[data-more]'), row);
  });
  listen(rowsEl, 'keydown', e => {
    const i = e.target.closest('.cx-ren input'); if (!i || !['Escape', 'Enter'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const x = find(i), v = i.value; renaming = null; drawList();
    if (!x) return;
    rowsEl.querySelector(`.cn-c[data-c="${CSS.escape(x.c.id)}"] a`)?.focus({ preventScroll: true });
    if (e.key === 'Enter') X.rename(x.pc, x.p, x.c, v);
  });
  listen(rowsEl, 'focusout', e => { if (e.target.matches('.cx-ren input') && renaming) { renaming = null; setTimeout(drawList, 0); } });
  if (phone) listen(list.querySelector('#cn-q'), 'input', e => { S.q = e.target.value; drawList(); });

  // ---------- the bar: project / chat, its menu, Publish, the side panel ----------
  const chatMenu = b => { const w = now(); if (!w) return; if (w.c) X.chatMenu(b, w.pc, w.p, w.c, { open: true, usage: () => host.querySelector('.cn-limit')?.click(), chapters: chat?.chapters(), rename: b.closest('.cx-phead') ? null : inPlace(w.c), at: { alignLeft: false } }); else X.projectMenu(b, w.pc, w.p, { at: { alignLeft: false } }); };
  const drawBar = () => {
    const w = now(), title = w ? (w.c ? chatTitle(w.c) : a1 && a1 !== 'new' ? 'Chat' : 'New chat') : 'Code', key = JSON.stringify([w?.p.name, title, w?.pc.id, w?.pc.name, w?.pc.on, !!w?.p.live, panel.isOpen()]);
    if (key === barDrawn) return; barDrawn = key;
    if (!show) {   // a phone's list: the computer is the title, a new chat the one action
      A.crumb(); const cr = document.querySelector('#crumb'); if (cr) { cr.innerHTML = '<span data-l="who"></span>'; cr.onclick = listClick; }
      const bar = A.bar(`<button class="icbtn ph-main cx-compose" type="button" data-l="new" aria-label="New chat" title="New chat">${icon('compose')}</button>`); bar.onclick = listClick; drawList(true); return;
    }
    A.crumb(title); const cr = document.querySelector('#crumb');
    if (cr && !phone) {
      cr.classList.add('cn-crumb'); cr.innerHTML = w ? `<button type="button" class="cn-up" title="Project details">${esc(w.p.name)}</button><span class="sl">/</span><button type="button" class="cn-cur"${w.c && w.pc.on ? ' title="Rename this chat"' : ''}>${esc(title)}</button>` : '<span class="cur">Code</span>';
      cr.onclick = e => { const x = now(); if (!x) return; if (e.target.closest('.cn-up')) A.go(link(A, x.p.id, 'project')); else if (e.target.closest('.cn-cur') && x.c && x.pc.on) inPlace(x.c)(); };
    }
    const bar = A.bar(w && !phone ? `<div class="cn-acts">${ib('more', w.c ? 'More for this chat' : 'More for this project', '', 'data-b="more" aria-haspopup="menu" aria-expanded="false"')}${w.pc.on && w.c ? sm(w.p.live ? 'Update live' : 'Publish', { attrs: 'data-b="publish"' }) : ''}${panel.isOpen() ? '' : sm('Workspace', { icon: 'panel', cls: 'cn-open-workspace', attrs: 'data-b="panel" aria-label="Workspace"', title: 'Workspace' })}</div>` : '');
    bar.onclick = e => { const b = e.target.closest('[data-b]'), x = now(); if (!b || !x) return; if (b.dataset.b === 'bell') A.openBell?.(); if (b.dataset.b === 'more') chatMenu(b); if (b.dataset.b === 'publish') X.publish(x.pc, x.p); if (b.dataset.b === 'panel') panel.open('workspace'); };
    phead.hidden = !(phone && a0); if (phead.hidden) return;
    phead.innerHTML = `<a class="icbtn" href="${A.href('code', 'build')}" aria-label="All projects and chats">${icon('back')}</a>${w ? `<button class="cx-head-copy" type="button" aria-haspopup="dialog"><b>${esc(title)}</b><small>${esc(w.p.name)} · ${esc(pcName(w.pc))}${w.pc.on ? '' : ' · Offline'}</small></button>` : `<b>${esc(title)}</b>`}${w ? ib('panel', 'Workspace', '', 'data-b="panel"') + ib('more', 'More for this chat', '', 'data-b="more" aria-haspopup="menu" aria-expanded="false"') : ''}${A.bellHtml?.('data-b="bell"') || ''}`;
    phead.onclick = bar.onclick;
  };

  // ---------- the middle: the open chat, or what is in the way of it ----------
  let target;
  r.around = index => {
    if (innerWidth < 1024 && panel.isOpen()) panel.close(true);
    if (chat) return chat.around(index);
    target = index;
  };
  let settling = show && !a1, picking = false;
  const draw = () => {
    if (!r.alive() || picking) return;
    if (!located && where()) {
      located = true; const target = where().pc.id;
      if (target !== C.pc?.id) C.choose(target);
    }
    if (settling) { drawList(); drawBar(); if (!host.firstChild) host.innerHTML = middle('load', A); return; }
    if (show && !a1) {
      const selected = where()?.pc || C.pc;
      const pick = landing(chosen || a0 ? [selected].filter(Boolean) : C.computers, selected, saved.get('code:last:' + selected?.id)?.v, a0);
      if (pick) {
        picking = true;
        if (pick.pc.id !== C.pc?.id) C.choose(pick.pc.id);
        if (pick.c && !fits(pick.c, S.show)) S.show = 'all';
        history.replaceState(null, '', link(A, pick.p.id, pick.c?.id || 'new')); A.redraw(); return;
      }
    }
    drawList(); drawBar();
    if (!show && C.pc?.projects?.some(p => !p.archived)) return;   // a phone's list; without projects the page says what to do
    const w = now(), pc = C.pc;
    if (w && (w.c || !a1 || a1 === 'new')) {
      S.last[w.pc.id] = w.p.id; panel.point(A, X, w.pc, w.p, w.c, () => { barDrawn = ''; drawBar(); }, () => chat);
      const key = w.pc.id + '|' + w.p.id + '|' + (a1 || 'new'); if (chatKey === key) { chat.known(w); return; }
      if (w.c && !w.c.temporary && !w.c.archived) {
        saved.set('code:last:' + w.pc.id, { project: w.p.id, chat: w.c.id });
        saved.set('code:last-pc', w.pc.id);
      }
      stopLimit?.(); chat?.leave(); host.dataset.st = ''; chatKey = key; host.innerHTML = '';
      // a temporary chat is gone once another chat is opened, unless Code still works in it
      const t = S.temp; S.temp = w.c?.temporary ? { pc: w.pc, p: w.p.id, id: w.c.id } : null;
      if (t && t.id !== w.c?.id && !C.project(t.p)?.p.chats.find(x => x.id === t.id)?.busy) C.api(t.pc, '/chat/delete', { projectId: t.p, chatId: t.id }).then(() => C.refresh()).catch(() => {});
      const next = () => goNew(A, link(A, w.p.id, 'new'));
      chat = openThread(A, r, host, X, w, { newChat: next, started: (id, andNew) => {
        S.last[w.pc.id] = w.p.id; history.replaceState(null, '', link(A, w.p.id, id));
        if (andNew) next(); else A.redraw();
      }, state: () => drawList() });
      if (target != null) { chat.around(target); target = null; }
      const opened = chat;
      import('./code-usage.js').then(m => {
        if (r.alive() && opened === chat && viewer === A.me) stopLimit = m.showModelLimit(A, host, opened, w);
      }).catch(() => {});
      return;
    }
    if (chat) { stopLimit?.(); chat.leave(); chat = null; chatKey = ''; panel.close(true); }
    if (html.classList.contains('panel-pending') && C.state !== 'load') A.sizePanel(0);
    const st = !pc ? (desk() && silent() ? 'fail' : C.state === 'load' ? 'load' : C.state === 'fail' ? 'off' : 'none') : pc.off ? 'unsent' : a0 ? ((desk() && !C.hello && !silent()) || soon(a0 + '/' + a1) ? 'load' : 'gone') : desk() && pc.here !== true && silent() && !pc.on ? 'fail' : unsent(pc) ? 'unsent' : 'first';
    const pairing = C.pairInfo, stateKey = JSON.stringify([st, pc?.id, pc?.on, pc?.here, pc?.off, pairing, root.classList.contains('cn-bare')]);
    if (host.dataset.st === stateKey) return; host.dataset.st = stateKey; chatKey = '';
    host.innerHTML = `<div class="cx-conv">${pairing ? mid('laptop', pairing.title, pairing.text, btn(pairing.action, { kind: 'dark', attrs: 'data-go="pair"' + (pairing.busy ? ' disabled' : '') })) : middle(st, A, pc)}</div>`;
    if (phone && root.classList.contains('cn-bare')) host.firstChild.prepend(recovery);
  };
  const soon = k => { if (sought !== k) { sought = k; since = Date.now(); setTimeout(() => { if (r.alive()) A.redraw(); }, 12200); } return Date.now() - since < 12000 && C.computers.some(c => c.on); };
  host.addEventListener('click', e => {
    const g = e.target.closest('[data-go]')?.dataset.go; if (!g) return; const pc = C.pc;
    if (g === 'new') X.newProject(pc); if (g === 'folder') (pc?.here ? X.openFolder(pc) : X.newProject(pc, 'folder')); if (g === 'github') X.newProject(pc, 'github'); if (g === 'team') X.newProject(pc, 'team');
    if (g === 'again') { host.dataset.st = ''; C.reload(); } if (g === 'send') sendLink(A); if (g === 'home') A.go(A.href('code', 'build')); if (g === 'start') location.href = openApp;
    if (g === 'pair') C.pair();
  });
  wireDownloads(A, host);
  const off = C.on(draw), slow = setInterval(draw, 4000);
  // Another device may have answered while this tab was away.
  const checkRequests = () => { if (!document.hidden && r.alive() && viewer === A.me) C.refresh(true); };
  document.addEventListener('visibilitychange', checkRequests);
  // C.start overlaps this refresh. Wait for it on a bare route so an old snapshot cannot preempt a new approval.
  if (settling) C.refresh(true).then(() => { settling = false; draw(); });
  draw();
  const waiting = () => r.alive() && C.state === 'load' && !chat && !picking;
  const preview = show && waiting() && setTimeout(async () => {
    const pc = (r.arg[2] === 'on' && r.arg[3]) || chosen || saved.get('code:last-pc')?.v;
    const last = saved.get('code:last:' + pc)?.v;
    if (!pc || !a1 && a0 && last?.project !== a0) return;
    const copy = await savedChat(A, viewer, waiting, { pc, project: a0 || last?.project, chat: a1 || last?.chat });
    if (!copy || !waiting()) return;
    host.innerHTML = copy;
    const text = host.querySelector('.cx-saved > div'); text.scrollTop = text.scrollHeight;
  }, 350);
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
  const viewport = phone && a0 && window.visualViewport;
  const fit = () => {
    if (viewport.scale === 1 && viewport.height < innerHeight - 80) html.style.setProperty('--cn-height', viewport.height + 'px');
    else html.style.removeProperty('--cn-height');
  };
  if (viewport) { viewport.addEventListener('resize', fit); fit(); }
  return late => {
    if (viewport) { viewport.removeEventListener('resize', fit); html.style.removeProperty('--cn-height'); }
    document.removeEventListener('visibilitychange', checkRequests);
    if (A.codeRows === codeRows) A.codeRows = null;
    warning.remove(); hiddenWaits.remove(); recovery.remove();
    clearTimeout(preview); leaveList(); cancelPress(); off(); clearInterval(slow); removeEventListener('keydown', keys); mq.removeEventListener('change', turned); stopLimit?.(); chat?.leave(); codeSays(null); C.stop(); if (late) return;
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
  if (st === 'load') return `<div class="cn-mid" role="status">${preMark(40)}<b>${/code\/build\/[\w-]+\/(?!new)/.test(location.hash) ? 'Opening chat' : 'Opening projects'}</b>${A.can('chat') ? btn('Open Agent', { href: A.href('chat') }) : btn('Retry', { attrs: 'data-go="again"' })}</div>`;
  if (st === 'first' && !pc.on) return mid('laptop', 'Computer offline', `Open aqeelOS on ${pcName(pc)} to set up a project.`, btn('Retry', { attrs: 'data-go="again"' }));
  if (st === 'first' && !pc.here) return `<div class="cn-hello"><div class="h"><h2>Start a project</h2><p>Open the desktop app on ${esc(pcName(pc))} to add a folder or clone a GitHub repository.</p></div><div class="cn-ways">${way('plus', 'New project', 'Create an empty project on ' + pcName(pc), 'new')}${way('users', 'Team project', 'Open a shared project', 'team')}</div></div>`;
  if (st === 'first') return `<div class="cn-hello"><div class="h"><h2>What do you want to work on?</h2><p>Add a project folder on ${esc(pcName(pc).replace(/^This/, 'this'))}.</p></div><div class="cn-ways">${way('plus', 'Start something new', 'Code makes an empty folder for it', 'new')}${way('folder', 'Open a folder', 'Work on something that is already on the computer', 'folder')}${way('github', 'Get it from GitHub', 'Pick one of your repositories', 'github')}${way('users', 'Get it from your team', 'What somebody shared with you', 'team')}</div></div>`;
  if (st === 'unsent' && pc.off) return mid('lock', 'Browser access is off', `Enable browser access in Code settings on ${pcName(pc)}.`, btn('Retry', { attrs: 'data-go="again"' }));
  if (st === 'unsent') return mid('laptop', `${pcName(pc)} has not sent its projects yet`, pc.off ? 'It is not open to other devices. You change that on the computer, in Code, Settings, Computers.' : pc.on ? 'aqeelOS updates Code on it by itself, usually within half an hour while the app is open. Your projects then show here.' : 'Open aqeelOS on it once. Your projects then show here, also while it is off.', btn('Check Again', { attrs: 'data-go="again"' }));
  if (st === 'none') return isPhone() ? mid('laptop', 'Connect a computer', 'Sign in to the desktop app with this account. Keep it awake with browser access on to work remotely.', btn('Share desktop link', { kind: 'dark', attrs: 'data-go="send"' }))
    : `<div class="cn-hello"><div class="h"><h2>Connect a computer</h2><p>Sign in to the desktop app with this account. Keep it awake with browser access on to work remotely. ${noAppHere()}</p></div><details class="cx-download"><summary class="btn btn-dark">Get the desktop app</summary><div class="cn-dls">${downloads()}</div></details></div>`;
  if (st === 'gone') return mid('folder', 'This chat is not here any more', C.computers.some(c => c.on) ? 'It was deleted, or its project left Code' : `It was deleted, or ${pcName(pc)} is off and has not sent it yet`, btn('See Every Project', { attrs: 'data-go="home"' }));
  if (st === 'off') return mid('warn', 'Your projects did not open', C.err?.message || 'aqeelOS did not answer', btn('Try Again', { kind: 'dark', attrs: 'data-go="again"' }), 'neg');
  return mid('warn', 'Your projects did not open', `The part of aqeelOS that reads your folders does not answer. Your files are safe. ${isMac() ? 'It starts by itself when you log in to your Mac.' : 'It starts with the aqeelOS app.'}`, btn('Try Again', { kind: 'dark', attrs: 'data-go="again"' }), 'neg');
}
// "Open in Code" in Chat: the message waits in the box of a new chat in the project used last
async function handoff(A, r, el, id) {
  el.innerHTML = `<div class="cx-conv">${mid('ring', 'Bringing your message over')}</div>`;
  let x = null; try { x = await A.ui('/code/handoff', { q: { id } }); } catch (e) {
    if (!r.alive()) return;
    A.toast(agentRefusal(e.message) || e.message, 'neg');
    C.stop(); history.replaceState(null, '', A.href('code', 'build')); A.redraw(); return;
  }
  await C.refresh(true).catch(() => {}); for (let i = 0; i < 20 && !C.pc && C.state !== 'fail'; i++) await new Promise(ok => setTimeout(ok, 300));
  C.stop(); if (!r.alive()) return;
  if (x) NEXT.new = { text: x.text, agent: x.agent };
  const ps = (C.pc?.projects || []).filter(p => !p.archived).sort((a, b) => b.at - a.at), p = ps.find(k => k.id === S.last[C.pc?.id]) || ps[0];
  history.replaceState(null, '', p ? link(A, p.id, 'new') : A.href('code', 'build')); A.redraw();
}
