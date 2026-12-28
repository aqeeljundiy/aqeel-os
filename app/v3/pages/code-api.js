// Where Code's projects and chats come from (28 Dec 2026, board page "08 Code"): the person's own computers, in one list.
// Two ways to reach a computer, and the pages do not need to know which one is used:
// - in the aqeelOS app, this computer directly: a hidden page of its own server (code/link.html) passes requests on
// - any other computer, or any browser: through aqeelOS (/ui/code/work, app/code-work.mjs), which also keeps a copy of the
//   chats, so they can be read, and written to, while the computer is off.
// C.computers: [{id, name, os, here, on, off, last, version, projects, waiting}]; projects carry their chats without messages.
import { esc } from '../fmt.js';

const PORT = globalThis.aqDesktop?.port === 4331 ? 4331 : 4321;   // an install's own build of the app runs Code on a port of its own
export const APP = 'http://127.0.0.1:' + PORT;
export const desk = () => !!window.aqDesktop;
export const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)) || matchMedia('(hover:none) and (pointer:coarse)').matches;
export const isMac = () => /Mac/i.test(navigator.platform || navigator.userAgent);
const W = '/api/workspace';
const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
export { store };

let A = null, frame = null, seq = 0, users = 0, tick = 0, slow = 0, helloAt = 0, pairing = false;
const waits = new Map(), subs = new Set();
const fail = (status, msg) => Object.assign(Error(msg || 'It did not answer'), { status });

export const C = {
  computers: [],
  // 'load' until the first answer; 'on'; 'fail' when nothing answered (err says what); 'old' when this computer still runs a Code from before
  state: 'load', err: null, hello: null,
  get here() { return this.computers.find(c => c.here) || null; },
  on(fn) { subs.add(fn); return () => subs.delete(fn); },
  // something changed on this computer: its list is read again with the next refresh
  touch(pc) { told.set(pc.id, { ...told.get(pc.id), from: Date.now(), dirty: true }); },
  // the computer to show: the one chosen on this device, else this one, else the one used last
  get pc() { const id = store.get('aq3-cn-pc', ''), l = this.computers; return l.find(c => c.id === id) || this.here || [...l].sort((a, b) => (b.on - a.on) || (b.last || 0) - (a.last || 0))[0] || null; },
  choose(id) { store.set('aq3-cn-pc', id); changed(); },
  project(id) { for (const pc of this.computers) { const p = (pc.projects || []).find(x => x.id === id); if (p) return { pc, p }; } return null; },
  // one request of a computer: route is '/chat?…' (its workspace) or '/api/…'. With no body it reads. raw: {type, bytes, name}
  async api(pc, route, body, o = {}) {
    const full = route.startsWith('/api/') ? route : W + route;
    const x = pc.here ? await direct(full, body, o) : await relay(pc, full, body, o);
    if (body !== undefined && CHANGES.test(full)) C.touch(pc);
    if (o.raw) return x;
    if (x.bytes) return x;
    return x.json;
  },
  // a picture or a file of a project as an address this page can show; the caller lets it go with URL.revokeObjectURL
  async blob(pc, route) { const x = await this.api(pc, route, undefined, { raw: true }); if (!x.bytes) throw fail(500, 'That is not a file'); return URL.createObjectURL(new Blob([x.bytes], { type: x.type || 'application/octet-stream' })); },
  // one chat with its messages: from the computer while it is on, else the copy aqeelOS keeps
  async chat(pc, projectId, chatId, max = 400) {
    const copy = async () => ({ ...(await A.ui('/code/work/chat', { q: { pc: pc.id, chat: chatId } })), copy: true });
    if (!pc.on) return copy();
    const ask = this.api(pc, `/chat?projectId=${projectId}&chatId=${chatId}&max=${max}`); if (pc.here) return ask;
    // a computer that is slow to answer, or that just went off: the kept copy shows after 4 s, so nobody waits for it
    const x = await Promise.race([ask.catch(e => { if (e.status === 404 || e.status === 400) throw e; return null; }), new Promise(r => setTimeout(r, 4000))]);
    return x || copy().then(c => (c.missing ? ask : c));
  },
  // a message for a computer that is off: it waits in aqeelOS and starts when the computer is on again
  wait(pc, m) { return A.ui('/code/work/wait', { body: { pc: pc.id, ...m } }).then(x => { pc.waiting = [...(pc.waiting || []), x]; changed(); return x; }); },
  unwait(pc, id) { return A.ui('/code/work/cancel', { body: { pc: pc.id, id } }).then(x => { pc.waiting = (pc.waiting || []).filter(w => w.id !== id); changed(); return x; }); },
  refresh, reload: () => { frame?.remove(); frame = null; C.state = 'load'; C.err = null; changed(); open(); return refresh(true); },
  start, stop, hold: rect => frame && post({ aq: 'stage', rect }),
};

