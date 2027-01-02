// Chat (boards "aqeelOS | Next Version", section Chat, 23 Dec 2026; frame boards "Live Screen" and "Browser Side Panel").
// The list on the left is one agent's at a time (owner: "it literally shows all of the agent like an inbox ... I want to
// separate it per agent, since every user will have like a different dedicated agent"): the agent stands on top and is
// switched there, with a filter (chats, scheduled runs, all) and Manage chats above pinned and day groups. Each person opens in their own agent (A.homeAgent). The open chat fills the rest under the header bar.
// Addresses: #/chat (a new chat with your agent; the list on a phone), #/chat/<agent>/<chat id>, #/chat/<agent>/new,
// #/chat/manage (every agent's chats), #/chat/manage/<agent>. The parts live in chat-thread.js (one chat), chat-composer.js, chat-md.js, chat-screen.js,
// chat-manage.js and chat-ui.js. Chats come from each agent's engine (/hapi /sessions); rename PATCH /hapi /sessions/<id>,
// delete DELETE /gapi /api/sessions/<id> (else /hapi), fork POST /gapi /api/sessions/<id>/fork, export /hapi /sessions/<id>/export.
import { patchRows } from '../nav.js';
import { icon } from '../icons.js';
import { esc, when, n0, plural, alone } from '../fmt.js';
import { plainTitle } from './chat-people.js';
import { records, includesSession, pinKey, historyHref, listHref, sessionRow, unreadCount, shortTitle, locationText, sourceType, searchRow, historyHtml, followUp } from './chat-conversations.js';
import { needsLabel, sessionTitle } from './chat-title.js';
import { empty, tag, tryAgain, didNotLoad } from '../ui.js';
import { chLogo, kindOf, kindName } from '../cues.js';
import { AUTO, srcName, srcIcon, listMenu, menu, row, ring, markIn, listGroups, listFolds, conversationList, rowPress, phoneActions, cssReady, stepInfo, searchMessages } from './chat-ui.js';
import { chatActivity, waitLabel, waitingAge } from './chat-bell.js';
import { stepWords } from './needs.js';
import { agentTags } from './chat-agents.js';
import { keep } from '../snap.js';
import { openChat, carryOn, takesMessages, LIVE, liveSay, whyNot, prefetchChat } from './chat-thread.js';
import { openScreen, screenContext, isOpen, freshFlows } from './chat-screen.js';
import { openFlow, flowChats } from './flow-host.js';
import { renderManage } from './chat-manage.js';
import { renameChat, deleteChat } from './chat-change.js';

