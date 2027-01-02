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
import { store } from './drafts.js';
export { store, draftCopies, editedPaths } from './drafts.js';
store.changed = k => { if (draftKey.test(k)) queueDraftSync(); };

// Only ids cross this boundary. The helper can retain an upload while it belongs
// to a browser draft, unsent queue item or rewind, even when the browser is off.
const draftKey = /^(?:aq3-keep:code-(?:draft|rewind|queue)|aq3-cn-queue):/;
export function draftUploadIds(storage, account, device) {
  const ids = new Set();
  for (const key of Object.keys(storage)) {
    if (!draftKey.test(key)) continue;
    const scope = key.replace(draftKey, '');
    if (!scope.startsWith('[')) continue;
    const [who, pc] = JSON.parse(scope);
    if (who !== account || pc !== device) continue;
    const saved = JSON.parse(storage.getItem(key));
    for (const draft of Array.isArray(saved) ? saved : [saved]) {
      for (const a of draft?.attachments || []) if (/^[0-9a-f-]{36}\.[a-z0-9]{1,10}$/.test(a?.id)) ids.add(a.id);
    }
  }
  return [...ids].sort();
}
const sentDrafts = new Map();
let syncTimer;
function queueDraftSync() {
  clearTimeout(syncTimer);
  if (owner) syncTimer = setTimeout(() => syncDrafts(), 100);
}
function syncDrafts(release = false) {
  if (!owner || owner !== A?.me || (A.session && !A.session.current(owner.id))) return;
  for (const pc of C.computers) {
    if (!pc.on || blocked(pc)) continue;
    const k = 'aq3-cn-uploads:' + JSON.stringify([owner.id, pc.id]);
    try {
      const draftIds = release ? [] : draftUploadIds(localStorage, owner.id, pc.id);
      let draftOwner = store.get(k);
      if (!draftIds.length && !draftOwner) continue;
      if (!draftOwner) { draftOwner = crypto.randomUUID(); store.set(k, draftOwner); }
      const signature = JSON.stringify([draftOwner, draftIds]);
      if (sentDrafts.get(k) === signature) continue;
      sentDrafts.set(k, signature);
      C.api(pc, '/upload', { draftOwner, draftIds }).catch(() => {
        if (sentDrafts.get(k) === signature) sentDrafts.delete(k);
      });
    } catch { /* Storage unavailable or unreadable. Leave the last set intact. */ }
  }
}
globalThis.addEventListener?.('storage', e => { if (draftKey.test(e.key)) queueDraftSync(); });

