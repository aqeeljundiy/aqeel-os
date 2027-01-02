// aqeelOS v3, the Elkiya front end (20 Dec 2026): the frame every page shares. No kit and no outside library.
// The frame: sign-in, the sidebar (sections whose pages open under them; an optional icon rail, a sheet on phones),
// the 48 px header bar with the crumb, the phone tab bar, the first-visit loader, page changes without a reload
// (hash routes #/section/page/rest, the same addresses as the old front end), the side panel, menus, the yes-or-no
// question, the search window (Ctrl K) and toasts.
// A page is a module in ./pages exporting render(A, r, el): it draws into el (grey lines first, then the data) and may
// return a function that runs when the page is left. r = { sec, page, arg, alive() }.
import { picOf, picTile } from './cues.js';
import { pageStart, holdPage, pageLeave, forget, keep, ownDrafts, unsent } from './snap.js';
import { browserSession } from './session.js';
import { createWarm } from './warm.js';
import { steadyNav, refreshBadges, sidebarLayout } from './nav.js';
import { icon, mark } from './icons.js';
import { NAME, startBrand } from './brand.js';
import { keyNames, esc, initials, toneOf } from './fmt.js';
import { menuKeys, takeEnter, wireSort, avatar, empty, failBox, preMark } from './ui.js';
// The authenticated frame and the sign-in forms are mutually exclusive at startup.
const searchPlaces = () => import('./frame.js').then(m => m.searchPlaces());

const $ = s => document.querySelector(s);
const A = window.AQ = { me: null, ids: {}, agents: [], counts: {} };

// ---------- the menu: the old front end's sections and pages (core.js SECTIONS), drawn as the boards draw them ----------
const SECTIONS = [
  { id: 'chat', label: 'Chat', ic: 'chat', tab: 1, mod: () => import('./pages/chat.js') },
  { id: 'agents', label: 'Agents', ic: 'users', tab: 2, pages: [
    { id: 'profiles', label: 'All agents', mod: () => import('./pages/agents.js') },
    { id: 'memory', label: 'Memory', mod: () => import('./pages/memory.js') },
    { id: 'files', label: 'Files', mod: () => import('./pages/files.js') }] },
  // Code is one part of this app since 28 Dec 2026 (owner: "should be the same app"): its projects and chats, what is published, its settings
  { id: 'code', label: 'Code', ic: 'website', pages: [
    { id: 'build', label: 'Projects', mod: () => import('./pages/code.js') },
    { id: 'live', label: 'Live', mod: () => import('./pages/code-live.js') },
    { id: 'apps', label: 'All apps', mod: () => import('./pages/code-live.js') },
    { id: 'settings', label: 'Settings', mod: () => import('./pages/code-settings.js') }] },
  { id: 'automations', label: 'Automations', ic: 'bolt', tab: 3, pages: [
    { id: 'schedules', label: 'Schedules', mod: () => import('./pages/schedules.js') },
    { id: 'flows', label: 'Flows', mod: () => import('./pages/flows.js') },
    { id: 'webhooks', label: 'Webhooks', mod: () => import('./pages/webhooks.js') },
    { id: 'selfruns', label: 'Runs itself', mod: () => import('./pages/selfruns.js') },
    { id: 'kanban', label: 'Task board', mod: () => import('./pages/kanban.js') }] },
  { id: 'channels', label: 'Channels', ic: 'forward', pages: [
    { id: 'channels', label: 'All channels', mod: () => import('./pages/channels.js') },
    { id: 'kirimdev', label: 'Kirimdev', mod: () => import('./pages/kirimdev.js') }] },
  { id: 'abilities', label: 'Abilities', ic: 'sparkle', pages: [
    { id: 'skills', label: 'Skills', mod: () => import('./pages/skills.js') },
    { id: 'logins', label: 'Connections', mod: () => import('./pages/logins.js') },
    { id: 'mcp', label: 'Apps', mod: () => import('./pages/apps.js') },
    { id: 'plugins', label: 'Plugins', mod: () => import('./pages/plugins.js') },
    { id: 'achievements', label: 'Achievements', mod: () => import('./pages/achievements.js') }] },
  { id: 'models', label: 'Models', ic: 'cpu', mod: () => import('./pages/models.js') },
  // the AI box: the computer the agents run on (its own section since 21 Dec 2026; it was a card on Health)
  { id: 'box', label: 'AI box', ic: 'server', pages: [
    { id: 'overview', label: 'Overview', mod: () => import('./pages/box-overview.js') },
    { id: 'running', label: 'Agents running', mod: () => import('./pages/box-running.js') },
    { id: 'updates', label: 'Updates', mod: () => import('./pages/box-updates.js') },
    { id: 'backups', label: 'Backups', mod: () => import('./pages/box-backups.js') },
    { id: 'maintenance', label: 'Maintenance', mod: () => import('./pages/box-maintenance.js') },
    { id: 'access', label: 'Access', mod: () => import('./pages/box-access.js') },
    { id: 'console', label: 'Console', mod: () => import('./pages/box-console.js') }] },
  { id: 'system', label: 'System', ic: 'settings', tab: 4, pages: [
    { id: 'people', label: 'People', mod: () => import('./pages/people.js') },
    { id: 'usage', label: 'Usage', mod: () => import('./pages/usage.js') },
    { id: 'health', label: 'Health', mod: () => import('./pages/health.js') },
    { id: 'activity', label: 'Activity', mod: () => import('./pages/activity.js') },
    { id: 'teams', label: 'Teams', mod: () => import('./pages/teams.js') },
    { id: 'logs', label: 'Logs', mod: () => import('./pages/logs.js') },
    { id: 'keys', label: 'Keys and secrets', mod: () => import('./pages/keys.js') },
    { id: 'settings', label: 'Settings', mod: () => import('./pages/settings.js') }] },
];
const HELP = { id: 'help', label: 'Help', ic: 'note', mod: () => import('./pages/help.js') };
const ALL_SECS = [...SECTIONS, HELP];
// pages that moved keep their old addresses (core.js ROUTE_MOVED)
const MOVED = { 'automations/n8n': 'automations/flows', 'automations/channels': 'channels/channels', 'automations/pairing': 'channels/channels', 'system/status': 'system/health', 'system/host': 'box/overview', 'abilities/memory': 'agents/memory', 'abilities/files': 'agents/files', 'models/keys': 'system/keys', 'system/guide': 'help', 'abilities/accounts': 'abilities/logins', 'models/models': 'models', 'abilities/connections': 'abilities/logins', 'code/code': 'code/build/from' };

A.sections = () => SECTIONS.map(s => ({ ...s, pages: s.pages ? s.pages.filter(p => A.can(s.id + '/' + p.id)) : null })).filter(s => (s.pages ? s.pages.length : A.can(s.id)));
// what a person may open (people.js applyRole): admins everything; a member by their level on each agent
// (/ui/me agents {id: 'chat'|'edit'|'owner'}) and their caps (create, skills, mcp, schedules, models, tools, usage, unsafe)
A.isAdmin = () => !!A.me && A.me.admin !== false;
A.level = id => (A.isAdmin() ? 'owner' : (A.me?.agents || {})[id] || null);
A.mayEdit = (id, cap) => { const l = A.level(id); return A.isAdmin() || l === 'owner' || (l === 'edit' && (!cap || (A.me.caps || []).includes(cap))); };
A.can = key => {
  const m = A.me; if (!m) return false; if (A.isAdmin()) return true;
  const caps = m.caps || [], lv = Object.values(m.agents || {}), edits = lv.some(l => l === 'edit' || l === 'owner'), owns = lv.includes('owner');
  const has = c => caps.includes(c) || owns && ['schedules', 'skills', 'mcp'].includes(c);
  const rule = {
    chat: true, help: true, 'code/build': true, 'code/live': true, 'code/settings': true,   // every app of everybody (code/apps) is for admins
    'agents/profiles': has('create') || edits, 'agents/memory': owns, 'agents/files': true,
    'automations/schedules': has('schedules'), 'automations/flows': true, 'automations/webhooks': edits,   // the server shows each person the flows of their own agents
    'channels/channels': edits,
    'abilities/skills': has('skills'), 'abilities/mcp': has('mcp'), 'abilities/plugins': owns, 'abilities/logins': has('mcp'),
    'system/usage': has('usage'), 'system/health': edits, 'system/activity': edits,   // Keys and secrets is for admins: its page and its routes answer nobody else (23 Dec 2026)
  };
  return !!rule[key];
};

function route() {
  let p = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
  // The desktop launcher uses #/code/code without a message. Only a link with an id needs a handoff.
  const mv = p[0] === 'code' && p[1] === 'code' && !p[2] ? 'code/build' : MOVED[p.slice(0, 2).join('/')];
  if (mv) { p = [...mv.split('/'), ...p.slice(2)]; history.replaceState(null, '', '#/' + p.map(encodeURIComponent).join('/')); }
  const sec = ALL_SECS.find(s => s.id === p[0]) || SECTIONS[0];
  if (!sec.pages) return { sec, page: null, arg: sec.id === p[0] ? p.slice(1) : [], key: sec.id };
  const page = sec.pages.find(x => x.id === p[1]) || sec.pages[0];
  return { sec, page, arg: p.slice(page.id === p[1] ? 2 : 1), key: sec.id + '/' + page.id };
}
A.href = (...parts) => '#/' + parts.filter(x => x != null && x !== '').map(encodeURIComponent).join('/');
A.go = h => { if (location.hash === h) render(); else location.hash = h; };

// ---------- talking to the server: /ui (aqeelOS), /hapi (the engine's dashboard, per agent), /gapi (the gateway) ----------
class HttpError extends Error { constructor(status, msg, body) { super(msg); this.status = status; this.body = body; } }
A.HttpError = HttpError;
A.sending = 0;
const call = async (path, o = {}) => {
  // every call says it comes from this app (x-hui); fresh asks the server to read again instead of its last read
  const init = { method: o.method || (o.body !== undefined ? 'POST' : 'GET'), headers: { 'x-hui': '1', ...(o.fresh ? { 'x-fresh': '1' } : {}), ...(o.headers || {}) }, credentials: 'same-origin', signal: o.signal };
  if (o.body !== undefined) {
    if (o.body instanceof FormData || o.body instanceof Blob) init.body = o.body;
    else { init.body = JSON.stringify(o.body); init.headers['content-type'] = 'application/json'; }
  }
  const sends = init.method !== 'GET'; let r;   // counted, so a new version never loads over something on its way (fresh.js)
  const stamp = A.session.generation;
  if (A.me) {
    if (!A.session.current(A.me.id)) throw new HttpError(401, 'Sign in again');
    init.headers['x-hui-account'] = A.me.id;
    init.signal = o.signal ? AbortSignal.any([o.signal, requests.signal]) : requests.signal;
  }
  if (sends) A.sending++;
  try { r = await fetch(path, init); } finally { if (sends) A.sending--; }
  if (stamp !== A.session.generation) throw new HttpError(401, 'Sign in again');
  if (r.status === 401 && r.headers.get('x-hui-auth') === 'required') { signedOut(); throw new HttpError(401, 'Signed out'); }
  if (o.raw) { if (!r.ok) throw new HttpError(r.status, await r.text().catch(() => '') || 'status ' + r.status); return r; }
  const text = await r.text();
  if (stamp !== A.session.generation) throw new HttpError(401, 'Sign in again');
  let j = null; try { j = text ? JSON.parse(text) : null; } catch (e) { j = text; }
  if (!r.ok) {
    const d = j && typeof j === 'object' ? j : {};
    const det = Array.isArray(d.detail) ? d.detail.map(x => (x.loc ? x.loc.join('.') + ': ' : '') + x.msg).join('; ') : d.detail?.message || d.detail;
    throw new HttpError(r.status, det || d.error?.message || d.error || d.message || (typeof j === 'string' && j && j.length < 200 ? j : 'The server answered ' + r.status), j);
  }
  return j;
};
// a page's reads are asked for together, and already while the pointer rests on its menu row (warm.js)
A.warm = createWarm(call, { get: k => keep(A).get('urls:' + k)?.v, set: (k, v) => keep(A).set('urls:' + k, v) });
// The schedule list and badge often start the same read together. Never reuse an answer across a write or sign-in.
let jobsRead;
A.api = (path, o = {}) => {
  if (o.body !== undefined || (o.method && o.method !== 'GET')) jobsRead = null;
  if (path !== '/hapi/cron/jobs?profile=all' || !A.me || Object.keys(o).some(k => k !== 'q')) return A.warm.api(path, o);
  if (jobsRead?.me === A.me) return jobsRead.promise;
  const promise = A.warm.api(path, o), clear = () => { if (jobsRead?.promise === promise) jobsRead = null; };
  jobsRead = { me: A.me, promise }; promise.then(clear, clear); return promise;
};
{
  let t = 0;
  const ahead = a => {
    const h = a.getAttribute('href');
    if (!A.me || h === location.hash) return;
    const [, sec, page] = h.split('/'), s = A.sections().find(x => x.id === sec);
    (s?.pages ? s.pages.find(x => x.id === page) : s)?.mod().catch(() => {});
    if (!opening && !/^#\/?chat(\/|$)/.test(h)) A.warm.ahead(h);
  };
  const row = e => e.target.closest?.('#nav a[href^="#/"], .side-foot a[href^="#/"], #tabs a[href^="#/"], .more-sheet a[href^="#/"]');
  document.addEventListener('pointerover', e => { clearTimeout(t); const a = e.pointerType === 'mouse' && row(e); if (a) t = setTimeout(ahead, 90, a); });
  document.addEventListener('pointerdown', e => { const a = row(e); if (a) { clearTimeout(t); ahead(a); } });
}
const qs = (path, q) => { const s = new URLSearchParams(Object.entries(q || {}).filter(([, v]) => v != null && v !== '')).toString(); return s ? path + (path.includes('?') ? '&' : '?') + s : path; };
A.qs = qs;
// the engine's dashboard API for one agent (/hapi/X is the engine's /api/X): every call names its agent, default included
A.h = (path, agent = 'default', o = {}) => A.api(qs('/hapi' + path, { profile: agent || 'default', ...(o.q || {}) }), o);
// the gateway: per agent under /gapi/p/<agent>
A.g = (path, agent = 'default', o = {}) => A.api(qs((agent && agent !== 'default' ? '/gapi/p/' + encodeURIComponent(agent) : '/gapi') + path, o.q), o);
A.ui = (path, o = {}) => A.api(qs('/ui' + path, o.q), o);

// ---------- agents: names, titles and pictures from /ui/identities ----------
A.agentName = id => A.ids[id]?.name || (id === 'default' ? 'Main agent' : String(id || '').replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase()));
A.agentTitle = id => A.ids[id]?.title || '';
A.avatarSrc = id => { const x = A.ids[id]; return x && x.avatar ? `/ui/avatar/${encodeURIComponent(id)}?v=${encodeURIComponent(x.avatarV || x.avatar)}` : ''; };
// an agent's face (round 5): its photo, else the line icon and colour picked for it, else one drawn from its id. The 3D emoji
// are gone from v3 ("too dead, it doesn't fit the UI"); state draws a ring: run, you, off, fail (cues.js picTile)
A.av = (id, size = 24, state = '') => {
  const x = A.ids[id];
  if (x?.avatar) return avatar(id, A.agentName(id), size, A.avatarSrc(id), state);
  return picTile(picOf(id, x?.pic), size, state);
};