const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
// what each agent's list holds, per agent and kind (chats, scheduled runs, all), for the person signed in
const S = { viewer: null, by: {}, of: '', top: '', scope: ls.get('aq3-chat-scope', 'chats'), q: '', lt: 0 };
const listOf = (a, scope = S.scope) => (S.by[a + '|' + scope] ||= { rows: null, total: 0, at: 0, err: null, ask: 0 });
const listsOf = a => Object.keys(S.by).filter(k => k.startsWith(a + '|')).map(k => S.by[k]);
const strip = s => String(s || '').replace(/\s*\[This carries on the chat [\s\S]*$/, '').replace(/^\[Use these tools for this:[^\]]*\]\s*/, '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/\n?\[Attached file: [^\]]+\]/g, '').trim();
const storageKey = key => key + ':' + S.of;
const aliasKey = s => storageKey('aq3-alias') + ':' + pinKey(s);
const titleOf = s => s.displayTitle || (s.conversation && ls.get(aliasKey(s), '')) || (s.kd ? s.kd.name || 'WhatsApp customer' : s.listInfo || needsLabel(s) ? alone(sessionTitle(s, plainTitle)) : alone(plainTitle(s.title) || plainTitle(s.preview) || 'Untitled chat'));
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
const pinned = () => ls.get(storageKey('aq3-pinned'), []);
// under each title the agent's last words, asked for again only when the chat has new messages; and which of your chats work or
// wait, from the box (the same answer as the menu's number)
const LAST = new Map(); let NOW = new Map();
const lastWords = async (A, a, rows) => {
  // The grouped response already carries safe previews for the whole authorized page.
  if (rows.every(s => s.conversation)) return true;
  const me = A.me, ask = rows.filter(s => {
    const item = LAST.get(a + '|' + s.id);
    return !item || item.n !== (s.message_count ?? s.last_active) || item.title !== s.title;
  }).slice(0, 80);
  const r = ask.length ? await A.ui('/chat/last', { body: { agent: a, sids: ask.map(s => s.id), labels: ask.filter(needsLabel).map(s => s.id) } }).catch(() => null) : null;
  if (A.me !== me) return false;
  if (r?.last) for (const s of ask) LAST.set(a + '|' + s.id, { n: s.message_count ?? s.last_active, title: s.title, t: r.last[s.id] || '', info: r.labels?.[s.id] });
  for (const s of rows) {
    const item = LAST.get(a + '|' + s.id);
    s.said = item?.t || s.said || '';
    if (needsLabel(s)) s.listInfo = item?.info;
  }
  return !!r?.last;
};
const loadNow = async A => !!(await chatActivity(A));
const seen = () => ls.get(storageKey('aq3-seen'), {});

// what you can do to a chat, from its row, its menu or Manage chats
export function chatActions(A, hooks = {}) {
  const ref = s => encodeURIComponent(s.id);
  return {
    async rename(s, title) {
      if (s.external && s.conversation) {
        const v = await A.prompt({ title: 'Rename for me', label: 'Name on this device', value: titleOf(s) });
        if (v == null || S.of !== A.me?.id) return false;
        ls.set(aliasKey(s), v.trim().slice(0, 120)); hooks.changed?.(s); return true;
      }
      if (title === undefined && hooks.renameInPlace && hooks.renameInPlace(s)) return false;
      const v = title ?? await A.prompt({ title: 'Rename this chat', label: 'Name', value: needsLabel(s) ? titleOf(s) : s.title || '' });
      if (!v) return false;
      const ok = await A.act(null, () => renameChat(A, s.agent, s.id, v), 'Renamed');
      if (ok === undefined) return false;
      s.title = v; s.title_source = 'user'; LAST.delete(s.agent + '|' + s.id);
      for (const L of listsOf(s.agent)) for (const row of L.rows || []) if (row.id === s.id) Object.assign(row, { title: v, title_source: 'user' });
      hooks.changed && hooks.changed(s); return true;
    },
    pin(s) { const l = pinned(), k = pinKey(s), on = l.includes(k); ls.set(storageKey('aq3-pinned'), on ? l.filter(x => x !== k) : [k, ...l]); A.toast(on ? 'Unpinned' : 'Pinned to the top of the list'); hooks.changed && hooks.changed(s); },
    async fork(s) {
      if (s.external) { A.go(historyHref(A, s)); return; }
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
const searchWords = () => 'Filter by name';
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
  if (S.of !== A.me?.id) { S.of = A.me?.id; S.by = {}; S.q = ''; S.top = null; LAST.clear(); NOW.clear(); }   // another person signed in here
  if (S.viewer !== A.me) { S.viewer = A.me; S.by = {}; LAST.clear(); NOW.clear(); LIVE.clear(); }
  A.clearChatMemory = () => {
    Object.assign(S, { viewer: null, of: '', by: {}, q: '', top: null });
    namesCache = null; LAST.clear(); NOW.clear(); LIVE.clear();
  };
  // Search can use this sign-in's authorized rows, including personal titles, never an unchecked disk copy.
  A.chatRows = a => {
    if (S.viewer !== A.me || !A.agents.includes(a)) return null;
    const rows = listsOf(a).filter(l => l.authorized === A.me && l.rows).flatMap(l => l.rows);
    return rows.length ? rows.map(x => ({ ...x, displayTitle: titleOf(x) })) : null;
  };
  if (a0 === 'manage' && !A.agents.includes('manage')) {
    html.classList.remove('cx-on', 'cx-thread');
    return renderManage(A, r, el, chatActions(A));
  }
  // the address names the agent; without one it is the agent you talk to now, and at first your own
  let agent = a0 && A.agents.includes(a0) ? a0 : A.curAgent();
  if (a0 && agent !== A.agent) A.setAgent(agent);
  if (!A.phone() || S.top !== agent) S.q = '';   // what you looked for in one agent's chats does not filter another's
  const sid = a0 === agent && a1 && a1 !== 'new' ? a1 : null;
  const historyView = !!sid && r.arg[2] === 'history';
  const draftOrigin = a0 === agent && a1 === 'new' && r.arg[2] === 'private' && r.arg[3];
  const viewer = A.me;
  const phone = A.phone();
  const showThread = !phone || !!a0;
  html.classList.add('cx-on'); html.classList.toggle('cx-thread', phone && !!a0);
  el.innerHTML = `<div class="cx${phone && showThread ? ' open' : ''}"><div class="cx-main"><div class="cx-phead" hidden></div><div class="cx-body"><div class="cx-host"></div></div></div></div>`;
  const root = el.querySelector('.cx'), host = root.querySelector('.cx-host'), phead = root.querySelector('.cx-phead');
  if (phone) phoneActions(host);
  const { list, rowsEl, listen, leaveList } = conversationList(A, r, root, {
    key: 'chat:' + agent, label: `${A.agentName(agent)}'s chats`,
    compose: `<a class="icbtn cx-compose" href="${A.href('chat', agent, 'new')}" aria-label="New chat" title="New chat">${icon('compose')}</a>`,
    search: `<input type="search" id="cx-q" placeholder="${esc(searchWords())}" aria-label="${esc(searchWords())}" autocomplete="off" value="${esc(S.q)}">`,
  });
  let chat = null, renaming = null, chatTitle = '';

  // ---------- the list ----------
  const cur = () => listOf(agent);
  let opened = null;
  const rowOf = (ag, id) => {
    if (opened && ag === agent && id === opened.id) return opened;
    const s = listsOf(ag).map(L => L.rows?.find(x => includesSession(x, id))).find(Boolean);
    return s && sessionRow(s, id);
  };
  let answered = false;   // a reply came while you were in the chat: what it added is read, not new
  const read = (id, count) => {
    if (!r.alive() || A.me !== viewer || historyView || document.hidden || count == null) return;
    const m = seen(); m[agent + '|' + id] = count; ls.set(storageKey('aq3-seen'), m);
  };
  // what a chat does right now: from this page's own reply, else from the box
  const sessionState = s => {
    const k = s.agent + '|' + s.id, C = LIVE.get(k), mine = liveSay(C), n = NOW.get(k);
    if (mine?.state === 'you' && !n) return { ...mine, sid: s.id, say: waitLabel(mine.now ? 'approve' : C.secrets?.[0]?.kind) };
    if (n?.state !== 'you' && mine?.state === 'run') return mine;
    if (!n) return null;
    return n.state === 'you' ? { state: 'you', sid: s.id, say: waitLabel(n.ask) + ' · ' + waitingAge(n.since), now: n.ask === 'approve' } : { state: 'run', say: stepWords(n.now, n.step, n.total, n.tool ? stepInfo(n.tool).name : '') };
  };
  const doing = s => {
    if (!s.members?.length) return sessionState(s);
    const states = s.members.map(m => sessionState({ agent: s.agent, id: m.id }));
    return states.find(d => d?.state === 'you') || states.find(Boolean);
  };
  const stateOf = s => {
    const d = doing(s); if (d) return d.state;
    return s.is_active && Date.now() / 1000 - (s.last_active || 0) < 180 ? 'run' : '';
  };
  // a chat from another app has that app's logo before its last words; one from this app has none
  const WEB = ['web', 'api_server', 'bot_room'];
  const sourceIcon = s => {
    if (WEB.includes(s.source || 'web') && !s.external) return '';
    const kind = kindOf(s.source), nm = s.external ? locationText(s).split(/ [·/] /)[0] : AUTO.includes(s.source) ? 'Scheduled run' : s.source === 'kirimdev' ? 'Kirimdev WhatsApp' : kind ? kindName(kind) : srcName(s.source);
    return `<span class="cx-via" role="img" aria-label="${esc(nm)}" title="${esc(nm)}">${nm === 'T3 Code' ? icon('terminal') : kind && !AUTO.includes(s.source) ? chLogo(kind, 16) : icon(srcIcon(s.source))}</span>`;
  };
  // what stands under the title: whose chat it is when it is not yours, else the last words; never "no messages" for a chat that has some
  const under = s => s.person ? `${s.person}'s chat` : s.said || (s.kd && !s.kd.name && s.kd.phone ? 'No name saved yet' : s.message_count ? plural(s.message_count, 'message') : 'No messages yet');
  const rowHtml = s => {
    const k = s.agent + '|' + s.id, st = stateOf(s), pin = pinned().includes(pinKey(s)), on = s.agent === agent && includesSession(s, sid);
    const unread = unreadCount(s, seen()), title = titleOf(s), d = st && doing(s);
    const original = s.originalTitle && s.originalTitle !== title ? s.originalTitle : '';
    const place = locationText(s), type = sourceType(place, kindOf(s.source), title);
    const detail = type.match(/\b(Direct|Group|Topic)\b/i)?.[0];
    const context = detail && !title.toLowerCase().includes(detail.toLowerCase()) ? detail : '';
    const href = d?.state === 'you' && d.sid ? A.href('chat', s.agent, d.sid) : listHref(A, s);
    const label = [title, place, original, d?.say || under(s), pin ? 'Pinned' : '', unread ? unread + ' unread' : ''].filter(Boolean).join(', ');
    const via = s => sourceIcon(s) + (context ? `<span class="cx-source">${esc(context)}</span>` : '');
    if (title.includes(' / ')) s = { ...s, displayTitle: shortTitle(title, phone ? 32 : 23) };
    // the time sits top right, beside the title; the unread count (or the working ring, the key, the pin) under it. On a computer
    // ⋯ takes the time's place on hover; on a phone, press and hold.
    const mark = st === 'run' ? ring(14) : st === 'you' ? `<span class="cx-mk cau">${icon('key')}</span>` : unread ? `<span class="cx-unread num">${unread}</span>` : S.flowChats?.has(s.id) ? `<span class="cx-mk" title="It has a flow">${icon('bolt')}</span>` : pin ? `<span class="cx-mk">${icon('star')}</span>` : '';
    if (renaming === k) return `<div class="cx-ren" data-k="${esc(k)}"><input class="input" value="${esc(needsLabel(s) ? titleOf(s) : s.title || '')}" aria-label="New name for this chat" spellcheck="false"><small>Enter saves, Esc cancels</small></div>`;
    return `<div class="cx-row${on ? ' on' : ''}${st ? ' is-' + st : ''}${unread ? ' is-new' : ''}" data-k="${esc(k)}"><a class="cx-ra" href="${esc(href)}" aria-label="${esc(label)}"${on ? ' aria-current="page"' : ''}><span class="cx-rt"><span class="cx-r1" title="${esc(title)}"><span class="cx-title">${esc(titleOf(s))}</span><span class="num cx-when">${st ? '' : esc(when(s.last_active || s.started_at))}</span></span><span class="cx-r2">${via(s)}<span class="cx-say">${esc(alone(d ? d.say : under(s)))}</span><span class="cx-rm">${mark}</span></span></span></a><button class="icbtn cx-rmore" type="button" data-more aria-label="More for ${esc(title)}" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button></div>`;
  };
  const group = s => {
    const st = stateOf(s); if (st) return st === 'you' ? 'Needs you' : 'Working';
    if (pinned().includes(pinKey(s))) return 'Pinned';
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
    if (!r.alive() || viewer !== A.me) return;
    drawn = states();
    const L = cur(), nm = esc(A.agentName(agent)), runs = S.scope === 'runs';
    document.documentElement.classList.remove('list-has-wait');
    if (!L.rows && L.err) { rowsEl.innerHTML = `<div class="cx-lempty">${empty(esc(didNotLoad('the chats')), `${esc(whyNot(L.err))} You can still start a new chat.`, 'warn', 'cau', tryAgain('data-l="refresh"'))}</div>`; return; }
    if (!L.rows) { markIn(rowsEl, `Loading ${A.agentName(agent)}'s ${runs ? 'scheduled runs' : 'chats'}`); return; }
    const q = S.q.trim().toLowerCase();
    const pins = pinned();
    const rows = L.rows.filter(s => !q || searchRow(s, titleOf(s), q))
      .sort((a, b) => { const ra = RANK[stateOf(a)], rb = RANK[stateOf(b)]; if (ra !== rb) return ra - rb; const pa = pins.indexOf(pinKey(a)), pb = pins.indexOf(pinKey(b)); if (pa >= 0 || pb >= 0) return (pa < 0 ? 1e9 : pa) - (pb < 0 ? 1e9 : pb); return (b.last_active || b.started_at || 0) - (a.last_active || a.started_at || 0); });
    // the last answer failed: what was there stays, and a line says that it may be old
    const old = L.err ? `<div class="cx-lwait" role="status"><span>${nm} did not answer. These chats may be out of date.</span><button class="btn btn-sm" type="button" data-l="refresh">Try Again</button></div>` : '';
    if (!rows.length) {
      rowsEl.innerHTML = `${old}<div class="cx-lempty">${q ? empty('No matches', '', 'search', '', searchMessages(q, ''))
        : runs ? empty('No scheduled runs yet', 'Completed runs appear here.', 'calendar')
        // a person with one agent starts here: say how, and give the button
        : A.agents.length < 2 ? empty('No chats yet', `Start one with ${nm} here`, 'chat', '', `<a class="btn" href="${A.href('chat', agent, 'new')}">New Chat</a>`)
        : empty('No chats yet', `Your chats with ${nm} show here`, 'chat')}</div>`;
      return;
    }
    const folds = listFolds(viewer, 'chat', agent);
    const groups = listGroups(rows, group, folds, rowHtml, s => stateOf(s) === 'run', s => unreadCount(s, seen()), !!q);
    patchRows(rowsEl, old + groups + (L.more ? '<button class="btn cx-more-chats" type="button" data-l="more">Load more conversations</button>' : '') + searchMessages(q));
    document.documentElement.classList.toggle('list-has-wait', !!rowsEl.querySelector('.is-you'));
    const ren = rowsEl.querySelector('.cx-ren input'); if (ren && ren !== document.activeElement) { ren.focus(); ren.select(); }
  };
  // only this agent's chats are asked for. The list this browser kept from last time shows at once and is swapped when the answer
  // comes; with nothing kept the mark waits, and it never says that there are no chats before the box has said so
  const kept = keep(A);
  const loadList = async (fromKept = true, more = false) => {
    const a = agent, scope = S.scope, L = listOf(a, scope), key = `chats:${a}:${scope}`, mine = () => r.alive() && agent === a && S.scope === scope;
    if (!L.rows) {
      // Do not unlock a disk snapshot until this sign-in has successfully read this list.
      if (L.authorized && L.authorized === A.me) {
        const k = fromKept && kept.get(key); if (k?.v?.rows?.length) { L.rows = k.v.rows; L.total = k.v.total || 0; }
      }
      L.err = null; drawList();
    }
    const ask = ++L.ask, owner = A.me, me = A.me?.id, nowP = loadNow(A);
    const draw = () => { if (mine() && !renaming) drawList(); };
    try {
      // a schedule that only runs a script leaves a record with no message in it, about 90 a day for one agent: those are not chats
      const limit = more ? 60 : Math.max(60, L.loaded || 0), offset = more ? L.loaded || 0 : 0;
      let grouped = !!A.ui, j;
      if (grouped) {
        try {
          const page = n => A.ui('/chat/conversations', { q: { agent: a, scope, limit: 60, offset: n } });
          j = await page(offset);
          while (!more && j.sessions.length < limit && j.more && L.ask === ask && A.me?.id === me) {
            const extra = await page(j.sessions.length);
            if (!extra.sessions.length) break;
            j.sessions.push(...extra.sessions); j.more = extra.more;
          }
        }
        catch (e) { if (![404, 501].includes(e.status)) throw e; grouped = false; }
      }
      if (!grouped) j = await A.h('/sessions', a, { q: { limit, offset, order: 'recent', ...(scope === 'chats' ? {} : { min_messages: 1 }), ...(scope === 'chats' ? { exclude_sources: AUTO.join(',') } : scope === 'runs' ? { sources: AUTO.join(',') } : {}) } });
      if (L.ask !== ask || A.me !== owner || (L.authorized && L.authorized !== A.me)) return;
      const was = new Map((L.rows || []).map(s => [s.id, s]));
      let got = (j.sessions || []).map(s => {
        const cached = LAST.get(a + '|' + s.id), title = strip(s.title);
        return { ...s, agent: a, title, preview: strip(s.preview), listInfo: grouped ? s.listInfo : cached?.title === title ? cached?.info : undefined, said: grouped ? s.said : cached?.t || was.get(s.id)?.said || '' };
      });
      const customers = grouped ? [] : got.filter(s => KD.test(s.title || ''));
      for (const s of customers) { s.kd = was.get(s.id)?.kd || {}; s.source = 'kirimdev'; }
      const next = offset + got.length;
      if (more || grouped) got = [...new Map([...(more ? L.rows : []), ...got].map(s => [s.conversation || s.id, s])).values()];
      L.loaded = next; L.more = (j.more ?? next < j.total) && next > offset;
      // a chat you just started here has no message on the box yet, and stays
      if (scope === 'all') for (const s of L.rows || []) if (LIVE.get(a + '|' + s.id)?.run && !got.some(x => x.id === s.id)) got.unshift(s);
      Object.assign(L, { authorized: A.me, rows: got, total: j.total ?? got.length, at: Date.now(), err: null });
      if (mine()) {
        chat?.known();
        if (sid && answered) { const s = got.find(x => includesSession(x, sid)); if (s) read(sid, sessionRow(s, sid).message_count); }
      }
      const save = () => { if (me && A.me === owner) kept.set(key, { rows: L.rows, total: L.total }); };
      save(); draw();
      // the last words and what works now come after the rows, so the list never waits for them
      Promise.all([nowP, lastWords(A, a, got)]).then(() => {
        if (L.ask !== ask) return;
        if (A.me !== owner) return;
        save(); draw(); if (sid && mine()) setCrumb();
      });
      // A safe generic label hides the internal id until the name arrives. Never hold up unrelated rows.
      if (customers.length && A.isAdmin()) kdNames(A).then(names => {
        if (L.ask !== ask || A.me !== owner || (L.authorized && L.authorized !== A.me)) return;
        for (const s of customers) s.kd = names[a]?.[s.title] || s.kd;
        save(); draw(); if (sid && mine() && customers.some(s => s.id === sid)) setCrumb();
      });
      if (sid && mine()) setCrumb();
    } catch (e) {
      if (L.ask !== ask || A.me !== owner || (L.authorized && L.authorized !== A.me)) return;
      if (e.status === 401 || e.status === 403) {
        for (const list of listsOf(a)) Object.assign(list, { authorized: null, rows: null, total: 0, more: false });
        kept.set(key, { rows: [], total: 0 }); LAST.clear(); renaming = null;
        if (mine() && sid) deny();
      }
      L.err = e; draw();
    }
  };
  const tick = setInterval(() => { if (document.visibilityState === 'visible') loadList(); }, 20000);
  const steps = setInterval(stepTick, 1500);
  // The bell can learn about a reply on another device before the list refreshes.
  const activity = A.onChatActivity = rows => {
    if (!r.alive() || A.me !== viewer) return;
    NOW = rows; stepTick();
  };
  const leaveActivity = () => {
    clearInterval(tick); clearInterval(steps);
    if (A.onChatActivity === activity) delete A.onChatActivity;
  };

  // ---------- list clicks: the agent, the filter, row menus, renaming in place ----------
  const actions = chatActions(A, {
    renameInPlace: s => { if (!list.offsetWidth || phone || !rowsEl.querySelector(`[data-k="${CSS.escape(s.agent + '|' + s.id)}"]`)) return false; renaming = s.agent + '|' + s.id; drawList(); return true; },
    changed: s => { drawList(); if (s.agent === agent && s.id === sid) setCrumb(); },
    deleted: s => { if (s.agent === agent && s.id === sid) A.go(A.href('chat', agent, 'new')); else drawList(); },
  });
  const groupMenu = (s, exact) => [
    ...(!historyView || !exact ? [{ label: 'Conversation history', icon: 'clock', run: () => A.go(historyHref(A, s)) }] : []),
    { label: 'Rename for me', icon: 'note', run: () => actions.rename(s) },
    { label: pinned().includes(pinKey(s)) ? 'Unpin' : 'Pin', icon: 'star', run: () => actions.pin(s) },
    ...(exact && !historyView && !s.person ? [{ label: 'Export this session', icon: 'upload', run: () => actions.exportJson(s) }] : []),
    { label: 'Manage chats', icon: 'archive', run: () => A.go(A.href('chat', 'manage', agent)) },
  ];
  const rowMenu = (btn, s) => listMenu(btn, [
    ...(phone ? [{ head: titleOf(s) }] : []),
    ...(s.external && s.conversation ? groupMenu(s, false) : [
      { label: 'Rename', icon: 'note', run: () => actions.rename(s) },
      { label: pinned().includes(pinKey(s)) ? 'Unpin' : 'Pin', icon: 'star', run: () => actions.pin(s) },
      { label: 'Fork', icon: 'forward', run: () => actions.fork(s) },
      { label: 'Export', icon: 'upload', run: () => actions.exportJson(s) },
      '-', { label: 'Delete', icon: 'trash', danger: true, run: () => actions.del(s) },
    ]),
  ], { width: 200, beside: true });
  // the agent, search, New chat and Manage chats follow the agent and the kind shown
  const drawHead = () => {
    if (!r.alive()) return;
    const who = agentBtn(A, agent, phone ? 28 : 24);
    document.querySelectorAll('[data-l="who"]').forEach(b => { if (b._head !== who) { b.innerHTML = who; b._head = who; } });
    const w = searchWords(), q = list.querySelector('#cx-q'), f = list.querySelector('.cx-filter');
    if (q) { q.placeholder = w; q.setAttribute('aria-label', w); }
    f.setAttribute('aria-pressed', S.scope !== 'chats');
    list.setAttribute('aria-label', `${A.agentName(agent)}'s chats`);
    document.querySelectorAll('.cx-compose').forEach(c => { c.href = A.href('chat', agent, 'new'); });
  };
  const refresh = () => { Object.assign(cur(), { rows: null, err: null }); drawList(); loadList(false); };
  const setKind = v => { if (v === S.scope) return; S.scope = v; ls.set('aq3-chat-scope', v); drawHead(); rowsEl.scrollTop = 0; drawList(); loadList(); };
  const filterMenu = b => listMenu(b, [{ head: 'Show' }, ...KINDS.map(([v, label, sub, ic]) => ({ label, sub, icon: ic, on: S.scope === v, run: () => setKind(v) })), '-',
    { label: 'Manage chats', icon: 'archive', note: cur().rows && cur().total ? n0(cur().total) : '', run: () => A.go(A.href('chat', 'manage', agent)) },
    { label: 'Refresh the list', icon: 'refresh', note: cur().at ? new Date(cur().at).toTimeString().slice(0, 5) : '', run: refresh }], { width: 256, label: 'Filter and refresh', cls: 'cx-kinds' });
  const rowFor = n => { const k = n.closest('[data-k]')?.dataset.k; if (!k) return null; const [a, ...id] = k.split('|'); return rowOf(a, id.join('|')); };
  listen(list, 'click', e => {
    const l = e.target.closest('[data-l]')?.dataset.l;
    const heading = e.target.closest('[data-group]');
    if (heading) { listFolds(viewer, 'chat', agent).set(heading.dataset.group, heading.getAttribute('aria-expanded') === 'true'); drawList(); return; }
    if (l === 'agent') { agentMenu(e.target.closest('[data-l]')); return; }
    if (l === 'filter') { filterMenu(e.target.closest('[data-l]')); return; }
    if (l === 'more') { e.target.disabled = true; loadList(false, true); return; }
    if (l === 'refresh') { refresh(); return; }
    const m = e.target.closest('[data-more]'); if (m) { const s = rowFor(m); if (s) rowMenu(m, s); }
  });
  const cancelPress = rowPress(rowsEl, listen, '.cx-row', row => {
    const s = rowFor(row); if (s && !renaming) rowMenu(row.querySelector('[data-more]'), s);
  });
  // round 8: a chat starts loading when the pointer rests on its row for a moment (or a finger lands on it), so the
  // click opens it with its messages already there
  let restT = 0;
  const early = n => { const k = n?.closest('.cx-row[data-k]')?.dataset.k; if (!k) return; if (rowFor(n)?.routeCount > 1) return; const [a, ...id] = k.split('|'); prefetchChat(A, a, id.join('|')); };
  listen(rowsEl, 'pointerover', e => { clearTimeout(restT); if (e.pointerType === 'mouse') restT = setTimeout(() => early(e.target), 120); });
  listen(rowsEl, 'pointerleave', () => clearTimeout(restT));
  listen(rowsEl, 'pointerdown', e => early(e.target));
  listen(rowsEl, 'keydown', async e => {
    const i = e.target.closest('.cx-ren input'); if (!i) return;
    const key = renaming;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renaming = null; drawList(); }
    if (e.key === 'Enter') { e.preventDefault(); const s = rowFor(i), v = i.value.trim(); renaming = null; if (s && v && v !== i.defaultValue) await actions.rename(s, v); drawList(); }
    if (!renaming && key && r.alive()) rowsEl.querySelector(`[data-k="${CSS.escape(key)}"] a`)?.focus({ preventScroll: true });
  });
  listen(rowsEl, 'focusout', e => { if (e.target.matches('.cx-ren input') && renaming) { renaming = null; setTimeout(drawList, 0); } });
  if (phone) listen(list.querySelector('#cx-q'), 'input', e => { S.q = e.target.value; drawList(); });

  // ---------- the header bar: the chat's name, its menu, then the frame's own (Watch, the bell) ----------
  const crumb = t => { A.crumb(t); const c = document.querySelector('#crumb'); if (c && !phone) { c.innerHTML = `<span class="cur">${esc(t)}</span>`; } };
  const setCrumb = () => { if (denied) return; const s = sid && rowOf(agent, sid); crumb(s ? titleOf(s) : chatTitle || (sid ? 'Chat' : 'New chat')); drawPhoneHead(); };
  // the agent's screen and my browser sit in the frame's top bar on every page (frame.js, chat-screen.js)
  // Flows stand in the same side panel. An answer that makes one opens it (not over the live screen, not in Focus); after that the panel follows the chat
  const flowsOpen = () => isOpen() === 'flows';
  const showFlow = id => openScreen(A, 'flows', { agent, flow: id });
  const onFlows = (id, made) => {
    if (!r.alive()) return; const on = isOpen();
    if (made && on === 'flows' && openFlow()?.id === id) return freshFlows();
    if (on === 'flows' || (made && !on && innerWidth >= 1024 && !html.classList.contains('focus-mode') && S.flowShown !== id)) { S.flowShown = made ? id : S.flowShown; showFlow(id); }
  };
  const drawBar = () => {
    const bar = A.bar(`<button class="icbtn" type="button" data-b="flows" aria-label="Flows" title="Flows">${icon('bolt')}</button><button class="icbtn" type="button" data-b="more" aria-haspopup="menu" aria-expanded="false" aria-label="More for this chat" title="More for this chat">${icon('more')}</button>`);
    bar.onclick = e => { const b = e.target.closest('[data-b="more"]'); if (b) chatMenu(b); if (e.target.closest('[data-b="flows"]')) showFlow(chat?.flow?.() || ''); };
  };
  // switch agent: your own agent, the others, each with what is wrong with it, then every agent's chats in one place (for admins)
  const agentMenu = b => {
    const ph = A.phone(), home = A.homeAgent(); let tags = {};
    const pick = a => {
      if (a === agent) return;
      if (!sid) A.carryDraft(agent, a);   // what you typed for a new chat goes with you
      A.setAgent(a); S.q = '';
      if (phone && !a0) { agent = S.top = a; list.querySelector('#cx-q').value = ''; rowsEl.scrollTop = 0; drawHead(); drawList(); loadList(); } else A.go(A.href('chat', a, 'new'));   // a phone stays on the list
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
    const watch = A.phone() ? [{ label: `Watch ${A.agentName(agent)} Work`, icon: 'eye', run: () => openScreen(A, 'box', { agent }) }, { label: 'Flows', icon: 'bolt', run: () => showFlow(chat?.flow?.() || '') }, '-'] : [];
    if (denied || (sid && !opened && !chat)) return;
    if (s?.external && s.conversation) return listMenu(b, [...watch, ...groupMenu(s, true)], { width: 254, alignLeft: false });
    listMenu(b, s ? [
      ...(A.phone() ? [{ head: titleOf(s) }] : []), ...watch,
      { label: 'Rename', icon: 'note', run: () => actions.rename(s) },
      { label: pinned().includes(pinKey(s)) ? 'Unpin' : 'Pin', icon: 'star', run: () => actions.pin(s) },
      { label: 'Fork', icon: 'forward', run: () => actions.fork(s) },
      { label: 'Export', icon: 'upload', run: () => actions.exportJson(s) },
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
    const s = !denied && sid && rowOf(agent, sid);
    const back = draftOrigin ? A.href('chat', agent, draftOrigin) : s?.routeCount > 1 && !historyView ? historyHref(A, s) : '#/chat';
    const source = s ? locationText(s) : 'aqeelOS';
    phead.innerHTML = `<a class="icbtn" href="${esc(back)}"  aria-label="${draftOrigin ? 'Original conversation' : back === '#/chat' ? 'All chats' : 'Conversation history'}">${icon('back')}</a>${sid || chatTitle ? `<button type="button" class="cx-head-copy" aria-haspopup="dialog"><b>${esc(s ? titleOf(s) : chatTitle || 'Chat')}</b><small${source === 'aqeelOS' ? ' hidden' : ''}>${esc(source)}</small></button>` : newHead()}<button class="icbtn" type="button" data-b="more" aria-label="More for this chat" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button>${A.bellHtml ? A.bellHtml('data-b="bell"') : ''}`;
    phead.querySelector('[data-b=more]').onclick = e => chatMenu(e.currentTarget);
    const ab = phead.querySelector('[data-b=agent]'); if (ab) ab.onclick = () => agentMenu(ab);
    // round 2: the open chat on a phone had no bell, unlike every other page. Heard on the header: the frame draws the button anew with
    // each new number, and a bell that listened itself was dead from then on (2 Jan 2027)
    phead.onclick = e => { if (e.target.closest('[data-b=bell]')) A.openBell?.(); };
  };

  // ---------- the open chat ----------
  drawList();
  // Only the phone swaps the list out of the page.
  if (A._cxKeep != null) { if (S.top === agent) rowsEl.scrollTop = A._cxKeep; A._cxKeep = null; }
  S.top = agent;
  let denied = false;
  const deny = () => {
    if (!r.alive()) return;
    denied = true; chat?.leave(); chat = null; opened = null; chatTitle = '';
    for (const L of listsOf(agent)) {
      if (L.rows?.some(s => includesSession(s, sid || draftOrigin))) {
        L.rows = L.rows.filter(s => !includesSession(s, sid || draftOrigin)); L.total = Math.max(0, L.total - 1);
      }
    }
    drawList();
    host.innerHTML = empty('This conversation is unavailable', 'Check your access or open another conversation.', 'lock');
    crumb('Chat'); A.bar(''); drawPhoneHead();
  };
  const ask = async (button, record) => {
    if (record.external) {
      // A private draft must survive a phone rotation without ever falling into the ordinary composer.
      A.go(A.href('chat', agent, 'new', 'private', record.id)); return;
    }
    button.disabled = true;
    try {
      await followUp(A, { ...record, name: titleOf(record) }, from => carryOn(A, agent, from), () => r.alive() && !denied);
    } catch (e) {
      if ([401, 403].includes(e.status)) deny();
      else A.toast('Could not check the private conversation. Try again.', 'neg');
    } finally { button.disabled = false; }
  };
  const openRecord = async () => {
    let from = null;
    if (draftOrigin) {
      markIn(host, 'Checking private follow-up');
      const original = rowOf(agent, draftOrigin);
      try {
        await followUp(A, { ...original, external: true, agent, id: draftOrigin, name: original && titleOf(original) },
          draft => { from = draft; }, () => r.alive() && !denied);
        if (!from || !r.alive() || viewer !== A.me || denied) return;
      } catch (e) {
        if (!r.alive() || viewer !== A.me || denied) return;
        if ([401, 403].includes(e.status)) return deny();
        host.innerHTML = empty('Could not check this private follow-up', 'Open the original conversation or try again.', 'warn', '', tryAgain());
        host.querySelector('[data-retry]').onclick = openRecord; return;
      }
    }
    if (sid) {
      markIn(host, 'Opening the chat');
      try {
        const h = await A.ui('/chat/history', { q: { agent, sid } });
        if (!r.alive() || viewer !== A.me || denied) return;
        if (!h.routes?.some(g => g.sessions.some(m => m.id === sid))) return deny();
        opened = { ...rowOf(agent, sid), ...h, id: sid, agent };
        setCrumb();
        if (historyView) {
          host.innerHTML = historyHtml(A, agent, h, id => {
            const state = sessionState({ agent, id });
            return state?.state === 'you' ? 'Needs you' : state?.state === 'run' ? 'Working' : '';
          });
          if (h.external && !h.person && h.routes.length === 1) {
            const b = document.createElement('button'); b.className = 'btn cx-private'; b.type = 'button';
            b.innerHTML = icon('lock') + 'Ask ' + esc(A.agentName(agent)) + ' privately';
            b.onclick = () => ask(b, opened); host.querySelector('.cx-history').append(b);
          }
          return;
        }
      } catch (e) {
        if (!r.alive() || viewer !== A.me || denied) return;
        if ([401, 403].includes(e.status)) return deny();
        if ([404, 501].includes(e.status) && !historyView) {
          opened = rowOf(agent, sid);
          if (!opened) {
            const old = await A.h('/sessions/' + encodeURIComponent(sid), agent).catch(() => null);
            if (!r.alive() || viewer !== A.me || denied) return;
            if (old) opened = { ...(old.session || old), agent, id: sid };
          }
        }
        if (!opened) {
          host.innerHTML = empty('Could not open this conversation', 'Check the connection and try again.', 'warn', '', tryAgain());
          host.querySelector('[data-retry]').onclick = openRecord; return;
        }
      }
    }
    const external = opened && (opened.external || !takesMessages(opened.source) || opened.kd);
    chat = openChat(A, r, host, {
      agent, sid, from, row: opened, onDenied: deny, onRead: n => { read(sid, n); drawList(); },
      privateAsk: external && !opened.person ? b => opened.conversation ? ask(b, opened) : carryOn(A, agent, { id: sid, title: titleOf(opened) }) : null,
      history: opened?.external && opened.conversation ? historyHref(A, opened) : null, find: () => sid && rowOf(agent, sid), actions,
      title: () => { const s = sid && rowOf(agent, sid); return chatTitle || (s && titleOf(s)) || ''; },
      onCreated: (id, text) => { chatTitle = alone(String(text || '').replace(/\s+/g, ' ').slice(0, 80)); if (r.alive()) { crumb(chatTitle || 'Chat'); drawPhoneHead(); } for (const k of ['chats', 'all']) { const L = listOf(agent, k); if (L.rows) { L.rows.unshift({ id, agent, title: '', preview: text, source: 'api_server', started_at: Date.now() / 1000, last_active: Date.now() / 1000, message_count: 1 }); L.total++; } } drawList(); setTimeout(() => r.alive() && loadList(), 1500); },
      onChanged: () => { answered = true; drawList(); clearTimeout(S.lt); S.lt = setTimeout(() => r.alive() && loadList(), 1200); },
      onState: () => { drawHead(); drawPhoneHead(); },   // the ring on the agent's picture
      flowsOpen, onFlows, openFlow: showFlow,
    });
  };
  if (showThread) {
    drawBar(); setCrumb(); openRecord();
    A.netCheck?.();   // an open chat can be read without the internet, so the frame's cover makes room for its note
    screenContext({ A, agent, sid: () => (chat ? chat.sid() : sid) || '', title: () => chatTitle || (sid && rowOf(agent, sid) && titleOf(rowOf(agent, sid))) || '' });
    // words sent here from another page (Custom Prompt, Ask to Retry) wait in the composer of a new chat
    if (!sid && !draftOrigin && A.takePrompt) { const t = A.takePrompt(agent); if (t) chat.setText(t); }
    // the chat's name in the header renames it
    const cr = document.querySelector('#crumb');
    if (cr && sid) { cr.onclick = e => { if (!opened || denied) return; const last = cr.lastElementChild || cr; if (e.target === last || last.contains(e.target)) { const s = rowOf(agent, sid) || { id: sid, agent, title: chatTitle }; actions.rename(s); } }; cr.title = 'Click the name to rename this chat'; }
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
  flowChats(A, agent).then(ids => { if (r.alive() && ids !== S.flowChats) { S.flowChats = ids; if (ids.size) drawList(); } });   // the bolt on chats with a flow
  // Four quick hops used to queue four full refreshes. Only the final view needs a new list.
  let refreshTimer;
  if (!cur().rows || Date.now() - cur().at > 5000) loadList(); else refreshTimer = setTimeout(() => loadList(), 400);

  // the page is drawn for the width it opens in: a turned tablet or a resized window kept the phone's bar beside the wide one.
  // What you typed is kept per chat, so drawing it again loses nothing
  const mq = matchMedia('(max-width: 640px)'), turned = () => { if (r.alive()) A.redraw(); }; mq.addEventListener('change', turned);

  return late => {
    mq.removeEventListener('change', turned);
    leaveList(); clearTimeout(refreshTimer); clearTimeout(restT); cancelPress(); leaveActivity(); clearTimeout(S.lt); chat && chat.leave(); if (late) return; screenContext(null); setTimeout(() => A.netCheck?.(), 0);
    A.commands = (A.commands || []).filter(c => c !== useMine);
    const cr = document.querySelector('#crumb'); if (cr) { cr.onclick = null; cr.removeAttribute('title'); }
    // a hop to another chat keeps the layout; leaving Chat drops it only when the next page clears this one (app.js swapNow)
    if (!A._chatHop) A._afterClear = () => html.classList.remove('cx-on', 'cx-thread');
    const bar = document.querySelector('#bar-extra'); if (bar) bar.onclick = null;
  };
}