let A = null, frame = null, seq = 0, users = 0, tick = 0, slow = 0, helloAt = 0, pairTimer, pairing = false;
const waits = new Map(), subs = new Set();
export const agentRefusal = message => /you can['’]t use that agent\b|pick another agent or ask its owner/i.test(message) ? 'Pick another agent or ask its owner to share it.' : '';
const update = { update_helper: 'Code updates itself on this computer within half an hour. Then you can go on.', update_server: 'Update aqeelOS on the server first.' };
const fail = (status, msg, code) => Object.assign(Error(update[code] || agentRefusal(msg) || msg || 'It did not answer'), { status, code });

export const denied = e => e?.status === 401 || e?.status === 403;
const offlineError = e => !e?.status || [408, 502, 503, 504].includes(e.status);
export const blocked = pc => !!pc && !pc.here && !!(pc.off || pc.denied);
export const canMakeCopy = (pc, git) => !!git?.head && git.copyVersion === 1 && (!!pc.here || (pc.on && !blocked(pc) && git.phoneCopyVersion === 1));
export const scopeKey = (me, pc, project, chat = '') => JSON.stringify([me?.id || me?.username, pc.id, project, chat]);

// Preview an authorized snapshot while waiting. A late live answer (including a
// refusal) always wins. A denied or deleted chat must never fall back to history.
export async function readRemoteChat(ask, copy, preview, ms = 4000) {
  let finished = false, snapshot;
  const saved = () => snapshot ||= copy();
  const timer = preview && setTimeout(() => { saved().then(x => { if (!finished) preview(x); }).catch(() => {}); }, ms);
  try { return await ask; }
  catch (e) { if (!offlineError(e)) throw e; finished = true; return await saved(); }
  finally { finished = true; clearTimeout(timer); }
}

// Only the signed-in person's explicitly paused texts survive losing access to a computer.
// Only a deliberate Discard may release an unresolved handoff. Cancel still checks delivery.
export const waitingCancellation = (pc, item) => ({ pc, id: item.id, ...(item.unconfirmed === true ? { discard: true } : {}) });

export function detachedMessages(pc) {
  return (pc.waiting || []).filter(m => blocked(pc) ? m.paused === true :
    !pc.projects?.some(p => p.id === m.projectId && !p.archived && (!m.chatId || p.chats?.some(c => c.id === m.chatId && !c.archived))));
}

export function leftOutNote(value) {
  if (typeof value === 'string') try { value = JSON.parse(decodeURIComponent(value)); } catch { return ''; }
  const notes = [];
  for (const k of ['links', 'ignored', 'private', 'unreadable']) if (Array.isArray(value?.[k]) && value[k].length)
    notes.push(k + ' (' + value[k].join(', ') + ')');
  const keys = Array.isArray(value?.notice) && value.notice.length ? 'Included files that may hold a key · ' + value.notice.join(', ') : '';
  return [notes.length && 'Left out · ' + notes.join(' · '), keys].filter(Boolean).join(' · ');
}

export function waitingMessages(list = [], item) {
  const rest = list.filter(x => x.id !== item.id);
  return item.done || item.cancelled ? rest : [...rest, item];
}

export const C = {
  computers: [], pair,
  get pairInfo() {
    if (!C.hello || !over || permitted()) return null;
    return { title: C.hello.paired ? 'This computer is paired with another account' : 'Pair this computer',
      text: C.hello.paired ? 'Projects of the other account stay with that account. Yours come back when you pair.' : 'Pair this computer to see its projects and chats here.',
      action: pairing ? 'Pairing…' : 'Pair with this account', busy: pairing };
  },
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
    const me = owner;
    if (!me || me !== A?.me || !accessible(pc)) throw fail(403, 'Computer access unavailable');
    const full = route.startsWith('/api/') ? route : W + route;
    const x = pc.here ? await direct(full, body, o) : await relay(pc, full, body, o);
    if (me !== owner || me !== A?.me || !accessible(pc)) throw fail(401, 'Sign in again');
    if (body !== undefined && CHANGES.test(full)) C.touch(pc);
    if (o.raw) return x;
    if (x.bytes) return x;
    return x.json;
  },
  // a picture or a file of a project as an address this page can show; the caller lets it go with URL.revokeObjectURL
  async blob(pc, route, report) { const x = await this.api(pc, route, undefined, { raw: true }); if (!x.bytes) throw fail(500, 'That is not a file'); report?.(leftOutNote(x.leftOut)); return URL.createObjectURL(new Blob([x.bytes], { type: x.type || 'application/octet-stream' })); },
  // one chat with its messages: from the computer while it is on, else the copy aqeelOS keeps
  async chat(pc, projectId, chatId, max = 400, preview, around) {
    const me = owner;
    const check = () => {
      if (!me || me !== owner || me !== A?.me || !accessible(pc)) throw fail(403, 'Computer access unavailable');
    };
    const copy = async () => {
      check();
      const data = await A.ui('/code/work/chat', { q: { pc: pc.id, chat: chatId }, fresh: true });
      check(); if (data.project && data.project !== projectId) throw fail(404, 'Chat not found');
      return { ...data, copy: true };
    };
    check(); if (!pc.on) return copy();
    const ask = this.api(pc, `/chat?projectId=${projectId}&chatId=${chatId}&max=${max}` + (Number.isInteger(around) ? `&around=${around}` : ''));
    return pc.here ? ask : readRemoteChat(ask, copy, preview);
  },
  // a message for a computer that is off: it waits in aqeelOS and starts when the computer is on again
  wait(pc, m) { return A.ui('/code/work/wait', { body: { pc: pc.id, ...m } }).then(x => { const current = C.computers.find(c => c.id === pc.id);
    if (current && !blocked(current)) { current.waiting = waitingMessages(current.waiting, x); changed(); } return x; }); },
  async unwait(pc, item) {
    const me = owner, id = item.id, x = await A.ui('/code/work/cancel', { body: waitingCancellation(pc.id, item) });
    if (owner !== me || me !== A.me) return;
    if (x?.ok !== true) { await C.refresh(true); return x; }
    const current = C.computers.find(c => c.id === pc.id);
    if (current) { current.waiting = (current.waiting || []).filter(w => w.id !== id); changed(); }
    return x;
  },
  refresh, reload: () => { closeFrame(); C.state = 'load'; C.err = null; changed(); open(); return refresh(true); },
  start, stop, hold: rect => frame && permitted() && post({ aq: 'stage', rect }),
};

