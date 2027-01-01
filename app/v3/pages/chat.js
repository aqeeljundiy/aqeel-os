// Chat (boards "aqeelOS | Next Version", section Chat, 23 Dec 2026; frame boards "Live Screen" and "Browser Side Panel").
// The list on the left is one agent's at a time (owner: "it literally shows all of the agent like an inbox ... I want to
// separate it per agent, since every user will have like a different dedicated agent"): the agent stands on top and is
// switched there, under it search and a filter (chats, scheduled runs, all), pinned and day groups, and Manage chats at the
// foot. Each person opens in their own agent (A.homeAgent). The open chat fills the rest under the header bar.
// Addresses: #/chat (a new chat with your agent; the list on a phone), #/chat/<agent>/<chat id>, #/chat/<agent>/new,
// #/chat/manage (every agent's chats), #/chat/manage/<agent>. The parts live in chat-thread.js (one chat), chat-composer.js, chat-md.js, chat-screen.js,
// chat-manage.js and chat-ui.js. Chats come from each agent's engine (/hapi /sessions); rename PATCH /hapi /sessions/<id>,
// delete DELETE /gapi /api/sessions/<id> (else /hapi), fork POST /gapi /api/sessions/<id>/fork, export /hapi /sessions/<id>/export.
import { icon } from '../icons.js';
import { esc, when, n0, plural, alone } from '../fmt.js';
import { plainTitle } from './chat-people.js';
import { empty, tag, tryAgain, didNotLoad } from '../ui.js';
import { chLogo, kindOf, kindName } from '../cues.js';
import { AUTO, srcName, srcIcon, listMenu, menu, row, ring, markIn, cssReady, stepInfo } from './chat-ui.js';
import { chatsNow, stepWords } from './needs.js';
import { agentTags } from './chat-agents.js';
import { keep } from '../snap.js';
import { openChat, carryOn, takesMessages, LIVE, liveSay, askLine, whyNot, prefetchChat } from './chat-thread.js';
import { openScreen, screenContext } from './chat-screen.js';
import { renderManage } from './chat-manage.js';
import { renameChat, deleteChat } from './chat-change.js';

