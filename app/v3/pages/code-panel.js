// The side panel of Code (boards "Browser", "Artifacts", "Files", "Changes", "Terminal"): what Code works on, beside the chat.
// One panel for the whole of Code: it stays while you go from one chat to another and is only pointed at the other one, so
// what is open in it (a file, a site, a terminal) stays too. Every tab is a module of its own, loaded when it is first shown:
//   tab(ctx, tools, body) -> { leave(), shown?(), hid?(), changed?(done), pointed?(), go?(…) }
import { esc } from '../fmt.js';
import { icon } from '../icons.js';
import { seg } from '../ui.js';
import { listMenu } from './chat-ui.js';
import { C, store, pcName, link } from './code-api.js';
import { NEXT } from './code-actions.js';
import { ib, mid } from './code-ui.js';

const TABS = [
  ['browser', 'Browser', 'globe', () => import('./code-web.js').then(m => m.webTab)],
  ['art', 'Artifacts', 'slides', () => import('./code-art.js').then(m => m.artTab)],
  ['files', 'Files', 'folder', () => import('./code-files.js').then(m => m.filesTab)],
  ['changes', 'Changes', 'branch', () => import('./code-changes.js').then(m => m.changesTab)],
  ['terminal', 'Terminal', 'terminal', () => import('./code-term.js').then(m => m.termTab)],
];
const P = { A: null, X: null, pc: null, p: null, c: null, note: () => {}, chat: () => null, el: null, tab: '', full: false, list: false, rail: false, counts: {}, git: null, versions: [] };
const inst = new Map(), html = globalThis.document?.documentElement;
let work = null, timer = 0;

// what every tab gets; always the project and the chat that are open now
const ctx = {
  get A() { return P.A; }, get X() { return P.X; }, get pc() { return P.pc; }, get p() { return P.p; }, get c() { return P.c; }, get chat() { return P.chat(); },
  get git() { return P.git; }, get versions() { return P.versions; }, get phone() { return P.A.phone(); },
  api: (route, body, o) => C.api(P.pc, route, body, o),
  open: (tab, ...a) => show(tab).then(t => t?.go?.(...a)),
  count(tab, n) { if (P.counts[tab] !== n) { P.counts[tab] = n; head(); } },
  // what changed since the last commit, with its text; in a folder without Git the files of the newest version. Read once until something changes
  work: () => (work ||= (async () => {
    if (!P.git) await counts(); const id = P.p.id;
    if (P.git?.git) { try { return (await C.api(P.pc, `/git/compare?projectId=${id}&base=HEAD`)).files; } catch (e) { return []; } }
    return (P.versions[0]?.files || []).map(path => ({ path }));
  })()),
  // say something to Code in the open chat, or start a new chat with it
  async tell(text, o) { const c = P.chat(); if (P.A.phone()) panel.close(); if (c) return c.say(text, o); NEXT.new = { text }; P.A.go(link(P.A, P.p.id, 'new')); P.A.toast('It is in the message box. Send it when you are ready.'); },
  changed: () => panel.changed(true),
};

async function counts() {
  const id = P.p.id, pc = P.pc; if (!pc.on) return;
  const [v, g, o] = await Promise.all([C.api(pc, '/versions?projectId=' + id).catch(() => null), C.api(pc, '/git?projectId=' + id).catch(() => null), C.api(pc, '/outputs?projectId=' + id).catch(() => null)]);
  if (P.p?.id !== id) return; P.git = g || { git: false }; P.versions = v?.versions || []; ctx.count('changes', g?.git ? g.changed || 0 : 0); ctx.count('art', (o?.outputs || o?.list || (Array.isArray(o) ? o : [])).length);
}

