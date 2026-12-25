// The page a plugin adds, inside the new design (25 Dec 2026; the old design had it in app/plugin-host.js). Address:
// #/abilities/plugins/page/<name>, opened from Plugins › ⋯ › Open its page.
// A plugin is a script written for the engine's own screen. It reads window.__HERMES_PLUGIN_SDK__ (React, hooks, parts, fetch helpers)
// and calls window.__HERMES_PLUGINS__.register(name, Page): those two names are the engine's fixed contract, nobody sees them. The parts
// it gets are this app's own, each call goes through aqeelOS's server for the chosen agent, and React is fetched only here.
// Data: GET /ui/plugin-list?agent= { plugins: [{ name, label, description, icon, entry, css, slots, tab, user_hidden }] } (admins only),
// files /ui/plugin-files/<name>/<file>?agent=, its own backend /ui/plugin-api/<name>/...?agent=.
import { icon } from '../icons.js';
import { esc, ago, alone, sentence } from '../fmt.js';
import { head, btn, note, empty, preCard, stateCard, tryAgain } from '../ui.js';
import { agentPick, abAgent, friendly } from './abilities-kit.js';

// aqeelOS has its own page for these two; the plugin's page still opens here
const OWN = { kanban: ['automations', 'kanban', 'Task board'], 'hermes-achievements': ['abilities', 'achievements', 'Achievements'] };
// ---------- plain helpers (tested without a browser)
// where a call of a plugin goes: its own backend, its files, the rest of the engine; everything for one agent
export function mapUrl(u, agent) {
  u = String(u || ''); const ag = encodeURIComponent(agent), add = (p, k) => p + (p.includes('?') ? '&' : '?') + k + '=' + ag; let m;
  if ((m = /^\/api\/plugins\/([^/?#]+)(.*)$/.exec(u))) return add('/ui/plugin-api/' + m[1] + (m[2] || ''), 'agent');
  if ((m = /^\/dashboard-plugins\/([^/?#]+)\/([^?#]+)/.exec(u))) return add('/ui/plugin-files/' + m[1] + '/' + m[2], 'agent');
  if (u.startsWith('/api/')) return /[?&]profile=/.test(u) ? '/hapi' + u.slice(4) : add('/hapi' + u.slice(4), 'profile');
  return u;
}
export const fileUrl = (name, file, agent) => '/ui/plugin-files/' + encodeURIComponent(name) + '/' + String(file).split('/').map(encodeURIComponent).join('/') + '?agent=' + encodeURIComponent(agent);
export const cn = (...a) => a.flat(Infinity).flatMap(x => (!x ? [] : typeof x === 'object' ? Object.keys(x).filter(k => x[k]) : [String(x)])).join(' ');
const nameOf = m => m.label || friendly(m.name);
// the plugins with a page of their own that belong in a menu: [{ name, label, two, href, own }]; own = aqeelOS has its own page for it
export const pluginPages = (A, list) => (list || []).filter(m => m.entry && m.tab && !m.tab.hidden && !m.user_hidden).map(m => ({ name: m.name, label: nameOf(m), two: alone(m.description || ''), href: A.href('abilities', 'plugins', 'page', m.name), own: !!OWN[m.name] }));
const WHY = { load: 'Its files did not arrive from the engine.', start: 'It loaded but did not start. It may need a newer engine.' };

// ---------- one host for the whole visit: a plugin's script runs once, however often its page is opened
const H = { A: null, agent: 'default', pages: new Map(), slots: new Map(), bad: new Map(), here: new Set(), got: {}, subs: new Set(), SDK: null, react: null };
const ping = () => { for (const f of [...H.subs]) try { f(); } catch (e) { /* one plugin's part never stops another's */ } };
const sub = f => { H.subs.add(f); return () => H.subs.delete(f); };
const errOf = n => H.bad.get(n) || (H.here.has(n) && !H.pages.has(n) ? 'start' : '');
const script = (src, name) => new Promise((yes, no) => { const s = document.createElement('script'); s.src = src; if (name) s.dataset.plugin = name; s.onload = () => yes(); s.onerror = () => { s.remove(); no(Error('load')); }; document.head.append(s); });
const react = () => (H.react ||= script('/app/vendor/react-host.js?v=1').then(() => { if (!window.ReactDOM?.createRoot) throw Error('start'); sdk(); }).catch(e => { H.react = null; throw e; }));
function bundle(m) {
  return (H.got[m.name] ||= (async () => {
    if (m.css && !document.querySelector(`link[data-plugin="${CSS.escape(m.name)}"]`)) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = fileUrl(m.name, m.css, H.agent); l.dataset.plugin = m.name; document.head.append(l); }
    await script(fileUrl(m.name, m.entry, H.agent), m.name).catch(() => H.bad.set(m.name, 'load'));
    H.here.add(m.name); ping();
  })());
}
const forget = n => { document.querySelector(`script[data-plugin="${CSS.escape(n)}"]`)?.remove(); delete H.got[n]; H.here.delete(n); H.bad.delete(n); H.pages.delete(n); };

export async function pluginPage(A, r, el, name) {
  await Promise.all([A.css('abilities'), A.css('plugin')]);
  A.bar('');
  const agent = abAgent(A); H.A = A; H.agent = agent;
  A.crumb(friendly(name || 'Plugin'));
  if (!A.isAdmin()) { el.innerHTML = `<div class="card">${empty('Only admins open plugins', 'Ask an admin of aqeelOS', 'lock')}</div>`; return; }
  el.innerHTML = head(esc(friendly(name))) + `<section class="card">${preCard('Opening the plugin')}</section>`;
  let root = null; const again = () => { root?.unmount(); root = null; return pluginPage(A, r, el, name); };
  const wrong = why => { if (!r.alive()) return; el.innerHTML = head(`${esc(friendly(name))} did not open`) + stateCard('', `${esc(sentence(why))} Nothing was changed.`, tryAgain() + btn('All Plugins', { href: A.href('abilities', 'plugins') })); el.querySelector('[data-retry]').onclick = () => { forget(name); again(); }; };
  let list; try { list = (await A.ui('/plugin-list', { q: { agent } }))?.plugins || []; } catch (e) { wrong(alone(e.message)); return; }
  if (!r.alive()) return;
  const m = list.find(x => x.name === name);
  if (!m || !m.entry) { el.innerHTML = `<div class="card">${empty(m ? 'This plugin has no page of its own' : `${A.agentName(agent)} does not have this plugin`, m ? 'It adds tools or skills only' : 'It may be uninstalled or turned off', 'bolt', '', btn('All Plugins', { href: A.href('abilities', 'plugins') }))}</div>`; return; }
  try { await react(); await bundle(m); } catch (e) { wrong(WHY[e.message] || e.message); return; }
  if (!r.alive()) return;
  if (errOf(name)) { wrong(WHY[errOf(name)]); return; }
  A.crumb(nameOf(m));
  const pick = agentPick(A, agent, a => { abAgent(A, a); again(); }), own = OWN[name];
  el.innerHTML = head(esc(nameOf(m)), esc(alone(m.description || '')), 'This page comes with the plugin. It works with the agent picked here.') + `<div class="ab-ctl">${pick.html}</div>`
    + (own ? note(`aqeelOS has its own page for this: <a class="txtlink" href="${A.href(own[0], own[1])}">${own[2]}</a>`, 'info', '') : '') + '<div class="pg-host" id="pg-host"></div>';
  pick.wire?.(el);
  const h = window.React.createElement; root = window.ReactDOM.createRoot(el.querySelector('#pg-host')); root.render(h(H.B, { name }, h(H.View, { name, again: () => { forget(name); again(); } })));
  return () => { root?.unmount(); root = null; };
}

// ---------- what a plugin's script reads
function sdk() {
  if (H.SDK) return;
  const R = window.React, RD = window.ReactDOM, h = R.createElement, { useState, useEffect, useCallback, useMemo, useRef, useContext, createContext, useSyncExternalStore } = R, A = () => H.A;
  const strip = (p, ...k) => { const o = { ...p }; for (const x of k) delete o[x]; return o; };
  const authedFetch = (u, init = {}) => { const hd = new Headers(init.headers || {}); hd.set('x-hui', '1'); return fetch(mapUrl(u, H.agent), { ...init, headers: hd, credentials: 'same-origin' }); };
  const fetchJSON = async (u, init) => { const x = await authedFetch(u, init), txt = await x.text(); if (!x.ok) throw Error(x.status + ': ' + txt); try { return txt ? JSON.parse(txt) : null; } catch (e) { return txt; } };
  const buildWsUrl = async (path, params) => { const u = mapUrl(path, H.agent), q = new URLSearchParams(params || {}).toString(); return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + u + (q ? (u.includes('?') ? '&' : '?') + q : ''); };
  const said = new Set(), once = (k, t) => { if (!said.has(k)) { said.add(k); console.warn('[plugins] ' + t); } };
  function useToast() { const [t, set] = useState(null); const showToast = useCallback((message, type) => { set({ message: String(message), type }); A().toast(String(message), type === 'error' ? 'neg' : undefined); }, []); return { toast: t, showToast }; }
  function useConfirmDelete({ onDelete } = {}) {
    const [pid, setPid] = useState(null), [busy, setBusy] = useState(false), ref = useRef(onDelete); ref.current = onDelete;
    return { pendingId: pid, isOpen: pid !== null, isDeleting: busy, requestDelete: id => setPid(id), cancel: () => { if (!busy) setPid(null); },
      confirm: async () => { if (pid === null) return; setBusy(true); try { await ref.current?.(pid); setPid(null); } catch (e) { A().toast(alone(e?.message || 'It could not be deleted'), 'neg'); } finally { setBusy(false); } } };
  }
  const kids = c => (typeof c === 'string' || typeof c === 'number' ? h('span', null, c) : c);
  const KIND = { default: 'btn-dark', primary: 'btn-dark', destructive: 'btn-danger', ghost: 'btn-ghost', link: 'btn-ghost' };
  const Button = p => h('button', { type: 'button', ...strip(p, 'variant', 'size', 'asChild', 'loading'), className: cn('btn', KIND[p.variant || 'default'], p.size === 'icon' && 'pg-icon', p.loading && 'busy', p.className) }, R.Children.map(p.children, kids));
  const TONE = { destructive: 'neg', success: 'pos', warning: 'cau' };
  const Badge = p => h('span', { ...strip(p, 'variant'), 'data-tone': TONE[p.variant], className: cn('tag', p.className) }, p.children);
  const part = (cls, el = 'div') => p => h(el, { ...p, className: cn(cls, p.className) }, p.children);
  const Card = part('card pg-card'), CardHeader = part('pg-card-h'), CardTitle = part('pg-card-t', 'h3'), CardDescription = part('pg-card-d', 'p'), CardContent = part('card-body'), CardFooter = part('card-foot');
  const Input = p => h('input', { ...strip(p, 'children'), className: cn('input', p.className) }), Textarea = p => h('textarea', { rows: 4, ...strip(p, 'children'), className: cn('input', p.className) }), Label = part('pg-label', 'label');
  const Checkbox = p => h('input', { type: 'checkbox', ...strip(p, 'onCheckedChange', 'checked', 'children'), checked: p.checked === undefined ? undefined : !!p.checked, className: cn('pg-check', p.className), onChange: e => { p.onCheckedChange?.(e.target.checked); p.onChange?.(e); } });
  const Switch = p => { const [own, set] = useState(!!p.defaultChecked), on = p.checked !== undefined ? !!p.checked : own; return h('button', { type: 'button', role: 'switch', ...strip(p, 'onCheckedChange', 'checked', 'defaultChecked', 'children'), 'aria-checked': on, className: cn('sw', p.className), onClick: () => { if (p.checked === undefined) set(!on); p.onCheckedChange?.(!on); } }, h('i')); };
  // a native list, shown as this app's own picker (app.js turns every select into one); the button is told when the value changes in code
  function Select(p) {
    const ref = useRef(null), { onValueChange, onChange, className, children, placeholder } = p; useEffect(() => { const s = ref.current; if (s) s.value = s.value; });
    return h('span', { className: cn('pg-select', className) }, h('select', { ...strip(p, 'onValueChange', 'onChange', 'className', 'children', 'placeholder'), ref, className: 'input', onChange: e => { if (onValueChange) onValueChange(e.target.value); else onChange?.(e); } }, placeholder != null ? h('option', { value: '', disabled: true }, placeholder) : null, children));
  }
  const SelectOption = p => h('option', p, p.children);
  const Separator = p => h('div', { role: 'separator', ...strip(p, 'orientation', 'decorative'), className: cn('pg-sep', p.orientation === 'vertical' && 'v', p.className) });
  const TabsCtx = createContext(null);
  function Tabs(p) { const [own, setOwn] = useState(p.defaultValue), value = p.value !== undefined ? p.value : own, set = v => { if (p.value === undefined) setOwn(v); p.onValueChange?.(v); }; return h(TabsCtx.Provider, { value: { value, set } }, h('div', { className: cn('pg-tabs', p.className) }, p.children)); }
  const TabsList = p => h('div', { className: cn('seg', p.className), role: 'tablist' }, p.children);
  function TabsTrigger(p) { const c = useContext(TabsCtx); return h('button', { type: 'button', role: 'tab', 'aria-selected': c?.value === p.value, disabled: p.disabled, className: p.className, onClick: () => c?.set(p.value) }, p.children); }
  function TabsContent(p) { const c = useContext(TabsCtx); return c?.value === p.value ? h('div', { role: 'tabpanel', className: p.className }, p.children) : null; }
  const DlgCtx = createContext(null);
  function Dialog(p) { const [own, setOwn] = useState(!!p.defaultOpen), open = p.open !== undefined ? !!p.open : own, set = v => { if (p.open === undefined) setOwn(v); p.onOpenChange?.(v); }; return h(DlgCtx.Provider, { value: { open, set } }, p.children); }
  const asBtn = (p, on) => (p.asChild && R.isValidElement(p.children) ? R.cloneElement(p.children, { onClick: e => { p.children.props.onClick?.(e); on(); } }) : h(Button, { ...strip(p, 'asChild'), onClick: e => { p.onClick?.(e); on(); } }, p.children));
  function DialogTrigger(p) { const c = useContext(DlgCtx); return asBtn(p, () => c?.set(true)); }
  function DialogClose(p) { const c = useContext(DlgCtx); return asBtn({ variant: 'ghost', ...p }, () => c?.set(false)); }
  function DialogContent(p) {
    const c = useContext(DlgCtx), box = useRef(null);
    useEffect(() => {
      if (!c?.open) return; const back = document.activeElement;
      const key = e => { if (e.key === 'Escape') { e.stopPropagation(); c.set(false); } }; document.addEventListener('keydown', key, true);
      const t = setTimeout(() => (box.current?.querySelector('input:not([type=checkbox]),textarea,.btn-dark') || box.current)?.focus(), 40);
      return () => { document.removeEventListener('keydown', key, true); clearTimeout(t); back?.focus?.(); };
    }, [c?.open]);
    if (!c?.open) return null;
    return RD.createPortal(h('div', { className: 'pg-host pg-layer' }, h('div', { className: 'scrim', onClick: () => c.set(false) }),
      h('div', { ref: box, tabIndex: -1, role: 'dialog', 'aria-modal': 'true', className: cn('pg-dlg', p.className) }, h('button', { type: 'button', className: 'icbtn pg-x', 'aria-label': 'Close', onClick: () => c.set(false), dangerouslySetInnerHTML: { __html: icon('x') } }), p.children)), document.body);
  }
  const DialogHeader = part('pg-dlg-h'), DialogTitle = part('pg-dlg-t', 'h2'), DialogDescription = part('pg-card-d', 'p'), DialogFooter = part('pg-dlg-f');
  const ConfirmDialog = p => h(Dialog, { open: !!p.open, onOpenChange: o => { if (!o) p.onCancel?.(); } }, h(DialogContent, { className: 'sm' }, h(DialogHeader, null, h(DialogTitle, null, p.title), p.description ? h(DialogDescription, null, p.description) : null), p.children,
    h(DialogFooter, null, h(Button, { variant: 'outline', onClick: () => p.onCancel?.() }, p.cancelLabel || 'Cancel'), h(Button, { variant: p.destructive ? 'destructive' : 'default', loading: !!(p.loading || p.isDeleting), disabled: !!(p.loading || p.isDeleting), onClick: () => p.onConfirm?.() }, p.confirmLabel || 'Confirm'))));
  const Toast = () => null;   // toasts show through this app's own (useToast)
  const Spinner = p => h('span', { className: cn('wring', p.className), style: { '--sz': '16px' }, role: 'status', 'aria-label': 'Working' });
  const Skeleton = p => h('div', { className: cn('sk pg-sk', p.className), style: p.style });
  const NONE = [];
  function PluginSlot(p) { const l = useSyncExternalStore(sub, () => H.slots.get(p.name) || NONE); return l.length ? h(R.Fragment, null, ...l.map(e => h(B, { key: e.plugin, name: e.plugin }, h(e.component)))) : p.fallback ?? null; }
  const Err = p => h('div', { className: 'st-card', role: 'alert' }, h('h3', null, 'This part of the plugin stopped'), h('p', null, sentence(p.msg)), h('div', { className: 'nd-acts' }, h(Button, { variant: 'outline', onClick: p.retry }, 'Try Again')));
  class B extends R.Component {
    constructor(p) { super(p); this.state = { err: null }; }
    static getDerivedStateFromError(err) { return { err }; }
    componentDidCatch(e) { console.warn('[plugins]', this.props.name, e); }
    render() { const e = this.state.err; return e ? h('section', { className: 'card' }, h(Err, { msg: String(e?.message || e).slice(0, 300), retry: () => this.setState({ err: null }) })) : this.props.children; }
  }
  function View(p) { const C = useSyncExternalStore(sub, () => H.pages.get(p.name) || null), bad = useSyncExternalStore(sub, () => errOf(p.name)); return C ? h(C) : h('section', { className: 'card' }, h(Err, { msg: WHY[bad || 'start'], retry: p.again })); }
  H.B = B; H.View = View;
  const base = { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter, Badge, Button, Checkbox, Switch, ConfirmDialog, Dialog, DialogTrigger, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Textarea, Label, Select, SelectOption, Separator, Tabs, TabsList, TabsTrigger, TabsContent, Toast, Spinner, Skeleton, PluginSlot };
  // a part this app does not have shows what is inside it, and says so once in the console
  const known = new Set(Object.keys(base)), skip = new Set(['then', 'toJSON', '$$typeof', 'prototype', 'constructor']);
  const components = new Proxy(base, { get: (t, k) => (typeof k !== 'string' || skip.has(k) || k in t ? t[k] : (t[k] = pp => { once('c:' + k, 'aqeelOS has no "' + k + '" part; showing what is inside it.'); return h(R.Fragment, null, pp?.children ?? null); })), has: (t, k) => known.has(k) });
  const api = new Proxy({ getStatus: () => fetchJSON('/api/status') }, { get: (t, k) => (typeof k !== 'string' || skip.has(k) || k in t ? t[k] : () => { once('a:' + k, 'the engine call "' + k + '" is not available in aqeelOS.'); return Promise.reject(Error('Not available here.')); }) });
  const I18N = Object.freeze({ t: Object.freeze({}), locale: 'en', setLocale: () => {} });
  const SLOTS = new Set(['backdrop', 'header-left', 'header-right', 'header-banner', 'sidebar', 'pre-main', 'post-main', 'footer-left', 'footer-right', 'overlay', ...['sessions', 'analytics', 'logs', 'cron', 'skills', 'plugins', 'config', 'env', 'docs', 'chat'].flatMap(s => [s + ':top', s + ':bottom'])]);
  window.__HERMES_PLUGINS__ = {
    register(name, C) { H.bad.delete(String(name)); H.pages.set(String(name), C); ping(); },
    // the engine's order is (plugin, slot, part); a slot name given first is taken the other way round
    registerSlot(a, b, C) { let [plugin, slot] = [String(a), String(b)]; if (SLOTS.has(plugin) && !SLOTS.has(slot)) [plugin, slot] = [slot, plugin]; H.slots.set(slot, [...(H.slots.get(slot) || []).filter(e => e.plugin !== plugin), { plugin, component: C }]); ping(); },
  };
  H.SDK = window.__HERMES_PLUGIN_SDK__ = { sdkVersion: '1.1.0', React: R, hooks: { useState, useEffect, useCallback, useMemo, useRef, useContext, createContext, useToast, useConfirmDelete }, api, fetchJSON, authedFetch, buildWsUrl, buildWsAuthParam: async () => ['ticket', ''], components,
    utils: { cn, timeAgo: ms => ago(Number(ms)), isoTimeAgo: iso => ago(iso) }, useI18n: () => I18N };
}