const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
// what each agent's list holds, per agent and kind (chats, scheduled runs, all), for the person signed in
const S = { by: {}, of: '', top: '', scope: ls.get('aq3-chat-scope', 'chats'), q: '', lt: 0 };
const listOf = (a, scope = S.scope) => (S.by[a + '|' + scope] ||= { rows: null, total: 0, at: 0, err: null, ask: 0 });
const listsOf = a => Object.keys(S.by).filter(k => k.startsWith(a + '|')).map(k => S.by[k]);
const strip = s => String(s || '').replace(/\s*\[This carries on the chat [\s\S]*$/, '').replace(/^\[Use these tools for this:[^\]]*\]\s*/, '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/\n?\[Attached file: [^\]]+\]/g, '').trim();
const titleOf = s => s.kd ? (s.kd.name || (s.kd.phone ? '+' + s.kd.phone.replace(/^(\d{2})(\d{3})(\d{4})(\d+)$/, '$1 $2 $3 $4') : 'A Kirimdev customer')) : alone(plainTitle(s.title) || plainTitle(s.preview) || 'Untitled chat');
// round 5 (owner: chats were titled "kirimdev-<id>"): a Kirimdev chat is titled by the person, from the names aqeelOS saved per thread
const KD = /^kirimdev-[a-f0-9]{64}$/;
// A lookup can read many threads. Only ask for lists that need it, once per sign-in while in flight.
let namesCache = null;
const kdNames = A => {
  if (!A.isAdmin()) return Promise.resolve({});
  if (namesCache?.me === A.me && Date.now() - namesCache.at < 120e3) return namesCache.p;
  const p = A.ui('/kirimdev', { q: { names: '1' } }).then(j => j?.names || {}, () => {
    if (namesCache?.p === p) namesCache = null;
    return {};
  });
  namesCache = { me: A.me, at: Date.now(), p };
  return p;
};
const pinned = () => ls.get('aq3-pinned', []);
// under each title the agent's last words, asked for again only when the chat has new messages; and which of your chats work or
// wait, from the box (the same answer as the menu's number)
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
      const v = title ?? await A.prompt({ title: 'Rename this chat', label: 'Name', value: s.title || '' });
      if (!v) return false;
      const ok = await A.act(null, () => renameChat(A, s.agent, s.id, v), 'Renamed');
      if (ok === undefined) return false;
      s.title = v; hooks.changed && hooks.changed(s); return true;
    },
    pin(s) { const l = pinned(), k = s.agent + '|' + s.id, on = l.includes(k); ls.set('aq3-pinned', on ? l.filter(x => x !== k) : [k, ...l]); A.toast(on ? 'Unpinned' : 'Pinned to the top of the list'); hooks.changed && hooks.changed(s); },
    async fork(s) {
      // a copy ends the chat it came from, and a WhatsApp or Telegram chat would start again from nothing at the next message there.
      // So a chat from elsewhere stays as it is, and the new one carries on from it
      const row = listsOf(s.agent).map(L => (L.rows || []).find(x => x.id === s.id)).find(Boolean) || s;
      if (!takesMessages(row.source)) return carryOn(A, s.agent, { id: s.id, title: titleOf(row) });
      const j = await A.act(null, () => A.g(`/api/sessions/${ref(s)}/fork`, s.agent, { body: {} }));
      const id = j && (j.session?.id || j.id);
      if (id) { A.toast('Copied into a new chat'); for (const L of listsOf(s.agent)) L.at = 0; A.go(A.href('chat', s.agent, id)); }
    },
    async exportJson(s) {
      await A.act(null, async () => {
        const r = await A.h(`/sessions/${ref(s)}/export`, s.agent, { raw: true });
        const b = await r.blob(), u = URL.createObjectURL(b), a = document.createElement('a');
        a.href = u; a.download = (s.title || s.id).replace(/[^\w.-]+/g, '-').slice(0, 60) + '.json'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
      }, 'Exported');
    },
    async del(s) {
      const n = s.message_count;
      if (!await A.confirm({ title: 'Delete this chat?', body: `${titleOf(s).replace(/\.$/, '')}${n != null ? ', ' + plural(n, 'message') : ''}. ${A.agentName(s.agent)} keeps what it learned.`, yes: 'Delete Chat', no: 'Cancel', danger: false })) return false;
      const ok = await A.act(null, async () => { if (await deleteChat(A, s.agent, s.id) === 'running') throw new Error(`${A.agentName(s.agent)} is answering in this chat. Stop the answer first, then delete it`); return true; }, 'Chat deleted');
      if (!ok) return false;
      LIVE.delete(s.agent + '|' + s.id);
      for (const L of listsOf(s.agent)) if (L.rows?.some(x => x.id === s.id)) { L.rows = L.rows.filter(x => x.id !== s.id); L.total = Math.max(0, L.total - 1); }
      hooks.deleted && hooks.deleted(s); return true;
    },
  };
}

// what the filter beside search shows of this agent
export const KINDS = [['chats', 'Chats', 'From any channel', 'chat'], ['runs', 'Scheduled runs', 'What its schedules ran', 'calendar'], ['all', 'All', 'Both, newest first', 'sort']];
const searchWords = (A, a) => `Search ${A.agentName(a)}'s ${S.scope === 'runs' ? 'scheduled runs' : 'chats'}`;
// the agent whose chats these are, on top of the list (in a phone's top bar); with one agent there is nothing to switch
const agentBtn = (A, a, size) => {
  const nm = esc(A.agentName(a)), pic = A.av(a, size, A.agentRing ? A.agentRing(a) : '');
  return A.agents.length < 2 ? `<span class="cx-ag">${pic}<span>${nm}</span></span>`
    : `<button class="cx-ag" type="button" data-l="agent" aria-haspopup="menu" aria-expanded="false" aria-label="${nm}, switch agent">${pic}<span>${nm}</span>${icon('down', 'chev')}</button>`;
};