const changed = () => { for (const f of subs) { try { f(); } catch (e) { console.error(e); } } };

// ---------- this computer, through its own hidden page
const post = m => frame?.contentWindow?.postMessage(m, APP);
function open() {
  if (!desk() || frame) return;
  frame = Object.assign(document.createElement('iframe'), { title: 'Code on this computer', src: APP + '/link', allow: 'local-network-access; clipboard-read; clipboard-write' });
  frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1; frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  frame.addEventListener('load', () => post({ aq: 'hello' }));
  document.body.append(frame);
}
globalThis.addEventListener?.('message', async e => {
  if (e.origin !== APP || !frame || e.source !== frame.contentWindow || !e.data?.cba) return; const m = e.data;
  if (m.type === 'reply') { const w = waits.get(m.id); if (w) { waits.delete(m.id); w(m); } return; }
  if (m.type === 'hello' && m.link) {
    C.hello = m; helloAt = Date.now();
    if (!m.paired && !pairing) {   // the first time on this computer: its key comes from the person who is signed in here
      pairing = true;
      try { const x = await A.ui('/code/pair', { body: { name: isMac() ? 'Mac' : /Win/i.test(navigator.platform) ? 'Windows PC' : 'Computer' } }); post({ aq: 'pair', token: x.token, base: location.origin }); }
      catch (er) { pairing = false; A.toast('Pairing did not work: ' + er.message, 'neg'); }
    }
    refresh(true); return;
  }
  if (m.type === 'paired') { pairing = false; A.toast(m.ok ? 'This computer is paired with aqeelOS' : 'Pairing did not work: ' + (m.error || 'no reason given') + '. Start the app again.', m.ok ? '' : 'neg'); refresh(true); }
});
function direct(route, body, { signal, raw, ms = 180000 } = {}) {
  if (!C.hello) return Promise.reject(fail(0, 'Code on this computer has not answered yet'));
  const id = ++seq;
  return new Promise((ok, no) => {
    const end = f => { clearTimeout(t); signal?.removeEventListener('abort', stop); f(); };
    const stop = () => { waits.delete(id); post({ aq: 'stop', id }); end(() => no(Object.assign(Error('Stopped'), { name: 'AbortError' }))); };
    const t = setTimeout(() => { waits.delete(id); end(() => no(fail(0, 'Code on this computer did not answer'))); }, ms);
    if (signal?.aborted) return stop(); signal?.addEventListener('abort', stop);
    waits.set(id, m => end(() => (!m.status || m.status >= 400 ? no(fail(m.status, m.json?.error)) : ok(m.data ? { bytes: m.data, type: m.mime, seq: m.seq, name: m.name } : { json: m.json, raw }))));
    post({ aq: 'call', id, route, ...(body === undefined ? {} : { body }) });
  });
}
async function relay(pc, route, body, { signal } = {}) {
  const r = await A.ui('/code/work/ask', { body: { pc: pc.id, route, ...(body === undefined ? {} : { body }) }, signal, raw: true }).catch(e => { let m = e.message; try { m = JSON.parse(m).error || m; } catch (x) { /* plain words */ } if (e.status === 503 || e.status === 504) refresh(true); throw fail(e.status || 0, m); });
  const type = r.headers.get('x-code-type');
  return type ? { bytes: await r.arrayBuffer(), type, seq: Number(r.headers.get('x-frame-seq')) || 0, name: r.headers.get('content-disposition') || '' } : { json: await r.json() };
}

