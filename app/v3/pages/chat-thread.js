// One chat (boards "Thread", "Replies", "Run", "Secrets", "Start", "Formatting", "Phone"): your messages on the right,
// the agent's reply column with its thinking and earlier steps folded, tool cards that open to what went in and what
// came back, the run bar above the composer with the agent's checklist, approvals, secrets asked in the chat, and how
// each reply ended. Behaviour and server calls follow the old front end (chat.js, run-status.js):
//   messages   /hapi /sessions/<id>/messages?limit=150&order=latest, /ui/thinking?session=, /hapi /sessions/<id>/latest-descendant
//   a new chat /gapi /api/sessions {cwd}; the reply /gapi /api/sessions/<id>/chat/stream (server-sent events)
//   while it runs /gapi /v1/runs/<run>/stop, /steer {text}, /approval {choice, request_id}
//   another tab's reply /ui/live?peek=1 and /ui/live (the same events again)
//   secrets /ui/secrets/pending?agent=, /ui/secrets/<id> {value | cancel}, /ui/browser-choice/<id> {where, session, title}
//   my browser /ui/local-browser/status?session=, /ui/local-browser/off {session}
import { icon } from '../icons.js';
import { brandLogo, brandOf } from '../cues.js';
import { esc, sentence, clock, when, t as tms } from '../fmt.js';
import { tag, avatar, btn, tryAgain, empty, didNotLoad } from '../ui.js';
import { people, isGroup, marks } from './chat-people.js';
import { askWords, stepWords, logHref } from './needs.js';
import { agentState } from './box-lib.js';
import { reply } from './chat-md.js';
import { composer, EFFORT_LABEL, EFFORTS } from './chat-composer.js';
import { ring, stepInfo, stepSum, lightbox, copy, dur, baseName, kindWord, clockDur, listMenu } from './chat-ui.js';

