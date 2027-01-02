// An open chat of Code (boards "A chat in a project", "Code at work", "Code waits for your yes", "A new chat"): your messages, Code's
// answers with what it did, the files it changed and what to do next, and the work that is going on now. It is drawn with Chat's
// parts. An answer comes from the computer the project is on (code-api.js); with that computer off, from the copy aqeelOS keeps.
import { verifySend } from '../session.js';
import { icon } from '../icons.js';
import { esc, clock, when, plural, alone } from '../fmt.js';
import { btn, preMark } from '../ui.js';
import { ring, listMenu, copy, lightbox, dur, phoneActions, dialog } from './chat-ui.js';
import { reply } from './chat-md.js';
import { C, store, pcName, link, agentRefusal, denied, blocked, scopeKey } from './code-api.js';
import { ib, sm, mid, whoAv, whoName, took, stepRow, didBtn, filesCard, modelLogo, modelName, EFFORT, win, area, cancel, col, check, radio } from './code-ui.js';
import { chooseRestore, checkedRevision } from './code-text.js';
import { codeComposer, fileSize, nextChoice } from './code-comp.js';
import { KINDS, kindOf, kindHint } from './code-kinds.js';
import { NEXT } from './code-actions.js';
import { find, osModels, queuedChoice } from './code-models.js';
import { waitLabel } from './chat-bell.js';
import { updateNeeded } from './code-bell.js';
import { panel } from './code-panel.js';

// the chats opened last, so going back to one shows it at once while it is read again
let viewer; const MEM = new Map();
const remember = (id, d) => { MEM.delete(id); MEM.set(id, d); if (MEM.size > 12) MEM.delete(MEM.keys().next().value); };
const base = p => String(p || '').split(/[\\/]/).pop();
const cut = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const lines = l => { const n = l.map(base); return n.length > 3 ? `${n.slice(0, 2).join(', ')} and ${n.length - 2} more` : n.join(', '); };

// ---------- one step in words: what it did, on what, and what stood there. The same for a live event and for a step kept with an answer ----------
const COMMANDS = [[/\b(npm|pnpm|yarn|bun)( run)? test\b|\bnode --test\b|\b(pytest|vitest|jest|playwright)\b/, 'Running the tests', 'Ran the tests', 'check'], [/\b(npm|pnpm|yarn|bun) (i|install|add|ci)\b|\bpip3? install\b/, 'Getting packages', 'Got packages', 'download'], [/\b(npm|pnpm|yarn|bun) run build\b/, 'Building it', 'Built it', 'layers'], [/^\s*git\b/, 'Using Git', 'Used Git', 'branch']];
function tool(name, detail, run, bad) {
  const n = String(name || ''), d = String(detail || ''), w = (a, b, ic, sub = d) => ({ ic, name: run ? a : b, sub });
  if (/^(Read|NotebookRead)$/.test(n)) return w('Reading', 'Read', 'doc', base(d));
  if (/^(Grep|Glob|LS|ToolSearch)$/.test(n)) return w('Searching the files', 'Searched the files', 'search');
  if (/web ?search/i.test(n)) return w('Searching the web', 'Searched the web', 'search');
  if (/web ?fetch|browser_open/i.test(n)) return w('Opening a page', bad ? 'Could not open a page' : 'Opened a page', 'globe');
  if (/browser[_ ]|· *browser/i.test(n)) return w('Using the browser', bad ? 'The browser step failed' : 'Used the browser', 'globe');
  if (/^(TodoWrite|update_plan)$/.test(n)) return w('Updating its checklist', 'Updated its checklist', 'menu', '');
  if (/^Sub-agent/.test(n)) return w('A helper is at work', 'A helper did a part', 'users');
  if (/aqeelos_ask/.test(n)) return w('Asking an agent', 'Asked an agent', 'users');
  if (/^Skill$/.test(n)) return w('Reading a skill', 'Read a skill', 'sparkle');
  const app = n.replace(/^mcp__/, '').split(/__| · /)[0].replace(/[_-]+/g, ' ').trim(); return w(`Using ${app || 'a tool'}`, `Used ${app || 'a tool'}`, 'bolt');
}
function stepOf(x) {
  const type = x.type || x.t, run = x.status === 'running', ms = x.took ?? x.ms, bad = ['failed', 'declined'].includes(x.status || x.s), right = ms > 900 ? took(ms) : '';
  if (type === 'command') { const c = x.command || '', k = COMMANDS.find(([re]) => re.test(c)), out = x.output ?? x.out ?? '', code = x.exitCode ?? x.code; return { ic: k ? k[3] : 'terminal', name: (x.status || x.s) === 'declined' ? 'You said no to a command' : k ? (run ? k[1] : k[2]) : run ? 'Running a command' : 'Ran a command', sub: cut(c, 160), right, run, fail: bad, body: `<pre class="cx-log">${esc('$ ' + c + '\n\n' + (out || (run ? 'Waiting for its first words' : 'It said nothing')) + (bad && code != null ? `\n\nIt stopped with code ${code}` : ''))}</pre>` }; }
  if (type === 'file') return { ic: 'pen', name: run ? 'Editing' : bad ? 'Could not edit' : 'Edited', sub: lines(x.paths || []), right, run, fail: bad, files: x.paths || [] };
  if (type === 'thinking') return { ic: 'sparkle', name: 'Thought', sub: '', right, body: x.text ? `<div class="cx-md md">${reply(x.text)}</div>` : '' };
  if (type === 'steer') return { ic: 'chat', name: 'You said', sub: cut(x.text, 160) };
  const t = tool(x.name, x.detail, run, bad); return { ...t, sub: cut(t.sub, 160), right, run, fail: bad };
}
// a group of steps in one line: "Thought for 6 s, read 3 files, ran 2 commands"
function sum(l) {
  const is = t => l.filter(x => (x.type || x.t) === t), tn = re => is('tool').filter(x => re.test(x.name || '')).length, out = [];
  const th = is('thinking'), t = th.reduce((s, x) => s + (x.took ?? x.ms ?? 0), 0); if (th.length) out.push(t > 900 ? `thought for ${took(t)}` : 'thought about it');
  const rd = tn(/^(Read|NotebookRead)$/), se = tn(/^(Grep|Glob|LS|ToolSearch)$/), wb = tn(/web ?search|web ?fetch|browser/i), oth = is('tool').length - rd - se - wb, ed = new Set(is('file').flatMap(x => x.paths || [])).size, cm = is('command').length;
  if (rd) out.push(`read ${plural(rd, 'file')}`); if (se) out.push(se === 1 ? 'searched the files' : `searched the files ${se} times`); if (wb) out.push('looked on the web'); if (ed) out.push(`edited ${plural(ed, 'file')}`); if (cm) out.push(`ran ${plural(cm, 'command')}`); if (oth > 0) out.push(`took ${plural(oth, 'other step')}`);
  const s = out.slice(0, 3).join(', '); return s ? s[0].toUpperCase() + s.slice(1) : plural(l.length, 'step');
}
const STEPS = new Set(['command', 'file', 'tool', 'thinking']);
const listy = t => /(^|\n)\s*([-*]|\d+[.)]|#{1,3})\s/.test(t || '');
const planSteps = t => { const l = String(t || '').split('\n'), num = l.filter(x => /^\d+[.)]\s/.test(x)).length; return num || l.filter(x => /^[-*]\s/.test(x)).length; };

// Pending is complete even when the event history has rolled over. A saved question can outlive the run.
const decisionKey = (id, key) => JSON.stringify([id, String(key)]);
const unresolved = e => ['approval', 'question'].includes(e.type) && ['pending', 'sending', 'failed'].includes(e.status);
export function decisions(questions, runs) {
  const result = new Map();
  const put = (e, run) => {
    const id = e.runId || run.id, key = decisionKey(id, e.key);
    if (unresolved(e)) result.set(key, { e, run: id === run.id ? run : { id } });
  };
  for (const run of runs) for (const e of run.view.pending ?? run.events.values()) put(e, run);
  for (const e of questions || []) put(e, { id: e.runId });
  return result;
}
export function exactText(value, card) {
  const e = value?.event;
  if (typeof value?.text !== 'string' || (!card && /\[hidden(?: key)?\]/.test(value.text)) ||
      (card && (!e || e.hidden || e.key !== card.key || e.type !== card.type || (e.type === 'approval' && !value.reviewToken))))
    throw Error('Could not load the original text. Update Code on the project computer.');
  return value;
}

export const answerValues = (picked, text, multi = false) => text?.trim() ? (multi ? [...picked, text] : [text]) : picked;
function writtenAnswer(e) {
  const q = e.target.closest('[data-qid]');
  if (q && e.target.matches('[data-other]')) q.querySelectorAll('[data-radio]:not([data-multi])').forEach(x => x.setAttribute('aria-checked', String(x.hasAttribute('data-written'))));
}
export function answerRequest(id, event, action, answers) {
  const card = { id, question: event.key };
  if (action === 'dismiss') return { ...card, dismiss: true };
  if (event.changed) return null;
  return { ...card, answers: action === 'resend' ? event.savedAnswers : answers };
}
export async function fullReview(read, needsToken) {
  let text = '', offset = 0;
  for (;;) {
    const part = await read(offset);
    if (typeof part?.text !== 'string' || !part.text || (part.next !== null && part.next !== offset + part.text.length)) throw Error('Could not load the full change.');
    text += part.text;
    if (part.next === null) {
      if (needsToken && !part.reviewToken) throw Error('Update Code on the project computer to review the full change.');
      return { text, token: part.reviewToken || true };
    }
    offset = part.next;
  }
}

export function turnMode(messages, view) {
  return view?.mode || messages.findLast(m => m.role === 'user' && !m.steered && (!view?.turnId || m.turnId === view.turnId))?.mode;
}
const checkChat = 'Check the chat, this may already have run.';
const changedChat = 'The chat changed. Review the latest messages.';
const address = ({ historyId, helperId }) => ({ ...(historyId && { historyId }), ...(helperId && { helperId }) });
export function replayReason(item, live) {
  if (!item.sendId || !item.helperId || !live || live.copy || live.sendVersion !== 1 || live.helperId !== item.helperId) return checkChat;
  return item.historyId && item.historyId !== live.historyId ? changedChat : '';
}
export const approvalReason = code => ({ declined: 'You said no', expired: 'Approval timed out', access_changed: 'Access changed. This action was not carried out.', check_failed: 'Could not check your access.' })[code];
export function waitingActions(item) {
  if (item.unconfirmed) return [['copy', 'Copy'], ['drop', 'Discard']];
  if (item.error) return [item.hidden ? ['show', 'Show'] : ['review', 'Review']];
  return [item.hidden ? ['show', 'Show'] : ['copy', 'Copy'], ['x', 'Cancel']];
}
export function confirmed(id, chat, runs) {
  return !!id && !!(chat?.after?.some(q => (q.sendId || q.key) === id) || chat?.messages?.some(m => m.sendId === id) ||
    runs.some(r => [...r.events.values()].some(e => e.type === 'steer' && e.sendId === id && ['sent','taken','next'].includes(e.state))));
}
export function needsAfter(item, view, mode, shown) {
  if (item.how !== 'steer') return false;
  const limit = limitedPermission(item.mode, shown);
  return !item.expectedRun || item.expectedRun !== (view?.sendId || view?.id) || !view.canSteer ||
    limitedPermission(item.runMode, limit) !== item.runMode || (mode && limitedPermission(mode, limit) !== mode);
}
export function correction(view, message) {
  const { sendId, text: prompt, attachments, provider, model, effort, agents, mode } = message;
  const { id, projectId, chatId } = view;
  if (view.canSteer && message.how === 'steer' && !attachments?.length) return { id, sendId, prompt, ...address(message) };
  return { id, projectId, chatId, ...address(message), after: { ...address(message), key: sendId, sendId, prompt, attachments, provider, model, effort, agents, mode, agent: agents?.[0] || '' } };
}
export function runHeading(stopping, waiting, many, status, hasStop) {
  const label = stopping ? 'Stopping' : waiting ? 'Needs you' : many > 1 ? many + ' at work' : 'Running';
  const detail = stopping || waiting || status === 'Working' || status === 'Starting' ? '' : status;
  const indicator = waiting && !stopping ? icon('bell', 'cau') : ring(16);
  const stop = hasStop ? '' : btn('Stop', { cls: 'btn-sm', icon: 'stop', attrs: 'data-a="stop"' + (stopping ? ' disabled' : '') });
  return { label, detail, indicator, stop };
}
// The computer refuses a text for a turn that has just ended, or that takes no more corrections, and keeps nothing of it.
export const turnMoved = e => /^(Use After to send this message|This turn finished)\b/.test(e.message);
// What was pressed follows the turn it was meant for, unless that turn failed or was stopped after the press.
export const followsTurn = (run, at) => run.stopping ? run.stoppedAt < at : ['running', 'waiting', 'complete'].includes(run.view.state);
export const stoppingRun = run => run.stopping || (run.view.state === 'stopping' && !run.stopFailed);

import { outgoing, draftCopies, limitedPermission, recoverAfter } from './drafts.js';
export { outbox } from './drafts.js';

export function toggleDetail(open, key, name) {
  open.has(name) ? open.delete(name) : open.add(name);
  store.set(key, open.size ? [...open].slice(-120) : null);
}
export const replyVersions = m => m?.versionIds?.length ? m.versionIds : m?.versionId;
export const hasNewer = d => d?.to < d?.total;
export const includesMessage = (d, index) => d?.messages?.some((m, i) => (m.i ?? (d.from || 0) + i) === index);