const changed = () => { for (const f of subs) { try { f(); } catch (e) { console.error(e); } } };

// ---------- this computer, through its own hidden page
const post = m => frame?.contentWindow?.postMessage(m, APP);
// A remembered pair only covers a slow or offline start. A fresh answer always wins.
const CONFIRMED = 'aq3-code-pair';
export function localAccess(id, hello, list, saved) {
  if (!id || !hello?.paired || !hello.device) return false;
  return list ? list.computers?.some(pc => pc.id === hello.device) === true : saved?.[0] === id && saved?.[1] === hello.device;
}
const permitted = () => !!owner && owner === A?.me && (!A.session || A.session.current(owner.id)) && localAccess(owner.id, C.hello, over, store.get(CONFIRMED));
function accessible(pc) {
  const current = C.computers.find(x => x.id === pc?.id);
  return current && !blocked(pc) && !blocked(current) && (!pc.here || (permitted() && pc.id === C.hello.device));
}
function cancelLocal() {
  live = reading = null;
  for (const [id, reply] of waits) { post({ aq: 'stop', id }); reply({ status: 403, json: { error: 'Computer access changed' } }); }
  waits.clear();
}
function closeFrame() {
  clearTimeout(pairTimer); cancelLocal(); frame?.remove(); frame = null; C.hello = null; pairing = false;
}
function checkLocal() {
  if (!C.hello || !over) return;
  const ok = permitted();
  store.set(CONFIRMED, ok ? [owner.id, C.hello.device] : null);
  if (!ok) cancelLocal();
}
async function pair() {
  if (!C.pairInfo || pairing || !frame) return;
  const target = frame, session = owner;
  pairing = true; changed();
  try {
    if (A.session && !await A.session.verify(session.id)) throw Error('Sign in again before pairing.');
    const x = await A.ui('/code/pair', { body: { name: isMac() ? 'Mac' : /Win/i.test(navigator.platform) ? 'Windows PC' : 'Computer' } });
    if (target !== frame || session !== owner || session !== A.me) return;
    if (!x.token) throw Error('The server did not confirm pairing.');
    pairTimer = setTimeout(() => {
      pairing = false; changed(); A.toast('Pairing did not finish. Check this computer and try again.', 'neg');
      post({ aq: 'hello' });
    }, 20000);
    post({ aq: 'pair', token: x.token, base: location.origin });
  } catch (er) { if (target === frame) { pairing = false; changed(); A.toast(er.message, 'neg'); } }
}
function open() {
  if (!desk() || frame || !owner) return;
  frame = Object.assign(document.createElement('iframe'), { title: 'Code on this computer', src: APP + '/link', allow: 'local-network-access; clipboard-read; clipboard-write' });
  frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1; frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  frame.addEventListener('load', () => post({ aq: 'hello' }));
  document.body.append(frame);
}
globalThis.addEventListener?.('message', async e => {
  if (e.origin !== APP || !frame || e.source !== frame.contentWindow || !e.data?.cba) return; const m = e.data;
  if (m.type === 'reply') { const w = waits.get(m.id); if (w) { waits.delete(m.id); w(m); } return; }
  if (m.type === 'hello' && m.link) {
    if (!owner || owner !== A?.me) return;
    if (C.hello?.device !== m.device) cancelLocal();
    C.hello = { paired: m.paired, device: m.device, version: m.version }; helloAt = Date.now();
    checkLocal(); publish(); changed();
    if (permitted()) readHere();
    if (!asking && !over) refresh(true);
    return;
  }
  if (m.type === 'paired' && pairing) {
    clearTimeout(pairTimer); pairing = false;
    if (!m.ok) { changed(); A.toast(m.error || 'Pairing did not work. Try again.', 'neg'); return; }
    cancelLocal(); C.hello = null; over = null; store.set(CONFIRMED, null);
    if (asking) await asking;
    if (e.source === frame?.contentWindow) refresh(true);
  }
});
function direct(route, body, { signal, raw, ms = 180000 } = {}) {
  if (!permitted()) return Promise.reject(fail(0, 'Code on this computer has not answered yet'));
  const id = ++seq;
  return new Promise((ok, no) => {
    const end = f => { clearTimeout(t); signal?.removeEventListener('abort', stop); f(); };
    const stop = () => { waits.delete(id); post({ aq: 'stop', id }); end(() => no(Object.assign(Error('Stopped'), { name: 'AbortError' }))); };
    const t = setTimeout(() => { waits.delete(id); end(() => no(fail(0, 'Code on this computer did not answer'))); }, ms);
    if (signal?.aborted) return stop(); signal?.addEventListener('abort', stop);
    waits.set(id, m => end(() => (!m.status || m.status >= 400 ? no(fail(m.status, m.json?.error, m.json?.code)) : ok(m.data ? { bytes: m.data, type: m.mime, leftOut: m.leftOut, seq: m.seq, name: m.name } : { json: m.json, raw }))));
    post({ aq: 'call', id, device: C.hello.device, route, ...(body === undefined ? {} : { body }) });
  });
}
async function relay(pc, route, body, { signal } = {}) {
  const r = await A.ui('/code/work/ask', { body: { pc: pc.id, route, ...(body === undefined ? {} : { body }) }, signal, raw: true }).catch(e => { let m = e.message, code; try { const body = JSON.parse(m); m = body.error || m; code = body.code; } catch (x) { /* plain words */ } if (e.status === 503 || e.status === 504) refresh(true); throw fail(e.status || 0, m, code || e.code || e.body?.code); });
  const type = r.headers.get('x-code-type');
  return type ? { bytes: await r.arrayBuffer(), type, leftOut: r.headers.get('x-code-left-out'), seq: Number(r.headers.get('x-frame-seq')) || 0, name: r.headers.get('content-disposition') || '' } : { json: await r.json() };
}

