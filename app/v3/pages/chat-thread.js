// One chat (boards "Thread", "Replies", "Run", "Secrets", "Start", "Formatting", "Phone"): your messages on the right,
// the agent's reply column with one line above each answer for what it did (its thoughts and steps, which open there), the run
// bar above the message box with the agent's checklist, approvals, secrets asked in the chat, and how a stopped or failed
// reply ended. Behaviour and server calls follow the old front end (chat.js, run-status.js):
//   messages   /hapi /sessions/<id>/messages?limit=150&order=latest, /ui/thinking?session=, /hapi /sessions/<id>/latest-descendant
//   a new chat /gapi /api/sessions {cwd}; the reply /gapi /api/sessions/<id>/chat/stream (server-sent events)
//   while it runs /gapi /v1/runs/<run>/stop, /steer {text}, /approval {choice, request_id}
//   another tab's reply /ui/live?peek=1 and /ui/live (the same events again)
//   secrets /ui/secrets/pending?agent=, /ui/secrets/<id> {value | cancel}, /ui/browser-choice/<id> {where, session, title}
//   my browser /ui/local-browser/status?session=, /ui/local-browser/off {session}
import { icon } from '../icons.js';
import { brandLogo, brandOf } from '../cues.js';
import { esc, sentence, clock, when, plural, t as tms, alone } from '../fmt.js';
import { tag, avatar, btn, tryAgain, empty, didNotLoad } from '../ui.js';
import { people, isGroup, marks, noNotes, picQuery, replyOf } from './chat-people.js';
import { askWords, stepWords, logHref, startReason } from './needs.js';
import { agentState } from './box-lib.js';
import { reply } from './chat-md.js';
import { attachment, fileChip, pictureHtml, pictures } from './chat-media.js';
import { mayStartPrivate, senderLabel } from './chat-conversations.js';
import { outgoing, draftCopies, agentDraftStore } from './drafts.js';
import { verifySend } from '../session.js';
import { composer, EFFORT_LABEL, EFFORTS } from './chat-composer.js';
import { flowsOf, flowStep, mend, aboutLine, aboutOf, openFlow, keptFlow, onFlow, flowCards } from './flow-host.js';
import { ring, markIn, stepInfo, stepSum, lightbox, copy, dur, baseName, clockDur, listMenu, srcName, modelName } from './chat-ui.js';

