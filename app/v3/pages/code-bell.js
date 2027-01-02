// Code outside its own page (board "Where every part of Code goes", 28 Dec 2026): the bell says which of your Code chats wait
// for attention and which finished. Names come from the authorized list. Only the computer searches messages.
import { waitIcon, waitLabel, waitingAge } from './chat-bell.js';
import { icon } from '../icons.js';
import { esc, alone, t as millis } from '../fmt.js';

// The server reports zero for an older helper. A server from before these
// checks omits both fields. A live local chat can answer before the server.
export function updateNeeded(pc, data) {
  if (pc?.requiredProtocol > (pc.protocol || 0)) return 'Code updates itself on this computer within half an hour. Then you can go on.';
  if (!pc || pc.off) return '';
  if (!pc.here && (pc.sendVersion == null || pc.reviewVersion == null))
    return 'Update the aqeelOS server to send and review changes safely.';
  const source = data || pc;
  if (!data && pc.here && source.sendVersion == null) return '';
  if (source.sendVersion !== 1 || source.reviewVersion !== 1)
    return 'Update Code on ' + (pc.here ? 'this computer' : pc.name || 'the project computer') + ' to send and review changes safely.';
  return '';
}

const KEY = 'aq3-cn-heard', heard = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
// the chat an address opens, with or without the computer it is on behind it
export const sameChat = (a, b) => a.split('/').slice(0, 5).join('/') === b.split('/').slice(0, 5).join('/');
const box = (ic, tone) => `<span class="icbox"${tone ? ` data-tone="${tone}"` : ''}>${icon(ic)}</span>`;
const titleOf = c => alone(String(c.title || '').trim() || 'New chat');
const codeId = x => `code|${x.pc}|${x.project}|${x.chat}|${x.since || x.at}`;
const describe = (A, c) => ({ ...c, id: codeId(c), kind: 'code', chatTitle: c.chatTitle || titleOf(c), href: A.href('code', 'build', c.project, c.chat, 'on', c.pc) });
export function codeWaits(A, rows) {
  const by = new Map();
  for (const row of rows) {
    if (row.state !== 'you' || row.archived) continue;
    const c = describe(A, row), reason = waitLabel(c.waitReason);
    by.set(JSON.stringify([c.pc, c.project, c.chat]), { ...c, title: reason, reason, text: [c.chatTitle, c.name, c.computer].filter(Boolean).join(' · ') });
  }
  return [...by.values()];
}
export function listWaits(A, computers) {
  const rows = [];
  for (const pc of computers) if (pc.on && !pc.denied && (!pc.off || pc.here)) for (const p of pc.projects || []) if (!p.archived) {
    for (const c of p.chats || []) if (!c.archived && c.busy === 'waiting') rows.push({ pc: pc.id, computer: pc.name, project: p.id, name: p.name, chat: c.id, title: c.title, at: c.at, state: 'you', waitReason: c.waitReason, since: c.since });
  }
  return codeWaits(A, rows);
}
// taken out of the bell on this device; the chat itself stays unread until it is opened
export function hear(ids) { try { localStorage.setItem(KEY, JSON.stringify([...new Set([...heard(), ...ids])].slice(-200))); } catch (e) { /* private mode */ } }

// { waits, done } as the bell shows them. null: no answer, so what is shown stays
export async function codeNow(A) {
  const d = await A.ui('/code/work/now', { fresh: true }).catch(e => (e.status === 404 || e.status === 403 ? { chats: [] } : null)); if (!d) return null;
  const gone = new Set(heard()), l = (d.chats || []).map(c => describe(A, c));
  // the chat you are looking at says it itself
  const here = c => !document.hidden && sameChat(location.hash, c.href);
  return {
    waits: codeWaits(A, l),
    done: l.filter(c => c.state !== 'you' && !gone.has(c.id) && !here(c)).map(c => ({ ...c, t: c.at, go: c.href, label: 'Open the Chat', kind: c.state === 'failed' ? 'warn' : 'pos', title: c.state === 'failed' ? 'Code could not finish' : 'Code is done', text: `${c.chatTitle}, in ${c.name}` })),
  };
}

export const searchDay = at => {
  const d = new Date(millis(at)); if (!at || !Number.isFinite(+d)) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};
