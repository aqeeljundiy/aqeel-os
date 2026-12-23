// Chat (boards "Apps10 aqeelOS Chat": Thread, Chat list, Replies, Formatting, Composer, Run, Secrets, Start, Manage
// chats, Phone; frame boards "Live Screen" and "Browser Side Panel"). The chat list runs the full height on the left
// (New Chat, search, Chats / Scheduled runs / All, pinned and day groups, Manage chats at the foot); the open chat fills
// the rest under the header bar, which carries the agent's screen, my browser, the agent picker and the chat's menu.
// Addresses: #/chat (a new chat with the last agent; the list on a phone), #/chat/<agent>/<chat id>, #/chat/<agent>/new,
// #/chat/manage. The parts live in chat-thread.js (one chat), chat-composer.js, chat-md.js, chat-screen.js,
// chat-manage.js and chat-ui.js. Chats come from each agent's engine (/hapi /sessions); rename PATCH /hapi /sessions/<id>,
// delete DELETE /gapi /api/sessions/<id> (else /hapi), fork POST /gapi /api/sessions/<id>/fork, export /hapi /sessions/<id>/export.
import { icon } from '../icons.js';
import { esc, when, sentence, n0, plural, listWords } from '../fmt.js';
import { plainTitle } from './chat-people.js';
import { empty, preCard, tag, tryAgain, didNotLoad } from '../ui.js';
import { chLogo, kindOf, kindName } from '../cues.js';
import { AUTO, srcName, listMenu, menu, row, ring, cssReady, stepInfo } from './chat-ui.js';
import { chatsNow, stepWords } from './needs.js';
import { agentTags } from './chat-agents.js';
import { keep } from '../snap.js';
import { openChat, LIVE, liveSay, askLine, whyNot, prefetchChat } from './chat-thread.js';
import { openScreen, screenContext } from './chat-screen.js';
import { renderManage } from './chat-manage.js';

const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
const S = { rows: null, wait: null, totals: 0, scope: ls.get('aq3-chat-scope', 'chats'), q: '', agent: ls.get('aq3-chat-agent', ''), err: null, at: 0, who: ls.get('aq3-chat-who', ''), per: {} };
const strip = s => String(s || '').replace(/^\[Use these tools for this:[^\]]*\]\s*/, '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/\n?\[Attached file: [^\]]+\]/g, '').trim();
const titleOf = s => s.kd ? (s.kd.name || (s.kd.phone ? '+' + s.kd.phone.replace(/^(\d{2})(\d{3})(\d{4})(\d+)$/, '$1 $2 $3 $4') : 'A Kirimdev customer')) : sentence(plainTitle(s.title) || plainTitle(s.preview) || 'A chat with no title');
// round 5 (owner: chats were titled "kirimdev-<id>"): a Kirimdev chat is titled by the person, from the names aqeelOS saved per thread
const KD = /^kirimdev-[a-f0-9]{64}$/;
let NAMES = null, namesAt = 0;
const kdNames = async A => { if (!A.isAdmin()) return {}; if (NAMES && Date.now() - namesAt < 120e3) return NAMES; NAMES = (await A.ui('/kirimdev', { q: { names: '1' } }).catch(() => null))?.names || NAMES || {}; namesAt = Date.now(); return NAMES; };
const pinned = () => ls.get('aq3-pinned', []);
// the new version (board "05 Before and After", 23 Dec 2026): under each title the agent's last words, asked for again only when
// the chat has new messages; and which of your chats work or wait, from the box (the same answer as the menu's number)
const LAST = new Map(); let NOW = new Map();
const lastWords = async (A, a, rows) => {
  const ask = rows.filter(s => LAST.get(a + '|' + s.id)?.n !== (s.message_count ?? s.last_active)).slice(0, 80);
  const r = ask.length ? await A.ui('/chat/last', { body: { agent: a, sids: ask.map(s => s.id) } }).catch(() => null) : null;
  if (r?.last) for (const s of ask) LAST.set(a + '|' + s.id, { n: s.message_count ?? s.last_active, t: r.last[s.id] || '' });
  for (const s of rows) s.said = LAST.get(a + '|' + s.id)?.t || s.said || '';
  return !!r?.last;
};
const loadNow = async A => { const l = await chatsNow(A); if (l) NOW = new Map(l.map(x => [x.agent + '|' + x.sid, x])); return !!l; };
const seen = () => ls.get('aq3-seen', {});