// ---------- icons and marks in the static frame ----------
document.querySelectorAll('[data-icon]').forEach(s => { s.outerHTML = icon(s.dataset.icon); });
startBrand();
$('#brand-mark').innerHTML = mark();
$('#brand').setAttribute('aria-label', NAME); $('#brand').title = NAME;

// ---------- sidebar and tab bar ----------
// The shell keeps the same slot across page swaps. A phone puts its list inside the page instead.
const side = $('.side'), work = document.createElement('aside'), root = document.documentElement;
work.id = 'work-list'; side.after(work);
$('.side-search').setAttribute('aria-label', 'Search'); $('.side-search kbd').textContent = keyNames('Ctrl K');
const foldButton = (name, controls) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'icbtn fold-' + name;
  b.setAttribute('aria-controls', controls); b.innerHTML = icon('panel'); return b;
};
const menuButton = foldButton('menu', 'nav'), chatsButton = foldButton('chats', 'work-list');
const waitsButton = document.createElement('button');
waitsButton.type = 'button'; waitsButton.className = 'fold-waits'; waitsButton.hidden = true;
waitsButton.onclick = () => { endPeek(); A.openWaits?.(); };
chatsButton.insertAdjacentHTML('beforeend', '<span>Chats</span>');
side.prepend(menuButton); work.before(chatsButton, waitsButton);
const waitingCount = () => (A.counts.chat?.n || 0) + (A.counts.code?.n || 0);
let pageTitle = NAME;
function titleWithWaits() {
  const n = waitingCount(), title = (n ? '(' + n + ') ' : '') + pageTitle;
  if (document.title !== title) document.title = title;
}
const readSide = key => { try { return localStorage.getItem(key); } catch (e) { return null; } };
const writeSide = (key, value) => { try { if (value) localStorage.setItem(key, String(value)); else localStorage.removeItem(key); } catch (e) { /* private mode */ } };
const column = (button, el, key, width, min, start) => ({
  button, el, key, width, min, start, folded: readSide(key) === '1',
  size: Math.min(420, Math.max(min, Math.round(+readSide(width) || start))),
});
const menuCol = column(menuButton, side, 'aq3-rail', 'aq3-side-w', 220, 256);
const chatCol = column(chatsButton, work, 'aq3-chats-folded', 'aq3-cx-list', 240, 288);
let panelWidth = 0, focused = false, peekTimer, hideTimer;
const hasList = () => root.classList.contains('has-chats');
const folded = () => root.classList.contains('chats-folded');
function foldLabel(button, name, closed, shortcut, count) {
  const text = (closed ? 'Open ' : 'Hide ') + name + (closed && count ? ', ' + count + ' waiting' : '');
  button.setAttribute('aria-label', text); button.title = text + ' (' + keyNames(shortcut) + ')';
  button.setAttribute('aria-expanded', String(!closed));
  if (closed && count) button.dataset.count = count; else delete button.dataset.count;
  if (button === chatsButton) {
    waitsButton.hidden = !closed || !count;
    waitsButton.textContent = count ? String(count) : '';
    waitsButton.title = (count || 0) + ' waiting · Open requests'; waitsButton.setAttribute('aria-label', waitsButton.title);
  }
}
function layoutSides() {
  const fit = sidebarLayout(innerWidth, menuCol.folded ? 56 : menuCol.size, hasList() && !chatCol.folded ? chatCol.size : 0, panelWidth);
  const icons = fit.menu === 56 && !root.classList.contains('menu-over') && innerWidth > 640;
  if (icons !== root.classList.contains('rail')) {
    root.classList.toggle('rail', icons);
    for (const a of side.querySelectorAll('.nav-sec')) {
      if (icons) a.setAttribute('aria-haspopup', 'menu'); else a.removeAttribute('aria-haspopup');
      a.setAttribute('aria-expanded', String(!icons && !!a.nextElementSibling?.matches('.nav-subs:not([data-going])')));
    }
  }
  root.classList.toggle('chats-folded', hasList() && !fit.chats);
  root.style.setProperty('--side-user', menuCol.size + 'px');
  root.style.setProperty('--menu-pref', (menuCol.folded ? 56 : menuCol.size) + 'px');
  root.style.setProperty('--chats-user', chatCol.size + 'px');
  root.style.setProperty('--chats-w', fit.chats + 'px');
  if (fit.panel) root.style.setProperty('--scr-w', fit.panel + 'px');
  foldLabel(menuButton, 'menu', root.classList.contains('rail'), 'Ctrl B');
  foldLabel(chatsButton, cur.r?.key === 'code/build' ? 'projects' : 'chats', folded(), 'Ctrl Alt B', waitingCount());
  if (!folded()) endPeek();
}
function clearReservation() {
  if (root.classList.contains('panel-pending')) { root.classList.remove('panel-pending'); panelWidth = 0; }
}
A.sizePanel = w => { clearReservation(); panelWidth = w; layoutSides(); };
function endPeek() {
  clearTimeout(peekTimer); clearTimeout(hideTimer); root.classList.remove('chats-over');
  chatsButton.setAttribute('aria-expanded', String(!folded()));
}
function peek() {
  if (!folded() || !hasList() || focused) return;
  clearTimeout(hideTimer); root.classList.add('chats-over'); chatsButton.setAttribute('aria-expanded', 'true');
}
function leavePeek() {
  clearTimeout(peekTimer); clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (!work.matches(':hover,:focus-within') && !chatsButton.matches(':hover,:focus-visible') && !waitsButton.matches(':hover,:focus-visible') && !work.querySelector('[aria-expanded=true][aria-haspopup]')) endPeek();
  }, 140);
}
chatsButton.onpointerenter = e => { if (e.pointerType === 'mouse' && folded()) peekTimer = setTimeout(peek, 280); };
chatsButton.onfocus = waitsButton.onfocus = e => { if (e.target.matches(':focus-visible')) peek(); };
waitsButton.onpointerleave = waitsButton.onblur = chatsButton.onpointerleave = chatsButton.onblur = work.onpointerleave = work.onfocusout = leavePeek;
work.onpointerenter = () => clearTimeout(hideTimer);
work.addEventListener('click', e => { if (e.target.closest('a[href]') && !e.defaultPrevented) endPeek(); });
function setFold(col, on) {
  col.folded = on; writeSide(col.key, on ? '1' : '');
  root.classList.remove('menu-over'); endPeek(); layoutSides();
}
function toggleMenu() {
  if (root.classList.contains('menu-over')) { root.classList.remove('menu-over'); layoutSides(); return; }
  const was = root.classList.contains('rail');
  setFold(menuCol, !was);
  // If the full menu would squeeze the chat, open it over the page until a destination is picked.
  if (was && root.classList.contains('rail')) { root.classList.add('menu-over'); layoutSides(); }
}
function toggleChats() {
  if (!hasList()) return;
  const was = folded(); setFold(chatCol, !was);
  if (was && folded()) peek();
}
menuButton.onclick = toggleMenu; chatsButton.onclick = toggleChats;
document.addEventListener('pointerdown', e => {
  if (!work.contains(e.target) && !chatsButton.contains(e.target) && !e.target.closest('.pop')) endPeek();
  if (root.classList.contains('menu-over') && !side.contains(e.target) && !e.target.closest('.pop')) toggleMenu();
});
function toggleFocus(on = !focused) {
  endPeek(); root.classList.remove('menu-over');
  focused = on; root.classList.toggle('focus-mode', on); layoutSides();
  if (on) $('#page').focus({ preventScroll: true });
}
A.exitFocus = () => { if (focused) toggleFocus(false); };
const restore = document.createElement('button');
restore.className = 'icbtn restore-sides'; restore.type = 'button'; restore.innerHTML = icon('panel');
restore.title = keyNames('Exit Focus (Ctrl Shift .)'); restore.setAttribute('aria-label', 'Exit Focus'); restore.onclick = () => toggleFocus(false);
$('.bar').prepend(restore);
const clearWork = () => {
  root.classList.remove('has-chats'); endPeek(); work.replaceChildren(); delete work.dataset.key; delete work.dataset.pc;
  work.removeAttribute('aria-label'); work.removeAttribute('aria-busy');
};
A.workList = (key, label, content) => {
  if (work.dataset.key !== key) {
    work.dataset.key = key; work.className = key === 'code' ? 'cn' : '';
    work.innerHTML = content;
  }
  work.setAttribute('aria-label', label); work.removeAttribute('aria-busy');
  return work;
};
const working = new Set();
const workLabel = (name, n, busy) => name + (n ? ', ' + n + ' waiting' : busy ? ', working' : '');
A.setWorking = (key, on) => {
  if (!A.me || working.has(key) === !!on) return;
  if (on) working.add(key); else working.delete(key);
  A.navState();
};
A.navState = () => {
  titleWithWaits();
  $('#tabs [data-k="chat"]')?.setAttribute('aria-label', workLabel('Chat', waitingCount()));
  foldLabel(chatsButton, cur.r?.key === 'code/build' ? 'projects' : 'chats', folded(), 'Ctrl Alt B', waitingCount());
  if (root.classList.contains('chats-over')) chatsButton.setAttribute('aria-expanded', 'true');
  for (const key of ['chat', 'code']) {
    const a = $('#nav [data-k="' + key + '"]'); if (!a) continue;
    const n = A.counts[key]?.n, busy = !n && working.has(key);
    a.toggleAttribute('data-working', busy);
    a.setAttribute('aria-label', workLabel(a.title, n, busy));
  }
};
// rows are written in place and a section left behind folds once the pointer has gone (nav.js)
const menuRank = { chat: 0, code: 1 };
const paintNav = steadyNav($('#nav'), isOpen => {
  const r = cur.r; if (!r) return '';
  const sections = A.sections(), icons = root.classList.contains('rail');
  if (!phone()) sections.sort((a, b) => (menuRank[a.id] ?? 2) - (menuRank[b.id] ?? 2));
  return sections.map(s => {
    const here = r.sec.id === s.id, open = isOpen(s.id), c = A.counts[s.id];
    const cnt = c ? `<span class="count${c.hot ? ' hot' : ''}">${c.n}</span>` : '';
    const first = s.pages && s.pages[0], lone = s.pages && s.pages.length === 1, label = lone ? first.label : s.label;
    const href = s.pages ? A.href(s.id, first.id) : A.href(s.id);
    const cur = here && (!s.pages || lone), busy = !c && working.has(s.id);
    const row = `<a class="nav-item${s.pages && !lone ? ' nav-sec' : ''}" href="${href}" data-k="${s.id}" title="${esc(label)}" aria-label="${esc(workLabel(label, c?.n, busy))}"${busy ? ' data-working' : ''}${s.pages && !lone ? icons ? ' aria-haspopup="menu" aria-expanded="false"' : ` aria-expanded="${open}"` : ''}${cur ? ' aria-current="page"' : ''}${here ? ' data-here' : ''}${c ? ` data-count="${c.n}"` : ''}>${icon(s.ic)}<span>${esc(label)}</span>${cnt}${s.pages && !lone ? icon('down', 'nav-chev') : ''}</a>`;
    if (!open || !s.pages || s.pages.length < 2) return row;
    return row + `<div class="nav-subs" data-k="${s.id}/pages" data-pages="1">${s.pages.map(p => { const pc = A.counts[s.id + '/' + p.id]; return `<a class="nav-sub" href="${A.href(s.id, p.id)}" data-k="${s.id}/${p.id}"${here && r.page && r.page.id === p.id ? ' aria-current="page"' : ''}>${esc(p.label)}${pc ? `<span class="count${pc.hot ? ' hot' : ''}">${pc.n}</span>` : ''}</a>`; }).join('')}</div>`;
  }).join('');
});
function railPages(a, r) {
  A.popover(a, [{ head: r.sec.label }, ...r.sec.pages.filter(p => A.can(r.sec.id + '/' + p.id)).map(p => ({ label: p.label, on: r.key === r.sec.id + '/' + p.id, href: A.href(r.sec.id, p.id) }))], { beside: true });
}
// pressing the group you are in folds or unfolds it; in the narrow menu, which shows icons only, its pages open beside it
$('#nav').addEventListener('click', e => {
  const a = e.target.closest('.nav-item'), r = cur.r; if (!a || !r || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  if (e.target.closest('.count') && ['chat', 'code'].includes(a.dataset.k)) { e.preventDefault(); return A.openWaits?.(a.dataset.k); }
  if (!a.matches('.nav-sec')) return;
  if (root.classList.contains('rail')) {
    const section = A.sections().find(s => s.id === a.dataset.k); if (!section?.pages) return;
    e.preventDefault();
    return railPages(a, { sec: section, key: r.key });
  }
  if (a.dataset.k !== r.sec.id) return;
  e.preventDefault();
  paintNav.toggle();
});
function drawNav(r) {
  const show = !phone() && wide(r) && A.can(r.key) && (r.key !== 'chat' || !A.noAgent);
  if (!show || work.dataset.section !== r.key) { clearWork(); work.dataset.section = r.key; }
  endPeek(); root.classList.remove('menu-over'); root.classList.toggle('has-chats', show);
  if (show && !work.firstChild) work.setAttribute('aria-busy', 'true');
  // Reserve a remembered Code panel before the thread and its async tabs arrive.
  if (show && r.key === 'code/build' && !panelWidth && innerWidth >= 1024 && readSide('aq3-cn-panel') === '1') {
    panelWidth = +readSide('aq3-cn-w') || (readSide('aq3-cn-tab') === '"workspace"' ? Math.min(480, Math.max(420, Math.round(innerWidth / 3))) : Math.min(860, Math.round(innerWidth * .486)));
    root.classList.add('panel-pending');
  } else if (!show || r.key !== 'code/build') clearReservation();
  layoutSides();
  paintNav(r.sec.id); A.navState();
  if (!show && !opening) A.checkCodeWork?.();
  $('.side-foot [data-k="help"]').toggleAttribute('aria-current', r.sec.id === 'help');
  if (r.sec.id === 'help') $('.side-foot [data-k="help"]').setAttribute('aria-current', 'page');
}
// Help shows New until the latest news is read (the Help page calls it)
A.helpNew = on => { $('#help-new').hidden = !on; };
// Each separator keeps its own width. Folding keeps the last useful width for reopening.
for (const col of [menuCol, chatCol]) {
  const edge = document.createElement('div'); edge.className = 'side-edge'; edge.tabIndex = 0;
  if (col === chatCol) edge.classList.add('chats-edge');
  edge.setAttribute('role', 'separator'); edge.setAttribute('aria-orientation', 'vertical');
  edge.setAttribute('aria-label', col === chatCol ? 'Chats width' : 'Menu width');
  edge.setAttribute('aria-valuemin', '0'); edge.setAttribute('aria-valuemax', '420');
  edge.title = 'Drag or use arrow keys to resize. Double-click to reset.';
  new ResizeObserver(() => edge.setAttribute('aria-valuenow', col.el.offsetWidth)).observe(col.el);
  col.el.after(edge);
  function adjust(w, save) {
    const fold = w < col.min - 8;
    if (!fold) col.size = Math.min(420, Math.max(col.min, Math.round(w)));
    col.folded = fold;
    if (save) { setFold(col, fold); writeSide(col.width, col.size); }
    else layoutSides();
  }
  edge.addEventListener('pointerdown', e => {
    if (e.button) return;
    // Moving left can put a link under the original press. Suppress its native drag.
    e.preventDefault(); edge.focus({ preventScroll: true });
    edge.setPointerCapture(e.pointerId); edge.classList.add('on');
    const left = col === chatCol && folded() ? side.getBoundingClientRect().right : col.el.getBoundingClientRect().left, start = col.size; let moved = false;
    const mv = ev => {
      moved = true; if (ev.clientX - left < col.min - 8) col.size = start;
      adjust(ev.clientX - left, false);
    };
    const up = () => {
      edge.classList.remove('on'); edge.removeEventListener('pointermove', mv);
      if (moved) adjust(col.folded ? 0 : col.size, true);
    };
    edge.addEventListener('pointermove', mv); edge.addEventListener('lostpointercapture', up, { once: true });
  });
  edge.addEventListener('dblclick', () => adjust(col.start, true));
  edge.addEventListener('keydown', e => {
    const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key]; if (!d) return;
    e.preventDefault(); const w = col.el.offsetWidth;
    adjust(w <= 56 && d > 0 ? col.size : w + d, true);
    if (!edge.offsetWidth) { col.button.focus({ preventScroll: true }); endPeek(); }
  });
}
addEventListener('resize', layoutSides);
addEventListener('resize', () => requestAnimationFrame(placeTabPill));