// Read on activation so the request and the route change run together. Only
// the clicked row, in this sign-in and this list snapshot, can take the result.
const opening = new WeakMap();
export function startReading(A, { pc, p, c }) {
  const before = opening.get(c);
  if (before?.viewer === A.me && before.pc === pc && Date.now() - before.at < 300) return;
  const entry = { viewer: A.me, pc, at: Date.now() };
  opening.set(c, entry);
  entry.result = C.chat(pc, p.id, c.id, 400, x => entry.preview?.(x));
  entry.result.catch(() => {}); // navigation may have been cancelled
}

export function openThread(A, r, host, X, w0, o) {
  const session = A.me, scope = id => scopeKey(session, w0.pc, w0.p.id, id), currentViewer = () => session && session === A.me && (!A.session || A.session.current(session.id)) && !blocked(W.pc), authorized = () => !gone && currentViewer();
  if (viewer !== session) { MEM.clear(); viewer = session; }
  A.clearCodeMemory = computers => {
    if (computers) {
      const ok = new Set(computers.filter(pc => !blocked(pc)).map(pc => pc.id));
      for (const key of MEM.keys()) if (!ok.has(JSON.parse(key)[1])) MEM.delete(key);
      return;
    }
    MEM.clear(); viewer = null;
    for (const key of Object.keys(NEXT)) delete NEXT[key];
  };
  let retryTimer = 0, reading = false, verified = false;
  let W = w0, d = W.c ? MEM.get(scope(W.c.id)) || null : { messages: [], from: 0 }, err = null, gone = false, seq = 0, seen = null, anchor = null, latest = null, stick = true, kind = '', hinted = '', titles = null, offAt = 0, other = null, otherAt = 0, opened = null;
  const detailsKey = 'aq3-keep:code-steps:' + scope(W.c?.id);
  const open = new Set(store.get(detailsKey, [])), runs = new Map(), blobs = new Map(), els = new Map(), api = (route, body) => C.api(W.pc, route, body), fresh = !W.c;
  // The composer comes first on small screens. The full template gallery is optional.
  const starters = fresh ? '<div class="cn-shortcuts">' + [['@', 'Files'], ['$', 'Skills'], ['/', 'Commands']].map(([prefix, label]) =>
    `<button type="button" data-suggest="${prefix}"><b aria-hidden="true">${prefix}</b>${label}</button>`).join('')
    + `<button type="button" data-ideas aria-expanded="false"><span>Ideas</span>${icon('down', 'chev')}</button></div>` : '';
  let ideasOpen = false;
  host.innerHTML = fresh ? '<div class="cx-conv"><div class="cn-start"><h2></h2><div data-dock></div>' + starters + '<div class="cn-kinds" hidden></div><div class="cn-ideas"></div></div></div>' : '<div class="cx-conv"><div class="cx-thread" tabindex="-1"><div class="cx-tin"></div></div><div class="cx-dock"><div class="cx-runbar" hidden></div><p class="note cn-offnote" hidden></p></div></div>';
  const thread = host.querySelector('.cx-thread'), tin = host.querySelector('.cx-tin'), runbar = host.querySelector('.cx-runbar'), offEl = host.querySelector('.cn-offnote');
  if (A.phone() && thread) phoneActions(thread);
  // the side panel makes the chat narrower and so longer: who was at the last message stays there
  let low = true, size = ''; const sizeOf = () => thread.clientWidth + 'x' + thread.clientHeight;
  const fit = thread && new ResizeObserver(() => { if (sizeOf() === size) return; if (low && d) thread.scrollTop = thread.scrollHeight; size = sizeOf(); });
  thread?.addEventListener('scroll', () => { if (sizeOf() === size) low = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 140; }, { passive: true }); fit?.observe(thread);
  const locked = () => denied(err) || err?.status === 404;
  const off = () => !W.pc.on, live = () => [...runs.values()].filter(x => !x.done), running = () => live().length > 0, waits = () => live().some(x => x.view.state === 'waiting');
  const msgs = () => d?.messages || [], lastA = () => { if (hasNewer(d)) return latest; for (let i = msgs().length - 1; i >= 0; i--) if (msgs()[i].role === 'assistant') return msgs()[i]; return null; };
  const box = outgoing(scope(W.c?.id), currentViewer, store, async p => {
    const params = new URLSearchParams({ projectId: W.p.id, id: p.sendId });
    if (W.c || p.newChat) params.set('chatId', W.c?.id || p.newChat);
    const result = await api('/sent?' + params);
    if (result.state !== 'unknown' || !p.follow || p.refused) return result;
    // The turn receipt doesn't cover a pending correction or a waiting item.
    if (W.c && authorized()) await load();
    return { state: 'handed' };
  }, async (p, result) => {
    if (!currentViewer()) return;
    const id = result.chatId || p.newChat;
    if (fresh && id) { pendingChat = { id, ...address(p) }; box.move(scope(id), p); comp.became(id); }
    if (authorized() && W.c) await load();
    if (currentViewer()) C.refresh().catch(() => {});
  }, fresh), queue = box.list;
  const later = box.line(deliver, () => authorized() && navigator.onLine && !off() && (fresh || verified) &&
    (!running() || live().some(x => x.view.provider === 'aqeelos')), p => p.how === 'steer' && !redirect(p));
  function reconcile() {
    if (verified) for (const p of queue()) if (confirmed(p.sendId, d, live())) box.remove(p);
  }
  const unwatch = box.watch(() => comp?.draw());
  let pendingChat, firstRun, reveal, checkEdit, noText = false;
  const redirect = item => {
    const run = live()[0], view = run?.view;
    return needsAfter(item, view && { ...view, canSteer: !stoppingRun(run) && (view.provider !== 'aqeelos' || verified && view.canSteer) }, turnMode(msgs(), view), comp.mode());
  };
  const destination = () => ({
    historyId: pendingChat?.historyId || d?.historyId || W.c?.historyId,
    helperId: verified ? d.helperId : pendingChat?.helperId || d?.helperId || W.pc.helperId,
  });
  async function reviewChat(item) {
    if (!await checked()) return;
    if (fresh && pendingChat) {
      if (comp.moveDraft(pendingChat.id)) A.go(link(A, W.p.id, pendingChat.id));
      else A.toast('Keep this draft open until it can be saved.');
      return;
    }
    if (W.c && (!await load(null) || !verified || !authorized())) return A.toast('Connect the computer to check the chat.');
    if (item) {
      if (!comp.recover({ prompt: item.text, attachments: item.attachments })) return A.toast('Finish the draft first. Your message is still waiting.');
      box.remove(item);
    } else comp.reviewed();
    paint(); comp.focus();
  }
  const recoveryKey = 'aq3-keep:code-rewind:' + scope(W.c?.id);
  const earlier = () => store.get(recoveryKey, []);
  function recover(i, quiet = false) {
    if (!authorized()) return;
    const l = earlier(); if (!l[i]) return;
    if (!comp.recover(l[i])) { if (!quiet) A.toast('Finish your draft first. This message will wait here.'); return; }
    l.splice(i, 1); store.set(recoveryKey, l.length ? l : null); comp.draw();
  }
  let comp = null;   // the message box; it draws itself once while it is being made
  const ctx = () => { const p = comp?.choice().m?.provider, c = d?.context?.[p]; return c?.window ? { p, pct: Math.round(c.used / c.window * 100) } : null; };

  // ---------- the strips over the message box ----------
  const bars = () => {
    const l = [];
    if (!authorized() || locked()) return l;
    if (navigator.onLine && off() && fresh) l.push({ ic: 'laptop', text: 'Computer offline · Draft only' });
    if (navigator.onLine && !off() && comp?.modelError() && !queue().some(q => q.retryModels && !q.held))
      l.push({ ic: 'warn', text: 'Could not load models.', acts: [['models', 'Retry']], run: () => comp.reloadModels() });
    const update = updateNeeded(W.pc, verified ? d : null);
    if (update) l.push({ ic: 'info', text: update });
    for (const x of live()) if (x.stopError) l.push({ ic: 'warn', text: x.stopError });
    if (W.c?.goal) l.push({ ic: running() ? 'ring' : 'check', text: 'Goal: ' + cut(W.c.goal, 140), acts: off() ? [] : [['stop', 'Stop the Goal']], run: async () => { await A.act(null, async () => { await api('/chat/update', { projectId: W.p.id, chatId: W.c.id, goal: '' }); await C.refresh(); }, 'The goal is gone'); } });
    earlier().forEach((m, i) => l.push({ ic: 'undo', text: 'Earlier message · ' + cut(m.prompt, 70) + (m.attachments?.length ? ' · ' + plural(m.attachments.length, 'file') : ''), acts: [['use', 'Restore'], ['x', 'Dismiss']], run: n => {
      if (n === 'use') return recover(i);
      const l = earlier(); l.splice(i, 1); store.set(recoveryKey, l.length ? l : null); comp.draw();
    } }));
    for (const q of queue()) {
      const steer = q.how === 'steer' && comp && !redirect(q);
      const row = box.row(q, { target: steer && 'For the running job', fork: q.busy && comp?.canCopy(),
        model: comp && q.model && q.model !== comp.choice().m?.id && mName(q) });
      l.push({ ...row, run: async (n, b) => {
        if (n === 'details') return fullText(row.full);
        if (!box.same(q) || box.busy(q)) return;
        if (n === 'copy') return copy(A, q.text, 'Copied');
        if (n === 'review') return reviewChat(q);
        if (['edit','fork','again','check'].includes(n)) {
          if (!await box.review(q, n === 'again') || n === 'check' || !authorized()) return;
          if (n === 'again') return later(q);
        }
        if (n === 'next' || n === 'after') {
          if (n === 'after') { q.waitForRoom = true; q.how = 'queue'; }
          comp.focus(); return later(q, null, n === 'next' && q.state !== 'failed');
        }
        if (n !== 'drop' && !comp.editOutgoing(q)) return;
        box.remove(q); comp.focus();
        if (n === 'fork') comp.copies(comp.el.querySelector('[data-c=place]') || comp.el);
      } });
    }
    const current = live().find(x => x.view.provider === 'aqeelos');
    if (verified && d?.after?.length && d.afterPaused) l.push({ ic: 'info', text: d.afterPaused === 'Stopped' ? 'Paused' : 'Paused · ' + cut(d.afterPaused, 140), acts: !current && !off() ? [['resume', 'Resume']] : [], run: (_, b) => changeAfter(b, { resume: d.after[0].key }) });
    if (verified) for (const q of d?.after || []) {
      const update = noText || (!d.helperId && !q.hidden), edit = !off() && !update;
      l.push({ id: q.key, ic: 'clock', full: !q.hidden && q.prompt, text: q.prompt || q.attachments?.[0]?.name || 'Message', status: update ? 'Update Code to edit' : d.afterPaused ? '' : 'After',
        note: q.hidden ? 'Part of this is hidden' : q.attachments?.length ? plural(q.attachments.length, 'file') : '',
        acts: [...(q.hidden ? [['show', 'Show', !edit]] : []), ...(current && !stopping() && d.sendVersion && !off() ? [['then', 'Stop and send']] : []),
          ['edit', 'Edit', !edit], ...(!q.hidden ? [['copy', 'Copy']] : []), ...(!off() ? [['x', 'Cancel']] : [])],
        run: (n, b) => n === 'details' ? fullText(q.prompt) : n === 'copy' ? copy(A, q.prompt, 'Copied') : n === 'then' ? stop(current, q.sendId || q.key) :
          n === 'x' ? changeAfter(b, { cancelAfter: q.key }) : edit && waitingText(q, n, b),
      });
    }
    for (const m of W.pc.waiting || []) if (m.chatId ? m.chatId === W.c?.id : !W.c && m.projectId === W.p.id) {
      l.push({ id: m.id, ic: m.error ? 'warn' : 'clock', full: !m.hidden && m.prompt, text: !m.unconfirmed && m.prompt || 'Message',
        status: m.unconfirmed ? 'Delivery not confirmed' : m.error || 'Waiting on aqeelOS', note: m.hidden && 'Part of this is hidden',
        acts: waitingActions(m), run: (n, b) => n === 'details' ? fullText(m.prompt) : n === 'show' || (n === 'copy' && m.unconfirmed) ? waitingText(m, n, b, true) : n === 'review' ? fullText(m.prompt, m) :
          n === 'copy' ? copy(A, m.prompt, 'Copied') : cancelWait(m) });
    }
    const f = ctx(); if (f && f.pct >= 75 && !running() && !off() && ['claude', 'codex'].includes(f.p)) l.push({ ic: 'info', text: `This chat is ${Math.min(100, f.pct)}% full`, acts: [['go', 'Make It Shorter']], run: () => compact(f.p) });
    return l;
  };
  const stopping = () => live().some(stoppingRun);
  const canSteer = () => { const run = live()[0]; return verified && run?.view.provider === 'aqeelos' && run.view.canSteer && !stoppingRun(run); };
  const nx = NEXT[W.c?.id || 'new']; if (nx) { kind = nx.kind || ''; ideasOpen = !!kind; if (nx.agent && A.ids[nx.agent]) store.set('aq3-cn-agents:' + scope(''), [nx.agent]); if (!W.c) delete NEXT.new; }
  comp = codeComposer(A, { destination, offlineReady: () => d?.sendVersion === 1 || W.pc.sendVersion === 1, started: o.started, canSteer, stopping, onRow: () => { if (comp && !gone) drawRun(); },
    visible: id => msgs().some(m => m.sendId === id), current: () => live()[0]?.view, steerMode: () => turnMode(msgs(), live()[0]?.view),
    w: () => W, activity: () => { if (!gone) { if (running()) drawRun(); panel.activity?.(); } }, locked, running, waits, managed: () => live().some(x => x.view.provider === 'aqeelos'), last: lastA, bars, outgoing: box, send: later, stop: () => stop(), sent: () => msgs().filter(m => m.role === 'user').map(m => m.text),
    ph: () => (!navigator.onLine ? 'Draft a message' : off() ? 'Draft a message' : running() ? 'Tell Code more' : fresh ? (kind ? (A.phone() ? 'Say what it should be' : kindOf(kind).ph) : A.phone() ? 'Describe a task' : 'Describe a task or @mention a file') : 'Ask for a change'),
    typed: t => { if (!fresh || kind) return; const h = kindHint(t)?.id || ''; if (h !== hinted) { hinted = h; drawKinds(); } },
    cmd: n => cmd(n),
  });
  (host.querySelector('[data-dock]') || host.querySelector('.cx-dock')).append(comp.el);

  // ---------- a new chat ----------
  const drawKinds = () => {
    const k = host.querySelector('.cn-kinds'); if (!k) return;
    host.querySelector('.cn-start h2').textContent = 'What should we change?';
    const toggle = host.querySelector('[data-ideas]');
    toggle.setAttribute('aria-expanded', String(ideasOpen));
    toggle.querySelector('span').textContent = !ideasOpen && kind ? kindOf(kind).name : 'Ideas';
    k.hidden = !ideasOpen;
    if (!ideasOpen) { host.querySelector('.cn-ideas').innerHTML = ''; return; }
    k.innerHTML = KINDS.map(x => `<button class="cn-kind${x.id === hinted && !kind ? ' hint' : ''}" type="button" data-kind="${x.id}" aria-pressed="${x.id === kind}" title="${esc(x.line)}">${icon(x.ic)}<span>${esc(x.name)}</span></button>`).join('');
    host.querySelector('.cn-ideas').innerHTML = kind ? kindOf(kind).ideas.map(([n], i) => `<button class="cn-idea" type="button" data-idea="${i}">${icon('right')}<span>${esc(n)}</span></button>`).join('') : '';
  };
  // ---------- messages ----------
  const act = (ic, label, a, i) => ib(ic, label, '', `data-a="${a}" data-i="${i}"`);
  const pics = m => { const l = (m.attachments || []).filter(a => /\.(png|jpg|webp|gif)$/.test(a.id || '')); return l.length ? `<div class="cx-pics cn-pics">${l.map(a => `<button type="button" class="cx-pic" data-up="${esc(a.id)}" data-name="${esc(a.name)}" aria-label="${esc(a.name + fileSize(a.size))}" title="${esc(a.name + fileSize(a.size))}">${blobs.get(a.id)?.url ? `<img src="${blobs.get(a.id).url}" alt="${esc(a.name)}">` : icon('image')}</button>`).join('')}</div>` : ''; };
  const docs = m => (m.attachments || []).filter(a => !/\.(png|jpg|webp|gif)$/.test(a.id || '')).map(a => `<span class="cn-chip">${icon('doc')}<span>${esc(a.name + fileSize(a.size))}</span></span>`).join('');
  const userHtml = (m, i) => `<div class="cx-u" data-u="${m.i ?? i}">${m.by && m.byName && m.by !== W.p.team?.me ? `<small class="cn-by">${esc(m.byName)}</small>` : ''}<div class="cx-bub">${pics(m)}<p>${esc(m.text)}</p>${docs(m)}</div>${m.steered ? '<div class="cx-steer"><span>Said while Code worked</span></div>' : ''}${m.tmp || running() || off() || m.steered ? '' : `<div class="${A.phone() ? 'cx-acts' : 'cx-uact'}">${act('copy', 'Copy your message', 'ucopy', i)}${act('undo', 'Go back to before this message', 'back', i)}</div>`}</div>`;
  const whoLine = (agent, t, more = '', title = '') => `<div class="cx-who"${title ? ` title="${esc(title)}"` : ''}><b>${esc(whoName(A, agent))}</b>${more ? `<span class="cn-dim">${esc(more)}</span>` : ''}<span class="num">${esc(t)}</span></div>`;
  const TEAM = { plan: 'made the plan', build: 'built it', review: 'checked it' }, DOES = { plan: 'plans it', build: 'builds it', review: 'checks it' };
  const mName = m => { const x = find(comp.models(), { provider: m.provider, model: m.model === 'default' ? '' : m.model }); return modelName(x?.name || String(m.usage?.model || m.model || '').split('::').pop() || { claude: 'Claude', codex: 'GPT', gemini: 'Gemini' }[m.provider]); };
  const usage = m => { const k = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n || 0)), cost = /\$([\d.]+)/.exec(m.billing || '')?.[1], u = m.usage; return [mName(m) + (m.effort ? ', ' + (EFFORT[m.effort] || m.effort).toLowerCase() : ''), u && `${k((u.input || 0) + (u.cached || 0))} tokens read, ${k((u.output || 0) + (u.reasoning || 0))} written`, cost >= .005 && `about $${cost}`, m.account && `${m.switched ? 'changed to the account' : 'account'} ${m.account}`].filter(Boolean); };
  const artRow = (s, t) => `<button type="button" class="cn-file cn-made" data-a="art" data-s="${esc(s)}">${icon('slides')}<span>${esc(titles?.[s] || t || cut(s.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()), 80))}</span><small class="cn-dim">Open</small></button>`;
  // a page Code opened that is not in view here: on a phone, or because the panel is in use
  const openedRow = e => `<button type="button" class="cn-file cn-made" data-a="page">${icon('globe')}<span>${esc(cut(e.title || e.url, 80))}</span><small class="cn-dim">Show</small></button>`;
  // what Code just opened goes to the panel; what was opened before this page looked never moves it
  const made = (e, now) => {
    if (e.type === 'output') { if (titles) titles[e.slug] = e.title; if (now) panel.made({ kind: 'art', slug: e.slug, title: e.title, chatId: W.c?.id }); }
    if (e.type === 'page') { const x = { kind: 'page', url: e.url, title: e.title, chatId: e.chatId }; opened = now && panel.made(x) ? null : x; }
  };
  const sources = (m, i) => { if (!m.sources?.length) return ''; const on = open.has('s' + (m?.i ?? i)); return `${didBtn(`Read ${plural(m.sources.length, 'page')}`, on).replace('data-a="did"', `data-a="src" data-i="${i}"`)}${on ? `<div class="cn-list2 card">${m.sources.map(s => { const u = s.url || s; let h = ''; try { h = new URL(u).hostname.replace(/^www\./, ''); } catch (e) { h = u; } return `<a class="cn-r" href="${esc(/^https?:/.test(u) ? u : '#')}" target="_blank" rel="noopener noreferrer"><span class="cn-tile">${icon('globe')}</span><span class="two"><span>${esc(s.title || h)}</span><small>${esc(h)}</small></span>${icon('external')}</a>`; }).join('')}</div>` : ''}`; };
  const kept = m => m.steps?.length ? m.steps : (m.commands || []).map(c => ({ t: 'command', command: c.command, out: c.output, s: c.status, code: c.exitCode }));
  const stepsHtml = (l, k) => `<div class="cx-steps">${l.map((x, n) => { const s = stepOf(x), key = k + ':' + (x.key ?? n); return stepRow({ ...s, key, open: open.has(key) }).replace('class="cx-step-h"', `class="cx-step-h" data-a="step"${s.files ? ` data-f="${esc(s.files[0] || '')}"` : ''}`); }).join('')}</div>`;
  const compareHtml = (m, i) => { const c = m.compare; return `<div class="cx-a">${whoAv(A, '')}<div class="cx-ab">${whoLine('', clock(m.time))}<p class="cn-cl">${plural(c.variants.length, 'model')} worked side by side</p><div class="cn-cmp">${c.variants.map(v => `<div><div class="h">${modelLogo({ id: v.model, harness: v.provider, name: mName(v) }, 20)}<span>${esc(mName(v))}</span><span class="cn-dim">${v.state === 'complete' ? plural(v.files.length, 'file') : 'Stopped'}</span></div><div class="cx-md md t">${reply(v.text || 'It gave no answer')}</div><div class="f">${c.chosen ? (c.chosen === v.key ? `<span class="tag pos">${icon('check')}Kept</span>` : '') : off() || !v.files.length ? '' : btn('Keep This One', { attrs: `data-a="keep" data-i="${i}" data-k="${v.key}"` })}</div></div>`).join('')}</div></div></div>`; };
  const errHtml = (m, i, last) => `<div class="cx-a">${whoAv(A, m.agent)}<div class="cx-ab">${whoLine(m.agent, clock(m.time))}${m.steps?.length ? didBtn(sum(m.steps), open.has('m' + (m?.i ?? i))).replace('>', ` data-i="${i}">`) + (open.has('m' + (m?.i ?? i)) ? stepsHtml(m.steps, 'm' + (m?.i ?? i)) : '') : ''}<div class="cn-errc"><span class="icbox" data-tone="neg">${icon('warn')}</span><span class="two"><span>Code could not finish this</span><small>${esc(alone(m.text))}</small></span>${last && !off() && !running() ? btn('Try again', { attrs: `data-a="retry" data-i="${i}"` }) : ''}</div></div></div>`;
  // another program changed files of this project since Code last worked on it
  const names = l => l.length < 4 ? l.map(base).join(', ').replace(/, ([^,]*)$/, ' and $1') : `${l.slice(0, 2).map(base).join(', ')} and ${l.length - 2} more`;
  const otherHtml = o => `<div class="cn-errc cn-other"><span class="icbox">${icon('doc')}</span><span class="two"><span>${plural(o.files.length, 'file')} changed outside Code</span><small>${esc(names(o.files))}, ${when(o.at)}</small></span>${btn('See Them', { attrs: 'data-a="other"' })}</div>`;
  const look = () => { if (!W.c || off() || running() || document.hidden || Date.now() - otherAt < 15000) return; otherAt = Date.now(); api('/outside?projectId=' + W.p.id).then(o => { if (gone) return; const had = other?.files.join(); other = o.files?.length ? o : null; if (had !== other?.files.join()) paint(); }).catch(() => {}); };
  const aiHtml = (m, i, last) => {
    if (m.compare) return compareHtml(m, i);
    if (m.role === 'error') return errHtml(m, i, last);
    const l = kept(m), k = 'm' + (m.i ?? i), isOpen = open.has(k), n = l.length;
    const did = n || m.took > 1500 ? didBtn((m.took ? `Worked for ${took(m.took)}` : sum(l)) + (n && m.took ? `, ${plural(n, 'step')}` : ''), isOpen).replace('>', ` data-i="${i}"${n ? '' : ' disabled'}>`) : '';
    const plan = m.mode === 'plan' && !m.team && last && !running() && listy(m.text), ps = plan ? planSteps(m.text) : 0;
    const body = plan ? `<div class="cn-plan"><h4>${ps ? `Plan, ${plural(ps, 'step')}` : 'The plan'}</h4><div class="cx-md md">${reply(m.text)}</div>${off() ? '' : `<div class="f">${btn('Build This Plan', { kind: 'dark', attrs: 'data-a="build"' })}${btn('Change It', { attrs: 'data-a="replan"' })}</div>`}</div>` : m.text && !(m.state === 'stopped' && m.text === 'Stopped.') ? `<div class="cx-md md">${reply(m.text)}</div>` : '';
    const nx = m.next && last && !running() ? `${m.next.recap && !String(m.text).includes(m.next.recap) ? `<p class="cn-recap">${esc(m.next.recap)}</p>` : ''}${m.next.actions?.length ? `<div class="cn-next">${m.next.actions.map((a, j) => btn(a.label, { attrs: `data-a="next" data-i="${i}" data-j="${j}" title="${esc(a.message)}"` })).join('')}</div>` : ''}` : '';
    return `<div class="cx-a" data-ai="${m.i ?? i}">${whoAv(A, m.agent)}<div class="cx-ab">${whoLine(m.agent, clock(m.time), m.team ? `${mName(m)} ${TEAM[m.team.stage] || ''}` : '', usage(m).join(', '))}${did}${isOpen && n ? stepsHtml(l, k) : ''}${body}${m.state === 'stopped' ? `<div class="cx-end stopped">${icon('x')}<span>You stopped it here</span></div>` : ''}${(m.outputs || []).map(s => artRow(s)).join('')}${m.savedTo ? `<div class="cn-file cn-made">${icon('folder')}<span>Saved in ${esc(base(m.savedTo))}</span>${W.pc.here ? sm('Open the Folder', { kind: 'ghost', attrs: 'data-a="results"' }) : ''}</div>` : ''}${m.files?.length ? filesCard(m.files, m.stat, { undo: !!m.versionId && !off() && !running(), all: open.has('f' + (m?.i ?? i)) }).replace(/data-a="/g, `data-i="${i}" data-a="`) : ''}${sources(m, i)}${nx}<div class="cx-acts">${act('copy', 'Copy', 'copy', i)}${off() || running() ? '' : act('refresh', 'Try again', 'retry', i) + act('forward', 'Fork from here', 'fork', i)}${act('more', 'More', 'more', i)}</div></div></div>`;
  };
  const noteHtml = m => `<div class="cx-line cn-note1">${icon('note')}<span>${esc(alone(m.text))}</span>${m.link?.chatId ? `<a class="btn btn-ghost btn-sm" href="${link(A, m.link.projectId || W.p.id, m.link.chatId)}"><span>Open It</span></a>` : ''}</div>`;

  // ---------- the work that is going on now ----------
  const reviewed = new Map(), retries = new Map(), sending = new Set(), closed = new Set();
  const pending = () => decisions(d?.questions, live());
  const hiddenNote = (e, run) => `<div class="cn-hidden">Part of this is hidden${sm('Show', { kind: 'ghost', attrs: `data-a="exact" data-r="${esc(run.id)}" data-k="${esc(e.key)}"` })}</div>`;
  const approval = (e, run) => {
    const who = whoName(A, run.view?.agent), key = decisionKey(run.id, e.key);
    if (!unresolved(e)) {
      const ok = e.status === 'approved', label = ok ? 'Approved' : approvalReason(e.reason) || (e.status === 'expired' ? 'Approval timed out' : e.status === 'denied' ? 'Denied' : 'Cancelled');
      return `<div class="cx-line">${icon(ok ? 'check' : 'x', ok ? 'pos' : 'neg')}<span>${label} · ${esc(cut(e.detail || e.title, 90))}</span></div>`;
    }
    const t = e.kind === 'command' ? `${who} wants to run a command` : e.kind === 'file' ? `${who} wants to change a file` : e.title, L = e.labels || {};
    const old = e.kind === 'file' && run.view?.provider === 'aqeelos' && !e.reviewed;
    const again = retries.get(key) || (e.reason === 'check_failed' && e.decision), retry = again || e.status === 'failed' && e.decision, blocked = e.status === 'sending' || sending.has(key);
    const action = (label, decision, kind) => btn(label, { kind, attrs: `${blocked || (decision !== 'decline' && (e.more || e.hidden) && !reviewed.has(key)) ? 'disabled ' : ''}data-a="yes" data-d="${decision}" data-r="${esc(run.id)}" data-k="${esc(e.key)}"` });
    const more = e.hidden ? hiddenNote(e, run) : e.more ? sm('Show full text', { kind: 'ghost', attrs: `data-a="full-change" data-r="${esc(run.id)}" data-k="${esc(e.key)}"` }) : '';
    const note = blocked ? 'Sending…' : again || e.reason === 'check_failed' ? approvalReason('check_failed') : retry ? e.error : old ? 'Update Code on the project computer to review the change before approving.' : e.kind === 'command' ? 'Commands can change files outside Versions.' : '';
    return `<div class="cx-appr" data-ev="${e.key}"><div class="cx-appr-h"><span class="icbox" data-tone="cau">${icon('key')}</span><span class="two"><span>${esc(t)}</span><small>${esc(W.p.name)}${e.expires ? ' · Expires at ' + clock(e.expires) : ''}</small></span></div><pre class="cx-log">${esc(e.detail || '')}</pre>${more}${note ? `<p>${esc(note)}</p>` : ''}<div class="cx-appr-a">${retry ? action(again ? 'Try again' : e.decision === 'decline' ? 'Retry denial' : 'Retry approval', again || e.decision, 'dark') : `${old ? '' : action(L.accept || 'Approve Once', 'accept', 'dark')}${L.acceptForSession && !e.once && !old ? action(L.acceptForSession, 'acceptForSession', '') : ''}${action(L.decline || 'Deny', 'decline', 'ghost')}`}</div></div>`;
  };
  // A revealed question and a password field never enter storage.
  const answers = new Map();
  const answerDraft = (id, key, qid) => {
    const k = JSON.stringify([...JSON.parse(scope(W.c.id)), id, String(key), qid]);
    if (!answers.has(k)) answers.set(k, draftCopies(k, null, 'answer'));
    return answers.get(k);
  };
  function recordAnswer(e, picked) {
    if (!picked) writtenAnswer(e);
    const input = e.target, box = input.closest('[data-q]');
    if (!authorized() || !box || !input.matches('[data-other][type=text]')) return;
    const id = input.closest('[data-qid]').dataset.qid, { r, q } = box.dataset;
    const card = pending().get(decisionKey(r, q))?.e;
    if (!card || card.hidden || !card.questions?.some(x => x.id === id && !x.secret)) return;
    const answer = picked ? { text: input.value, picked } : input.value || null;
    if (!answerDraft(r, q, id).write(answer)) A.toast('Copy your answer before leaving. Could not save it here.');
  }
  const otherAnswers = (id, key, q) => !q.secret && answerDraft(id, key, q.id).others().length ? sm('Other drafts', { kind: 'ghost', attrs: 'data-a="drafts"' }) : '';
  const question = (e, run, privateView = false) => {
    if (e.status !== 'pending') return `<div class="cx-line">${icon(e.status === 'answered' ? 'check' : 'x', e.status === 'answered' ? 'pos' : '')}<span>${e.status === 'answered' ? esc((e.questions || []).map(q => `${cut(q.question, 80)} ${q.secret ? 'You answered' : (e.answers?.[q.id] || []).join(', ') || 'No answer'}`).join(' / ')) : 'The question was taken back'}</span></div>`;
    const card = `<div class="cn-plan" data-q="${esc(e.key)}" data-r="${esc(run.id)}">`;
    if (e.hidden) return card + `<h4>${esc(e.questions[0].question)}</h4>${hiddenNote(e, run)}</div>`;
    const saved = e.savedAnswers?.answer?.length ? `<p class="cn-saved">Saved answer · ${esc(e.savedAnswers.answer.join(', '))}</p>` : '';
    if (e.changed) return card + `<h4>${esc(e.questions[0].question)}</h4>${saved}<p>The chat changed. This question is out of date.</p><div class="f">${btn('Dismiss', { attrs: 'data-a="dismiss"' })}</div></div>`;
    if (saved) return card + `<h4>${esc(e.questions[0].question)}</h4>${saved}<p data-next-answer hidden>Your answer will be the next message.</p><div class="f">${btn('Send saved answer', { kind: 'dark', attrs: 'data-a="resend"' })}${btn('Change', { kind: 'ghost', attrs: 'data-a="change-answer"' })}</div></div>`;
    return card + (e.questions || []).map((q, n) => {
      const value = q.secret || privateView ? '' : answerDraft(run.id, e.key, q.id).read() || '';
      const text = value.text ?? value, options = q.options || [], custom = q.other && options.length && !q.multi;
      const option = (x, own = false) => radio(`q${n}`, x.label, own ? 'Your answer' : x.label, x.description, own ? !value.picked && !!text : value.picked === x.label)
        .replace('data-radio=', `data-a="opt"${q.multi ? ' data-multi' : own ? ' data-written' : ''} data-radio=`);
      const choices = options.length ? `<div class="cn-opts" role="${q.multi ? 'group' : 'radiogroup'}">${options.map(x => option(x)).join('')}${custom ? option({ label: '' }, true) : ''}</div>` : '';
      const field = q.other || !options.length ? `<div class="cn-opts"><input class="input" type="${q.secret ? 'password' : 'text'}" autocomplete="off" data-other value="${esc(text)}" placeholder="Your answer" aria-label="${esc(q.question)}">${privateView ? '' : otherAnswers(run.id, e.key, q)}</div>` : '';
      return `<div data-qid="${esc(q.id)}"><h4>${esc(q.question)}</h4>${choices}${field}</div>`;
    }).join('') + `<p data-next-answer hidden>Your answer will be the next message.</p><div class="f">${btn('Answer', { kind: 'dark', attrs: 'data-a="answer"' })}${btn('You Decide', { kind: 'ghost', attrs: 'data-a="decide"' })}</div></div>`;
  };
  const liveHtml = run => {
    const v = run.view, ev = [...run.events.values()], parts = []; let g = [];
    const flush = end => { if (!g.length) return; const k = 'r' + run.id + ':' + g[0].key, l = g; g = []; if (!end || open.has(k)) { const isOpen = open.has(k); parts.push(`${didBtn(sum(l), isOpen).replace('>', ` data-k="${k}">`)}${isOpen ? stepsHtml(l, k) : ''}`); return; }
      const cutAt = Math.max(0, l.length - 4), before = l.slice(0, cutAt); parts.push(`${before.length ? didBtn(sum(before), false).replace('>', ` data-k="${k}">`) : ''}${stepsHtml(l.slice(cutAt), k)}`); };
    const live2 = ev.filter(e => !unresolved(e) && !['plan', 'next'].includes(e.type)), lastStep = live2.length && STEPS.has(live2[live2.length - 1].type);
    for (const e of live2) {
      if (STEPS.has(e.type)) { if (e.type !== 'thinking' || e.text || e.took > 900) g.push(e); continue; } flush(false);
      if (e.type === 'message' && e.text) parts.push(`<div class="cx-md md">${reply(e.text)}</div>`);
      else if (e.type === 'approval') parts.push(approval(e, run)); else if (e.type === 'question') parts.push(question(e, run));
      else if (e.type === 'error') parts.push(`<div class="cn-errc"><span class="icbox" data-tone="neg">${icon('warn')}</span><span class="two"><span>${esc(alone(e.text))}</span></span></div>`);
      else if (e.type === 'steer' && !msgs().some(m => e.sendId && m.sendId === e.sendId)) {
        const state = e.state === 'sent' ? 'Sent' : e.state === 'next' || e.queued ? 'Waits' : 'Taken';
        parts.push(`<div class="cx-u"><div class="cx-bub"><p>${esc(e.text)}</p></div><div class="cx-steer"><span>${state}${e.reason ? ' · ' + esc(e.reason) : ''}</span>${e.state === 'sent' && e.sendId && !stopping() ? sm('Stop and send', { attrs: `data-a="then" data-r="${esc(run.id)}" data-k="${esc(e.sendId)}"` }) : ''}</div></div>`);
      }
      else if (e.type === 'output') parts.push(artRow(e.slug, e.title)); else if (e.type === 'chapter') parts.push(`<div class="cn-divd">${esc(e.title)}, ${clock(e.time)}</div>`);
    }
    flush(lastStep && !run.done);
    return parts;
  };
  // what it does right now, in a few words (an answer can take seconds with nothing new to show)
  const now = run => {
    const v = run.view, ev = [...run.events.values()]; if (stoppingRun(run)) return 'Stopping'; if (v.state === 'waiting') return waitLabel([...run.events.values()].find(e => e.status === 'pending' && ['approval', 'question'].includes(e.type))?.type || W.c?.waitReason);
    const e = [...ev].reverse().find(x => ['command', 'file', 'tool'].includes(x.type) && x.status === 'running'); if (e) { const s = stepOf(e); return cut(s.name + (s.sub && e.type !== 'command' ? ' ' + s.sub : ''), 70); }
    const l = ev[ev.length - 1]; if (!l) return 'Starting'; if (Date.now() - (l.time || Date.now()) > 8000) return 'Waiting'; return l.type === 'thinking' ? 'Thinking' : l.type === 'message' && !l.final ? 'Writing' : 'Working';
  };
  const planOf = run => [...run.events.values()].filter(e => e.type === 'plan' && e.items?.length).pop();
  const step = () => { const run = live()[0]; if (!run) return ''; if (run.view.state === 'waiting') return waitLabel([...run.events.values()].find(e => e.status === 'pending' && ['approval', 'question'].includes(e.type))?.type || W.c?.waitReason); const p = stopping() ? null : planOf(run), n = p ? Math.min(p.items.length, p.items.filter(i => i.status === 'completed').length + 1) : 0, cur = p?.items.find(i => i.status === 'inProgress'); return p ? `${cut(cur?.text || now(run), 60)}, step ${n} of ${p.items.length}` : now(run); };
  let barShown = '';
  const drawRun = () => {
    if (!runbar) return; const run = live()[0], show = !!run; runbar.hidden = !show; if (!show) { barShown = ''; if (runbar.contains(document.activeElement)) comp.focus(); return; }
    const p = stopping() ? null : planOf(run), n = p ? Math.min(p.items.length, p.items.filter(i => i.status === 'completed').length + 1) : 0, cur = p?.items.find(i => i.status === 'inProgress'), isOpen = p && open.has('bar'), many = live().length;
    const v = run.view, name = nextChoice(v, comp.choice().m) && mName({ ...v, model: v.actualModel || v.engine?.model || v.model });
    const status = p ? n + '/' + p.items.length + ' · ' + cut(cur?.text || now(run), 70) : now(run);
    const { label, detail, indicator, stop: stopBtn } = runHeading(stopping(), waits(), many, status, comp.el.querySelector('[data-c=stop]'));
    const h = `<div class="cx-rb" data-state="work"><div class="cx-rb-h"><span class="cx-rb-i">${indicator}</span><span class="two"><span>${esc(name && many === 1 ? label + ' · ' + name : label)}</span><small>${esc(detail)}</small></span><span class="cx-rb-r"><span class="num" data-t0="${run.view.startedAt || run.t0}"></span>${p ? ib(isOpen ? 'down' : 'up', isOpen ? 'Close the checklist' : 'Open the checklist', 'cx-rb-x', 'data-a="list"') : ''}${stopBtn}</span></div>${isOpen ? `<div class="cx-rb-b"><p>Code’s checklist</p><ul>${p.items.map(i => `<li data-s="${i.status === 'inProgress' ? 'in_progress' : i.status}">${i.status === 'completed' ? icon('check', 'pos') : i.status === 'inProgress' ? ring(14) : '<span class="cx-todo-o"></span>'}<span>${esc(i.text)}</span></li>`).join('')}</ul></div>` : ''}</div>`;
    if (h !== barShown) {
      const focused = runbar.contains(document.activeElement) && document.activeElement.dataset.a;
      runbar.innerHTML = barShown = h;
      if (focused) (runbar.querySelector(`[data-a="${focused}"]:enabled`) || comp).focus();
    } tickTimes();
  };
  const tickTimes = () => {
    if (verified) for (const [key, { e }] of pending()) {
      const note = els.get('decision' + key)?.el.querySelector('[data-next-answer]');
      if (note) note.hidden = !e.next && !(e.expires && e.expires <= Date.now());
    }
    host.querySelectorAll('[data-t0]').forEach(n => { n.textContent = took(Math.max(0, Date.now() - +n.dataset.t0)); }); host.querySelectorAll('[data-asked]').forEach(n => { const ms = Date.now() - +n.dataset.asked; n.textContent = ms < 5000 ? 'Asked just now' : `Asked ${dur(ms)} ago`; }); };

  // ---------- painting: a part is drawn again only when its words changed, so an open step, a typed answer and a selection stay ----------
  // Paint the last screen first. Leave explicit search and paging targets in the DOM.
  let count = 24, expanding = false;
  const expand = () => {
    if (!authorized() || !thread.isConnected || count === Infinity) return;
    const top = thread.scrollTop, height = thread.scrollHeight;
    count = Infinity; paint();
    if (height - top - thread.clientHeight >= 140) thread.scrollTop = top + thread.scrollHeight - height;
  };
  const paint = () => {
    if (!authorized() || !host.isConnected) return;
    reconcile(); comp.el.hidden = locked(); comp.draw();
    if (fresh) { drawKinds(); panel.activity?.(); return; }
    if (offEl) {
      offEl.hidden = !(d?.copy || off() || (err && d));
      if (!offEl.hidden) {
        const state = d?.missing ? 'Not synced yet' : d?.copy ? 'Offline' + (d.syncedAt ? ' · saved ' + when(d.syncedAt) : '') : 'Connection lost';
        offEl.innerHTML = icon('laptop') + '<span>' + esc(state) + '</span>' + sm('Retry', { attrs: 'data-a="reload"' });
      }
    }
    const items = [], l = msgs(), at = l.length - 1;
    if (!d) items.push(['wait', err ? `<div class="cn-mid"><span class="icbox" data-tone="neg">${icon('warn')}</span><b>Couldn’t open chat</b><small>${esc(alone(err.message))}</small><div class="cn-row">${btn('Try again', { attrs: 'data-a="reload"' })}</div></div>` : `<div class="cn-mid" role="status">${preMark(32)}<b>Opening chat</b></div>`]);
    else if (!d.missing && !l.length && !runs.size) items.push(['none', mid('chat', W.c?.temporary ? 'Temporary chat' : 'No messages yet', W.c?.temporary ? 'Deleted when you switch chats. No synced copy.' : NEXT[W.c?.id]?.parent ? 'The original chat stays active.' : '')]);
    const start = Math.max(0, l.length - count);
    if (start && !expanding) {
      expanding = true;
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(expand, 35)));
    }
    if (!start && !d?.copy && d?.from > 0) items.push(['more', `<div class="cx-earlier">${btn('Show Earlier', { cls: 'btn-sm', attrs: 'data-a="earlier"' })}</div>`]);
    for (let i = start; i < l.length; i++) { const m = l[i], n = m.i ?? i; if (m.role !== 'user') for (const c of m.chapters || []) items.push([`c${n}:${c}`, `<div class="cn-divd" data-chapter="${esc(c)}">${esc(c)}, ${clock(m.time)}</div>`]); items.push(['m' + n, m.role === 'user' ? userHtml(m, i) : m.role === 'note' ? noteHtml(m) : aiHtml(m, i, i === at && !hasNewer(d))]); }
    if (hasNewer(d)) items.push(['newer', `<div class="cx-earlier">${btn('Show Newer', { cls: 'btn-sm', attrs: 'data-a="newer"' })}</div>`]);
    const lr = [...runs.values()].filter(x => !x.kept), drafts = lr.filter(x => x.view.draft), rest = lr.filter(x => !x.view.draft);
    if (drafts.length) items.push(['drafts', `<div class="cx-a">${whoAv(A, '')}<div class="cx-ab">${whoLine('', 'Now')}<p class="cn-cl">${plural(drafts.length, 'model')} work side by side</p><div class="cn-cmp">${drafts.map(x => `<div><div class="h">${modelLogo({ id: x.view.model, harness: x.view.provider, name: mName(x.view) }, 20)}<span>${esc(mName(x.view))}</span>${x.done ? icon('check', 'pos') : ring(14)}</div><div class="t">${liveHtml(x).slice(-3).join('')}</div></div>`).join('')}</div></div></div>`]);
    for (const x of rest) { if (![...x.events.values()].some(e => !unresolved(e) && !['plan', 'next'].includes(e.type))) continue; items.push(['w' + x.id, `<div class="cx-a cn-live">${whoAv(A, x.view.agent)}<div class="cx-ab" data-run="${x.id}">${whoLine(x.view.agent, 'Now', x.view.team ? `${mName(x.view)} ${DOES[x.view.team.stage] || ''}` : '')}</div></div>`]); }
    if (verified && !off()) for (const [key, { e, run }] of pending()) {
      if (!closed.has(key)) items.push(['decision' + key, e.type === 'approval' ? approval(e, run) : question(e, run)]);
    }
    // the last message has no answer and nothing works on it: the computer or Code was restarted in between
    const z = l[at]; if (verified && !hasNewer(d) && z?.role === 'user' && !z.tmp && !z.steered && !runs.size && !W.c?.busy && !off() && Date.now() - z.time > 20000 && !(W.pc.waiting || []).some(m => m.chatId === W.c?.id)) items.push(['cut', errHtml({ role: 'error', time: z.time, text: 'The computer or Code was restarted before the answer came' }, at, true)]);
    if (opened && !off()) items.push(['opened', `<div class="cn-opened">${openedRow(opened)}</div>`]);
    if (other && d && !running() && !off()) items.push(['other', otherHtml(other)]);
    const end = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 140;
    const active = document.activeElement, parent = tin.contains(active) && active.closest('.cn-it');
    const stepId = parent && active.closest('[data-step]')?.dataset.step;
    patch(tin, items, els);
    for (const x of rest) { const box = tin.querySelector(`[data-run="${x.id}"]`); if (box) patch(box, liveHtml(x).map((h, n) => ['p' + n, h]), x.els, 1); }
    if (stick || end) { thread.scrollTop = thread.scrollHeight; if (d) stick = false; }
    if (parent && document.activeElement === document.body) {
      const button = parent.isConnected && [...parent.querySelectorAll('button:enabled')].find(b =>
        b.dataset.a && b.dataset.a === active.dataset.a && b.dataset.d === active.dataset.d &&
        b.dataset.k === active.dataset.k && b.closest('[data-step]')?.dataset.step === stepId);
      if (button) button.focus({ preventScroll: true }); else focusDecision();
    }
    checkEdit?.(); drawRun(); tickTimes(); pictures(); panel.activity?.();
  };
  // keyed drawing: [key, html] in order; `skip` children at the front are left alone
  function patch(box, items, map, skip = 0) {
    const keys = new Set(items.map(x => x[0])); for (const [k, n] of map) if (!keys.has(k)) { n.el.remove(); map.delete(k); }
    items.forEach(([k, h], i) => {
      let n = map.get(k); if (!n) { n = { el: document.createElement('div'), html: null }; n.el.className = 'cn-it'; map.set(k, n); }
      if (n.html !== h) { const a = document.activeElement; if (!(n.el.contains(a) && a.matches('input') && a.value)) { n.el.innerHTML = h; n.html = h; } }
      if (box.children[i + skip] !== n.el) box.insertBefore(n.el, box.children[i + skip] || null);
    });
  }
  // pictures sent with a message are read from the computer once and kept while the chat is open
  const pictures = () => { if (!verified || off()) return; tin.querySelectorAll('[data-up]').forEach(async b => { const id = b.dataset.up; if (!/^[0-9a-f-]{36}\.(png|jpg|webp|gif)$/.test(id) || blobs.has(id)) return; blobs.set(id, {}); try { const u = await C.blob(W.pc, '/upload?id=' + id); if (!authorized() || !blobs.has(id)) return URL.revokeObjectURL(u); blobs.get(id).url = u; paint(); } catch (e) { /* the picture is not on the computer any more: its icon stays */ } }); };

  // ---------- reading and following ----------
  function forgetAccess(e) {
    reveal?.end(); seq++; clearTimeout(retryTimer); verified = false; reading = false;
    d = null; err = e; titles = other = null; MEM.delete(scope(W.c?.id)); runs.clear();
    for (const b of blobs.values()) if (b.url) URL.revokeObjectURL(b.url);
    blobs.clear(); panel.close(true); paint();
  }
  async function around(index) {
    if (!Number.isInteger(index) || index < 0 || !authorized()) return;
    count = Infinity;
    if (!await load(index) || !authorized() || !includesMessage(d, index)) return;
    const box = els.get('m' + index)?.el, row = box?.querySelector('[data-u],[data-ai]') || box;
    if (!row) return;
    stick = low = false;
    row.tabIndex = -1; row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'center' });
    row.classList.add('message-found'); setTimeout(() => row.classList.remove('message-found'), 4000);
  }
  function restoreAfter() {
    if (verified && authorized() && !checkEdit && W.c && Array.isArray(d?.after) && recoverAfter(scope(W.c.id), d.after)) {
      comp.refreshDrafts(); A.toast('The message started before you saved this. See Other drafts.');
    }
  }
  async function load(index = anchor) {
    if (!W.c || !authorized()) return;
    clearTimeout(retryTimer); reading = true;
    const n = ++seq, id = W.c.id, mark = W.c.mark;
    const current = () => authorized() && n === seq;
    const interim = x => {
      if (!current()) return; verified = false; err = null; d = x; paint();
    };
    try {
      const legacy = index != null && verified && d?.to == null;
      const first = n === 1 && index == null && opening.get(W.c);
      opening.delete(W.c);
      const use = first && first.viewer === session && first.pc === W.pc && Date.now() - first.at < 1000;
      if (use) first.preview = interim;
      const x = await (use ? first.result : C.chat(W.pc, W.p.id, id, legacy ? 4000 : 400, index == null ? interim : null, index));
      if (!current()) return;
      if (index != null && !includesMessage(x, index)) {
        A.toast(x.copy ? 'Connect the project computer to open this message.' : x.to == null ? 'Update Code on the project computer to open older messages.' : 'This message is no longer here.');
        return false;
      }
      if (x.copy || x.missing) { interim(x); return true; }
      anchor = hasNewer(x) ? index : null;
      if (!hasNewer(d)) latest = lastA();
      const tmp = msgs().filter(m => m.tmp && !(x.messages || []).some(k => k.role === 'user' && (k.sendId ? k.sendId === m.sendId : k.text === m.text && k.time >= m.time - 60000)));
      d = { ...x, messages: [...(x.messages || []), ...tmp] }; err = null; verified = true; if (!hasNewer(d)) remember(scope(id), d); seen = mark ?? null; restoreAfter();
      for (const v of x.runs || []) follow(v); for (const [k, run] of runs) if (run.done) runs.delete(k);
      if (msgs().some(m => m.outputs?.length) && !titles && W.pc.on) { titles = {}; api('/outputs?projectId=' + W.p.id).then(y => { if (!current()) return; for (const a of y.outputs || []) titles[a.slug] = a.title; paint(); }).catch(() => {}); }
      if (W.c.unread && W.pc.on && W.c.mark === mark && document.visibilityState === 'visible') api('/chat/seen', { projectId: W.p.id, chatId: id }).then(() => C.refresh()).catch(() => {});
      return true;
    } catch (e) {
      if (!current()) return;
      if (denied(e) || e.status === 404) return forgetAccess(e);
      if (index != null && /no longer in the chat/i.test(e.message)) {
        anchor = null; A.toast('This message is no longer in the chat.'); return load(null);
      }
      verified = false; err = e;
    } finally {
      if (current()) {
        reading = false; paint(); if (verified) look();
        else if (!off() && navigator.onLine) retryTimer = setTimeout(() => load().then(() => later()), 15000);
      }
    }
  }
  async function follow(view) {
    if (!view?.id || runs.has(view.id)) return; const run = { id: view.id, view, events: new Map(), after: 0, t0: Date.now(), done: false, els: new Map() }; runs.set(view.id, run); stick = true; opened = null; paint();
    let bad = 0;
    while (authorized() && runs.get(run.id) === run) {
      try { const v = await api(`/agent?id=${run.id}&after=${run.after}`); if (!authorized() || runs.get(run.id) !== run) return; bad = 0;
        const pendingChanged = JSON.stringify([run.view.pending, d?.questions]) !== JSON.stringify([v.pending, v.queue?.questions ?? d?.questions]);
        if (v.queue && d) {
          const previous = d.after;
          Object.assign(d, v.queue);
          if (previous?.some(x => !d.after?.some(q => q.key === x.key))) restoreAfter();
        }
        const changed = v.state !== run.view.state || v.canSteer !== run.view.canSteer;
        const now = run.read; run.read = true; run.after = v.seq; run.view = { ...v, team: v.team || view.team, draft: v.draft || view.draft };
        for (const e of v.events || []) {
          if (e.type === 'error' && /stop did not reach/i.test(e.text)) { run.stopFailed = true; run.stopping = false; }
          if (e.type === 'steer' && e.sendId) run.events.delete(e.sendId);
          run.events.set(e.key, e); made(e, now);
        }
        if (v.events?.length || changed || pendingChanged) paint(); else { if (v.queue) reconcile(); comp.draw(); drawRun(); panel.activity?.(); }
        if (v.events?.some(e => e.type === 'file' && e.status === 'completed')) panel.changed?.();
        if (!['running', 'waiting', 'stopping'].includes(v.state)) break;
      }
      catch (e) { if (!authorized()) return; if (denied(e)) return forgetAccess(e); if (e.status === 404 || (++bad >= 5 && !stoppingRun(run))) break; await new Promise(k => setTimeout(k, 1500)); continue; }
      o.state?.(); await new Promise(k => setTimeout(k, run.view.state === 'waiting' ? 900 : W.pc.here ? 650 : 1200));
    }
    if (!authorized() || !runs.has(run.id)) return;
    run.done = true; C.touch(W.pc); await C.refresh().catch(() => {}); if (gone) return; await load(); runs.delete(run.id); paint(); o.state?.(); panel.changed?.(true);
    if (!running() && run.view.state === 'complete') await later();
  }

  // ---------- sending ----------
  async function deliver(p, valid, prepare, shared, looks = 0) {
    const { pc, p: pr } = W;
    if (pc.requiredProtocol > (pc.protocol || 0)) throw Error(updateNeeded(pc));
    const andNew = prepare && await prepare();
    if (!prepare) p.mode = limitedPermission(p.mode, comp.mode());
    const missing = p.attachments?.find(a => !a.id);
    if (missing) throw Error(`Attach ${missing.name} again.`);
    delete p.held; delete p.busy; delete p.retryModels;
    if (!box.save(p) || locked()) return false;
    if (!navigator.onLine) { p.net = true; return 'wait'; }
    if (!await verifySend(A, session) || !valid()) return false;
    if (W.c && pc.on && (!verified || !prepare || shared)) {
      const chat = await api('/chat?' + new URLSearchParams({ projectId: pr.id, chatId: W.c.id, max: 1 }));
      if (!valid()) return false;
      if (!prepare && (p.held = replayReason(p, chat))) return false;
      if (p.helperId && p.helperId !== chat.helperId || p.historyId && p.historyId !== chat.historyId) return refuse(p, changedChat);
      Object.assign(p, address(chat));
      if (shared) for (const run of chat.runs || []) follow(run);
    } else {
      const target = destination();
      if (p.historyId && target.historyId && p.historyId !== target.historyId) return refuse(p, changedChat);
      if (p.helperId && p.helperId !== target.helperId) return refuse(p, checkChat);
      Object.assign(p, address(target));
    }
    if (!prepare && pc.on) {
      const x = osModels(session, pc, p.agents?.[0] || '', true); if (x.busy) await x.busy;
      if (x.err) { p.retryModels = true; return 'wait'; }
      if (!p.provider) { const { m, effort } = comp.choice(x.list); if (m) Object.assign(p, { provider: m.provider, model: m.id, effort }); } // closed before the models were here
      if (!queuedChoice(x.list, p, A.ids)) throw Error('Choose an available model or agent.');
    }
    if (!valid() || locked()) return false;
    p.mode = limitedPermission(p.mode, comp.mode());
    if (redirect(p)) { p.how = 'queue'; delete p.expectedRun; }
    if (p.how !== 'steer' && p.expectedRun != null && p.expectedRun !== (live()[0]?.id || '')) {
      delete p.expectedRun;
      throw Error('The turn changed. Review your edit before sending.');
    }
    const run = live()[0], seen = run?.view, sent = ok => { if (ok === true && andNew && !fresh && authorized()) o.newChat(); return ok; };
    try { return sent(await start(p, pc, pr, valid, andNew)); }
    catch (e) {
      if (!valid()) return false;
      const code = e.code || e.body?.code;
      if (p.posted && (!e.status || [408,502,504].includes(e.status) || code === 'already_started')) throw e;
      if (p.posted) p.refused = true;
      if (run && turnMoved(e) && looks < 3) {
        for (let i = 0; i < 100 && valid() && runs.get(run.id) === run && (run.view === seen || run.done || stoppingRun(run)); i++) await new Promise(k => setTimeout(k, 100));
        if (!valid()) return false;
        if (run.view !== seen && followsTurn(run, p.at)) {
          if (p.how === 'steer') { p.how = 'queue'; delete p.expectedRun; }
          return sent(await deliver(p, valid, null, shared, looks + 1));
        }
      }
      if (code === 'busy') {
        if (p.room) return 'wait';
        p.busy = true; comp.readPlace(); if (W.c && authorized()) await load();
      } else if (code === 'catalog_offline') { p.retryModels = true; return 'wait'; }
      else if (code === 'helper_changed' || code === 'changed' || e.status === 409) p.held = code === 'helper_changed' ? checkChat : alone(e.message);
      else if (!fresh && denied(e) && !agentRefusal(e.message) && authorized()) forgetAccess(e);
      p.reason = alone(e.message); paint(); return false;
    }
  }
  function refuse(p, reason) { p.held = reason; return false; }
  async function start(p, pc, pr, valid, andNew) {
    const text = p.text;
    if (p.waitForRoom && !running()) {
      Object.assign(p, { waitForRoom: false, how: null, net: true, room: true });
      return 'wait';
    }
    p.follow = !pc.on || running() || !!firstRun;
    if (!pc.on) {
      if (pc.sendVersion == null) return false;
      if (p.attachments?.length) { A.toast('Files can only be sent while the computer is on', 'neg'); return false; }
      if (!p.provider) { const { m, effort } = comp.choice(osModels(session, pc, p.agents?.[0] || '').list); if (!m) throw Error('Choose an available model.'); Object.assign(p, { provider: m.provider, model: m.id, effort }); } // the same, from the last list known
      box.issue(p);
      const x = await C.wait(pc, { ...address(p), sendId: p.sendId, projectId: pr.id, chatId: W.c?.id || '', prompt: text, provider: p.provider || 'aqeelos', model: p.model || '', effort: p.effort || '', mode: p.mode, agents: p.agents, agent: p.agents?.[0] || '', kind: kind || '' });
      if (x?.cancelled || x?.error) return refuse(p, x.error || 'This message was cancelled. Review it before sending.');
      if (x?.done) await load(); paint(); return !!x?.id;
    }
    if (running() || firstRun) {
      const managed = firstRun || live().find(x => x.view.provider === 'aqeelos');
      if (managed) {
        const request = correction({ ...managed.view, canSteer: canSteer(), projectId: pr.id, chatId: W.c?.id || pendingChat?.id }, p);
        if (!request.after) {
          box.issue(p);
          const result = await api('/agent/steer', request);
          if (!result?.ok) throw Error('Correction not confirmed.');
          if (authorized() && d) {
            Object.assign(d, { after: result.after, afterPaused: result.afterPaused });
            if (![...managed.events.values()].some(e => e.sendId === p.sendId)) managed.events.set(p.sendId, { ...result, text, type: 'steer' });
            if (result.state === 'sent') managed.view.canSteer = false;
            stick = true; paint();
          }
          return true;
        }
        if (!firstRun && (!verified || d?.afterVersion !== 1)) { A.toast('Update Code on the project computer to send this after the turn.', 'neg'); return false; }
        box.issue(p);
        const x = await api('/agent/steer', request);
        if (!Array.isArray(x?.after)) throw Error('Waiting list not confirmed.');
        if (authorized() && d) { Object.assign(d, { after: x.after, afterPaused: x.afterPaused }); comp.draw(); } return true;
      }
      if (p.how !== 'steer' || p.attachments?.length) return 'wait';
      box.issue(p);
      await api('/agent/steer', { id: live()[0].id, ...address(p), sendId: p.sendId, prompt: text }); return true;
    }
    // "# a note" is kept with what Code knows about the project, nothing is sent
    if (/^#(?!#)\s*\S/.test(text) && !p.attachments?.length) return note(text.replace(/^#\s*/, ''));
    let c = W.c || (p.newChat ? { id: p.newChat } : pendingChat), k = kind || NEXT[c?.id]?.kind || '';
    if (p.multi !== 'single' && p.attachments?.length) { A.toast('A team and a comparison take no files yet. Send them to one model.', 'neg'); return false; }
    const creating = !c;
    if (!c) {
      pendingChat = c = await api('/chat', { projectId: pr.id, sendId: p.sendId, ...address(p) });
      if (!valid()) return false;
    }
    if (fresh) {
      const live = creating && !c.repeated && c.historyId && c.helperId && c.sendVersion === 1 ? c : await api('/chat?' + new URLSearchParams({ projectId: pr.id, chatId: c.id, max: 1 }));
      if (!valid()) return false;
      if (p.helperId && live.helperId !== p.helperId) return refuse(p, checkChat);
      if (p.historyId && live.historyId !== p.historyId) return refuse(p, changedChat);
      Object.assign(c, address(live)); Object.assign(p, address(live), { newChat: c.id });
      if (!box.save(p)) return false;
    }
    if (!valid()) return false;
    if (k === 'task' && fresh && pc.here && !await resultsFolder(c.id)) return false;
    if (!gone && hasNewer(d) && (!await load(null) || !valid() || !verified)) return false;
    if (!valid()) return false;
    const m = { role: 'user', text, sendId: p.sendId, mode: p.mode, time: Date.now(), attachments: p.attachments, tmp: true };
    const at = { ...address(p), projectId: pr.id, chatId: c.id, sendId: p.sendId, prompt: text, mode: p.mode, attachments: p.attachments || [] }, parent = NEXT[c.id]?.parent; let views;
    box.issue(p);
    if (p.multi === 'compare') views = (await api('/compare', { ...at, variants: p.crew })).runs.map(x => ({ ...x, chatId: c.id, projectId: pr.id, draft: true, state: 'running' }));
    else if (p.multi === 'team') views = (await api('/team', { ...at, prompt: text + (p.images ? `\n\n(For any images, ask ${A.agentName(p.images)} through aqeelos_ask.)` : ''), planner: p.crew[0], builder: p.crew[1] })).runs.map(x => ({ ...x, team: { stage: x.stage }, chatId: c.id, projectId: pr.id, state: 'running' }));
    else views = [await api('/agent', { ...at, osOnly: true, ...(p.location ? { location: p.location } : {}), provider: p.provider, model: p.model, effort: p.effort, agent: p.agents?.[0] || '', agents: p.agents || [], ...(k ? { kind: k } : {}), ...(parent ? { parentChatId: parent } : {}) })];
    if (!views[0]?.id) throw Error('Code did not confirm the start.');
    if (!currentViewer()) return true;
    const accepted = views[0].chatId || c.id;
    if (fresh) { firstRun = { view: views[0] }; box.move(scope(accepted)); remember(scope(accepted), { messages: [m], from: 0, runs: views }); comp.became(accepted, andNew); }
    if (!authorized()) return true;
    delete NEXT[c.id];
    if (views[0]?.repeated && !fresh) {
      if (accepted !== W.c.id) A.go(link(A, pr.id, accepted)); else await load();
      return true;
    }
    if (fresh) { await C.refresh().catch(() => {}); return true; }
    d ??= { messages: [], from: 0 };
    if (!msgs().some(row => row.sendId === p.sendId)) d.messages.push(m);
    stick = true; for (const v of views) follow(v); C.refresh().catch(() => {}); return true;
  }
  async function stop(target, then) {
    if (!authorized() || stopping() || (then && !await checked()) || stopping()) return;
    box.pause();
    const pending = target ? [target] : live();
    for (const x of pending) { x.stopping = true; x.stoppedAt = Date.now(); x.stopFailed = false; x.stopError = ''; }
    paint();
    await Promise.all(pending.map(async x => {
      try { await api('/agent/stop', { id: x.id, ...(then ? { then } : {}) }); }
      catch (err) {
        if (!authorized()) return;
        x.stopping = false; x.stopFailed = true; x.stopError = alone(err.message); paint();
      }
    }));
  }
  async function cancelWait(item) {
    if (!await checked()) return;
    try { await C.unwait(W.pc, item); }
    catch (e) {
      if (!authorized()) return;
      if (e.status === 409) { await C.refresh(true); if (authorized()) await load(null); }
      if (authorized()) A.toast(alone(e.message), 'neg');
    }
  }
  const changeAfter = (button, change) => A.act(button, async () => {
    if (!authorized() || (A.session && !await A.session.verify(session.id)) || !authorized()) return false;
    const x = await api('/agent/steer', { projectId: W.p.id, chatId: W.c.id, ...change });
    if (authorized() && d) { Object.assign(d, x); paint(); if (change.resume) await load(); }
    return true;
  });
  const readText = item => api('/agent/text?' + new URLSearchParams({ projectId: W.p.id, chatId: W.c.id, item }));
  const finishReveal = () => {
    reveal = checkEdit = null; restoreAfter();
    queueMicrotask(() => { if (authorized()) { paint(); focusDecision(); } });
  };
  function fullText(text, failed) {
    const more = failed ? btn('Cancel message', { kind: 'ghost', attrs: 'data-cancel' }) +
      (failed.hidden ? '' : btn('Copy', { attrs: 'data-copy' })) : '';
    reveal = win({ title: 'Full text', text: failed?.error, width: 760, body: `<div class="cx-outgoing-text">${esc(text)}</div>`,
      acts: btn('Close', { attrs: 'data-no' }) + more, onClose: finishReveal, wire(box, end) {
        box.querySelector('[data-cancel]')?.addEventListener('click', () => { end(); cancelWait(failed); });
        box.querySelector('[data-copy]')?.addEventListener('click', () => copy(A, text, 'Copied'));
      } });
  }
  const waitingText = (item, action, button, phone) => A.act(button, async () => {
    if (!await checked() || reveal) return;
    let value;
    try {
      value = phone ? await A.ui('/code/work/text', { q: { pc: W.pc.id, item: item.id }, headers: { 'Cache-Control': 'no-store' } }) : await readText(item.key);
    } catch (e) {
      if (!authorized()) return;
      if (!phone && [404,405,501].includes(e.status)) { noText = true; comp.draw(); return; }
      if (phone && e.status === 404) throw Error('Refresh the waiting list or update the aqeelOS server to see this message.');
      throw e;
    }
    if (!authorized() || reveal || !(phone ? W.pc.waiting?.some(q => q.id === item.id) : d.after?.some(q => q.key === item.key))) return;
    const { text } = exactText(value);
    if (action === 'copy') return copy(A, text, 'Copied');
    if (action === 'edit') editAfter(item, text); else fullText(text, phone && item.error ? item : undefined);
  });
  function editAfter(q, text) {
    // A revealed private prompt stays in the dialog only.
    const draft = !q.hidden && draftCopies(JSON.stringify([...JSON.parse(scope(W.c.id)), q.key]), null, 'after');
    reveal = win({ title: 'Edit message', onClose: finishReveal, body: area('prompt', { focus: true }) + '<p hidden role="status" data-started>The earlier message started. Your edit is still here.</p>', acts: cancel + btn('Copy', { kind: 'ghost', attrs: 'data-copy hidden' }) + btn('Save', { attrs: 'data-save' }),
      wire(box, end) {
        const input = box.querySelector('[name=prompt]'); input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('aria-label', 'Message');
        input.classList.add('cn-comment'); input.value = draft && draft.read()?.text != null ? draft.read().text : text; input.setSelectionRange(0, 0);
        const size = () => { input.style.height = 'auto'; input.style.height = input.scrollHeight + 20 + 'px'; };
        size();
        input.oninput = () => {
          size();
          if (draft && authorized() && !draft.write({ text: input.value, ...destination() })) A.toast('Copy your message before leaving. Could not save this edit.');
        };
        const save = box.querySelector('[data-save]'), clip = box.querySelector('[data-copy]');
        clip.onclick = () => copy(A, input.value, 'Copied');
        let saving = false, action = '';
        checkEdit = () => {
          if (saving || !verified) return;
          const next = d?.after?.some(x => x.key === q.key) ? '' : !running() ? 'send' : canSteer() ? 'steer' : 'queue';
          if (action === next) return;
          action = next; save.textContent = action === 'steer' ? 'Send as correction' : action === 'queue' ? 'Send after this turn' : action ? 'Send' : 'Save';
          clip.hidden = box.querySelector('[data-started]').hidden = !action;
          return true;
        };
        save.onclick = async () => {
          const prompt = input.value, key = draft && draft.key();
          if (!prompt.trim()) return A.toast('Write a message first.');
          if (!authorized() || saving || checkEdit()) return;
          saving = true;
          try {
            const ok = action ? await comp.send(prompt, { how: action, expectedRun: action === 'steer' ? undefined : live()[0]?.id || '' }) : await changeAfter(save, { editAfter: q.key, prompt });
            if (ok && draft) draft.received(key);
            if (ok && input.value === prompt) end();
          } finally { saving = false; checkEdit?.(); }
        };
      } });
  }
  const say = (text, extra) => comp.send(text, extra);
  async function note(t) {
    if (!await A.confirm({ title: 'Keep this with the project?', body: `“${cut(t, 200)}” goes into what Code knows about ${W.p.name}, and it reads that every time.`, yes: 'Keep It', no: 'Cancel' })) return false;
    const q = `/file?projectId=${W.p.id}&path=AGENTS.md`;
    return await A.act(null, async () => { let s = '# Instructions for AI\n', expected;
      try {
        const file = await api(q); s = file.content; expected = file.revision;
        if (!expected) throw Error('Update Code on the project computer before saving a note.');
      } catch (e) {
        if (e.status !== 404 && !/not found|no such/i.test(e.message)) throw e;
        expected = await checkedRevision({ api, p: W.p }, 'AGENTS.md');
        if (expected !== null) throw Error('The instructions changed. Read them again.');
      }
      if (!await checked()) return false;
      const nl = s.includes('\r\n') ? '\r\n' : '\n'; s = s.replace(/\s*$/, '') + nl + (/(^|\n)## Notes\s*(\r?\n|$)/.test(s) ? '' : nl + '## Notes' + nl + nl) + '- ' + t.replace(/\s+/g, ' ') + nl; await api('/file', { projectId: W.p.id, path: 'AGENTS.md', content: s, expected }); return true; }, 'Code knows it now') || false;
  }
  // a task collects files: where they go is asked once, before it starts
  async function resultsFolder(chatId) {
    let x; try { x = await api(`/results?projectId=${W.p.id}&chatId=${chatId}`); } catch (e) { return true; } if (!x.path) return true;
    return new Promise(ok => { let yes = false; win({ title: 'Where should Code save what it collects?', text: 'Files are sorted into Images, Videos, Documents and so on inside it', body: `<div class="cn-list"><div class="cn-r"><span class="cn-tile">${icon('folder')}</span><span class="two"><span data-n>${esc(base(x.path))}</span><small data-p>${esc(x.path)}</small></span>${sm('Choose Another', { attrs: 'data-other' })}</div></div>`, acts: cancel + btn('Save There', { kind: 'dark', attrs: 'data-go' }), onClose: () => ok(yes),
      wire(box, end) { box.querySelector('[data-go]').onclick = () => { yes = true; end(); }; box.querySelector('[data-other]').onclick = async e => { const y = await A.act(e.currentTarget, () => api('/results', { projectId: W.p.id, chatId, pick: true })); if (y?.path) { box.querySelector('[data-n]').textContent = base(y.path); box.querySelector('[data-p]').textContent = y.path; } }; } }); });
  }
  async function compact(provider) {
    const v = await A.act(null, () => api('/chat/compact', { projectId: W.p.id, chatId: W.c.id, provider }), 'Making this chat shorter'); if (!v?.id) return;
    for (let i = 0; i < 200 && !gone; i++) { await new Promise(k => setTimeout(k, 1500)); try { const x = await api('/agent?id=' + v.id); if (!['running', 'waiting'].includes(x.state)) { A.toast(x.state === 'complete' ? 'This chat is shorter now. Nothing you see is gone.' : alone(x.error || 'It did not get shorter'), x.state === 'complete' ? '' : 'neg'); break; } } catch (e) { break; } } load();
  }
  // back to before one of your messages: its text returns to the box, and the files too when you want
  async function goBack(i, turnOnly = false) {
    const m = msgs()[i]; if (!m || !authorized() || !verified) return;
    const args = { projectId: W.p.id, chatId: W.c.id, index: m.i ?? i, time: m.time, turnOnly };
    const plan = await A.act(null, () => api('/chat/rewind', { ...args, preview: true, code: false, conversation: false }));
    if (!plan || !authorized()) return;
    chooseRestore(A, plan, turnOnly ? 'Undo this answer’s changes?' : `Go back to before “${cut(m.text, 48)}”?`, !turnOnly, async opts => {
      if (!authorized()) return false;
      // Save the original before trimming the transcript, even if the request later loses its connection.
      if (opts.conversation) {
        const l = earlier();
        if (!l.some(x => x.token === plan.token)) l.unshift({ token: plan.token, prompt: plan.prompt, attachments: plan.attachments });
        store.set(recoveryKey, l);
        if (!earlier().some(x => x.token === plan.token)) throw Error('Cannot keep this message on this device. Free some storage and try again.');
      }
      const x = await api('/chat/rewind', { ...args, ...opts });
      if (!authorized()) return true;
      if (opts.conversation) { anchor = null; d = null; stick = true; MEM.delete(scope(W.c.id)); recover(earlier().findIndex(q => q.token === plan.token), true); }
      await C.refresh().catch(() => {}); await load(); panel.changed?.(true);
      A.toast(x.restored ? `Back, with ${plural(x.restored, 'file')} restored` : 'Back to before that message'); return true;
    });
  }
  const promptOf = i => { for (let k = i; k >= 0; k--) if (msgs()[k].role === 'user' && !msgs()[k].steered) return msgs()[k]; return null; };
  const again = (i, choice) => {
    const u = promptOf(i);
    if (u) say(u.text, { ...choice, attachments: u.attachments || [] });
  };
  function answerMenu(b, i) {
    const m = msgs()[i], no = off() || running();
    listMenu(b, [{ label: 'Copy', icon: 'copy', run: () => copy(A, m.text, 'Copied') }, { label: 'Try again', icon: 'refresh', disabled: no, run: () => again(i) },
      { label: 'Try Another Model', icon: 'cpu', more: true, disabled: no, run: () => listMenu(b, [{ head: 'Try it with' }, ...comp.models().filter(x => !x.off && !(x.provider === m.provider && x.id === m.model)).slice(0, 12).map(x => ({ label: modelName(x.name), lead: modelLogo(x, 20), run: () => again(i, { provider: x.provider, model: x.id, effort: x.provider === 'claude' ? '' : x.defaultEffort || '' }) }))], { width: 280 }) },
      { label: 'Save as a Skill', icon: 'sparkle', disabled: no, run: () => asSkill() }, { label: 'Ask on the Side', icon: 'chat', disabled: off(), run: () => X.aside(W.pc, W.p, W.c) }, { label: 'Fork From Here', icon: 'forward', disabled: no, run: () => X.fork(W.pc, W.p, W.c, m.i ?? i) }, '-',
      { label: 'Go Back to Before This', icon: 'undo', disabled: no || !promptOf(i), run: () => goBack(msgs().indexOf(promptOf(i))) }, '-', { head: usage(m).join(', ') }], { width: 280, cls: 'cn-ansmenu', label: 'More for this answer' });
  }
  async function asSkill() {
    const name = await A.prompt({ title: 'Save as a skill', label: 'Name of the skill', value: '' }); if (!name) return; const s = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'skill';
    say(`Turn the workflow in this chat into a reusable skill: write .claude/skills/${s}/SKILL.md with front matter (name: ${s}, description: one line on when to use it) followed by clear, general steps someone could follow next time. Do not change anything else.`);
  }
  function cmd(n) {
    if (n === 'new') return A.go(link(A, W.p.id, 'new')); if (n === 'settings') return A.go(A.href('code', 'settings')); if (n === 'usage') return host.querySelector('.cn-limit')?.click(); if (n === 'help') return A.search ? A.search() : A.openSearch?.(); if (n === 'doctor' && W.pc.here) return A.go(A.href('code', 'settings') + '?check=1');
    if (n === 'review') return say('Review the uncommitted changes in this project (use git diff if it is a repository, otherwise the most recent changes). Report concrete bugs, risks and fixes with file and line references, most severe first. Do not change files.', { mode: 'plan' });
    if (n === 'init') return say('Look through this project and write an AGENTS.md at its root: what the project is, how it is structured, how to run and test it, and conventions to follow. Keep it short and factual.');
    if (n === 'instructions') return panel.file('AGENTS.md', '# Instructions for AI\n\nDescribe this project and how to work in it.\n');
    if (!W.c || !msgs().length) return A.toast('Send a message first', 'neg');
    if (n === 'fork') return X.fork(W.pc, W.p, W.c); if (n === 'goal') return X.goal(W.pc, W.p, W.c);
  }

  // ---------- presses ----------
  host.addEventListener('input', recordAnswer);
  host.addEventListener('click', onClick);
  const checked = async () => authorized() && await verifySend(A, session) && authorized();
  function focusDecision() {
    if (!authorized() || host.closest('[inert]') || tin?.closest('[inert]') || document.querySelector('.dialog')) return;
    const card = tin?.querySelector('.cx-appr:has(button:enabled), [data-q]:has(button:enabled)');
    const target = card?.querySelector('[data-d=accept]:enabled') || card?.querySelector(':is(button,input):enabled');
    if (!target) return comp.focus();
    target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
  const jump = e => {
    const is = k => e.code === 'Key' + k || e.key.toUpperCase() === k, go = is('J') ? focusDecision : is('U') ? () => cmd('usage') : null;
    if (!go || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !authorized()) return;
    e.preventDefault(); go();
  };
  addEventListener('keydown', jump);
  async function onClick(e, original) {
    const shortcut = e.target.closest('[data-suggest]'); if (shortcut) return comp.openSuggestions(shortcut.dataset.suggest);
    if (e.target.closest('[data-ideas]')) { ideasOpen = !ideasOpen; drawKinds(); return; }
    const kd = e.target.closest('[data-kind]'); if (kd) { kind = kind === kd.dataset.kind ? '' : kd.dataset.kind; drawKinds(); comp.draw(); comp.focus(); return; }
    const id = e.target.closest('[data-idea]'); if (id) { const t = kindOf(kind).ideas[+id.dataset.idea][1], m = /\[[^\]]+\]/.exec(t); if (!comp.insertDraft(t)) return; ideasOpen = false; drawKinds(); comp.focus(); if (m) host.querySelector('textarea').setSelectionRange(m.index, m.index + m[0].length); return; }
    const cc = e.target.closest('[data-copy-code]'); if (cc) return copy(A, cc.closest('.cx-code').querySelector('code').textContent, 'Copied');
    const pic = e.target.closest('[data-up],[data-pic]'); if (pic) { const l = [...host.querySelectorAll('[data-up],[data-pic]')].map(b => ({ b, url: b.dataset.pic || blobs.get(b.dataset.up)?.url, name: b.dataset.name })).filter(x => x.url), at = l.findIndex(x => x.b === pic); if (at >= 0) lightbox(l, at); return; }
    const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; const a = b.dataset.a, i = +b.dataset.i, m = msgs()[i], tg = k => { toggleDetail(open, detailsKey, k); paint(); };
    if (a === 'stop') return stop();
    if (a === 'then') { const run = runs.get(b.dataset.r); if (run) return stop(run, b.dataset.k); }
    if (a === 'did') return tg(b.dataset.k || 'm' + (m?.i ?? i)); if (a === 'src') return tg('s' + (m?.i ?? i)); if (a === 'allfiles') return tg('f' + (m?.i ?? i)); if (a === 'list') return tg('bar');
    if (a === 'step') { const s = b.closest('[data-step]'); if (s.querySelector('.cx-step-b') || b.hasAttribute('aria-expanded')) return tg(s.dataset.step); if (b.dataset.f) return panel.file(b.dataset.f); return; }
    if (a === 'copy') return copy(A, m.text, 'Copied'); if (a === 'ucopy') return copy(A, m.text, 'Copied'); if (a === 'back') return goBack(i); if (a === 'retry') return again(i); if (a === 'fork') return X.fork(W.pc, W.p, W.c, m.i ?? i); if (a === 'more') return answerMenu(b, i);
    if (a === 'next') { const x = m.next.actions[+b.dataset.j]; return /^publish( it| this)?$/i.test(x.label) ? X.publish(W.pc, W.p) : say(x.message); }
    if (a === 'review') return panel.changes(replyVersions(m)); if (a === 'file') return panel.changes(replyVersions(m), b.dataset.f); if (a === 'art') return panel.art(b.dataset.s); if (a === 'page') { const x = opened; opened = null; paint(); return panel.look(x); } if (a === 'results') return A.act(b, () => api('/results/reveal', { projectId: W.p.id, chatId: W.c.id }));
    if (a === 'undo') { const u = promptOf(i); if (u) return goBack(msgs().indexOf(u), true); }
    if (a === 'keep') {
      b.disabled = true;
      try {
        await api('/compare/keep', { projectId: W.p.id, chatId: W.c.id, compareId: m.compare.id, key: b.dataset.k });
        A.toast('Kept. The files are in your project now.'); await load(); panel.changed?.(true);
      } catch (er) { b.disabled = false; A.toast(alone(er.message), 'neg'); }
      return;
    }
    if (a === 'build') { await comp.setMode(comp.before() === 'plan' ? 'ask' : comp.before()); return say('Go ahead and implement the plan above.', { mode: comp.mode() }); } if (a === 'replan') return comp.focus();
    if (a === 'other') { const o = other; other = null; paint(); api('/outside', { projectId: W.p.id }).catch(() => {}); return o.git ? panel.open('changes') : panel.file(o.files[0]); }
    if (a === 'reload') { await C.refresh(true); return load().then(() => later()); } if (a === 'earlier') return around(d.from - 1); if (a === 'newer') return around(d.to);
    if (a === 'exact') return A.act(b, async () => {
      const { r: id, k } = b.dataset, key = decisionKey(id, k), card = pending().get(key);
      if (!card?.e.hidden || reveal || !await checked()) return;
      const exact = exactText(await readText(id + ':' + k), card.e);
      if (!authorized() || reveal || !pending().has(key)) return;
      if (card.e.type === 'approval') {
        reviewed.set(key, exact.reviewToken); fullText(exact.event.detail || exact.text); return;
      }
      // The original question and options live only in this open dialog, never in the cached chat.
      const event = { ...card.e, ...exact.event };
      reveal = dialog(question(event, card.run, true) + '<div class="dialog-acts">' + cancel + '</div>', box => {
        const note = box.querySelector('[data-next-answer]');
        if (note) note.hidden = !event.next && !(event.expires && event.expires <= Date.now());
        box.addEventListener('input', writtenAnswer); box.addEventListener('click', e => onClick(e, event));
      }, { label: 'Question', cls: 'cn-dialog', onClose: finishReveal });
    });
    if (a === 'full-change') {
      return A.act(b, async () => {
        const { r: id, k: review } = b.dataset, key = decisionKey(id, review);
        const result = await fullReview(async offset => {
          if (!authorized() || !pending().has(key)) throw Error('This change is no longer pending.');
          return api('/agent?' + new URLSearchParams({ id, review, offset }));
        }, d?.reviewVersion === 1);
        if (!authorized() || !pending().has(key)) return;
        reviewed.set(key, result.token);
        fullText(result.text);
      });
    }
    if (a === 'yes') {
      const { r: id, k, d: decision } = b.dataset, key = decisionKey(id, k), event = pending().get(key)?.e, token = reviewed.get(key);
      if (!event || sending.has(key) || (decision !== 'decline' && (event.more || event.hidden) && !token) || (event.decision && event.decision !== decision)) return;
      sending.add(key); paint();
      try {
        if (!await checked() || !pending().has(key)) return;
        await api('/agent/decide', { id, approval: event.key, decision, ...(typeof token === 'string' ? { reviewToken: token } : {}) });
        closed.add(key); reviewed.delete(key); retries.delete(key);
      } catch (er) {
        if (!authorized()) return;
        if (er.code === 'check_failed' && pending().has(key)) { retries.set(key, decision); return; }
        if ([403, 404].includes(er.status) || approvalReason(er.code)) { closed.add(key); A.toast(alone(er.message), 'neg'); await load(); return; }
        // The server's pending list determines whether this decision can be retried.
        const current = pending().get(key)?.e;
        if (current) Object.assign(current, { status: 'failed', error: alone(er.message), decision });
      } finally { sending.delete(key); if (authorized()) { paint(); focusDecision(); } }
      return;
    }
    if (a === 'drafts' && !original) {
      const el = b.closest('[data-qid]'), { r, q } = b.closest('[data-q]').dataset, draft = answerDraft(r, q, el.dataset.qid);
      return listMenu(b, draft.others().map(x => ({ label: 'Other draft', sub: (x.value.text ?? x.value).slice(0, 100), run() {
        if (!authorized() || !el.isConnected || !draft.select(x.key)) return;
        const input = el.querySelector('[data-other]'); input.value = x.value.text ?? x.value; recordAnswer({ target: input }); input.focus();
      } })), { label: 'Other drafts' });
    }
    if (a === 'change-answer') {
      const box = b.closest('[data-q]'), card = pending().get(decisionKey(box.dataset.r, box.dataset.q)), event = original || card?.e;
      if (!card || !event.savedAnswers) return;
      const parent = box.parentNode;
      box.outerHTML = question({ ...event, savedAnswers: null }, card.run, !!original);
      const input = parent.querySelector('[data-other]'), note = parent.querySelector('[data-next-answer]');
      note.hidden = !event.next && !(event.expires && event.expires <= Date.now());
      if (input) { input.value = event.savedAnswers.answer.join(', '); writtenAnswer({ target: input }); }
      (input || parent.querySelector('button')).focus(); return;
    }
    if (a === 'opt') {
      if (b.hasAttribute('data-multi')) { b.setAttribute('aria-checked', String(b.getAttribute('aria-checked') !== 'true')); return; }
      const q = b.closest('[data-qid]'), input = q.querySelector('[data-other]');
      q.querySelectorAll('[data-radio]').forEach(x => x.setAttribute('aria-checked', String(x === b)));
      if (input && !original) recordAnswer({ target: input }, b.dataset.v);
      if (b.hasAttribute('data-written')) input.focus();
      return;
    }
    if (['answer','decide','resend','dismiss'].includes(a)) {
      const box = b.closest('[data-q]'), answers = {}; let empty = false;
      box.querySelectorAll('[data-qid]').forEach(q => {
        const picked = [...q.querySelectorAll('[aria-checked="true"]:not([data-written])')].map(x => x.dataset.v), multi = !!q.querySelector('[data-multi]');
        const values = answerValues(picked, multi || !picked.length ? q.querySelector('[data-other]')?.value : '', multi);
        if (!values.length) empty = true;
        answers[q.dataset.qid] = a === 'decide' ? ['You decide'] : values;
      });
      if (empty && a === 'answer') return A.toast('Pick an answer, or press You Decide', 'neg');
      const id = box.dataset.r, key = decisionKey(id, box.dataset.q), event = pending().get(key)?.e;
      if (!event || sending.has(key)) return;
      const submitted = original ? [] : [...box.querySelectorAll('[data-other][type=text]')].map(input => {
        const draft = answerDraft(id, box.dataset.q, input.closest('[data-qid]').dataset.qid);
        const sent = draft.key();
        return () => draft.received(sent);
      });
      sending.add(key); box.tabIndex = -1; box.focus({ preventScroll: true }); box.querySelectorAll('button,input').forEach(x => { x.disabled = true; });
      try {
        if (!await checked()) return;
        const request = answerRequest(id, original || event, a, answers);
        if (!request || !pending().has(key)) return;
        const result = await api('/agent/answer', request);
        submitted.forEach(clear => clear());
        if (!authorized()) return;
        closed.add(key); if (original) reveal?.end();
        if (result.next) A.toast('Your answer is the next message.');
        await load(); paint(); focusDecision();
      } catch (er) { if (authorized()) { A.toast(alone(er.message), 'neg'); if ([403, 404].includes(er.status)) { closed.add(key); await load(); } else if (er.code === 'changed') await load(); } }
      finally { sending.delete(key); if (box.isConnected) { box.querySelectorAll('button,input').forEach(x => { x.disabled = false; }); b.focus(); } }

    }
  }
  if (authorized() && W.c && !box.migrate()) A.toast('Free some space to load your waiting messages.', 'neg');
  const net = () => { offAt = navigator.onLine ? 0 : offAt || Date.now(); comp.draw(); if (!offAt) C.refresh(true).then(() => authorized() && !reading && load().then(() => later())); }; addEventListener('online', net); addEventListener('offline', net); addEventListener('focus', look);
  let retryRoom = 0;
  const clockT = setInterval(() => {
    checkEdit?.(); tickTimes();
    if (navigator.onLine && W.pc.on && (fresh || verified) && Date.now() > retryRoom) {
      retryRoom = Date.now() + 6000;
      if (queue().some(box.automatic)) later();
    }
  }, 1000);

  // ---------- start ----------
  if (NEXT.reviewProject === W.p.id) { delete NEXT.reviewProject; queueMicrotask(() => { if (!gone && authorized()) panel.open('changes'); }); }
  if (d?.runs) { const l = d.runs; d = { ...d, runs: null }; for (const v of l) follow(v); }
  paint(); load().then(() => later()); if (nx?.text && !comp.occupied()) { const m = /\[[^\]]+\]/.exec(nx.text); comp.setText(nx.text); if (m) host.querySelector('textarea').setSelectionRange(m.index, m.index + m[0].length); } else if (!A.phone()) comp.focus(); comp.grow();

  return {
    around, fit() { if (thread && low && d) thread.scrollTop = thread.scrollHeight; },
    // the list was read again: what is known about this chat changed (its name, a run started somewhere else, the computer went off)
    known(w) {
      const was = W; W = w;
      if (W.c && (was.pc.on !== W.pc.on || (!reading && ((W.c.mark != null && W.c.mark !== seen && !running() && seen != null) || (W.c.busy && !running() && verified))))) load().then(() => later());
      else { comp.draw(); if (was.pc.on !== W.pc.on || !d) paint(); }
    },
    workspace() {
      if (!authorized() || locked()) return null;
      const run = live()[0];
      return { current: step(), plan: run ? planOf(run)?.items || [] : [], context: ctx(), model: comp.choice().m?.name, mode: comp.mode(), waiting: waits(),
        waitReason: run && [...run.events.values()].find(e => e.status === 'pending')?.type || W.c?.waitReason, since: run && [...run.events.values()].find(e => e.status === 'pending')?.time || W.c?.since,
        liveModel: run?.view.actualModel || run?.view.engine?.model || run?.view.model, liveAccount: run?.view.engine?.account || '', liveProvider: run?.view.engine?.provider || '', choice: comp.choice().m, nextAgent: comp.agents()[0] || '', agent: run?.view.engine?.agent || comp.agents()[0] || '', synced: !!d?.copy };
    },
    insertDraft(text, mode) {
      if (!comp.insertDraft(text, mode)) return false;
      if (fresh) { kind = hinted = ''; ideasOpen = false; drawKinds(); comp.draw(); }
      return true;
    },
    chapters: () => [...(tin?.querySelectorAll('[data-chapter]') || [])].map(n => [n.dataset.chapter, () => n.scrollIntoView({ block: 'start', behavior: 'smooth' })]),
    // the last question and its answer, or what Code does now, for the column beside an editor (code-full.js)
    recent() { const l = msgs(), u = [...l].reverse().find(m => m.role === 'user'), run = live()[0], a1 = lastA(); return { you: u?.text, agent: run ? run.view.agent : a1?.agent, now: run ? step() : '', text: !run && a1 && (!u || a1.time >= u.time) ? a1.text : '', time: a1 ? clock(a1.time) : '' }; },
    // the artifacts made in this chat, for the Artifacts tab
    made: () => new Set([...msgs().flatMap(m => m.outputs || []), ...live().flatMap(r => [...r.events.values()].filter(e => e.type === 'output').map(e => e.slug))]),
    // every command Code ran in this chat with what it printed, for the Terminal tab
    commands: () => [...msgs().flatMap(kept).filter(x => (x.t || x.type) === 'command').map(x => ({ command: x.command, out: x.out ?? x.output ?? '', code: x.code ?? x.exitCode, on: false })), ...live().flatMap(r => [...r.events.values()].filter(e => e.type === 'command').map(e => ({ command: e.command, out: e.output || '', code: e.exitCode, on: e.status === 'running' })))],
    side: comp.side, press: e => comp.press(e), tell: t => comp.tell(t),
    step, say, point: p => comp.point(p), text: t => comp.setText([comp.text(), t].filter(Boolean).join('\n\n')), add: f => comp.add(f), focus: () => comp.focus(), running, lastA,
    leave() { gone = true; reveal?.end(); clearTimeout(retryTimer); clearInterval(clockT); fit?.disconnect(); unwatch(); removeEventListener('keydown', jump); removeEventListener('online', net); removeEventListener('offline', net); removeEventListener('focus', look); host.removeEventListener('input', recordAnswer); host.removeEventListener('click', onClick); comp.destroy(); for (const b of blobs.values()) if (b.url) URL.revokeObjectURL(b.url); },
  };
}