// what you can do to a chat, from its row, its menu or Manage chats
export function chatActions(A, hooks = {}) {
  const ref = s => encodeURIComponent(s.id);
  return {
    async rename(s, title) {
      if (title === undefined && hooks.renameInPlace && hooks.renameInPlace(s)) return false;
      const v = title ?? await A.prompt({ title: 'Rename this chat.', label: 'Name', value: s.title || '' });
      if (!v) return false;
      const ok = await A.act(null, () => A.h(`/sessions/${ref(s)}`, s.agent, { method: 'PATCH', body: { title: v } }), 'Renamed.');
      if (ok === undefined) return false;
      s.title = v; hooks.changed && hooks.changed(s); return true;
    },
    pin(s) { const l = pinned(), k = s.agent + '|' + s.id, on = l.includes(k); ls.set('aq3-pinned', on ? l.filter(x => x !== k) : [k, ...l]); A.toast(on ? 'Unpinned.' : 'Pinned to the top of the list.'); hooks.changed && hooks.changed(s); },
    async fork(s) {
      const j = await A.act(null, () => A.g(`/api/sessions/${ref(s)}/fork`, s.agent, { body: {} }));
      const id = j && (j.session?.id || j.id);
      if (id) { A.toast('Copied into a new chat.'); S.rows = null; A.go(A.href('chat', s.agent, id)); }
    },
    async exportJson(s) {
      await A.act(null, async () => {
        const r = await A.h(`/sessions/${ref(s)}/export`, s.agent, { raw: true });
        const b = await r.blob(), u = URL.createObjectURL(b), a = document.createElement('a');
        a.href = u; a.download = (s.title || s.id).replace(/[^\w.-]+/g, '-').slice(0, 60) + '.json'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
      }, 'Exported.');
    },
    async del(s) {
      const n = s.message_count;
      if (!await A.confirm({ title: 'Delete this chat?', body: `${titleOf(s).replace(/\.$/, '')}${n != null ? ', ' + plural(n, 'message') : ''}. ${A.agentName(s.agent)} keeps what it learned.`, yes: 'Delete Chat', no: 'Cancel', danger: false })) return false;
      const ok = await A.act(null, async () => { try { await A.g(`/api/sessions/${ref(s)}`, s.agent, { method: 'DELETE' }); } catch (x) { if (x.status !== 404 && !/not.?found/i.test(x.message)) throw x; await A.h(`/sessions/${ref(s)}`, s.agent, { method: 'DELETE' }); } return true; }, 'Chat deleted.');
      if (!ok) return false;
      LIVE.delete(s.agent + '|' + s.id);
      if (S.rows) S.rows = S.rows.filter(x => !(x.id === s.id && x.agent === s.agent));
      hooks.deleted && hooks.deleted(s); return true;
    },
  };
}

// board "R6 Chat List" (21 Dec 2026, owner: the big New Chat button, Refresh, a search box and three pills "is not the most
// effective for making an app"): the list kind is a dropdown on its title, new chat a compose icon, as AI chat apps do it
export const KINDS = [['chats', 'Chats', 'Talks with your agents, from any channel.'], ['runs', 'Scheduled runs', 'What the schedules ran by themselves.'], ['all', 'All', 'Both, newest first.']];
// round 9 (board "R9 Chat Agent Filter", owner: "why are we seeing all of the chats from all of the agents? ... Isn't this
// harder to read?"): the same menu also picks whose chats show, kept on this browser in S.who ('' is every agent).
// 22 Dec 2026 (owner, circling the top bar's agent picker: "can we just make this thing ... also filter out the chat"): the
// picker and the list filter are one choice. Picking an agent in either one sets both; "All agents" (in both menus) only
// widens the list, and a chat opened from it sets the picker to that chat's agent while the list stays on every agent.
const WHO = { chats: n => `${n}'s chats`, runs: n => `${n}'s scheduled runs`, all: n => `All of ${n}'s` };
const kindLabel = A => S.who && A ? (WHO[S.scope] || WHO.chats)(A.agentName(S.who)) : (KINDS.find(k => k[0] === S.scope) || KINDS[0])[1];
const kindBtn = A => `<button class="cx-kind" type="button" data-l="kind" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(kindLabel(A))}, choose which chats show">${esc(kindLabel(A))}${icon('down', 'chev')}</button>`;
const searchWords = A => S.who ? `Search ${A.agentName(S.who)}'s ${S.scope === 'runs' ? 'scheduled runs' : 'chats'}` : 'Search chats';
const kindWord = () => S.scope === 'runs' ? 'scheduled run' : 'chat';

