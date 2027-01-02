// The side panel of Code (boards "Workspace", "Browser", "Artifacts", "Files", "Changes", "Terminal"): what Code works on, beside the chat.
// One panel for the whole of Code: it stays while you go from one chat to another and is only pointed at the other one, so
// what is open in it (a file, a site, a terminal) stays too. Every tab is a module of its own, loaded when it is first shown:
//   tab(ctx, tools, body) -> { leave(), shown?(), hid?(), changed?(done), pointed?(), go?(…) }
import { icon } from '../icons.js';
import { seg } from '../ui.js';
import { listMenu } from './chat-ui.js';
import { C, store, pcName, link, blocked } from './code-api.js';
import { NEXT } from './code-actions.js';
import { ib, mid } from './code-ui.js';

const TABS = [
  ['workspace', 'Workspace', 'layers', () => import('./code-workspace.js').then(m => m.workspaceTab)],
  ['browser', 'Preview', 'globe', () => import('./code-web.js').then(m => m.webTab)],
  ['art', 'Artifacts', 'slides', () => import('./code-art.js').then(m => m.artTab)],
  ['files', 'Files', 'folder', () => import('./code-files.js').then(m => m.filesTab)],
  ['changes', 'Changes', 'branch', () => import('./code-changes.js').then(m => m.changesTab)],
  ['terminal', 'Terminal', 'terminal', () => import('./code-term.js').then(m => m.termTab)],
  ['flows', 'Flows', 'bolt', () => import('./flow-host.js').then(m => m.flowsTab)],
];
const tabName = (key, label) => key === 'terminal' && !P.pc?.here ? 'Command log' : label;
const P = { A: null, X: null, pc: null, p: null, c: null, note: () => {}, chat: () => null, el: null, tab: '', full: false, counts: {}, git: null, versions: [] };
const inst = new Map(), html = globalThis.document?.documentElement;
let work = null, timer = 0, request = 0, counting;

// what every tab gets; always the project and the chat that are open now
const ctx = {
  get A() { return P.A; }, get X() { return P.X; }, get pc() { return P.pc; }, get p() { return P.p; }, get c() { return P.c; }, get chat() { return P.chat(); },
  get git() { return P.git; }, get versions() { return P.versions; }, get phone() { return P.A.phone(); }, get overlay() { return innerWidth < 1024 || P.full; },
  api: (route, body, o) => C.api(P.pc, route, body, o),
  open: (tab, ...a) => show(tab).then(t => t?.go?.(...a)),
  count(tab, n) { if (P.counts[tab] !== n) { P.counts[tab] = n; head(); } },
  // what changed since the last commit, with its text; in a folder without Git the files of the newest version. Read once until something changes
  work: () => (work ||= (async () => {
    const id = P.p.id, pc = P.pc, owner = P.owner, el = P.el;
    const current = () => el && el === P.el && P.A.me === owner && P.p?.id === id && P.pc?.id === pc.id && P.pc.on && !blocked(P.pc);
    if (!P.git) await counts();
    if (!current()) return [];
    if (P.git?.git) { try { const diff = await C.api(pc, `/git/compare?projectId=${id}&base=HEAD`); if (diff?.error || !Array.isArray(diff?.files) || diff.total > diff.files.length) throw Error(diff?.error || 'The file list is incomplete. Update Code on the computer.'); return current() ? diff.files : []; } catch (e) { return Object.assign([], { error: e.message || 'Could not compare files' }); } }
    return (P.versions[0]?.files || []).map(path => ({ path }));
  })()),
  // say something to Code in the open chat, or start a new chat with it
  async tell(text, o) { const c = P.chat(); if (ctx.overlay) panel.close(); if (c) return c.say(text, o); NEXT.new = { text }; P.A.go(link(P.A, P.p.id, 'new')); P.A.toast('It is in the message box. Send it when you are ready.'); },
  changed: () => panel.changed(true),
  close: () => panel.close(),
  navigate(href) {
    if (P.pushed) { P.pushed = false; history.replaceState(history.state, '', href); }
    if (ctx.overlay) panel.close();
    P.A.go(href);
  },
};