// the phone tab bar (board Phone parts): the four things done away from a desk, then More. System's tab is Health.
const TABS = () => A.sections().filter(s => s.tab).sort((a, b) => a.tab - b.tab).slice(0, 4).map(s => {
  if (s.id !== 'system') return { k: s.id, label: s.label, ic: s.ic, href: s.pages ? A.href(s.id, s.pages[0].id) : A.href(s.id), n: s.id === 'chat' && waitingCount() ? { n: waitingCount() } : A.counts[s.id] };
  const hp = s.pages.find(p => p.id === 'health') || s.pages[0];
  return { k: s.id, label: hp.label, ic: 'pulse', href: A.href(s.id, hp.id), n: A.counts[s.id + '/' + hp.id] };
});
$('#tabs').addEventListener('click', e => {
  if (e.target.closest('[data-k="chat"] .tab-n')) { e.preventDefault(); A.openWaits?.(); }
});
function drawTabs() {
  $('#tabs').innerHTML = '<span class="tab-pill" aria-hidden="true"></span>' + TABS().map(t => `<a class="tab" href="${t.href}" data-k="${t.k}" aria-label="${esc(t.label)}">${icon(t.ic)}<span class="tab-l" aria-hidden="true">${esc(t.label)}</span>${t.n ? `<span class="tab-n">${t.n.n}</span>` : ''}</a>`).join('') +
    `<button class="tab" type="button" id="more" aria-label="More" aria-haspopup="dialog">${icon('more')}<span class="tab-l" aria-hidden="true">More</span>${moreN() ? `<span class="tab-n">${moreN()}</span>` : ''}</button>`;
  $('#more').addEventListener('click', openMore);
}
// round 2: More carries the counts of the sections it holds (AI box), so a phone never hides something waiting
const moreN = () => { const inTabs = new Set(TABS().map(t => t.k)); if (inTabs.has('chat')) inTabs.add('code'); return A.sections().filter(x => !inTabs.has(x.id)).reduce((n, x) => n + (A.counts[x.id]?.n || 0), 0); };
function placeTabPill() {
  const r = cur.r; if (!r) return;
  // Code shares the Chat tab on a phone: Agent and Code are its two halves.
  const key = r.sec.id === 'code' && !$('.tab[data-k="code"]') ? 'chat' : r.sec.id;
  document.querySelectorAll('.tab[data-k]').forEach(a => (a.dataset.k === key ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const tk = $(`.tab[data-k="${key}"]`), tab = tk && !(r.sec.id === 'system' && r.page && r.page.id !== 'health') ? tk : $('#more'), tp = $('.tab-pill');
  if (tk && tab !== tk) tk.removeAttribute('aria-current');
  // a page that lives under More (Settings, People, the AI box) lights More, also on a phone where the pill is hidden
  // (a frame without the More tab threw here on every chat-to-chat hop: null === null lit a More that is not there)
  const more = $('#more'); if (more) { more.toggleAttribute('aria-current', tab === more); if (tab === more) more.setAttribute('aria-current', 'page'); }
  if (!tp || !tab) return;
  if (!tp.dataset.placed) { tp.style.transition = 'none'; requestAnimationFrame(() => requestAnimationFrame(() => { tp.style.transition = ''; })); tp.dataset.placed = 1; }
  tp.style.width = tab.offsetWidth + 'px'; tp.style.transform = `translateX(${tab.offsetLeft}px)`;
}
// round 4: the Automations "2" was missing on some first paints (the board count came 2.5 s after the page). The last counts are
// kept for this tab, so the menu shows them on the first paint and the checks only correct them.
// Badges belong to the signed-in person and their current permissions. A refresh never replaces a focused menu link.
const countScope = me => JSON.stringify([me.id || me.username, me.admin, me.agents, me.caps]);
function restoreCounts(me) {
  A.counts = {};
  try {
    const saved = JSON.parse(sessionStorage.getItem('aq3-counts') || 'null');
    if ((me.id || me.username) && saved?.scope === countScope(me)) {
      for (const [key, c] of Object.entries(saved.values)) if (!['code','chat'].includes(key) && Number.isSafeInteger(c?.n) && c.n > 0) A.counts[key] = c;
    }
  } catch (e) { /* private mode */ }
}
A.setCount = (key, n, hot) => {
  if (!A.me || (!n && !A.counts[key]) || (A.counts[key]?.n === n && A.counts[key]?.hot === hot)) return;
  if (n) A.counts[key] = { n, hot }; else delete A.counts[key];
  try { sessionStorage.setItem('aq3-counts', JSON.stringify({ scope: countScope(A.me), values: A.counts })); } catch (e) { /* private mode */ }
  if (!cur.r) return;
  refreshBadges($('#nav'), $('#tabs'), key, A.counts[key], TABS(), moreN()); A.navState?.();
};
// a section's count is the sum of its pages' (23 Dec 2026): each problem is counted once, on the page that fixes it
A.setPageCount = (sec, page, n) => { A.setCount(sec + '/' + page, n, true); A.setCount(sec, Object.keys(A.counts).filter(k => k.startsWith(sec + '/')).reduce((s, k) => s + A.counts[k].n, 0), true); };

// ---------- the crumb: section / page / what is open; under 1024 px the page name opens its sibling pages ----------
A.crumb = (...extra) => {
  const r = cur.r; if (!r) return;
  // a section that shows one page to this person (a member's System is Usage) is named by that page alone
  const mine = r.sec.pages ? A.sections().find(s => s.id === r.sec.id)?.pages || [] : [];
  const parts = mine.length === 1 && r.page ? [r.page.label] : [r.sec.label];
  if (r.page && r.page.label !== parts[0]) parts.push(r.page.label);
  const all = [...parts, ...extra.filter(Boolean)];
  const links = [r.sec.pages ? A.href(r.sec.id, r.sec.pages[0].id) : A.href(r.sec.id), r.page ? A.href(r.sec.id, r.page.id) : null];
  // 21 Dec 2026 (board parts, header bar): the page name is written once. It was text and a picker side by side
  // ("Agents / AgentsAgents"); now the picker stands in for the page name under 1024 px only.
  const pick = r.sec.pages && A.sections().find(s => s.id === r.sec.id)?.pages.length > 1, pi = parts.length - 1;
  // a detail page (something open under the page): on a phone the bar shows a back arrow and that thing's name only,
  // with no dropdown (21 Dec 2026, "only one dropdown; section dropdowns go away on detail pages")
  const deep = extra.filter(Boolean).length > 0, back = links[1] || links[0];
  $('#crumb').classList.toggle('deep', deep);
  $('#crumb').innerHTML = (deep ? `<a class="icbtn crumb-back" href="${back}" aria-label="Back to ${esc(parts[parts.length - 1])}">${icon('back')}</a>` : '') + all.map((t, i) => {
    const last = i === all.length - 1, pg = pick && i === pi && !!r.page;
    const el = last ? `<span class="cur${pg ? ' pg-text' : ''}">${esc(t)}</span>` : links[i] ? `<a class="up${pg ? ' pg-text' : ''}" href="${links[i]}">${esc(t)}</a>` : `<span class="up">${esc(t)}</span>`;
    const pk = pg ? `<button class="crumb-pick${last ? ' last' : ''}" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(r.page.label)}, other pages of ${esc(r.sec.label)}">${esc(r.page.label)}${icon('down')}</button>` : '';
    return (i ? `<span class="sl${pg ? ' pg-sl' : ''}" aria-hidden="true">/</span>` : '') + el + pk;
  }).join('');
  pageTitle = all[all.length - 1] + ' · ' + NAME; titleWithWaits();
  $('#crumb .crumb-pick')?.addEventListener('click', e => A.popover(e.currentTarget, r.sec.pages.filter(p => A.can(r.sec.id + '/' + p.id)).map(p => ({ label: p.label, on: p.id === r.page.id, href: A.href(r.sec.id, p.id) })), { alignLeft: true }));
};
// a page's own stylesheet, pages/<name>.css, loaded once (each section keeps its look in its own file)
// one promise per sheet: a second caller waits for the same load (it resolved at once while the link was still loading,
// so Chat could paint unstyled, 21 Dec 2026 audit)
// Start only the selected destination's sheet alongside its module. Never paint an unstyled table or grid.
const desktopSheets = { chat: 'chat', 'agents/profiles': 'agents', 'box/overview': 'box', 'system/health': 'system', 'automations/schedules': 'automations' };
const desktopStyle = key => key === 'code/build' ? Promise.all(['chat', 'chat-screen', 'code'].map(name => A.css(name))) : desktopSheets[key] && A.css(desktopSheets[key]);
const cssWait = {};
A.css = name => cssWait[name] ||= new Promise(done => {
  const href = new URL(`./pages/${name}.css`, import.meta.url).href;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.dataset.css = name; l.onload = l.onerror = () => done();
  document.head.append(l);
});
// a page that needs the whole phone screen (the new-agent wizard) hides the tab bar; the next page brings it back
A.noTabs = on => document.documentElement.classList.toggle('no-tabs', !!on);
A.bar = html => { $('#bar-extra').innerHTML = html || ''; A.foldBar?.(); return $('#bar-extra'); };

// ---------- the brand mark fills its dots while a page loads ----------
A.busy = on => {
  document.querySelectorAll('.brand-mark').forEach(b => {
    const dots = [...b.querySelectorAll('circle')];
    if (!on) { b.classList.remove('loading'); dots.forEach(d => d.classList.remove('on')); return; }
    b.classList.add('loading');
    const t0 = performance.now();
    const tick = now => {
      if (!b.classList.contains('loading')) return;
      const n = Math.min(dots.length - 1, Math.round((1 - Math.exp(-(now - t0) / 180)) * dots.length));
      dots.forEach((d, i) => d.classList.toggle('on', i < n));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
};

// ---------- first visit: the loader's dots fill with the real progress (page, fonts, sign-in check, first page) ----------
const loader = (() => {
  const h = document.documentElement, el = $('.ldr');
  if (!h.classList.contains('ld')) { el.remove(); return { reveal() {}, done() {}, step() {} }; }
  $('#ldr-mark').innerHTML = mark();
  const pct = el.querySelector('.ldr-pct'), dots = [...el.querySelectorAll('circle')];
  const t0 = performance.now(), MIN = 800;
  let p = 0, goal = 20, finished = false, end = 0, last = t0;
  document.fonts?.ready.then(() => { goal = Math.max(goal, 35); });
  const creep = setInterval(() => { if (!finished) goal = Math.min(90, goal + (90 - goal) * 0.08); }, 120);
  const step = now => {
    if (!el.isConnected) return;
    const k = 1 - Math.exp(-(now - last) / 120); last = now;
    p = Math.min(p + Math.max(0, (finished ? 100 : goal) - p) * k, (now - t0) / MIN * 100, 100);
    if (finished && p > 99.5 && !end) { p = 100; end = now; }
    const v = Math.round(p), n = Math.round((p / 100) * dots.length);
    dots.forEach((d, i) => d.classList.toggle('on', i < n));
    pct.textContent = v + '%'; el.setAttribute('aria-valuenow', v);
    if (end && now - end > 250) { h.classList.add('ld-out'); clearInterval(creep); setTimeout(() => { h.classList.remove('ld', 'ld-out'); el.remove(); }, 500); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  // the dots run on animation frames, which a hidden or busy tab may hold back; once the page is ready the loader goes
  // within 1.5 s whatever the frames do (21 Dec 2026 audit: the mark with "100%" stayed over the chat)
  const kill = () => { finished = true; clearInterval(creep); h.classList.remove('ld', 'ld-out'); el.remove(); };
  setTimeout(() => { finished = true; setTimeout(kill, 1500); }, 6000);
  return { reveal: kill, done() { if (!finished) setTimeout(kill, 1500); finished = true; }, step(v) { goal = Math.max(goal, v); } };
})();

// ---------- the fade between pages never holds the page change ----------
// the old page is cleared inside a view transition, which waits for a frame; a tab that gets none (in the background, or
// a window the system holds back) kept the old page and never drew the new one (21 Dec 2026 audit: Chat after Channels
// never drew in a background tab). So the old page goes once, from the transition or after 300 ms, whichever is first,
// and a tab hidden mid-change drops the animation. In a visible tab the transition answers in a frame and looks the same.
const SWAP_WAIT = 300;
function swapPage(page, dir, still, onClear) {
  let gone = false;
  const clear = () => { if (gone) return; gone = true; page.innerHTML = ''; if (onClear) onClear(); };
  const h = document.documentElement; h.dataset.vt = dir;
  const vt = document.startViewTransition(clear);
  const skip = () => { try { vt.skipTransition(); } catch (e) { /* already over */ } };
  const off = () => { if (document.visibilityState === 'hidden') skip(); };
  document.addEventListener('visibilitychange', off);
  vt.ready.catch(() => {});
  vt.finished.catch(() => {}).finally(() => { document.removeEventListener('visibilitychange', off); if (still()) delete h.dataset.vt; });
  let t;
  const late = new Promise(ok => { t = setTimeout(ok, SWAP_WAIT); });
  return Promise.race([vt.updateCallbackDone.catch(() => {}), late]).then(() => { clearTimeout(t); if (!gone) { skip(); clear(); } });
}

// ---------- render the current page ----------
const cur = { r: null, leave: null, n: 0 };
// pages with a list on the left and one open thing beside it: Chat and Code's Build, not their "manage" page or a project's own page
const wide = r => (r.sec.id === 'chat' ? r.arg[0] !== 'manage' : r.key === 'code/build' && r.arg[0] !== 'manage' && r.arg[1] !== 'project');
// every visit draws in a page element of its own. Pages listen on the element they are given; on one element kept for good, the
// second visit listened twice and one press acted twice: a switch in Settings changed two agents, Run Again started two runs
// (audit, 25 Dec 2026). What an earlier page still draws after you left it now lands in its own, removed element.
const blankPage = $('#page').cloneNode(false);
const freshPage = old => { const p = blankPage.cloneNode(false); old.replaceWith(p); return p; };
// Only the rights check gates the cold menu. Keep the latest route while the agent list arrives.
// Account and search actions require the frame and its agent list.
let opening = false;
// Chat and Code draw their whole page themselves, once their files are here. A page that is still empty after 240 ms says what is
// coming, so a quick one never does. Code stood white for five seconds on a slow line (2 Jan 2027).
const ownPage = r => r.sec.id === 'chat' || r.key === 'code/build';
const sayWait = (page, r, now) => {
  const say = () => {
    if (cur.r !== r || !page.isConnected || page.firstChild) return;
    page.innerHTML = `<div class="pg-pre" role="status" style="top:0;animation-delay:0s${now ? ';animation:none' : ''}"><div class="pg-pre-in">${preMark(56)}<span class="pg-pre-t">Loading ${esc(r.sec.label)}</span></div></div>`;
  };
  if (now) say(); else setTimeout(say, 240);
};
// The files of Chat, Code, Agents and Flows come by themselves once the first page stands, a few at a time and behind everything
// you ask for. Opening one of them later waits for its data only. Phones and lines that save data read them on the press.
let restRead = false;
function readRest() {
  const line = navigator.connection;
  if (restRead || phone() || line?.saveData || /2g/.test(line?.effectiveType || '')) return;
  restRead = true;
  const rest = [...($('#landing')?.content.children || [])].map(l => l.cloneNode());
  const next = () => {
    const l = rest.shift();
    if (!l) return;
    l.fetchPriority = 'low'; l.onload = l.onerror = next; document.head.append(l);
  };
  const idle = window.requestIdleCallback || (f => setTimeout(f, 300));
  setTimeout(() => idle(() => { for (let i = 0; i < 4; i++) next(); }), 2500);
}
function openMenu() {
  closeSheets(false);
  const r = cur.r = route(), def = r.page || r.sec;
  drawNav(r); placeTabPill(); A.crumb();
  if (A.can(r.key)) {
    $('#page').dataset.destination = def.label;
    desktopStyle(r.key);
    def.mod().catch(() => {});
    $('#page').innerHTML = '';
    if (ownPage(r)) sayWait($('#page'), r);
  }
  else delete $('#page').dataset.destination;
}
async function render() {
  if (!A.me) return;
  if (opening) return openMenu();
  const r = route(), n = ++cur.n, prev = cur.r;
  // round 7 (owner, 21 Dec 2026: pressing a chat replayed the whole page from the bottom): moving from one chat to another
  // keeps the list where it was and does not animate the page; on a phone, opening a chat pushes in from the right and
  // going back slides the other way. Other page changes fade.
  // Code's Build page is laid out as Chat is: from one of its chats to another is the same hop
  const chatHop = !!prev && prev.key === r.key && wide(prev) && wide(r);
  const hopDir = chatHop && phone() ? (!prev.arg[0] && r.arg[0] ? 'fwd' : prev.arg[0] && !r.arg[0] ? 'back' : '') : '';
  A._cxKeep = chatHop && phone() ? $('#page #cx-rows')?.scrollTop ?? null : null;
  // a hop keeps the chat layout on: the old chat's leave leaves cx-on, and the top bar is not cleared, so no frame paints
  // the plain page between two chats (owner, 21 Dec 2026: "a split second of the frame where the UI is different")
  A._chatHop = chatHop;
  closeSheets(false); A.closeDrawer();
  pageLeave();   // keeps how the page you leave looked (snap.js)
  if (cur.leave) { try { cur.leave(); } catch (e) { /* the old page is gone */ } cur.leave = null; }
  cur.r = r; r.alive = () => cur.n === n;
  // Keep the old page at its own width while a destination module loads. Change the
  // column and page in the same frame, never show old content reflowing under a new header.
  const changeColumns = prev && !phone() && wide(prev) !== wide(r);
  if (!changeColumns) drawNav(r);
  placeTabPill();
  A.noTabs(false);
  let page = $('#page');
  const said = !!page.querySelector(':scope > .pg-pre');   // it says already what is coming, and goes on saying it
  // round 11 (owner, 22 Dec 2026: "Why is the margin and padding for both pages different?"): the old page keeps its own
  // layout, top bar and title until the moment it is cleared, so the chat list is never seen inside another page's edges
  const swapNow = () => {
    if (!r.alive()) return;
    page = freshPage(page);
    if (ownPage(r) && !chatHop) sayWait(page, r, said);
    if (changeColumns) drawNav(r);
    document.documentElement.classList.toggle('full', r.sec.id === 'chat' || r.sec.id === 'help' || wide(r));
    if (!chatHop) { A.bar(''); A.crumb(); }
    const undo = A._afterClear; A._afterClear = null; if (undo) undo();
  };
  const def = r.page || r.sec;
  if (A.noAgent && !['code', 'help', 'system'].includes(r.sec.id) && !(r.key === 'agents/profiles' && A.me.canMake)) { swapNow(); page.innerHTML = noAgentHtml(); loader.done(); return; }
  if (!A.can(r.key)) { swapNow(); page.innerHTML = `<div class="card"><div class="empty"><span class="icbox" data-tone="cau">${icon('key')}</span><b>This page is not open to you</b><small>Ask an admin of this aqeelOS for access</small></div></div>`; loader.done(); return; }
  remember(r);
  // On desktop the destination owns the page immediately. During a cold import the previous page's
  // buttons must not stay clickable under the new selection. Leave the phone's push transition intact.
  const early = window.aqDesktop && !chatHop;
  if (early) {
    swapNow(); scrollTo(0, 0);
    page.dataset.destination = def.label;
    pageStart(A, location.hash || '#/', page, def.label);
  }
  let mod;
  try {
    const style = early && desktopStyle(r.key);
    mod = await def.mod();
    if (style) await style;
  } catch (e) {
    if (!r.alive()) return;
    if (!early) swapNow();
    clearWork(); page.innerHTML = failHtml('this page', e); loader.done(); return;
  }
  if (!r.alive()) return;
  const draw = async () => {
    try {
      const leave = await mod.render(A, r, page);
      if (r.alive() && A.messageTarget) { const target = A.messageTarget; A.messageTarget = null; revealMessage(page, r, target); }
      if (typeof leave !== 'function') return;
      // left before it was ready (27 Dec 2026): its timers and listeners stop now. They went on until the app was closed: Help
      // put its Tickets button on every page after a turn of the screen, and unseen pages kept asking the server
      if (r.alive()) cur.leave = leave; else leave(true);
    }
    catch (e) { if (r.alive() && e.status !== 401) { console.error(e); clearWork(); page.innerHTML = failHtml(def.label.toLowerCase(), e); } }
    finally { loader.done(); }
  };
  if (early) return draw().then(readRest);
  const calm = !window.aqDesktop && cur.soft && document.visibilityState === 'visible' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const soft = calm && hopDir && document.startViewTransition;
  // round 13 (owner, 22 Dec 2026: the fade between pages "is kind of buggy"; the line "crosses the sidebar"): the old page
  // faded out to a blank page, then the new one faded in a second time, and the browser's page transition drew over the
  // sidebar. Now the old page holds still until the new one is ready (at most 300 ms), then one 150 ms crossfade. Only the
  // phone's push into and out of a chat keeps its slide. Full-screen pages (chat, help) change layout, so they swap at once.
  const full = p => p && (p.sec.id === 'chat' || p.sec.id === 'help' || wide(p));
  const held = calm && !chatHop && !full(prev) && !full(r) ? holdPage(page) : null;
  cur.soft = true;
  if (soft) { await swapPage(page, hopDir, () => cur.n === n, swapNow); if (!r.alive()) return; }
  else { page.innerHTML = ''; swapNow(); }
  scrollTo(0, 0);
  pageStart(A, location.hash || '#/', page, def.label, held);
  draw().then(readRest);
}
// what you opened last, on this device and forgotten on sign out: the search window starts with it (23 Dec 2026)
function remember(r) {
  const chat = r.sec.id === 'chat', sid = chat && !['new', 'manage'].includes(r.arg[1]) && r.arg[0] !== 'manage' ? r.arg[1] : '';
  if (chat && !sid) return;
  const it = chat ? { a: r.arg[0], sid } : { key: r.key }, same = x => (chat ? x.sid === sid && x.a === it.a : x.key === it.key);
  keep(A).set('last', [it, ...(keep(A).get('last')?.v || []).filter(x => !same(x))].slice(0, 8));
}
const noAgentHtml = () => {
  const make = A.me?.canMake;
  const links = [A.can('code/build') && `<a href="${A.href('code', 'build')}">Open Code</a>`, A.can('system/usage') && `<a href="${A.href('system', 'usage')}">View usage</a>`].filter(Boolean);
  const note = links.length ? `<p class="no-agent-note">${links.join(' · ')}</p>` : '';
  return `<div class="no-agent">${empty('No agent yet', make ? 'Choose a name and model, or ask an admin to share an agent.' : 'Ask an admin to share an agent. This page refreshes automatically.', 'sparkle', null,
    (make ? `<a class="btn btn-dark" href="${A.href('agents', 'profiles', 'new')}">${icon('plus')}<span>Create agent</span></a>` : '') + note)}</div>`;
};
const failHtml = failBox;
A.fail = failHtml;
A.wire = el => { wireSort(el); };
addEventListener('hashchange', render);
A.redraw = render;
document.addEventListener('click', e => {
  if (e.target.closest('[data-reload-page]')) { location.reload(); return; }
  if (e.target.closest('[data-retry]')) { render(); return; }
  const a = e.target.closest('a[href^="#/"]');
  if (a && $('.side.sheet')) closeSheets(false);
});

// 2 Jan: Ctrl Enter reached the composer under Changes. The shell knows which panels take space
// and which cover the page. Watch only the shell and the open headers, never the transcript.
function coverFocus() {
  const layers = '.dialog,.cmd,.cx-scr,.cx-lb,.cn-full,.drawer,.pop', app = $('#app'), tabs = $('#tabs');
  const last = new WeakMap(), from = new WeakMap(), ours = new Set();
  let top, previous;
  const owner = b => b?.closest?.(layers);
  const remember = b => {
    const area = owner(b) || app;
    if (area !== app && !from.has(area)) from.set(area, previous);
    last.set(area, b); previous = b;
  };
  document.addEventListener('focusin', e => remember(e.target));
  const focus = b => { if (b?.isConnected && !b.closest('[inert]')) b.focus({ preventScroll: true }); };
  const view = globalThis.visualViewport;
  function fitDialog() {
    if (!view || !top?.matches('.dialog')) return;
    top.style.setProperty('--dialog-height', view.height + 'px');
    top.style.setProperty('--dialog-top', view.offsetTop + 'px');
  }
  view?.addEventListener('resize', () => { fitDialog(); showField(); });
  // The keyboard takes part of the dialog: the field being typed in stays above the buttons.
  function showField() {
    const field = document.activeElement;
    if (top?.matches('.dialog') && top.contains(field) && field.matches('input,textarea,select')) field.scrollIntoView({ block: 'nearest' });
  }
  view?.addEventListener('scroll', fitDialog);
  const change = new MutationObserver(sync), heads = new MutationObserver(sync);
  function sync() {
    const stack = [...document.body.children].filter(el => el.matches(layers) && !el.hidden);
    const cover = el => el.matches('.cx-scr') ? !focused && !el.matches('.leaving') && (innerWidth < 1024 || el.matches('.cn-pfull,.is-big'))
      : el.matches('.drawer') ? root.classList.contains('drawer-open') && innerWidth < 1280 : !el.matches('.pop:not(.as-sheet)');
    placeNotice();
    const before = top;
    top = stack.findLast(cover);
    if (top !== before) fitDialog();
    const sideOpen = side.classList.contains('sheet') || root.classList.contains('menu-over');
    // Beside a side panel the menu stays in reach, and in Chat its list too: only what the panel lies over is blocked. On a phone it is the whole screen
    const beside = top?.matches('.cx-scr') && innerWidth > 640 && [$('.main'), ...(top.matches('.cn-panel,.is-big') ? [work] : [])];
    const blocked = new Set(top ? [...(beside || [app]), tabs, ...stack.slice(0, stack.indexOf(top))] : sideOpen ? [$('.main'), work, tabs] : []);
    for (const el of ours) if (!blocked.has(el)) { el.inert = false; ours.delete(el); }
    for (const el of blocked) if (!el.inert) { el.inert = true; ours.add(el); }
    heads.disconnect();
    for (const el of stack) if (el.matches('.cx-scr')) {
      heads.observe(el, { attributes: true, attributeFilter: ['class'] });
      const head = el.querySelector('.cx-scr-h'); if (head) heads.observe(head, { childList: true });
      if (el === top && !beside) { el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); }
      else { el.removeAttribute('role'); el.removeAttribute('aria-modal'); }
    }
    if (app.hidden) { previous = null; last.delete(app); return; }
    const active = document.activeElement;
    if (before && before !== top && (!before.isConnected || !cover(before)) && (active === document.body || before.contains(active) || active.closest('[inert]'))) {
      const back = from.get(before); from.delete(before);
      focus(back?.isConnected ? back : back?.matches('[data-b=panel]') ? [...app.querySelectorAll('[data-b=panel]')].find(b => b.offsetWidth) : last.get(top || app));
      if (!top && document.activeElement === document.body) focus(app.querySelector('.cx-comp textarea') || $('#page'));
    }
    if (top && !from.has(top)) from.set(top, previous);
    const free = beside && app.contains(document.activeElement) && !document.activeElement.closest('[inert]');
    if (top && !free && !top.contains(document.activeElement) && !document.activeElement.closest('.pop:not([inert]),#toasts')) {
      focus(last.get(top));
      if (!top.contains(document.activeElement)) focus(top.querySelector('.cx-scr-h [aria-selected=true], [data-p=x], [data-s=close], [autofocus]') || top.querySelector('button:enabled, a[href], input:enabled') || top);
    } else if (!top && sideOpen && !side.contains(document.activeElement) && !document.activeElement.closest('.pop')) focus(menuButton.offsetWidth ? menuButton : side.querySelector('button:not(.brand,.fold-menu)'));
    if (top !== before) showField();
  }
  change.observe(document.body, { childList: true });
  for (const el of [root, side]) change.observe(el, { attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', sync);
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.key !== 'Escape' || !top?.matches('.cx-scr') || $('.pop:not([inert])')) return;
    e.preventDefault(); e.stopPropagation(); top.querySelector('[data-p=x], [data-s=close]')?.click();
  });
}
coverFocus();

// ---------- the side panel: beside the page on wide screens, over it on narrow ones, a sheet from the bottom on phones ----------
let drawer = null;
A.drawer = ({ title, sub = '', body = '', foot = '', onClose, label }) => {
  closeSheets(false);
  if (!drawer) {
    const el = document.createElement('aside');
    el.className = 'drawer'; el.setAttribute('role', 'dialog'); el.tabIndex = -1;
    el.innerHTML = `<div class="drawer-head"><div><h3></h3><p></p></div><button class="icbtn" type="button" data-close aria-label="Close">${icon('x')}</button></div><div class="drawer-body"></div><div class="drawer-foot"></div>`;
    el.addEventListener('click', e => { if (e.target.closest('[data-close]')) A.closeDrawer(); });
    const scrim = document.createElement('div'); scrim.className = 'scrim for-drawer'; scrim.addEventListener('click', () => A.closeDrawer());
    document.body.append(scrim, el);
    drawer = { el, scrim };
  }
  const { el } = drawer;
  drawer.onClose = onClose;
  el.setAttribute('aria-label', label || String(title).replace(/<[^>]+>/g, ''));
  el.querySelector('h3').innerHTML = title; el.querySelector('.drawer-head p').innerHTML = sub; el.querySelector('.drawer-head p').hidden = !sub;
  el.querySelector('.drawer-body').innerHTML = body;
  wireSort(el);
  // round 3: an empty foot hides by CSS (:empty), so buttons a page adds after loading still show
  el.querySelector('.drawer-foot').innerHTML = foot; el.querySelector('.drawer-foot').hidden = false;
  el.querySelector('.drawer-body').scrollTop = 0;
  document.documentElement.classList.add('drawer-open');
  if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
  return el;
};
A.closeDrawer = () => {
  if (!drawer || !document.documentElement.classList.contains('drawer-open')) return;
  document.documentElement.classList.remove('drawer-open');
  const f = drawer.onClose; drawer.onClose = null; f && f();
};

// ---------- a yes-or-no question before something that cannot be undone; one-line and form prompts ----------
A.confirm = ({ title, refreshTitle, body = '', list = [], yes = 'Delete', no = 'Cancel', danger = true }) => new Promise(done => {
  const scrim = document.createElement('div'); scrim.className = 'scrim top';
  const box = document.createElement('div'); box.className = 'dialog'; box.setAttribute('role', 'alertdialog'); box.setAttribute('aria-label', title);
  box.innerHTML = `<h3>${esc(title)}</h3>${body ? `<p>${esc(body)}</p>` : ''}${list.length ? `<ul class="dialog-list">${list.map(([ic, t]) => `<li>${icon(ic)}<span>${esc(t)}</span></li>`).join('')}</ul>` : ''}<div class="dialog-acts"><button class="btn" type="button" data-no>${esc(no)}</button><button class="btn ${danger ? 'btn-danger' : 'btn-dark'}" type="button" data-yes>${esc(yes)}</button></div>`;
  const update = () => {
    const next = refreshTitle();
    if (next === title) return true;
    if (!next) return end(true);
    box.setAttribute('aria-label', next); box.querySelector('h3').textContent = title = next;
    box.querySelector('[data-no]').focus({ preventScroll: true });
  };
  const timer = refreshTitle && setInterval(update, 300);
  const end = v => { clearInterval(timer); scrim.remove(); box.remove(); removeEventListener('keydown', key, true); done(v); };
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); end(false); } };
  addEventListener('keydown', key, true);
  scrim.addEventListener('click', () => end(false));
  box.addEventListener('click', e => { if (e.target.closest('[data-yes]') && (!refreshTitle || update())) end(true); else if (e.target.closest('[data-no]')) end(false); });
  document.body.append(scrim, box); box.querySelector('[data-no]').focus({ preventScroll: true }); // a long list stays at its start
});
// fields: [{ name, label, value, type: 'text'|'textarea'|'select'|'password'|'number', options: [[v, l]], required, hint }]
A.form = ({ title, sub = '', fields, yes = 'Save', no = 'Cancel', wide }) => new Promise(done => {
  const scrim = document.createElement('div'); scrim.className = 'scrim top';
  const box = document.createElement('form'); box.className = 'dialog' + (wide ? ' wide' : ''); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', title); box.noValidate = false;
  const f = x => {
    const id = 'f-' + x.name, req = x.required ? ' required' : '', v = esc(x.value ?? '');
    const ctl = x.type === 'textarea' ? `<textarea class="input" id="${id}" name="${x.name}" rows="${x.rows || 5}"${req} placeholder="${esc(x.placeholder || '')}">${v}</textarea>`
      : x.type === 'select' ? `<select class="input" id="${id}" name="${x.name}"${req}>${x.options.map(([ov, ol]) => `<option value="${esc(ov)}"${String(ov) === String(x.value ?? '') ? ' selected' : ''}>${esc(ol)}</option>`).join('')}</select>`
        : `<input class="input" id="${id}" name="${x.name}" type="${x.type || 'text'}" value="${v}"${req} autocomplete="off" placeholder="${esc(x.placeholder || '')}">`;
    return `<label class="field" for="${id}"><span>${esc(x.label)}</span>${ctl}${x.hint ? `<small class="card-note">${esc(x.hint)}</small>` : ''}</label>`;
  };
  box.innerHTML = `<h3>${esc(title)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}<div class="form">${fields.map(f).join('')}</div><p class="signin-err" role="alert"></p><div class="dialog-acts"><button class="btn" type="button" data-no>${esc(no)}</button><button class="btn btn-dark" type="submit">${esc(yes)}</button></div>`;
  const end = v => { scrim.remove(); box.remove(); removeEventListener('keydown', key, true); done(v); };
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); end(null); } };
  addEventListener('keydown', key, true);
  scrim.addEventListener('click', () => end(null));
  box.addEventListener('click', e => { if (e.target.closest('[data-no]')) end(null); });
  box.addEventListener('submit', e => { e.preventDefault(); end(Object.fromEntries(new FormData(box))); });
  document.body.append(scrim, box); box.querySelector('.input')?.focus();
});
A.prompt = ({ title, label = '', value = '', yes = 'Save', no = 'Cancel' }) => A.form({ title, fields: [{ name: 'v', label, value, required: true }], yes, no }).then(v => (v ? v.v.trim() || null : null));