export async function render(A, r, el) {
  await cssReady(A, 'chat');
  if (!r.alive()) return;
  const html = document.documentElement;
  const [a0, a1] = r.arg;
  if (a0 === 'manage' && !A.agents.includes('manage')) {
    html.classList.remove('cx-on', 'cx-thread');
    return renderManage(A, r, el, chatActions(A));
  }
  let agent = a0 && A.agents.includes(a0) ? a0 : null;
  const sid = agent && a1 && a1 !== 'new' ? a1 : null;
  const phone = A.phone();
  if (!agent) agent = S.agent && A.agents.includes(S.agent) ? S.agent : A.agents[0];
  if (a0 && agent !== S.agent) { S.agent = agent; ls.set('aq3-chat-agent', agent); }
  if (S.who && !A.agents.includes(S.who)) { S.who = ''; ls.set('aq3-chat-who', ''); }   // an agent that is gone filters nothing
  // one choice: a chat of another agent (a link, a notification) moves the list to that agent; with no chat named, the list's agent leads
  if (S.who && S.who !== agent) {
    if (a0) { S.who = agent; ls.set('aq3-chat-who', agent); }
    else { agent = S.who; S.agent = agent; ls.set('aq3-chat-agent', agent); }
  }
  const showThread = !phone || !!a0;
  html.classList.add('cx-on'); html.classList.toggle('cx-thread', phone && !!a0);
  el.innerHTML = `<div class="cx${phone && showThread ? ' open' : ''}">
    <aside class="cx-list" aria-label="Chats">
      <div class="cx-lh">${kindBtn(A)}<span class="grow"></span><button class="icbtn" type="button" data-l="refresh" aria-label="Load the list again" title="Load the list again">${icon('refresh')}</button><a class="icbtn cx-compose" href="${A.href('chat', S.who || agent, 'new')}" aria-label="New chat" title="New chat">${icon('compose')}</a></div>
      <div class="cx-lt"><label class="search">${icon('search')}<input type="search" id="cx-q" placeholder="${esc(searchWords(A))}" aria-label="${esc(searchWords(A))}" autocomplete="off" value="${esc(S.q)}"></label></div>
      <div class="cx-only" id="cx-only" hidden></div>
      <div class="cx-rows" id="cx-rows"></div>
      <a class="cx-lf" href="#/chat/manage">${icon('archive')}<span id="cx-lf-t">Manage chats</span><span class="cx-total num" id="cx-total"></span>${icon('right', 'chev')}</a>
    </aside>
    <div class="cx-grip" role="separator" aria-orientation="vertical" aria-label="Width of the chat list" tabindex="0" title="Drag to widen the list. Double-click puts it back."></div>
    <div class="cx-main"><div class="cx-phead" hidden></div><div class="cx-body"><div class="cx-host"></div></div></div>
  </div>`;
  // round 5 (owner: "the chat sidebar can't be resized"): drag the edge, 240 to 480 px, kept on this browser; double-click puts it back
  const setW = w => { if (w) document.documentElement.style.setProperty('--cx-list', w + 'px'); else document.documentElement.style.removeProperty('--cx-list'); };
  setW(ls.get('aq3-cx-list', 0));
  { const g = el.querySelector('.cx-grip'), clamp = w => Math.max(240, Math.min(480, Math.round(w)));
    g.addEventListener('pointerdown', e => {
      if (e.button) return; e.preventDefault(); g.setPointerCapture(e.pointerId);
      const x0 = e.clientX, w0 = el.querySelector('.cx-list').getBoundingClientRect().width; document.documentElement.classList.add('cx-drag');
      const mv = ev => setW(clamp(w0 + ev.clientX - x0));
      const up = () => { g.removeEventListener('pointermove', mv); document.documentElement.classList.remove('cx-drag'); ls.set('aq3-cx-list', clamp(el.querySelector('.cx-list').getBoundingClientRect().width)); };
      g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up, { once: true }); g.addEventListener('pointercancel', up, { once: true });
    });
    g.addEventListener('dblclick', () => { setW(0); ls.set('aq3-cx-list', 0); });
    g.addEventListener('keydown', e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const w = clamp(el.querySelector('.cx-list').getBoundingClientRect().width + (e.key === 'ArrowRight' ? 16 : -16)); setW(w); ls.set('aq3-cx-list', w); });
  }
  const root = el.querySelector('.cx'), rowsEl = root.querySelector('#cx-rows'), body = root.querySelector('.cx-body'), host = root.querySelector('.cx-host'), phead = root.querySelector('.cx-phead');
  let chat = null, renaming = null, chatTitle = '';

  // ---------- the list ----------
  const rowOf = (ag, id) => (S.rows || []).find(x => x.agent === ag && x.id === id);
  // what a chat does right now: from this page's own reply, else from the box
  const doing = s => {
    const k = s.agent + '|' + s.id, C = LIVE.get(k), mine = liveSay(C); if (mine) return mine;
    const n = NOW.get(k); if (!n || (C && !C.run)) return null;
    return n.state === 'you' ? { state: 'you', say: askLine(n.ask, n.label), now: n.ask === 'approve' } : { state: 'run', say: stepWords(n.now, n.step, n.total, n.tool ? stepInfo(n.tool).name : '') };
  };
  const stateOf = s => {
    const d = doing(s); if (d) return d.state;
    return s.is_active && Date.now() / 1000 - (s.last_active || 0) < 180 ? 'run' : '';
  };
  // round 3: no source tile (it was the same globe on every row); a chat from another channel says so in its subline
  const WEB = ['web', 'api_server'];
  const rowHtml = s => {
    const k = s.agent + '|' + s.id, st = stateOf(s), pin = pinned().includes(k), cur = s.agent === agent && s.id === sid;
    const sn = seen()[k], unread = sn != null && s.message_count > sn && !cur ? s.message_count - sn : 0;
    const kind = kindOf(s.source || 'web');
    const via = s.source === 'kirimdev' ? ' on Kirimdev WhatsApp' : WEB.includes(s.source || 'web') ? '' : kind && kind !== 'email' ? ' on ' + kindName(kind) : kind === 'email' ? ' by email' : ' on ' + srcName(s.source);
    const d = st && doing(s);
    const sub = d ? d.say : s.person ? `${s.person}'s chat with ${A.agentName(s.agent)}` : s.said ? `${A.agentName(s.agent)}: ${s.said}` : `${A.agentName(s.agent)}${AUTO.includes(s.source) ? (S.scope !== 'runs' ? ', scheduled run' : '') : via}${s.kd && !s.kd.name && s.kd.phone ? '. No name saved yet' : ''}`;
    // every chat shows its agent's picture; one from another app has that app's logo on the picture's corner
    const logo = AUTO.includes(s.source) ? `<span class="cx-src">${icon('calendar')}</span>` : kind === 'web' || !kind ? A.av(s.agent, 32) : `<span class="cx-badge">${A.av(s.agent, 32)}${chLogo(kind, 16).replace('class="chl', 'class="chl sm')}</span>`;
    // round 7 (board "R7 Chat Row"): the time sits top right, beside the title; the unread count (or the working ring, the key,
    // the pin) sits under it, beside the agent's name. On a computer ⋯ takes the time's place on hover; on a phone, press and hold.
    const mark = st === 'run' ? ring(14) : st === 'you' ? `<span class="cx-mk cau">${icon('key')}</span>` : unread ? `<span class="cx-unread num">${unread}</span>` : pin ? `<span class="cx-mk">${icon('star')}</span>` : '';
    if (renaming === k) return `<div class="cx-ren" data-k="${esc(k)}"><input class="input" value="${esc(s.title || '')}" aria-label="New name for this chat" spellcheck="false"><small>Enter saves, Esc cancels.</small></div>`;
    return `<div class="cx-row${cur ? ' on' : ''}${st ? ' is-' + st : ''}" data-k="${esc(k)}"><a class="cx-ra" href="${A.href('chat', s.agent, s.id)}"${cur ? ' aria-current="page"' : ''}>${logo}<span class="cx-rt"><span class="cx-r1"><span class="cx-title">${esc(titleOf(s))}</span><span class="num cx-when${st === 'run' ? ' now' : ''}">${st === 'run' || d?.now ? 'Now' : esc(when(s.last_active || s.started_at))}</span></span><span class="cx-r2"><span>${esc(sub)}</span><span class="cx-rm">${mark}</span></span></span></a><button class="icbtn cx-rmore" type="button" data-more aria-label="More for ${esc(titleOf(s))}" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button></div>`;
  };
  const group = s => {
    const st = stateOf(s); if (st) return st === 'you' ? 'Needs you.' : 'Working.';
    if (pinned().includes(s.agent + '|' + s.id)) return 'Pinned.';
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const d = new Date((s.last_active || s.started_at || 0) * 1000); d.setHours(0, 0, 0, 0);
    const days = Math.round((t0 - d) / 864e5);
    return days <= 0 ? 'Today.' : days === 1 ? 'Yesterday.' : days < 7 ? 'Previous 7 days.' : 'Older.';
  };
  // filtered to one agent, a quiet line says so, with one tap back to every agent
  const drawWho = () => {
    const o = root.querySelector('#cx-only'); if (!o) return;
    if (!S.who) { o.hidden = true; o.innerHTML = ''; return; }
    const nm = A.agentName(S.who), n = S.per[S.who];
    o.hidden = false;
    o.innerHTML = `${A.av(S.who, 20)}<span class="cx-only-t">Only ${esc(nm)}'s ${n > 0 ? plural(n, kindWord()) : kindWord() + 's'}.</span><button class="cx-all" type="button" data-l="all">Show All Agents</button>`;
  };
  // chats that wait for you stand first, then the ones at work, then the pinned ones and the days
  const RANK = { you: 0, run: 1, '': 2 };
  let drawn = '';
  const states = () => (S.rows || []).map(s => stateOf(s)).join();
  // while something works, only its line changes; the list is drawn again when a chat starts, ends or waits
  const stepTick = () => {
    if (!S.rows || renaming || document.hidden) return;
    if (states() !== drawn) { drawList(); return; }
    rowsEl.querySelectorAll('.cx-row.is-run, .cx-row.is-you').forEach(n => { const s = rowFor(n), d = s && doing(s), t = n.querySelector('.cx-r2 > span'); if (d && t && t.textContent !== d.say) t.textContent = d.say; });
  };
  const drawList = () => {
    drawn = states();
    root.querySelector('#cx-total').textContent = S.rows ? n0(S.totals) : '';
    // Manage chats holds every agent's chats: with the list on one agent, its words say so, so the total is not read as that agent's
    root.querySelector('#cx-lf-t').textContent = S.who ? "Manage every agent's chats" : 'Manage chats';
    drawWho();
    if (S.err && !S.rows) { rowsEl.innerHTML = `<div class="cx-lempty">${empty(esc(didNotLoad('the chats')), `${esc(whyNot(S.err))} You can still start a new chat.`, 'warn', 'cau', tryAgain('data-l="refresh"'))}</div>`; return; }
    if (!S.rows) { rowsEl.innerHTML = waitLine() + preCard('Loading chats.'); return; }   // round 12: the mark, not grey rows
    const q = S.q.trim().toLowerCase();
    const pins = pinned();
    const rows = S.rows.filter(s => (!S.who || s.agent === S.who) && (!q || (titleOf(s) + ' ' + A.agentName(s.agent)).toLowerCase().includes(q)))
      .sort((a, b) => { const ra = RANK[stateOf(a)], rb = RANK[stateOf(b)]; if (ra !== rb) return ra - rb; const pa = pins.indexOf(a.agent + '|' + a.id), pb = pins.indexOf(b.agent + '|' + b.id); if (pa >= 0 || pb >= 0) return (pa < 0 ? 1e9 : pa) - (pb < 0 ? 1e9 : pb); return (b.last_active || b.started_at || 0) - (a.last_active || a.started_at || 0); });
    if (!rows.length && S.who && !q) {
      const nm = esc(A.agentName(S.who)), runs = S.scope === 'runs';
      rowsEl.innerHTML = waitLine() + `<div class="cx-lempty">${empty(runs ? `${nm} has no scheduled runs yet.` : `${nm} has no chats yet.`, runs ? `Runs that ${nm}'s schedules open show here.` : 'Start one with New chat.', runs ? 'calendar' : 'chat', '', `<button class="btn" type="button" data-l="all">Show All Agents</button>`)}</div>`;
      return;
    }
    if (!rows.length) {
      rowsEl.innerHTML = `<div class="cx-lempty">${q ? empty(`No chat has ${esc(S.q.trim())} in its title.`, 'Search inside every chat on Manage chats.', 'search', '', `<a class="btn" href="#/chat/manage">Search Inside Chats</a>`)
        : empty(S.scope === 'runs' ? 'No scheduled runs yet.' : 'No chats yet.', S.scope === 'runs' ? 'Runs that schedules open show here.' : `Start one with New Chat, or message ${esc(A.agentName(agent))} on Telegram.`, S.scope === 'runs' ? 'calendar' : 'chat', '', S.scope === 'runs' ? '' : `<a class="btn" href="${A.href('chat', agent, 'new')}">New Chat</a>`)}</div>`;
      return;
    }
    let g = '';
    rowsEl.innerHTML = waitLine() + rows.slice(0, 300).map(s => { const gg = group(s); return (gg !== g ? `<div class="cx-day">${(g = gg)}</div>` : '') + rowHtml(s); }).join('');
    const ren = rowsEl.querySelector('.cx-ren input'); if (ren) { ren.focus(); ren.select(); }
  };
  // the list comes from every agent; each agent's chats are drawn as they come (the slowest took 3.5 s, 21 Dec 2026), over
  // the list this browser kept from last time, which shows at once. A line says how far it is, and names an agent that
  // did not answer, with Try again. The 20 s refresh runs quietly.
  const waitLine = () => {
    const w = S.wait; if (!w || (!w.show && !w.failed.length)) return '';
    if (w.left) return `<div class="cx-lwait" role="status"><span>${w.kept ? 'Updating the list' : 'Loading chats'}, ${w.done} of ${w.n} agents done.</span></div>`;
    if (!w.failed.length) return '';
    return `<div class="cx-lwait cau" role="status"><span>${esc(listWords(w.failed.map(a => A.agentName(a))))} did not answer. Their chats may be out of date.</span><button class="btn btn-sm" type="button" data-l="refresh">Try again</button></div>`;
  };
  const kept = keep(A);
  const loadList = async (shown = !S.rows) => {
    const q = { limit: 60, offset: 0, order: 'recent', ...(S.scope === 'chats' ? { exclude_sources: AUTO.join(',') } : S.scope === 'runs' ? { sources: AUTO.join(',') } : {}) };
    const scope = S.scope, key = 'chats:' + scope;
    if (!S.rows) S.per = {};
    let fromKept = !!S.rows;
    if (!S.rows) { const k = kept.get(key); if (k?.v?.rows) { S.rows = k.v.rows; S.totals = k.v.totals || 0; S.per = kept.get('per:' + scope)?.v || {}; S.at = k.at; fromKept = true; } }
    const w = S.wait = { n: A.agents.length, done: 0, left: A.agents.length, failed: [], show: false, kept: fromKept };
    const t = shown && setTimeout(() => { if (S.wait === w && w.left) { w.show = true; if (!renaming) drawList(); } }, 600);
    if (shown) drawList();
    const totals = {}, namesP = kdNames(A), saids = [];
    const nowP = loadNow(A);
    let err = null;
    await Promise.all(A.agents.map(a => A.h('/sessions', a, { q }).then(async j => {
      const names = await namesP;
      const got = (j.sessions || []).map(s => ({ ...s, agent: a, title: strip(s.title), preview: strip(s.preview) }));
      for (const s of got) if (KD.test(s.title || '')) { s.kd = names[s.agent]?.[s.title] || {}; s.source = 'kirimdev'; }
      totals[a] = j.total ?? got.length;
      if (!r.alive() || S.wait !== w || S.scope !== scope) return;
      for (const s of got) s.said = LAST.get(a + '|' + s.id)?.t || (S.rows || []).find(x => x.agent === a && x.id === s.id)?.said || '';
      S.rows = (S.rows || []).filter(s => s.agent !== a).concat(got);
      saids.push(lastWords(A, a, got));
    }).catch(e => { err = e; w.failed.push(a); }).finally(() => {
      w.done++; w.left--;
      if (!r.alive() || S.wait !== w || S.scope !== scope) return;
      S.totals = A.agents.reduce((n, x) => n + (totals[x] ?? 0), 0);
      S.per = { ...S.per, ...totals };   // each agent's number in the menu: the same total Manage chats counts for it
      if (!renaming && (shown || !w.left)) drawList();
    })));
    clearTimeout(t);
    if (!r.alive() || S.wait !== w || S.scope !== scope) return;
    if (w.failed.length === w.n && !S.rows?.length) { S.err = err || {}; S.rows = null; drawList(); return; }
    S.err = null; S.at = Date.now(); S.rows = S.rows || [];
    // an agent that is gone keeps no chats in the list
    S.rows = S.rows.filter(s => A.agents.includes(s.agent));
    for (const a of w.failed) delete S.per[a];   // no answer, no number
    const save = () => { if (!w.failed.length) kept.set(key, { rows: S.rows, totals: S.totals }); };
    save();
    if (!w.failed.length) kept.set('per:' + scope, S.per);
    if (!renaming) drawList();
    // the last words and what works now come after the rows, so the list never waits for them
    Promise.all([nowP, ...saids]).then(() => { if (!r.alive() || S.wait !== w || S.scope !== scope) return; save(); if (!renaming) drawList(); });
    if (sid) { const s = rowOf(agent, sid); if (s) { const m = seen(); m[agent + '|' + sid] = s.message_count; ls.set('aq3-seen', m); setCrumb(); } }
  };
  const tick = setInterval(() => { if (document.visibilityState === 'visible') loadList(false); }, 20000);
  const steps = setInterval(stepTick, 1500);

  // ---------- list clicks: scopes, refresh, row menus, renaming in place ----------
  const actions = chatActions(A, {
    renameInPlace: s => { if (phone || !rowsEl.querySelector(`[data-k="${CSS.escape(s.agent + '|' + s.id)}"]`)) return false; renaming = s.agent + '|' + s.id; drawList(); return true; },
    changed: s => { drawList(); if (s.agent === agent && s.id === sid) setCrumb(); },
    deleted: s => { if (s.agent === agent && s.id === sid) A.go(A.href('chat', agent, 'new')); else drawList(); },
  });
  const rowMenu = (btn, s) => listMenu(btn, [
    { label: 'Rename', icon: 'note', run: () => actions.rename(s) },
    { label: pinned().includes(s.agent + '|' + s.id) ? 'Unpin' : 'Pin', icon: 'star', run: () => actions.pin(s) },
    { label: 'Fork', icon: 'forward', run: () => actions.fork(s) },
    { label: 'Export JSON', icon: 'upload', run: () => actions.exportJson(s) },
    '-', { label: 'Delete', icon: 'trash', danger: true, run: () => actions.del(s) },
  ], { width: 200, beside: true });
  // the list kind: Chats, Scheduled runs or All, each with a line saying what it holds; Refresh at the foot for phones
  // the title, search and New chat follow the kind and the agent shown
  const drawHead = () => {
    document.querySelectorAll('[data-l="kind"]').forEach(b => { b.outerHTML = kindBtn(A); });
    const q = root.querySelector('#cx-q'); if (q) { q.placeholder = searchWords(A); q.setAttribute('aria-label', searchWords(A)); }
    document.querySelectorAll('.cx-compose').forEach(c => { c.href = A.href('chat', S.who || agent, 'new'); });
  };
  const setKind = v => { S.scope = v; ls.set('aq3-chat-scope', v); drawHead(); S.rows = null; drawList(); loadList(); };
  const setWho = a => {
    S.who = a || ''; ls.set('aq3-chat-who', S.who); drawHead(); rowsEl.scrollTop = 0; drawList();
    // one choice: an agent picked here is also who you talk to (on a computer its new chat opens; a phone stays on the list)
    if (a && a !== agent) { S.agent = a; ls.set('aq3-chat-agent', a); if (!phone) A.go(A.href('chat', a, 'new')); }
  };
  const whoRow = (a, i) => { const all = !a, on = (S.who || '') === (a || ''), n = all ? S.totals : S.per[a];
    return `<button type="button" class="pop-item cx-mi cx-who" data-i="${i}"${on ? ' aria-selected="true"' : ''}>${all ? `<span class="cx-alltile">${icon('users')}</span>` : A.av(a, 24)}<span class="two"><span>${esc(all ? 'All agents' : A.agentName(a))}</span></span>${S.rows && n > 0 ? `<small class="note-r num">${n0(n)}</small>` : ''}${on ? icon('check', 'on') : ''}</button>`; };
  const kindMenu = b => menu(b, `<div class="cmd-group">Show.</div>${KINDS.map(([v, l, sub], i) => row({ label: l, sub, on: S.scope === v }, i)).join('')}<div class="pop-sep"></div><div class="cmd-group">Agent.</div>${whoRow('', 'who:')}${A.agents.map(a => whoRow(a, 'who:' + a)).join('')}<div class="pop-sep"></div>${row({ label: 'Refresh the list', icon: 'refresh', note: S.at ? 'Updated ' + new Date(S.at).toTimeString().slice(0, 5) : '' }, 'refresh')}`, (m, close) => {
    m.addEventListener('click', e => { const x = e.target.closest('[data-i]'); if (!x) return; close(); const i = x.dataset.i; if (i === 'refresh') { S.rows = null; drawList(); loadList(); } else if (i.startsWith('who:')) setWho(i.slice(4)); else setKind(KINDS[+i][0]); });
  }, { role: 'menu', width: 300, alignLeft: true, label: 'Choose which chats show', cls: 'cx-kindmenu' });
  const rowFor = n => { const k = n.closest('[data-k]')?.dataset.k; if (!k) return null; const [a, ...id] = k.split('|'); return rowOf(a, id.join('|')); };
  root.querySelector('.cx-list').addEventListener('click', e => {
    const kb = e.target.closest('[data-l="kind"]'); if (kb) { kindMenu(kb); return; }
    if (e.target.closest('[data-l="all"]')) { setWho(''); return; }
    if (e.target.closest('[data-l="refresh"]')) { S.rows = null; drawList(); loadList(); return; }
    const m = e.target.closest('[data-more]'); if (m) { const s = rowFor(m); if (s) rowMenu(m, s); }
  });
  // press and hold a row on a touch screen opens its menu (iOS Safari sends no contextmenu); the tap that follows is dropped
  let hold = null, held = 0;
  const openHeld = (n) => { const s = rowFor(n); if (!s || renaming) return; held = Date.now(); navigator.vibrate?.(8); rowMenu(n.closest('.cx-row').querySelector('[data-more]'), s); };
  // round 8: a chat starts loading when the pointer rests on its row for a moment (or a finger lands on it), so the
  // click opens it with its messages already there
  let restT = 0;
  const early = n => { const k = n?.closest('.cx-row[data-k]')?.dataset.k; if (!k) return; const [a, ...id] = k.split('|'); prefetchChat(A, a, id.join('|')); };
  rowsEl.addEventListener('pointerover', e => { clearTimeout(restT); if (e.pointerType === 'mouse') restT = setTimeout(() => early(e.target), 120); });
  rowsEl.addEventListener('pointerleave', () => clearTimeout(restT));
  rowsEl.addEventListener('pointerdown', e => early(e.target));
  rowsEl.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || !e.target.closest('.cx-row')) return;
    const x = e.clientX, y = e.clientY, n = e.target;
    clearTimeout(hold?.t); hold = { x, y, t: setTimeout(() => { hold = null; openHeld(n); }, 480) };
  });
  rowsEl.addEventListener('pointermove', e => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 8) { clearTimeout(hold.t); hold = null; } });
  ['pointerup', 'pointercancel'].forEach(t => rowsEl.addEventListener(t, () => { if (hold) { clearTimeout(hold.t); hold = null; } }));
  rowsEl.addEventListener('click', e => { if (Date.now() - held < 700 && e.target.closest('.cx-ra')) { e.preventDefault(); e.stopPropagation(); } }, true);
  rowsEl.addEventListener('contextmenu', e => { const s = rowFor(e.target); if (!s || renaming) return; e.preventDefault(); if (Date.now() - held < 700) return; rowMenu(e.target.closest('.cx-row').querySelector('[data-more]'), s); });
  rowsEl.addEventListener('keydown', async e => {
    const i = e.target.closest('.cx-ren input'); if (!i) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renaming = null; drawList(); }
    if (e.key === 'Enter') { e.preventDefault(); const s = rowFor(i), v = i.value.trim(); renaming = null; if (s && v && v !== s.title) await actions.rename(s, v); drawList(); }
  });
  rowsEl.addEventListener('focusout', e => { if (e.target.closest('.cx-ren') && renaming) { renaming = null; setTimeout(drawList, 0); } });
  root.querySelector('#cx-q').addEventListener('input', e => { S.q = e.target.value; drawList(); });

  // ---------- the header bar: the agent's screen, my browser, the agent picker, the chat's menu ----------
  const setCrumb = () => { const s = sid && rowOf(agent, sid); A.crumb(s ? titleOf(s) : chatTitle || (sid ? 'Chat' : 'New chat')); drawPhoneHead(); };
  // the agent's screen and my browser sit in the frame's top bar on every page (frame.js, chat-screen.js)
  const drawBar = () => {
    const bar = A.bar(`<button class="btn cx-agent" type="button" data-b="agent" aria-haspopup="menu" aria-expanded="false" aria-label="Agent: ${esc(A.agentName(agent))}">${A.av(agent, 24, A.agentRing ? A.agentRing(agent) : '')}<span>${esc(A.agentName(agent))}</span>${icon('down', 'chev')}</button>
      <button class="icbtn" type="button" data-b="more" aria-haspopup="menu" aria-expanded="false" aria-label="More for this chat" title="More for this chat">${icon('more')}</button>`);
    bar.onclick = e => {
      const b = e.target.closest('[data-b]'); if (!b) return;
      if (b.dataset.b === 'agent') agentMenu(b);
      else if (b.dataset.b === 'more') chatMenu(b);
    };
  };
  // the agent menu: find an agent, the agents, then Manage agents. On a phone it hangs on the name in the top bar and each agent
  // also says what is wrong with it (board "New Chat", 23 Dec 2026)
  const agentMenu = b => {
    const ph = A.phone(); let tags = {};
    // what you typed for a new chat goes with you to the other agent
    const carry = a => { const from = `draft:${agent}:new`, to = `draft:${a}:new`, t = ls.get(from, ''); if (sid || a === agent || !t) return; ls.set(to, [ls.get(to, ''), t].filter(Boolean).join('\n\n')); localStorage.removeItem(from); };
    const pick = a => { carry(a); S.agent = a; ls.set('aq3-chat-agent', a); S.who = a; ls.set('aq3-chat-who', a); A.go(A.href('chat', a, 'new')); };
    const rows = q => A.agents.filter(a => !q || (A.agentName(a) + ' ' + (A.agentTitle(a) || '')).toLowerCase().includes(q)).map(a => row({ label: A.agentName(a), sub: A.agentTitle(a) || '', on: a === agent, lead: A.av(a, ph ? 32 : 24), end: ph && tags[a] ? tag(tags[a].tag, tags[a].tone) : '' }, A.agents.indexOf(a))).join('') || '<p class="cx-menu-none">No agent has that name.</p>';
    menu(b, `<label class="search cx-menu-find">${icon('search')}<input type="search" placeholder="Find an agent" aria-label="Find an agent" autocomplete="off"></label><div class="cmd-group">Chat with.</div><div class="cx-menu-rows">${rows('')}</div><div class="pop-sep"></div>${ph ? '' : `<div class="cmd-group">Chat list.</div>${whoRow('', 'all')}<div class="pop-sep"></div>`}${A.can('agents/profiles') ? row({ label: 'Manage agents', icon: 'settings' }, 'manage') : ''}${sid ? '' : '<p class="cx-mnote">What you typed stays when you change the agent.</p>'}`, (el, close) => {
      const list = el.querySelector('.cx-menu-rows'), q = el.querySelector('input');
      q.addEventListener('input', () => { list.innerHTML = rows(q.value.trim().toLowerCase()); });
      q.addEventListener('keydown', e => { if (e.key === 'Enter') { const f = list.querySelector('[data-i]'); if (f) { close(); pick(A.agents[+f.dataset.i]); } } });
      el.addEventListener('click', e => { const x = e.target.closest('[data-i]'); if (!x) return; close(); if (x.dataset.i === 'manage') A.go('#/agents'); else if (x.dataset.i === 'all') setWho(''); else pick(A.agents[+x.dataset.i]); });
      if (!ph) setTimeout(() => q.focus(), 0);
      else agentTags(A).then(t => { tags = t; if (el.isConnected) list.innerHTML = rows(q.value.trim().toLowerCase()); }).catch(() => {});
    }, { role: 'menu', width: 280, alignLeft: false, label: 'Choose an agent', cls: 'cx-agents' });
  };
  const chatMenu = b => {
    const s = sid && (rowOf(agent, sid) || { id: sid, agent, title: chatTitle });
    // a phone's top bar has no room for the screen button, so the agent's screen opens from here
    const watch = A.phone() ? [{ label: `Watch ${A.agentName(agent)} Work`, icon: 'eye', run: () => openScreen(A, 'box', { agent }) }, '-'] : [];
    listMenu(b, s ? [
      ...(A.phone() ? [{ head: titleOf(s) }] : []), ...watch,
      { label: 'Rename', icon: 'note', run: () => actions.rename(s) },
      { label: pinned().includes(agent + '|' + sid) ? 'Unpin' : 'Pin', icon: 'star', run: () => actions.pin(s) },
      { label: 'Fork', icon: 'forward', run: () => actions.fork(s) },
      { label: 'Export JSON', icon: 'upload', run: () => actions.exportJson(s) },
      { label: 'Manage chats', icon: 'archive', run: () => A.go('#/chat/manage') },
      '-', { label: 'Delete', icon: 'trash', danger: true, run: () => actions.del(s) },
    ] : [...watch, { label: 'Manage chats', icon: 'archive', run: () => A.go('#/chat/manage') }], { width: 200, alignLeft: false });
  };
  const drawPhoneHead = () => {
    if (!(phone && a0)) { phead.hidden = true; return; }
    phead.hidden = false;
    const s = sid && rowOf(agent, sid);
    phead.innerHTML = `<a class="icbtn" href="#/chat" aria-label="All chats">${icon('back')}</a>${sid || chatTitle ? `<b>${esc(s ? titleOf(s) : chatTitle || 'Chat')}</b>` : `<button class="cx-ph-a" type="button" data-b="agent" aria-haspopup="menu" aria-expanded="false" aria-label="New chat with ${esc(A.agentName(agent))}, choose another agent">${A.av(agent, 28, A.agentRing ? A.agentRing(agent) : '')}<span class="two"><span>${esc(A.agentName(agent))}${icon('down', 'chev')}</span><small>New chat</small></span></button>`}<button class="icbtn" type="button" data-b="more" aria-label="More for this chat" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button>${A.bellHtml ? A.bellHtml('data-b="bell"') : ''}`;
    phead.querySelector('[data-b=more]').onclick = e => chatMenu(e.currentTarget);
    const ab = phead.querySelector('[data-b=agent]'); if (ab) ab.onclick = () => agentMenu(ab);
    // round 2: the open chat on a phone had no bell, unlike every other page
    phead.querySelector('[data-b=bell]').onclick = () => A.openBell?.();
  };

  // ---------- the open chat ----------
  drawList();
  // round 7: opening another chat keeps the list where you had scrolled it (app.js keeps the place in A._cxKeep)
  if (A._cxKeep != null) { rowsEl.scrollTop = A._cxKeep; A._cxKeep = null; }
  if (showThread) {
    drawBar(); setCrumb();
    chat = openChat(A, r, host, {
      agent, sid, row: sid ? rowOf(agent, sid) : null, actions,
      title: () => chatTitle || (sid && rowOf(agent, sid)?.title) || '',
      onCreated: (id, text) => { chatTitle = sentence(String(text || '').replace(/\s+/g, ' ').slice(0, 80)); A.crumb(chatTitle || 'Chat'); drawPhoneHead(); if (S.rows) S.rows.unshift({ id, agent, title: '', preview: text, source: 'api_server', started_at: Date.now() / 1000, last_active: Date.now() / 1000, message_count: 1 }); drawList(); setTimeout(loadList, 1500); },
      onChanged: () => { drawList(); clearTimeout(S.lt); S.lt = setTimeout(() => r.alive() && loadList(), 1200); },
      onState: () => { drawBar(); drawPhoneHead(); },   // the ring on the agent's picture
    });
    A.netCheck?.();   // an open chat can be read without the internet, so the frame's cover makes room for its note
    screenContext({ A, agent, sid: () => (chat ? chat.sid() : sid) || '', title: () => chatTitle || (sid && rowOf(agent, sid)?.title) || '' });
    // words sent here from another page (Custom Prompt, Ask to Retry) wait in the composer of a new chat
    if (!sid && A.takePrompt) { const t = A.takePrompt(agent); if (t) chat.setText(t); }
    // the chat's name in the header renames it
    const crumb = document.querySelector('#crumb');
    if (crumb && sid) { crumb.onclick = e => { const last = crumb.lastElementChild || crumb; if (e.target === last || last.contains(e.target)) { const s = rowOf(agent, sid) || { id: sid, agent, title: chatTitle }; actions.rename(s); } }; crumb.title = 'Click the name to rename this chat'; }
  } else {
    // a phone's chat list: the list kind is the page title, new chat the one action in the top bar (board "R6 Chat List Phone")
    A.crumb(); const cr = document.querySelector('#crumb');
    if (cr) { cr.innerHTML = kindBtn(A); cr.onclick = e => { const kb = e.target.closest('[data-l="kind"]'); if (kb) kindMenu(kb); }; }
    A.bar(`<a class="icbtn ph-main cx-compose" href="${A.href('chat', S.who || agent, 'new')}" aria-label="New chat" title="New chat">${icon('compose')}</a>`);
    drawPhoneHead();
  }
  // the command bar's Use my browser opens your own browser beside the chat
  const useMine = { label: 'Use my browser', ic: 'globe', run: () => openScreen(A, 'mine', { agent }) };
  A.commands = (A.commands || []).filter(c => c.label !== useMine.label); A.commands.push(useMine);
  if (!S.rows || Date.now() - S.at > 5000) loadList(); else setTimeout(loadList, 400);

  return () => {
    clearInterval(tick); clearInterval(steps); clearTimeout(S.lt); chat && chat.leave(); screenContext(null); setTimeout(() => A.netCheck?.(), 0);
    A.commands = (A.commands || []).filter(c => c !== useMine);
    const cr = document.querySelector('#crumb'); if (cr) { cr.onclick = null; cr.removeAttribute('title'); }
    // a hop to another chat keeps the layout; leaving Chat drops it only when the next page clears this one (app.js swapNow)
    if (!A._chatHop) A._afterClear = () => html.classList.remove('cx-on', 'cx-thread');
    const bar = document.querySelector('#bar-extra'); if (bar) bar.onclick = null;
  };
}