// chats with a reply running or messages waiting, kept while you move between chats and pages
export const LIVE = new Map();
// round 8 (owner, 21 Dec 2026, on grey bars while a chat opens: "it looks like it's not perfect... is there any other"):
// a chat's last messages are kept for 10 minutes, and asked for as soon as the pointer rests on its row, so most chats
// open with their real messages at once; the box is asked again in the background and the thread updates if it changed.
const MSGS = new Map(), MSG_KEEP = 10 * 60e3, MSG_MAX = 30;
const msgKey = (agent, sid) => agent + '|' + sid;
function fetchMsgs(A, agent, sid, limit = 150) {
  const k = msgKey(agent, sid), had = MSGS.get(k);
  if (had?.p && Date.now() - had.at < 5e3) return had.p;
  const p = A.h(`/sessions/${encodeURIComponent(sid)}/messages`, agent, { q: { limit, order: 'latest' } })
    .then(j => { MSGS.set(k, { at: Date.now(), j, p: null }); while (MSGS.size > MSG_MAX) MSGS.delete(MSGS.keys().next().value); return j; },
      e => { if (MSGS.get(k)?.p === p) MSGS.delete(k); throw e; });
  MSGS.set(k, { ...(had || {}), at: had?.j ? had.at : Date.now(), p });
  return p;
}
export function prefetchChat(A, agent, sid) {
  const h = MSGS.get(msgKey(agent, sid));
  if (!sid || h?.p || (h?.j && Date.now() - h.at < 30e3)) return;
  fetchMsgs(A, agent, sid).catch(() => {});
}
const keptMsgs = (agent, sid) => { const h = MSGS.get(msgKey(agent, sid)); return h?.j && Date.now() - h.at < MSG_KEEP ? h.j : null; };
// what a waiting chat asks, on its row (board "It Needs Your Yes", 23 Dec 2026)
export const askLine = (ask, label) => (!ask || ask === 'approve' ? 'Wants to run a command. It needs your yes.' : askWords(ask, label));
// a running reply of this page, for its row in the list: does it wait for you, and what does it do right now
export function liveSay(C) {
  const ai = C?.run && !C.run.done && C.run.ai; if (!ai) return null;
  if (ai.approval && !ai.approval.resolved) return { state: 'you', say: askLine('approve'), now: true };
  if (C.secrets?.length) { const x = C.secrets[0]; return { state: 'you', say: askWords(x.kind === 'browser' ? 'browser' : 'secret', x.label) }; }
  const pg = progressOf(ai), open = [...ai.steps].reverse().find(x => !x.done);
  return { state: 'run', say: stepWords(pg?.now, Math.min((pg?.done || 0) + 1, pg?.total || 1), pg?.total || 0, open ? stepInfo(open.tool).name : ai.text ? 'Writing the reply' : '') };
}
const key = (agent, sid) => agent + '|' + sid;
// why something did not load: the server's error is said as one, a silent box as one that did not answer
export const whyNot = e => (e?.status >= 500 ? 'The server gave an error.' : e?.status ? sentence(e.message || 'The server refused it') : 'The AI box did not answer.');
const COMPACT = /^\[(CONTEXT COMPACTION|Earlier conversation summarized)/i;
const STEER = /^\[OUT-OF-BAND USER MESSAGE[^\]]*\]\s*/;
const NOTE = /^\[System note from aqeelOS[^\]]*\]?\s*/;
const TOOLS = /^\[Use these tools for this: ([^\]]*)\]\s*/;
const FILE = /\n?\[Attached file: ([^\]]+)\]/g;
// a Kirimdev WhatsApp run (owner, 21 Dec 2026: the chat showed the whole instructions and the run key): the user bubble shows only
// the customer's messages, and the run key of the customer tools is never drawn, in the text or in a step's details
const KIRIM = /^WHATSAPP (TEST )?CHAT\b/;
const RUNKEY = /\s*Run key for your tools in this chat: [^\n]*/g;
const customerSaid = t => {
  const m = t.match(/New inbound messages[^\n]*\n([\s\S]*?)(\n\n|$)/);
  const l = (m ? m[1] : '').split('\n').filter(x => x.startsWith('CUSTOMER: ')).map(x => x.slice(10));
  return l.length ? l.join('\n') : 'A message from the customer.';
};
const noRunKey = a => { if (a && typeof a === 'object' && !Array.isArray(a) && 'run' in a) { const { run, ...rest } = a; return rest; } return a; };
const textOf = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter(x => x.type === 'text').map(x => x.text).join('\n') : '');
const imagesOf = c => (Array.isArray(c) ? c.filter(x => x.type === 'image_url').map((x, i) => ({ url: x.image_url?.url, name: 'picture-' + (i + 1) + '.png' })).filter(x => x.url) : []);
const parse = a => { if (a && typeof a === 'object') return a; try { return JSON.parse(a); } catch (e) { return a ? { value: a } : {}; } };
const outOf = c => { const s = textOf(c); try { const j = JSON.parse(s); return typeof j === 'object' && j ? (j.output ?? j.result ?? j.error ?? JSON.stringify(j, null, 2)) : s; } catch (e) { return s; } };
const failedOut = s => /"error":\s*"(?!null)|BLOCKED:|^Error:/m.test(String(s || ''));
const noThink = s => String(s || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
const todoStatus = v => (['pending', 'in_progress', 'completed', 'cancelled'].includes(v) ? v : 'pending');
function readTodos(ai, args, result) {
  let l = null;
  try { const r = typeof result === 'string' ? JSON.parse(result) : result; if (Array.isArray(r?.todos)) l = r.todos; } catch (e) { /* not a list */ }
  if (!l && Array.isArray(args?.todos) && !args.merge) l = args.todos;
  if (l) ai.todos = l.map(x => ({ text: String(x.content || x.text || ''), status: todoStatus(x.status) }));
}
const progressOf = ai => { const l = (ai?.todos || []).filter(x => x.status !== 'cancelled'); if (!l.length) return null; return { done: l.filter(x => x.status === 'completed').length, total: l.length, waiting: l.filter(x => x.status === 'pending').length, now: l.find(x => x.status === 'in_progress')?.text || '', items: l }; };
const modelLabel = id => { const s = String(id || '').replace(/^.*\//, ''); const m = s.match(/claude-(opus|sonnet|haiku)-(\d+)[-.](\d+)/i); if (m) return m[1][0].toUpperCase() + m[1].slice(1) + ' ' + m[2] + '.' + m[3]; const g = s.match(/^gpt-([\d.]+)/i); if (g) return 'GPT ' + g[1]; return s; };

// ---------- the engine's messages as the boards' items ----------
export function toItems(msgs, sess) {
  const out = [], todoIds = new Set(); let ai = null, lastUser = null;
  const newAi = at => { ai = { k: 'a', at, end: at, steps: [], text: '', think: '', model: sess?.model || '' }; out.push(ai); return ai; };
  for (const m of msgs) {
    if (m.active === 0) continue;
    const at = tms(m.timestamp);
    if (m.role === 'user') {
      let text = textOf(m.content).replace(RUNKEY, '');
      if (KIRIM.test(text)) text = customerSaid(text);
      if (COMPACT.test(text)) { out.push({ k: 'sys', text: 'The chat was shortened' + (isFinite(at) ? ' at ' + clock(at) : '') + '.', body: text.replace(COMPACT, '').slice(0, 4000) }); ai = null; continue; }
      if (NOTE.test(text)) { out.push({ k: 'sys', text: sentence(text.replace(NOTE, '').split('\n')[0].slice(0, 160)) || 'A note from aqeelOS.', body: text.replace(NOTE, '') }); continue; }
      const steer = STEER.test(text); text = text.replace(STEER, '');
      const tl = (text.match(TOOLS) || [])[1]; text = text.replace(TOOLS, '');
      const files = [...text.matchAll(FILE)].map(x => x[1].trim()); text = text.replace(FILE, '').trim();
      lastUser = { k: 'u', text: noThink(text), imgs: imagesOf(m.content), files, tools: tl ? tl.split(/,\s*/) : [], at, steer: steer ? 'delivered' : null };
      out.push(lastUser); ai = null; continue;
    }
    if (m.role === 'system') { const t = textOf(m.content); if (t) out.push({ k: 'sys', text: sentence(t.split('\n')[0].slice(0, 160)), body: t }); continue; }
    if (!ai) newAi(isFinite(at) ? at : lastUser?.at);
    if (isFinite(at)) ai.end = at;
    if (m.role === 'assistant') {
      if (m.reasoning_content || m.reasoning) ai.think += (ai.think ? '\n\n' : '') + (m.reasoning_content || m.reasoning);
      for (const c of m.tool_calls || []) { const a = noRunKey(parse(c.function?.arguments)), name = c.function?.name || ''; if (/^todo/.test(name)) { readTodos(ai, a); todoIds.add(c.id || c.call_id); continue; } ai.steps.push({ tool: name, args: a, sum: stepSum(a), done: false, callId: c.id || c.call_id || '', at }); }
      const tx = noThink(textOf(m.content)); if (tx) ai.text = ai.text ? ai.text + '\n\n' + tx : tx;
      if (m.model) ai.model = m.model;
    } else if (m.role === 'tool') {
      if (todoIds.has(m.tool_call_id) || /^todo/.test(m.tool_name || '')) { readTodos(ai, null, textOf(m.content)); continue; }
      const st = ai.steps.find(x => x.callId && x.callId === m.tool_call_id) || [...ai.steps].reverse().find(x => !x.done && x.tool === m.tool_name) || [...ai.steps].reverse().find(x => !x.done);
      if (st) { st.done = true; st.out = String(outOf(m.content)).slice(0, 20000); st.failed = failedOut(textOf(m.content)); if (isFinite(at) && isFinite(st.at)) st.secs = Math.max(0, at - st.at) / 1000; if (/^todo/.test(st.tool || '')) readTodos(ai, st.args, textOf(m.content)); }
    }
  }
  // how each reply ended
  let prevUser = null;
  for (const it of out) {
    if (it.k === 'u') { prevUser = it; continue; }
    if (it.k !== 'a') continue;
    it.steps.forEach(s => { s.done = true; });
    const failed = it.steps.filter(s => s.failed).length;
    it.result = { state: /\*Stopped\.\*\s*$/.test(it.text) ? 'stopped' : 'done', ms: prevUser && isFinite(prevUser.at) && isFinite(it.end) ? it.end - prevUser.at : null, steps: it.steps.length, failed, model: modelLabel(it.model) };
    it.text = it.text.replace(/\n*\*Stopped\.\*\s*$/, '');
  }
  return out;
}

// ---------- open one chat in host ----------
// ctx: { agent, sid, row (the list row or null), onCreated(sid, title), onChanged(), actions, phoneHead(html, wire) }
export function openChat(A, r, host, ctx) {
  const agent = ctx.agent, name = A.agentName(agent);
  let sid = ctx.sid;
  const C = (sid && LIVE.get(key(agent, sid))) || { agent, sid, items: [], run: null, queue: [], paused: false, limit: 150, more: false, secrets: [], secretLog: [], open: new Set() };
  C.readOnly = ctx.row && ctx.row.person ? `This is ${ctx.row.person}'s chat with ${name}. You can read it, not write in it.` : '';
  let cleanup = [], raf = 0, loaded = !sid || !!C.run, browser = { linked: false }, runOpen = false;
  host.innerHTML = `<div class="cx-conv">
    <div class="cx-thread" tabindex="-1"><div class="cx-tin"></div></div>
    <div class="cx-dock"><div class="cx-runbar" hidden></div><div class="cx-off" hidden></div></div>
  </div>`;
  const thread = host.querySelector('.cx-thread'), tin = host.querySelector('.cx-tin'), dock = host.querySelector('.cx-dock'), runbar = host.querySelector('.cx-runbar'), offEl = host.querySelector('.cx-off');

  const running = () => !!(C.run && !C.run.done);
  // the browser says whether there is a network; Try Again in the note asks the box itself, which knows better
  let reached = false; const online = () => navigator.onLine || reached;
  // an agent whose engine does not run cannot take a message: the message waits here and goes when it runs again
  const down = () => { const e = A._eng?.[agent]; if (e) return e.run && !e.busy ? null : e; const st = A.agentSt?.(agent); return st && st[0] === 'Stopped' ? { label: 'Stopped', run: false } : null; };
  const comp = composer(A, {
    agent, name, mode: !sid && !C.items.length ? 'start' : 'full', sid: () => sid, readOnly: C.readOnly,
    running, fill: () => C.fill, conn: () => (!online() ? 'Offline' : C.run?.conn === 'reconnecting' ? 'Reconnecting' : C.run?.conn === 'lost' ? 'Not connected' : 'Connected'),
    placeholder: (run, mode) => (run ? (mode === 'queue' ? 'Queue a message for after this reply.' : `Tell ${name} more.`) : `Message ${name}.`),
    onSend: payload => send(payload), onStop: () => stop(), onSlash: slash, onTell: text => tell(text),
    queue: () => C.queue, onQueue: (act, i) => { const q = C.queue.splice(i, 1)[0]; if (act === 'next' && q) { if (running()) { C.queue.unshift(q); steerNowQueue(); } else go(q); } keep(); paint(); },
    browser: () => browser, onBrowserOff: async () => { await A.act(null, () => A.ui('/local-browser/off', { body: { session: sid } }), 'Stopped using your browser.'); browser = { linked: false }; comp.update(); },
  });
  dock.append(comp.el);
  const keep = () => { if (!sid) return; if (running() || C.queue.length) LIVE.set(key(agent, sid), C); else LIVE.delete(key(agent, sid)); };

  // ---------- drawing ----------
  const who = (at, live, asks) => `<div class="cx-who"><b>${esc(name)}</b><span class="num">${live ? 'Now' : esc(isFinite(at) ? (when(at) === clock(at) ? clock(at) : when(at) + ', ' + clock(at)) : '')}</span>${asks ? tag('Waiting for you', 'cau') : live ? tag('Running', 'blue') : ''}</div>`;
  // ---------- a channel's group chat: who said what, their pictures, the chat app's bold and struck text ----------
  const NAMES = {};
  if (A.ui) A.ui('/chat/people', { q: { agent } }).then(r => { Object.assign(NAMES, r?.names || {}); if (Object.keys(NAMES).length && C.items.some(it => it.k === 'u' && isGroup(it.text))) paint(); }).catch(() => {});
  const PICNAME = /^img_[0-9a-f]{6,64}\.(jpe?g|png|webp|gif)$/i;
  const picUrl = x => { const n = baseName(x.path); return sid && PICNAME.test(n) ? `/ui/chat/pic?agent=${encodeURIComponent(agent)}&sid=${encodeURIComponent(sid)}&name=${encodeURIComponent(n)}` : ''; };
  const sentPics = u => people(u.text).flatMap(p => p.pics).map(x => ({ url: picUrl(x), name: x.name })).filter(x => x.url);
  const picsHtml = (u, i) => { const l = sentPics(u); return l.length ? `<div class="cx-pics">${l.map((x, k) => `<button type="button" class="cx-pic" data-gp="${i}" data-k="${k}" aria-label="Open ${esc(x.name)} large"><img src="${esc(x.url)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''; };
  // a picture the box no longer has (its cache is cleared now and then) says so instead of an empty frame
  thread.addEventListener('error', e => { const b = e.target?.tagName === 'IMG' && e.target.closest('[data-gp]'); if (b) b.outerHTML = `<span class="cx-tchip">${icon('image')}<span>The box no longer has this picture.</span></span>`; }, true);
  const whoName = p => NAMES[p.id] || (!p.user ? 'Someone' : /^[\w.]+$/.test(p.user) ? '@' + p.user : p.user);
  const groupHtml = (u, i) => {
    let last = null, k = 0;
    return `<div class="cx-gs">${people(u.text).map((p, idx) => {
      const first = p.user !== last; last = p.user;
      const pl = p.pics.map(x => ({ url: picUrl(x), name: x.name }));
      const pics = pl.length ? `<div class="cx-pics">${pl.map(x => x.url ? `<button type="button" class="cx-pic" data-gp="${i}" data-k="${k++}" aria-label="Open ${esc(x.name)} large"><img src="${esc(x.url)}" alt="" loading="lazy"></button>` : `<span class="cx-tchip">${icon('image')}${esc(x.name)}</span>`).join('')}</div>` : '';
      const nm = whoName(p);
      return `<div class="cx-g${first ? ' first' : ''}">${first ? avatar(p.id || p.user, nm.replace(/^@/, ''), 28) : '<span class="cx-g-sp"></span>'}<div class="cx-ab">${first ? `<div class="cx-who"><b>${esc(nm)}</b>${idx === 0 && isFinite(u.at) ? `<span class="num">${esc(when(u.at) === clock(u.at) ? clock(u.at) : when(u.at) + ', ' + clock(u.at))}</span>` : ''}</div>` : ''}${p.text ? `<div class="cx-gb"><p>${marks(p.text)}</p></div>` : ''}${pics}</div></div>`;
    }).join('')}</div>`;
  };
  // ---------- edit a message you sent and send it again (board "R6 Thread Edit And Memory") ----------
  // the engine takes the message and everything after it back (POST /ui/chat/rewind, its own /undo), then the new words go
  // as a new turn; only in chats made in this app, never a channel's record, and not while a reply is running
  const mayEdit = u => !C.readOnly && !!sid && !u.steer && !isGroup(u.text) && !!u.text && (!ctx.row || !ctx.row.source || ctx.row.source === 'api_server');
  const editNote = document.createElement('div'); editNote.className = 'cx-editing'; editNote.hidden = true; dock.insertBefore(editNote, comp.el);
  editNote.addEventListener('click', e => { if (e.target.closest('[data-x="edit-cancel"]')) endEdit(false); });
  const startEdit = u => {
    if (running()) { A.toast('Wait for this reply to finish, then edit.'); return; }
    C.edit = u; editNote.innerHTML = `${icon('note')}<span>Editing your message. Sending it starts the answer again from here.</span><button class="btn btn-sm btn-ghost" type="button" data-x="edit-cancel">Cancel</button>`;
    editNote.hidden = false; comp.setText(u.text); paint();
  };
  const endEdit = (keepText) => { if (!C.edit) return; C.edit = null; editNote.hidden = true; if (!keepText) comp.setText(''); paint(); };
  const userMenu = (btn, u, i) => listMenu(btn, [
    { label: 'Edit and send again', sub: 'The answer after it is replaced.', icon: 'note', run: () => startEdit(u) },
    { label: 'Copy', icon: 'copy', run: () => copy(A, u.text, 'Copied your message.') },
    { label: 'Send again as it is', icon: 'refresh', run: () => { if (running()) A.toast('Wait for this reply to finish.'); else go({ text: u.text, images: u.imgs, paths: u.files, tools: [] }); } },
  ], { width: 280, alignLeft: false });
  async function sendEdited(p) {
    const u = C.edit, at = C.items.indexOf(u); if (!u || at < 0) { endEdit(true); return go(p); }
    const turns = C.items.slice(at).filter(it => it.k === 'u' && !it.steer).length;
    try { await A.ui('/chat/rewind', { body: { agent, sid, turns, text: u.text } }); }
    catch (x) { A.toast(x.message || 'Could not take the message back.', 'neg'); return; }
    C.items.splice(at); C.edit = null; editNote.hidden = true; paint();
    return go(p);
  }
  const userHtml = (u, i) => {
    if (isGroup(u.text)) return groupHtml(u, i);
    const shown = u.imgs.length ? '' : picsHtml(u, i), utext = shown ? people(u.text).map(p => p.text).join('\n\n') : u.text;
    const pics = shown || u.imgs.length ? shown || `<div class="cx-pics">${u.imgs.map((p, k) => `<button type="button" class="cx-pic" data-pics="${i}" data-k="${k}" aria-label="Open ${esc(p.name)} large"><img src="${esc(p.url)}" alt="" loading="lazy"></button>`).join('')}</div>` : '';
    const files = u.files.length ? `<div class="cx-files">${u.files.map(fileChip).join('')}</div>` : '';
    const tools = u.tools.length ? `<div class="cx-utools">${u.tools.map(t => `<span class="cx-tchip">${esc(t)}</span>`).join('')}</div>` : '';
    const st = u.steer;
    const steer = !st ? '' : st === 'delivered' ? `<div class="cx-steer">${icon('check', 'pos')}<span>In the reply in progress</span></div>`
      : st === 'sending' ? `<div class="cx-steer">${ring(12)}<span>Sending</span></div>`
        : st === 'sent' ? `<div class="cx-steer"><span>Waits for this reply to finish</span><button class="btn btn-sm" type="button" data-x="steer-now">Send Now</button></div>`
          : `<div class="cx-steer neg">${icon('warn')}<span>Could not send</span><button class="btn btn-sm" type="button" data-x="steer-again" data-i="${i}">Try Again</button></div>`;
    const acts = mayEdit(u) ? `<div class="cx-uact"><button class="icbtn" type="button" data-x="u-copy" data-i="${i}" aria-label="Copy your message" title="Copy">${icon('copy')}</button><button class="icbtn" type="button" data-x="u-edit" data-i="${i}" aria-label="Edit and send again" title="Edit and send again">${icon('note')}</button></div>` : '';
    return `<div class="cx-u${st === 'failed' ? ' bad' : ''}${C.edit === u ? ' editing' : ''}" data-u="${i}">${utext || pics || files ? `<div class="cx-bub${pics && !utext ? ' only-pics' : ''}">${pics}${utext ? `<p>${esc(utext)}</p>` : ''}${files}${tools}</div>` : ''}${steer}${acts}</div>`;
  };
  const fileChip = p => `<a class="cx-file" href="/hapi/files/download?profile=${encodeURIComponent(agent)}&path=${encodeURIComponent(p)}" download="${esc(baseName(p))}" title="${esc(p)}"><span class="icbox">${icon('doc')}</span><span class="two"><span>${esc(baseName(p))}</span><small>${esc(sentence(kindWord(baseName(p))).replace(/\.$/, '').replace(/^./, c => c.toUpperCase()))}</small></span>${icon('download', 'chev')}</a>`;
  const stepHtml = (s, i, j, live) => {
    const k = `${i}:s${j}`, open = C.open.has(k), info = stepInfo(s.tool);
    const st = s.failed ? tag('Failed', 'neg') : !s.done && live ? `<span class="cx-run">${ring()}<span>Running</span></span>` : '';
    const secsV = s.done ? s.secs : live && s.t0 ? (Date.now() - s.t0) / 1000 : null;
    const sum = s.failed && s.out ? String(s.out).split('\n')[0].slice(0, 160) : s.prog || s.sum || '';
    return `<div class="cx-step${s.failed ? ' fail' : ''}${open ? ' open' : ''}"><button type="button" class="cx-step-h" data-fold="${k}" aria-expanded="${open}">${brandOf(s.tool) ? brandLogo(s.tool, 24) : `<span class="icbox">${icon(info.ic)}</span>`}<span class="two"><span>${esc(info.name)}</span>${sum ? `<small>${esc(sum)}</small>` : ''}</span><span class="cx-step-r">${st}${secsV != null && isFinite(secsV) ? `<span class="num"${s.done ? '' : ` data-t0="${s.t0}"`}>${esc(dur(secsV * 1000))}</span>` : ''}${icon(open ? 'down' : 'right', 'chev')}</span></button>
      ${open ? `<div class="cx-step-b"><h5>What went in.</h5><pre class="cx-log">${esc(argsText(s.args))}</pre>${s.done ? `<h5>What came back.</h5><pre class="cx-log">${esc(String(s.out || 'Nothing came back.').slice(0, 6000))}</pre>` : ''}${s.callId ? `<div class="cx-step-f"><span>Call id ${esc(s.callId)}</span><button class="btn btn-ghost btn-sm" type="button" data-copy="${esc(s.callId)}">${icon('copy')}<span>Copy</span></button></div>` : ''}</div>` : ''}</div>`;
  };
  const argsText = a => { if (!a || typeof a !== 'object') return String(a ?? ''); const e = Object.entries(a); return e.length ? e.map(([k2, v]) => `${k2}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n') : 'Nothing.'; };
  const endHtml = (a, i, last) => {
    const r2 = a.result; if (!r2) return '';
    const steps = r2.steps ? `${r2.steps} ${r2.steps === 1 ? 'step' : 'steps'}` : '';
    const meta = [r2.model, r2.effort ? 'effort ' + r2.effort : ''].filter(Boolean).join(', ');
    let line;
    if (r2.state === 'stopped') return `<div class="cx-end stopped">${icon('stop')}<span>You stopped it${steps ? ' after ' + steps : ''}. What it found is above.</span><button class="btn btn-sm" type="button" data-x="retry">${icon('refresh')}<span>Ask Again</span></button></div>`;
    if (r2.state === 'failed') line = `${icon('warn', 'neg')}<span>Failed${r2.steps ? ' at step ' + r2.steps : ''}${r2.ms ? ' after ' + dur(r2.ms) : ''}.</span>`;
    // a step that failed is said in the last line too, not only behind the fold above
    else if (r2.failed) line = `${icon('warn', 'cau')}<span>Finished, but ${r2.failed} ${r2.failed === 1 ? 'step' : 'steps'} failed.${r2.ms ? ` It took ${dur(r2.ms)}.` : ''}</span>`;
    else line = `${icon('check', 'pos')}<span>Done.${steps ? ` ${sentence(steps.replace(/^./, c => c.toUpperCase()) + (r2.ms ? ' in ' + dur(r2.ms) : ''))}` : r2.ms ? ' In ' + dur(r2.ms) + '.' : ''}</span>`;
    return `<div class="cx-end">${line}${meta ? `<span class="cx-end-m">${brandLogo(r2.model, 16, false)}<span>${esc(meta)}</span></span>` : ''}</div>
      ${!a.text && r2.state === 'failed' && last && !C.readOnly ? `<div class="cx-acts"><button class="btn btn-ghost btn-sm" type="button" data-x="retry">${icon('refresh')}<span>Retry</span></button></div>` : ''}
      ${a.text ? `<div class="cx-acts"><button class="btn btn-ghost btn-sm" type="button" data-x="copy" data-i="${i}">${icon('copy')}<span>Copy</span></button>${last && !C.readOnly ? `<button class="btn btn-ghost btn-sm" type="button" data-x="retry">${icon('refresh')}<span>Retry</span></button><button class="btn btn-ghost btn-sm" type="button" data-x="fork">${icon('forward')}<span>Fork</span></button>` : ''}</div>` : ''}`;
  };
  const apprHtml = (ap, i) => {
    if (ap.resolved) {
      const at = clock(ap.at || Date.now()), by = ap.auto ? 'this chat allows everything' : 'you';
      const t = { once: [icon('check', 'pos'), `You approved it once at ${at}.`], session: [icon('check', 'pos'), `Allowed for this chat by ${by} at ${at}.`], always: [icon('check', 'pos'), 'Always allowed. Change it in Edit agent, Access.'], deny: [icon('x', 'neg'), `You denied it at ${at}. ${name} went on without it.`] }[ap.resolved] || [icon('check', 'pos'), 'Answered.'];
      return `<div class="cx-line">${t[0]}<span>${t[1]}</span></div>`;
    }
    const ch = ap.choices && ap.choices.length ? ap.choices : ['once', 'session', 'always', 'deny'];
    const lbl = { once: 'Approve Once', session: 'Allow for This Chat', always: 'Always Allow', deny: 'Deny' };
    return `<div class="cx-appr" id="cx-appr-${i}"><div class="cx-appr-h"><span class="icbox" data-tone="cau">${icon('key')}</span><span class="two"><span>${esc(sentence(ap.title || `${name} wants to run a command`))}</span><small data-asked="${ap.t0 || Date.now()}">Asked ${esc(dur(Date.now() - (ap.t0 || Date.now())))} ago.</small></span></div>
      ${ap.command ? `<pre class="cx-log">${esc(ap.command)}</pre>` : ''}${ap.description ? `<p>${esc(sentence(ap.description))}</p>` : ''}
      <div class="cx-appr-a">${ch.filter(c => c !== 'deny').map((c, k) => `<button class="btn${k === 0 ? ' btn-dark' : ''}" type="button" data-appr="${c}" data-rid="${esc(ap.request_id || '')}" data-i="${i}">${lbl[c] || esc(c)}</button>`).join('')}<span class="grow"></span>${ch.includes('deny') ? `<button class="btn btn-danger-ghost" type="button" data-appr="deny" data-rid="${esc(ap.request_id || '')}" data-i="${i}">Deny</button>` : ''}</div></div>`;
  };
  const errHtml = (a, i) => {
    const e = a.error; if (!e) return '';
    const m = String(e.text || e), net = e.kind === 'net' || /Failed to fetch|NetworkError|network|ECONN|reach/i.test(m), key2 = /api.?key|no key|credential|unauthori[sz]ed|401/i.test(m), upd = e.kind === 'update' || /reload|version/i.test(m);
    if (net) return `<div class="cx-err">${icon('warn')}<span>Could not reach the AI box. Your message is kept.</span><button class="btn btn-sm" type="button" data-x="reconnect" data-i="${i}">Reconnect</button><a class="btn btn-ghost btn-sm" href="#/box/overview">Check Server</a></div>`;
    if (key2) return `<div class="cx-err">${icon('key')}<span>${esc(sentence((modelLabel(a.model) || 'This model') + ' has no API key on this box'))}</span><a class="btn btn-sm" href="#/system/keys">Add a Key</a><button class="btn btn-ghost btn-sm" type="button" data-x="model">Switch Model</button></div>`;
    if (upd) return `<div class="cx-err">${icon('refresh')}<span>aqeelOS was updated. Reload to keep chatting.</span><button class="btn btn-sm" type="button" data-x="reload">Reload</button></div>`;
    return `<div class="cx-err">${icon('terminal')}<span class="two"><span>The engine stopped with an error${a.steps.length ? ' at step ' + a.steps.length : ''}.</span><small>${esc(sentence(m.slice(0, 240)))}</small></span><a class="btn btn-sm" href="#/system/logs">Open Logs</a></div>`;
  };
  const aiHtml = (a, i, last) => {
    const live = !!a.live;
    const folds = [];
    if (a.think) folds.push(`<button type="button" class="cx-fold" data-fold="${i}:think" aria-expanded="${C.open.has(i + ':think')}">${icon('sparkle')}<span>${a.thinkSecs ? `Thought for ${esc(dur(a.thinkSecs * 1000))}` : live && !a.text && !a.steps.length ? 'Thinking' : 'Thoughts'}</span>${icon(C.open.has(i + ':think') ? 'down' : 'right', 'chev')}</button>`);
    const n = a.steps.length, failed = a.steps.filter(s => s.failed).length, stepsOpen = C.open.has(i + ':steps');
    let shown = [];
    if (n) {
      if (live) {
        const hidden = Math.max(0, n - 2);
        if (hidden) folds.push(`<button type="button" class="cx-fold" data-fold="${i}:steps" aria-expanded="${stepsOpen}">${icon('bolt')}<span>${hidden} earlier ${hidden === 1 ? 'step' : 'steps'}</span>${icon(stepsOpen ? 'down' : 'right', 'chev')}</button>`);
        shown = a.steps.map((s, j) => [s, j]).slice(stepsOpen ? 0 : hidden);
      } else {
        folds.push(`<button type="button" class="cx-fold" data-fold="${i}:steps" aria-expanded="${stepsOpen}">${icon('bolt')}<span>Ran ${n} ${n === 1 ? 'step' : 'steps'}${failed ? `, ${failed} failed` : ''}</span>${icon(stepsOpen ? 'down' : 'right', 'chev')}</button>`);
        shown = stepsOpen ? a.steps.map((s, j) => [s, j]) : a.steps.map((s, j) => [s, j]).filter(([s]) => s.failed);
      }
    }
    const think = a.think && C.open.has(i + ':think') ? `<div class="cx-think">${esc(a.think.slice(-8000))}</div>` : '';
    const writing = live && !a.text && !a.approval && !a.steps.some(s => !s.done) ? `<div class="cx-writing">${ring()}<span>${esc(name)} is ${a.steps.length || a.think ? 'writing' : 'thinking'}.</span></div>` : '';
    return `<div class="cx-a" data-i="${i}">${A.av(agent, 28)}<div class="cx-ab">${who(a.at, live, live && !!((a.approval && !a.approval.resolved) || C.secrets.length))}
      ${folds.length ? `<div class="cx-folds">${folds.join('')}</div>` : ''}${think}
      ${shown.length ? `<div class="cx-steps">${shown.map(([s, j]) => stepHtml(s, i, j, live)).join('')}</div>` : ''}
      ${a.text ? `<div class="md cx-md">${reply(a.text)}</div>` : ''}${writing}
      ${a.approval ? apprHtml(a.approval, i) : ''}${errHtml(a, i)}
      ${a.made && a.made.length && !live ? `<div class="cx-files">${a.made.map(fileChip).join('')}</div>` : ''}
      ${!live ? endHtml(a, i, last) : ''}</div></div>`;
  };
  const sysHtml = (s, i) => { const open = C.open.has(i + ':sys'); return `<div class="cx-sys"><button type="button" class="cx-fold" data-fold="${i}:sys" aria-expanded="${open}">${icon(s.k === 'hand' ? 'users' : 'menu')}<span>${esc((s.k === 'hand' ? '' : 'System note: ') + s.text.replace(/\.$/, '').replace(/^./, c => (s.k === 'hand' ? c : c.toLowerCase())))}</span>${icon(open ? 'down' : 'right', 'chev')}</button>${open && s.body ? `<div class="cx-think">${esc(s.body.slice(0, 6000))}</div>` : ''}</div>`; };
  const secretHtml = x => {
    const left = Math.max(0, Math.round(((x.expires || 0) - Date.now()) / 1000));
    if (x.kind === 'browser') {
      const pick = x.pick || (x.suggest === 'yours' ? 'yours' : 'server');
      return `<div class="cx-ask" data-sid="${esc(x.id)}"><p class="cx-ask-t">${esc(sentence(x.task || `${name} needs to sign in to a page`))}</p><p class="cx-ask-s">Pick where. Your password goes into the page, never into the chat.${x.why ? ' ' + esc(sentence(x.why)) : ''}</p>
        <div class="cx-choices"><button type="button" class="cx-choice" data-where="yours" aria-pressed="${pick === 'yours'}"><b>${icon('globe')}My browser.</b><span>The page opens in your own browser, signed in as you.${x.connected === false ? ' It needs the aqeelOS helper, set up once.' : ''}</span></button><button type="button" class="cx-choice" data-where="server" aria-pressed="${pick === 'server'}"><b>${icon('server')}The AI box screen.</b><span>You type into ${esc(name)}'s screen on the AI box.</span></button></div>
        <p class="cx-ask-err" role="alert"></p><div class="cx-ask-a"><span class="cx-exp num">${left ? `Expires in ${clockDur(left * 1000)}` : 'Expired'}</span><span class="grow"></span><button class="btn btn-ghost" type="button" data-sec="no">Not Now</button><button class="btn btn-dark" type="button" data-sec="open">${icon('external')}<span>Open the Page</span></button></div></div>`;
    }
    const where = x.mode === 'type' ? `It is typed into the field on ${name}'s screen${x.enter ? ' and sent' : ''}.` : `Stored as ${x.name}.`;
    return `<div class="cx-ask" data-sid="${esc(x.id)}"><div class="cx-ask-h"><span class="icbox" data-tone="cau">${icon('key')}</span><span class="two"><span>${esc(name)} asks for a secret: ${esc(String(x.label || 'a key').replace(/\.$/, ''))}.</span><small>${esc(where)}</small></span><span class="cx-exp num">${left ? `Expires in ${clockDur(left * 1000)}` : 'Expired'}</span></div>
      <label class="field"><span>${esc(String(x.label || 'Value').replace(/^./, c => c.toUpperCase()))}</span><span class="cx-pw"><input class="input" type="password" autocomplete="off" spellcheck="false" placeholder="Paste it here" data-val><button class="icbtn" type="button" data-sec="eye" aria-label="Show it" aria-pressed="false">${icon('eye')}</button></span><small class="card-note">Only the AI box can read it after you send. ${esc(name)} never sees it.</small></label>
      <p class="cx-ask-err" role="alert"></p><div class="cx-ask-a"><span class="grow"></span><button class="btn btn-ghost" type="button" data-sec="no">Not Now</button><button class="btn btn-dark" type="button" data-sec="send">${icon('lock')}<span>Send Securely</span></button></div></div>`;
  };
  const paint = () => {
    raf = 0;
    if (!r.alive() || !tin.isConnected) return;
    const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 120;
    const typing = document.activeElement && tin.contains(document.activeElement) ? document.activeElement : null;
    if (typing && typing.matches('input[data-val]')) { drawRun(); return; } // do not wipe a secret being typed
    const lastA = C.items.map(x => x.k).lastIndexOf('a');
    let h = '';
    if (C.more) h += `<div class="cx-earlier"><button class="btn btn-sm" type="button" data-x="earlier">Show Earlier</button></div>`;
    if (!sid && !C.items.length) h += startHtml();
    else h += C.items.map((it, i) => it.k === 'u' ? userHtml(it, i) : it.k === 'a' ? aiHtml(it, i, i === lastA) : sysHtml(it, i)).join('');
    if (C.secretLog.length) h += `<div class="cx-lines">${C.secretLog.map(l => `<div class="cx-line">${icon(l.ic, l.tone)}<span>${esc(l.text)}</span></div>`).join('')}</div>`;
    if (C.secrets.length) h += `<div class="cx-asks">${C.secrets.map(secretHtml).join('')}</div>`;
    if (C.newer) h += `<div class="cx-newer">${icon('forward')}<span class="two"><span>This chat continues in a newer one.</span><small>It carried on in a follow-up chat because it got long. The newer chat has everything from here.</small></span><a class="btn btn-sm" href="${A.href('chat', agent, C.newer)}">Open the Newer Chat</a></div>`;
    tin.innerHTML = h;
    tin.classList.toggle('start', !sid && !C.items.length);
    if (atEnd || C.stick) { thread.scrollTop = thread.scrollHeight; C.stick = false; }
    drawRun(); comp.update();
  };
  // the view on screen draws; a reply keeps running when you leave, and the next view of this chat takes it over
  const view = { soon: () => { if (!raf) raf = requestAnimationFrame(paint); }, paint: () => paint(), changed: () => ctx.onChanged && ctx.onChanged() };
  C.view = view;
  const soon = () => C.view && C.view.soon();
  const startHtml = () => {
    const desc = A.profiles?.find(p => p.name === agent)?.description || A.ids[agent]?.description || A.agentTitle(agent);
    const sug = ['What needs me today?', "Summarise yesterday's chats with customers.", 'Which schedules failed this week?'];
    // round 4 (live, 21 Dec): "Donna AI is ready." showed under "No agent is answering. They all stopped." The line uses the
    // agent's engine state, the same one as the ring on its picture and its card on Agents.
    const d = down(); if (d) return downHtml(d);
    return `<div class="cx-start">${A.av(agent, 56, A.agentRing?.(agent) || '')}<h2>${esc(name)} is ready.</h2>${desc ? `<p>${esc(sentence(desc))}</p>` : ''}<div class="cx-sugs">${sug.map(s => `<button type="button" class="cx-sug" data-sug="${esc(s)}">${icon('chat')}<span>${esc(s)}</span>${icon('right', 'chev')}</button>`).join('')}</div></div>`;
  };
  // boards "Donna Is Stopped" and "Finance Clerk Could Not Start" (23 Dec 2026): an agent that cannot answer says so, says what
  // happens to your message, and starts from here. The buttons are only for who may use them (restart-routes.mjs)
  let why = null, starting = 0;
  const mayStart = () => A.isAdmin() || (agent !== 'default' && A.level(agent) === 'owner');
  const downHtml = d => {
    const failed = d.label === 'Could not start', box = A.can('box/running'), log = A.can('system/logs'), dark = { kind: 'dark' };
    const busy = d.busy || starting, w = busy && d.label === 'Stopping' ? 'stopping' : 'starting';
    const wait = `Your message waits ${failed && !busy ? 'until that is repaired' : `and is sent when ${esc(name)} runs again`}.`;
    const start = (label, o = {}) => (mayStart() ? btn(label, { ...o, attrs: 'data-x="start"' }) : '');
    if (failed && !why && log) readWhy();
    const text = busy ? `It takes about a minute. ${wait}` : failed ? `${why?.say ? esc(why.say) + ' ' : ''}${wait}` : wait;
    const acts = busy ? '' : failed ? (log ? btn('Open the Log', { ...dark, href: logHref(A, agent) }) + start('Start') : start('Start', dark)) + (A.isAdmin() ? btn('Open Health', { kind: 'ghost', href: '#/system/health' }) : '')
      : start(`${d.label === 'Stopped' ? 'Start' : 'Restart'} ${esc(name)}`, { ...dark, icon: d.label === 'Stopped' ? 'play' : 'refresh' }) + (box ? btn('Open Agents Running', { href: '#/box/running' }) : '');
    const title = busy ? `is ${w}` : failed ? 'could not start' : d.label === 'Stopped' ? 'is stopped' : 'is not answering';
    return `<div class="cx-start off">${A.av(agent, 56, busy ? 'run' : failed || d.label !== 'Stopped' ? 'fail' : 'off')}<h2>${esc(name)} ${title}.</h2><p>${text}${!busy && !mayStart() ? ' An admin can start it.' : ''}</p>${acts ? `<div class="cx-start-a">${acts}</div>` : ''}</div>`;
  };
  // why it could not start, in its log's own words
  const readWhy = () => {
    why = {}; A.h('/logs', agent, { q: { file: 'errors', lines: 200 } }).then(j => {
      const l = (j?.lines || []).map(x => String(x?.message ?? x?.text ?? x)).reverse().find(x => /could not start|failed to start|startup/i.test(x)); if (!l) return;
      const m = l.replace(/^.*?\b(?:ERROR|CRITICAL|WARNING)\b[\s:\]]*(?:[\w.]+:\s+)?/, '').replace(/^.*?(?:could not start|failed to start|startup failed)[:.]?\s*/i, '').trim();
      why = { say: m ? sentence(m.slice(0, 200).replace(/^./, c => c.toUpperCase())) : '' }; if (r.alive() && !sid) paint();
    }).catch(() => {});
  };
  // this agent's engine, asked now: the frame asks for all of them only every two minutes. An answer that fails changes nothing
  const readEng = async () => {
    const st = await A.h('/status', agent, { fresh: true }).catch(() => null); if (!st || !r.alive()) return;
    const was = down()?.label; (A._eng ||= {})[agent] = agentState(st); const now = down();
    if (!now) starting = 0;
    if (now?.label !== was || C.queue.length) { paint(); ctx.onState?.(); }
    if (!now) runQueue();
  };
  async function startAgent(b) {
    const all = agent === 'default', d = down();
    if (all && !await A.confirm({ title: `Start ${name}?`, body: `${name} is the main agent and runs the engine, so every agent stops for one to three minutes and reconnects. Replies in progress finish first.`, yes: `Start ${name}`, no: 'Cancel', danger: false })) return;
    if (await A.act(b, () => A.ui('/agent/restart', { body: { agent } })) === undefined) return;
    starting = Date.now(); if (d) paint();
    const again = async () => { if (!r.alive() || !starting) return; if (Date.now() - starting > 300e3) { starting = 0; paint(); return; } await readEng(); if (starting) setTimeout(again, 4000); };
    setTimeout(again, 4000);
  }

  // ---------- the run bar ----------
  let runShown = '';
  const drawRun = () => {
    const st = runState();
    runbar.hidden = !st;
    offEl.hidden = online(); if (online()) offEl.innerHTML = '';
    else if (!offEl.innerHTML) offEl.innerHTML = `<div class="note" data-tone="cau">${icon('warn')}<span>You are offline. ${sid ? 'You can read this chat, and your' : 'Your'} message waits here until the internet is back.</span>${tryAgain('data-net')}</div>`;
    if (!st) { runbar.innerHTML = runShown = ''; return; }
    const pg = st.progress, ph = A.phone(), took = st.elapsed != null ? dur(st.elapsed) : '';
    const right = [pg ? `<span class="cx-rb-p">${pg.done} of ${pg.total} done${pg.waiting ? `, ${pg.waiting} waiting` : ''}</span>` : '', took ? '<span class="num cx-rb-t" data-took></span>' : '', pg ? `<button class="icbtn cx-rb-x" type="button" data-rb="open" aria-expanded="${runOpen}" aria-label="${runOpen ? 'Hide' : 'Show'} ${esc(name)}'s checklist">${icon('down', runOpen ? 'cx-turn' : '')}</button>` : '', st.btn || ''].join('');
    // a phone has room for two short lines: what it does now, and the step and the time under it
    const short = ph && st.state === 'work', step = short && pg ? `Step ${Math.min(pg.done + 1, pg.total)} of ${pg.total}, ` : '';
    const html = `<div class="cx-rb" data-state="${st.state}"><div class="cx-rb-h">${st.ic}<${st.goto ? 'button type="button" data-rb="goto" aria-label="Go to it"' : 'span'} class="two"><span>${esc(short ? st.detail : st.label)}</span><small>${short ? `${step}<span class="num" data-took></span>` : esc(st.detail)}</small></${st.goto ? 'button' : 'span'}><span class="cx-rb-r">${right}</span></div>
      ${pg && runOpen ? `<div class="cx-rb-b"><p>${esc(name)}'s checklist.</p><ul>${pg.items.map(x => `<li data-s="${x.status}">${x.status === 'completed' ? icon('check', 'pos') : x.status === 'in_progress' ? ring() : '<span class="cx-todo-o"></span>'}<span>${esc(sentence(x.text))}</span></li>`).join('')}</ul></div>` : ''}</div>`;
    // only the time changes every second; Stop stays the same button, so a tap on it is never lost
    if (html !== runShown) { runShown = html; runbar.innerHTML = html; }
    runbar.querySelectorAll('[data-took]').forEach(x => { x.textContent = took; });
    // the step that works now counts its own seconds; the reply itself is drawn again only when something arrives
    tin.querySelectorAll('[data-t0]').forEach(x => { x.textContent = dur(Date.now() - x.dataset.t0); });
  };
  const runState = () => {
    const rn = C.run, stopBtn = `<button class="btn btn-sm" type="button" data-rb="stop">${icon('stop')}<span>Stop</span></button>`;
    if (rn && !rn.done && rn.conn === 'lost') return { state: 'lost', ic: `<span class="cx-rb-i neg">${icon('warn')}</span>`, label: 'Connection lost.', detail: `The connection to this reply dropped. ${name} may still be working on the AI box.`, btn: `<button class="btn btn-sm" type="button" data-rb="reconnect">Reconnect</button>` };
    if (!running()) return C.queue.length && C.paused ? { state: 'queued', ic: '<span class="cx-todo-o big"></span>', label: 'Queued.', detail: `${C.queue.length === 1 ? 'One message waits' : C.queue.length + ' messages wait'}. Send Next sends it now.`, btn: `<button class="btn btn-sm" type="button" data-rb="cancel">Cancel</button>` } : null;
    const ai = rn.ai, elapsed = Date.now() - rn.started, progress = progressOf(ai), quiet = Date.now() - (rn.lastAct || rn.started);
    if (rn.conn === 'reconnecting') return { state: 'reconnect', ic: ring(16), label: 'Reconnecting.', detail: 'Picking up the reply where it was.', elapsed, btn: stopBtn };
    if (rn.conn === 'connecting') return { state: 'start', ic: ring(16), label: 'Starting.', detail: `Waking ${name}'s engine. The first step comes in a few seconds.`, elapsed, btn: stopBtn };
    // on a phone the strip itself goes to the question, so its row keeps room for Stop
    const ask = ai.approval && !ai.approval.resolved, ph = A.phone();
    if (ask || C.secrets.length) return { state: 'you', goto: ph, ic: `<span class="cx-rb-i cau">${icon('key')}</span>`, label: 'Waiting for you.', detail: ph ? (ask ? 'It wants to run a command.' : 'It needs something from you.') : ask ? `${name} wants to run a command. It needs your yes.` : `${name} needs something from you below.`, progress, elapsed, btn: (ph ? '' : '<button class="btn btn-sm" type="button" data-rb="goto">Go to It</button>') + stopBtn };
    const open = [...ai.steps].reverse().find(x => !x.done);
    if (quiet >= 180e3) return { state: 'stale', ic: `<span class="cx-rb-i cau">${icon('warn')}</span>`, label: `No updates for ${Math.floor(quiet / 60e3)} minutes.`, detail: open ? `The last step was ${stepInfo(open.tool).name.replace(/\.$/, '')}. It may be stuck.` : 'It may be stuck.', progress, elapsed, btn: stopBtn };
    const doing = progress?.now || (open ? stepInfo(open.tool).name.replace(/\.$/, '') + (open.sum ? ': ' + open.sum : '') : ai.text ? 'Writing the reply' : 'Thinking');
    return { state: 'work', ic: ring(16), label: 'Working on it.', detail: sentence(doing.length > 120 ? doing.slice(0, 117) + '...' : doing), progress, elapsed, btn: stopBtn };
  };
  const tick = setInterval(() => {
    if (running() || C.secrets.length) {
      drawRun();
      tin.querySelectorAll('[data-asked]').forEach(x => { x.textContent = `Asked ${dur(Date.now() - +x.dataset.asked)} ago.`; });
      tin.querySelectorAll('.cx-ask').forEach(c => { const x = C.secrets.find(s => s.id === c.dataset.sid); const e = c.querySelector('.cx-exp'); if (x && e) { const left = Math.max(0, Math.round((x.expires - Date.now()) / 1000)); e.textContent = left ? 'Expires in ' + clockDur(left * 1000) : 'Expired'; } });
    }
  }, 1000);
  cleanup.push(() => clearInterval(tick));
  runbar.addEventListener('click', e => {
    const b = e.target.closest('[data-rb]'); if (!b) return;
    const a = b.dataset.rb;
    if (a === 'open') { runOpen = !runOpen; drawRun(); }
    else if (a === 'stop') stop();
    else if (a === 'reconnect') reconnect();
    else if (a === 'cancel') { C.queue = []; C.paused = false; keep(); paint(); }
    else if (a === 'goto') (tin.querySelector('.cx-appr, .cx-ask') || tin.lastElementChild)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // ---------- loading the chat ----------
  // how full the chat is, for the composer's memory pill: after it loads and after each reply
  const loadFill = () => { if (sid && A.ui) A.ui('/chat/fill', { q: { agent, sid } }).then(f => { C.fill = f; comp.update(); }).catch(() => {}); };
  async function load() {
    if (!sid) { paint(); comp.focus(); return; }
    loadFill();
    const kept = !C.run && C.limit === 150 ? keptMsgs(agent, sid) : null;
    const show = j => {
      const msgs = j.messages || [];
      if (!C.run) {
        C.items = toItems(msgs, ctx.row);
        C.items.forEach(it => { if (it.k === 'a') it.made = [...new Set(it.steps.filter(s => /^(write_file|patch)$/.test(s.tool) && !s.failed).map(s => s.args.path || s.args.file_path).filter(Boolean))].slice(0, 6); });
      }
      C.more = msgs.length >= C.limit;
      loaded = true; C.stick = true; paint();
    };
    // kept messages show at once; otherwise the page keeps its name, agent and message box, and a thin line moves under
    // the bar until the messages arrive (no grey shapes); after 8 s a line says the box is slow
    if (kept) show(kept);
    else if (!C.run) {
      tin.innerHTML = ''; host.classList.add('cx-wait');
      setTimeout(() => { if (host.classList.contains('cx-wait') && r.alive() && !tin.querySelector('.cx-slow-say')) tin.innerHTML = '<p class="cx-slow-say" role="status">Still opening. The AI box is slow to answer right now.</p>'; }, 8000);
    }
    try {
      const j = await (C.limit === 150 ? fetchMsgs(A, agent, sid, C.limit) : A.h(`/sessions/${encodeURIComponent(sid)}/messages`, agent, { q: { limit: C.limit, order: 'latest' } }));
      host.classList.remove('cx-wait', 'cx-slow');
      if (!r.alive()) return;
      const same = kept && (kept.messages || []).length === (j.messages || []).length && JSON.stringify((kept.messages || []).slice(-1)) === JSON.stringify((j.messages || []).slice(-1));
      if (!same) { const keepScroll = kept ? C.stick : true; show(j); C.stick = keepScroll; }
      A.ui('/thinking', { q: { session: sid } }).then(t => { let n = 0; for (const x of t?.items || []) { const u = C.items.findIndex(it => it.k === 'u' && it.text && x.u && it.text.trim() === String(x.u).trim()); const a = u >= 0 ? C.items.slice(u + 1).find(it => it.k === 'a') : null; if (a && !a.think && x.think) { a.think = x.think; n++; } } if (n && r.alive()) paint(); }).catch(() => {});
      A.h(`/sessions/${encodeURIComponent(sid)}/latest-descendant`, agent).then(d => { const id = d?.id || d?.session_id || d?.session?.id; if (id && id !== sid && r.alive()) { C.newer = id; paint(); } }).catch(() => {});
    } catch (e) {
      host.classList.remove('cx-wait');
      if (!r.alive() || (kept && e.status !== 404)) return;
      tin.innerHTML = e.status === 404 ? `<div class="empty"><span class="icbox">${icon('chat')}</span><b>This chat is gone.</b><small>It may have been deleted. Pick another chat or start a new one.</small></div>` : `<div class="card">${empty(esc(didNotLoad('this chat')), `${esc(whyNot(e))} Check the connection, then try again.`, 'warn', 'cau', tryAgain('data-x="load"'))}</div>`;
      return;
    }
    if (!C.run && !C.readOnly) peek();
    secretsCheck();
    A.ui('/local-browser/status', { q: { session: sid } }).then(s => { browser = { linked: !!(s && (s.session === true || s.session?.linked || (s.session && s.session.id))), connected: !!s?.connected }; comp.update(); }).catch(() => {});
  }

  // ---------- sending ----------
  const compose = p => {
    const toolsPre = p.tools && p.tools.length ? `[Use these tools for this: ${p.tools.map(t => t.label).join(', ')}]\n\n` : '';
    const full = toolsPre + p.text + (p.paths || []).map(x => `\n[Attached file: ${x}]`).join('');
    return p.images && p.images.length ? [{ type: 'text', text: full }, ...p.images.map(u => ({ type: 'image_url', image_url: { url: u.url } }))] : full;
  };
  async function send(p) {
    if (C.edit) return sendEdited(p);
    if (running()) {
      if (p.mode === 'steer' && C.run.id) return steer(p);
      C.queue.push(p); keep(); comp.update(); A.toast('Queued. It goes after this reply.'); return;
    }
    if (!online() || down()) { C.queue.push(p); C.paused = false; keep(); comp.update(); paint(); return; }
    return go(p);
  }
  async function go(p) {
    const s = comp.sendSettings();
    if (!sid) {
      try { const j = await A.g('/api/sessions', agent, { body: s.cwd ? { cwd: s.cwd } : {} }); sid = j.session?.id || j.id; }
      catch (x) { A.toast(x.message || 'Could not start a chat.', 'neg'); comp.setText(p.text); return; }
      C.sid = sid; comp.moveDraft('new');
      history.replaceState(null, '', A.href('chat', agent, sid));
      ctx.onCreated && ctx.onCreated(sid, p.text);
    }
    C.items.push({ k: 'u', text: p.text, imgs: p.images || [], files: p.paths || [], tools: (p.tools || []).map(t => t.label), at: Date.now(), steer: null });
    const ai = { k: 'a', at: Date.now(), end: Date.now(), steps: [], text: '', think: '', live: true, model: s.modelName, effort: s.effort };
    C.items.push(ai);
    const rn = C.run = { ai, ctl: new AbortController(), started: Date.now(), lastAct: Date.now(), conn: 'connecting', done: false, payload: p, allowAll: s.allowAll };
    keep(); C.stick = true; C.view && C.view.paint(); C.view && C.view.changed();
    try {
      const res = await A.g(`/api/sessions/${encodeURIComponent(sid)}/chat/stream`, agent, { body: { message: compose(p), ...s.body }, raw: true, signal: rn.ctl.signal });
      rn.conn = 'live';
      await readStream(res, ev => onEvent(rn, ev));
    } catch (x) {
      if (x.name !== 'AbortError') {
        rn.ai.error = x.status === 409 ? { kind: 'update', text: x.message } : x.status ? { text: x.status === 429 ? 'Too many messages at once. Wait a moment, then send again.' : x.status === 404 ? 'This chat is gone. Start a new one.' : x.message } : { kind: 'net', text: x.message };
      }
    }
    finish(rn);
  }
  async function readStream(res, on) {
    const rd = res.body.getReader(), dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { value, done } = await rd.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let k2; while ((k2 = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, k2); buf = buf.slice(k2 + 2);
        let ev = '', data = ''; for (const l of block.split('\n')) { if (l.startsWith('event:')) ev = l.slice(6).trim(); else if (l.startsWith('data:')) data += l.slice(5).trim(); }
        if (!data) continue; let d; try { d = JSON.parse(data); } catch (e) { continue; }
        if (!d.type && ev) d.type = ev;
        on(d);
      }
    }
  }
  function onEvent(rn, e) {
    let ai = rn.ai; rn.lastAct = Date.now(); if (rn.conn !== 'live') rn.conn = 'live';
    ai.end = Date.now();
    switch (e.type) {
      case 'run.started': rn.id = e.run_id; if (e.runtime?.model) ai.model = modelLabel(e.runtime.model); if (rn.stopWanted) stop(); break;
      case 'assistant.delta': ai.text += e.delta || e.text || ''; break;
      case 'assistant.commentary': if (!e.already_streamed && e.text) ai.text += (ai.text ? '\n\n' : '') + e.text; break;
      case 'tool.started': { const a = noRunKey(parse(e.args)); if (/^todo/.test(e.tool_name || '')) { readTodos(ai, a); break; } ai.steps.push({ tool: e.tool_name || 'tool', args: a, sum: e.preview || stepSum(a), done: false, t0: Date.now(), callId: e.tool_call_id || e.call_id || '' }); if (/^todo/.test(e.tool_name || '')) readTodos(ai, a); break; }
      case 'tool.progress': if (e.tool_name === '_thinking') { ai.t0think = ai.t0think || Date.now(); ai.think += e.delta || ''; ai.thinkSecs = Math.max(1, Math.round((Date.now() - ai.t0think) / 1000)); } else { const s = [...ai.steps].reverse().find(x => !x.done); if (s && (e.preview || e.message)) s.prog = String(e.preview || e.message).slice(0, 160); } break;
      case 'tool.completed': case 'tool.failed': { if (/^todo/.test(e.tool_name || '')) { readTodos(ai, null, e.result); break; } const s = [...ai.steps].reverse().find(x => !x.done && x.tool === e.tool_name) || [...ai.steps].reverse().find(x => !x.done); if (s) { s.done = true; s.failed = e.type === 'tool.failed' || failedOut(e.result || e.output); s.secs = (Date.now() - s.t0) / 1000; const o = e.result ?? e.output; if (o != null) s.out = String(outOf(typeof o === 'string' ? o : JSON.stringify(o))).slice(0, 20000); if (/^todo/.test(s.tool)) readTodos(ai, s.args, e.result); if (/^(write_file|patch)$/.test(s.tool) && !s.failed) (ai.made = ai.made || []).push(s.args.path || s.args.file_path); } break; }
      case 'reasoning.delta': case 'assistant.reasoning': ai.think += e.delta || e.text || ''; break;
      case 'approval.request':
        ai.approval = { title: e.title, command: e.command, description: e.description || e.reason, choices: e.choices, request_id: e.request_id, t0: Date.now() };
        if (rn.allowAll && rn.id) { const pick = (e.choices || ['once']).includes('session') ? 'session' : 'once'; A.g(`/v1/runs/${encodeURIComponent(rn.id)}/approval`, agent, { body: { choice: pick, ...(e.request_id ? { request_id: e.request_id } : {}) } }).then(() => { ai.approval.resolved = pick; ai.approval.auto = true; ai.approval.at = Date.now(); soon(); }).catch(() => {}); }
        secretsCheck(); C.view && C.view.changed(); break;
      case 'approval.responded': if (ai.approval) { ai.approval.resolved = e.choice || 'once'; ai.approval.at = ai.approval.at || Date.now(); } break;
      case 'assistant.completed': { const c = noThink(textOf(e.content || '')); if (c && c.length >= ai.text.length) ai.text = c; if (e.runtime?.model) ai.model = modelLabel(e.runtime.model); break; }
      case 'run.completed':
        if (e.pending_steer) { const w = C.items.filter(it => it.k === 'u' && it.steer === 'sent'); for (const u of w) { C.items.splice(C.items.indexOf(u), 1); C.queue.unshift({ text: u.text, images: u.imgs, paths: [], tools: [] }); } }
        else C.items.forEach(it => { if (it.k === 'u' && it.steer === 'sent') it.steer = 'delivered'; });
        loadFill();
        break;
      case 'aqeelos.steer': if (e.text && !C.items.some(it => it.k === 'u' && it.steer && it.text === e.text)) { C.items.push({ k: 'u', text: e.text, imgs: [], files: [], tools: [], at: Date.now(), steer: 'sent' }); } break;
      case 'run.steered': { const u = [...C.items].reverse().find(it => it.k === 'u' && (it.steer === 'sending' || it.steer === 'sent')); if (u) u.steer = 'delivered'; break; }
      case 'run.failed': ai.error = { text: e.error?.message || e.error || `${name} stopped with an error.` }; break;
      case 'run.cancelled': case 'run.interrupted': ai.stopped = true; break;
      default: return;
    }
    soon();
  }
  function finish(rn) {
    rn.done = true; const ai = rn.ai; ai.live = false;
    ai.steps.forEach(s => { if (!s.done) { s.done = true; s.secs = (Date.now() - (s.t0 || Date.now())) / 1000; } });
    ai.text = ai.text.replace(/\n*\*Stopped\.\*\s*$/, '');
    ai.result = { state: ai.stopped ? 'stopped' : ai.error ? 'failed' : 'done', ms: Date.now() - rn.started, steps: ai.steps.length, failed: ai.steps.filter(s => s.failed).length, model: ai.model, effort: ai.effort };
    if (ai.approval && !ai.approval.resolved) ai.approval = null;
    const into = C.items.filter(it => it.k === 'u' && it.steer === 'delivered' && C.items.indexOf(it) > C.items.indexOf(ai));
    for (const u of into) { C.items.splice(C.items.indexOf(u), 1); C.items.splice(C.items.indexOf(ai), 0, u); }
    if (C.run === rn) C.run = null;
    if (rn.ai.error?.kind === 'net' && rn.payload && !C.queue.includes(rn.payload)) { /* the message is kept: Reconnect sends it again */ }
    keep();
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') { try { new Notification(`${name}: ${ai.result.state === 'done' ? 'finished' : ai.result.state === 'failed' ? 'stopped with a problem' : 'stopped'}`, { body: ctx.title ? ctx.title() : '', tag: 'aq-run' }); } catch (e) { /* not allowed */ } }
    if (C.view) { C.view.paint(); C.view.changed(); }
    runQueue();
  }
  function runQueue() {
    if (running() || C.paused || !C.queue.length || !online() || down()) return;
    const p = C.queue.shift(); keep(); go(p);
  }
  async function stop() {
    const rn = C.run; if (!rn || rn.done) return;
    C.paused = true;
    if (!rn.id) { rn.stopWanted = true; setTimeout(() => { if (!rn.done && rn.stopWanted) rn.ctl?.abort(); }, 10000); return; }
    try { await A.g(`/v1/runs/${encodeURIComponent(rn.id)}/stop`, agent, { body: {} }); } catch (e) { /* the stream ends anyway */ }
    setTimeout(() => { if (!rn.done) rn.ctl?.abort(); }, 1500);
  }
  async function steer(p) {
    const u = { k: 'u', text: p.text, imgs: [], files: [], tools: [], at: Date.now(), steer: 'sending', payload: p };
    C.items.push(u); C.stick = true; paint();
    try { await A.g(`/v1/runs/${encodeURIComponent(C.run.id)}/steer`, agent, { body: { text: p.text } }); if (u.steer === 'sending') u.steer = 'sent'; }
    catch (e) { u.steer = 'failed'; u.err = e.message; }
    soon();
  }
  // a waiting steer goes first: the current step is stopped and the message is sent as the next one
  async function steerNowQueue() { C.paused = false; const rn = C.run; if (rn?.id) { try { await A.g(`/v1/runs/${encodeURIComponent(rn.id)}/stop`, agent, { body: {} }); } catch (e) { /* ends anyway */ } setTimeout(() => { if (!rn.done) rn.ctl?.abort(); }, 1500); } A.toast('Stopping the current step. Your message goes next.'); }
  async function tell(text) { if (running() && C.run.id) steer({ text }); else go({ text, images: [], paths: [], tools: [] }); }
  async function reconnect() {
    const last = [...C.items].reverse().find(it => it.k === 'a');
    let j = null; try { j = await A.api(A.qs('/ui/live', { peek: 1, agent, session: sid })); } catch (e) { A.toast('Still cannot reach the AI box: ' + e.message, 'neg'); return; }
    if (j && j.live) { if (C.run) { C.run.conn = 'reconnecting'; } follow(); return; }
    if (last?.error?.kind === 'net' && C.run == null) { const u = [...C.items].reverse().find(it => it.k === 'u'); C.items.splice(C.items.lastIndexOf(last), 1); if (u) { C.items.splice(C.items.lastIndexOf(u), 1); go({ text: u.text, images: u.imgs, paths: u.files, tools: [] }); } return; }
    load();
  }
  // ---------- a reply that runs in another tab or after a reload: follow it ----------
  async function peek() {
    if (!sid || C.run || C.following) return;
    try { const j = await A.api(A.qs('/ui/live', { peek: 1, agent, session: sid })); if (j?.live && r.alive()) follow(j.since); } catch (e) { /* asked again later */ }
  }
  async function follow(since) {
    if (C.following) return; C.following = true;
    const ctl = new AbortController(); cleanup.push(() => ctl.abort());
    try {
      const res = await fetch(A.qs('/ui/live', { agent, session: sid }), { headers: { 'x-hui': '1' }, credentials: 'same-origin', signal: ctl.signal });
      if (res.status !== 200 || !res.body) return;
      const ai = { k: 'a', at: Date.now(), end: Date.now(), steps: [], text: '', think: '', live: true, model: '' };
      const rn = C.run = { ai, ctl, started: since ? tms(since) : Date.now(), lastAct: Date.now(), conn: 'live', done: false, following: true };
      let shown = false;
      await readStream(res, ev => {
        if (!shown) {
          shown = true;
          const um = ev.type === 'run.started' ? textOf(ev.user_message?.content || '') : '';
          // the reply in progress takes the place of what the history already holds of it
          const lu = C.items.map(x => x.k).lastIndexOf('u');
          if (lu >= 0 && (!um || C.items[lu].text === um.replace(TOOLS, '').replace(FILE, '').trim())) C.items.splice(lu + 1);
          else if (um) C.items.push({ k: 'u', text: um.replace(TOOLS, '').replace(FILE, '').trim(), imgs: [], files: [], tools: [], at: Date.now(), steer: null });
          C.items.push(ai); keep();
        }
        onEvent(rn, ev);
      });
      finish(rn);
      if (r.alive()) setTimeout(load, 300);
    } catch (e) { if (C.run?.following && !ctl.signal.aborted) { C.run.conn = 'lost'; soon(); } }
    finally { C.following = false; }
  }
  let engAt = Date.now();
  const watch = setInterval(() => {
    if (document.hidden) return;
    if (sid && !C.run && loaded && !C.readOnly) peek();
    // while its engine does not run: look every 15 seconds whether someone started it
    if (down() && !starting && Date.now() - engAt > 15e3) { engAt = Date.now(); readEng(); }
  }, 5000);
  cleanup.push(() => clearInterval(watch));

  // ---------- secrets asked in the chat ----------
  let secT = 0;
  async function secretsCheck() {
    clearTimeout(secT);
    if (!r.alive() || C.readOnly) return;
    let items = null;
    try { items = (await A.ui('/secrets/pending', { q: { agent } }))?.items || []; } catch (e) { items = null; }
    if (items && r.alive()) {
      const ids = new Set(items.map(x => x.id));
      for (const x of C.secrets) if (!ids.has(x.id) && !x.answered) C.secretLog.push({ ic: 'warn', tone: 'cau', text: `The request expired at ${clock(Date.now())}. Ask ${name} again when you have it.` });
      const prev = C.secrets.map(x => x.id).join();
      C.secrets = items.map(x => ({ ...(C.secrets.find(y => y.id === x.id) || {}), ...x }));
      if (prev !== C.secrets.map(x => x.id).join()) { C.stick = true; paint(); }
    }
    if (running() || C.secrets.length) secT = setTimeout(secretsCheck, 2500);
  }
  cleanup.push(() => clearTimeout(secT));
  async function secretAnswer(card, act) {
    const id = card.dataset.sid, x = C.secrets.find(s => s.id === id); if (!x) return;
    const err = card.querySelector('.cx-ask-err'); err.textContent = '';
    if (act === 'eye') { const i = card.querySelector('[data-val]'), b = card.querySelector('[data-sec=eye]'), on = i.type === 'password'; i.type = on ? 'text' : 'password'; b.setAttribute('aria-pressed', on); if (on) setTimeout(() => { if (i.isConnected) { i.type = 'password'; b.setAttribute('aria-pressed', 'false'); } }, 30000); return; }
    const btns = card.querySelectorAll('button'); btns.forEach(b => { b.disabled = true; });
    try {
      if (act === 'no') { if (x.kind !== 'browser') await A.ui('/secrets/' + encodeURIComponent(id), { body: { cancel: true } }).catch(() => {}); C.secretLog.push({ ic: 'x', tone: '', text: `You said not now. ${name} carries on without it.` }); }
      else if (act === 'send') { const v = card.querySelector('[data-val]').value; if (!v) { err.textContent = 'Paste it first.'; btns.forEach(b => { b.disabled = false; }); card.querySelector('[data-val]').focus(); return; } await A.ui('/secrets/' + encodeURIComponent(id), { body: { value: v } }); C.secretLog.push({ ic: 'check', tone: 'pos', text: `Sent securely at ${clock(Date.now())}.${x.mode === 'type' ? ` ${name} typed it in without seeing it.` : ` Stored as ${x.name}.`}` }); }
      else if (act === 'open') { const where = card.querySelector('.cx-choice[aria-pressed="true"]')?.dataset.where || 'server'; await A.ui('/browser-choice/' + encodeURIComponent(id), { body: { where, session: sid, title: ctx.title ? ctx.title() : '' } }); C.secretLog.push({ ic: 'check', tone: 'pos', text: where === 'yours' ? `${name} works in a new window of your browser. You can watch and take over.` : `${name} carries on on its own screen. Watch it with the screen button.` }); if (where === 'yours') browser = { ...browser, linked: true }; }
      x.answered = true; C.secrets = C.secrets.filter(s => s.id !== id); paint();
    } catch (e) { err.textContent = /not connected|extension/i.test(e.message) ? 'Your browser is not connected yet. Set it up on the browser button in the top bar.' : e.message; btns.forEach(b => { b.disabled = false; }); }
  }

  // ---------- clicks in the thread ----------
  tin.addEventListener('contextmenu', e => { const ub = e.target.closest('.cx-u .cx-bub'), ui = ub && +ub.closest('[data-u]').dataset.u; if (ub && mayEdit(C.items[ui])) { e.preventDefault(); userMenu(ub, C.items[ui], ui); } });
  tin.addEventListener('click', async e => {
    const f = e.target.closest('[data-fold]');
    if (f) { const k = f.dataset.fold; if (C.open.has(k)) C.open.delete(k); else C.open.add(k); paint(); return; }
    const sg = e.target.closest('[data-sug]'); if (sg) { go({ text: sg.dataset.sug, images: [], paths: [], tools: [] }); return; }
    const cp = e.target.closest('[data-copy]'); if (cp) { copy(A, cp.dataset.copy, 'Copied the call id.'); return; }
    const cc = e.target.closest('[data-copy-code]'); if (cc) { copy(A, cc.closest('.cx-code').querySelector('code').textContent, 'Copied the code.'); return; }
    const pic = e.target.closest('[data-pics]'); if (pic) { lightbox(C.items[+pic.dataset.pics].imgs, +pic.dataset.k); return; }
    const gp = e.target.closest('[data-gp]'); if (gp) { lightbox(sentPics(C.items[+gp.dataset.gp]), +gp.dataset.k); return; }
    const pin = e.target.closest('[data-pic]'); if (pin) { const all = [...tin.querySelectorAll('[data-pic]')].map(x => ({ url: x.dataset.pic, name: x.dataset.name || baseName(x.dataset.pic) })); lightbox(all, [...tin.querySelectorAll('[data-pic]')].indexOf(pin)); return; }
    const ch = e.target.closest('.cx-choice'); if (ch) { const x = C.secrets.find(s => s.id === ch.closest('.cx-ask').dataset.sid); if (x) { x.pick = ch.dataset.where; ch.parentElement.querySelectorAll('.cx-choice').forEach(c => c.setAttribute('aria-pressed', c === ch)); } return; }
    const sec = e.target.closest('[data-sec]'); if (sec) { secretAnswer(sec.closest('.cx-ask'), sec.dataset.sec); return; }
    const ap = e.target.closest('[data-appr]');
    if (ap) {
      const a = C.items[+ap.dataset.i]; if (!a?.approval || !C.run?.id) return;
      const ok = await A.act(ap, () => A.g(`/v1/runs/${encodeURIComponent(C.run.id)}/approval`, agent, { body: { choice: ap.dataset.appr, ...(ap.dataset.rid ? { request_id: ap.dataset.rid } : {}) } }));
      if (ok !== undefined) { a.approval.resolved = ap.dataset.appr; a.approval.at = Date.now(); paint(); }
      return;
    }
    const x = e.target.closest('[data-x]');
    // a phone has no hover: a tap on your own message opens its menu as a sheet
    if (!x && A.phone()) { const ub = e.target.closest('.cx-u .cx-bub'), ui = ub && +ub.closest('[data-u]').dataset.u; if (ub && mayEdit(C.items[ui]) && !e.target.closest('a,button')) { userMenu(ub, C.items[ui], ui); return; } }
    if (!x) return;
    const act = x.dataset.x;
    if (act === 'start') startAgent(x);
    else if (act === 'load') load();
    else if (act === 'copy') copy(A, C.items[+x.dataset.i].text, 'Copied the reply.');
    else if (act === 'u-copy') copy(A, C.items[+x.dataset.i].text, 'Copied your message.');
    else if (act === 'u-edit') startEdit(C.items[+x.dataset.i]);
    else if (act === 'edit-cancel') endEdit(false);
    else if (act === 'retry') { const u = [...C.items].reverse().find(it => it.k === 'u'); if (u && !running()) go({ text: u.text, images: u.imgs, paths: u.files, tools: [] }); }
    else if (act === 'fork') ctx.actions.fork({ id: sid, agent });
    else if (act === 'earlier') { C.limit = Math.min(C.limit * 2 + 150, 5000); const h = thread.scrollHeight; await load(); thread.scrollTop = thread.scrollHeight - h; }
    else if (act === 'reconnect') reconnect();
    else if (act === 'reload') location.reload();
    else if (act === 'model') comp.openModel();
    else if (act === 'steer-now') steerNowFromThread();
    else if (act === 'steer-again') { const u = C.items[+x.dataset.i]; if (u && running() && C.run.id) { C.items.splice(+x.dataset.i, 1); steer({ text: u.text }); } else if (u) { C.items.splice(+x.dataset.i, 1); go({ text: u.text, images: [], paths: [], tools: [] }); } }
  });
  function steerNowFromThread() {
    const wait = C.items.filter(it => it.k === 'u' && (it.steer === 'sent' || it.steer === 'sending'));
    for (const u of wait) C.items.splice(C.items.indexOf(u), 1);
    C.queue.unshift(...wait.map(u => ({ text: u.text, images: [], paths: [], tools: [] })));
    keep(); paint(); steerNowQueue();
  }
  tin.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input[data-val]')) { e.preventDefault(); secretAnswer(e.target.closest('.cx-ask'), 'send'); } });

  // ---------- slash commands that the app handles ----------
  function slash(cmd, arg) {
    if (cmd === '/new' || cmd === '/clear') A.go(A.href('chat', agent, 'new'));
    else if (cmd === '/model') comp.openModel();
    else if (cmd === '/reasoning') { const a = arg.toLowerCase() === 'off' ? 'none' : arg.toLowerCase(); if (EFFORTS.includes(a)) { comp.setEffort(a); A.toast('It thinks ' + EFFORT_LABEL[a].toLowerCase() + ' now.'); } else comp.openEffort(); }
    else if (cmd === '/title') { if (sid) ctx.actions.rename({ id: sid, agent }, arg || undefined); }
    else if (cmd === '/fork') { if (sid) ctx.actions.fork({ id: sid, agent }); }
    else if (cmd === '/reload') { load(); A.toast('Loaded the chat again.'); }
    else if (cmd === '/compress') go({ text: '/compress', images: [], paths: [], tools: [] });
  }

  const onOnline = () => { reached = false; paint(); runQueue(); };
  offEl.addEventListener('click', async e => {
    const b = e.target.closest('[data-net]'); if (!b) return; b.disabled = true;
    reached = await fetch('/healthz', { cache: 'no-store' }).then(x => x.ok, () => false);
    if (!reached) { b.disabled = false; A.toast('Still offline. Your message is kept.', 'neg'); return; }
    A.netCheck?.(true); if (!C.items.length && sid) load(); else paint(); runQueue();
  });
  addEventListener('online', onOnline); addEventListener('offline', onOnline);
  cleanup.push(() => { removeEventListener('online', onOnline); removeEventListener('offline', onOnline); });
  if (C.run && !C.run.done) { C.stick = true; paint(); } else load();
  readEng();
  if (C.run && !C.run.done) secretsCheck();
  return {
    leave() {
      // a first message that still waits (no internet, or the agent does not run) has no chat yet: its words go back into the draft
      if (!sid && C.queue.length) comp.keepText(C.queue.map(q => q.text).filter(Boolean).join('\n\n'));
      cleanup.forEach(f => f()); comp.destroy(); cancelAnimationFrame(raf); if (C.view === view) C.view = null;
    },
    running, sid: () => sid, stop, setText: t => { comp.setText(t); comp.focus(); },
  };
}