async function counts() {
  const id = P.p.id, pc = P.pc; if (!pc.on || blocked(pc)) return;
  if (counting) return counting;
  const seq = ++request;
  counting = read().finally(() => { if (seq === request) counting = null; });
  return counting;
  async function read() {
    const [v, g, o] = await Promise.all([C.api(pc, '/versions?projectId=' + id).catch(() => null), C.api(pc, '/git?projectId=' + id).catch(() => null), C.api(pc, '/outputs?projectId=' + id).catch(() => null)]);
    if (seq !== request || !P.el || P.A.me !== P.owner || P.p?.id !== id || P.pc.id !== pc.id || !P.pc.on || blocked(P.pc)) return;
    P.git = g || { git: false, error: true }; P.versions = v?.versions || []; ctx.count('changes', g?.git ? g.changed || 0 : 0); ctx.count('art', (o?.outputs || o?.list || (Array.isArray(o) ? o : [])).length);
    inst.get('workspace')?.api?.changed?.();
  }
}

// ---------- the shell ----------
// The shell makes room for both sidebars before fitting a docked panel.
const most = () => Math.max(420, innerWidth - 56 - 560 - 16);
const usual = () => P.compact ? Math.min(480, Math.max(420, Math.round(innerWidth / 3))) : Math.min(860, Math.round(innerWidth * .486));
const width = () => P.el?.offsetWidth || usual();
function layout() {
  if (!P.el) return; const phone = P.A.phone();
  html.classList.toggle('scr-open', !phone && !P.full); html.classList.toggle('cn-wide', !phone && P.full);
  P.A.sizePanel(phone || P.full ? 0 : Math.min(most(), store.get('aq3-cn-w', 0) || usual()));
  P.el.classList.toggle('cn-pfull', P.full); P.el.classList.toggle('cn-pphone', phone);
}
function head() {
  const h = P.el?.querySelector('.cx-scr-h'); if (!h) return; const n = k => (P.counts[k] ? `<span class="cnt num">${P.counts[k]}</span>` : ''), t = TABS.find(x => x[0] === P.tab) || TABS[0];
  const next = P.A.phone() ? `${ib('back', 'Back to chat', '', 'data-p="x"')}<button class="cn-drop cn-pd" type="button" data-p="tabs" aria-haspopup="menu" aria-expanded="false"><b>${tabName(t[0], t[1])}</b>${icon('down', 'chev')}</button><span class="grow"></span><span class="cn-pacts"></span>`
    : `${seg('panel', TABS.map(([k, l, ic]) => [k, icon(ic) + '<span class="cn-tab-name">' + tabName(k, l) + '</span>' + n(k)]), P.tab, 'The side panel').replace('class="seg"', 'class="seg cn-tabs"')}<span class="grow"></span>${ib(P.full ? 'panel' : 'expand', P.full ? 'Restore panel' : 'Expand panel', '', 'data-p="full"')}${ib('x', 'Close panel', '', 'data-p="x"')}`;
  if (h.dataset.h !== next) { const on = h.contains(document.activeElement) && document.activeElement.dataset.v; h.dataset.h = next; h.innerHTML = next; for (const [key, name] of TABS) { const b = h.querySelector(`[data-v="${key}"]`); if (b) { b.title = tabName(key, name); b.setAttribute('aria-label', b.title); } } if (on) h.querySelector(`[data-v="${on}"]`)?.focus(); }
}
const panes = () => P.el.querySelector('.cn-panes');
async function show(tab) {
  if (!P.el) build(); if (!TABS.some(t => t[0] === tab)) tab = 'browser';
  if (P.tab !== tab) { inst.get(P.tab)?.api?.hid?.(); P.tab = tab; store.set('aq3-cn-tab', tab); layout(); }
  head(); if (tab !== 'flows' && (!P.pc.on || blocked(P.pc))) { off(); return null; } P.el.querySelector('.cn-offp')?.remove();   // flows live on the AI box, not on that computer
  let t = inst.get(tab); const fresh = !t;
  if (!t) {
    const el = document.createElement('div'); el.className = 'cn-pane'; el.dataset.tab = tab; el.innerHTML = '<div class="cn-tools"></div><div class="cn-body"></div>'; panes().append(el); inst.set(tab, t = { el, api: null });
    t.ready = TABS.find(x => x[0] === tab)[3]().then(f => { if (inst.get(tab) === t) return (t.api = f(ctx, el.children[0], el.children[1])); }).catch(e => { if (inst.get(tab) !== t) return; console.error(e); inst.delete(tab); el.children[1].innerHTML = ctx.A.fail('this tab', e); });
  }
  for (const [k, x] of inst) x.el.hidden = k !== tab;
  await t.ready; if (P.tab === tab && !fresh) t.api?.shown?.(); return t.api;
}
const off = () => {
  drop(); const denied = blocked(P.pc);
  panes().innerHTML = `<div class="cn-pane cn-offp"><div class="cn-body">${mid('laptop', denied ? 'Remote access unavailable' : `${pcName(P.pc)} is offline`, denied ? 'Check sharing in Code settings on that computer.' : 'Reconnect the computer to work on project files.')}</div></div>`;
};
const drop = keep => { request++; counting = null; clearTimeout(timer); for (const [k, x] of inst) if (k !== keep) { inst.delete(k); try { x.api?.leave?.(); } catch (e) { console.error(e); } x.el.remove(); } work = null; P.git = null; P.versions = []; P.counts = {}; };

