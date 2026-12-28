// An open chat of Code (boards "A chat in a project", "Code at work", "Code waits for your yes", "A new chat"): your messages, Code's
// answers with what it did, the files it changed and what to do next, and the work that is going on now. It is drawn with Chat's
// parts. An answer comes from the computer the project is on (code-api.js); with that computer off, from the copy aqeelOS keeps.
import { icon } from '../icons.js';
import { esc, clock, when, plural, n0, alone } from '../fmt.js';
import { btn, preMark } from '../ui.js';
import { ring, listMenu, copy, lightbox, dur } from './chat-ui.js';
import { reply } from './chat-md.js';
import { C, store, pcName, chatTitle, link } from './code-api.js';
import { ib, sm, mid, whoAv, whoName, took, stepRow, didBtn, filesCard, modelLogo, modelName, EFFORT, win, cancel, col, check, radio } from './code-ui.js';
import { codeComposer } from './code-comp.js';
import { KINDS, kindOf, kindHint } from './code-kinds.js';
import { NEXT } from './code-actions.js';
import { find } from './code-models.js';
import { panel } from './code-panel.js';

// the chats opened last, so going back to one shows it at once while it is read again
const MEM = new Map();
const remember = (id, d) => { MEM.delete(id); MEM.set(id, d); if (MEM.size > 12) MEM.delete(MEM.keys().next().value); };
const base = p => String(p || '').split(/[\\/]/).pop();
const cut = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const lines = l => { const n = l.map(base); return n.length > 3 ? `${n.slice(0, 2).join(', ')} and ${n.length - 2} more` : n.join(', '); };

