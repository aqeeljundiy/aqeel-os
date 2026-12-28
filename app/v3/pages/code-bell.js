// Code outside its own page (board "Where every part of Code goes", 28 Dec 2026): the bell says which of your Code chats wait
// for a yes and which finished, and the one search finds your projects and chats. Both read the copy aqeelOS keeps
// (/ui/code/work/now and /ui/code/work), so they also work while the computer is off. frame.js and chat-search.js use this.
import { icon } from '../icons.js';
import { esc, alone, when } from '../fmt.js';

const KEY = 'aq3-cn-heard', heard = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
const box = (ic, tone) => `<span class="icbox"${tone ? ` data-tone="${tone}"` : ''}>${icon(ic)}</span>`;
const titleOf = c => alone(String(c.title || '').trim() || 'New chat');
export const codeId = x => `code|${x.chat}|${x.at}`;
// taken out of the bell on this device; the chat itself stays unread until it is opened
export function hear(ids) { try { localStorage.setItem(KEY, JSON.stringify([...new Set([...heard(), ...ids])].slice(-200))); } catch (e) { /* private mode */ } }

// { waits, done } as the bell shows them. null: no answer, so what is shown stays
export async function codeNow(A) {
  const d = await A.ui('/code/work/now', { fresh: true }).catch(e => (e.status === 404 || e.status === 403 ? { chats: [] } : null)); if (!d) return null;
  const gone = new Set(heard()), l = (d.chats || []).map(c => ({ ...c, id: codeId(c), kind: 'code', chatTitle: titleOf(c), href: A.href('code', 'build', c.project, c.chat) }));
  // the chat you are looking at says it itself
  const here = c => !document.hidden && location.hash.startsWith(c.href);
  return {
    waits: l.filter(c => c.state === 'you').map(c => ({ ...c, title: 'Code needs your yes', text: `${c.chatTitle}, in ${c.name}` })),
    done: l.filter(c => c.state !== 'you' && !gone.has(c.id) && !here(c)).map(c => ({ ...c, t: c.at, go: c.href, label: 'Open the Chat', kind: c.state === 'failed' ? 'warn' : 'pos', title: c.state === 'failed' ? 'Code could not finish' : 'Code is done', text: `${c.chatTitle}, in ${c.name}` })),
  };
}

// what the search finds: projects first, then chats, newest first
export async function findCode(A, q, matches, once) {
  const d = await once('code', () => A.ui('/code/work')), out = [], many = (d.computers || []).length > 1;
  for (const pc of d.computers || []) for (const p of pc.projects || []) {
    if (matches(q, p.name)) out.push({ at: 1e15 + (p.at || 0), label: p.name, sub: `Project${many ? ` on ${pc.name}` : ' in Code'}`, lead: box('folder'), date: p.at ? when(p.at) : '', href: A.href('code', 'build', p.id) });
    for (const c of p.chats || []) if (c.n && matches(q, titleOf(c))) out.push({ at: c.at || 0, label: titleOf(c), sub: `Code chat in ${p.name}`, lead: box('website'), date: c.at ? when(c.at) : '', href: A.href('code', 'build', p.id, c.id) });
  }
  return out.sort((x, y) => y.at - x.at);
}

export const waitRow = (x, i) => `<div class="st-item st-code" data-cw="${i}">${box('key', 'cau')}<div class="st-body"><div class="st-top"><b>${esc(x.title)}</b><small class="num">Now</small></div><p>${esc(x.text)}</p><div class="st-acts"><button class="btn btn-sm" type="button" data-opencode data-mainb>Open the Chat</button></div></div></div>`;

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