// ---------- menus: attached to their button, a sheet from the bottom on a phone ----------
const phone = () => matchMedia('(max-width: 640px)').matches;
A.phone = phone;
let openPop = null;
function closeSheets(focus = true) {
  if (openPop) { openPop.release?.(); openPop.el.remove(); openPop.scrim?.remove(); openPop.btn?.setAttribute('aria-expanded', 'false'); if (focus) openPop.btn?.focus({ preventScroll: true }); openPop = null; }
  const side = $('.side'); if (side.classList.contains('sheet')) { side.classList.remove('sheet'); $('.scrim.for-side')?.remove(); }
}
function popover(btn, items, o = {}) {
  closeSheets();
  const el = document.createElement('div');
  el.className = 'pop' + (o.cls ? ' ' + o.cls : ''); el.setAttribute('role', o.role || 'menu');
  // an item: icon or av, label (and a second line, it.two), then on the right a note, a key (it.kbd), a check when on
  // (o.checks) or a chevron for a submenu (it.sub). o.search puts a filter box on top. it.html is a part drawn by the caller, not a choice.
  const tail = it => `${it.note ? `<small>${esc(it.note)}</small>` : ''}${it.kbd ? `<kbd>${esc(it.kbd)}</kbd>` : ''}${it.on ? icon('check', 'pop-check') : ''}${it.sub ? icon('right', 'pop-chev') : ''}`;
  const lab = it => it.two ? `<span class="two"><span>${esc(it.label)}</span><small>${esc(it.two)}</small></span>` : `<span>${esc(it.label)}</span>`;
  el.innerHTML = (o.search ? `<label class="search pop-search">${icon('search')}<input type="search" placeholder="${esc(o.search === true ? 'Filter' : o.search)}" aria-label="${esc(o.search === true ? 'Filter' : o.search)}" autocomplete="off"></label>` : '') + items.map((it, i) => it === '-' ? '<div class="pop-sep"></div>' : it.html ? it.html : it.head ? `<div class="cmd-group">${esc(it.head)}</div>` : it.href
    ? `<a class="pop-item${it.two ? ' tall' : ''}" role="menuitem" href="${esc(it.href)}"${it.on ? ' aria-selected="true"' : ''}${it.blank ? ' target="_blank" rel="noopener"' : ''}>${it.icon ? icon(it.icon) : ''}${it.av || ''}${lab(it)}${tail(it)}</a>`
    : `<button class="pop-item${it.danger ? ' neg' : ''}${it.two ? ' tall' : ''}" type="button" role="${o.role === 'listbox' ? 'option' : 'menuitem'}" data-i="${i}"${it.on ? ' aria-selected="true"' : ''}${it.disabled ? ' disabled' : ''}>${it.icon ? icon(it.icon) : ''}${it.av || ''}${lab(it)}${tail(it)}</button>`).join('');
  if (phone() && o.title && items[0]?.head !== o.title) el.insertAdjacentHTML('afterbegin', `<div class="cmd-group sheet-t">${esc(o.title)}</div>`);
  document.body.append(el);
  if (o.search) {
    const f = el.querySelector('.pop-search input');
    f.addEventListener('input', () => { const q = f.value.trim().toLowerCase(); el.querySelectorAll('.pop-item').forEach(b => { b.hidden = !!q && !b.textContent.toLowerCase().includes(q); }); });
    f.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.querySelector('.pop-item:not([hidden],:disabled)')?.click(); } });
  }
  let scrim = null;
  if (phone()) { el.classList.add('as-sheet'); scrim = document.createElement('div'); scrim.className = 'scrim'; document.body.insertBefore(scrim, el); scrim.addEventListener('click', () => closeSheets()); }
  else {
    const r = btn.getBoundingClientRect(), w = Math.max(r.width, el.offsetWidth);
    el.style.width = w + 'px';
    el.style.left = Math.min(Math.max(8, o.alignLeft ? r.left : r.right - w), innerWidth - w - 8) + 'px';
    const below = r.bottom + 4, h = el.offsetHeight;
    el.style.top = (below + h > innerHeight - 8 ? Math.max(8, r.top - h - 4) : below) + 'px';
    if (o.beside && r.right + 8 + w <= innerWidth - 8) {
      el.style.left = r.right + 8 + 'px';
      el.style.top = Math.max(8, Math.min(r.top, innerHeight - h - 8)) + 'px';
    }
  }
  btn.setAttribute('aria-expanded', 'true');
  openPop = { el, scrim, btn, release: menuKeys(el) };
  el.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { const it = items[+b.dataset.i]; closeSheets(); it.run && it.run(); } else if (e.target.closest('a')) closeSheets(false); });
  if (o.search && !phone()) el.querySelector('.pop-search input').focus();
  else (el.querySelector('[aria-selected="true"]:not(:disabled)') || el.querySelector('.pop-item:not(:disabled)'))?.focus({ preventScroll: true });
  return el;
}
// the small i after a headline opens how the page works: a short text at the button, a sheet on a phone
document.addEventListener('click', e => {
  const b = e.target.closest?.('.how'); if (!b) return;
  if (openPop && openPop.btn === b) { closeSheets(); return; }
  const el = popover(b, [{ html: `<p class="pop-how" tabindex="-1">${esc(b.dataset.how)}</p>` }], { role: 'dialog', cls: 'pop-text', title: 'How this page works', alignLeft: true });
  el.setAttribute('aria-label', 'How this page works'); el.querySelector('.pop-how').focus({ preventScroll: true });
});
A.popover = (btn, items, o) => { if (openPop && openPop.btn === btn && !(o && o.again)) { closeSheets(); return; } return popover(btn, items, o); };