// ---------- the shell ----------
// as wide as leaves the chat 420: aqeelOS's menu (open or folded to its icons) and the list, when it shows, come off first
const most = () => Math.max(420, innerWidth - (innerWidth < 1024 ? 96 : (html.classList.contains('rail') || innerWidth < 1400 ? 72 : 256) + (html.classList.contains('cn-folded') ? 0 : 304) + 432)), usual = () => Math.min(860, Math.round(innerWidth * .486));
const width = () => Math.min(most(), store.get('aq3-cn-w', 0) || usual());
function layout() {
  if (!P.el) return; const phone = P.A.phone();
  html.classList.toggle('scr-open', !phone && !P.full); html.classList.toggle('cn-wide', !phone && P.full);
  html.classList.toggle('cn-folded', !phone && innerWidth >= 1024 && innerWidth < 1800 && !P.list);
  // on a small window the menu of aqeelOS folds to its icons too, and comes back with the panel
  const small = !phone && innerWidth >= 1024 && innerWidth < 1400; if (small && !html.classList.contains('rail')) { P.rail = true; html.classList.add('rail'); } else if (!small && P.rail) { P.rail = false; html.classList.remove('rail'); }
  html.style.setProperty('--scr-w', width() + 'px'); P.el.classList.toggle('cn-pfull', P.full); P.el.classList.toggle('cn-pphone', phone);
}
function head() {
  const h = P.el?.querySelector('.cx-scr-h'); if (!h) return; const n = k => (P.counts[k] ? `<span class="cnt num">${P.counts[k]}</span>` : ''), t = TABS.find(x => x[0] === P.tab) || TABS[0];
  const next = P.A.phone() ? `${ib('back', 'Back to the chat', '', 'data-p="x"')}<button class="cn-drop cn-pd" type="button" data-p="tabs" aria-haspopup="menu" aria-expanded="false"><b>${t[1]}</b>${icon('down', 'chev')}</button><span class="grow"></span><span class="cn-pacts"></span>`
    : `${seg('panel', TABS.map(([k, l]) => [k, l + n(k)]), P.tab, 'The side panel').replace('class="seg"', 'class="seg cn-tabs"')}<span class="grow"></span>${ib(P.full ? 'panel' : 'expand', P.full ? 'Make it smaller' : 'Make it bigger', '', 'data-p="full"')}${ib('x', 'Close the side panel', '', 'data-p="x"')}`;
  if (h.dataset.h !== next) { const on = h.contains(document.activeElement) && document.activeElement.dataset.v; h.dataset.h = next; h.innerHTML = next; if (on) h.querySelector(`[data-v="${on}"]`)?.focus(); }
}
const panes = () => P.el.querySelector('.cn-panes');
async function show(tab) {
  if (!P.el) build(); if (!TABS.some(t => t[0] === tab)) tab = 'browser';
  if (P.tab !== tab) { inst.get(P.tab)?.api?.hid?.(); P.tab = tab; store.set('aq3-cn-tab', tab); }
  head(); if (!P.pc.on) { off(); return null; } P.el.querySelector('.cn-offp')?.remove();
  let t = inst.get(tab); const fresh = !t;
  if (!t) {
    const el = document.createElement('div'); el.className = 'cn-pane'; el.dataset.tab = tab; el.innerHTML = '<div class="cn-tools"></div><div class="cn-body"></div>'; panes().append(el); inst.set(tab, t = { el, api: null });
    t.ready = TABS.find(x => x[0] === tab)[3]().then(f => { if (inst.get(tab) === t) return (t.api = f(ctx, el.children[0], el.children[1])); }).catch(e => { console.error(e); inst.delete(tab); el.children[1].innerHTML = mid('warn', 'This did not open', 'aqeelOS was updated while it was open, or the connection broke. Press the tab again.', '', 'neg'); });
  }
  for (const [k, x] of inst) x.el.hidden = k !== tab;
  await t.ready; if (P.tab === tab && !fresh) t.api?.shown?.(); return t.api;
}
const off = () => { for (const x of inst.values()) x.el.hidden = true; if (!P.el.querySelector('.cn-offp')) panes().insertAdjacentHTML('beforeend', `<div class="cn-pane cn-offp"><div class="cn-body">${mid('laptop', `${pcName(P.pc)} is off`, 'Its files, its browser and its terminal show here when it is on. The chats stay readable.')}</div></div>`); };
const drop = () => { for (const x of inst.values()) { try { x.api?.leave?.(); } catch (e) { console.error(e); } x.el.remove(); } inst.clear(); work = null; P.git = null; P.versions = []; P.counts = {}; };

