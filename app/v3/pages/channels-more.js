// What one channel can do besides answering for its own agent (25 Dec 2026, brought over from the classic design's Channels page):
//   belongs to    another agent answers it from now on, or nobody (it stays linked and waits): POST /ui/channels/move {platform, from, to}, .../pause
//   shared        other agents may send with it, to one person: GET and PUT /ui/channels/shares {owner, platform, senders, chat}, .../recipients
//   one message   sent now to a person approved on it, after a question: POST /ui/channels/send {from, owner, platform, chat, text}
//   reconnect     its connection starts again: POST /ui/channels/reconnect {agent, platform}
//   extra         a second number or bot of the same agent. The engine allows one per app per agent, so an extra one is a hidden copy of the
//                 agent named <agent>--<app>-<n> (links.mjs): /ui/channels/links, GET ?agent=, POST {agent, platform}, PUT and DELETE {agent, name}
// An extra one has no owner to change and is not shared, as before. channels.js draws the panel and calls these.
import { icon } from '../icons.js';
import { esc, plural, listWords } from '../fmt.js';
import { btn, toggle, field } from '../ui.js';
import { pickField, wireSelects, selVal, line, drawerOf } from './abilities-kit.js';

export const baseOf = a => String(a || '').split('--')[0];
export const isExtra = a => String(a || '').includes('--');
export const extraNo = a => +(/-(\d+)$/.exec(isExtra(a) ? a : '') || [])[1] || 0;
// what the agents call an extra connection, in a schedule or a message (the server's own rule, relay.mjs channelsFor)
export const shortId = (platform, n, label) => String(label || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `${platform}-${n}`;
// every extra connection is a row of its own: a linked one gets its number and its name, one that is not linked yet still shows.
// quiet = agents that did not answer, so nothing is called "not linked" that was only not read
export function withExtras(rows, links, quiet = []) {
  const known = rows.map(c => { const l = links.find(x => x.name === c.agent); return isExtra(c.agent) ? { ...c, n: l?.n || extraNo(c.agent), own: l?.label || '' } : c; });
  const all = [...known, ...links.filter(l => !rows.some(c => c.agent === l.name) && !quiet.includes(l.name)).map(l => ({ agent: l.name, id: l.platform, n: l.n, own: l.label || '', unset: true }))];
  // each one right under the first of its kind
  const first = c => all.find(x => !isExtra(x.agent) && x.agent === baseOf(c.agent) && x.id === c.id), more = all.filter(c => isExtra(c.agent) && first(c));
  return all.filter(c => !more.includes(c)).flatMap(c => [c, ...(isExtra(c.agent) ? [] : more.filter(m => first(m) === c).sort((a, b) => a.n - b.n))]);
}
// a channel that is down because of its login or token needs its setup again; anything else is started again as it is
export const needsSetup = c => !!(c.needs_link || c.identity_error || /token|log(ged)?[ -]?(in|out)|password|credential|refused|rejected|unauthori[sz]ed/i.test(c.error || ''));

const PLACE = { whatsapp: 'number', telegram: 'bot', discord: 'bot', slack: 'workspace', email: 'inbox' };
export const placeOf = id => PLACE[id] || 'account';
export const shareOf = (shares, c) => shares?.[c.agent + '|' + c.id] || { senders: [], chat: '' };
export const shareSay = (A, s) => (s.senders?.length ? listWords(s.senders.map(A.agentName)) : 'No other agent sends with it');
export const TEST_TEXT = 'Test from aqeelOS: sending through this channel works.';

// the rows of the panel: x = { nm, admin, owns, shares, down, phone, setup }
export function moreRows(A, c, x) {
  const a = baseOf(c.agent), extra = isExtra(c.agent), who = A.agentName(a), ic = n => `<span class="icbox">${icon(n)}</span>`, l = [];
  if (extra && A.mayEdit(a)) l.push(line(ic('chat'), esc(c.own || 'It has no name yet'), esc(`Agents call it ${shortId(c.id, c.n, c.own)}`), btn('Rename', { act: 'rename' })));
  if (c.unset || c.moving) return l.join('');
  if (x.admin && !extra) {
    l.push(line(A.av(a, 28), esc(`Belongs to ${who}`), c.paused ? 'Nobody answers it now' : 'Another agent can take it over', btn('Change', { act: 'owner', attrs: 'aria-haspopup="listbox"' })));
    l.push(line(ic('users'), 'Shared with', x.shares ? esc(shareSay(A, shareOf(x.shares, c))) : 'This did not load. Open the page again to change it.', x.shares ? btn('Change', { act: 'share' }) : ''));
  }
  if (x.admin && !extra) l.push(line(ic('note'), 'Name and description', 'What people read in every list', btn('Change', { act: 'label' })));
  if (x.admin && c.id === 'whatsapp') l.push(line(ic('phone'), 'Linked phone', esc(x.phone || 'Not known yet'), btn('Change', { href: x.setup })));
  if (x.owns && !c.paused && !x.down) l.push(line(ic('refresh'), 'Connection', 'For when messages stop', btn('Reconnect', { act: 'again' })));
  if (x.admin && !extra && c.id !== 'whatsapp_cloud') l.push(line(ic('plus'), esc(`Second ${placeOf(c.id)}`), esc(`For ${who} too`), btn('Add Another', { act: 'another' })));
  return l.join('');
}

// ---------- who it belongs to ----------
// rows = every channel, so an agent that has one of the same kind says so before anything is asked of the server
export function ownerMenu(A, b, c, x, done) {
  const now = baseOf(c.agent), has = a => a !== now && x.rows.some(r => r.agent === a && r.id === c.id && !r.unset);
  A.popover(b, [...A.agents.map(a => ({ label: A.agentName(a), av: A.av(a, 18), note: has(a) ? 'Has its own' : '', on: a === now && !c.paused, run: () => setOwner(A, c, a, x, has(a), done) })),
    '-', { label: 'Nobody', two: 'It stays linked and waits', on: !!c.paused, run: () => setOwner(A, c, null, x, false, done) }], { role: 'listbox', title: 'Who answers it?' });
}
export async function setOwner(A, c, to, x, has, done) {
  const from = c.agent, nm = x.nm, pause = on => A.ui('/channels/pause', { body: { agent: from, platform: c.id, on } });
  if (to === null) {
    if (c.paused) return A.toast('Nobody answers it already');
    return await A.act(null, () => pause(false), 'Nobody answers it now. It stays linked.') !== undefined && done();
  }
  if (to === from) {
    if (!c.paused) return A.toast(`${A.agentName(to)} answers it already`);
    return await A.act(null, () => pause(true), `${A.agentName(to)} answers it again`) !== undefined && done();
  }
  if (has) return A.toast(`${A.agentName(to)} has its own ${nm}. Remove that one first.`, 'neg');
  if (!await A.confirm({ title: `Move this ${nm} to ${A.agentName(to)}?`, danger: false, yes: 'Move It',
    body: `${A.agentName(to)} answers it from now on. Its settings and approved people move along.${from === 'default' ? ' Every agent restarts first, once the replies in progress are finished.' : ' It is away for a few seconds.'}` })) return;
  const j = await A.act(null, () => A.ui('/channels/move', { body: { platform: c.id, from, to } }));
  if (!j) return;
  A.toast(...moveSay(j, A.agentName(to), nm)); done();
}
export const moveSay = (j, who, nm) => (j.pending === 'restart' ? [`It moves to ${who} once the replies in progress are finished`] : j.on === false ? [`Moved, but ${who} could not switch ${nm} on. Open it and press Reconnect.`, 'neg'] : [`Moved. ${who} answers it now.`]);

// ---------- its connection ----------
export async function again(A, b, c, nm) {
  if (c.agent === 'default' && !await A.confirm({ title: `Reconnect ${nm}?`, body: 'It is on the main agent, so every agent pauses for about 20 seconds while it starts again', yes: 'Reconnect', danger: false })) return false;
  const j = await A.act(b, () => A.ui('/channels/reconnect', { body: { agent: c.agent, platform: c.id } }));
  if (j) A.toast(j.restarting && j.waiting ? `It reconnects when ${plural(j.waiting, 'reply', 'replies')} in progress ${j.waiting === 1 ? 'is' : 'are'} finished` : 'Reconnecting. It takes a few seconds.');
  return !!j;
}

// ---------- an extra number or bot ----------
export async function another(A, b, c, nm, base) {
  const a = baseOf(c.agent), who = A.agentName(a);
  if (!await A.confirm({ title: `Add another ${nm} to ${who}?`, body: `It answers as ${who}, with the same memory, skills and tools, on a different ${placeOf(c.id)}. Its chats stay apart from the first one.`, yes: 'Add It', danger: false })) return;
  const l = await A.act(b, () => A.ui('/channels/links', { body: { agent: a, platform: c.id } }));
  if (l?.name) { A.closeDrawer(); A.go(`${base}/add/${encodeURIComponent(c.id)}/${encodeURIComponent(l.name)}`); }
}
export async function rename(A, c, nm) {
  const v = await A.form({ title: `Name ${A.agentName(baseOf(c.agent))}’s ${nm}`, yes: 'Save', fields: [{ name: 'v', label: 'Name', value: c.own || '', placeholder: 'Support line', hint: `Agents use it in small letters, such as support-line. Leave it empty and they call it ${c.id}-${c.n}.` }] });
  if (!v) return false;
  return await A.act(null, () => A.ui('/channels/links', { method: 'PUT', body: { agent: baseOf(c.agent), name: c.agent, label: v.v.trim().slice(0, 40) } }), 'Saved') !== undefined;
}
export const dropExtra = (A, b, c) => A.act(b, () => A.ui('/channels/links', { method: 'DELETE', body: { agent: baseOf(c.agent), name: c.agent } }), 'Removed');

// ---------- other agents send with it ----------
// back() opens the channel's own panel again; x = { nm, shares, base }
export async function shareDrawer(A, c, x, back) {
  const who = A.agentName(c.agent), s = shareOf(x.shares, c), others = A.agents.filter(a => a !== c.agent), title = esc(`Who sends with ${who}’s ${x.nm}`);
  const foot = (save = true) => `${btn('Back', { act: 'back', icon: 'left' })}<span class="grow"></span>${save ? btn('Save', { kind: 'dark', act: 'save' }) : ''}`;
  const d = drawerOf(A, { title, body: '<p class="ch-quiet">Reading who is approved on it</p>', foot: foot(false) }), ft = d.querySelector('.drawer-foot'), bd = d.querySelector('.drawer-body'), mark = bd.firstElementChild;
  ft.onclick = e => { if (e.target.closest('[data-act="back"]')) back(); };
  const got = await A.ui('/channels/recipients', { q: { owner: c.agent, platform: c.id } }).then(j => j.recipients || [], () => null);
  if (!mark.isConnected) return; // the panel shows something else by now
  const people = got || [], nameOf = id => people.find(p => p.id === String(id))?.name || String(id);
  // a group, or someone no longer approved, stays in the list as it was saved, so saving something else never drops them
  const opts = [['', people.length ? `${people[0].name}, the first one approved` : 'Nobody yet'], ...people.map(p => [p.id, p.name, p.name === p.id ? '' : p.id]), ...(s.chat && !people.some(p => p.id === String(s.chat)) ? [[s.chat, String(s.chat)]] : [])];
  bd.innerHTML = `<p class="ch-quiet">The agents you switch on can send messages through it, from a schedule or when they need to reach someone. Each message starts with the agent’s name.</p>
    <div class="ch-share">${others.map(a => line(A.av(a, 28), esc(A.agentName(a)), esc(A.agentTitle(a) || ''), toggle(s.senders.includes(a), `data-who="${esc(a)}"`, `${A.agentName(a)} may send with it`))).join('') || '<p class="ch-quiet">There is no other agent yet</p>'}</div>
    <div class="ch-form">${pickField({ name: 'to', label: 'Their messages go to', value: String(s.chat || ''), options: opts, hint: got ? 'The people approved on this channel' : 'The engine did not say who is approved. Close this and try again in a moment.' })}
    ${people.length || s.chat ? field({ name: 'msg', label: 'Send one message now', type: 'textarea', rows: 2, value: TEST_TEXT, attrs: 'maxlength="1000"' }) + `<div class="ch-row-btn">${btn('Send Message', { act: 'send', icon: 'forward' })}</div>`
      : got ? `<div class="ch-works"><span class="two"><span>Nobody is approved on it yet</span><small>Approve someone first, so there is a person to send to</small></span>${btn('Add a Person', { href: x.base + '/who', attrs: 'data-who-page' })}</div>` : ''}</div>`;
  ft.innerHTML = foot();
  wireSelects(A, bd, { to: opts });
  bd.onclick = async e => {
    if (e.target.closest('[data-who-page]')) { sessionStorage.setItem('ch-who', c.agent); return; }
    const t = e.target.closest('.sw[data-who]'); if (t) { t.setAttribute('aria-checked', t.getAttribute('aria-checked') !== 'true'); return; }
    const b = e.target.closest('[data-act="send"]'); if (!b) return;
    await sendOne(A, b, { owner: c.agent, platform: c.id, chat: selVal(bd, 'to') || people[0]?.id || '', text: bd.querySelector('[name="msg"]').value.trim() }, `${who}’s ${x.nm}`, nameOf);
  };
  ft.onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'back') return back();
    const senders = [...bd.querySelectorAll('.sw[data-who][aria-checked="true"]')].map(t => t.dataset.who), chat = selVal(bd, 'to');
    const j = await A.act(b, () => A.ui('/channels/shares', { method: 'PUT', body: { owner: c.agent, platform: c.id, senders, chat } }), senders.length ? 'Saved. They can send with it in about a minute.' : 'Saved');
    if (j === undefined) return;
    if (j.share) x.shares[c.agent + '|' + c.id] = j.share; else delete x.shares[c.agent + '|' + c.id];
    back();
  };
}
// one message to one person: it says who gets what, and nothing leaves before the yes
export async function sendOne(A, b, m, from, nameOf) {
  if (!m.text) return A.toast('Write the message first', 'neg');
  if (!m.chat) return A.toast('Nobody is approved on it yet, so there is nobody to send to', 'neg');
  const to = nameOf(m.chat);
  if (!await A.confirm({ title: `Send this to ${to}?`, body: `It goes out on ${from} now: “${m.text}”`, yes: 'Send It', danger: false })) return;
  return A.act(b, () => A.ui('/channels/send', { body: { from: m.owner, ...m } }), `Sent to ${to}`);
}