export async function render(A, r, el) {
  await cssReady(A, 'chat');
  if (!r.alive()) return;
  const html = document.documentElement;
  const [a0, a1] = r.arg;
  if (a0 === 'manage' && !A.agents.includes('manage')) {
    html.classList.remove('cx-on', 'cx-thread');
    return renderManage(A, r, el, chatActions(A));
  }
  if (S.of !== A.me?.id) { S.of = A.me?.id; S.by = {}; S.q = ''; S.top = null; }   // another person signed in here
  // the address names the agent; without one it is the agent you talk to now, and at first your own
  let agent = a0 && A.agents.includes(a0) ? a0 : A.curAgent();
  if (a0 && agent !== A.agent) A.setAgent(agent);
  if (S.top !== agent) S.q = '';   // what you looked for in one agent's chats does not filter another's
  const sid = a0 === agent && a1 && a1 !== 'new' ? a1 : null;
  const phone = A.phone();
  const showThread = !phone || !!a0;
  html.classList.add('cx-on'); html.classList.toggle('cx-thread', phone && !!a0);
  el.innerHTML = `<div class="cx${phone && showThread ? ' open' : ''}">
    <aside class="cx-list" aria-label="${esc(A.agentName(agent))}'s chats">
      <div class="cx-lh"><span data-l="who">${agentBtn(A, agent, 24)}</span><span class="grow"></span><a class="icbtn cx-compose" href="${A.href('chat', agent, 'new')}" aria-label="New chat" title="New chat">${icon('compose')}</a></div>
      <div class="cx-lt"><label class="search">${icon('search')}<input type="search" id="cx-q" placeholder="${esc(searchWords(A, agent))}" aria-label="${esc(searchWords(A, agent))}" autocomplete="off" value="${esc(S.q)}"></label><button class="icbtn cx-filter" type="button" data-l="filter" aria-haspopup="menu" aria-expanded="false" aria-label="Filter and refresh" title="Filter and refresh">${icon('filter')}</button></div>
      <div class="cx-rows" id="cx-rows"></div>
      <a class="cx-lf" href="${A.href('chat', 'manage', agent)}">${icon('archive')}<span>Manage chats</span><span class="cx-total num" id="cx-total"></span>${icon('right', 'chev')}</a>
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
  const cur = () => listOf(agent);
  const rowOf = (ag, id) => listsOf(ag).map(L => (L.rows || []).find(x => x.id === id)).find(Boolean);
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
  // a chat from another app has that app's logo before its last words; one from this app has none
  const WEB = ['web', 'api_server'];
  const via = s => {
    if (WEB.includes(s.source || 'web')) return '';
    const kind = kindOf(s.source), nm = AUTO.includes(s.source) ? 'Scheduled run' : s.source === 'kirimdev' ? 'Kirimdev WhatsApp' : kind ? kindName(kind) : srcName(s.source);
    return `<span class="cx-via" role="img" aria-label="${esc(nm)}" title="${esc(nm)}">${kind && !AUTO.includes(s.source) ? chLogo(kind, 16) : icon(srcIcon(s.source))}</span>`;
  };
  // what stands under the title: whose chat it is when it is not yours, else the last words; never "no messages" for a chat that has some
  const under = s => s.person ? `${s.person}'s chat` : s.said || (s.kd && !s.kd.name && s.kd.phone ? 'No name saved yet' : s.message_count ? plural(s.message_count, 'message') : 'No messages yet');
  const rowHtml = s => {
    const k = s.agent + '|' + s.id, st = stateOf(s), pin = pinned().includes(k), on = s.agent === agent && s.id === sid;
    const sn = seen()[k], unread = sn != null && s.message_count > sn && !on ? s.message_count - sn : 0;
    const d = st && doing(s);
    // the time sits top right, beside the title; the unread count (or the working ring, the key, the pin) under it. On a computer
    // ⋯ takes the time's place on hover; on a phone, press and hold.
    const mark = st === 'run' ? ring(14) : st === 'you' ? `<span class="cx-mk cau">${icon('key')}</span>` : unread ? `<span class="cx-unread num">${unread}</span>` : pin ? `<span class="cx-mk">${icon('star')}</span>` : '';
    if (renaming === k) return `<div class="cx-ren" data-k="${esc(k)}"><input class="input" value="${esc(s.title || '')}" aria-label="New name for this chat" spellcheck="false"><small>Enter saves, Esc cancels</small></div>`;
    return `<div class="cx-row${on ? ' on' : ''}${st ? ' is-' + st : ''}${unread ? ' is-new' : ''}" data-k="${esc(k)}"><a class="cx-ra" href="${A.href('chat', s.agent, s.id)}"${on ? ' aria-current="page"' : ''}><span class="cx-rt"><span class="cx-r1"><span class="cx-title">${esc(titleOf(s))}</span><span class="num cx-when${st === 'run' ? ' now' : ''}">${st === 'run' || d?.now ? 'Now' : esc(when(s.last_active || s.started_at))}</span></span><span class="cx-r2">${via(s)}<span class="cx-say">${esc(alone(d ? d.say : under(s)))}</span><span class="cx-rm">${mark}</span></span></span></a><button class="icbtn cx-rmore" type="button" data-more aria-label="More for ${esc(titleOf(s))}" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button></div>`;
  };
  const group = s => {
    const st = stateOf(s); if (st) return st === 'you' ? 'Needs you' : 'Working';
    if (pinned().includes(s.agent + '|' + s.id)) return 'Pinned';
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const d = new Date((s.last_active || s.started_at || 0) * 1000); d.setHours(0, 0, 0, 0);
    const days = Math.round((t0 - d) / 864e5);
    return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? 'Previous 7 days' : 'Older';
  };
  // chats that wait for you stand first, then the ones at work, then the pinned ones and the days
  const RANK = { you: 0, run: 1, '': 2 };
  let drawn = '';
  const states = () => (cur().rows || []).map(s => stateOf(s)).join();
  // while something works, only its line changes; the list is drawn again when a chat starts, ends or waits
  const stepTick = () => {
    if (!cur().rows || renaming || document.hidden) return;
    if (states() !== drawn) { drawList(); return; }
    rowsEl.querySelectorAll('.cx-row.is-run, .cx-row.is-you').forEach(n => { const s = rowFor(n), d = s && doing(s), t = n.querySelector('.cx-say'); if (d && t && t.textContent !== d.say) t.textContent = d.say; });
  };
  const drawList = () => {
    drawn = states();
    const L = cur(), nm = esc(A.agentName(agent)), runs = S.scope === 'runs';
    root.querySelector('#cx-total').textContent = L.rows && L.total ? n0(L.total) : '';
    if (!L.rows && L.err) { rowsEl.innerHTML = `<div class="cx-lempty">${empty(esc(didNotLoad('the chats')), `${esc(whyNot(L.err))} You can still start a new chat.`, 'warn', 'cau', tryAgain('data-l="refresh"'))}</div>`; return; }
    if (!L.rows) { markIn(rowsEl, `Loading ${A.agentName(agent)}'s ${runs ? 'scheduled runs' : 'chats'}`); return; }
    const q = S.q.trim().toLowerCase();
    const pins = pinned();
    const rows = L.rows.filter(s => !q || titleOf(s).toLowerCase().includes(q))
      .sort((a, b) => { const ra = RANK[stateOf(a)], rb = RANK[stateOf(b)]; if (ra !== rb) return ra - rb; const pa = pins.indexOf(a.agent + '|' + a.id), pb = pins.indexOf(b.agent + '|' + b.id); if (pa >= 0 || pb >= 0) return (pa < 0 ? 1e9 : pa) - (pb < 0 ? 1e9 : pb); return (b.last_active || b.started_at || 0) - (a.last_active || a.started_at || 0); });
    // the last answer failed: what was there stays, and a line says that it may be old
    const old = L.err ? `<div class="cx-lwait" role="status"><span>${nm} did not answer. These chats may be out of date.</span><button class="btn btn-sm" type="button" data-l="refresh">Try Again</button></div>` : '';
    if (!rows.length) {
      rowsEl.innerHTML = `${old}<div class="cx-lempty">${q ? empty(`No chat has ${esc(S.q.trim())} in its title`, 'Manage chats also searches inside the messages', 'search', '', `<a class="btn" href="${A.href('chat', 'manage', agent)}">Search Inside Chats</a>`)
        : runs ? empty('No scheduled runs yet', `What ${nm}'s schedules run shows here`, 'calendar') 
        // a person with one agent starts here: say how, and give the button
        : A.agents.length < 2 ? empty('No chats yet', `Start one with ${nm} here`, 'chat', '', `<a class="btn" href="${A.href('chat', agent, 'new')}">New Chat</a>`)
        : empty('No chats yet', `Your chats with ${nm} show here`, 'chat')}</div>`;
      return;
    }
    let g = '';
    rowsEl.innerHTML = old + rows.slice(0, 300).map(s => { const gg = group(s); return (gg !== g ? `<div class="cx-day">${(g = gg)}</div>` : '') + rowHtml(s); }).join('');
    const ren = rowsEl.querySelector('.cx-ren input'); if (ren) { ren.focus(); ren.select(); }
  };
  // only this agent's chats are asked for. The list this browser kept from last time shows at once and is swapped when the answer
  // comes; with nothing kept the mark waits, and it never says that there are no chats before the box has said so
  const kept = keep(A);
  const loadList = async (fromKept = true) => {
    const a = agent, scope = S.scope, L = listOf(a, scope), key = `chats:${a}:${scope}`, mine = () => r.alive() && agent === a && S.scope === scope;
    if (!L.rows) { const k = fromKept && kept.get(key); if (k?.v?.rows?.length) { L.rows = k.v.rows; L.total = k.v.total || 0; } L.err = null; drawList(); }
    const ask = ++L.ask, me = A.me?.id, nowP = loadNow(A);
    const draw = () => { if (mine() && !renaming) drawList(); };
    try {
      // a schedule that only runs a script leaves a record with no message in it, about 90 a day for one agent: those are not chats
      const j = await A.h('/sessions', a, { q: { limit: 60, offset: 0, order: 'recent', ...(scope === 'chats' ? {} : { min_messages: 1 }), ...(scope === 'chats' ? { exclude_sources: AUTO.join(',') } : scope === 'runs' ? { sources: AUTO.join(',') } : {}) } });
      if (L.ask !== ask || A.me?.id !== me) return;
      const was = new Map((L.rows || []).map(s => [s.id, s]));
      const got = (j.sessions || []).map(s => ({ ...s, agent: a, title: strip(s.title), preview: strip(s.preview), said: LAST.get(a + '|' + s.id)?.t || was.get(s.id)?.said || '' }));
      const customers = got.filter(s => KD.test(s.title || ''));
      for (const s of customers) { s.kd = was.get(s.id)?.kd || {}; s.source = 'kirimdev'; }
      // a chat you just started here has no message on the box yet, and stays
      if (scope === 'all') for (const s of L.rows || []) if (LIVE.get(a + '|' + s.id)?.run && !got.some(x => x.id === s.id)) got.unshift(s);
      Object.assign(L, { rows: got, total: j.total ?? got.length, at: Date.now(), err: null });
      if (mine()) chat?.known();
      const save = () => { if (me && A.me?.id === me) kept.set(key, { rows: L.rows, total: L.total }); };
      save(); draw();
      // the last words and what works now come after the rows, so the list never waits for them
      Promise.all([nowP, lastWords(A, a, got)]).then(() => { if (L.ask !== ask) return; save(); draw(); });
      // A safe generic label hides the internal id until the name arrives. Never hold up unrelated rows.
      if (customers.length && A.isAdmin()) kdNames(A).then(names => {
        if (L.ask !== ask || A.me?.id !== me) return;
        for (const s of customers) s.kd = names[a]?.[s.title] || s.kd;
        save(); draw(); if (sid && mine() && customers.some(s => s.id === sid)) setCrumb();
      });
      if (sid && mine()) { const s = rowOf(agent, sid); if (s) { const m = seen(); m[agent + '|' + sid] = s.message_count; ls.set('aq3-seen', m); setCrumb(); } }
    } catch (e) { if (L.ask === ask) { L.err = e || {}; draw(); } }
  };
  const tick = setInterval(() => { if (document.visibilityState === 'visible') loadList(); }, 20000);
  const steps = setInterval(stepTick, 1500);

  // ---------- list clicks: the agent, the filter, row menus, renaming in place ----------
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
  // the agent, search, New chat and Manage chats follow the agent and the kind shown
  const drawHead = () => {
    document.querySelectorAll('[data-l="who"]').forEach(b => { b.innerHTML = agentBtn(A, agent, phone ? 28 : 24); });
    const w = searchWords(A, agent), q = root.querySelector('#cx-q'), f = root.querySelector('.cx-filter');
    q.placeholder = w; q.setAttribute('aria-label', w);
    f.setAttribute('aria-pressed', S.scope !== 'chats');
    root.querySelector('.cx-list').setAttribute('aria-label', `${A.agentName(agent)}'s chats`);
    root.querySelector('.cx-lf').href = A.href('chat', 'manage', agent);
    document.querySelectorAll('.cx-compose').forEach(c => { c.href = A.href('chat', agent, 'new'); });
  };
  const refresh = () => { Object.assign(cur(), { rows: null, err: null }); drawList(); loadList(false); };
  const setKind = v => { if (v === S.scope) return; S.scope = v; ls.set('aq3-chat-scope', v); drawHead(); rowsEl.scrollTop = 0; drawList(); loadList(); };
  const filterMenu = b => listMenu(b, [{ head: 'Show' }, ...KINDS.map(([v, label, sub, ic]) => ({ label, sub, icon: ic, on: S.scope === v, run: () => setKind(v) })), '-',
    { label: 'Refresh the list', icon: 'refresh', note: cur().at ? new Date(cur().at).toTimeString().slice(0, 5) : '', run: refresh }], { width: 256, label: 'Filter and refresh', cls: 'cx-kinds' });
  const rowFor = n => { const k = n.closest('[data-k]')?.dataset.k; if (!k) return null; const [a, ...id] = k.split('|'); return rowOf(a, id.join('|')); };
  root.querySelector('.cx-list').addEventListener('click', e => {
    const l = e.target.closest('[data-l]')?.dataset.l;
    if (l === 'agent') { agentMenu(e.target.closest('[data-l]')); return; }
    if (l === 'filter') { filterMenu(e.target.closest('[data-l]')); return; }
    if (l === 'refresh') { refresh(); return; }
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

  // ---------- the header bar: the chat's name, its menu, then the frame's own (Watch, the bell) ----------
  const crumb = t => { A.crumb(t); const c = document.querySelector('#crumb'); if (c && !phone) { c.innerHTML = `<span class="cur">${esc(t)}</span>`; } };
  const setCrumb = () => { const s = sid && rowOf(agent, sid); crumb(s ? titleOf(s) : chatTitle || (sid ? 'Chat' : 'New chat')); drawPhoneHead(); };
  // the agent's screen and my browser sit in the frame's top bar on every page (frame.js, chat-screen.js)
  const drawBar = () => {
    const bar = A.bar(`<button class="icbtn" type="button" data-b="more" aria-haspopup="menu" aria-expanded="false" aria-label="More for this chat" title="More for this chat">${icon('more')}</button>`);
    bar.onclick = e => { const b = e.target.closest('[data-b="more"]'); if (b) chatMenu(b); };
  };
  // switch agent: your own agent, the others, each with what is wrong with it, then every agent's chats in one place (for admins)
  const agentMenu = b => {
    const ph = A.phone(), home = A.homeAgent(); let tags = {};
    const pick = a => {
      if (a === agent) return;
      if (!sid) A.carryDraft(agent, a);   // what you typed for a new chat goes with you
      A.setAgent(a); S.q = '';
      if (phone && !a0) { agent = S.top = a; root.querySelector('#cx-q').value = ''; rowsEl.scrollTop = 0; drawHead(); drawList(); loadList(); } else A.go(A.href('chat', a, 'new'));   // a phone stays on the list
    };
    // a chat of another agent that waits for you comes before that agent's own trouble: its list is not on the screen
    const waits = a => a !== agent && [...NOW.values()].some(x => x.agent === a && x.state === 'you');
    const one = a => { const t = waits(a) ? { tag: 'Needs you', tone: 'cau' } : tags[a]; return row({ label: A.agentName(a), sub: A.agentTitle(a) || '', on: a === agent, lead: A.av(a, ph ? 32 : 28), end: t ? tag(t.tag, t.tone) : '' }, A.agents.indexOf(a)); };
    const rows = q => {
      const hit = a => !q || (A.agentName(a) + ' ' + (A.agentTitle(a) || '')).toLowerCase().includes(q), rest = A.agents.filter(a => a !== home && hit(a));
      return (hit(home) ? '<div class="cmd-group">Your agent</div>' + one(home) : '') + (rest.length ? '<div class="cmd-group">Other agents</div>' + rest.map(one).join('') : '') || '<p class="cx-menu-none">No agent has that name</p>';
    };
    const foot = [A.isAdmin() ? row({ label: "Every agent's chats", icon: 'archive' }, 'every') : '', A.can('agents/profiles') ? row({ label: 'Manage agents', icon: 'settings' }, 'manage') : ''].join('');
    menu(b, `<label class="search cx-menu-find">${icon('search')}<input type="search" placeholder="Find an agent" aria-label="Find an agent" autocomplete="off"></label><div class="cx-menu-rows">${rows('')}</div>${foot ? '<div class="pop-sep"></div>' + foot : ''}`, (el, close) => {
      const list = el.querySelector('.cx-menu-rows'), q = el.querySelector('input');
      const draw = () => { list.innerHTML = rows(q.value.trim().toLowerCase()); };
      q.addEventListener('input', draw);
      q.addEventListener('keydown', e => { if (e.key === 'Enter') { const f = list.querySelector('[data-i]'); if (f) { close(); pick(A.agents[+f.dataset.i]); } } });
      el.addEventListener('click', e => { const x = e.target.closest('[data-i]'); if (!x) return; close(); if (x.dataset.i === 'manage') A.go('#/agents'); else if (x.dataset.i === 'every') A.go('#/chat/manage'); else pick(A.agents[+x.dataset.i]); });
      if (!ph) setTimeout(() => q.focus(), 0);
      agentTags(A).then(t => { tags = t; if (el.isConnected) draw(); }).catch(() => {});
    }, { role: 'menu', width: 320, label: 'Switch agent', cls: 'cx-agents' });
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
      { label: 'Manage chats', icon: 'archive', run: () => A.go(A.href('chat', 'manage', agent)) },
      '-', { label: 'Delete', icon: 'trash', danger: true, run: () => actions.del(s) },
    ] : [...watch, { label: 'Manage chats', icon: 'archive', run: () => A.go(A.href('chat', 'manage', agent)) }], { width: 200, alignLeft: false });
  };
  const newHead = () => {
    const nm = esc(A.agentName(agent)), solo = A.agents.length < 2, in_ = `${A.av(agent, 28, A.agentRing ? A.agentRing(agent) : '')}<span class="two"><span>${nm}${solo ? '' : icon('down', 'chev')}</span><small>New chat</small></span>`;
    return solo ? `<span class="cx-ph-a">${in_}</span>` : `<button class="cx-ph-a" type="button" data-b="agent" aria-haspopup="menu" aria-expanded="false" aria-label="New chat with ${nm}, switch agent">${in_}</button>`;
  };
  const drawPhoneHead = () => {
    if (!(phone && a0)) { phead.hidden = true; return; }
    phead.hidden = false;
    const s = sid && rowOf(agent, sid);
    phead.innerHTML = `<a class="icbtn" href="#/chat" aria-label="All chats">${icon('back')}</a>${sid || chatTitle ? `<b>${esc(s ? titleOf(s) : chatTitle || 'Chat')}</b>` : newHead()}<button class="icbtn" type="button" data-b="more" aria-label="More for this chat" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button>${A.bellHtml ? A.bellHtml('data-b="bell"') : ''}`;
    phead.querySelector('[data-b=more]').onclick = e => chatMenu(e.currentTarget);
    const ab = phead.querySelector('[data-b=agent]'); if (ab) ab.onclick = () => agentMenu(ab);
    // round 2: the open chat on a phone had no bell, unlike every other page
    phead.querySelector('[data-b=bell]').onclick = () => A.openBell?.();
  };

  // ---------- the open chat ----------
  drawList();
  // round 7: opening another chat keeps the list where you had scrolled it (app.js keeps the place in A._cxKeep)
  if (A._cxKeep != null) { if (S.top === agent) rowsEl.scrollTop = A._cxKeep; A._cxKeep = null; }
  S.top = agent;
  if (showThread) {
    drawBar(); setCrumb();
    chat = openChat(A, r, host, {
      agent, sid, row: sid ? rowOf(agent, sid) : null, find: () => sid && rowOf(agent, sid), actions,
      title: () => { const s = sid && rowOf(agent, sid); return chatTitle || (s && titleOf(s)) || ''; },
      onCreated: (id, text) => { chatTitle = alone(String(text || '').replace(/\s+/g, ' ').slice(0, 80)); if (r.alive()) { crumb(chatTitle || 'Chat'); drawPhoneHead(); } for (const k of ['chats', 'all']) { const L = listOf(agent, k); if (L.rows) { L.rows.unshift({ id, agent, title: '', preview: text, source: 'api_server', started_at: Date.now() / 1000, last_active: Date.now() / 1000, message_count: 1 }); L.total++; } } drawList(); setTimeout(() => r.alive() && loadList(), 1500); },
      onChanged: () => { drawList(); clearTimeout(S.lt); S.lt = setTimeout(() => r.alive() && loadList(), 1200); },
      onState: () => { drawHead(); drawPhoneHead(); },   // the ring on the agent's picture
    });
    A.netCheck?.();   // an open chat can be read without the internet, so the frame's cover makes room for its note
    screenContext({ A, agent, sid: () => (chat ? chat.sid() : sid) || '', title: () => chatTitle || (sid && rowOf(agent, sid)?.title) || '' });
    // words sent here from another page (Custom Prompt, Ask to Retry) wait in the composer of a new chat
    if (!sid && A.takePrompt) { const t = A.takePrompt(agent); if (t) chat.setText(t); }
    // the chat's name in the header renames it
    const cr = document.querySelector('#crumb');
    if (cr && sid) { cr.onclick = e => { const last = cr.lastElementChild || cr; if (e.target === last || last.contains(e.target)) { const s = rowOf(agent, sid) || { id: sid, agent, title: chatTitle }; actions.rename(s); } }; cr.title = 'Click the name to rename this chat'; }
  } else {
    // a phone's chat list: the agent is the page's title, new chat the one action in the top bar
    A.crumb(); const cr = document.querySelector('#crumb');
    if (cr) { cr.innerHTML = `<span data-l="who">${agentBtn(A, agent, 28)}</span>`; cr.onclick = e => { const b = e.target.closest('[data-l="agent"]'); if (b) agentMenu(b); }; }
    A.bar(`<a class="icbtn ph-main cx-compose" href="${A.href('chat', agent, 'new')}" aria-label="New chat" title="New chat">${icon('compose')}</a>`);
    drawPhoneHead();
  }
  // the command bar's Use my browser opens your own browser beside the chat
  const useMine = { label: 'Use my browser', ic: 'globe', run: () => openScreen(A, 'mine', { agent }) };
  A.commands = (A.commands || []).filter(c => c.label !== useMine.label); A.commands.push(useMine);
  drawHead();
  // Four quick hops used to queue four full refreshes. Only the final view needs a new list.
  let refreshTimer;
  if (!cur().rows || Date.now() - cur().at > 5000) loadList(); else refreshTimer = setTimeout(() => loadList(), 400);

  // the page is drawn for the width it opens in: a turned tablet or a resized window kept the phone's bar beside the wide one.
  // What you typed is kept per chat, so drawing it again loses nothing
  const mq = matchMedia('(max-width: 640px)'), turned = () => { if (r.alive()) A.redraw(); }; mq.addEventListener('change', turned);

  return late => {
    mq.removeEventListener('change', turned);
    clearTimeout(refreshTimer); clearTimeout(restT); clearTimeout(hold?.t); clearInterval(tick); clearInterval(steps); clearTimeout(S.lt); chat && chat.leave(); if (late) return; screenContext(null); setTimeout(() => A.netCheck?.(), 0);
    A.commands = (A.commands || []).filter(c => c !== useMine);
    const cr = document.querySelector('#crumb'); if (cr) { cr.onclick = null; cr.removeAttribute('title'); }
    // a hop to another chat keeps the layout; leaving Chat drops it only when the next page clears this one (app.js swapNow)
    if (!A._chatHop) A._afterClear = () => html.classList.remove('cx-on', 'cx-thread');
    const bar = document.querySelector('#bar-extra'); if (bar) bar.onclick = null;
  };
}