// ---------- the list: this computer every few seconds, the others every 15 s (aqeelOS knows a change within seconds)
let over = null, live = null, asking = null;
// after a change made here, the list is read from that computer itself: the copy in aqeelOS follows some seconds later
const told = new Map(), CHANGES = /^\/api\/workspace\/(chat|project|agent|team|compare|git|publish|deploy)(\/|\?|$)/, AHEAD = 12000;
const osWord = os => (os === 'darwin' ? 'Mac' : os === 'linux' ? 'computer' : 'PC');
export const pcName = pc => (!pc ? '' : pc.here ? 'This ' + osWord(pc.os) : pc.name || osWord(pc.os));
function merge() {
  const l = (over?.computers || []).map(c => {
    if (!c.off && !c.denied) return { ...c, here: false };
    told.delete(c.id);
    return { ...c, here: false, on: false, projects: [], waiting: detachedMessages({ ...c, here: false }) };
  });
  for (const c of l) {
    const t = c.on && told.get(c.id); if (!t?.projects) continue;
    if (Date.now() - t.from < AHEAD) { c.projects = t.projects; continue; }
    // temporary chats are never copied to aqeelOS: those of the last reading stay in the list
    const temp = new Map(t.projects.map(p => [p.id, p.chats.filter(x => x.temporary)]).filter(x => x[1].length));
    if (temp.size) c.projects = (c.projects || []).map(p => (temp.has(p.id) ? { ...p, chats: [...temp.get(p.id), ...p.chats] } : p));
  }
  if (live && permitted()) {
    let me = l.find(c => c.id === C.hello?.device);
    if (!me) { me = { id: C.hello?.device || 'here', name: 'This computer', waiting: [] }; l.unshift(me); }
    Object.assign(me, { here: true, on: true, off: false, os: live.os || me.os, version: C.hello?.version || me.version, projects: live.projects, earlier: live.earlier });
  }
  C.computers = l;
  A?.clearCodeMemory?.(l); queueDraftSync();
}
// The local computer can answer while the server is still reading other computers. Show the first
// usable list immediately. Replies for an earlier sign-in or an old desktop connection are discarded.
let owner, reading;
function publish() {
  const was = JSON.stringify([C.state, C.computers]);
  if (over || live) { merge(); C.state = 'on'; C.err = null; } else if (C.err) { C.computers = []; C.state = 'fail'; }
  if (JSON.stringify([C.state, C.computers]) !== was) changed();
}
function readHere() {
  if (!permitted()) return;
  if (reading) return reading;
  const source = frame;
  const request = direct(W + '/list', undefined, { ms: 12000 }).then(x => {
    if (source !== frame || reading !== request || !permitted()) return;
    live = x.json; publish();
  }).catch(e => {
    if (source !== frame || reading !== request || !permitted()) return;
    if (denied(e)) live = null;
    if (e.status === 0) { closeFrame(); open(); }
    C.err = e; publish();
  }).finally(() => { if (reading === request) reading = null; });
  return reading = request;
}
function refresh(now) {
  const session = owner;
  if (!session || session !== A?.me) return Promise.resolve();
  // a change made while the list was being read is not in that reading yet
  if (asking) return [...told.values()].some(t => t.dirty) ? asking.then(() => refresh(now)) : asking;
  return asking = (async () => {
    const jobs = [];
    for (const [id, t] of told) {
      if (id === C.hello?.device || id === 'here') { t.dirty = false; continue; }
      const pc = C.computers.find(c => c.id === id); if (!pc?.on || !(t.dirty || (Date.now() - t.from < AHEAD && (now || Date.now() - t.at > 4000)))) { t.dirty = false; continue; }
      t.dirty = false; jobs.push(relay(pc, W + '/list').then(x => { t.projects = x.json.projects; t.at = Date.now(); }).catch(() => {}));
    }
    const relays = jobs.length;
    if (C.hello) jobs.push(readHere());
    if (now || Date.now() - slow > (C.hello ? 15000 : 4500) || !over) { slow = Date.now(); jobs.push(A.ui('/code/work', { fresh: true }).then(async x => { if (session !== owner) return;
      if (!Array.isArray(x?.computers)) throw fail(502, 'Could not check this computer.');
      over = x; checkLocal(); publish(); if (C.hello && !live) { changed(); await readHere(); } }).catch(e => { if (session !== owner) return; if (denied(e)) { store.set(CONFIRMED, null); cancelLocal(); over = null; told.clear(); C.computers = []; A.clearCodeMemory?.([]); C.state = 'fail'; C.err = e; changed(); } else if (!over) C.err = e; })); }
    await Promise.all(jobs);
    if (session === owner && (relays || C.err)) publish();
  })().finally(() => { if (session === owner) asking = null; });
}
// how long this computer has been asked for without an answer: after 9 s the page says that Code is not running here
// Code on this computer may start a moment after this page: the link is made again at the first look, then every 12 seconds
export const linkAgain = t => (t > 2500 && t < 5500) || (t > 9000 && t % 12000 < 3000);
export const silent = () => desk() && !C.hello && Date.now() - openedAt > 9000;
let openedAt = 0;
function disconnect() {
  clearTimeout(syncTimer); sentDrafts.clear();
  clearInterval(tick); tick = users = slow = 0; owner = null; closeFrame();
  over = asking = null; told.clear(); subs.clear();
  C.computers = []; C.state = 'load'; C.err = null;
}
function start(a) {
  if (owner !== a.me) {
    disconnect(); owner = a.me; a.disconnectCode = disconnect; a.releaseUploads = () => syncDrafts(true);
  }
  A = a; users++;
  if (users > 1) return;
  if (!frame) openedAt = Date.now();
  open(); refresh(true);
  clearInterval(tick);
  tick = setInterval(() => { if (document.visibilityState === 'hidden' && Date.now() - helloAt > 60000) return; if (desk() && !C.hello) { if (silent()) changed(); if (linkAgain(Date.now() - openedAt)) { frame?.remove(); frame = null; open(); } } refresh(document.visibilityState === 'visible' && (!C.hello || C.computers.some(pc => pc.on && !pc.here))); }, 3000);
}
function stop() { users = Math.max(0, users - 1); if (!users) { clearInterval(tick); tick = 0; } }

// ---------- small words the pages share
export const chatTitle = c => String(c?.title || '').trim() || 'New chat';
export const busyIn = p => (p.chats || []).some(c => c.busy);
export const shownChats = p => (p.chats || []).filter(c => !c.archived);
export const link = (A2, p, c, more) => A2.href('code', 'build', p, c, more);
export const e = esc;