// round 10 (21 Dec 2026, house rule: no native <select>): every <select> a page draws is shown as the app's own picker, a
// button that opens the menu (a sheet on a phone). The select stays, hidden, so forms, values and change events work as
// before; setting its value from code updates the button too.
const VALUE = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
function asPicker(sel) {
  if (sel.dataset.pk || sel.multiple) return; sel.dataset.pk = '1';
  const b = document.createElement('button'); b.type = 'button'; b.className = (sel.className || 'input') + ' pk-btn';
  const name = sel.getAttribute('aria-label') || sel.closest('label')?.querySelector(':scope > span')?.textContent || '';
  if (name) b.setAttribute('aria-label', name);
  b.setAttribute('aria-haspopup', 'listbox');
  const draw = () => { b.innerHTML = `<span>${esc(sel.selectedOptions[0]?.textContent || '')}</span>${icon('down', 'chev')}`; b.disabled = sel.disabled; };
  Object.defineProperty(sel, 'value', { configurable: true, get() { return VALUE.get.call(this); }, set(v) { VALUE.set.call(this, v); draw(); } });
  sel.addEventListener('change', draw);
  b.addEventListener('click', e => { e.preventDefault(); A.popover(b, [...sel.options].filter(o => !o.hidden).map(o => ({ label: o.textContent, on: o.selected, run: () => {
    if (sel.value === o.value) return; VALUE.set.call(sel, o.value); draw();
    sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true }));
  } })), { role: 'listbox', title: name, alignLeft: true }); });
  sel.hidden = true; sel.after(b); draw();
}
const pickAll = root => (root.matches?.('select') ? [root] : [...(root.querySelectorAll?.('select') || [])]).forEach(asPicker);
new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(n => n.nodeType === 1 && pickAll(n)))).observe(document.documentElement, { childList: true, subtree: true });
function openMenuSheet() {
  closeSheets();
  const side = $('.side'), scrim = document.createElement('div');
  scrim.className = 'scrim for-side'; scrim.addEventListener('click', () => closeSheets());
  document.body.append(scrim); side.classList.add('sheet');
}
document.addEventListener('pointerdown', e => { if (openPop && !openPop.el.contains(e.target) && !openPop.btn.contains(e.target) && !openPop.scrim) closeSheets(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (openPop || cmd || side.classList.contains('sheet')) { closeSheets(); closeCmd(); } else if (root.classList.contains('chats-over')) { chatsButton.focus({ preventScroll: true }); endPeek(); } else if (root.classList.contains('menu-over')) toggleMenu(); else A.closeDrawer(); } });