// ---------- one step in words: what it did, on what, and what stood there. The same for a live event and for a step kept with an answer ----------
const COMMANDS = [[/\b(npm|pnpm|yarn|bun)( run)? test\b|\bnode --test\b|\b(pytest|vitest|jest|playwright)\b/, 'Running the tests', 'Ran the tests', 'check'], [/\b(npm|pnpm|yarn|bun) (i|install|add|ci)\b|\bpip3? install\b/, 'Getting packages', 'Got packages', 'download'], [/\b(npm|pnpm|yarn|bun) run build\b/, 'Building it', 'Built it', 'layers'], [/^\s*git\b/, 'Using Git', 'Used Git', 'branch']];
function tool(name, detail, run) {
  const n = String(name || ''), d = String(detail || ''), w = (a, b, ic, sub = d) => ({ ic, name: run ? a : b, sub });
  if (/^(Read|NotebookRead)$/.test(n)) return w('Reading', 'Read', 'doc', base(d));
  if (/^(Grep|Glob|LS|ToolSearch)$/.test(n)) return w('Searching the files', 'Searched the files', 'search');
  if (/web ?search/i.test(n)) return w('Searching the web', 'Searched the web', 'search');
  if (/web ?fetch|browser_open/i.test(n)) return w('Opening a page', 'Opened a page', 'globe');
  if (/browser_|· *browser/i.test(n)) return w('Using the browser', 'Used the browser', 'globe');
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
  const t = tool(x.name, x.detail, run); return { ...t, sub: cut(t.sub, 160), right, run, fail: bad };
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

export function openThread(A, r, host, X, w0, o) {
  let W = w0, d = W.c ? MEM.get(W.c.id) || null : { messages: [], from: 0 }, err = null, gone = false, seq = 0, seen = null, all = false, stick = true, kind = '', hinted = '', titles = null, offAt = 0, other = null, otherAt = 0;
  const open = new Set(), runs = new Map(), blobs = new Map(), els = new Map(), api = (route, body) => C.api(W.pc, route, body), fresh = !W.c;
  host.innerHTML = fresh ? '<div class="cx-conv"><div class="cn-start"><h2></h2><div data-dock></div><div class="cn-kinds"></div><div class="cn-ideas"></div></div></div>' : '<div class="cx-conv"><div class="cx-thread" tabindex="-1"><div class="cx-tin"></div></div><div class="cx-dock"><div class="cx-runbar" hidden></div><p class="note cn-offnote" hidden></p></div></div>';
  const thread = host.querySelector('.cx-thread'), tin = host.querySelector('.cx-tin'), runbar = host.querySelector('.cx-runbar'), offEl = host.querySelector('.cn-offnote');
  // the side panel makes the chat narrower and so longer: who was at the last message stays there
  let low = true, size = ''; const sizeOf = () => thread.clientWidth + 'x' + thread.clientHeight;
  const fit = thread && new ResizeObserver(() => { if (sizeOf() === size) return; if (low && d) thread.scrollTop = thread.scrollHeight; size = sizeOf(); });
  thread?.addEventListener('scroll', () => { if (sizeOf() === size) low = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 140; }, { passive: true }); fit?.observe(thread);
  const off = () => !W.pc.on, live = () => [...runs.values()].filter(x => !x.done), running = () => live().length > 0, waits = () => live().some(x => x.view.state === 'waiting');
  const msgs = () => d?.messages || [], lastA = () => { for (let i = msgs().length - 1; i >= 0; i--) if (msgs()[i].role === 'assistant') return msgs()[i]; return null; };
  const qKey = () => 'aq3-cn-queue:' + (W.c?.id || ''), queue = () => (W.c ? store.get(qKey(), []) : []), setQueue = l => store.set(qKey(), l.length ? l : null);
  let comp = null;   // the message box; it draws itself once while it is being made
  const ctx = () => { const p = comp?.choice().m?.provider, c = d?.context?.[p]; return c?.window ? { p, pct: Math.round(c.used / c.window * 100) } : null; };

  // ---------- the strips over the message box ----------
  const bars = () => {
    const l = [];
    if (!navigator.onLine) l.push({ ic: 'warn', text: `No internet since ${clock(offAt || Date.now())}, Code goes on when it is back` });
    if (W.c?.goal) l.push({ ic: running() ? 'ring' : 'check', text: 'Goal: ' + cut(W.c.goal, 140), acts: off() ? [] : [['stop', 'Stop the Goal']], run: async () => { await A.act(null, async () => { await api('/chat/update', { projectId: W.p.id, chatId: W.c.id, goal: '' }); await C.refresh(); }, 'The goal is gone'); } });
    queue().forEach((q, i) => l.push({ ic: 'clock', text: 'Next: ' + cut(q.text, 140), acts: [...(navigator.onLine ? [['go', 'Send Now']] : []), ['x', 'Remove']], run: async n => { const rest = queue(), [x] = rest.splice(i, 1); setQueue(rest); comp.draw(); if (n === 'go') await send({ ...x, how: running() ? 'steer' : null }); } }));
    for (const m of W.pc.waiting || []) if (m.chatId ? m.chatId === W.c?.id : !W.c && m.projectId === W.p.id) l.push({ ic: m.error ? 'warn' : 'clock', text: m.error ? `Did not start: ${cut(m.prompt, 60)}. ${m.error}` : `${W.pc.on ? 'Starts in a moment' : `Starts when ${pcName(W.pc)} is on`}: ${cut(m.prompt, 110)}`, acts: [['x', 'Remove']], run: () => A.act(null, () => C.unwait(W.pc, m.id), 'Taken back') });
    const f = ctx(); if (f && f.pct >= 75 && !running() && !off() && ['claude', 'codex'].includes(f.p)) l.push({ ic: 'info', text: `This chat is ${Math.min(100, f.pct)}% full`, acts: [['go', 'Make It Shorter']], run: () => compact(f.p) });
    return l;
  };
  comp = codeComposer(A, {
    w: () => W, running, waits, last: lastA, bars, send: p => send(p), stop: () => stop(), sent: () => msgs().filter(m => m.role === 'user').map(m => m.text),
    ph: () => (!navigator.onLine ? W.c ? 'Write it now, Code starts later' : 'Write it now, send it when the internet is back' : off() ? `Write it now, Code starts when the ${W.pc.os === 'darwin' ? 'Mac' : 'PC'} is on` : running() ? 'Tell Code more' : fresh ? (kind ? (A.phone() ? 'Say what it should be' : kindOf(kind).ph) : A.phone() ? 'Ask Code to build something' : 'Ask Code to build, write or find something') : 'Ask for a change'),
    typed: t => { if (!fresh || kind) return; const h = kindHint(t)?.id || ''; if (h !== hinted) { hinted = h; drawKinds(); } },
    cmd: n => cmd(n),
  });
  (host.querySelector('[data-dock]') || host.querySelector('.cx-dock')).append(comp.el);

  // ---------- a new chat ----------
  const drawKinds = () => {
    const k = host.querySelector('.cn-kinds'); if (!k) return;
    host.querySelector('.cn-start h2').innerHTML = `What should Code do in <span class="nb">${esc(W.p.name)}</span>?`;
    k.innerHTML = KINDS.map(x => `<button class="cn-kind${x.id === hinted && !kind ? ' hint' : ''}" type="button" data-kind="${x.id}" aria-pressed="${x.id === kind}" title="${esc(x.line)}">${icon(x.ic)}<span>${esc(x.name)}</span></button>`).join('');
    host.querySelector('.cn-ideas').innerHTML = kind ? kindOf(kind).ideas.map(([n], i) => `<button class="cn-idea" type="button" data-idea="${i}">${icon('right')}<span>${esc(n)}</span></button>`).join('') : '';
  };
  // ---------- messages ----------
  const act = (ic, label, a, i) => ib(ic, label, '', `data-a="${a}" data-i="${i}"`);
  const pics = m => { const l = (m.attachments || []).filter(a => /\.(png|jpg|webp|gif)$/.test(a.id || '')); return l.length ? `<div class="cx-pics cn-pics">${l.map(a => `<button type="button" class="cx-pic" data-up="${esc(a.id)}" data-name="${esc(a.name)}" aria-label="${esc(a.name)}">${blobs.get(a.id)?.url ? `<img src="${blobs.get(a.id).url}" alt="${esc(a.name)}">` : icon('image')}</button>`).join('')}</div>` : ''; };
  const docs = m => (m.attachments || []).filter(a => !/\.(png|jpg|webp|gif)$/.test(a.id || '')).map(a => `<span class="cn-chip">${icon('doc')}<span>${esc(a.name)}</span></span>`).join('');
  const userHtml = (m, i) => `<div class="cx-u" data-u="${i}">${m.by && m.byName && m.by !== W.p.team?.me ? `<small class="cn-by">${esc(m.byName)}</small>` : ''}<div class="cx-bub">${pics(m)}<p>${esc(m.text)}</p>${docs(m)}</div>${m.steered ? '<div class="cx-steer"><span>Said while Code worked</span></div>' : ''}${m.tmp || running() || off() || m.steered ? '' : `<div class="cx-uact">${act('copy', 'Copy your message', 'ucopy', i)}${act('undo', 'Go back to before this message', 'back', i)}</div>`}</div>`;
  const whoLine = (agent, t, more = '', title = '') => `<div class="cx-who"${title ? ` title="${esc(title)}"` : ''}><b>${esc(whoName(A, agent))}</b>${more ? `<span class="cn-dim">${esc(more)}</span>` : ''}<span class="num">${esc(t)}</span></div>`;
  const TEAM = { plan: 'made the plan', build: 'built it', review: 'checked it' }, DOES = { plan: 'plans it', build: 'builds it', review: 'checks it' };
  const mName = m => { const x = find(comp.models(), { provider: m.provider, model: m.model === 'default' ? '' : m.model }); return modelName(x?.name || String(m.usage?.model || m.model || '').split('::').pop() || { claude: 'Claude', codex: 'GPT', gemini: 'Gemini' }[m.provider]); };
  const usage = m => { const k = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n || 0)), cost = /\$([\d.]+)/.exec(m.billing || '')?.[1], u = m.usage; return [mName(m) + (m.effort ? ', ' + (EFFORT[m.effort] || m.effort).toLowerCase() : ''), u && `${k((u.input || 0) + (u.cached || 0))} tokens read, ${k((u.output || 0) + (u.reasoning || 0))} written`, cost >= .005 && `about $${cost}`, m.account && `${m.switched ? 'changed to the account' : 'account'} ${m.account}`].filter(Boolean); };
  const artRow = s => `<button type="button" class="cn-file cn-made" data-a="art" data-s="${esc(s)}">${icon('slides')}<span>${esc(titles?.[s] || cut(s.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()), 80))}</span><small class="cn-dim">Open</small></button>`;
  const sources = (m, i) => { if (!m.sources?.length) return ''; const on = open.has('s' + i); return `${didBtn(`Read ${plural(m.sources.length, 'page')}`, on).replace('data-a="did"', `data-a="src" data-i="${i}"`)}${on ? `<div class="cn-list2 card">${m.sources.map(s => { const u = s.url || s; let h = ''; try { h = new URL(u).hostname.replace(/^www\./, ''); } catch (e) { h = u; } return `<a class="cn-r" href="${esc(/^https?:/.test(u) ? u : '#')}" target="_blank" rel="noopener noreferrer"><span class="cn-tile">${icon('globe')}</span><span class="two"><span>${esc(s.title || h)}</span><small>${esc(h)}</small></span>${icon('external')}</a>`; }).join('')}</div>` : ''}`; };
  const kept = m => m.steps?.length ? m.steps : (m.commands || []).map(c => ({ t: 'command', command: c.command, out: c.output, s: c.status, code: c.exitCode }));
  const stepsHtml = (l, k) => `<div class="cx-steps">${l.map((x, n) => { const s = stepOf(x), key = k + ':' + (x.key ?? n); return stepRow({ ...s, key, open: open.has(key) }).replace('class="cx-step-h"', `class="cx-step-h" data-a="step"${s.files ? ` data-f="${esc(s.files[0] || '')}"` : ''}`); }).join('')}</div>`;
  const compareHtml = (m, i) => { const c = m.compare; return `<div class="cx-a">${whoAv(A, '')}<div class="cx-ab">${whoLine('', clock(m.time))}<p class="cn-cl">${plural(c.variants.length, 'model')} worked side by side</p><div class="cn-cmp">${c.variants.map(v => `<div><div class="h">${modelLogo({ id: v.model, harness: v.provider, name: mName(v) }, 20)}<span>${esc(mName(v))}</span><span class="cn-dim">${v.state === 'complete' ? plural(v.files.length, 'file') : 'Stopped'}</span></div><div class="cx-md md t">${reply(v.text || 'It gave no answer')}</div><div class="f">${c.chosen ? (c.chosen === v.key ? `<span class="tag pos">${icon('check')}Kept</span>` : '') : off() || !v.files.length ? '' : btn('Keep This One', { attrs: `data-a="keep" data-i="${i}" data-k="${v.key}"` })}</div></div>`).join('')}</div></div></div>`; };
  const errHtml = (m, i, last) => `<div class="cx-a">${whoAv(A, m.agent)}<div class="cx-ab">${whoLine(m.agent, clock(m.time))}${m.steps?.length ? didBtn(sum(m.steps), open.has('m' + i)).replace('>', ` data-i="${i}">`) + (open.has('m' + i) ? stepsHtml(m.steps, 'm' + i) : '') : ''}<div class="cn-errc"><span class="icbox" data-tone="neg">${icon('warn')}</span><span class="two"><span>Code could not finish this</span><small>${esc(alone(m.text))}</small></span>${last && !off() && !running() ? btn('Try Again', { attrs: `data-a="retry" data-i="${i}"` }) : ''}</div></div></div>`;
  // another program changed files of this project since Code last worked on it
  const names = l => l.length < 4 ? l.map(base).join(', ').replace(/, ([^,]*)$/, ' and $1') : `${l.slice(0, 2).map(base).join(', ')} and ${l.length - 2} more`;
  const otherHtml = o => `<div class="cn-errc cn-other"><span class="icbox">${icon('doc')}</span><span class="two"><span>${plural(o.files.length, 'file')} changed outside Code</span><small>${esc(names(o.files))}, ${when(o.at)}</small></span>${btn('See Them', { attrs: 'data-a="other"' })}</div>`;
  const look = () => { if (!W.c || off() || running() || document.hidden || Date.now() - otherAt < 15000) return; otherAt = Date.now(); api('/outside?projectId=' + W.p.id).then(o => { if (gone) return; const had = other?.files.join(); other = o.files?.length ? o : null; if (had !== other?.files.join()) paint(); }).catch(() => {}); };
  const aiHtml = (m, i, last) => {
    if (m.compare) return compareHtml(m, i);
    if (m.role === 'error') return errHtml(m, i, last);
    const l = kept(m), k = 'm' + i, isOpen = open.has(k), n = l.length;
    const did = n || m.took > 1500 ? didBtn((m.took ? `Worked for ${took(m.took)}` : sum(l)) + (n && m.took ? `, ${plural(n, 'step')}` : ''), isOpen).replace('>', ` data-i="${i}"${n ? '' : ' disabled'}>`) : '';
    const plan = m.mode === 'plan' && !m.team && last && !running() && listy(m.text), ps = plan ? planSteps(m.text) : 0;
    const body = plan ? `<div class="cn-plan"><h4>${ps ? `Plan, ${plural(ps, 'step')}` : 'The plan'}</h4><div class="cx-md md">${reply(m.text)}</div>${off() ? '' : `<div class="f">${btn('Build This Plan', { kind: 'dark', attrs: 'data-a="build"' })}${btn('Change It', { attrs: 'data-a="replan"' })}</div>`}</div>` : m.text ? `<div class="cx-md md">${reply(m.text)}</div>` : '';
    const nx = m.next && last && !running() ? `${m.next.recap && !String(m.text).includes(m.next.recap) ? `<p class="cn-recap">${esc(m.next.recap)}</p>` : ''}${m.next.actions?.length ? `<div class="cn-next">${m.next.actions.map((a, j) => btn(a.label, { attrs: `data-a="next" data-i="${i}" data-j="${j}" title="${esc(a.message)}"` })).join('')}</div>` : ''}` : '';
    return `<div class="cx-a" data-ai="${i}">${whoAv(A, m.agent)}<div class="cx-ab">${whoLine(m.agent, clock(m.time), m.team ? `${mName(m)} ${TEAM[m.team.stage] || ''}` : '', usage(m).join(', '))}${did}${isOpen && n ? stepsHtml(l, k) : ''}${body}${m.state === 'stopped' ? `<div class="cx-end stopped">${icon('x')}<span>You stopped it here</span></div>` : ''}${(m.outputs || []).map(artRow).join('')}${m.savedTo ? `<div class="cn-file cn-made">${icon('folder')}<span>Saved in ${esc(base(m.savedTo))}</span>${W.pc.here ? sm('Open the Folder', { kind: 'ghost', attrs: 'data-a="results"' }) : ''}</div>` : ''}${m.files?.length ? filesCard(m.files, m.stat, { undo: !!m.versionId && !off() && !running(), all: open.has('f' + i) }).replace(/data-a="/g, `data-i="${i}" data-a="`) : ''}${sources(m, i)}${nx}<div class="cx-acts">${act('copy', 'Copy', 'copy', i)}${off() || running() ? '' : act('refresh', 'Try again', 'retry', i) + act('forward', 'Fork from here', 'fork', i)}${act('more', 'More', 'more', i)}</div></div></div>`;
  };
  const noteHtml = m => `<div class="cx-line cn-note1">${icon('note')}<span>${esc(alone(m.text))}</span>${m.link?.chatId ? `<a class="btn btn-ghost btn-sm" href="${link(A, m.link.projectId || W.p.id, m.link.chatId)}"><span>Open It</span></a>` : ''}</div>`;

  // ---------- the work that is going on now ----------
  const approval = (e, run) => {
    const who = whoName(A, run.view.agent);
    if (e.status !== 'pending') return `<div class="cx-line">${icon(e.status === 'denied' ? 'x' : 'check', e.status === 'denied' ? 'neg' : 'pos')}<span>${e.status === 'denied' ? `You said no. ${esc(who)} goes on without it.` : 'You said yes'}, ${esc(cut(e.detail || e.title, 90))}</span></div>`;
    const t = e.kind === 'command' ? `${who} wants to run a command` : e.kind === 'file' ? `${who} wants to change a file` : e.title, L = e.labels || {};
    return `<div class="cx-appr" data-ev="${e.key}"><div class="cx-appr-h"><span class="icbox" data-tone="cau">${icon('key')}</span><span class="two"><span>${esc(t)}</span><small data-asked="${e.time || Date.now()}">Asked just now</small></span></div><pre class="cx-log">${esc(e.detail || '')}</pre>${e.title && e.title !== t && !/^(Allow|Apply) .*\?$/.test(e.title) ? `<p>${esc(alone(e.title.replace(/\?$/, '')))}</p>` : ''}<div class="cx-appr-a">${btn(L.accept && L.accept !== 'Approve' ? L.accept : 'Approve Once', { kind: 'dark', attrs: `data-a="yes" data-d="accept" data-r="${run.id}" data-k="${e.key}"` })}${btn(L.acceptForSession || 'Allow for This Chat', { attrs: `data-a="yes" data-d="acceptForSession" data-r="${run.id}" data-k="${e.key}"` })}${btn(L.decline || 'Deny', { kind: 'ghost', attrs: `data-a="yes" data-d="decline" data-r="${run.id}" data-k="${e.key}"` })}</div></div>`;
  };
  const question = (e, run) => {
    if (e.status !== 'pending') return `<div class="cx-line">${icon(e.status === 'answered' ? 'check' : 'x', e.status === 'answered' ? 'pos' : '')}<span>${e.status === 'answered' ? esc((e.questions || []).map(q => `${cut(q.question, 80)} ${q.secret ? 'You answered' : (e.answers?.[q.id] || []).join(', ') || 'No answer'}`).join(' / ')) : 'The question was taken back'}</span></div>`;
    return `<div class="cn-plan" data-q="${e.key}" data-r="${run.id}">${(e.questions || []).map((q, n) => `<div data-qid="${esc(q.id)}"><h4>${esc(q.question)}</h4>${q.options?.length ? `<div class="cn-opts" role="${q.multi ? 'group' : 'radiogroup'}">${q.options.map(x => radio(`q${n}`, x.label, x.label, x.description, false).replace('data-radio=', `data-a="opt"${q.multi ? ' data-multi' : ''} data-radio=`)).join('')}</div>` : ''}${q.other || !q.options?.length ? `<div class="cn-opts"><input class="input" type="${q.secret ? 'password' : 'text'}" autocomplete="off" data-other placeholder="${q.options?.length ? 'Or write your own answer' : 'Your answer'}" aria-label="${esc(q.question)}"></div>` : ''}</div>`).join('')}<div class="f">${btn('Answer', { kind: 'dark', attrs: 'data-a="answer"' })}${btn('You Decide', { kind: 'ghost', attrs: 'data-a="decide"' })}</div></div>`;
  };
  const liveHtml = run => {
    const v = run.view, ev = [...run.events.values()], parts = []; let g = [];
    const flush = end => { if (!g.length) return; const k = 'r' + run.id + ':' + g[0].key, l = g; g = []; if (!end || open.has(k)) { const isOpen = open.has(k); parts.push(`${didBtn(sum(l), isOpen).replace('>', ` data-k="${k}">`)}${isOpen ? stepsHtml(l, k) : ''}`); return; }
      const cutAt = Math.max(0, l.length - 4), before = l.slice(0, cutAt); parts.push(`${before.length ? didBtn(sum(before), false).replace('>', ` data-k="${k}">`) : ''}${stepsHtml(l.slice(cutAt), k)}`); };
    const live2 = ev.filter(e => !['plan', 'next'].includes(e.type)), lastStep = live2.length && STEPS.has(live2[live2.length - 1].type);
    for (const e of live2) {
      if (STEPS.has(e.type)) { if (e.type !== 'thinking' || e.text || e.took > 900) g.push(e); continue; } flush(false);
      if (e.type === 'message' && e.text) parts.push(`<div class="cx-md md">${reply(e.text)}</div>`);
      else if (e.type === 'approval') parts.push(approval(e, run)); else if (e.type === 'question') parts.push(question(e, run));
      else if (e.type === 'error') parts.push(`<div class="cn-errc"><span class="icbox" data-tone="neg">${icon('warn')}</span><span class="two"><span>${esc(alone(e.text))}</span></span></div>`);
      else if (e.type === 'steer') parts.push(`<div class="cx-u"><div class="cx-bub"><p>${esc(e.text)}</p></div>${e.queued ? '<div class="cx-steer"><span>Waits for this to finish</span></div>' : ''}</div>`);
      else if (e.type === 'output') parts.push(artRow(e.slug)); else if (e.type === 'chapter') parts.push(`<div class="cn-divd">${esc(e.title)}, ${clock(e.time)}</div>`);
    }
    flush(lastStep && !run.done);
    if (!parts.length) parts.push(`<p class="cn-now">${ring(14)}<span>${esc(now(run))}</span></p>`);
    return parts;
  };
  // what it does right now, in a few words (an answer can take seconds with nothing new to show)
  const now = run => {
    const v = run.view, ev = [...run.events.values()]; if (v.state === 'waiting') return 'Waits for your yes';
    const name = modelName(find(comp.models(), v)?.name || String(v.actualModel || v.engine?.model || v.model || '').split('::').pop() || { claude: 'Claude', codex: 'GPT', gemini: 'Gemini' }[v.provider]);
    const e = [...ev].reverse().find(x => ['command', 'file', 'tool'].includes(x.type) && x.status === 'running'); if (e) { const s = stepOf(e); return cut(s.name + (s.sub && e.type !== 'command' ? ' ' + s.sub : ''), 70); }
    const l = ev[ev.length - 1]; if (!l) return `Starting ${name}`; if (Date.now() - (l.time || Date.now()) > 8000) return `Waiting for ${name}`; return l.type === 'thinking' ? 'Thinking' : l.type === 'message' && !l.final ? 'Writing' : 'Working';
  };
  const planOf = run => [...run.events.values()].filter(e => e.type === 'plan' && e.items?.length).pop();
  const step = () => { const run = live()[0]; if (!run) return ''; if (run.view.state === 'waiting') return 'Waits for your yes'; const p = planOf(run), n = p ? Math.min(p.items.length, p.items.filter(i => i.status === 'completed').length + 1) : 0, cur = p?.items.find(i => i.status === 'inProgress'); return p ? `${cut(cur?.text || now(run), 60)}, step ${n} of ${p.items.length}` : now(run); };
  let barShown = '';
  const drawRun = () => {
    if (!runbar) return; const run = live()[0], show = run && run.view.state !== 'waiting'; runbar.hidden = !show; if (!show) { barShown = ''; return; }
    const p = planOf(run), n = p ? Math.min(p.items.length, p.items.filter(i => i.status === 'completed').length + 1) : 0, cur = p?.items.find(i => i.status === 'inProgress'), isOpen = p && open.has('bar'), many = live().length;
    const h = `<div class="cx-rb" data-state="work"><div class="cx-rb-h"><span class="cx-rb-i">${ring(16)}</span><span class="two"><span>${many > 1 ? `${many} at work` : p ? `Working, step ${n} of ${p.items.length}` : 'Working'}</span><small>${esc(p ? cut(cur?.text || now(run), 90) : now(run))}</small></span><span class="cx-rb-r"><span class="num" data-t0="${run.view.startedAt || run.t0}"></span>${p ? ib(isOpen ? 'down' : 'up', isOpen ? 'Close the checklist' : 'Open the checklist', 'cx-rb-x', 'data-a="list"') : ''}</span></div>${isOpen ? `<div class="cx-rb-b"><p>Code’s checklist</p><ul>${p.items.map(i => `<li data-s="${i.status === 'inProgress' ? 'in_progress' : i.status}">${i.status === 'completed' ? icon('check', 'pos') : i.status === 'inProgress' ? ring(14) : '<span class="cx-todo-o"></span>'}<span>${esc(i.text)}</span></li>`).join('')}</ul></div>` : ''}</div>`;
    if (h !== barShown) runbar.innerHTML = barShown = h; tickTimes();
  };
  const tickTimes = () => { host.querySelectorAll('[data-t0]').forEach(n => { n.textContent = took(Math.max(0, Date.now() - +n.dataset.t0)); }); host.querySelectorAll('[data-asked]').forEach(n => { const ms = Date.now() - +n.dataset.asked; n.textContent = ms < 5000 ? 'Asked just now' : `Asked ${dur(ms)} ago`; }); };

  // ---------- painting: a part is drawn again only when its words changed, so an open step, a typed answer and a selection stay ----------
  const paint = () => {
    if (gone || !host.isConnected) return; comp.draw();
    if (fresh) { drawKinds(); return; }
    if (offEl) { offEl.hidden = !off(); if (off()) offEl.innerHTML = `${icon('laptop')}<span>${esc(pcName(W.pc))} ${W.pc.off ? 'is not open to a browser' : `is off since ${esc(String(when(W.pc.last)).replace(/^Yesterday/, 'yesterday'))}`}. You can read everything, and what you send now starts when it is on again.</span>`; }
    const items = [], l = msgs(), at = l.length - 1;
    if (!d) items.push(['wait', err ? `<div class="cn-mid"><span class="icbox" data-tone="neg">${icon('warn')}</span><b>This chat did not open</b><small>${esc(alone(err.message))}</small><div class="cn-row">${btn('Try Again', { attrs: 'data-a="reload"' })}</div></div>` : `<div class="cn-mid" role="status">${preMark(32)}<b>Opening the chat</b></div>`]);
    else if (!l.length && !runs.size) items.push(['none', mid('chat', W.c?.temporary ? 'A temporary chat' : 'Nothing is said here yet', W.c?.temporary ? 'It goes away when you open another chat, and no copy is kept' : NEXT[W.c?.id]?.parent ? 'Ask here what you want to know, the other chat goes on' : '')]);
    if (d?.from > 0) items.push(['more', `<div class="cx-earlier">${btn('Show Earlier', { cls: 'btn-sm', attrs: 'data-a="earlier"' })}</div>`]);
    l.forEach((m, i) => { const n = m.i ?? i; if (m.role !== 'user') for (const c of m.chapters || []) items.push([`c${n}:${c}`, `<div class="cn-divd" data-chapter="${esc(c)}">${esc(c)}, ${clock(m.time)}</div>`]); items.push(['m' + n, m.role === 'user' ? userHtml(m, i) : m.role === 'note' ? noteHtml(m) : aiHtml(m, i, i === at)]); });
    const lr = [...runs.values()].filter(x => !x.kept), drafts = lr.filter(x => x.view.draft), rest = lr.filter(x => !x.view.draft);
    if (drafts.length) items.push(['drafts', `<div class="cx-a">${whoAv(A, '')}<div class="cx-ab">${whoLine('', 'Now')}<p class="cn-cl">${plural(drafts.length, 'model')} work side by side</p><div class="cn-cmp">${drafts.map(x => `<div><div class="h">${modelLogo({ id: x.view.model, harness: x.view.provider, name: mName(x.view) }, 20)}<span>${esc(mName(x.view))}</span>${x.done ? icon('check', 'pos') : ring(14)}</div><div class="t">${liveHtml(x).slice(-3).join('')}</div></div>`).join('')}</div></div></div>`]);
    for (const x of rest) { items.push(['w' + x.id, `<div class="cx-a cn-live">${whoAv(A, x.view.agent)}<div class="cx-ab" data-run="${x.id}">${whoLine(x.view.agent, 'Now', x.view.team ? `${mName(x.view)} ${DOES[x.view.team.stage] || ''}` : '')}</div></div>`]); }
    // the last message has no answer and nothing works on it: the computer or Code was restarted in between
    const z = l[at]; if (z?.role === 'user' && !z.tmp && !z.steered && !runs.size && !W.c?.busy && !off() && Date.now() - z.time > 20000 && !(W.pc.waiting || []).some(m => m.chatId === W.c?.id)) items.push(['cut', errHtml({ role: 'error', time: z.time, text: 'The computer or Code was restarted before the answer came' }, at, true)]);
    if (other && d && !running() && !off()) items.push(['other', otherHtml(other)]);
    const end = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 140;
    patch(tin, items, els);
    for (const x of rest) { const box = tin.querySelector(`[data-run="${x.id}"]`); if (box) patch(box, liveHtml(x).map((h, n) => ['p' + n, h]), x.els, 1); }
    if (stick || end) { thread.scrollTop = thread.scrollHeight; if (d) stick = false; }
    drawRun(); pictures();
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
  const pictures = () => { if (off()) return; tin.querySelectorAll('[data-up]').forEach(async b => { const id = b.dataset.up; if (blobs.has(id)) return; blobs.set(id, {}); try { const u = await C.blob(W.pc, '/upload?id=' + id); if (gone) return URL.revokeObjectURL(u); blobs.get(id).url = u; paint(); } catch (e) { /* the picture is not on the computer any more: its icon stays */ } }); };

  // ---------- reading and following ----------
  async function load() {
    if (!W.c) return; const n = ++seq, id = W.c.id;
    try {
      const x = await C.chat(W.pc, W.p.id, id, all ? 4000 : 400); if (gone || n !== seq) return;
      const tmp = msgs().filter(m => m.tmp && !(x.messages || []).some(k => k.role === 'user' && k.text === m.text && k.time >= m.time - 60000));
      d = { ...x, messages: [...(x.messages || []), ...tmp] }; err = null; remember(id, d); seen = W.c.mark ?? null;
      for (const v of x.runs || []) follow(v); for (const [k, run] of runs) if (run.done) runs.delete(k);
      if (msgs().some(m => m.outputs?.length) && !titles && W.pc.on) { titles = {}; api('/outputs?projectId=' + W.p.id).then(y => { for (const a of y.outputs || []) titles[a.slug] = a.title; paint(); }).catch(() => {}); }
      if (W.c.unread && W.pc.on && document.visibilityState === 'visible') api('/chat/seen', { projectId: W.p.id, chatId: id }).then(() => C.refresh()).catch(() => {});
    } catch (e) { if (gone || n !== seq) return; if (!d) err = e; }
    paint(); look();
  }
  async function follow(view) {
    if (!view?.id || runs.has(view.id)) return; const run = { id: view.id, view, events: new Map(), after: 0, t0: Date.now(), done: false, els: new Map() }; runs.set(view.id, run); stick = true; paint();
    let bad = 0;
    while (!gone) {
      try { const v = await api(`/agent?id=${run.id}&after=${run.after}`); if (gone) return; bad = 0; run.after = v.seq; run.view = { ...v, team: v.team || view.team, draft: v.draft || view.draft }; for (const e of v.events || []) run.events.set(e.key, e); if ((v.events || []).length) paint(); else drawRun(); if ((v.events || []).some(e => e.type === 'file' && e.status === 'completed')) panel.changed?.(); if (!['running', 'waiting'].includes(v.state)) break; }
      catch (e) { if (gone) return; if (e.status === 404 || ++bad >= 5) break; await new Promise(k => setTimeout(k, 1500)); continue; }
      o.state?.(); await new Promise(k => setTimeout(k, run.view.state === 'waiting' ? 900 : W.pc.here ? 650 : 1200));
    }
    run.done = true; C.touch(W.pc); await C.refresh().catch(() => {}); if (gone) return; await load(); runs.delete(run.id); paint(); o.state?.(); panel.changed?.(true);
    if (!running() && run.view.state === 'complete') { const [x, ...rest] = queue(); if (x) { setQueue(rest); await send({ ...x, how: null }); } }
  }

  // ---------- sending ----------
  async function send(p) {
    const { pc, p: pr } = W, text = p.text;
    // no internet: it waits over the box and goes out by itself when the connection is back
    if (!navigator.onLine && !W.c) { A.toast('There is no internet. What you wrote stays in the box', 'neg'); return false; }
    if (!navigator.onLine) { setQueue([...queue(), { ...p, how: null, net: true }]); comp.draw(); return true; }
    if (!pc.on) {
      if (p.attachments?.length) { A.toast('Files can only be sent while the computer is on', 'neg'); return false; }
      const x = await A.act(null, () => C.wait(pc, { projectId: pr.id, chatId: W.c?.id || '', prompt: text, provider: p.provider || 'aqeelos', model: p.model || '', effort: p.effort || '', mode: p.mode, agents: p.agents, agent: p.agents?.[0] || '', kind: kind || '' }), `It starts when ${pcName(pc)} is on`); paint(); return x === undefined ? false : true;
    }
    if (running()) {
      if (p.how === 'queue') { setQueue([...queue(), { text, attachments: p.attachments, provider: p.provider, model: p.model, effort: p.effort, agents: p.agents, mode: p.mode, multi: 'single' }]); comp.draw(); return true; }
      const run = live()[0], ok = await A.act(null, () => api('/agent/steer', { id: run.id, prompt: text }).then(() => true)); return ok === undefined ? false : true;
    }
    // "# a note" is kept with what Code knows about the project, nothing is sent
    if (/^#(?!#)\s*\S/.test(text) && !p.attachments?.length) return note(text.replace(/^#\s*/, ''));
    let c = W.c, k = kind || NEXT[c?.id]?.kind || '';
    if (p.multi !== 'single' && p.attachments?.length) { A.toast('A team and a comparison take no files yet. Send them to one model.', 'neg'); return false; }
    try {
      if (!c) { c = await api('/chat', { projectId: pr.id }); comp.became(c.id); }
      if (k === 'task' && fresh && pc.here && !await resultsFolder(c.id)) { o.started(c.id); return true; }
      const m = { role: 'user', text, time: Date.now(), attachments: p.attachments, tmp: true };
      if (fresh) remember(c.id, { messages: [m], from: 0 }); else { d ??= { messages: [], from: 0 }; d.messages.push(m); stick = true; paint(); }
      const at = { projectId: pr.id, chatId: c.id, prompt: text, mode: p.mode, attachments: p.attachments || [] }, parent = NEXT[c.id]?.parent; let views;
      if (p.multi === 'compare') views = (await api('/compare', { ...at, variants: p.crew })).runs.map(x => ({ ...x, chatId: c.id, projectId: pr.id, draft: true, state: 'running' }));
      else if (p.multi === 'team') views = (await api('/team', { ...at, prompt: text + (p.images ? `\n\n(For any images, ask ${A.agentName(p.images)} through aqeelos_ask.)` : ''), planner: p.crew[0], builder: p.crew[1] })).runs.map(x => ({ ...x, team: { stage: x.stage }, chatId: c.id, projectId: pr.id, state: 'running' }));
      else views = [await api('/agent', { ...at, provider: p.provider, model: p.model, effort: p.effort, agent: p.agents?.[0] || '', agents: p.agents || [], ...(k ? { kind: k } : {}), ...(parent ? { parentChatId: parent } : {}) })];
      delete NEXT[c.id];
      if (fresh) { remember(c.id, { messages: [m], from: 0, runs: views }); await C.refresh().catch(() => {}); o.started(c.id); return true; }
      for (const v of views) follow(v); C.refresh().catch(() => {}); return true;
    } catch (e) { A.toast(alone(e.message), 'neg'); if (d) d.messages = d.messages.filter(x => !x.tmp); paint(); if (fresh && c) { store.set('aq3-cn-draft:' + c.id, text); C.refresh().catch(() => {}); o.started(c.id); } return false; }
  }
  const stop = () => A.act(null, () => Promise.all(live().map(x => api('/agent/stop', { id: x.id }))));
  const say = (text, extra) => comp.send(text, extra);
  async function note(t) {
    if (!await A.confirm({ title: 'Keep this with the project?', body: `“${cut(t, 200)}” goes into what Code knows about ${W.p.name}, and it reads that every time.`, yes: 'Keep It', no: 'Cancel' })) return false;
    const q = `/file?projectId=${W.p.id}&path=AGENTS.md`;
    return await A.act(null, async () => { let s = '# Instructions for AI\n'; try { s = (await api(q)).content; } catch (e) { if (e.status !== 404 && !/not found|no such/i.test(e.message)) throw e; } const nl = s.includes('\r\n') ? '\r\n' : '\n'; s = s.replace(/\s*$/, '') + nl + (/(^|\n)## Notes\s*(\r?\n|$)/.test(s) ? '' : nl + '## Notes' + nl + nl) + '- ' + t.replace(/\s+/g, ' ') + nl; await api('/file', { projectId: W.p.id, path: 'AGENTS.md', content: s }); return true; }, 'Code knows it now') || false;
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
  function goBack(i) {
    const m = msgs()[i]; if (!m) return; const vs = (d.versions || []), after = msgs().slice(i).filter(x => x.files?.length), n = new Set(after.flatMap(x => x.files)).size;
    win({ title: `Go back to before “${cut(m.text, 48)}”?`, text: n ? `${plural(n, 'file')} ${n === 1 ? 'goes' : 'go'} back to how ${n === 1 ? 'it was' : 'they were'} at ${clock(m.time)}. You can undo this in Changes.` : 'Your message goes back into the box, so you can change it and send it again.', body: col(check('chat', 'Take away what was said after it', true) + (n ? check('code', 'Put the files back', true) : '')), acts: cancel + btn('Go Back', { kind: 'dark', attrs: 'data-go' }),
      wire(box, end, v) { box.querySelector('[data-go]').onclick = async e => { const conv = v('chat'), code = !!v('code'); if (!conv && !code) return A.toast('Pick at least one', 'neg'); const x = await A.act(e.currentTarget, () => api('/chat/rewind', { projectId: W.p.id, chatId: W.c.id, index: m.i ?? i, code, conversation: conv })); if (!x) return; end(); if (conv) { d = null; stick = true; comp.setText(x.prompt || ''); } await C.refresh(); await load(); panel.changed?.(true); A.toast(x.restored ? `Back, with ${plural(x.restored, 'change')} undone` : 'Back to before that message'); }; } });
  }
  const promptOf = i => { for (let k = i; k >= 0; k--) if (msgs()[k].role === 'user' && !msgs()[k].steered) return msgs()[k]; return null; };
  const again = (i, c) => { const u = promptOf(i); if (!u) return; const m = msgs()[i], x = c || (m.provider && find(comp.models(), { provider: m.provider, model: m.model === 'default' ? '' : m.model }) ? { provider: m.provider, model: m.model === 'default' ? '' : m.model || '', effort: m.effort || '' } : {}); say(u.text, { ...x, attachments: u.attachments || [], multi: 'single' }); };
  function answerMenu(b, i) {
    const m = msgs()[i], no = off() || running();
    listMenu(b, [{ label: 'Copy', icon: 'copy', run: () => copy(A, m.text, 'Copied') }, { label: 'Try Again', icon: 'refresh', disabled: no, run: () => again(i) },
      { label: 'Try Another Model', icon: 'cpu', more: true, disabled: no, run: () => listMenu(b, [{ head: 'Try it with' }, ...comp.models().filter(x => !x.off && !(x.provider === m.provider && x.id === m.model)).slice(0, 12).map(x => ({ label: modelName(x.name), lead: modelLogo(x, 20), run: () => again(i, { provider: x.provider, model: x.id, effort: x.provider === 'claude' ? '' : x.defaultEffort || '' }) }))], { width: 280 }) },
      { label: 'Save as a Skill', icon: 'sparkle', disabled: no, run: () => asSkill() }, { label: 'Ask on the Side', icon: 'chat', disabled: off(), run: () => X.aside(W.pc, W.p, W.c) }, { label: 'Fork From Here', icon: 'forward', disabled: no, run: () => X.fork(W.pc, W.p, W.c, m.i ?? i) }, '-',
      { label: 'Go Back to Before This', icon: 'undo', disabled: no || !promptOf(i), run: () => goBack(msgs().indexOf(promptOf(i))) }, '-', { head: usage(m).join(', ') }], { width: 280, cls: 'cn-ansmenu', label: 'More for this answer' });
  }
  async function asSkill() {
    const name = await A.prompt({ title: 'Save as a skill', label: 'Name of the skill', value: '' }); if (!name) return; const s = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'skill';
    say(`Turn the workflow in this chat into a reusable skill: write .claude/skills/${s}/SKILL.md with front matter (name: ${s}, description: one line on when to use it) followed by clear, general steps someone could follow next time. Do not change anything else.`);
  }
  function cmd(n) {
    if (n === 'new') return A.go(link(A, W.p.id, 'new')); if (n === 'settings') return A.go(A.href('code', 'settings')); if (n === 'usage') return A.go(A.href('models', 'usage')); if (n === 'help') return A.search ? A.search() : A.openSearch?.(); if (n === 'doctor') return A.go(A.href('code', 'settings') + '?check=1');
    if (n === 'review') return say('Review the uncommitted changes in this project (use git diff if it is a repository, otherwise the most recent changes). Report concrete bugs, risks and fixes with file and line references, most severe first. Do not change files.', { mode: 'plan' });
    if (n === 'init') return say('Look through this project and write an AGENTS.md at its root: what the project is, how it is structured, how to run and test it, and conventions to follow. Keep it short and factual.');
    if (n === 'instructions') return panel.file('AGENTS.md', '# Instructions for AI\n\nDescribe this project and how to work in it.\n');
    if (!W.c || !msgs().length) return A.toast('Send a message first', 'neg');
    if (n === 'fork') return X.fork(W.pc, W.p, W.c); if (n === 'goal') return X.goal(W.pc, W.p, W.c); if (n === 'compact') return compact(comp.choice().m?.provider);
  }

  // ---------- presses ----------
  host.addEventListener('click', onClick);
  async function onClick(e) {
    const kd = e.target.closest('[data-kind]'); if (kd) { kind = kind === kd.dataset.kind ? '' : kd.dataset.kind; drawKinds(); comp.draw(); comp.focus(); return; }
    const id = e.target.closest('[data-idea]'); if (id) { const t = kindOf(kind).ideas[+id.dataset.idea][1], m = /\[[^\]]+\]/.exec(t); comp.setText(t); if (m) host.querySelector('textarea').setSelectionRange(m.index, m.index + m[0].length); return; }
    const cc = e.target.closest('[data-copy-code]'); if (cc) return copy(A, cc.closest('.cx-code').querySelector('code').textContent, 'Copied');
    const pic = e.target.closest('[data-up],[data-pic]'); if (pic) { const l = [...host.querySelectorAll('[data-up],[data-pic]')].map(b => ({ b, url: b.dataset.pic || blobs.get(b.dataset.up)?.url, name: b.dataset.name })).filter(x => x.url), at = l.findIndex(x => x.b === pic); if (at >= 0) lightbox(l, at); return; }
    const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; const a = b.dataset.a, i = +b.dataset.i, m = msgs()[i], tg = k => { open.has(k) ? open.delete(k) : open.add(k); paint(); };
    if (a === 'did') return tg(b.dataset.k || 'm' + i); if (a === 'src') return tg('s' + i); if (a === 'allfiles') return tg('f' + i); if (a === 'list') return tg('bar');
    if (a === 'step') { const s = b.closest('[data-step]'); if (s.querySelector('.cx-step-b') || b.hasAttribute('aria-expanded')) return tg(s.dataset.step); if (b.dataset.f) return panel.file(b.dataset.f); return; }
    if (a === 'copy') return copy(A, m.text, 'Copied'); if (a === 'ucopy') return copy(A, m.text, 'Copied'); if (a === 'back') return goBack(i); if (a === 'retry') return again(i); if (a === 'fork') return X.fork(W.pc, W.p, W.c, m.i ?? i); if (a === 'more') return answerMenu(b, i);
    if (a === 'next') { const x = m.next.actions[+b.dataset.j]; return /^publish( it| this)?$/i.test(x.label) ? X.publish(W.pc, W.p) : say(x.message); }
    if (a === 'review') return panel.changes(m?.versionId); if (a === 'file') return panel.changes(m?.versionId, b.dataset.f); if (a === 'art') return panel.art(b.dataset.s); if (a === 'results') return A.act(b, () => api('/results/reveal', { projectId: W.p.id, chatId: W.c.id }));
    if (a === 'undo') { if (!await A.confirm({ title: 'Undo these changes?', body: `${plural(m.files.length, 'file')} ${m.files.length === 1 ? 'goes' : 'go'} back to how ${m.files.length === 1 ? 'it was' : 'they were'} before this answer. You can undo this in Changes.`, yes: 'Undo Them', no: 'Cancel' })) return; if (await A.act(null, async () => { await api('/restore', { projectId: W.p.id, versionId: m.versionId }); return true; }, 'Undone')) panel.changed?.(true); return; }
    if (a === 'keep') {
      const go = f => api('/compare/keep', { projectId: W.p.id, chatId: W.c.id, compareId: m.compare.id, key: b.dataset.k, ...(f ? { force: true } : {}) }); b.disabled = true;
      try {
        try { await go(); } catch (er) {   // files that changed in the project since then are not written over without asking
          if (!/Keep this version anyway/.test(er.message)) throw er; if (!await A.confirm({ title: 'Some files changed since then', body: er.message.replace(/ Keep this version anyway\?$/, '') + ' Keeping this one writes over them.', yes: 'Keep It Anyway', no: 'Cancel', danger: true })) { b.disabled = false; return; } await go(true); }
        A.toast('Kept. The files are in your project now.'); await load(); panel.changed?.(true);
      } catch (er) { b.disabled = false; A.toast(alone(er.message), 'neg'); }
      return;
    }
    if (a === 'build') { await comp.setMode(comp.before() === 'plan' ? 'ask' : comp.before()); return say('Go ahead and implement the plan above.', { mode: comp.mode() }); } if (a === 'replan') return comp.focus();
    if (a === 'other') { const o = other; other = null; paint(); api('/outside', { projectId: W.p.id }).catch(() => {}); return o.git ? panel.open('changes') : panel.file(o.files[0]); }
    if (a === 'reload') { err = null; d = null; paint(); return load(); } if (a === 'earlier') { all = true; const h = thread.scrollHeight; await load(); thread.scrollTop = thread.scrollHeight - h; return; }
    if (a === 'yes') { const box = b.closest('.cx-appr'); box.querySelectorAll('button').forEach(x => { x.disabled = true; }); try { await api('/agent/decide', { id: b.dataset.r, approval: +b.dataset.k || b.dataset.k, decision: b.dataset.d }); } catch (er) { A.toast(alone(er.message), 'neg'); box.querySelectorAll('button').forEach(x => { x.disabled = false; }); } return; }
    if (a === 'opt') { const on = b.getAttribute('aria-checked') === 'true'; if (!b.hasAttribute('data-multi')) b.closest('.cn-opts').querySelectorAll('[data-radio]').forEach(x => x.setAttribute('aria-checked', 'false')); b.setAttribute('aria-checked', String(b.hasAttribute('data-multi') ? !on : true)); return; }
    if (a === 'answer' || a === 'decide') {
      const box = b.closest('[data-q]'), answers = {}; let empty = false;
      box.querySelectorAll('[data-qid]').forEach(q => { const l = [...q.querySelectorAll('[aria-checked="true"]')].map(x => x.dataset.v), t = q.querySelector('[data-other]')?.value.trim(); if (t) l.push(t); if (!l.length) empty = true; answers[q.dataset.qid] = a === 'decide' ? ['You decide'] : l; });
      if (empty && a === 'answer') return A.toast('Pick an answer, or press You Decide', 'neg'); b.disabled = true; try { await api('/agent/answer', { id: box.dataset.r, question: isNaN(box.dataset.q) ? box.dataset.q : +box.dataset.q, answers }); } catch (er) { b.disabled = false; A.toast(alone(er.message), 'neg'); }
    }
  }
  const later = async () => { const l = queue(), x = l.find(q => q.net); if (!x || gone || !navigator.onLine || running()) return; setQueue(l.filter(q => q !== x)); comp.draw(); await send(x); };
  const net = () => { offAt = navigator.onLine ? 0 : offAt || Date.now(); comp.draw(); if (!offAt) setTimeout(later, 1500); }; addEventListener('online', net); addEventListener('offline', net); addEventListener('focus', look);
  const clockT = setInterval(tickTimes, 1000);

  // ---------- start ----------
  const nx = NEXT[W.c?.id || 'new']; if (nx) { kind = nx.kind || ''; if (nx.agent && A.ids[nx.agent]) store.set('aq3-cn-agents:' + W.p.id, [nx.agent]); if (!W.c) delete NEXT.new; }
  if (d?.runs) { const l = d.runs; d = { ...d, runs: null }; for (const v of l) follow(v); }
  paint(); load().then(later); if (nx?.text) { const m = /\[[^\]]+\]/.exec(nx.text); comp.setText(nx.text); if (m) host.querySelector('textarea').setSelectionRange(m.index, m.index + m[0].length); } else if (!A.phone()) comp.focus(); comp.grow();

  return {
    // the list was read again: what is known about this chat changed (its name, a run started somewhere else, the computer went off)
    known(w) { const was = W; W = w; if (W.c && ((W.c.mark != null && W.c.mark !== seen && !running() && seen != null) || (W.c.busy && !running()) || was.pc.on !== W.pc.on)) { seen = W.c.mark; load(); } else { comp.draw(); if (was.pc.on !== W.pc.on || !d) paint(); } },
    chapters: () => [...(tin?.querySelectorAll('[data-chapter]') || [])].map(n => [n.dataset.chapter, () => n.scrollIntoView({ block: 'start', behavior: 'smooth' })]),
    // the last question and its answer, or what Code does now, for the column beside an editor (code-full.js)
    recent() { const l = msgs(), u = [...l].reverse().find(m => m.role === 'user'), run = live()[0], a1 = lastA(); return { you: u?.text, agent: run ? run.view.agent : a1?.agent, now: run ? step() : '', text: !run && a1 && (!u || a1.time >= u.time) ? a1.text : '', time: a1 ? clock(a1.time) : '' }; },
    // every command Code ran in this chat with what it printed, for the Terminal tab
    commands: () => [...msgs().flatMap(kept).filter(x => (x.t || x.type) === 'command').map(x => ({ command: x.command, out: x.out ?? x.output ?? '', code: x.code ?? x.exitCode, on: false })), ...live().flatMap(r => [...r.events.values()].filter(e => e.type === 'command').map(e => ({ command: e.command, out: e.output || '', code: e.exitCode, on: e.status === 'running' })))],
    side: comp.side, press: e => comp.press(e), tell: t => comp.tell(t),
    step, say, point: p => comp.point(p), text: t => comp.setText(t), add: f => comp.add(f), focus: () => comp.focus(), running, lastA,
    leave() { gone = true; clearInterval(clockT); fit?.disconnect(); removeEventListener('online', net); removeEventListener('offline', net); removeEventListener('focus', look); host.removeEventListener('click', onClick); comp.destroy(); for (const b of blobs.values()) if (b.url) URL.revokeObjectURL(b.url); },
  };
}