function build() {
  const el = P.el = document.createElement('aside'); el.className = 'cx-scr cn-panel'; el.setAttribute('aria-label', 'The side panel of Code');
  el.innerHTML = '<div class="cx-scr-grip" role="separator" aria-orientation="vertical" aria-label="Width of the side panel" tabindex="0" title="Drag to change the width. Double-click puts it back."></div><div class="cx-scr-in"><div class="cx-scr-h"></div><div class="cn-panes"></div></div>';
  el.querySelector('.cx-scr-h').addEventListener('click', e => {
    const v = e.target.closest('[data-v]'), b = e.target.closest('[data-p]'); if (v) return show(v.dataset.v); if (!b) return;
    if (b.dataset.p === 'x') panel.close(); if (b.dataset.p === 'full') { P.full = !P.full; layout(); head(); }
    if (b.dataset.p === 'tabs') listMenu(b, TABS.map(([k, l, ic]) => ({ label: l, icon: ic, note: P.counts[k] ? String(P.counts[k]) : '', on: k === P.tab, run: () => show(k) })), { label: 'What to show' });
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
const keys = e => { if (!P.el || !e.altKey || e.ctrlKey || e.metaKey || !/^Digit[1-5]$/.test(e.code) || document.querySelector('.cn-full, .cn-dialog')) return; e.preventDefault(); show(TABS[+e.code.slice(5) - 1][0]); };
// a phone's back button closes the panel, because it fills the screen there
const back = () => { if (P.el && P.A.phone()) { P.pushed = false; panel.close(); } };

export const panel = {
  isOpen: () => !!P.el,
  listShown: () => !html.classList.contains('cn-folded'),
  // show or fold the project list while the panel is open (it folds by itself to give the chat room)
  list() { P.list = !P.list; layout(); P.note(); },
  // the page says which project and chat are open; the panel follows
  point(A, X, pc, p, c, note, chat) {
    const was = P.p, wasOn = P.pc?.on, wasChat = P.c?.id; Object.assign(P, { A, X, pc, p, c, note, chat });
    if (!P.el) { if (was?.id !== p.id) drop(); if (!P.told && store.get('aq3-cn-panel', 0) && !A.phone()) { P.told = true; this.open(); } return; }
    if (was?.id !== p.id) { drop(); show(P.tab); counts(); } else if (wasOn !== pc.on) { if (pc.on) { show(P.tab); counts(); } else off(); } else if (wasChat !== c?.id) for (const t of inst.values()) t.api?.pointed?.();
  },
  async open(tab, ...a) {
    const fresh = !P.el; if (fresh) {
      build(); store.set('aq3-cn-panel', 1); P.told = true; addEventListener('resize', layout); addEventListener('keydown', keys); counts();
      if (P.A.phone()) { history.pushState(history.state, ''); P.pushed = true; addEventListener('popstate', back); }
    }
    P.note(); const t = await show(tab || P.tab || store.get('aq3-cn-tab', 'browser')); if (a.length) await t?.go?.(...a); return t;
  },
  tab: () => (P.el ? P.tab : ''),
  toggle() { if (P.el) this.close(); else this.open(); },
  // now: the person leaves Code; the panel opens again when they come back
  close(now) {
    P.told = !now; if (!P.el) return; const el = P.el; drop(); P.el = null; P.full = false; if (!now) store.set('aq3-cn-panel', 0);
    removeEventListener('resize', layout); removeEventListener('keydown', keys); removeEventListener('popstate', back); if (P.pushed && !now) { P.pushed = false; history.back(); } P.pushed = false;
    html.classList.remove('scr-open', 'cn-folded', 'cn-wide'); if (P.rail) { P.rail = false; html.classList.remove('rail'); }
    if (now || matchMedia('(prefers-reduced-motion: reduce)').matches) el.remove(); else { el.classList.add('leaving'); setTimeout(() => el.remove(), 200); }
    if (!now) P.note();
  },
  // files changed: Code wrote something, or the person did. Several in a row count once
  changed(done) { work = null; clearTimeout(timer); timer = setTimeout(async () => { if (!P.p) return; if (P.el) { await counts(); for (const t of inst.values()) t.api?.changed?.(done); } }, 500); },
  file(path, text) { return this.open('files', path, text); },
  changes(version, path) { return this.open('changes', version, path); },
  art(slug) { return this.open('art').then(t => t?.show?.(slug)); },
};