// More on the phone tab bar: every page, grouped like the menu, 44 px rows (board parts, phone)
const PAGE_IC = { profiles: 'users', memory: 'journal', files: 'folder', schedules: 'calendar', webhooks: 'link', selfruns: 'refresh', flows: 'bolt', kanban: 'today', channels: 'forward', kirimdev: 'phone', skills: 'sparkle', logins: 'key', mcp: 'link', plugins: 'archive', achievements: 'star', overview: 'server', running: 'users', updates: 'refresh', backups: 'archive', maintenance: 'settings', access: 'lock', console: 'terminal', people: 'applicants', usage: 'pulse', health: 'pulse', activity: 'journal', teams: 'users', logs: 'doc', keys: 'key', settings: 'settings' };
A.pageIcon = (sec, page) => PAGE_IC[page] || ALL_SECS.find(s => s.id === sec)?.ic || 'doc';
// round 7 (board "R7 Phone Menu"): More is the one way into the menu on a phone; the menu button left the top bar. The sheet
// lists the sections; the one you are in is open with your page ticked, and tapping another opens its pages in place
// (it went straight to the first page before). One section is open at a time. Your account is the last row.
function openMore() {
  const btn = $('#more');
  if (openPop && openPop.btn === btn) { closeSheets(); return; }
  closeSheets();
  const r = cur_r(), el = document.createElement('div');
  el.className = 'pop as-sheet more-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Menu');
  const cnt = k => A.counts[k]?.n ? `<span class="ms-n">${A.counts[k].n}</span>` : '';
  const row = (href, ic, label, n, on) => `<a class="pop-item ms-row" href="${href}"${on ? ' aria-current="page"' : ''}>${icon(ic)}<span>${esc(label)}</span>${n}${on ? icon('check', 'pop-check') : ''}</a>`;
  // the search field stays on top, the pages scroll under it (board "The More Sheet", 23 Dec 2026: Search scrolled away)
  let html = '';
  for (const s of A.sections()) {
    const here = !!(r && r.sec.id === s.id);
    if (!s.pages || s.pages.length === 1) { html += row(s.pages ? A.href(s.id, s.pages[0].id) : A.href(s.id), s.ic, s.pages ? s.pages[0].label : s.label, cnt(s.id), here); continue; }
    const subs = s.pages.map(pg => row(A.href(s.id, pg.id), A.pageIcon(s.id, pg.id), pg.label, cnt(s.id + '/' + pg.id), !!(r && r.key === s.id + '/' + pg.id))).join('');
    html += `<div class="ms-sec${here ? ' open' : ''}" data-s="${s.id}"><button class="pop-item ms-row ms-head" type="button" aria-expanded="${here}">${icon(s.ic)}<span>${esc(s.label)}</span>${cnt(s.id)}${icon('down', 'ms-chev')}</button><div class="ms-pages"><div class="ms-in">${subs}</div></div></div>`;
  }
  html += `<div class="pop-sep"></div>${row('#/help', 'note', 'Help', '', !!(r && r.sec.id === 'help'))}`;
  if (A.install) html += `<button class="pop-item ms-row" type="button" data-act="install">${icon('plus')}<span>Add to Home Screen</span></button>`;
  html += `<button class="pop-item ms-row ms-me" type="button" data-act="account"${framed ? '' : ' disabled'}>${$('#me-av')?.outerHTML.replace(' id="me-av"', '') || ''}<span>${esc($('#me-name')?.textContent || 'Your account')}</span>${icon('more', 'pop-chev')}</button>`;
  el.innerHTML = `<button class="search ms-find" type="button" data-act="search"${framed ? '' : ' disabled'}>${icon('search')}<span>Search</span></button><div class="ms-scroll">${html}</div>`;
  const scrim = document.createElement('div'); scrim.className = 'scrim'; scrim.addEventListener('click', () => closeSheets());
  document.body.append(scrim, el);
  btn.setAttribute('aria-expanded', 'true');
  openPop = { el, scrim, btn, release: menuKeys(el) };
  el.addEventListener('click', e => {
    const head = e.target.closest('.ms-head');
    if (head) {
      const sec = head.parentElement, open = !sec.classList.contains('open');
      el.querySelectorAll('.ms-sec.open').forEach(x => { x.classList.remove('open'); x.querySelector('.ms-head').setAttribute('aria-expanded', 'false'); });
      sec.classList.toggle('open', open); head.setAttribute('aria-expanded', String(open));
      if (open && window.aqDesktop) sec.scrollIntoView({ block: 'nearest' });
      else if (open) setTimeout(() => sec.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 240);
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'search') { closeSheets(false); openCmd(); }
    else if (act === 'install') { closeSheets(false); A.install && A.install(); }
    else if (act === 'account') { closeSheets(false); setTimeout(() => $('#account').click()); }
    else if (e.target.closest('a')) closeSheets(false);
  });
  (el.querySelector('[aria-current="page"]') || el.querySelector('.pop-item'))?.focus({ preventScroll: true });
  requestAnimationFrame(() => el.querySelector('.ms-sec.open')?.scrollIntoView({ block: 'nearest' }));
}
const cur_r = () => cur.r;
$('#menu-btn').addEventListener('click', openMenuSheet);

// keys: Ctrl K search, Ctrl B folds the menu to a rail, Ctrl 1 to 9 opens a section, Ctrl / lists them (board Search and Commands)
const SHORTCUTS = [['Search and commands', 'Ctrl K'], ['Fold the menu', 'Ctrl B'], ['Fold chats', 'Ctrl Alt B'], ['Focus', 'Ctrl Shift .'], ['Open a section', 'Ctrl 1 to 9'], ['Send', 'Enter'], ['New line', 'Shift Enter'], ['Close or stop', 'Esc'], ['Slash commands', '/'], ['This list', 'Ctrl /']];
// what only works in Code, listed below the rest while you are there
const CODE_KEYS = [['New chat', 'Alt N'], ['Send and new', 'Ctrl Shift Enter'], ['Go to the message box', 'Ctrl L'], ['Name a file', '@'], ['Earlier messages', 'Up Down'], ['Go to the next decision', 'Alt J'], ['Usage of this chat', 'Alt U'], ['Open a tab of the side panel', 'Alt 1 to 5'], ['Search in the files', 'Ctrl Shift F'], ['Show or hide the terminal', 'Ctrl `'], ['Save the open file', 'Ctrl S'], ['Find in the open file', 'Ctrl F'], ['Go to a line', 'Ctrl G']];
A.shortcuts = () => {
  const row = ([l, k]) => `<div><span>${esc(l)}</span><kbd>${esc(keyNames(k))}</kbd></div>`;
  const scrim = document.createElement('div'); scrim.className = 'scrim top';
  const box = document.createElement('div'); box.className = 'dialog'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Keyboard shortcuts');
  box.innerHTML = `<div class="dialog-top"><h3>Keyboard shortcuts</h3><button class="icbtn" type="button" data-no aria-label="Close">${icon('x')}</button></div><div class="keylist">${SHORTCUTS.map(row).join('')}${cur.r?.key === 'code/build' ? `<h4>In Code</h4>${CODE_KEYS.map(row).join('')}` : ''}</div>`;
  const end = () => { scrim.remove(); box.remove(); removeEventListener('keydown', key, true); };
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); end(); } };
  addEventListener('keydown', key, true); scrim.addEventListener('click', end);
  box.addEventListener('click', e => { if (e.target.closest('[data-no]')) end(); });
  document.body.append(scrim, box); box.querySelector('[data-no]').focus();
};
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || !A.me) return;
  if (!phone() && e.altKey && e.code === 'KeyB') { e.preventDefault(); if (focused) toggleFocus(false); toggleChats(); return; }
  if (e.altKey) return;
  if (e.key === '/') { e.preventDefault(); A.shortcuts(); }
  else if (!phone() && e.code === 'Period' && e.shiftKey) { e.preventDefault(); toggleFocus(); }
  else if (!phone() && e.key.toLowerCase() === 'b' && !e.shiftKey) { e.preventDefault(); if (focused) toggleFocus(false); toggleMenu(); }
  else if (/^[1-9]$/.test(e.key)) { const s = A.sections()[+e.key - 1]; if (s) { e.preventDefault(); A.go(s.pages ? A.href(s.id, s.pages[0].id) : A.href(s.id)); } }
});

// the workspace row: the other Elkiya apps and the old front end
$('#brand').addEventListener('click', e => A.popover(e.currentTarget, [
  { head: 'Apps' }, { label: 'aqeelOS', icon: 'check', on: true, run: () => A.go('#/chat') },
  { label: 'Open the classic aqeelOS', icon: 'external', href: '/old' + location.hash },
], { alignLeft: true, checks: true, title: 'Apps' }));