function build() {
  const el = P.el = document.createElement('aside'); el.className = 'cx-scr cn-panel'; el.setAttribute('aria-label', 'The side panel of Code');
  el.innerHTML = '<div class="cx-scr-grip" role="separator" aria-orientation="vertical" aria-label="Width of the side panel" tabindex="0" title="Drag to change the width. Double-click puts it back."></div><div class="cx-scr-in"><div class="cx-scr-h"></div><div class="cn-panes"></div></div>';
  el.querySelector('.cx-scr-h').addEventListener('click', e => {
    const v = e.target.closest('[data-v]'), b = e.target.closest('[data-p]'); if (v) return show(v.dataset.v); if (!b) return;
    if (b.dataset.p === 'x') panel.close(); if (b.dataset.p === 'full') { P.full = !P.full; layout(); head(); }
    if (b.dataset.p === 'tabs') listMenu(b, TABS.map(([k, l, ic]) => ({ label: tabName(k, l), icon: ic, note: P.counts[k] ? String(P.counts[k]) : '', on: k === P.tab, run: () => show(k) })), { label: 'What to show' });
  });
  grip(el); document.body.append(el); layout();
}
function grip(el) {
  const g = el.querySelector('.cx-scr-grip'), set = w => { store.set('aq3-cn-w', Math.round(Math.max(420, Math.min(most(), w)))); layout(); };
  g.addEventListener('pointerdown', e => {
    e.preventDefault(); g.setPointerCapture(e.pointerId); el.classList.add('drag'); html.classList.add('cn-drag');
    const move = x => set(innerWidth - 8 - x.clientX), up = () => { el.classList.remove('drag'); html.classList.remove('cn-drag'); g.removeEventListener('pointermove', move); dispatchEvent(new Event('resize')); };
    g.addEventListener('pointermove', move); g.addEventListener('pointerup', up, { once: true }); g.addEventListener('pointercancel', up, { once: true });
  });
  g.addEventListener('dblclick', () => { store.set('aq3-cn-w', null); layout(); });
  g.addEventListener('keydown', e => { const d = { ArrowLeft: 24, ArrowRight: -24 }[e.key]; if (d) { e.preventDefault(); set(width() + d); } });
}
// a phone's back button closes the panel, because it fills the screen there
const back = () => { if (P.el && P.A.phone()) { P.pushed = false; panel.close(); } };