// ---------- the list: this computer every few seconds, the others every 15 s (aqeelOS knows a change within seconds)
let over = null, live = null, asking = null;
// after a change made here, the list is read from that computer itself: the copy in aqeelOS follows some seconds later
const told = new Map(), CHANGES = /^\/api\/workspace\/(chat|project|agent|team|compare|git|publish|deploy)(\/|\?|$)/, AHEAD = 12000;
const osWord = os => (os === 'darwin' ? 'Mac' : os === 'linux' ? 'computer' : 'PC');
export const pcName = pc => (!pc ? '' : pc.here ? 'This ' + osWord(pc.os) : pc.name || osWord(pc.os));
function merge() {
  const l = (over?.computers || []).map(c => ({ ...c, here: false }));
  for (const c of l) {
    const t = c.on && told.get(c.id); if (!t?.projects) continue;
    if (Date.now() - t.from < AHEAD) { c.projects = t.projects; continue; }
    // temporary chats are never copied to aqeelOS: those of the last reading stay in the list
    const temp = new Map(t.projects.map(p => [p.id, p.chats.filter(x => x.temporary)]).filter(x => x[1].length));
    if (temp.size) c.projects = (c.projects || []).map(p => (temp.has(p.id) ? { ...p, chats: [...temp.get(p.id), ...p.chats] } : p));
  }
  if (live) {
    let me = l.find(c => c.id === C.hello?.device);
    if (!me) { me = { id: C.hello?.device || 'here', name: 'This computer', waiting: [] }; l.unshift(me); }
    Object.assign(me, { here: true, on: true, off: false, os: live.os || me.os, version: C.hello?.version || me.version, projects: live.projects });
  }
  C.computers = l;
}
function refresh(now) {
  // a change made while the list was being read is not in that reading yet
  if (asking) return [...told.values()].some(t => t.dirty) ? asking.then(() => refresh(now)) : asking;
  return asking = (async () => {
    const jobs = [];
    for (const [id, t] of told) {
      if (id === C.hello?.device || id === 'here') { t.dirty = false; continue; }
      const pc = C.computers.find(c => c.id === id); if (!pc?.on || !(t.dirty || (Date.now() - t.from < AHEAD && Date.now() - t.at > 4000))) { t.dirty = false; continue; }
      t.dirty = false; jobs.push(relay(pc, W + '/list').then(x => { t.projects = x.json.projects; t.at = Date.now(); }).catch(() => {}));
    }
    if (C.hello) jobs.push(direct(W + '/list', undefined, { ms: 12000 }).then(x => { live = x.json; }).catch(e => { if (e.status === 0) { C.hello = null; live = null; frame?.remove(); frame = null; open(); } C.err = e; }));
    if (now || Date.now() - slow > (C.hello ? 15000 : 4500) || !over) { slow = Date.now(); jobs.push(A.ui('/code/work', { fresh: true }).then(x => { over = x; }).catch(e => { if (!over) C.err = e; })); }
    await Promise.all(jobs);
    const was = JSON.stringify([C.state, C.computers]);
    if (over || live) { merge(); C.state = 'on'; C.err = null; } else if (C.err && C.state === 'load') C.state = 'fail';
    if (JSON.stringify([C.state, C.computers]) !== was) changed();
  })().finally(() => { asking = null; });
}
// how long this computer has been asked for without an answer: after 9 s the page says that Code is not running here
export const silent = () => desk() && !C.hello && Date.now() - openedAt > 9000;
let openedAt = 0;
function start(a) {
  A = a; users++;
  if (users > 1) return;
  if (!frame) openedAt = Date.now();
  open(); refresh(true);
  clearInterval(tick);
  tick = setInterval(() => { if (document.visibilityState === 'hidden' && Date.now() - helloAt > 60000) return; if (desk() && !C.hello) { if (silent()) changed(); if (Date.now() - openedAt > 9000 && (Date.now() - openedAt) % 12000 < 3000) { frame?.remove(); frame = null; open(); } } refresh(); }, 3000);
}
function stop() { users = Math.max(0, users - 1); if (!users) { clearInterval(tick); tick = 0; } }

// ---------- small words the pages share
export const chatTitle = c => String(c?.title || '').trim() || 'New chat';
export const busyIn = p => (p.chats || []).some(c => c.busy);
export const shownChats = p => (p.chats || []).filter(c => !c.archived);
export const allChats = pc => (pc?.projects || []).flatMap(p => (p.chats || []).map(c => ({ ...c, p })));
export const link = (A2, p, c, more) => A2.href('code', 'build', p, c, more);
export const e = esc;