// ---------- search window (Ctrl K): one search for pages, agents, chats, tasks, schedules, people, settings and commands ----------
// Before you type it lists what needs you, what you opened last, this page's own buttons and the commands. The places it looks
// in, and who may find what, are in pages/chat-search.js. What stops or signs out (Restart agents) always stands last and is
// never chosen for you, so Enter alone cannot start it (boards "Search" and "One Search", 23 Dec 2026).
// Match rendered messages only. Keep the query out of URLs, saved history and chat drafts.
// If the message has been removed or falls outside the loaded window, leave the chat open.
let signingOut = false;
function revealMessage(page, r, { viewer, href, q, index }) {
  if (viewer !== A.me || location.hash !== href) return;
  if (r.around && Number.isInteger(index)) return r.around(index);
  const words = (q.toLowerCase().match(/"[^"]+"|[^"\s]+/g) || []).map(w => w.replace(/^"|"$/g, ''));
  const observer = new MutationObserver(look), timer = setTimeout(stop, 6000);
  let found;
  function stop() { clearTimeout(timer); observer.disconnect(); }
  function look() {
    if (!r.alive() || viewer !== A.me || found && document.activeElement !== found && document.activeElement !== document.body) return stop();
    if (found?.isConnected) return;
    const rows = [...page.querySelectorAll('.cx-host .cx-u, .cx-host .cx-a')];
    const hit = el => words.every(w => el.textContent.toLowerCase().replace(/\s+/g, ' ').includes(w));
    const row = rows.find(el => Number(el.dataset.u ?? el.dataset.ai) === index && hit(el)) || rows.reverse().find(hit);
    if (!row) return;
    found = row;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!r.alive() || viewer !== A.me || !row.isConnected || row.closest('[inert]')) return;
      row.tabIndex = -1; row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'center' }); row.classList.add('message-found');
      setTimeout(() => row.classList.remove('message-found'), 4000);
    }));
  }
  observer.observe(page, { subtree: true, childList: true }); look();
}
let cmd = null;
function closeCmd() { if (cmd) { cmd.cancel?.(); cmd.box.remove(); cmd.scrim.remove(); cmd.opener?.focus({ preventScroll: true }); cmd = null; } }
A.searchSources = []; // pages may add more: fn(q) => Promise<[{ g, label, ic, run }]>
A.commands = []; // pages may add commands shown before you type: { label, ic, run } (Chat adds Use my browser)
function openCmd(initial) {
  if (!A.me || !framed || signingOut) return;
  closeSheets(); closeCmd();
  const ph = phone(), scrim = document.createElement('div'); scrim.className = 'scrim'; scrim.addEventListener('click', closeCmd);
  const box = document.createElement('div'); box.className = 'cmd'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Search');
  box.innerHTML = `${icon('search', 'lead')}<input type="text" maxlength="160" placeholder="${ph ? 'Search aqeelOS' : 'Search pages, chats, projects and more'}" aria-label="Search" role="combobox" aria-controls="cmd-results" aria-autocomplete="list" aria-expanded="true" autocomplete="off"><kbd class="cmd-esc">Esc</kbd><button class="cmd-cancel" type="button">Cancel</button><div class="cmd-list" id="cmd-results" role="listbox" aria-label="Search results"></div><div class="cmd-foot" aria-hidden="true"><span><kbd>Up Down</kbd> to move</span><span><kbd>Enter</kbd> to open</span><span><kbd>Esc</kbd> to close</span></div>`;
  document.body.append(scrim, box);
  const me = cmd = { box, scrim, opener: document.activeElement }, input = box.querySelector('input'), list = box.querySelector('.cmd-list');
  box.querySelector('.cmd-cancel').addEventListener('click', closeCmd);
  const adm = A.isAdmin(), dark = document.documentElement.classList.contains('dark');
  // last: it stops something for everyone or signs you out, so it is never the chosen row, and stands under every other result
  const COMMANDS = [
    { g: 'Commands', label: 'New chat', ic: 'plus', kbd: '', run: () => A.go(A.href('chat', A.curAgent ? A.curAgent() : A.agents[0], 'new')) },
    ...(adm ? [{ g: 'Commands', label: 'Restart agents', ic: 'refresh', last: 1, run: restartAll }] : []),
    { g: 'Commands', label: dark ? 'Switch to light' : 'Switch to dark', ic: 'star', run: () => A.setTheme && A.setTheme(!dark) },
    ...(adm ? [{ g: 'Commands', label: 'Check for updates', ic: 'refresh', run: () => A.go('#/box/updates') }] : []),
    ...(A.can('models') ? [{ g: 'Commands', label: 'Switch model', ic: 'cpu', run: () => A.go('#/models') }] : []),
    { g: 'Commands', label: 'Your profile', ic: 'applicants', run: () => A.openProfile && A.openProfile() },
    // a phone has no keyboard shortcuts to show
    ...(A.phone() ? [] : [{ g: 'Commands', label: 'Keyboard shortcuts', ic: 'key', kbd: keyNames('Ctrl /'), run: () => A.shortcuts() }, { g: 'Commands', label: focused ? 'Exit Focus' : 'Focus', ic: 'panel', kbd: keyNames('Ctrl Shift .'), run: () => toggleFocus() }]),
    ...A.commands.map(c => ({ g: 'Commands', ...c })),
    ...(A.install ? [{ g: 'Commands', label: 'Add aqeelOS to this device', ic: 'plus', run: () => A.install() }] : []),
    { g: 'Commands', label: 'Sign out', ic: 'logout', last: 1, run: signOut },
    { g: 'Commands', label: 'Sign out everywhere', ic: 'lock', last: 1, run: signOutAll },
  ];
  const base = [
    ...A.sections().flatMap(s => s.pages && s.pages.length ? s.pages.map(p => ({ g: 'Pages', label: p.label === s.label ? p.label : `${s.label}, ${p.label}`, ic: A.pageIcon(s.id, p.id), run: () => A.go(A.href(s.id, p.id)) })) : [{ g: 'Pages', label: s.label, ic: s.ic, run: () => A.go(A.href(s.id)) }]),
    { g: 'Pages', label: 'Help', ic: 'note', run: () => A.go('#/help') },
    // a person the agent is only shared with talks to it; its settings page is not theirs to open
    ...A.agents.map(a => ({ g: 'Agents', label: A.agentName(a), av: A.av(a, 18), run: () => A.go(A.can('agents/profiles') && A.mayEdit(a) ? A.href('agents', 'profiles', a) : A.href('chat', a, 'new')) })),
    ...COMMANDS.filter(c => !c.last),
    ...A.agents.map(a => ({ g: 'Actions', label: `New chat with ${A.agentName(a)}`, ic: 'plus', run: () => A.go(A.href('chat', a, 'new')) })),
  ];
  // this page's own buttons, from its bar: the same button is pressed, wherever the bar put it
  const bar = [...document.querySelectorAll('#bar-extra > button, #bar-extra > a')].filter(b => !b.disabled && !b.matches('[aria-haspopup], .search')).map(b => ({ g: 'On this page', label: (b.getAttribute('aria-label') || b.title || b.textContent || '').trim().replace(/\s+/g, ' '), av: b.querySelector('.ic')?.outerHTML || icon('right'), run: () => b.click() })).filter(b => b.label && !COMMANDS.some(c => c.label.toLowerCase() === b.label.toLowerCase()));
  let S = null, start = { needs: [], opened: [] }, notes = [], places = [], extra = [], failed = false, waiting = 0, tk = 0, shown = [], act = null, moved = false;
  const idOf = x => x.g + '|' + x.label + '|' + (x.href || '') + '|' + (x.index ?? x.snippet ?? '');
  const markQ = (t, q) => (S && q ? S.mark(t, q) : esc(t));
  const line = (x, q) => (x.sub != null
    ? `${x.lead || ''}<span class="two"><span>${markQ(x.label, q)}</span>${x.sub ? `<small>${markQ(x.sub, q)}</small>` : ''}${x.snippet ? `<small class="cmd-snippet" data-raw>${markQ(x.snippet, q)}</small>` : ''}</span>${x.end || ''}${x.date ? `<small class="num">${esc(x.date)}</small>` : ''}`
    : `${x.av || icon(x.ic || 'doc')}<span class="cmd-l">${markQ(x.label, q)}</span>${x.note ? `<small>${esc(x.note)}</small>` : ''}`);
  const draw = () => {
    if (cmd !== me) return;
    const back = list.contains(document.activeElement), previous = moved ? shown.findIndex(x => idOf(x) === act) : -1;
    const raw = input.value.trim(), q = raw.toLowerCase(), has = x => q.split(/\s+/).every(w => x.label.toLowerCase().includes(w));
    shown = (q ? [...base.filter(has), ...places, ...extra, ...COMMANDS.filter(c => c.last && has(c))] : [...start.needs, ...start.opened, ...bar, ...COMMANDS]).slice(0, 70);
    // Enter opens the first row until you move with the arrows, and never a "last" one by itself
    let at = moved ? shown.findIndex(x => idOf(x) === act) : -1;
    if (at < 0 && previous >= 0 && !shown[previous]?.last && shown[previous]) at = previous;
    if (at < 0) at = shown.findIndex(x => !x.last);
    act = at < 0 ? null : idOf(shown[at]);
    let g = '';
    const warnings = notes.map(note => `<p class="cmd-warn" role="status">${esc(note)}</p>`).join('');
    const busy = q && waiting > 0 ? '<p class="cmd-busy" role="status">Searching</p>' : q && failed ? '<p class="cmd-busy">Some places did not answer, so a result may be missing</p>' : '';
    list.innerHTML = warnings + (shown.length ? shown.map((x, i) => (x.g !== g ? `<div class="cmd-group">${esc((g = x.g))}</div>` : '') + `<button class="pop-item${x.sub != null ? ' cmd-hit' : ''}${i === at ? ' act' : ''}" type="button" role="option" id="cmd-result-${i}" tabindex="-1" data-i="${i}" aria-selected="${i === at}">${line(x, q)}${i === at ? '<kbd class="cmd-enter">Enter</kbd>' : x.kbd ? `<kbd class="cmd-enter">${esc(x.kbd)}</kbd>` : ''}</button>`).join('') + busy
      : busy && waiting ? busy : `<div class="cmd-empty">${empty(`Nothing matches ${esc(raw)}`, 'Try fewer letters, or a page, an agent or words from a chat. Help can also look for you.', 'search', null, `<button class="btn btn-dark" type="button" data-help>${icon('note')}<span>Ask Help About This</span></button>`)} ${failed ? busy : ''}</div>`);
    if (at < 0) input.removeAttribute('aria-activedescendant');
    else input.setAttribute('aria-activedescendant', 'cmd-result-' + at);
    if (back) input.focus({ preventScroll: true });
    list.querySelector('.act')?.scrollIntoView({ block: 'nearest' });
  };
  const loaded = searchPlaces();
  loaded.then(async m => {
    S = { ...m.searcher(A), mark: m.mark };
    if (cmd !== me) return;
    start.needs = S.needs().map(x => ({ g: 'Needs you', ...x })); draw();
    // the newest chat and the newest page, but not the one you are on
    const last = keep(A).get('last')?.v || [], now = cur.r, c = last.find(x => x.sid && A.agents.includes(x.a) && !(now?.sec.id === 'chat' && now.arg[1] === x.sid)), p = last.find(x => x.key && x.key !== now?.key && A.can(x.key));
    const [bad, title] = await Promise.all([S.failed(), c ? S.chat(c.a, c.sid) : '']);
    if (cmd !== me) return;
    start.needs.push(...bad.map(x => ({ g: 'Needs you', ...x })));
    if (title) start.opened.push({ g: 'Opened last', label: title, sub: `Chat with ${A.agentName(c.a)}`, lead: A.av(c.a, 24), href: A.href('chat', c.a, c.sid) });
    const [ps, pp] = (p?.key || '').split('/'), sec = ALL_SECS.find(x => x.id === ps), pg = sec?.pages?.find(x => x.id === pp);
    if (sec) start.opened.push({ g: 'Opened last', label: (pg || sec).label, sub: pg ? sec.label : '', lead: `<span class="icbox">${icon(pg ? A.pageIcon(ps, pp) : sec.ic)}</span>`, href: A.href(ps, pp) });
    if (!input.value.trim()) draw();
  });
  const look = async (q, t) => {
    await loaded.catch(() => {}); if (!S || t !== tk || cmd !== me) return;
    const got = [], active = () => t === tk && cmd === me;
    const add = () => {
      const rows = g => got.filter(x => x.g === g).flatMap(x => x.hits);
      places = S.order.flatMap(g => rows(g).filter(x => !x.snippet).slice(0, 8).map(x => ({ g, ...x })));
      places.push(...['Chats', 'Code'].flatMap(g => rows(g).filter(x => x.snippet).map(x => ({ g: 'Messages', ...x }))).sort((a, b) => b.at - a.at));
      notes = got.flatMap(x => x.notes || []);
    };
    const jobs = [...S.find(q, controller.signal).map(p => p.then(x => { if (active()) { got.push(x); if (x.failed) failed = true; } })),
      ...(q.length < 3 ? [] : A.searchSources.map(f => f(q).then(l => { if (active()) extra = extra.concat(l); }, () => {})))];
    waiting = jobs.length; if (active()) draw();
    jobs.forEach(p => p.then(() => { if (!active()) return; waiting--; add(); draw(); }));
  };
  let typing = 0, controller;
  me.cancel = () => { clearTimeout(typing); controller?.abort(); };
  input.addEventListener('input', () => {
    const q = input.value.trim(), t = ++tk; me.cancel(); controller = new AbortController(); notes = [];
    act = null; moved = false; places = []; extra = []; failed = false; waiting = q.length > 1 ? 1 : 0; draw();
    if (waiting) typing = setTimeout(() => look(q, t), 200);
  });
  const run = x => {
    const q = input.value.trim(); closeCmd();
    if (x.snippet) A.messageTarget = { viewer: A.me, href: x.href, q, index: x.index };
    x.href ? A.go(x.href) : x.run();
  };
  input.addEventListener('keydown', e => {
    if (moved && shown.length && ['Home', 'End'].includes(e.key)) { e.preventDefault(); act = idOf(shown.at(e.key === 'Home' ? 0 : -1)); draw(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!shown.length) return; const i = shown.findIndex(x => idOf(x) === act), d = e.key === 'ArrowDown' ? 1 : -1; act = idOf(shown[i < 0 ? (d > 0 ? 0 : shown.length - 1) : (i + d + shown.length) % shown.length]); moved = true; draw(); }
    if (takeEnter(e)) { const x = shown.find(y => idOf(y) === act); if (x) run(x); else list.querySelector('[data-help]')?.click(); }
  });
  list.addEventListener('click', e => {
    const b = e.target.closest('[data-i]'); if (b) return run(shown[+b.dataset.i]);
    if (e.target.closest('[data-help]')) { const q = input.value.trim(); closeCmd(); askHelp(q); }
  });
  draw(); input.focus();
  if (typeof initial === 'string' && initial.trim()) { input.value = initial.trim().slice(0, input.maxLength); input.dispatchEvent(new Event('input')); }
}
// Help opens with the question already written, not sent: you read it first
function askHelp(q) {
  A.go('#/help'); let n = 0;
  const put = () => { const t = $('#hpMsg'); if (t) { if (!t.value.trim()) { t.value = `Where do I find ${q}?`; t.dispatchEvent(new Event('input', { bubbles: true })); } t.focus(); } else if (++n < 40 && cur.r?.sec.id === 'help') setTimeout(put, 150); };
  setTimeout(put, 150);
}
A.openSearch = openCmd;
document.querySelector('[data-cmd]').addEventListener('click', openCmd);
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); cmd ? closeCmd() : openCmd(); } });

