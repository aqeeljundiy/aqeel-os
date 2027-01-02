// Manage chats (board "Manage chats", address #/chat/manage): every chat with every agent, from every channel. Search
// reads inside the messages, Shift selects a range, a row opens a peek without leaving the list; import, clear the
// empty chats and prune old ones. Server calls (old front end pages.js manageChats), asked of each agent's engine:
//   /hapi /sessions/stats, /sessions?limit&offset&order&sources|exclude_sources, /sessions/search?q, /sessions/empty/count,
//   /sessions/<id>/export, /sessions/<id>/messages (the peek). Deleting and importing: chat-change.js
import { icon } from '../icons.js';
import { esc, n0, when, plural, words as numWord, wordsLow, listWords, alone } from '../fmt.js';
import { plainTitle } from './chat-people.js';
import { needsLabel, sessionTitle } from './chat-title.js';
import { head, scopes, sk, empty, tag, preCard } from '../ui.js';
import { AUTO, srcName, listMenu, dialog } from './chat-ui.js';
import { chatNeeds } from './chat-agents.js';
import { chatActivity } from './chat-bell.js';
import { toItems } from './chat-thread.js';
import { reply } from './chat-md.js';
import { deleteMany, emptyChats, importChats, oldChats } from './chat-change.js';

const M = { scope: 'chats', q: '', agent: '', sources: [], order: 'recent', shown: 50, peek: null, picked: new Set(), last: null };
const srcIn = s => srcName(s).replace(/^This app$/, 'this app');   // inside a sentence
const strip = s => plainTitle(String(s || '').replace(/\s*\[This carries on the chat [\s\S]*$/, '').replace(/^\[Use these tools for this:[^\]]*\]\s*/, '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '')).trim();

export async function renderManage(A, r, el, actions) {
  document.documentElement.classList.remove('full');
  A.crumb('Manage chats');
  // #/chat/manage is every agent's chats, #/chat/manage/<agent> one agent's; picking another keeps the address true, so Back returns to it
  const to = A.agents.includes(r.arg[1]) ? r.arg[1] : '';
  // another agent, or another person: nothing that was ticked, open or typed there comes along
  if (to !== M.agent || M.of !== A.me?.id) { M.picked.clear(); M.peek = M.last = null; M.shown = 50; if (M.of !== A.me?.id) M.q = ''; }
  M.agent = to; M.of = A.me?.id;
  const agents = () => (M.agent ? [M.agent] : A.agents), whose = () => (M.agent ? A.agentName(M.agent) + "'s " : '');
  // on a phone Import and the two ways to clean up sit in one menu, so the bar keeps its title and the page its room
  const bar = A.bar(A.phone() ? `<button class="icbtn" type="button" data-m="bar" data-main aria-label="Import chats, clear empty ones or delete old ones" title="More" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button>` : `<button class="btn" type="button" data-m="import" data-main>${icon('upload')}<span>Import</span></button>`);
  el.innerHTML = `<div class="cx-mg">${head('Every chat in one place', '')}<section class="card">${preCard('Loading chats')}</section></div>`;
  let data = { stats: null, rows: [], total: 0, empty: 0, perAgent: {}, need: new Map(), missing: [] };
  const root = () => el.querySelector('.cx-mg');

  const filt = () => {
    const pick = M.sources, auto = s => AUTO.includes(s);
    if (pick.length) { const l = pick.filter(s => M.scope === 'all' || (M.scope === 'chats') !== auto(s)); return { sources: l.length ? l.join(',') : '-none-' }; }
    return M.scope === 'chats' ? { exclude_sources: AUTO.join(',') } : M.scope === 'runs' ? { sources: AUTO.join(',') } : {};
  };
  let asked = 0;   // the newest question; an older one that answers late draws nothing
  async function load(soft) {
    const f = filt(), n = ++asked;
    // which of your chats wait for you: they stand first
    const nowP = chatActivity(A);
    const per = await Promise.all(agents().map(async a => {
      const [st, list, em] = await Promise.all([
        A.h('/sessions/stats', a).catch(() => null),
        M.q ? A.h('/sessions/search', a, { q: { q: M.q, ...f } }).catch(e => ({ error: e })) : A.h('/sessions', a, { q: { limit: 100, offset: 0, order: M.order === 'created' ? 'created' : 'recent', ...f } }).catch(e => ({ error: e })),
        A.h('/sessions/empty/count', a).catch(() => null),
      ]);
      return { a, st, list, em };
    }));
    const now = await nowP;
    if (!r.alive() || n !== asked) return;
    if (now) data.need = new Map(now.filter(x => x.state === 'you').map(x => [x.agent + '|' + x.sid, x]));
    data.perAgent = {};
    const errs = per.filter(p => p.list?.error);
    if (errs.length === per.length && per.length) { root().innerHTML = A.fail('the chats', errs[0].list.error); return; }
    data.missing = errs.map(p => p.a);
    const S = { total: 0, messages: 0, archived: 0, by: {}, known: false };
    for (const p of per) {
      if (!p.st) continue; S.known = true;
      S.total += p.st.total || 0; S.messages += p.st.messages || 0; S.archived += p.st.archived || 0;
      for (const [k, v] of Object.entries(p.st.by_source || {})) S.by[k] = (S.by[k] || 0) + v;
    }
    const rows = [];
    for (const p of per) {
      if (!p.list || p.list.error) continue;
      const l = M.q ? (p.list.results || p.list.sessions || []).map(x => ({ id: x.session_id || x.id, title: x.title || x.session_title, title_source: x.title_source, preview: strip(x.preview), snippet: x.snippet, source: x.source, last_active: x.last_active || x.timestamp, started_at: x.started_at, message_count: x.message_count, is_active: x.is_active })) : p.list.sessions || [];
      data.perAgent[p.a] = { total: M.q ? l.length : p.list.total ?? l.length, got: l.length };
      for (const s of l) rows.push({ ...s, agent: p.a, title: strip(s.title), preview: strip(s.preview) });
    }
    const wait = s => (data.need.has(s.agent + '|' + s.id) ? 1 : 0);
    rows.sort((x, y) => wait(y) - wait(x) || (M.order === 'created' ? (y.started_at || 0) - (x.started_at || 0) : (y.last_active || y.started_at || 0) - (x.last_active || x.started_at || 0)));
    // Delete Selected works on what is ticked, so a chat that is not on this list any more cannot stay ticked
    const here = new Set(rows.map(s => s.agent + '|' + s.id)); for (const k of M.picked) if (!here.has(k)) M.picked.delete(k);
    data.stats = S; data.rows = rows; data.total = Object.values(data.perAgent).reduce((s, x) => s + (x.total || 0), 0);
    // round 2: "12 chats." over "11 of 11 chats.": the heading counts the same list the table does
    if (!M.q && Object.keys(data.perAgent).length) S.total = Math.max(data.total, rows.length);
    data.empty = per.reduce((s, p) => s + (p.em?.count || 0), 0);
    draw(soft);
  }

  const counts = () => {
    const by = data.stats?.by || {}, all = Object.values(by).reduce((s, v) => s + v, 0), runs = Object.entries(by).filter(([k]) => AUTO.includes(k)).reduce((s, [, v]) => s + v, 0);
    const c = data.stats?.known ? { chats: all - runs, runs, all } : {};
    if (!M.q && data.rows) c[M.scope] = data.total;
    return c;
  };
  // Search results omit channel context. Ask once for visible matches, per agent,
  // without downloading messages or holding up the table.
  async function fillLabels(shown) {
    const n = asked, me = A.me, batches = new Map();
    for (const s of shown) if (needsLabel(s) && s.listInfo === undefined) {
      s.listInfo = '';
      if (!batches.has(s.agent)) batches.set(s.agent, []);
      batches.get(s.agent).push(s);
    }
    if (!batches.size) return;
    await Promise.all([...batches].map(async ([agent, rows]) => {
      for (let i = 0; i < rows.length && n === asked && r.alive() && me === A.me; i += 50) {
        const part = rows.slice(i, i + 50), sids = part.map(s => s.id);
        const j = await A.ui('/chat/last', { body: { agent, sids, labels: sids, labelsOnly: true } }).catch(() => null);
        for (const s of part) s.listInfo = j?.labels?.[s.id] || '';
      }
    }));
    if (n === asked && r.alive() && me === A.me && !M.peek) draw(true);
  }
  function draw(soft) {
    const S = data.stats, c = counts(), src = Object.entries(S?.by || {}).sort((x, y) => y[1] - x[1]);
    const shown = data.rows.slice(0, M.shown);
    const typed = document.activeElement?.id === 'mg-q';
    // the head says what the four cards said (board "Manage Chats", 23 Dec 2026): how many, how many need you, what they hold
    const noun = M.scope === 'runs' ? 'scheduled run' : 'chat', n = c[M.scope], need = data.rows.filter(s => data.need.has(s.agent + '|' + s.id)).length;
    const whole = !M.q && data.rows.length >= data.total, msgs = M.scope === 'all' || !whole ? S?.messages : data.rows.reduce((t, s) => t + (s.message_count || 0), 0);
    const from = src.filter(([k]) => M.scope === 'all' || AUTO.includes(k) === (M.scope === 'runs')).map(([k]) => srcIn(k)).filter((x, i, l) => l.indexOf(x) === i);
    const title = n == null ? 'Every chat in one place' : !n ? `No ${noun}s yet` : `${numWord(n)} ${noun}${n === 1 ? '' : 's'}${need ? `, and ${wordsLow(need)} ${need === 1 ? 'needs' : 'need'} you` : ''}`;
    const sub = !n ? 'Chats from every agent and every channel show here' : alone([
      `${whole ? (n === 1 ? 'It holds' : 'They hold') : 'All chats together hold'} ${plural(msgs || 0, 'message')}${from.length ? ` from ${listWords(from.length > 4 ? [...from.slice(0, 3), 'other channels'] : from)}` : ''}.`,
      S?.archived ? `${numWord(S.archived)} ${S.archived === 1 ? 'chat is' : 'chats are'} archived.` : 'No chat is archived.', A.phone() ? '' : 'Select with Shift to take a range.'].filter(Boolean).join(' '));
    const pickBtn = (m, label, val, o = '') => `<button class="btn" type="button" data-m="${m}" aria-haspopup="menu" aria-expanded="false"${o}>${label}${val}${icon('down', 'chev')}</button>`;
    root().innerHTML = `${head(title, esc(sub))}
      ${data.missing.length ? `<p class="note cx-mg-miss" data-tone="cau">${icon('warn')}<span>${esc(listWords(data.missing.map(a => A.agentName(a))))} did not answer, so ${data.missing.length === 1 ? 'its' : 'their'} chats are missing here</span></p>` : ''}
      <div class="cx-mg-tools"><label class="search">${icon('search')}<input type="search" id="mg-q" placeholder="Search titles and messages" aria-label="Search titles and messages" value="${esc(M.q)}" autocomplete="off"></label>
        ${pickBtn('agent', M.agent ? A.av(M.agent, 20) : A.phone() ? '' : icon('users'), `<span>${esc(M.agent ? A.agentName(M.agent) : 'All Agents')}</span>`)}
        ${scopes('mg', [['chats', 'Chats', c.chats ? n0(c.chats) : null], ['runs', 'Scheduled runs', c.runs ? n0(c.runs) : null], ['all', 'All', c.all ? n0(c.all) : null]], M.scope)}
        ${pickBtn('src', '<span>From</span>', `<b class="cx-mg-v">${esc(!M.sources.length ? 'All' : M.sources.length <= 2 ? M.sources.map(srcName).join(', ') : M.sources.length + ' picked')}</b>`)}
        ${pickBtn('order', A.phone() ? '' : icon('sort'), `<span>${M.order === 'created' ? 'Started first' : 'Newest first'}</span>`, M.q ? ' disabled' : '')}
        ${A.phone() ? '' : `<span class="grow"></span><button class="icbtn" type="button" data-m="tidy" aria-label="Clear empty chats or delete old ones" title="Clear empty chats or delete old ones" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button>`}</div>
      <div class="cx-mg-grid${M.peek ? ' peek' : ''}"><section class="card cx-mg-list">${rowsHtml(shown)}</section>${M.peek ? `<aside class="cx-mg-side"></aside>` : ''}</div>`;
    if (typed) { const q = root().querySelector('#mg-q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
    if (soft) root().querySelectorAll('tr').forEach(x => { x.style.animation = 'none'; });
    fillLabels(shown);
    if (M.peek) drawPeek();
  }
  const rowsHtml = shown => {
    if (!shown.length) return M.q ? empty(`No chat has ${esc(M.q)} in it`, M.sources.length ? 'Try other words, or every channel' : 'Try other words', 'search') : empty('No chats here', 'Chats you start, schedules and channels all show here', 'chat');
    const n = M.picked.size, all = shown.length && shown.every(s => M.picked.has(s.agent + '|' + s.id));
    return `${n ? `<div class="cx-mg-bulk"><span>${numWord(n)} ${n === 1 ? 'chat' : 'chats'} selected</span><span class="grow"></span><button class="btn btn-ghost btn-sm" type="button" data-m="clear">Clear</button><button class="btn btn-sm btn-danger-ghost" type="button" data-m="bulk">${icon('trash')}<span>Delete Selected</span></button></div>` : ''}
      <div class="tbl-wrap"><table class="tbl cx-mg-tbl"><thead><tr><th class="cx-cbc"><input type="checkbox" class="cx-cbx" data-m="all" aria-label="Select every chat shown"${all ? ' checked' : ''}></th><th>Chat</th><th class="hide-s">Agent</th><th class="hide-m">From</th><th class="end hide-m">Messages</th><th class="end">Last</th><th class="cx-mc"></th></tr></thead><tbody>
      ${shown.map((s, i) => { const k = s.agent + '|' + s.id, on = M.picked.has(k), ask = data.need.get(k), title = sessionTitle(s, plainTitle); return `<tr data-k="${esc(k)}" data-i="${i}" class="${on ? 'on' : ''}${M.peek === k ? ' peeked' : ''}" tabindex="0"><td class="cx-cbc"><input type="checkbox" class="cx-cbx" data-pick="${i}" aria-label="Select ${esc(title)}"${on ? ' checked' : ''}></td><td class="cx-mg-t"><span class="two"><span>${esc(alone(title))}${ask ? ` <span class="cx-mg-tag">${tag('Needs you', 'cau')}</span>` : s.is_active ? ' ' + tag('Live', 'blue') : ''}</span>${M.q && s.snippet ? `<small class="cx-snip">${esc(A.agentName(s.agent))}: ${snip(s.snippet)}</small>` : ask ? `<small class="show-s cx-mg-need">${esc(chatNeeds(A.agentName(s.agent), ask.ask, ask.label))}</small>` : `<small class="show-s">${esc(A.agentName(s.agent))}, ${esc(srcIn(s.source))}</small>`}</span></td><td class="hide-s"><span class="cx-mg-ag">${A.av(s.agent, 20)}<span>${esc(A.agentName(s.agent))}</span></span></td><td class="hide-m">${esc(srcName(s.source))}</td><td class="end num hide-m">${s.message_count === 0 ? 'None' : s.message_count != null ? n0(s.message_count) : ''}</td><td class="end num">${s.is_active ? 'Now' : esc(when(s.last_active || s.started_at))}</td><td class="cx-mc"><button class="icbtn" type="button" data-more="${i}" aria-label="More for ${esc(title)}" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button></td></tr>`; }).join('')}</tbody></table></div>
      <div class="card-foot"><span>${n0(shown.length)} of ${plural(M.q ? data.rows.length : Math.max(data.total, data.rows.length), 'chat')}</span>${!M.q && (data.rows.length > M.shown || data.total > data.rows.length) ? `<button class="btn btn-sm" type="button" data-m="more">Load More</button>` : ''}</div>`;
  };
  const words = t => { t = String(t || ''); const a = t.indexOf('>>>'); let i = 0; if (a > 0 && /\S/.test(t[0])) { const sp = t.slice(0, a).search(/\s\S/); i = sp >= 0 ? sp + 1 : a; } let o = (i > 0 ? '...' : '') + t.slice(i); const z = o.lastIndexOf('<<<'); const tail = o.slice(z + 3), cut = tail.search(/\s\S*$/); if (z >= 0 && cut > 0 && tail.length > 30) o = o.slice(0, z + 3) + tail.slice(0, cut) + '...'; return o; };
  const snip = s => esc(words(s)).replace(/&gt;&gt;&gt;/g, '<mark>').replace(/&lt;&lt;&lt;/g, '</mark>').replace(/(<mark>(?:(?!<\/mark>).)*)$/, '$1</mark>');

  // ---------- the peek ----------
  async function drawPeek() {
    const side = root().querySelector('.cx-mg-side'), wide = matchMedia('(min-width: 1280px)').matches;
    const s = data.rows.find(x => x.agent + '|' + x.id === M.peek); if (!s) return;
    const title = alone(sessionTitle(s, plainTitle));
    const shell = body => `<div class="card cx-peek"><div class="card-head"><h3>${esc(title)}</h3><button class="icbtn" type="button" data-m="unpeek" aria-label="Close the peek">${icon('x')}</button></div><div class="cx-peek-b"><p class="cx-peek-sub">${esc([A.agentName(s.agent), srcIn(s.source), s.message_count ? plural(s.message_count, 'message') : s.message_count === 0 ? 'no messages' : ''].filter(Boolean).join(', '))}</p>${body}</div><div class="cx-peek-a"><button class="btn btn-danger-ghost" type="button" data-m="p-delete">Delete</button><span class="grow"></span><button class="btn btn-ghost" type="button" data-m="p-rename">Rename</button><button class="btn btn-ghost" type="button" data-m="p-export">Export</button><a class="btn btn-dark" href="${A.href('chat', s.agent, s.id)}">Open</a></div></div>`;
    const put = h => { if (wide && side) side.innerHTML = h; else A.drawer({ title: esc(title), body: h.replace(/<div class="card-head">[\s\S]*?<\/div><div class="cx-peek-b">/, '<div class="cx-peek-b">').replace(/^<div class="card cx-peek">/, '<div class="cx-peek flat">'), onClose: () => { if (!matchMedia('(min-width: 1280px)').matches) { M.peek = null; root().querySelector('.peeked')?.classList.remove('peeked'); } } }); };
    put(shell(`<div class="cx-peek-l">${sk(70)}${sk(90)}${sk(50)}</div>`));
    try {
      const j = await A.h(`/sessions/${encodeURIComponent(s.id)}/messages`, s.agent, { q: { limit: 40, order: 'latest' } });
      if (M.peek !== s.agent + '|' + s.id || !r.alive()) return;
      const items = toItems(j.messages || [], s).filter(x => x.k === 'u' ? x.text : x.k === 'a' ? x.text : false).slice(-6);
      put(shell(`<div class="cx-peek-l">${items.map(it => it.k === 'u' ? `<div class="cx-u"><div class="cx-bub"><p>${esc(it.text.slice(0, 600))}</p></div></div>` : `<div class="cx-a">${A.av(s.agent, 24)}<div class="cx-ab"><div class="cx-who"><b>${esc(A.agentName(s.agent))}</b><span class="num">${esc(when(it.end || it.at))}</span></div><div class="md cx-md">${reply(it.text.slice(0, 1500))}</div></div></div>`).join('') || '<p class="card-note">No messages in this chat</p>'}</div>`));
      // round 4: scrolled to the very end, a sliver of the message before showed under the header. It opens at the start of the
      // last question instead, so the first thing seen is a whole message.
      const l = (wide ? side : document.querySelector('.drawer'))?.querySelector('.cx-peek-l'), lastU = l && [...l.querySelectorAll(':scope > .cx-u')].pop();
      if (l) l.scrollTop = lastU ? lastU.offsetTop - l.offsetTop : l.scrollHeight;
    } catch (e) { put(shell(`<p class="note" data-tone="neg">${icon('warn')}<span>${esc(e.message)}</span></p>`)); }
  }

  const tidyItems = () => [...(data.empty ? [{ label: `Clear ${plural(data.empty, 'empty chat')}`, icon: 'archive', run: () => act('empty', null) }, '-'] : []), { label: 'Delete old chats', icon: 'trash', danger: true, run: () => act('prune', null) }];
  // ---------- clicks ----------
  const rowOf = i => data.rows[+i];
  const changed = () => { M.picked.clear(); load(true); };
  const pick = a => { M.agent = a; M.peek = M.last = null; M.shown = 50; history.replaceState(null, '', a ? A.href('chat', 'manage', a) : '#/chat/manage'); changed(); };
  const onClick = async e => {
    const sc = e.target.closest('[data-scope="mg"] [data-v]');
    if (sc) { M.scope = sc.dataset.v; M.shown = 50; M.picked.clear(); load(true); return; }
    const pk = e.target.closest('[data-pick]');
    if (pk) {
      const i = +pk.dataset.pick, rows = data.rows.slice(0, M.shown);
      const set = (k, on) => (on ? M.picked.add(k) : M.picked.delete(k));
      if (e.shiftKey && M.last != null && M.last !== i) { const [a, b] = [Math.min(i, M.last), Math.max(i, M.last)]; for (let k = a; k <= b; k++) set(rows[k].agent + '|' + rows[k].id, pk.checked); }
      else set(rows[i].agent + '|' + rows[i].id, pk.checked);
      M.last = i; draw(true); return;
    }
    const mo = e.target.closest('[data-more]');
    if (mo) { const s = rowOf(mo.dataset.more); listMenu(mo, [{ label: 'Open', icon: 'chat', run: () => A.go(A.href('chat', s.agent, s.id)) }, { label: 'Rename', icon: 'note', run: async () => { if (await actions.rename(s)) changed(); } }, { label: 'Export JSON', icon: 'upload', run: () => actions.exportJson(s) }, '-', { label: 'Delete', icon: 'trash', danger: true, run: async () => { if (await actions.del(s)) changed(); } }], { width: 200, alignLeft: false }); return; }
    const cbc = e.target.closest('.cx-cbc'); if (cbc && e.target.tagName !== 'INPUT') { cbc.querySelector('input')?.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: e.shiftKey })); return; }
    const tr = e.target.closest('tbody tr');
    if (tr && !e.target.closest('button, input, a')) { const k = tr.dataset.k; M.peek = M.peek === k ? null : k; root().querySelectorAll('tbody tr').forEach(x => x.classList.toggle('peeked', x.dataset.k === M.peek)); const g = root().querySelector('.cx-mg-grid'); g.classList.toggle('peek', !!M.peek); let side = g.querySelector('.cx-mg-side'); if (M.peek && !side) { side = document.createElement('aside'); side.className = 'cx-mg-side'; g.append(side); } if (!M.peek) { side?.remove(); A.closeDrawer(); } else drawPeek(); return; }
    const b = e.target.closest('[data-m]'); if (!b) return;
    const s = M.peek && data.rows.find(x => x.agent + '|' + x.id === M.peek);
    switch (b.dataset.m) {
      case 'all': { const rows = data.rows.slice(0, M.shown); rows.forEach(x => (b.checked ? M.picked.add(x.agent + '|' + x.id) : M.picked.delete(x.agent + '|' + x.id))); draw(true); break; }
      case 'clear': M.picked.clear(); draw(true); break;
      case 'bulk': {
        const ks = [...M.picked]; if (!await A.confirm({ title: `Delete ${plural(ks.length, 'chat')}?`, body: 'They and all their messages are removed. Chats running now are kept. This cannot be undone.', yes: 'Delete Chats', no: 'Cancel', danger: false })) return;
        await sweep(b, ks.map(k => { const [a, ...id] = k.split('|'); return { agent: a, id: id.join('|') }; }), 'chat');
        break;
      }
      case 'more': { M.shown += 50; if (M.shown > data.rows.length) await loadMore(); draw(true); break; }
      case 'agent': listMenu(b, [{ label: 'All agents', icon: 'users', on: !M.agent, run: () => pick('') }, '-', ...A.agents.map(a => ({ label: A.agentName(a), lead: A.av(a, 24), on: M.agent === a, run: () => pick(a) }))], { width: 240, label: 'Whose chats' }); break;
      case 'src': {
        const src = Object.entries(data.stats?.by || {}).sort((x, y) => y[1] - x[1]);
        listMenu(b, [{ label: 'Every channel', icon: 'globe', on: !M.sources.length, run: () => { M.sources = []; changed(); } }, '-', ...src.map(([k, v]) => ({ label: srcName(k), note: n0(v), on: M.sources.includes(k), run: () => { M.sources = M.sources.includes(k) ? M.sources.filter(x => x !== k) : [...M.sources, k]; changed(); } }))], { width: 240, alignLeft: false });
        break;
      }
      case 'order': listMenu(b, [{ label: 'Newest first', sub: 'The last message decides', on: M.order !== 'created', run: () => { M.order = 'recent'; changed(); } }, { label: 'Started first', sub: 'When the chat began decides', on: M.order === 'created', run: () => { M.order = 'created'; changed(); } }], { width: 240, alignLeft: false }); break;
      case 'unpeek': M.peek = null; draw(true); break;
      case 'tidy': listMenu(b, tidyItems(), { width: 240, alignLeft: false }); break;
      case 'p-rename': if (s && await actions.rename(s)) changed(); break;
      case 'p-export': if (s) actions.exportJson(s); break;
      case 'p-delete': if (s && await actions.del(s)) { M.peek = null; changed(); } break;
    }
  };
  const loadMore = async () => {
    const f = filt(), n = asked;
    const more = await Promise.all(Object.entries(data.perAgent).filter(([, x]) => x.total > x.got).map(([a, x]) => A.h('/sessions', a, { q: { limit: 100, offset: x.got, order: M.order === 'created' ? 'created' : 'recent', ...f } }).then(j => { x.got += (j.sessions || []).length; return (j.sessions || []).map(s2 => ({ ...s2, agent: a, title: strip(s2.title), preview: strip(s2.preview) })); }).catch(() => [])));
    if (n !== asked) return;
    const seen = new Set(data.rows.map(x => x.agent + '|' + x.id));
    data.rows.push(...more.flat().filter(x => !seen.has(x.agent + '|' + x.id)));
  };
  let qt = 0;
  const onInput = e => { if (e.target.id !== 'mg-q') return; clearTimeout(qt); qt = setTimeout(() => { M.q = e.target.value.trim(); M.shown = 50; M.picked.clear(); load(true); }, 350); };
  const onKey = e => { const tr = e.target.closest?.('tbody tr'); if (tr && e.target === tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tr.click(); } };
  el.addEventListener('click', onClick); el.addEventListener('input', onInput); el.addEventListener('keydown', onKey);

  // ---------- the bar: import, clear empty, prune ----------
  const onBar = async e => {
    const b0 = e.target.closest('[data-m]'); if (!b0) return;
    if (b0.dataset.m === 'bar') listMenu(b0, [{ label: 'Import chats', icon: 'upload', run: () => act('import', null) }, ...tidyItems()], { width: 240, alignLeft: false, label: 'More' });
    else act(b0.dataset.m, b0);
  };
  const act = async (what, b) => {
    if (what === 'import') {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,.jsonl,application/json';
      inp.onchange = async () => {
        const f = inp.files[0]; if (!f) return;
        let sessions;
        try { const txt = await f.text(); try { const d = JSON.parse(txt); sessions = Array.isArray(d) ? d : d.sessions || [d]; } catch (x) { sessions = txt.split(/\r?\n/).filter(l => l.trim()).map((l, i) => { try { return JSON.parse(l); } catch (y) { throw new Error(`Line ${i + 1} of ${f.name} is not JSON`); } }); } }
        catch (x) { A.toast(x.message, 'neg'); return; }
        const agent = agents()[0];
        const r2 = await A.act(b, () => importChats(A, agent, sessions));
        if (r2) { A.toast(`Imported ${plural(r2.imported ?? sessions.length, 'chat')} into ${A.agentName(agent)}`); changed(); }
      };
      inp.click();
    } else if (what === 'empty') {
      if (!await A.confirm({ title: `Clear ${whose()}${plural(data.empty, 'empty chat')}?`, body: 'Chats with no messages are removed. Nothing else changes.', yes: 'Clear Them', no: 'Cancel', danger: false })) return;
      const list = await A.act(b, () => Promise.all(agents().map(a => emptyChats(A, a))));
      if (list) await sweep(b, list.flat(), 'empty chat');
    } else if (what === 'prune') prune();
  };
  bar.addEventListener('click', onBar);
  // deletes a list and says what really happened. More than a few chats take a while, so the count stands on the screen, with Stop
  async function sweep(b, list, noun) {
    if (!list.length) { A.toast(`There is no ${noun} to delete`); return; }
    let on = true, shown = null;
    const total = plural(list.length, noun);
    if (list.length > 9) shown = dialog(`<h3>Deleting ${total}</h3><p><span class="num" data-n>0</span> of ${n0(list.length)} done</p>
      <div class="dialog-acts"><button class="btn" type="button" data-no>Stop</button></div>`, null, { label: `Deleting ${total}`, onClose: () => { on = false; } });
    const res = await A.act(b, () => deleteMany(A, list, n => { const x = shown?.box.querySelector('[data-n]'); if (x) x.textContent = n0(n); }, () => on));
    const stopped = !on; if (shown && on) shown.end();
    if (!res) return;
    const kept = [res.running && `kept ${plural(res.running, 'running chat')}`, stopped && res.left && `${plural(res.left, 'chat')} left`].filter(Boolean).join(', ');
    if (res.failed) A.toast(`${res.deleted ? `Deleted ${plural(res.deleted, noun)}, but ` : ''}${plural(res.failed + (stopped ? 0 : res.left), 'chat')} could not be deleted. ${res.why}`, 'neg');
    else A.toast(`Deleted ${plural(res.deleted, noun)}${kept ? ', ' + kept : ''}`);
    changed();
  }
  function prune() {
    let days = 90;
    // the engine picks them, and the number on the button is the number that goes
    const lists = {}, take = d => (lists[d] ||= Promise.all(agents().map(a => oldChats(A, a, d))).then(x => x.flat()).catch(e => { delete lists[d]; throw e; }));
    const say = async box => {
      const d = days, n = box.querySelector('[data-n]'), go = box.querySelector('[data-go]');
      box.querySelector('[data-d]').textContent = opts.find(o => o[0] === d)[1]; n.textContent = 'Counting them.'; go.disabled = true; go.textContent = 'Delete Old Chats';
      let l; try { l = await take(d); } catch (e) { if (d === days) n.textContent = `They could not be counted. ${alone(e.message || 'The engine did not answer')}`; return; }
      if (d !== days) return;
      n.textContent = l.length ? `${plural(l.length, 'chat')} ${l.length === 1 ? 'goes' : 'go'}.` : 'No chat is that old, so nothing goes.';
      go.disabled = !l.length; if (l.length) go.textContent = `Delete ${plural(l.length, 'Chat')}`;
    };
    const opts = [[30, '30 days'], [90, '90 days'], [180, '180 days'], [365, '1 year']];
    dialog(`<h3>Delete ${esc(whose())}chats with no message in <span data-d>90 days</span>?</h3><p><span data-n></span> Chats that are still open are kept, and agents keep what they learned.</p>
      <div class="seg cx-prune" role="tablist" aria-label="How old">${opts.map(([v, l]) => `<button type="button" role="tab" data-v="${v}" aria-selected="${v === days}">${l}</button>`).join('')}</div>
      <p class="card-note">This cannot be undone</p>
      <div class="dialog-acts"><button class="btn btn-ghost" type="button" data-no>Cancel</button><button class="btn btn-dark" type="button" data-go>Delete Old Chats</button></div>`, (box, end) => {
      say(box);
      box.addEventListener('click', async e => {
        const s = e.target.closest('[data-v]'); if (s) { days = +s.dataset.v; box.querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-selected', x === s)); say(box); return; }
        const go = e.target.closest('[data-go]'); if (!go) return;
        const l = await A.act(go, () => take(days)); if (l) { end(); sweep(null, l, 'chat'); }
      });
    }, { label: 'Delete old chats' });
  }
  await load(false);
  return late => { el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); el.removeEventListener('keydown', onKey); bar.removeEventListener('click', onBar); if (!late) A.closeDrawer(); };
}