// What Code opened in the chat that is open here is shown by itself, once for each chat and tab. After that it only follows in the tab
// the person has open. Nothing is taken from someone who closed the panel, reads or writes in it, or looks at a page of their own.
const closed = new Set(), led = new Set(), here = () => JSON.stringify([P.pc?.id, P.p?.id, P.c?.id]);
const shows = s => [...document.querySelectorAll(s)].some(e => e.offsetWidth);
export const panel = {
  // kind 'page' or 'art'. true: it is in view now; false: the chat shows a row with Show
  made(item) {
    const art = item.kind === 'art', tab = art ? 'art' : 'browser', key = here(), a = document.activeElement;
    if (!P.c?.id || item.chatId !== P.c.id || !P.online || ctx.overlay || ctx.phone || closed.has(key) || !(art ? item.slug : item.url)) return false;
    if (shows('.cn-full, [role="dialog"], [role="menu"]') || P.el?.contains(a) && a.matches('input,textarea,[contenteditable]')) return false;
    if (P.el && P.tab !== tab && (led.has(key + tab) || !['workspace', 'browser'].includes(P.tab) || inst.get(P.tab)?.api?.busy?.())) return false;
    if (P.tab === tab && inst.get(tab)?.api?.busy?.()) return !art;   // Preview says it in a line of its own
    led.add(key + tab); this.look(item, true).catch(console.error); return true;
  },
  // auto: an artifact is pointed out in the list; only the person opens it over the whole window
  async look({ kind, slug, url }, auto) {
    const key = here(), tab = kind === 'art' ? 'art' : 'browser', t = await this.open(tab);
    if (key !== here() || this.tab() !== tab || inst.get(tab)?.api !== t) return;
    return kind !== 'art' ? t?.look?.(url) : auto ? t?.point?.(slug) : t?.show?.(slug);
  },
  isOpen: () => !!P.el,
  // the page says which project and chat are open; the panel follows
  point(A, X, pc, p, c, note, chat) {
    const was = P.p, changed = was?.id !== p.id || P.pc?.id !== pc.id || P.owner !== A.me;
    if (P.owner !== A.me) { closed.clear(); led.clear(); }
    const wasOn = P.online, online = pc.on && !blocked(pc), wasChat = P.c?.id; Object.assign(P, { owner: A.me, online, A, X, pc, p, c, note, chat });
    if (!P.el) { if (changed) drop(); if (!P.told && store.get('aq3-cn-panel', 0) && innerWidth >= 1024) { P.told = true; this.open(); } return; }
    if (changed) { drop(); show(P.tab); counts(); } else if (wasOn !== online) { if (online) { show(P.tab); counts(); } else if (P.tab === 'flows') drop('flows'); else off(); } else if (wasChat !== c?.id) for (const t of inst.values()) t.api?.pointed?.();
    else if (P.tab === 'workspace') inst.get('workspace')?.api?.pointed?.();
  },
  async open(tab, ...a) {
    closed.delete(here()); P.A.exitFocus?.();
    const target = tab || P.tab || store.get('aq3-cn-tab', 'workspace');
    const fresh = !P.el, by = document.activeElement; if (fresh) {
      // Keep the chat width stable when switching between tabs in an open panel.
      P.compact = target === 'workspace'; build(); store.set('aq3-cn-panel', 1); P.told = true; addEventListener('resize', layout); counts();
      if (P.A.phone()) { history.pushState(history.state, ''); P.pushed = true; addEventListener('popstate', back); }
    }
    P.note(); P.chat()?.fit?.(); const shown = show(target);
    // the button that opened it is gone from the bar: the keys go on in the panel, and back to that button when it closes
    if (fresh && by?.dataset?.b === 'panel') P.el?.querySelector('.cx-scr-h :is([aria-selected=true],[data-p=tabs])')?.focus({ preventScroll: true });
    const t = await shown; if (a.length) await t?.go?.(...a); return t;
  },
  tab: () => (P.el ? P.tab : ''),
  // Alt 1 to 5: opens the panel too
  async nth(n) { const from = document.activeElement, tab = await this.open(TABS[n][0]); tab?.focusFirst?.(from); return tab; },
  activity() { if (P.el && P.tab === 'workspace') inst.get('workspace')?.api?.activity?.(); },
  toggle() { if (P.el) this.close(); else this.open(); },
  // now: the person leaves Code; the panel opens again when they come back
  close(now) {
    P.told = !now; if (!P.el) return; const el = P.el, within = el.contains(document.activeElement); drop(); P.el = null; P.full = false; if (!now) { closed.add(here()); store.set('aq3-cn-panel', 0); }
    removeEventListener('resize', layout); removeEventListener('popstate', back); if (P.pushed && !now) { P.pushed = false; history.back(); } P.pushed = false;
    html.classList.remove('scr-open', 'cn-wide'); P.A.sizePanel(0);
    if (now || globalThis.aqDesktop || matchMedia('(prefers-reduced-motion: reduce)').matches) el.remove(); else { el.classList.add('leaving'); setTimeout(() => el.remove(), 200); }
    if (!now) { P.note(); if (within) document.querySelector('[data-b=panel]')?.focus({ preventScroll: true }); }
  },
  // files changed: Code wrote something, or the person did. Several in a row count once
  changed(done) { work = null; clearTimeout(timer); timer = setTimeout(async () => { if (!P.p) return; if (P.el) { await counts(); for (const t of inst.values()) t.api?.changed?.(done); } }, 500); },
  file(path, text) { return this.open('files', path, text); },
  changes(version, path) { return this.open('changes', version, path); },
  art(slug) { return this.open('art').then(t => t?.show?.(slug)); },
};