// ---------- toasts ----------
// A single notice takes its own line above the conversation or the open work area.
// The slot moves with the surface so closing Changes cannot leave it on top of Send.
const notices = $('#toasts');
function placeNotice() {
  const modal = [...document.querySelectorAll('body > .dialog,body > .cn-full,body > .cx-lb,body > .cmd')].at(-1);
  const slot = !notices.firstElementChild ? null : modal ? modal.querySelector('.dialog-acts,.cn-fb') :
    root.classList.contains('drawer-open') ? $('.drawer-body') : (!focused && $('.cx-scr:not(.leaving) .cx-scr-in > :is(.cx-scr-v,.cn-panes)')) ||
    (root.classList.contains('cx-on') && $('#page'));
  const parent = slot?.parentNode || document.body;
  if (notices.parentNode !== parent) parent.insertBefore(notices, slot || null);
}
// A.toast(text, tone, action): tone 'neg' for a failure; action { label, run, stay } adds one button (Undo, Open, Try Again), stay in ms for news you did not wait for
A.toast = (text, tone, action) => {
  const t = document.createElement('div'); t.className = 'toast' + (tone === 'neg' ? ' bad' : ''); t.setAttribute('role', tone === 'neg' ? 'alert' : 'status');
  t.innerHTML = icon(tone === 'neg' ? 'warn' : 'check') + `<span>${esc(text)}</span>` + (action ? `<button class="toast-act" type="button">${esc(action.label)}</button>` : '');
  const back = document.activeElement;
  const bye = () => {
    if (t.contains(document.activeElement) && back?.isConnected) back.focus({ preventScroll: true });
    if (window.aqDesktop) return t.remove(); t.classList.add('out'); setTimeout(() => t.remove(), 250);
  };
  if (action) t.querySelector('.toast-act').addEventListener('click', () => { bye(); action.run && action.run(); });
  const was = notices.contains(document.activeElement);
  notices.replaceChildren(t); placeNotice();
  if (was) (t.querySelector('button') || $('#page')).focus({ preventScroll: true });
  let left = action ? action.stay || 6000 : tone === 'neg' ? 5200 : 4000, t0 = Date.now(), tm = setTimeout(bye, left);
  const pause = () => { if (tm) { clearTimeout(tm); tm = 0; left -= Date.now() - t0; } };
  const resume = () => { if (!tm && !t.matches(':hover,:focus-within')) { t0 = Date.now(); tm = setTimeout(bye, Math.max(1500, left)); } };
  for (const k of ['pointerenter', 'focusin']) t.addEventListener(k, pause);
  for (const k of ['pointerleave', 'focusout']) t.addEventListener(k, resume);
  return t;
};
// run a change with its button busy, a toast on the way out, and the error said plainly
A.act = async (btn, fn, done) => {
  const hadFocus = btn === document.activeElement;
  if (btn) { btn.disabled = true; btn.classList.add('busy'); }
  try { const v = await fn(); if (done) A.toast(done); return v; }
  catch (e) { if (e.status !== 401) A.toast(e.message || 'That did not work', 'neg'); return undefined; }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.classList.remove('busy'); if (hadFocus && document.activeElement === document.body) btn.focus({ preventScroll: true }); } }
};

// ---------- sign-in (the screens are in signin.js) ----------
function showApp(on) {
  if (!on) {
    ++cur.n; A._chatHop = false; cur.r = null;
    try { cur.leave?.(); } catch (e) { /* already closed */ } cur.leave = null;
    A.chatRows = A.codeRows = null;
    A._afterClear?.(); A._afterClear = null; clearWork(); working.clear();
    $('#page').replaceChildren(); $('#nav').replaceChildren(); $('#crumb').replaceChildren(); $('#bar-extra').replaceChildren();
    clearReservation(); toggleFocus(false); delete chatsButton.dataset.count; A.closeDrawer();
    notices.replaceChildren(); closeSheets(false); closeCmd(); opening = false; A.counts = {}; try { sessionStorage.removeItem('aq3-counts'); } catch (e) { /* private mode */ }
  }
  $('#app').hidden = !on; $('#tabs').hidden = !on; $('#signin').hidden = on;
}
function signedOut() { if (A.me) A.session.expired(); }
let requests = new AbortController();
function hideSession(explicit) {
  explicit = explicit && A.me;
  $('#app').hidden = $('#tabs').hidden = true;
  requests.abort(); requests = new AbortController(); jobsRead = null;
  clearAttention(); A.me = null; A.setAgent?.(''); pageLeave(); A.warm.clear(); showApp(false);
  A.disconnectCode?.(); A.clearCodeMemory?.(); A.clearChatMemory?.();
  A.clearCodeMemory = A.clearChatMemory = A.messageTarget = null;
  A.ids = {}; A.agents = []; A.profiles = [];
  $('#me-name').textContent = ''; $('#me-av').replaceChildren();
  document.querySelectorAll('.page-hold,.page-snap,.toast').forEach(x => x.remove());
  document.querySelectorAll('body > .scrim.top').forEach(x => x.click());
  forget(explicit); noAgent();
}
function signingCover(all, failed, retry, login) {
  const box = $('#signin'); box.hidden = false; loader.done();
  const title = all ? (failed ? 'Could not sign out everywhere' : 'Signing out everywhere…') : (failed ? 'Sign-out incomplete' : 'Signing out…');
  box.innerHTML = `<section class="signin-card"><div class="si-brand"><span class="brand-mark">${mark()}</span>${esc(NAME)}</div><div class="si-head" role="status"><h1>${title}</h1>${failed ? '<p>You are still signed in on this browser. Connect to the internet to finish signing out.</p>' : ''}</div>${failed ? '<button class="btn btn-dark" data-again>Retry</button><button class="txtbtn" data-login>Sign in again</button>' : ''}</section>`;
  if (failed) { box.querySelector('[data-again]').onclick = retry; box.querySelector('[data-login]').onclick = login; }
}
A.session = browserSession({ release: () => A.releaseUploads?.(), hide: hideSession, waiting: signingCover, signin: drawSignin });

function clearAttention() {
  signingOut = true; A.messageTarget = null; A.clearAttention?.(); A.setCount('chat', 0, true); A.setCount('code', 0, true);
  A.closeDrawer(); document.querySelector('.drawer-body')?.replaceChildren();
  $('#bar-tools').replaceChildren(); pageTitle = NAME; document.title = NAME;
}
A.confirmSignOut = async (all = false) => {
  const viewer = A.me;
  const refreshTitle = () => {
    const n = unsent(viewer.id, viewer.username);
    return n ? `Sign out${all ? ' everywhere' : ''} and delete ${n} draft${n === 1 ? '' : 's'}?` : all ? 'Sign out everywhere?' : '';
  };
  const title = refreshTitle();
  if (title && !await A.confirm({ title, refreshTitle, body: 'Work you already sent goes on.', yes: all ? 'Sign out everywhere' : 'Sign out', no: 'Stay' })) return false;
  return viewer === A.me && A.session.current(viewer.id);
};
async function signOut() {
  if (await A.confirmSignOut()) return A.session.signOut('/auth/logout');
}
A.signOut = signOut;
async function signOutAll() {
  if (await A.confirmSignOut(true)) return A.session.signOut('/auth/logout-all');
}
A.signOutAll = signOutAll; A.restartAll = () => restartAll();
// restart every agent (old core.js restartGateway): the engine is shared, so all of them stop for about 25 seconds
async function restartAll() {
  const s = await A.h('/status', 'default', { fresh: true }).catch(() => null);
  const busy = s?.active_agents > 0 ? ` ${s.active_agents === 1 ? '1 agent is' : s.active_agents + ' agents are'} working now.` : '';
  if (s?.gateway_running && !await A.confirm({ title: 'Restart every agent?', body: 'It takes about 25 seconds. The schedules then start on time again.', list: [['chat', 'Replies in progress finish first' + (busy && '.' + busy)], ['phone', 'Chats and channels stop for that time, then reconnect by themselves'], ['updown', 'Every engine stops and starts again']], yes: 'Restart All', danger: false })) return;
  const r = await A.act(null, () => A.ui('/gateway/restart', { body: {} })); if (r === undefined) return;
  const n = r?.waiting || 0;
  A.toast(n ? `Restarting as soon as ${n === 1 ? 'the reply in progress finishes' : n + ' replies in progress finish'}` : 'Restarting the agents. They are back in about 25 seconds.');
}
let SI = null;
async function drawSignin() {
  const stamp = A.session.generation;
  try {
    const { signinScreens } = await import('./signin.js');
    if (A.me || stamp !== A.session.generation) return;
    SI ||= signinScreens(A, $('#signin'), () => { A.session.authenticated(); return start(); }, () => loader.done());
  } catch (e) { $('#signin').innerHTML = failHtml('sign-in', e); loader.done(); return; }
  const S = SI, h = location.hash;
  const inv = /^#\/?invite\/([^/?]+)/.exec(h), rs = /^#\/?reset\/([^/?]+)/.exec(h);
  if (inv) return S.invite(decodeURIComponent(inv[1]));
  if (rs) return S.reset(decodeURIComponent(rs[1]));
  S.password();
  fetch('/auth/setup', { cache: 'no-store' }).then(r => r.json()).then(d => { if (d.needed && !A.me && stamp === A.session.generation) S.setup(); }).catch(() => {});
}
// ---------- start: who is signed in, the agents and their faces, then the page ----------
let framed = false;
// a private Live app sends people here to sign in, as /?live_next=/live-login?to=<its address>; once signed in they go back to it.
// Kept for this tab, because an emailed code or a passkey can take a while. Only that one address is followed.
const LIVE = 'aq3-live-next', liveOk = n => /^\/live-login\?to=https%3A%2F%2F/.test(n || '');
function backToLive() {
  let n = new URLSearchParams(location.search).get('live_next');
  try { n ||= sessionStorage.getItem(LIVE); sessionStorage.removeItem(LIVE); } catch (e) { /* private mode */ }
  if (!liveOk(n)) return false;
  location.replace(n); return true;
}
{ const n = new URLSearchParams(location.search).get('live_next'); if (liveOk(n)) { try { sessionStorage.setItem(LIVE, n); } catch (e) { /* private mode */ } } }
A.paintMe = () => {
  const me = A.me || {}, name = me.name || me.username || 'You';
  $('#me-name').textContent = name;
  $('#me-av').outerHTML = A.personAv ? A.personAv(me, 24).replace('<span class="av', '<span id="me-av" class="av') : `<span class="av" id="me-av" data-tone="${toneOf(name)}" style="--sz:24px">${esc(initials(name))}</span>`;
};
// nobody is signed in: the next person opens in their own agent, not in the last one of this tab
const noAgent = () => { A.agent = ''; try { sessionStorage.removeItem('aq3-agent'); localStorage.removeItem('aq3-adm'); } catch (e) { /* private mode */ } };
async function start() {
  if (A.session?.resume()) return;
  const stamp = A.session?.generation;
  if (/^#\/?(invite|reset)\//.test(location.hash)) { noAgent(); showApp(false); drawSignin(); return; }
  let me;
  // the three first reads go out together; the last visit here tells whether this person may ask for every agent (27 Dec 2026: one after
  // the other they took 2.7 s before a page began)
  let was = null; try { was = localStorage.getItem('aq3-adm'); } catch (e) { /* private mode */ }
  const ahead = p => { p.catch(() => {}); return p; }, readIds = () => A.ui('/identities'), readProfs = () => A.h('/profiles');
  const ids0 = was && ahead(readIds()), profs0 = was === '1' && ahead(readProfs());
  try {
    me = await A.api('/ui/me');
    if (!me?.id || typeof me.admin !== 'boolean') throw new Error('Could not verify your account.');
    if (A.session && !A.session.accept(me.id, stamp)) return;
    if (backToLive()) return;
  } catch (e) { if (A.session?.generation !== stamp) return; if (e.status === 401) { noAgent(); forget(false); showApp(false); drawSignin(); return; } $('#signin').innerHTML = `<div class="signin-card">${failHtml('aqeelOS', e)}</div>`; showApp(false); loader.done(); return; }
  loader.step(60);
  A.me = me; ownDrafts(A.me.id);
  // the small service worker: it caches nothing, Chrome on Android wants one before it offers Install (it was only registered by the old design)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(r => r.update()).catch(() => {});
  const admin = me.admin !== false;
  try { localStorage.setItem('aq3-adm', admin ? '1' : '0'); } catch (e) { /* private mode */ }
  signingOut = false; restoreCounts(me);
  const cold = !framed;
  if (cold) {
    $('#account').disabled = $('[data-cmd]').disabled = true;
    opening = true; A.paintMe(); showApp(true); drawTabs(); openMenu();
    loader.reveal();
  }
  const [ids, profs, frame] = await Promise.all([(ids0 || readIds()).catch(() => ({})), admin ? (profs0 || readProfs()).catch(() => null) : null, import('./frame.js').catch(() => null)]);
  if (A.me !== me) return;
  if (opening) { opening = false; cur.r = null; }
  if (!frame) {
    $('#page').innerHTML = failHtml('aqeelOS', new Error('Reload to reconnect.'));
    $('#page [data-retry]')?.addEventListener('click', e => { e.stopPropagation(); location.reload(); });
    showApp(true); loader.done(); return;
  }
  const { initFrame, startFrame } = frame;
  A.ids = ids || {};
  const fromEngine = profs && Array.isArray(profs.profiles) ? profs.profiles.map(p => p.name) : null;
  A.profiles = profs?.profiles || [];
  A.agents = [...new Set(admin ? fromEngine || Object.keys(A.ids) : Object.keys(me.agents || {}))];
  if (!A.agents.length) A.agents = ['default'];
  A.agents.sort((a, b) => (a === 'default' ? -1 : b === 'default' ? 1 : A.agentName(a).localeCompare(A.agentName(b))));
  A.noAgent = !admin && !Object.keys(me.agents || {}).length;
  if (!framed) { framed = true; initFrame(A); }
  $('#account').disabled = $('[data-cmd]').disabled = false;
  A.paintMe();
  if (!cold) { showApp(true); drawTabs(); }
  startFrame();
  render();
}
start();