// chats with a reply running or messages waiting, kept while you move between chats and pages
export const LIVE = new Map();
// round 8 (owner, 21 Dec 2026, on grey bars while a chat opens: "it looks like it's not perfect... is there any other"):
// a chat's last messages are kept for 10 minutes, and asked for as soon as the pointer rests on its row, so most chats
// open with their real messages at once; the box is asked again in the background and the thread updates if it changed.
const MSGS = new Map(), MSG_KEEP = 10 * 60e3, MSG_MAX = 30;
const msgKey = (agent, sid) => agent + '|' + sid;
function fetchMsgs(A, agent, sid, limit = 150) {
  const k = msgKey(agent, sid), item = MSGS.get(k), viewer = A.me;
  const had = item?.viewer === viewer ? item : null;
  // A cached message may be minutes old when a pointer starts a new read. Time the request itself.
  if (had?.p && Date.now() - had.started < 5e3) return had.p;
  const p = A.h(`/sessions/${encodeURIComponent(sid)}/messages`, agent, { q: { limit, order: 'latest' } })
    .then(j => { if (MSGS.get(k)?.p !== p) return j; MSGS.set(k, { viewer, at: Date.now(), j, p: null }); while (MSGS.size > MSG_MAX) MSGS.delete(MSGS.keys().next().value); return j; },
      e => { if (MSGS.get(k)?.p === p) MSGS.delete(k); throw e; });
  MSGS.set(k, { ...had, viewer, started: Date.now(), p });
  return p;
}
export function prefetchChat(A, agent, sid) {
  const h = MSGS.get(msgKey(agent, sid));
  if (!sid || (h?.viewer === A.me && (h?.p || (h?.j && Date.now() - h.at < 30e3)))) return;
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
// Carry external chats into an app conversation. Put the source last, since the first words become its title.
const HERE = ['api_server', 'bot_room', 'kirimdev'];
export const takesMessages = source => !source || HERE.includes(source);
const FROM = /\s*\[This carries on the chat "([^"\]]*)" \(([^)\]]+)\)\.[^\]]*\]\s*$/;
export const fromLine = f => `\n\n[This carries on the chat "${String(f.title || 'Chat').replace(/["\[\]\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)}" (${f.id}). Look back at it with session_search when you need what was said there.]`;
const bare = t => String(t || '').replace(FROM, '').replace(TOOLS, '').replace(FILE, '').trim();
// what the next new chat with an agent carries on, and the message that starts it: { from: { id, title }, start }
const NEXT = new Map();
// The server scopes cards to this person. Only an explicit empty session is shared across running chats.
export const cardForChat = (card, sid, running) => card.session === '' ? running : !!sid && card.session === sid;
// The response can stream long after the engine accepted the message. A request
// that ends without opening a stream is a refusal, even if the UI handled it.
export function acceptedMessage(start) {
  return new Promise((resolve, reject) => start(() => resolve(true)).then(() => resolve(false), reject));
}
export function carryOn(A, agent, from, start = null) { NEXT.set(agent, { viewer: A.me, from, start }); A.go(A.href('chat', agent, 'new')); }
// Show only the customer's words and keep the tool run key out of the conversation.
const KIRIM = /^WHATSAPP (TEST )?CHAT\b/;
const RUNKEY = /\s*Run key for your tools in this chat: [^\n]*/g;
const customerSaid = t => {
  const m = t.match(/New inbound messages[^\n]*\n([\s\S]*?)(\n\n|$)/);
  const l = (m ? m[1] : '').split('\n').filter(x => x.startsWith('CUSTOMER: ')).map(x => x.slice(10));
  return l.length ? l.join('\n') : 'A message from the customer';
};
function stepFields(value, args = false) {
  if (Array.isArray(value)) return value.map(v => stepFields(v));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => !k.startsWith('_aq_') && (!args || k !== 'run')).map(([k,v]) => [k, stepFields(v)]));
}
const textOf = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter(x => x?.type === 'text').map(x => x.text).join('\n') : '');
const imagesOf = c => (Array.isArray(c) ? c.filter(x => x?.type === 'image_url').map((x, i) => ({ url: typeof x.image_url === 'string' ? x.image_url : x.image_url?.url, name: x.image_url?.name || 'picture-' + (i + 1) + '.png' })).filter(x => typeof x.url === 'string' && x.url) : []);
const parse = a => { if (a && typeof a === 'object') return a; try { return JSON.parse(a); } catch (e) { return a ? { value: a } : {}; } };
// What a tool from outside answered is saved with a note to the model around it, and many tools are saved as the engine's tool_call
// with the real call inside. Here both are as they were: the tool, what went in, what came back.
const WRAP = /^<untrusted_tool_result[^>]*>\n[\s\S]*?\n\n([\s\S]*)\n<\/untrusted_tool_result>\s*$/;
const calledTool = (name, a) => {
  const c = name === 'tool_call' ? Array.isArray(a.calls) ? a.calls.length === 1 && a.calls[0] : a : null;
  if (typeof c?.name === 'string') return { tool: c.name, args: stepFields(parse(c.arguments), true) };
  return { tool: name, args: Array.isArray(a.calls) ? { ...a, calls: a.calls.map(x => (x?.arguments ? { ...x, arguments: stepFields(parse(x.arguments), true) } : x)) } : a };
};
const outOf = c => { const s = textOf(c).replace(WRAP, '$1'); try { const j = stepFields(JSON.parse(s)); return typeof j === 'object' && j ? (j.output ?? j.result ?? j.error ?? JSON.stringify(j, null, 2)) : s; } catch (e) { return s; } };
const failedOut = s => /"error":\s*"(?!null)|BLOCKED:|^Error:/m.test(String(s || ''));
const noThink = s => String(s || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
const todoStatus = v => (['pending', 'in_progress', 'completed', 'cancelled'].includes(v) ? v : 'pending');
function readTodos(ai, args, result) {
  let l = null;
  try { const r = typeof result === 'string' ? JSON.parse(result) : result; if (Array.isArray(r?.todos)) l = r.todos; } catch (e) { /* not a list */ }
  if (!l && Array.isArray(args?.todos) && !args.merge) l = args.todos;
  if (l) ai.todos = l.map(x => ({ text: String(x.content || x.text || ''), status: todoStatus(x.status) }));
}
// The engine does not send what a step gave back while it works. The saved chat has it, and the card of a flow needs it.
// A saved step belongs to one step only, and every step takes its own, also one that has its answer already: the same test run
// twice gives two answers. One saved with other words is taken by its place, and only when the chat holds the whole turn.
export function fillSteps(steps, items) {
  const from = items.findLastIndex(x => x.k === 'u' && !x.steer), saved = items.slice(from + 1).flatMap(x => x.steps || []), free = new Set(saved), own = new Map();
  const take = (s, x) => { if (x && free.delete(x)) own.set(s, x); }, same = s => s.tool + JSON.stringify(s.args), of = (l, s) => l.filter(x => x.tool === s.tool);
  for (const s of steps) take(s, [...free].find(x => same(x) === same(s)));
  if (from >= 0) for (const s of steps) if (!own.has(s) && of(steps, s).length === of(saved, s).length) take(s, of(saved, s)[of(steps, s).indexOf(s)]);
  return steps.filter(s => {
    const { out, failed, slip } = own.get(s) || {};
    return s.done && s.out == null && out != null && Object.assign(s, { out, failed, slip });
  });
}
const saidIn = l => l.filter(x => x.k === 'u' && !x.steer).map(x => String(x.text || '').trim());
const askedIn = l => saidIn(l).at(-1);
// Does the saved chat have this turn yet? "Yes" twice is two turns. A long turn can reach back further than what was read.
export function sameTurn(saved, here) {
  const [a, b] = [saidIn(saved), saidIn(here)], n = l => l.length - 1 - l.findLastIndex(x => x !== l.at(-1));
  return !a.length || a.at(-1) === b.at(-1) && n(a) >= n(b);
}
const progressOf = ai => { const l = (ai?.todos || []).filter(x => x.status !== 'cancelled'); if (!l.length) return null; return { done: l.filter(x => x.status === 'completed').length, total: l.length, waiting: l.filter(x => x.status === 'pending').length, now: l.find(x => x.status === 'in_progress')?.text || '', items: l }; };
const modelLabel = id => id ? modelName(String(id).split('/').pop()) : '';

// ---------- the engine's messages as the boards' items ----------
export function editTarget(items, edit) {
  const found = items.filter(u => u.k === 'u' && !u.steer && u.text === edit.original &&
    (edit.turn == null || (u.turn ?? u.at) === edit.turn));
  return found.length === 1 ? found[0] : null;
}
export function toItems(msgs, sess) {
  const out = [], todoIds = new Set(); let ai = null, lastUser = null;
  const newAi = at => { ai = { k: 'a', at, end: at, steps: [], text: '', think: '', model: sess?.model || '' }; out.push(ai); return ai; };
  for (const m of msgs) {
    if (m.active === 0) continue;
    const at = tms(m.timestamp);
    if (m.role === 'user') {
      let text = textOf(m.content).replace(RUNKEY, '');
      if (KIRIM.test(text)) text = customerSaid(text);
      if (/^\s*<t3_code_instructions>/.test(text)) text = text.match(/<user_request>([\s\S]*?)<\/user_request>/)?.[1]?.trim() || 'T3 Code request';
      if (COMPACT.test(text)) { out.push({ k: 'sys', text: 'The chat was shortened' + (isFinite(at) ? ' at ' + clock(at) : ''), body: text.replace(COMPACT, '').slice(0, 4000) }); ai = null; continue; }
      if (NOTE.test(text)) { out.push({ k: 'sys', text: alone(text.replace(NOTE, '').split('\n')[0].slice(0, 160)) || 'A note from aqeelOS', body: text.replace(NOTE, '') }); continue; }
      const steer = STEER.test(text); if (steer) text = text.replace(STEER, '').replace(/\s*\[\/OUT-OF-BAND USER MESSAGE\]\s*$/, '');
      const fm = text.match(FROM); if (fm) { out.push({ k: 'from', id: fm[2], title: fm[1] }); text = text.replace(FROM, ''); }
      const tl = (text.match(TOOLS) || [])[1]; text = text.replace(TOOLS, '');
      const files = [...text.matchAll(FILE)].map(x => x[1].trim()); text = noNotes(text.replace(FILE, '').trim());
      const names = tl ? tl.split(/,\s*/) : [];
      lastUser = { k: 'u', turn: m.id || m.message_id || m.timestamp, text: noThink(text), imgs: imagesOf(m.content), files, tools: names.filter(t => !aboutOf(t)), about: aboutOf(names.find(aboutOf)), at, steer: steer ? 'delivered' : null };
      out.push(lastUser); ai = null; continue;
    }
    if (m.role === 'system') { const t = textOf(m.content); if (t) out.push({ k: 'sys', text: alone(t.split('\n')[0].slice(0, 160)), body: t }); continue; }
    if (!ai) newAi(isFinite(at) ? at : lastUser?.at);
    if (isFinite(at)) ai.end = at;
    if (m.role === 'assistant') {
      if (m.reasoning_content || m.reasoning) ai.think += (ai.think ? '\n\n' : '') + (m.reasoning_content || m.reasoning);
      for (const c of m.tool_calls || []) { const a = stepFields(parse(c.function?.arguments), true), name = c.function?.name || ''; if (/^todo/.test(name)) { readTodos(ai, a); todoIds.add(c.id || c.call_id); continue; } const t = calledTool(name, a); ai.steps.push({ ...t, sum: stepSum(t.args), done: false, callId: c.id || c.call_id || '', at }); }
      const tx = noThink(textOf(m.content)); if (tx) ai.text = ai.text ? ai.text + '\n\n' + tx : tx;
      const imgs = imagesOf(m.content); if (imgs.length) ai.imgs = (ai.imgs || []).concat(imgs);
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
    mend(it.steps); const failed = it.steps.filter(s => s.failed).length;
    it.result = { state: /\*Stopped\.\*\s*$/.test(it.text) ? 'stopped' : 'done', ms: prevUser && isFinite(prevUser.at) && isFinite(it.end) ? it.end - prevUser.at : null, steps: it.steps.length, failed, model: modelLabel(it.model) };
    it.text = it.text.replace(/\n*\*Stopped\.\*\s*$/, '');
  }
  return out;
}

// ---------- open one chat in host ----------
// ctx: { agent, sid, row (the list row or null), onCreated(sid, title), onChanged(), actions, phoneHead(html, wire) }
// An unknown ID only rules out delivery inside the server's receipt window.
export function chatReceipt(p, result) {
  if (result?.state === 'handed') p.handed = true;
  if (result?.state !== 'unknown' || (!p.handed && Number.isFinite(p.at) &&
      Number.isFinite(result.since) && result.since > 0 && p.at > result.since)) return result;
  return { state: 'handed' };
}
// A finished turn hands back the text it left unread, joined in the order it was given. After Stop, an error or a lost
// connection that text may be missing: then nobody knows (null).
const halted = run => run.stopWanted || run.ai?.stopped;
function unread(run, rows) {
  if (typeof run.unread !== 'string') return run.unread == null || halted(run) ? null : run.unread ? rows : [];
  const all = '\n' + run.unread.trim(), tail = [];
  let rest = all;
  for (const u of [...rows].reverse()) { const t = '\n' + u.text.trim(); if (rest.endsWith(t)) { rest = rest.slice(0, -t.length); tail.push(u); } }
  if (!rest) return tail;
  const some = rows.filter(u => (all + '\n').includes('\n' + u.text.trim() + '\n'));
  return some.length ? some : null;
}
// The saved chat keeps a correction behind this mark, on its own or after the step it arrived with. Only the last turn counts,
// and only the whole text: the same words inside another correction or a step's result prove nothing.
const MARKED = /\[OUT-OF-BAND USER MESSAGE[^\]]*\]([\s\S]*?)(?:\[\/OUT-OF-BAND USER MESSAGE\]|$)/g;
export function holdsCorrection(messages, p) {
  const asked = messages.findLastIndex(m => m.role === 'user' && ![STEER, COMPACT, NOTE].some(x => x.test(textOf(m.content))));
  return messages.slice(asked + 1).some(m => !(tms(m.timestamp) < p.at - 300e3) && [...textOf(m.content).matchAll(MARKED)].some(([, body]) => {
    try { body = JSON.parse(`"${body.match(/^(?:[^"\\]|\\.)*/)[0]}"`); } catch { /* not inside a step's JSON */ }
    return `\n${body.trim()}\n`.includes(`\n${p.text.trim()}\n`);
  }));
}
// Stop, or another window, can have changed the saved row since it was sent. A row sent again by hand is left alone.
export function settleCorrection(run, u, box, left = unread(run, [u])) {
  const q = u.payload && (box.same(u.payload) ? u.payload : box.list().find(x => x.sendId === u.payload.sendId)), p = ['sent', 'paused'].includes(q?.state) && q;
  if (left && !left.includes(u)) { if (p) box.remove(p); u.steer = 'delivered'; return true; }
  if (p) {
    if (left) delete p.unsure; else p.unsure = true;
    if (box.owned(p)) box.wait(p, left && !halted(run) && p.state === 'sent' ? 'waiting' : 'paused'); else box.save(p);
  }
  return false;
}
// Either the stream or the POST can finish first. Only reconcile this turn.
export function finishCorrections(run, items, box) {
  if (!run.done || !run.id) return;
  const sent = items.filter(x => x.runId === run.id && x.steer !== 'sending');
  // Also for a window that is gone: nobody has to send again what this turn has read.
  for (const q of box.list()) {
    if (q.steerFor !== run.id || q.state !== 'sent' || sent.some(u => u.payload?.sendId === q.sendId) || items.some(u => u.steer === 'sending' && u.text === q.text)) continue;
    const u = sent.find(x => !x.payload && x.text === q.text);
    if (u) u.payload = q; else { items.push({ k: 'u', text: q.text, imgs: [], files: [], tools: [], at: q.at, steer: 'sent', runId: run.id, payload: q }); sent.push(items.at(-1)); }
  }
  const left = unread(run, sent);
  for (const u of sent) {
    items.splice(items.indexOf(u), 1);
    if (u.steer === 'delivered' || settleCorrection(run, u, box, left)) items.splice(items.indexOf(run.ai), 0, u);
  }
}
// The answer to a correction, read without a tool step between, arrives glued to the words before it. The last answer gets its own paragraph.
export const apart = (all, last) => {
  const before = last && all.endsWith(last) ? all.slice(0, -last.length) : '';
  return before.trim() && !/\n\s*$/.test(before) ? before + '\n\n' + last : all;
};
const turn = rn => rn?.payload?.sendId || rn?.id;
export const corrects = (p, rn, allowAll) => !!rn && !rn.done && !rn.terminal && !rn.stopWanted && !!p.expectedRun && turn(rn) === p.expectedRun &&
  (!(p.runAll || rn.allowAll) || (p.s?.allowAll && allowAll));
export function openChat(A, r, host, ctx) {
  const agent = ctx.agent, name = A.agentName(agent);
  let sid = ctx.sid;
  const viewer = A.me, away = () => viewer !== A.me;
  const cached = sid && LIVE.get(key(agent, sid));
  const C = (cached?.viewer === viewer && cached) || { viewer, agent, sid, items: [], run: null, limit: 150, more: false, secrets: [], secretLog: [], open: new Set() };
  if (ctx.from) C.from = ctx.from;
  const next = !sid && !ctx.from && NEXT.get(agent)?.viewer === viewer && NEXT.get(agent); if (next) { NEXT.delete(agent); C.from = next.from; }
  C.readOnly = ctx.row && ctx.row.person ? `This is ${ctx.row.person}'s chat with ${name}. You can read it, not write in it.` : ctx.privateAsk ? 'This is a record of a conversation elsewhere.' : '';
  let cleanup = [], raf = 0, loaded = !sid || !!C.run, browser = { linked: false }, runOpen = false;
  host.innerHTML = `<div class="cx-conv">
    <div class="cx-thread" tabindex="-1"><div class="cx-tin"></div></div>
    <div class="cx-dock"><div class="cx-runbar" hidden></div></div>
  </div>`;
  const thread = host.querySelector('.cx-thread'), tin = host.querySelector('.cx-tin'), dock = host.querySelector('.cx-dock'), runbar = host.querySelector('.cx-runbar');

  const running = () => !!(C.run && !C.run.done);
  // ---------- flows (flow-host.js): the one open in the panel goes with what you say, and an answer that made one shows its card ----------
  // a phone's panel covers the chat, so there the flow you looked at stays what you talk about after you close it
  const kept = keptFlow(agent); if (kept) C.about = kept;
  // opened from another chat, the panel still shows the flow of that one until it follows here (pointFlows), or you open another
  let before = openFlow()?.id; if (before === C.sees) before = '';
  const shown = () => { const f = ctx.flowsOpen?.() && openFlow(); return f && f.id !== before ? f : null; };
  const about = () => { const f = shown() || C.about; return f && f.id !== C.notAbout && (!f.agent || f.agent === agent) ? f : null; };
  // the running job is about this flow: what you said started it, or it made or changed it
  const jobIs = f => !!f && ((C.run?.payload?.tools || []).some(t => aboutOf(t.label)?.id === f.id) || flowsOf(C.run?.ai.steps).includes(f.id));
  const chatFlow = () => { for (let i = C.items.length; i--;) { const l = C.items[i].k === 'a' ? flowsOf(C.items[i].steps) : []; if (l.length) return l.at(-1); } return ''; };
  const cards = flowCards(A, { el: tin, soon: () => soon(), open: id => { C.notAbout = ''; if (A.phone()) { C.about = { id, name: cards.name(id) }; comp.update(); } ctx.openFlow?.(id); },
    say: (text, id) => { if (C.readOnly) return false; C.stick = true; go({ text, tools: [{ label: aboutLine({ id, name: cards.name(id) }) }] }); } });
  cleanup.push(cards.leave, onFlow(f => { if (f?.id !== before) { before = ''; C.sees = f?.id; } comp.update(); cards.again(); }));
  const asks = () => running() && !!((C.run.ai.approval && !C.run.ai.approval.resolved) || C.secrets.length);
  const online = () => navigator.onLine;
  const down = () => { const e = A._eng?.[agent]; if (e) return e.run && !e.busy ? null : e; const st = A.agentSt?.(agent); return st && st[0] === 'Stopped' ? { label: 'Stopped', run: false } : null; };
  const draftSlot = C.from?.private ? 'private:' + viewer.id + ':' + C.from.route : 'new';
  const scope = () => JSON.stringify([viewer.id, '', agent, sid || draftSlot]), storage = agentDraftStore(A);
  const box = outgoing(scope(), () => !away() && !C.readOnly && (!A.session || A.session.current(viewer.id)), storage,
    async p => p.mode === 'steer' ? { state: p.refused ? 'unknown' : 'handed' } : chatReceipt(p, await A.ui('/chat/sent', { q: { agent, sid, id: p.sendId }, fresh: true, headers: { 'Cache-Control': 'no-store' } })),
    () => { if (r.alive() && !away()) return load(); }, !sid);
  const later = box.line(deliver, p => !away() && !C.readOnly && online() && !down() && (!running() || p.mode === 'steer' && C.run.id),
    p => p.mode === 'steer' && canCorrect(p, comp.sendSettings().allowAll));
  const queue = () => box.list().filter(q => !q.steerFor || q.steerFor !== C.run?.id || q.state === 'failed');
  if (!C.readOnly) {
    const old = draftCopies(scope(), null, 'waiting', null, storage);
    for (const { key } of [{ key: old.key() }, ...old.others()]) if (key && !box.migrate(key)) A.toast('Free some space to load your waiting messages.');
  }
  const canCorrect = (p, allowAll) => corrects(p, C.run, allowAll);
  const unclear = rn => box.list().some(q => q.steerFor === rn.id && ['sent', 'paused'].includes(q.state));
  const retire = messages => box.list().filter(q => q.steerFor && ['sent', 'paused'].includes(q.state) && holdsCorrection(messages || [], q)).map(q => { box.remove(q); return q; });
  const comp = composer(A, {
    canCorrect, held: q => q.state === 'paused' && !!C.held?.includes(q.sendId), visible: id => C.run?.payload?.sendId === id, destination: () => ({ expectedRun: turn(C.run), runAll: !!C.run?.allowAll }),
    draftSlot,
    agent, name, mode: !sid && !C.items.length ? 'start' : 'full', sid: () => sid, readOnly: C.readOnly,
    running, fill: () => C.fill, conn: () => (!online() ? 'Offline' : C.run?.conn === 'reconnecting' ? 'Reconnecting' : C.run?.conn === 'lost' ? 'Not connected' : 'Connected'),
    placeholder: (run, mode) => (run ? (mode === 'queue' ? 'Send after this reply' : `Tell ${name} more`) : about() ? 'Say what to change' : ctx.flowsOpen?.() && !C.items.length ? 'Say what should happen by itself' : sid ? `Message ${name}` : 'Message'),
    about: steer => { const f = about(); return steer && !jobIs(f) ? null : f; }, onAboutOff: () => { C.notAbout = about()?.id; C.about = null; comp.update(); },
    onSend: send, onRow: () => { if (running()) drawRun(); }, onStop: () => stop(), asks: () => asks(), onSlash: slash, onTell: text => tell(text),
    outgoing: box, queue, onQueue: rowAction,
    browser: () => browser, onBrowserOff: async () => { await A.act(null, () => A.ui('/local-browser/off', { body: { session: sid } }), 'Stopped using your browser'); browser = { linked: false }; comp.update(); },
  });
  if (ctx.privateAsk) {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'btn cx-private' });
    button.innerHTML = icon('lock') + 'Ask ' + esc(name) + ' privately';
    button.onclick = () => ctx.privateAsk(button);
    comp.el.replaceChildren(button);
  }
  if (ctx.history) {
    const historyLink = document.createElement('a');
    historyLink.className = 'cx-open-history'; historyLink.href = ctx.history;
    historyLink.setAttribute('aria-label', 'Conversation history');
    historyLink.innerHTML = icon('clock') + 'History';
    dock.append(historyLink);
  }
  dock.append(comp.el);
  cleanup.push(box.watch(() => comp.drawQueue()));
  // a chat that takes no messages here: what you write starts a new one. The list may come later than the chat, so it is asked again
  const closed = () => !!sid && !C.readOnly && (C.closed || !takesMessages((ctx.row || ctx.find?.())?.source));
  const goesNote = document.createElement('div'); goesNote.className = 'cx-off'; goesNote.hidden = true; dock.insertBefore(goesNote, comp.el);
  const drawGoes = () => {
    const src = (ctx.row || ctx.find?.())?.source, t = closed() ? `${src === 'cron' ? 'This is a scheduled run' : src && !C.closed ? `This chat is on ${srcName(src)}` : 'This chat takes no messages here'}. What you send starts a new chat, and ${name} can look back at this one.`
      : C.from?.private ? `Private · ${C.from.title}. Stays in aqeelOS.`
      : C.from && !C.items.length ? `This new chat carries on from ${alone(C.from.title || 'the other chat')}. ${name} can look back at it.` : '';
    if (goesNote.dataset.t === t) return;
    goesNote.dataset.t = t; goesNote.hidden = !t; goesNote.innerHTML = t ? `<div class="note" data-tone="grey">${icon('chat')}<span>${esc(t)}</span></div>` : '';
  };
  const keep = () => {
    if (sid) { if (running()) LIVE.set(key(agent, sid), C); else LIVE.delete(key(agent, sid)); }
  };

  // ---------- drawing ----------
  const said = (t, live) => live ? 'Now' : esc(isFinite(t) ? (when(t) === clock(t) ? clock(t) : when(t) + ', ' + clock(t)) : '');
  // fold: an answer with no steps has no line under the name, so its time opens to how long it took and the model
  const who = (t, live, fold, open) => `<div class="cx-who"><b>${esc(name)}</b>${fold ? `<button class="num" type="button" data-fold="${fold}" aria-expanded="${open}" title="How long it took and the model">${said(t, live)}</button>` : `<span class="num">${said(t, live)}</span>`}</div>`;
  // ---------- a channel's group chat: who said what, their pictures, the chat app's bold and struck text ----------
  const NAMES = {};
  if (sid && A.ui) A.ui('/chat/people', { q: { agent, sid } }).then(x => { if (away() || !r.alive()) return; Object.assign(NAMES, x?.names || {}); if (Object.keys(NAMES).length && C.items.some(it => it.k === 'u' && isGroup(it.text))) paint(); }).catch(() => {});
  const picUrl = x => {
    const q = sid && picQuery(x.path);
    if (q) return `/ui/chat/pic?agent=${encodeURIComponent(agent)}&sid=${encodeURIComponent(sid)}&${q}`;
    const item = attachment(x.path, { agent, sid });
    return item?.picture ? item.url : '';
  };
  const sentPics = u => people(u.text).flatMap(p => p.pics).map(x => ({ url: picUrl(x), name: x.name })).filter(x => x.url);
  // one row of pictures; one that has no copy here stands as its name. n counts the pictures of the whole message, for the large view
  const picRow = (pics, i, n) => pics.length ? `<div class="cx-pics">${pics.map(x => { const url = picUrl(x); return url ? `<button type="button" class="cx-pic" data-gp="${i}" data-k="${n.k++}" aria-label="Open ${esc(x.name)} large"><img src="${esc(url)}" alt="" loading="lazy"></button>` : `<span class="cx-tchip">${icon('image')}${esc(x.name)}</span>`; }).join('')}</div>` : '';
  const quoteHtml = q => q ? `<blockquote class="cx-quote" title="The message this one answers">${esc(q)}</blockquote>` : '';
  // a picture the box no longer has (its cache is cleared now and then) says so instead of an empty frame
  thread.addEventListener('error', e => { const b = e.target?.tagName === 'IMG' && e.target.closest('[data-gp],[data-pic],[data-pics]'); if (b) b.outerHTML = `<span class="cx-tchip">${icon('image')}<span>The box no longer has this picture</span></span>`; }, true);
  const whoName = p => NAMES[p.id] || (!p.user ? 'Someone' : /^[\w.]+$/.test(p.user) ? '@' + p.user : p.user);
  const groupHtml = (u, i) => {
    let last = null; const n = { k: 0 };
    return `<div class="cx-gs">${people(u.text).map((p, idx) => {
      const first = p.user !== last; last = p.user;
      const pics = picRow(p.pics, i, n), re = replyOf(p.text);
      const nm = whoName(p);
      return `<div class="cx-g${first ? ' first' : ''}">${first ? avatar(p.id || p.user, nm.replace(/^@/, ''), 28) : '<span class="cx-g-sp"></span>'}<div class="cx-ab">${first ? `<div class="cx-who"><b>${esc(nm)}</b>${idx === 0 && isFinite(u.at) ? `<span class="num">${esc(when(u.at) === clock(u.at) ? clock(u.at) : when(u.at) + ', ' + clock(u.at))}</span>` : ''}</div>` : ''}${re.quote || re.text ? `<div class="cx-gb">${quoteHtml(re.quote)}${re.text ? `<p>${marks(re.text)}</p>` : ''}</div>` : ''}${pics}</div></div>`;
    }).join('')}</div>`;
  };
  // ---------- edit a message you sent and send it again (board "R6 Thread Edit And Memory") ----------
  // the engine takes the message and everything after it back (POST /ui/chat/rewind, its own /undo), then the new words go
  // as a new turn; only in chats made in this app, never a channel's record, and not while a reply is running
  const mayEdit = u => !C.readOnly && !!sid && !u.steer && !isGroup(u.text) && !!u.text && (!ctx.row || !ctx.row.source || ctx.row.source === 'api_server');
  const editNote = document.createElement('div'); editNote.className = 'cx-editing'; editNote.hidden = true; dock.insertBefore(editNote, comp.el);
  editNote.addEventListener('click', e => { if (e.target.closest('[data-x="edit-cancel"]')) endEdit(); });
  const startEdit = (u, text = u.text, files) => {
    if (running()) { A.toast('Wait for this reply to finish, then edit'); return; }
    if (!comp.beginEdit(u.text, u.turn ?? u.at, text, files)) return;
    C.edit = u; editNote.innerHTML = `${icon('note')}<span>Editing your message. Sending it starts the answer again from here.</span><button class="btn btn-sm btn-ghost" type="button" data-x="edit-cancel">Cancel</button>`;
    editNote.hidden = false; paint();
  };
  const endEdit = () => { if (!C.edit || !comp.cancelEdit()) return; C.edit = null; editNote.hidden = true; paint(); };
  const userMenu = (btn, u, i) => listMenu(btn, [
    { label: 'Edit and send again', sub: 'The answer after it is replaced', icon: 'note', run: () => startEdit(u) },
    { label: 'Copy', icon: 'copy', run: () => copy(A, u.text, 'Copied your message') },
    { label: 'Send again as it is', icon: 'refresh', run: () => { if (running()) A.toast('Wait for this reply to finish'); else go(u); } },
  ], { width: 280, alignLeft: false });
  async function rewind(p, valid) {
    const u = editTarget(C.items, p.edit), at = C.items.indexOf(u);
    if (!u || !mayEdit(u)) throw Error('This message changed. Edit the draft to start a new turn.');
    const turns = C.items.slice(at).filter(it => it.k === 'u' && !it.steer).length;
    await A.ui('/chat/rewind', { body: { agent, sid, turns, text: u.text } });
    if (!valid()) return;
    const f = C.items[at - 1]?.k === 'from' ? C.items[at - 1] : null;
    if (f) p.from = { id: f.id, title: f.title };
    delete p.edit; box.save(p);
    C.items.splice(f ? at - 1 : at); C.view?.paint();
  }
  const imageRow = (imgs, i) => {
    const safe = pictures(imgs, { agent, sid });
    const missing = imgs.length > safe.length ? `<span class="cx-tchip">${icon('image')}Picture unavailable</span>` : '';
    return `<div class="cx-pics">${safe.map((p, k) => `<button type="button" class="cx-pic" data-pics="${i}" data-k="${k}" aria-label="Open ${esc(p.name)} large"><img src="${esc(p.url)}" alt="" loading="lazy"></button>`).join('')}${missing}</div>`;
  };
  const fileHtml = path => {
    const item = attachment(path, { agent, sid });
    return item?.picture ? pictureHtml(item) : fileChip(item?.path || path, agent);
  };
  const sender = ctx.row && senderLabel(ctx.row);
  const userHtml = (u, i) => {
    if (isGroup(u.text)) return groupHtml(u, i);
    const said = people(u.text), sent = said.flatMap(p => p.pics), shown = u.imgs.length ? '' : picRow(sent, i, { k: 0 });
    const { quote, text: utext } = replyOf(sent.length ? said.map(p => p.text).join('\n\n') : u.text);
    const pics = shown || (u.imgs.length ? imageRow(u.imgs, i) : '');
    const files = u.files.length ? `<div class="cx-files">${u.files.map(fileHtml).join('')}</div>` : '';
    const tools = u.tools.length ? `<div class="cx-utools">${u.tools.map(t => `<span class="cx-tchip">${esc(t)}</span>`).join('')}</div>` : '';
    const st = u.steer, steer = !st ? '' : st === 'delivered' ? `<div class="cx-steer">${icon('check', 'pos')}<span>Read during the reply</span></div>`
      : st === 'sending' ? `<div class="cx-steer">${ring(12)}<span>Sending</span></div>`
        : `<div class="cx-steer"><span>Read at the next step, or after this reply</span>${u.payload ? `<button class="btn btn-sm" type="button" data-x="steer-now" data-i="${i}">Send now</button>` : ''}</div>`;
    const acts = mayEdit(u) ? `<div class="cx-uact"><button class="icbtn" type="button" data-x="u-copy" data-i="${i}" aria-label="Copy your message" title="Copy">${icon('copy')}</button><button class="icbtn" type="button" data-x="u-edit" data-i="${i}" aria-label="Edit and send again" title="Edit and send again">${icon('note')}</button></div>` : '';
    return `<div class="cx-u${C.edit === u ? ' editing' : ''}" data-u="${i}">${sender ? `<div class="cx-who"><b>${esc(sender)}</b></div>` : ''}${utext || quote || pics || files ? `<div class="cx-bub${pics && !utext && !quote ? ' only-pics' : ''}">${quoteHtml(quote)}${pics}${utext ? `<p>${esc(utext)}</p>` : ''}${files}${tools}</div>` : ''}${steer}${acts}</div>`;
  };
  const stepHtml = (s, i, j, live) => {
    const k = `${i}:s${j}`, open = C.open.has(k), info = stepInfo(s.tool);
    const st = s.failed ? tag('Failed', 'neg') : !s.done && live ? ring() : '';
    const secsV = s.done ? s.secs : live && s.t0 ? (Date.now() - s.t0) / 1000 : null;
    const sum = s.failed && s.out ? String(s.out).split('\n')[0].slice(0, 160) : s.prog || s.sum || '';
    return `<div class="cx-step${s.failed ? ' fail' : ''}${open ? ' open' : ''}"><button type="button" class="cx-step-h" data-fold="${k}" aria-expanded="${open}">${brandOf(s.tool) ? brandLogo(s.tool, 20) : `<span class="cx-step-i">${icon(info.ic)}</span>`}<span class="two"><span>${esc(info.name)}</span>${sum ? `<small>${esc(sum)}</small>` : ''}</span><span class="cx-step-r">${st}${secsV != null && isFinite(secsV) ? `<span class="num"${s.done ? '' : ` data-t0="${s.t0}"`}>${esc(dur(secsV * 1000))}</span>` : ''}${icon(open ? 'down' : 'right', 'chev')}</span></button>
      ${open ? `<div class="cx-step-b"><h5>What went in</h5><pre class="cx-log">${esc(argsText(s.args))}</pre>${s.done ? `<h5>What came back</h5><pre class="cx-log">${esc(String(s.out ?? (live ? 'It shows here when the reply is finished' : 'Open the chat again to see it')).slice(0, 6000) || 'Nothing came back')}</pre>` : ''}${s.callId ? `<div class="cx-step-f"><span>Call id ${esc(s.callId)}</span><button class="btn btn-ghost btn-sm" type="button" data-copy="${esc(s.callId)}">${icon('copy')}<span>Copy</span></button></div>` : ''}</div>` : ''}</div>`;
  };
  const argsText = a => { if (!a || typeof a !== 'object') return String(a ?? ''); const e = Object.entries(a); return e.length ? e.map(([k2, v]) => `${k2}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n') : 'Nothing'; };
  // how a reply ended is said only when something went wrong; a good answer has its line of what was done above it (didHtml)
  const act = (x, ic, label, i) => `<button class="icbtn" type="button" data-x="${x}"${i == null ? '' : ` data-i="${i}"`} aria-label="${label}" title="${label}">${icon(ic)}</button>`;
  const endHtml = (a, i, last) => {
    const r2 = a.result; if (!r2) return '';
    const steps = r2.steps ? plural(r2.steps, 'step') : '';
    if (r2.state === 'lost') return `<div class="cx-end" role="status">${icon('warn')}<span>Connection lost</span>${a.text ? act('copy', 'copy', 'Copy', i) : ''}</div>`;
    if (r2.state === 'stopped') return `<div class="cx-end stopped">${icon('stop')}<span>You stopped it${steps ? ' after ' + steps : ''}. What it found is above.</span><button class="btn btn-sm" type="button" data-x="retry">${icon('refresh')}<span>Ask Again</span></button></div>`;
    const line = r2.state === 'failed' ? `${icon('warn', 'neg')}<span>Failed${r2.steps ? ' at step ' + r2.steps : ''}${r2.ms ? ' after ' + dur(r2.ms) : ''}</span>`
      : r2.failed ? `${icon('warn', 'cau')}<span>Finished, but ${plural(r2.failed, 'step')} failed</span>` : '';
    const again = last && !C.readOnly, acts = a.text ? act('copy', 'copy', 'Copy', i) + (again ? act('retry', 'refresh', 'Retry') + act('fork', 'forward', 'Fork') : '') : r2.state === 'failed' && again ? act('retry', 'refresh', 'Retry') : '';
    return `${line ? `<div class="cx-end">${line}</div>` : ''}${acts ? `<div class="cx-acts">${acts}</div>` : ''}`;
  };
  const apprHtml = (ap, i) => {
    if (ap.resolved) {
      const at = clock(ap.at || Date.now()), by = ap.auto ? 'this chat allows everything' : 'you';
      const t = { once: [icon('check', 'pos'), `You approved it once at ${at}`], session: [icon('check', 'pos'), `Allowed for this chat by ${by} at ${at}`], always: [icon('check', 'pos'), 'Always allowed. Change it in Edit agent, Access.'], deny: [icon('x', 'neg'), `You denied it at ${at}. ${name} went on without it.`] }[ap.resolved] || [icon('check', 'pos'), 'Answered'];
      return `<div class="cx-line">${t[0]}<span>${t[1]}</span></div>`;
    }
    const ch = ap.choices && ap.choices.length ? ap.choices : ['once', 'session', 'always', 'deny'];
    const lbl = { once: 'Approve Once', session: 'Allow for This Chat', always: 'Always Allow', deny: 'Deny' };
    return `<div class="cx-appr" id="cx-appr-${i}"><div class="cx-appr-h"><span class="icbox" data-tone="cau">${icon('key')}</span><span class="two"><span>${esc(alone(ap.title || `${name} wants to run a command`))}</span><small data-asked="${ap.t0 || Date.now()}">Asked ${esc(dur(Date.now() - (ap.t0 || Date.now())))} ago</small></span></div>
      ${ap.command ? `<pre class="cx-log">${esc(ap.command)}</pre>` : ''}${ap.description ? `<p>${esc(alone(ap.description))}</p>` : ''}
      <div class="cx-appr-a">${ch.filter(c => c !== 'deny').map((c, k) => `<button class="btn${k === 0 ? ' btn-dark' : ''}" type="button" data-appr="${c}" data-rid="${esc(ap.request_id || '')}" data-i="${i}">${lbl[c] || esc(c)}</button>`).join('')}<span class="grow"></span>${ch.includes('deny') ? `<button class="btn btn-danger-ghost" type="button" data-appr="deny" data-rid="${esc(ap.request_id || '')}" data-i="${i}">Deny</button>` : ''}</div></div>`;
  };
  const errHtml = (a, i) => {
    const e = a.error; if (!e) return '';
    const m = String(e.text || e), net = e.kind === 'net' || /Failed to fetch|NetworkError|network|ECONN|reach/i.test(m), key2 = /api.?key|no key|credential|unauthori[sz]ed|401/i.test(m), upd = e.kind === 'update' || /reload|version/i.test(m);
    if (net) return `<div class="cx-err">${icon('warn')}<span>Could not reach the AI box. Your message is kept.</span><button class="btn btn-sm" type="button" data-x="reconnect" data-i="${i}">Reconnect</button><a class="btn btn-ghost btn-sm" href="#/box/overview">Check Server</a></div>`;
    if (key2) return `<div class="cx-err">${icon('key')}<span>${esc(alone((modelLabel(a.model) || 'This model') + ' has no API key on this box'))}</span><a class="btn btn-sm" href="#/system/keys">Add a Key</a><button class="btn btn-ghost btn-sm" type="button" data-x="model">Switch Model</button></div>`;
    if (e.kind === 'none') return `<div class="cx-err">${icon('warn')}<span>${esc(name)} finished without an answer. Your message is still here, so you can send it again.</span></div>`;
    if (upd) return `<div class="cx-err">${icon('refresh')}<span>aqeelOS was updated. Reload to keep chatting.</span><button class="btn btn-sm" type="button" data-x="reload">Reload</button></div>`;
    return `<div class="cx-err">${icon('terminal')}<span class="two"><span>The engine stopped with an error${a.steps.length ? ' at step ' + a.steps.length : ''}</span><small>${esc(alone(m.slice(0, 240)))}</small></span><a class="btn btn-sm" href="#/system/logs">Open Logs</a></div>`;
  };
  // what the agent did is one line above its answer: its thoughts, its steps and the time. It opens to the thoughts, every step and
  // the model that answered. While it works, the last two steps stand under it by themselves
  const didHtml = (a, i, live, open) => {
    const r2 = a.result || {}, n = a.steps.length, done = r2.state === 'done' && r2.ms, l = [];
    if (live) {
      if (a.think) l.push(a.thinkSecs ? `Thought for ${dur(a.thinkSecs * 1000)}` : 'Thoughts');
      if (n > 2) l.push(`${n - 2} earlier ${n === 3 ? 'step' : 'steps'}`);
    } else if (n) l.push(plural(n, 'step') + (done ? ' in ' + dur(r2.ms) : ''));
    else if (a.think) l.push(done ? 'Thought for ' + dur(r2.ms) : 'Thoughts');
    if (!l.length) return '';
    return `<button type="button" class="cx-did" data-fold="${i}:did" aria-expanded="${open}"><span>${esc(l.join(', '))}</span>${icon(open ? 'down' : 'right', 'chev')}</button>`;
  };
  let lastFlow = new Map();   // a flow's card stands under the last answer that touched it
  const aiHtml = (a, i, last) => {
    const live = !!a.live, open = C.open.has(i + ':did'), r2 = a.result || {};
    const all = a.steps.map((s, j) => [s, j]), shown = open ? all : live ? all.slice(-2) : all.filter(([s]) => s.failed);
    const did = didHtml(a, i, live, open), facts = live ? '' : [!did && r2.state !== 'lost' && r2.ms ? 'Answered in ' + dur(r2.ms) : '', r2.model, r2.effort ? 'effort ' + r2.effort : ''].filter(Boolean).join(', '), meta = open ? facts : '';
    const flows = flowsOf(a.steps).filter(id => lastFlow.get(id) === i).map((id, n, l) => cards.html(id, !live && last && n === l.length - 1)).join('');
    const rendered = new Set(), body = a.text && reply(a.text, { agent, sid, shown: rendered });
    const made = live ? [] : [...new Set(a.made)].filter(path => path && !rendered.has(path));
    const writing = live && !a.text && !a.imgs?.length && !a.approval && !a.steps.some(s => !s.done) ? `<div class="cx-writing">${ring()}<span>${esc(name)} is ${a.steps.length || a.think ? 'writing' : 'thinking'}</span></div>` : '';
    return `<div class="cx-a" data-i="${i}">${A.av(agent, 28)}<div class="cx-ab">${who(a.at, live, !did && facts ? i + ':did' : '', open)}
      ${did}${open && a.think ? `<div class="cx-think">${esc(a.think.slice(-8000))}</div>` : ''}
      ${shown.length ? `<div class="cx-steps">${shown.map(([s, j]) => stepHtml(s, i, j, live)).join('')}</div>` : ''}
      ${meta ? `<div class="cx-did-m">${brandLogo(r2.model, 16, false)}<span>${esc(meta)}</span></div>` : ''}
      ${body ? `<div class="md cx-md">${body}</div>` : ''}${a.imgs?.length ? imageRow(a.imgs, i) : ''}${writing}
      ${flows}${a.approval ? apprHtml(a.approval, i) : ''}${errHtml(a, i)}
      ${made.length ? `<div class="cx-files">${made.map(fileHtml).join('')}</div>` : ''}
      ${!live ? endHtml(a, i, last) : ''}</div></div>`;
  };
  const sysHtml = (s, i) => { const open = C.open.has(i + ':sys'); return `<div class="cx-sys"><button type="button" class="cx-fold" data-fold="${i}:sys" aria-expanded="${open}">${icon(s.k === 'hand' ? 'users' : 'menu')}<span>${esc((s.k === 'hand' ? '' : 'System note: ') + s.text.replace(/\.$/, '').replace(/^./, c => (s.k === 'hand' ? c : c.toLowerCase())))}</span>${icon(open ? 'down' : 'right', 'chev')}</button>${open && s.body ? `<div class="cx-think">${esc(s.body.slice(0, 6000))}</div>` : ''}</div>`; };
  const fromHtml = f => `<div class="cx-sys"><a class="cx-fold" href="${A.href('chat', agent, f.id)}">${icon('chat')}<span>Carries on from ${esc(alone(f.title || 'another chat'))}</span>${icon('right', 'chev')}</a></div>`;
  const secretHtml = x => {
    const left = Math.max(0, Math.round(((x.expires || 0) - Date.now()) / 1000));
    if (x.kind === 'browser') {
      const pick = x.pick || (x.suggest === 'yours' ? 'yours' : 'server');
      return `<div class="cx-ask" data-sid="${esc(x.id)}"><p class="cx-ask-t">${esc(alone(x.task || `${name} needs to sign in to a page`))}</p><p class="cx-ask-s">Pick where. Your password goes into the page, never into the chat.${x.why ? ' ' + esc(alone(x.why)) : ''}</p>
        <div class="cx-choices"><button type="button" class="cx-choice" data-where="yours" aria-pressed="${pick === 'yours'}"><b>${icon('globe')}My browser</b><span>The page opens in your own browser, signed in as you${x.connected === false ? '. It needs the aqeelOS helper, set up once.' : ''}</span></button><button type="button" class="cx-choice" data-where="server" aria-pressed="${pick === 'server'}"><b>${icon('server')}The AI box screen</b><span>You type into ${esc(name)}'s screen on the AI box</span></button></div>
        <p class="cx-ask-err" role="alert"></p><div class="cx-ask-a"><span class="cx-exp num">${left ? `Expires in ${clockDur(left * 1000)}` : 'Expired'}</span><span class="grow"></span><button class="btn btn-ghost" type="button" data-sec="no">Not Now</button><button class="btn btn-dark" type="button" data-sec="open">${icon('external')}<span>Open the Page</span></button></div></div>`;
    }
    const where = x.mode === 'type' ? `It is typed into the field on ${name}'s screen${x.enter ? ' and sent' : ''}` : `Stored as ${x.name}`;
    return `<div class="cx-ask" data-sid="${esc(x.id)}"><div class="cx-ask-h"><span class="icbox" data-tone="cau">${icon('key')}</span><span class="two"><span>${esc(name)} asks for a secret: ${esc(String(x.label || 'a key').replace(/\.$/, ''))}</span><small>${esc(where)}</small></span><span class="cx-exp num">${left ? `Expires in ${clockDur(left * 1000)}` : 'Expired'}</span></div>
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
    lastFlow = new Map(C.items.flatMap((it, i) => (it.k === 'a' ? flowsOf(it.steps).map(id => [id, i]) : [])));
    let h = '';
    if (C.more) h += `<div class="cx-earlier"><button class="btn btn-sm" type="button" data-x="earlier">Earlier messages</button></div>`;
    if (!sid && !C.items.length) h += startHtml();
    else h += C.items.map((it, i) => it.k === 'u' ? userHtml(it, i) : it.k === 'a' ? aiHtml(it, i, i === lastA) : it.k === 'from' ? fromHtml(it) : sysHtml(it, i)).join('');
    if (C.secretLog.length) h += `<div class="cx-lines">${C.secretLog.map(l => `<div class="cx-line">${icon(l.ic, l.tone)}<span>${esc(l.text)}</span></div>`).join('')}</div>`;
    if (C.secrets.length) h += `<div class="cx-asks">${C.secrets.map(secretHtml).join('')}</div>`;
    if (C.newer) h += `<div class="cx-newer">${icon('forward')}<span class="two"><span>This chat continues in a newer one</span><small>It carried on in a follow-up chat because it got long. The newer chat has everything from here.</small></span><a class="btn btn-sm" href="${A.href('chat', agent, C.newer)}">Open the Newer Chat</a></div>`;
    tin.innerHTML = h;
    tin.classList.toggle('start', !sid && !C.items.length);
    if (atEnd || C.stick) { thread.scrollTop = thread.scrollHeight; C.stick = false; }
    drawGoes(); comp.update(); drawRun();
  };
  // the view on screen draws; a reply keeps running when you leave, and the next view of this chat takes it over
  const view = { soon: () => { if (!raf) raf = requestAnimationFrame(paint); }, paint: () => paint(), changed: () => ctx.onChanged && ctx.onChanged() };
  C.view = view;
  const soon = () => C.view && C.view.soon();
  const startHtml = () => {
    const desc = A.profiles?.find(p => p.name === agent)?.description || A.ids[agent]?.description || A.agentTitle(agent);
    const sug = ctx.flowsOpen?.() ? ['Every morning at 8, send me yesterday’s orders', 'When somebody pays, add them to my sheet', 'When a customer waits longer than 2 hours, tell me']
      : ['What needs me today?', 'Summarise yesterday’s customer chats', 'Which schedules failed this week?'];
    const d = down(); if (d) return downHtml(d);
    return `<div class="cx-start">${A.av(agent, 56, A.agentRing?.(agent) || '')}<h2>${esc(name)}</h2>${desc && desc !== name ? `<p>${esc(alone(desc))}</p>` : ''}${A.teamView ? '<p class="cx-seen">Admins can review chats here</p>' : ''}<div class="cx-sugs">${sug.map(s => `<button type="button" class="cx-sug" data-sug="${esc(s)}">${icon('chat')}<span>${esc(s)}</span>${icon('right', 'chev')}</button>`).join('')}</div></div>`;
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
    const text = busy ? `It takes about a minute. ${wait}` : alone(`${failed && why?.say ? esc(sentence(why.say)) + ' ' : ''}${wait}${mayStart() ? '' : ' An admin can start it.'}`);
    const acts = busy ? '' : failed ? (log ? btn('Open the Log', { ...dark, href: logHref(A, agent) }) + start('Start') : start('Start', dark)) + (A.isAdmin() ? btn('Open Health', { kind: 'ghost', href: '#/system/health' }) : '')
      : start(`${d.label === 'Stopped' ? 'Start' : 'Restart'} ${esc(name)}`, { ...dark, icon: d.label === 'Stopped' ? 'play' : 'refresh' }) + (box ? btn('Open Agents Running', { href: '#/box/running' }) : '');
    const title = busy ? `is ${w}` : failed ? 'could not start' : d.label === 'Stopped' ? 'is stopped' : 'is not answering';
    return `<div class="cx-start off">${A.av(agent, 56, busy ? 'run' : failed || d.label !== 'Stopped' ? 'fail' : 'off')}<h2>${esc(name)} ${title}</h2><p>${text}</p>${acts ? `<div class="cx-start-a">${acts}</div>` : ''}</div>`;
  };
  // why it could not start, in its log's own words, by the reader every page shares (needs.js): no path and no key is repeated
  const readWhy = () => {
    why = {}; A.h('/logs', agent, { q: { file: 'errors', lines: 200 } }).then(j => {
      why = { say: startReason((j?.lines || []).map(x => String(x?.message ?? x?.text ?? x))) }; if (why.say && r.alive() && !sid) paint();
    }).catch(() => {});
  };
  // this agent's engine, asked now: the frame asks for all of them only every two minutes. An answer that fails changes nothing
  const readEng = async () => {
    const st = await A.h('/status', agent, { fresh: true }).catch(() => null); if (!st || !r.alive()) return;
    const checking = !A._eng?.[agent], was = down()?.label; (A._eng ||= {})[agent] = agentState(st); const now = down();
    if (!now) starting = 0;
    if (checking || now?.label !== was || queue().length) { paint(); ctx.onState?.(); }
    if (!now) later();
  };
  async function startAgent(b) {
    const all = agent === 'default', d = down();
    if (all && !await A.confirm({ title: `Start ${name}?`, body: `${name} is the main agent and runs the engine, so every agent stops for 1 to 3 minutes and reconnects. Replies in progress finish first.`, yes: `Start ${name}`, no: 'Cancel', danger: false })) return;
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
    if (!st) { runbar.innerHTML = runShown = ''; return; }
    const model = modelLabel(C.run?.ai.model), next = comp.sendSettings?.().modelName;
    const pg = st.progress, took = st.elapsed != null ? dur(st.elapsed) : '';
    // Stop stands in the box while nothing is typed; with words or a file in it Send takes that place, so Stop stands here meanwhile
    const stopBtn = needStop() && st.state !== 'lost' ? btn('Stop', { cls: 'btn-sm', icon: 'stop', attrs: 'data-rb="stop"' }) : '';
    const right = [took ? '<span class="num cx-rb-t" data-took></span>' : '', pg ? `<button class="icbtn cx-rb-x" type="button" data-rb="open" aria-expanded="${runOpen}" aria-label="${runOpen ? 'Hide' : 'Show'} ${esc(name)}'s checklist">${icon('down', runOpen ? 'cx-turn' : '')}</button>` : '', st.btn || stopBtn].join('');
    const html = `<div class="cx-rb" data-state="${st.state}"><div class="cx-rb-h">${st.ic}<span class="two"><span>${esc(st.label + (model && next && model !== next ? ' · ' + model : ''))}</span><small>${esc(st.detail)}</small></span><span class="cx-rb-r">${right}</span></div>
      ${pg && runOpen ? `<div class="cx-rb-b"><p>${esc(name)}'s checklist</p><ul>${pg.items.map(x => `<li data-s="${x.status}">${x.status === 'completed' ? icon('check', 'pos') : x.status === 'in_progress' ? ring() : '<span class="cx-todo-o"></span>'}<span>${esc(alone(x.text))}</span></li>`).join('')}</ul></div>` : ''}</div>`;
    // only the time changes every second; its button stays the same one, so a tap on it is never lost
    if (html !== runShown) { runShown = html; runbar.innerHTML = html; }
    runbar.querySelectorAll('[data-took]').forEach(x => { x.textContent = took; });
    // the step that works now counts its own seconds; the reply itself is drawn again only when something arrives
    tin.querySelectorAll('[data-t0]').forEach(x => { x.textContent = dur(Date.now() - x.dataset.t0); });
  };
  const needStop = () => running() && !comp.el.querySelector('[data-c="stop"]');
  const runState = () => {
    const rn = C.run;
    if (rn && !rn.done && rn.conn === 'lost') return { state: 'lost', ic: `<span class="cx-rb-i neg">${icon('warn')}</span>`, label: 'Connection lost', detail: `The connection to this reply dropped. ${name} may still be working on the AI box.`, btn: `<button class="btn btn-sm" type="button" data-rb="reconnect">Reconnect</button>` };
    if (!running()) return null;
    const ai = rn.ai, elapsed = Date.now() - rn.started, progress = progressOf(ai), quiet = Date.now() - (rn.lastAct || rn.started);
    if (rn.conn === 'reconnecting') return { state: 'reconnect', ic: ring(16), label: 'Reconnecting', detail: 'Picking up the reply where it was', elapsed };
    if (rn.conn === 'connecting') return { state: 'start', ic: ring(16), label: 'Starting', detail: `Waking ${name}'s engine. The first step comes in a few seconds.`, elapsed };
    // a question stands in the chat itself with its buttons, so no bar repeats it
    if (asks()) return needStop() ? { state: 'you', ic: `<span class="cx-rb-i cau">${icon('key')}</span>`, label: 'Waiting for you', detail: 'Its question is above' } : null;
    const open = [...ai.steps].reverse().find(x => !x.done);
    if (quiet >= 180e3) return { state: 'stale', ic: `<span class="cx-rb-i cau">${icon('warn')}</span>`, label: `No updates for ${Math.floor(quiet / 60e3)} minutes`, detail: open ? `The last step was ${stepInfo(open.tool).name.replace(/\.$/, '')}. It may be stuck.` : 'It may be stuck', progress, elapsed };
    const doing = progress?.now || (open ? stepInfo(open.tool).name.replace(/\.$/, '') + (open.sum ? ': ' + open.sum : '') : ai.text ? 'Writing the reply' : 'Thinking');
    return { state: 'work', ic: ring(16), label: progress ? `Working, step ${Math.min(progress.done + 1, progress.total)} of ${progress.total}` : 'Working', detail: alone(doing.length > 120 ? doing.slice(0, 117) + '...' : doing), progress, elapsed };
  };
  const tick = setInterval(() => {
    if (running() || C.secrets.length) {
      drawRun();
      tin.querySelectorAll('[data-asked]').forEach(x => { x.textContent = `Asked ${dur(Date.now() - +x.dataset.asked)} ago`; });
      tin.querySelectorAll('.cx-ask').forEach(c => { const x = C.secrets.find(s => s.id === c.dataset.sid); const e = c.querySelector('.cx-exp'); if (x && e) { const left = Math.max(0, Math.round((x.expires - Date.now()) / 1000)); e.textContent = left ? 'Expires in ' + clockDur(left * 1000) : 'Expired'; } });
    }
  }, 1000);
  cleanup.push(() => clearInterval(tick));
  runbar.addEventListener('click', e => {
    const b = e.target.closest('[data-rb]'); if (!b) return;
    const a = b.dataset.rb;
    if (a === 'open') { runOpen = !runOpen; drawRun(); }
    else if (a === 'stop') { b.disabled = true; stop(); }
    else if (a === 'reconnect') reconnect();
  });

  // ---------- loading the chat ----------
  // how full the chat is, for the composer's memory pill: after it loads and after each reply
  const loadFill = () => { if (sid && A.ui) A.ui('/chat/fill', { q: { agent, sid } }).then(f => { C.fill = f; comp.update(); }).catch(() => {}); };
  // the panel follows the chat: once, when its messages are there
  let pointed = false; const pointFlows = () => {
    if (pointed) return; pointed = true;
    const id = C.about?.id || chatFlow(); if (id === before) { before = ''; C.sees = id; comp.update(); }
    ctx.onFlows?.(id);
  };
  async function load() {
    if (!sid) { paint(); comp.focus(); pointFlows(); return; }
    loadFill();
    const kept = !C.run && C.limit === 150 && MSGS.get(msgKey(agent, sid))?.viewer === viewer ? keptMsgs(agent, sid) : null;
    const show = (j, fresh = false) => {
      const msgs = j.messages || [];
      if (!C.run) {
        C.items = toItems(msgs, ctx.row);
        const edit = comp.edited?.();
        if (edit) {
          const u = editTarget(C.items, edit);
          if (u && mayEdit(u)) {
            if (C.edit) C.edit = u; else startEdit(u, edit.text, edit.files);
          } else if (fresh && comp.orphan(edit)) {
            C.edit = null; editNote.hidden = true;
            A.toast('The message changed. Your edit is saved as a draft.');
          }
        }
        C.items.forEach(it => { if (it.k === 'a') it.made = [...new Set(it.steps.filter(s => /^(write_file|patch)$/.test(s.tool) && !s.failed).map(s => s.args.path || s.args.file_path).filter(Boolean))].slice(0, 6); });
      }
      C.more = msgs.length >= C.limit;
      loaded = true; C.stick = true; paint(); pointFlows();
    };
    // kept messages show at once; otherwise the chat keeps its name and its message box, and the mark waits where the messages come
    if (kept) show(kept);
    else if (!C.run) { tin.classList.add('wait'); markIn(tin, 'Opening the chat'); }
    try {
      const j = await (C.limit === 150 ? fetchMsgs(A, agent, sid, C.limit) : A.h(`/sessions/${encodeURIComponent(sid)}/messages`, agent, { q: { limit: C.limit, order: 'latest' } }));
      tin.classList.remove('wait');
      if (!r.alive() || away()) return;
      ctx.onRead?.(ctx.row?.members?.find(m => m.id === sid)?.message_count ?? ctx.row?.message_count ?? j.total);
      const same = kept && (kept.messages || []).length === (j.messages || []).length && JSON.stringify((kept.messages || []).slice(-1)) === JSON.stringify((j.messages || []).slice(-1));
      if (!same || !C.edit && comp.edited?.()) { const keepScroll = kept ? C.stick : true; show(j, true); C.stick = keepScroll; }
      if (!C.run) retire(j.messages);
      A.ui('/thinking', { q: { session: sid, agent } }).then(t => { let n = 0; for (const x of t?.items || []) { const u = C.items.findIndex(it => it.k === 'u' && it.text && x.u && it.text.trim() === String(x.u).trim()); const a = u >= 0 ? C.items.slice(u + 1).find(it => it.k === 'a') : null; if (a && !a.think && x.think) { a.think = x.think; n++; } } if (n && r.alive()) paint(); }).catch(() => {});
      A.h(`/sessions/${encodeURIComponent(sid)}/latest-descendant`, agent).then(d => { const id = d?.id || d?.session_id || d?.session?.id; if (id && id !== sid && r.alive()) { C.newer = id; paint(); } }).catch(() => {});
    } catch (e) {
      tin.classList.remove('wait');
      if (!r.alive() || away()) return;
      if (e.status === 401 || e.status === 403) { MSGS.delete(msgKey(agent, sid)); LIVE.delete(key(agent, sid)); ctx.onDenied?.(); return; }
      if (kept && e.status !== 404) return;
      tin.innerHTML = e.status === 404 ? `<div class="empty"><span class="icbox">${icon('chat')}</span><b>This chat is gone</b><small>It may have been deleted. Pick another chat or start a new one.</small></div>` : `<div class="card">${empty(esc(didNotLoad('this chat')), `${esc(whyNot(e))} Check the connection, then try again.`, 'warn', 'cau', tryAgain('data-x="load"'))}</div>`;
      return;
    }
    if (C.readOnly) return;
    if (!C.run) peek();
    secretsCheck();
    A.ui('/local-browser/status', { q: { session: sid } }).then(s => { browser = { linked: !!(s && (s.session === true || s.session?.linked || (s.session && s.session.id))), connected: !!s?.connected }; comp.update(); }).catch(() => {});
  }

  // ---------- sending ----------
  const compose = (p, images) => {
    const toolsPre = p.tools && p.tools.length ? `[Use these tools for this: ${p.tools.map(t => t.label).join(', ')}]\n\n` : '';
    let full = toolsPre + p.text + (p.paths || []).map(x => `\n[Attached file: ${x}]`).join('');
    if (p.from) full += fromLine(p.from);
    return images.length ? [{ type: 'text', text: full }, ...images.map(u => ({ type: 'image_url', image_url: { url: u.url } }))] : full;
  };
  async function rowAction(act, id) {
    const p = queue().find(x => x.sendId === id);
    if (!p || box.busy(p)) return;
    if (act === 'copy') return copy(A, p.text, 'Copied your message');
    if (act === 'check' || act === 'edit' || act === 'again') {
      if (!await box.review(p, act === 'again') || act === 'check' || away()) return;
      if (act === 'again') return send(p);
    }
    if (act === 'drop' || act === 'edit' && comp.editOutgoing(p)) box.remove(p);
    if (act !== 'next') return;
    if (!running() || p.mode === 'steer' && canCorrect(p, comp.sendSettings().allowAll)) return later(p, null, p.state !== 'failed');
    asTurn(p);
    if (box.wait(p)) stop(id);
  }
  async function writable() {
    if (!sid) return true;
    try {
      const h = await A.ui('/chat/history', { q: { agent, sid } });
      return h.id === sid && !h.external && !h.person && takesMessages(h.source);
    } catch (e) { return [404, 501].includes(e.status) && !ctx.row?.conversation; }
  }
  function send(p, prepare) {
    if (prepare && p.edit && C.edit) { C.edit = null; editNote.hidden = true; }
    return later(p, prepare);
  }
  // a correction nobody read starts a turn of its own, which has to say by itself which flow it is about
  const asTurn = p => { p.mode = 'queue'; if (p.about) { p.tools = [...p.tools || [], { label: p.about }]; delete p.about; } return p; };
  async function deliver(p, valid, prepare, shared) {
    p.s ||= comp.sendSettings();
    if (prepare && !await prepare()) throw Error('Choose an available model.');
    if (p.files) {
      const missing = p.files.find(a => !a.path && !a.url && !a.picture);
      if (missing) throw Error(`Attach ${missing.name} again.`);
      p.images = p.files.filter(a => a.url || a.picture).map(({ name, url, picture, size }) => ({ name, url, picture, size }));
      p.paths = p.files.filter(a => a.path).map(a => a.path);
      delete p.files;
    }
    if (!box.save(p)) return false;
    if (!online() || down()) { p.net = true; return 'wait'; }
    p.net = false;
    if (!await verifySend(A, viewer) || !valid()) return false;
    if (!prepare && (!await comp.revalidate(p.s) || !await writable())) throw Error('Check the agent and model.');
    if (!valid()) return false;
    p.s.allowAll &&= comp.sendSettings().allowAll;
    if (p.mode === 'steer') {
      if (!canCorrect(p, p.s.allowAll) || p.paths?.length || p.images?.length || p.tools?.length) asTurn(p);
      else if (!C.run.id) return 'wait';
      else { p.steerFor = C.run.id; box.issue(p); return steer(p); }
    }
    if (running() || shared && await peek()) return 'wait';
    delete p.steerFor; delete p.unsure;
    // Read before rewinding. Outbox writes must never serialize the expanded bytes.
    if (p.images?.some(f => f.picture)) {
      const { inlinePictures } = await import('./pictures.js');
      Object.defineProperty(p, 'inline', { value: await inlinePictures(viewer.id, p.images), configurable: true });
      if (!valid()) return false;
    }
    if (p.edit) await rewind(p, valid);
    if (!valid()) return false;
    return acceptedMessage(accepted => go(p, accepted));
  }
  // carry on in a new chat with this message, with the model and the effort chosen here
  function moveOn(p, moved) {
    const from = { id: sid, title: ctx.title?.() || '' }, start = { ...p, from, s: p.s || comp.sendSettings() };
    if (!box.transfer(start, JSON.stringify([viewer.id, '', agent, 'new']))) { A.toast('Could not save the follow-up. Try again.'); return false; }
    moved?.();
    carryOn(A, agent, from, start.sendId); return true;
  }
  async function go(p, accepted) {
    if (C.readOnly || away()) return;
    if (!accepted) {
      // Retry, reconnect, suggestions and commands start a new instruction.
      const item = { text: p.text, images: p.payload?.images || p.imgs || p.images, paths: p.files || p.paths, tools: p.payload?.tools || (p.k !== 'u' ? p.tools || [] : p.about ? [{ label: aboutLine(p.about) }] : []), s: comp.sendSettings() };
      if (box.stage(item)) { send(item); return true; }
      A.toast('Could not save this message. Free up space before trying again.');
      if (p.k === 'u' || item.images?.length || item.paths?.length || !comp.canRefocus()) return;
      comp.setText(p.text); return;
    }
    if (closed()) { if (r.alive()) return moveOn(p); return; }
    if (!sid && C.from?.private) {
      if (C.checkingSource) return;
      C.checkingSource = true;
      const ok = await mayStartPrivate(A, agent, C.from).catch(() => false);
      C.checkingSource = false;
      if (away()) return;
      if (!ok) {
        if (r.alive()) A.toast('Reopen the original conversation to check its private follow-up. Your draft is kept.');
        return;
      }
    }
    const s = p.s || comp.sendSettings();
    if (!sid && C.from) { p.from = C.from; C.from = null; }
    const images = p.inline || p.images || []; delete p.inline;
    const mine = { k: 'u', text: p.text, imgs: images, files: p.paths || [], tools: (p.tools || []).map(t => t.label).filter(t => !aboutOf(t)), at: Date.now(), steer: null, payload: p };
    const ai = { k: 'a', at: Date.now(), end: Date.now(), steps: [], text: '', think: '', live: true, model: s.modelName, effort: s.effort };
    const put = [...(p.from ? [{ k: 'from', ...p.from }] : []), mine, ai];
    C.items.push(...put);
    const rn = C.run = { ai, ctl: new AbortController(), started: Date.now(), lastAct: Date.now(), conn: 'connecting', done: false, payload: p, mine, allowAll: s.allowAll };
    const draw = () => { keep(); C.stick = true; C.view?.paint(); C.view?.changed(); };
    // drawn before the chat exists: the engine needs up to 1.5 s to make one, and until then it looked as if nothing happened (27 Dec 2026)
    draw();
    if (!sid) {
      try { const j = await A.g('/api/sessions', agent, { body: s.cwd ? { cwd: s.cwd } : {} }); sid = j.session?.id || j.id; }
      catch (x) {
        rn.done = true; C.run = null; C.items = C.items.filter(it => !put.includes(it)); if (p.from) C.from = p.from; draw();
        if (away()) return;
        A.toast(x.message || 'Could not start a chat', 'neg');
        return;
      }
      if (away()) return;
      C.sid = sid; comp.moveDraft();
      box.move(scope());
      if (p.from?.private) {
        A.ui('/chat/followup', { body: { agent, sid: p.from.id, privateSid: sid } }).catch(() => {
          if (r.alive() && !away()) A.toast('The chat is private. Its history link could not be saved.');
        });
      }
      if (r.alive()) history.replaceState(null, '', A.href('chat', agent, sid));   // you may have gone to another agent meanwhile
      ctx.onCreated && ctx.onCreated(sid, p.text);
      keep();
    }
    try {
      secretsCheck();
      box.issue(p);
      const res = await A.g(`/api/sessions/${encodeURIComponent(sid)}/chat/stream`, agent, { headers: { 'x-aq-send': p.sendId }, body: { message: compose(p, images), ...s.body }, raw: true, signal: rn.ctl.signal });
      rn.conn = 'live'; accepted?.();
      await readStream(res, ev => onEvent(rn, ev));
    } catch (x) {
      if (rn.conn === 'connecting') {
        C.run = null; rn.done = true; C.items = C.items.filter(it => !put.includes(it)); draw();
        const { error, code } = parse(x.message);
        throw Object.assign(Error(error?.message || error || x.message), { status: x.status, code });
      }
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
      buf = buf.replace(/\r\n/g, '\n');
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
    if (/^run\.(completed|failed|cancelled|interrupted)$/.test(e.type) || e.type === 'error') rn.terminal = true;
    switch (e.type) {
      case 'aqeelos.cut': return; // A cut, including EOF on an older server, has no terminal event.
      case 'run.started': rn.id = e.run_id; if (e.runtime?.model) ai.model = modelLabel(e.runtime.model); if (rn.stopWanted) requestStop(rn); else later(); break;
      case 'assistant.delta': ai.text += e.delta || e.text || ''; break;
      case 'assistant.commentary': if (!e.already_streamed && e.text) ai.text += (ai.text ? '\n\n' : '') + e.text; break;
      case 'tool.started': { const a = stepFields(parse(e.args), true); if (/^todo/.test(e.tool_name || '')) { readTodos(ai, a); break; } ai.steps.push({ tool: e.tool_name || 'tool', args: a, sum: e.preview && !String(e.preview).includes('_aq_') ? e.preview : stepSum(a), done: false, t0: Date.now(), callId: e.tool_call_id || e.call_id || '' }); if (/^todo/.test(e.tool_name || '')) readTodos(ai, a); break; }
      case 'tool.progress': if (e.tool_name === '_thinking') { ai.t0think = ai.t0think || Date.now(); ai.think += e.delta || ''; ai.thinkSecs = Math.max(1, Math.round((Date.now() - ai.t0think) / 1000)); } else { const s = [...ai.steps].reverse().find(x => !x.done); if (s && (e.preview || e.message)) s.prog = String(e.preview || e.message).includes('_aq_') ? '' : String(e.preview || e.message).slice(0, 160); } break;
      case 'tool.completed': case 'tool.failed': { if (/^todo/.test(e.tool_name || '')) { readTodos(ai, null, e.result); break; } const s = [...ai.steps].reverse().find(x => !x.done && x.tool === e.tool_name) || [...ai.steps].reverse().find(x => !x.done); if (s) { s.done = true; s.failed = e.type === 'tool.failed' || failedOut(e.result || e.output); s.secs = (Date.now() - s.t0) / 1000; const o = e.result ?? e.output; if (o != null) s.out = String(outOf(typeof o === 'string' ? o : JSON.stringify(o))).slice(0, 20000); if (/^todo/.test(s.tool)) readTodos(ai, s.args, e.result); if (/^(write_file|patch)$/.test(s.tool) && !s.failed) (ai.made = ai.made || []).push(s.args.path || s.args.file_path);
        mend(ai.steps, true); const made = s && flowsOf([s])[0]; if (made) { cards.again(); if (r.alive() && C.view === view) ctx.onFlows?.(made, true); } else if (s?.out == null && flowStep(s)) fill(rn); } break; }
      case 'reasoning.delta': case 'assistant.reasoning': ai.think += e.delta || e.text || ''; break;
      case 'approval.request':
        ai.approval = { title: e.title, command: e.command, description: e.description || e.reason, choices: e.choices, request_id: e.request_id, t0: Date.now() };
        if (rn.allowAll && rn.id) { const pick = 'once'; A.g(`/v1/runs/${encodeURIComponent(rn.id)}/approval`, agent, { body: { choice: pick, ...(e.request_id ? { request_id: e.request_id } : {}) } }).then(() => { ai.approval.resolved = pick; ai.approval.auto = true; ai.approval.at = Date.now(); soon(); }).catch(() => {}); }
        secretsCheck(); C.view && C.view.changed(); break;
      case 'approval.responded': if (ai.approval) { ai.approval.resolved = e.choice || 'once'; ai.approval.at = ai.approval.at || Date.now(); } break;
      case 'assistant.completed': { const imgs = imagesOf(e.content); if (imgs.length) ai.imgs = imgs; const c = noThink(textOf(e.content || '')); ai.text = c && c.length >= ai.text.length ? c : apart(ai.text, c); if (e.runtime?.model) ai.model = modelLabel(e.runtime.model); break; }
      case 'run.completed': rn.unread = e.pending_steer || false; loadFill(); break;
      case 'aqeelos.steer': if (e.text && !C.items.some(it => it.runId === rn.id && it.text === e.text)) C.items.push({ k: 'u', text: e.text, imgs: [], files: [], tools: [], at: Date.now(), steer: 'sent', runId: rn.id }); break;
      case 'run.failed': rn.unread = e.pending_steer; ai.error = { text: e.error?.message || e.error || `${name} stopped with an error` }; break;
      // the engine could not run this message at all. A chat from elsewhere refuses it: then it goes into a new chat, once
      case 'error': {
        const why = String(e.message || e.error?.message || e.error || '');
        if (/^permission_denied\b/.test(why) && rn.payload && !rn.payload.from && !ai.text && !ai.steps.length) { rn.moved = C.closed = true; break; }
        ai.error = { text: why || `${name} stopped with an error` }; break;
      }
      case 'run.cancelled': case 'run.interrupted': rn.unread = e.pending_steer; ai.stopped = true; break;
      default: return;
    }
    soon();
  }
  async function fill(rn) {
    const { steps } = rn.ai; if (!sid || !steps.some(s => s.done && s.out == null)) return;
    try {
      const j = await A.h(`/sessions/${encodeURIComponent(sid)}/messages`, agent, { q: { limit: Math.min(150, 2 * steps.length + 20), order: 'latest' } });
      if (away()) return;
      const history = toItems(j.messages || [], ctx.row); if (!sameTurn(history, C.items)) return;
      const filled = fillSteps(steps, history); if (!filled.length) return;
      mend(steps, !rn.done); const made = flowsOf(filled).at(-1);
      if (made) { cards.again(); if (r.alive() && C.view === view) ctx.onFlows?.(made, true); }
      keep(); C.view?.paint();
    } catch (e) { /* the steps stay as they are, and the chat shows them when it is opened again */ }
  }
  function finish(rn) {
    rn.done = true; const ai = rn.ai; ai.live = false;
    if (rn.moved) {
      if (r.alive() && moveOn(rn.payload, () => {
        C.items = C.items.filter(it => it !== ai && it !== rn.mine);
        if (C.run === rn) C.run = null; keep(); paint();
      })) return;
      ai.error = { text: 'This chat is read-only. Retry in a new chat.' };
    }
    const lost = !rn.terminal && !rn.stopWanted;
    // Nobody knows yet whether the answer goes on, so what waits behind it waits for that (goOn), not for a press
    if (lost) { delete ai.error; C.held = [...C.held || [], ...box.list().filter(q => box.automatic(q) && box.owned(q) && !q.steerFor && !q.posted).map(q => q.sendId)]; box.pause(); C.lost = ai; C.looks = 0; }
    else if (!ai.imgs?.length) {
      if (!ai.error && !ai.stopped && !rn.following && !ai.text.trim() && !ai.steps.length) ai.error = { kind: 'none', text: 'No answer' };
    }
    ai.steps.forEach(s => { if (!s.done) { s.done = true; s.secs = (Date.now() - (s.t0 || Date.now())) / 1000; } });
    ai.text = ai.text.replace(/\n*\*Stopped\.\*\s*$/, '');
    mend(ai.steps); ai.result = { state: lost ? 'lost' : ai.stopped ? 'stopped' : ai.error ? 'failed' : 'done', ms: Date.now() - rn.started, steps: ai.steps.length, failed: ai.steps.filter(s => s.failed).length, model: ai.model, effort: ai.effort };
    if (ai.approval && !ai.approval.resolved) ai.approval = null;
    finishCorrections(rn, C.items, box);
    if (lost || unclear(rn)) reread(rn, lost);
    if (C.run === rn) C.run = null;
    if (C.secrets.some(x => x.session === '')) secretsCheck();
    keep();
    if (!lost && document.hidden && 'Notification' in window && Notification.permission === 'granted') { try { new Notification(`${name}: ${ai.result.state === 'done' ? 'finished' : ai.result.state === 'failed' ? 'stopped with a problem' : 'stopped'}`, { body: ctx.title ? ctx.title() : '', tag: 'aq-run' }); } catch (e) { /* not allowed */ } }
    if (!lost) { C.lost = null; goOn(!rn.stopWanted && !ai.stopped); }
    C.view?.paint(); C.view?.changed(); later(); if (!lost) fill(rn);
  }
  // the answer that was lost from sight has ended: what this page paused for it goes, unless it was stopped or its row was touched since
  function goOn(ended = true) {
    const ids = C.held; C.held = null; if (!ids || !ended) return;
    for (const q of box.list()) if (ids.includes(q.sendId) && q.state === 'paused' && box.owned(q)) box.wait(q);
  }
  // The saved chat can hold the rest of a lost answer, and shows which corrections were read.
  function reread({ ai }, lost, ended) {
    if (away() || !sid) return;
    MSGS.delete(msgKey(agent, sid));
    fetchMsgs(A, agent, sid).then(j => {
      if (away()) return;
      const read = retire(j.messages), at = C.items.indexOf(ai);
      if (!r.alive()) return;
      const history = toItems(j.messages || [], ctx.row), last = history.at(-1);
      const answered = last?.k === 'a' && askedIn(history) === askedIn(C.items);
      if (at >= 0) {
        C.items.splice(at, 0, ...read.map(q => ({ k: 'u', text: q.text, imgs: [], files: [], tools: [], at: q.at, steer: 'delivered' })));
        // Keep even a partial answer. History may still end at the user message.
        if (lost && answered && C.items.at(-1) === ai && last.text.startsWith(ai.text)) ai.text = last.text;
        paint();
      }
      if (!ended || C.run || C.lost !== ai) return;
      if (answered) { C.lost = null; goOn(); later(); }
      // Read twice and still no answer: it never came, so what waits behind it says "Paused" and is the person's to send
      else if (++C.looks > 1) { C.lost = C.held = null; comp.update(); }
    }).catch(() => {});
  }
  function stop(then) {
    const rn = C.run; if (!rn || rn.done) return;
    box.pause(then); rn.stopWanted = true;
    return requestStop(rn);
  }
  async function requestStop(rn) {
    if (!rn.id) { setTimeout(() => { if (!rn.done && rn.stopWanted) rn.ctl?.abort(); }, 10000); return; }
    try { await A.g(`/v1/runs/${encodeURIComponent(rn.id)}/stop`, agent, { body: {} }); } catch (e) { /* the stream ends anyway */ }
    setTimeout(() => { if (!rn.done) rn.ctl?.abort(); }, 1500);
  }
  async function steer(p) {
    const rn = C.run, u = { k: 'u', text: p.text, imgs: [], files: [], tools: [], at: Date.now(), steer: 'sending', runId: rn.id };
    C.items.push(u); C.stick = true; paint();
    try { await A.g(`/v1/runs/${encodeURIComponent(rn.id)}/steer`, agent, { body: { text: p.text } }); }
    catch (e) { C.items = C.items.filter(it => it !== u); soon(); throw e; }
    if (u.steer === 'sending') {
      u.steer = 'sent'; u.payload = asTurn({ ...p, posted: false });
      if (!box.wait(u.payload, 'sent') && box.same(p)) throw Error('Could not save the correction.');
      finishCorrections(rn, C.items, box);
      if (rn.done && unclear(rn)) reread(rn);
    }
    soon(); return true;
  }
  function tell(text) {
    const p = { text, mode: 'steer', expectedRun: turn(C.run), s: comp.sendSettings() };
    if (box.stage(p)) return send(p);
  }
  async function reconnect() {
    const last = C.items.findLast(it => it.k === 'a');
    let j = null; try { j = await A.api(A.qs('/ui/live', { peek: 1, agent, session: sid })); } catch (e) { A.toast('Still cannot reach the AI box: ' + e.message, 'neg'); return; }
    if (j && j.live) { if (C.run) { C.run.conn = 'reconnecting'; } follow(); return; }
    // the connection can drop after the message arrived: the chat is read first, and a message that is in it is never sent again
    // (audit, 25 Dec 2026: Reconnect sent it a second time, also when the agent had already answered)
    if (last?.error?.kind === 'net' && C.run == null) {
      const u = C.items.findLast(it => it.k === 'u'), times = l => l.filter(it => it.k === 'u' && String(it.text).trim() === String(u.text).trim()).length;
      let saved; try { saved = u ? toItems((await fetchMsgs(A, agent, sid, C.limit)).messages || [], ctx.row) : []; } catch (e) { A.toast('Still cannot reach the AI box: ' + e.message, 'neg'); return; }
      if (C.run || !r.alive()) return;
      if (!u || times(saved) >= times(C.items)) { load(); return; }
      if (u.payload?.posted) {
        // Headers already arrived. Reconnect must not create a second turn.
        load(); return;
      }
      if (await go(u)) C.items = C.items.filter(it => it !== last && it !== u);
      return;
    }
    load();
  }
  // ---------- a reply that runs in another tab or after a reload: follow it ----------
  async function peek() {
    if (!sid || C.run || C.following) return;
    try { const j = await A.api(A.qs('/ui/live', { peek: 1, agent, session: sid })); if (j?.live && r.alive()) { follow(j.since); return true; }
      // nothing runs any more: the answer that was lost from sight is over, and what waits for it goes when the chat holds that answer
      // A chat that cannot be read now is read again at the next look.
      if (j && C.lost && !C.run && !away()) { if (C.held?.length) reread({ ai: C.lost }, true, true); else C.lost = null; } } catch (e) { /* asked again later */ }
  }
  async function follow(since) {
    if (C.following) return; C.following = true;
    const ctl = new AbortController(); cleanup.push(() => ctl.abort());
    try {
      const res = await fetch(A.qs('/ui/live', { agent, session: sid }), { headers: { 'x-hui': '1' }, credentials: 'same-origin', signal: ctl.signal });
      if (res.status !== 200 || !res.body) return;
      const ai = { k: 'a', at: Date.now(), end: Date.now(), steps: [], text: '', think: '', live: true, model: '' };
      const rn = C.run = { ai, ctl, started: since ? tms(since) : Date.now(), lastAct: Date.now(), conn: 'live', done: false, following: true };
      secretsCheck();
      let shown = false;
      await readStream(res, ev => {
        if (!shown) {
          shown = true;
          const content = ev.type === 'run.started' && ev.user_message?.content;
          const um = textOf(content), imgs = imagesOf(content), files = [...um.matchAll(FILE)].map(x => x[1].trim());
          // the reply in progress takes the place of what the history already holds of it
          const lu = C.items.map(x => x.k).lastIndexOf('u');
          if (lu >= 0 && (!um || C.items[lu].text === bare(um))) C.items.splice(lu + 1);
          else if (um || imgs.length) C.items.push({ k: 'u', text: bare(um), imgs, files, tools: [], at: Date.now(), steer: null });
          C.items.push(ai); keep();
        }
        onEvent(rn, ev);
      });
      finish(rn);
      if (rn.terminal && r.alive()) setTimeout(load, 300);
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
  let secT = 0, poll = 0, oldCards = false, answered;
  function paintCards(restore = false) {
    if (!r.alive() || away()) return;
    // While a secret is being typed, paint skips the thread. Still close any other card that went away.
    for (const card of tin.querySelectorAll('.cx-ask[data-sid]')) if (!C.secrets.some(x => x.id === card.dataset.sid)) {
      if (card.contains(document.activeElement)) restore = true;
      card.remove();
    }
    paint();
    if (restore && document.activeElement === document.body) {
      const next = tin.querySelector('.cx-ask :is(input,button):enabled');
      if (next) next.focus(); else comp.focus();
    }
  }
  async function secretsCheck() {
    clearTimeout(secT);
    if (!r.alive() || C.readOnly || away()) return;
    const n = ++poll;
    let items = null;
    try {
      const session = sid || '';
      const rows = (await A.ui('/secrets/pending', { q: { agent, session } }))?.items || [];
      if (n !== poll || !r.alive() || away()) return;
      if (!oldCards && session && rows.some(x => x.session == null)) { oldCards = true; A.toast('Update the aqeelOS server to answer private requests in this chat.'); }
      items = rows.filter(x => cardForChat(x, session, running()));
      if (session !== (sid || '')) return secretsCheck();
    } catch (e) { items = [403, 404].includes(e.status) ? [] : null; }
    if (n !== poll || !r.alive() || away()) return;
    if (items) {
      if (!answered && items.some(x => x.session === '') && globalThis.BroadcastChannel) {
        answered = new BroadcastChannel('aqeelos-card-answered');
        answered.onmessage = secretsCheck; // refresh from the server, no card or answer passes between tabs
      }
      const ids = new Set(items.map(x => x.id));
      for (const x of C.secrets) if (!ids.has(x.id) && !x.answered && x.expires <= Date.now()) C.secretLog.push({ ic: 'warn', tone: 'cau', text: `The request expired at ${clock(Date.now())}. Ask ${name} again when you have it.` });
      const prev = C.secrets.map(x => x.id).join();
      C.secrets = items.map(x => ({ ...(C.secrets.find(y => y.id === x.id) || {}), ...x }));
      if (prev !== C.secrets.map(x => x.id).join()) { C.stick = true; paintCards(); }
    }
    if (running() || C.secrets.length) secT = setTimeout(secretsCheck, 2500);
  }
  cleanup.push(() => { clearTimeout(secT); answered?.close(); });
  async function secretAnswer(card, act) {
    const id = card.dataset.sid, x = C.secrets.find(s => s.id === id); if (!x || away() || !r.alive()) return;
    const err = card.querySelector('.cx-ask-err'); err.textContent = '';
    if (act === 'eye') { const i = card.querySelector('[data-val]'), b = card.querySelector('[data-sec=eye]'), on = i.type === 'password'; i.type = on ? 'text' : 'password'; b.setAttribute('aria-pressed', on); if (on) setTimeout(() => { if (i.isConnected) { i.type = 'password'; b.setAttribute('aria-pressed', 'false'); } }, 30000); return; }
    const btns = card.querySelectorAll('button'); btns.forEach(b => { b.disabled = true; });
    try {
      if (act === 'no') { if (x.kind !== 'browser') await A.ui('/secrets/' + encodeURIComponent(id), { body: { cancel: true, session: sid || '' } }); C.secretLog.push({ ic: 'x', tone: '', text: `You said not now. ${name} carries on without it.` }); }
      else if (act === 'send') { const v = card.querySelector('[data-val]').value; if (!v) { err.textContent = 'Paste it first'; btns.forEach(b => { b.disabled = false; }); card.querySelector('[data-val]').focus(); return; } await A.ui('/secrets/' + encodeURIComponent(id), { body: { value: v, session: sid || '' } }); C.secretLog.push({ ic: 'check', tone: 'pos', text: `Sent securely at ${clock(Date.now())}.${x.mode === 'type' ? ` ${name} typed it in without seeing it.` : ` Stored as ${x.name}.`}` }); }
      else if (act === 'open') { const where = card.querySelector('.cx-choice[aria-pressed="true"]')?.dataset.where || 'server'; await A.ui('/browser-choice/' + encodeURIComponent(id), { body: { where, session: sid, title: ctx.title ? ctx.title() : '' } }); C.secretLog.push({ ic: 'check', tone: 'pos', text: where === 'yours' ? `${name} works in a new window of your browser. You can watch and take over.` : `${name} carries on on its own screen. Watch it with the screen button.` }); if (where === 'yours') browser = { ...browser, linked: true }; }
      if (away() || !r.alive()) return;
      x.answered = true; C.secrets = C.secrets.filter(s => s.id !== id); paintCards(true);
      if (act !== 'no' || x.kind !== 'browser') {
        if (x.session === '') answered?.postMessage(null);
        secretsCheck();
      }
    } catch (e) {
      if ([403, 404].includes(e.status)) { C.secrets = C.secrets.filter(s => s.id !== id); paintCards(true); secretsCheck(); return A.toast('This request is no longer open.'); }
      err.textContent = /not connected|extension/i.test(e.message) ? 'Your browser is not connected yet. Set it up on the browser button in the top bar.' : e.message; btns.forEach(b => { b.disabled = false; }); }
  }

  // ---------- clicks in the thread ----------
  tin.addEventListener('contextmenu', e => { const ub = e.target.closest('.cx-u .cx-bub'), ui = ub && +ub.closest('[data-u]').dataset.u; if (ub && mayEdit(C.items[ui])) { e.preventDefault(); userMenu(ub, C.items[ui], ui); } });
  tin.addEventListener('click', async e => {
    const f = e.target.closest('[data-fold]');
    if (f) { const k = f.dataset.fold; if (C.open.has(k)) C.open.delete(k); else C.open.add(k); paint(); return; }
    const sg = e.target.closest('[data-sug]'); if (sg) { go({ text: sg.dataset.sug, images: [], paths: [], tools: [] }); return; }
    const cp = e.target.closest('[data-copy]'); if (cp) { copy(A, cp.dataset.copy, 'Copied the call id'); return; }
    const cc = e.target.closest('[data-copy-code]'); if (cc) { copy(A, cc.closest('.cx-code').querySelector('code').textContent, 'Copied the code'); return; }
    const pic = e.target.closest('[data-pics]'); if (pic) { lightbox(pictures(C.items[+pic.dataset.pics].imgs, { agent, sid }), +pic.dataset.k); return; }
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
    else if (act === 'copy') copy(A, C.items[+x.dataset.i].text, 'Copied the reply');
    else if (act === 'u-copy') copy(A, C.items[+x.dataset.i].text, 'Copied your message');
    else if (act === 'u-edit') startEdit(C.items[+x.dataset.i]);
    else if (act === 'edit-cancel') endEdit();
    else if (act === 'retry') { const u = C.items.findLast(it => it.k === 'u'); if (u && !running()) go(u); }
    else if (act === 'fork') ctx.actions.fork({ id: sid, agent });
    else if (act === 'earlier') { C.limit = Math.min(C.limit * 2 + 150, 5000); const h = thread.scrollHeight; await load(); thread.scrollTop = thread.scrollHeight - h; }
    else if (act === 'reconnect') reconnect();
    else if (act === 'reload') location.reload();
    else if (act === 'model') comp.openModel();
    else if (act === 'steer-now') {
      const u = C.items[+x.dataset.i];
      if (u?.payload && box.wait(u.payload)) { C.items.splice(+x.dataset.i, 1); stop(u.payload.sendId); paint(); }
    }
  });
  tin.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input[data-val]')) { e.preventDefault(); secretAnswer(e.target.closest('.cx-ask'), 'send'); } });

  // ---------- slash commands that the app handles ----------
  function slash(cmd, arg) {
    if (cmd === '/new' || cmd === '/clear') A.go(A.href('chat', agent, 'new'));
    else if (cmd === '/model') comp.openModel();
    else if (cmd === '/reasoning') { const a = arg.toLowerCase() === 'off' ? 'none' : arg.toLowerCase(); if (EFFORTS.includes(a)) { comp.setEffort(a); A.toast('It thinks ' + EFFORT_LABEL[a].toLowerCase() + ' now'); } else comp.openEffort(); }
    else if (cmd === '/title') { if (sid) ctx.actions.rename({ id: sid, agent }, arg || undefined); }
    else if (cmd === '/fork') { if (sid) ctx.actions.fork({ id: sid, agent }); }
    else if (cmd === '/reload') { load(); A.toast('Loaded the chat again'); }
    else if (cmd === '/compress') go({ text: '/compress', images: [], paths: [], tools: [] });
  }

  const onOnline = () => { paint(); comp.drawQueue(); later(); };
  addEventListener('online', onOnline); addEventListener('offline', onOnline);
  cleanup.push(() => { removeEventListener('online', onOnline); removeEventListener('offline', onOnline); });
  if (running()) { C.stick = true; paint(); }
  else if (next?.start) {
    loaded = true; paint();
    // The source document releases its send lock after handing off the row.
    setTimeout(() => {
      const item = queue().find(p => p.sendId === next.start && box.owned(p));
      if (item) send(item);
    }, 0);
  } else load();
  readEng();
  if (C.run && !C.run.done) secretsCheck();
  return {
    leave() {
      cleanup.forEach(f => f()); comp.destroy(); cancelAnimationFrame(raf); if (C.view === view) C.view = null;
    },
    flow: chatFlow,
    known: () => drawGoes(),   // the list came: now it is known where this chat is from
    running, sid: () => sid, stop, setText: t => { comp.setText(t); comp.focus(); },
  };
}