// Fetch authorization on every search. The browser may have an earlier list, even
// after a computer has been removed. Only join excerpts to this reading's chat ids.
export async function findCode(A, q, matches, signal) {
  const viewer = A.me, d = await A.ui('/code/work', { fresh: true, signal });
  const still = () => A.me === viewer && !signal?.aborted && A.can('code/build');
  if (!still()) return [];
  const out = [], notes = [], here = A.codeRows?.()?.computers?.find(x => x.here);
  await Promise.all((d.computers || []).filter(pc => !pc.off && !pc.denied).map(async pc => {
    const local = here?.id === pc.id && here.on, computer = pc.name || 'Computer';
    const projects = local ? here.projects : pc.projects, rows = [], allowed = new Map();
    for (const p of projects || []) {
      if (p.archived || p.denied) continue;
      if (matches(q, p.name)) rows.push({ at: 1e15 + (p.at || 0), label: p.name, sub: 'Project · ' + computer, lead: box('folder'), date: searchDay(p.at), href: A.href('code', 'build', p.id, 'resume', 'on', pc.id) });
      for (const c of p.chats || []) {
        if (c.archived || c.temporary || c.denied) continue;
        const hit = { at: c.at || 0, label: titleOf(c), sub: p.name + ' · ' + computer, lead: box('website'), date: searchDay(c.at), href: A.href('code', 'build', p.id, c.id, 'on', pc.id) };
        allowed.set(JSON.stringify([p.id, c.id]), hit);
        if (matches(q, hit.label)) rows.push(hit);
      }
    }
    if (!pc.on && !local) notes.push(computer + ' is offline. Messages on it were not searched.');
    else {
      const abort = new AbortController(), stop = () => abort.abort(), timer = setTimeout(stop, 4800);
      signal?.addEventListener('abort', stop, { once: true });
      try {
        const result = local ? await (await import('./code-api.js')).C.api(here, '/chat/search', { q }, { signal: abort.signal })
          : await A.ui('/code/work/ask', { body: { pc: pc.id, route: '/api/workspace/chat/search', body: { q } }, signal: abort.signal });
        if (!Array.isArray(result?.hits)) throw Error('Unavailable');
        for (const x of result.hits.slice(0, 24)) {
          const hit = allowed.get(JSON.stringify([x.project, x.chat]));
          if (hit && typeof x.snippet === 'string') rows.push({ ...hit, at: x.at, date: searchDay(x.at), snippet: x.snippet.slice(0, 226), index: x.i });
        }
        if (result.partial) notes.push('Only part of the history on ' + computer + ' was searched.');
      } catch (e) {
        if (signal?.aborted || [401,403,404].includes(e.status)) return;
        notes.push('Could not search messages on ' + computer + '.');
      } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
    }
    if (still()) out.push(...rows);
  }));
  if (!still()) return [];
  out.notes = notes;
  return out.sort((x, y) => !!x.snippet - !!y.snippet || y.at - x.at);
}

export const waitRow = (x, i) => `<div class="st-item st-code" data-cw="${i}">${box(waitIcon(x.waitReason), 'cau')}<div class="st-body"><div class="st-top"><b>${esc(x.title)}</b><small class="num">${waitingAge(x.since)}</small></div><p>${esc(x.text)}</p><div class="st-acts"><button class="btn btn-sm" type="button" data-opencode data-mainb>Open the Chat</button></div></div></div>`;

// a note outside aqeelOS when its window is not in front, and a short sound with it: Preferences, on this device only
const set = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
export const alertsOn = () => set('aq3-cn-notify') !== '0' && 'Notification' in window && Notification.permission === 'granted';
export const soundOn = () => set('aq3-cn-sound') === '1';
export async function setAlerts(A, on) {
  if (on && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
  try { localStorage.setItem('aq3-cn-notify', on ? '1' : '0'); } catch (e) { /* private mode */ }
  if (on && !alertsOn()) A.toast('This browser blocks notifications from aqeelOS. Allow them next to the address.', 'neg');
}
export const setSound = on => { try { localStorage.setItem('aq3-cn-sound', on ? '1' : '0'); } catch (e) { /* private mode */ } if (on) chime(); };
function chime() { try { const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(.08, a.currentTime); g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + .4); o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + .4); } catch (e) { /* no sound here */ } }
export function tellOutside(A, x) {
  if (document.hasFocus() && !document.hidden) return false;
  if (soundOn()) chime();
  if (!alertsOn()) return false;   // then the note inside aqeelOS says it
  try { const n = new Notification(x.title, { body: x.text, tag: 'aq-' + x.id }); n.onclick = () => { focus(); A.go(x.href); n.close(); }; return true; } catch (e) { return false; }
}
