// Channels › Kirimdev (boards apps10_aqeelos_channels_kirimdev, _kirimline, _kirimprice). Kirimdev is the team's WhatsApp
// CRM: one API key, then one line per WhatsApp number an agent answers, each in Test, Draft or Live. Admins only.
// Addresses: #/channels/kirimdev, .../line/<agent> (line settings), .../prices/<agent> (approvals, prices, held chats).
// Data (old front end kirimdev-page.js, kirimdev-settings-page.js): GET /ui/kirimdev ({lines, account, keySaved, numbers,
// reach}), /ui/kirimdev/setup?agent=, /ui/kirimdev/settings?agent= (approvers, price list), /ui/team-group?agent=.
// Changes: POST /ui/kirimdev/check|key|mode|connect|disconnect|renew|test|draft|release|line, PUT /ui/kirimdev/approvers
// and /ui/kirimdev/prices, POST /ui/team-group.
// The new version (23 Dec 2026): what is broken stands first with its repair, then the drafts, the lines and the key. In the line
// settings a switch or a choice saves at once and typed text waits in one bar; only what was changed is sent, so a tester's saved
// number, an AI hours row or the free shipping limit is never lost by saving something else.
// 28 Dec 2026 (the team: "sebelumnya kita bisa adjust per line, per hari"): the new version of 23 Dec had left out settings of the old
// one, which are back: AI hours in rows with their own days, group, topic, payment helper and label from a list, any reply language, the highest
// VA amount, more topics for paid orders, every topic of the team group, free shipping over an amount, a promo code's last day,
// products still missing from the list, and approvers who are on no team.
import { icon } from '../icons.js';
import { esc, when, plural, wordsLow, alone } from '../fmt.js';
import { head, card, btn, tag, empty, note, skHead, skLines, field, toggle, table, saveBar, fold, pickTime } from '../ui.js';
import { Count, bar, dot } from './lib.js';
import { pickField, wireSelects, selVal, line, drawerOf } from './abilities-kit.js';
import { needCard } from './needs.js';

const MODES = [['test', 'Test'], ['draft', 'Draft'], ['live', 'Live']];
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const apiTag = h => !h?.api ? tag('Not checked', 'grey') : h.api.ok ? tag('Working', 'pos') : tag(h.api.why === 'key' ? 'Key refused' : 'Not answering', 'neg');
// Kirimdev's webhook brings the messages; without one, or while it is broken, the server reads them every 20 seconds (l.delivery 'poll')
const hookBad = l => ['off', 'failing', 'late'].includes(l.health?.webhook?.state);
const polled = l => l.delivery === 'poll' && !l.pollError;
const hookTag = l => {
  if (l.gone) return tag('Not in Kirimdev', 'neg');
  if (hookBad(l) || l.pollError) return polled(l) ? tag('Every 20 s', 'cau') : tag('Not working', 'neg');
  const w = l.health?.webhook?.state;
  return l.delivery === 'poll' || w === 'none' ? tag('Every 20 s', 'grey') : w === 'unknown' ? tag('Unknown', 'grey') : tag('Working', 'pos');
};
// AI hours: a row is one weekly window with its own days (kirimdev.mjs aiHoursNow, Jakarta time). "24 hours" is one row too, saved as
// two windows that meet at noon, because a window needs a start and an end that differ
const ALL = DAYS.map(d => d[0]), MAX_WINDOWS = 14, HOURS = ['00:00', '06:00', '07:00', '08:00', '09:00', '12:00', '15:00', '16:00', '17:00', '18:00', '21:00', '22:00'];
const dayKey = w => [...(w.days || [])].sort().join();
const half = w => (w.from === '00:00' && w.to === '12:00' ? 1 : w.from === '12:00' && w.to === '00:00' ? 2 : 0);
export function hourRows(ai) {
  const left = [...(ai || [])], out = [];
  while (left.length) {
    const w = left.shift(), i = half(w) ? left.findIndex(x => half(x) === 3 - half(w) && dayKey(x) === dayKey(w)) : -1;
    if (i > -1) left.splice(i, 1);
    out.push({ days: w.days || [], from: w.from, to: w.to, all: i > -1 });
  }
  return out;
}
export const hourWindows = rows => rows.flatMap(({ days, from, to, all }) => (all ? [{ days, from: '00:00', to: '12:00' }, { days, from: '12:00', to: '00:00' }] : [{ days, from, to }]));
// three days or more in a row are said as "Tue to Fri"
export function daysText(days) {
  if (ALL.every(d => days.includes(d))) return 'Every day';
  const runs = []; DAYS.forEach(([d, n], i) => { if (!days.includes(d)) return; const r = runs.at(-1); if (r && r.end === i - 1) { r.end = i; r.names.push(n); } else runs.push({ end: i, names: [n] }); });
  return runs.map(r => (r.names.length > 2 ? `${r.names[0]} to ${r.names.at(-1)}` : r.names.join(', '))).join(', ');
}
export const hourLines = h => (h?.ai?.length ? hourRows(h.ai).map(w => `${daysText(w.days)}, ${w.all ? '24 hours' : `${w.from} to ${w.to}`}`) : ['All day']);
// what is wrong with the rows, in the words of the page; '' when they can be saved
export const hourWorry = rows => (rows.some(w => !w.days.length) ? 'Pick at least one day in each AI hours row' : rows.some(w => !w.all && w.from === w.to) ? 'An AI hours row starts and ends at the same time. Press 24 hours for a whole day.'
  : hourWindows(rows).length > MAX_WINDOWS ? `These are too many AI hours rows. ${MAX_WINDOWS} fit, and 24 hours counts as 2.` : '');
// who answers at this moment, for a Live line with AI hours
const nowText = l => (l.mode !== 'live' || !l.settings?.hours?.ai?.length ? '' : l.modeNow === 'live' ? 'The agent answers' : l.settings.hours.outside === 'silent' ? 'People answer, the agent stays silent' : 'People answer, the agent writes drafts');
// one row per thing that is broken: what it is, what it means for the customers, and its repair
export function needsOf(A, d, free) {
  const a = d.account, out = [], keyBad = a && !a.ok;
  const biz = l => l.business || l.persona || A.agentName(l.agent);
  if (keyBad) out.push({ tone: 'neg', icon: 'key', head: a.why === 'key' ? 'Kirimdev refused the API key' : a.why === 'nokey' ? 'The Kirimdev key is missing' : 'Kirimdev is not answering', title: alone(a.text || 'Kirimdev did not answer'), text: (d.lines || []).length ? 'Agents cannot read or answer customers there until it works again' : 'The numbers show here once it works again', b: a.why === 'key' || a.why === 'nokey' ? ['Change Key', 'data-act="key"'] : ['Check Again', 'data-act="check"'] });
  for (const l of d.lines || []) {
    const of = `${biz(l)}, answered by ${A.agentName(l.agent)}`, w = l.health?.webhook;
    if (l.gone) out.push({ tone: 'neg', icon: 'phone', head: `${biz(l)} is not in Kirimdev any more`, title: `Kirimdev no longer has the number of ${biz(l)}`, text: `${A.agentName(l.agent)} gets no messages from it. Connect it in Kirimdev again, or disconnect the line here.`, b: ['Disconnect', `data-act="cut" data-a="${esc(l.agent)}"`] });
    else if (l.health?.api && !l.health.api.ok) { if (!keyBad) out.push({ tone: 'neg', icon: 'warn', head: `The chats of ${biz(l)} cannot be read`, title: alone(l.health.api.text || 'Kirimdev did not give its chats'), text: `It is for ${of}. Customers get no answer there until Kirimdev answers again.`, b: ['Check Again', 'data-act="check"'] }); }
    else if (hookBad(l) || l.pollError) out.push({ tone: polled(l) ? 'cau' : 'neg', icon: 'link', head: polled(l) ? `${biz(l)} gets its messages late` : `${biz(l)} gets no messages`, title: alone(hookBad(l) && w.text || l.pollError || 'Messages do not arrive'),
      text: polled(l) ? `It is for ${of}. aqeelOS reads its messages every 20 seconds until the webhook is connected again` : `They were for ${of}. ${d.reach?.ok === false ? 'Check again in a minute.' : 'Connect its webhook again so messages arrive.'}`, b: d.reach?.ok === false ? ['Check Again', 'data-act="check"'] : ['Connect Webhook', `data-act="hook" data-a="${esc(l.agent)}"`] });
  }
  const broken = out.map(x => x.head);
  if (free.length < 4) for (const n of free) out.push({ tone: 'cau', icon: 'phone', title: `No agent answers ${n.name || n.phone || 'a number'} yet`, text: n.name && n.phone ? `Its number is ${n.phone}` : 'It is in your Kirimdev account', b: ['Connect', `data-act="connect-num" data-pid="${esc(n.phoneNumberId)}"`] });
  return { broken, rows: out.map((x, i) => ({ tone: x.tone, icon: x.icon, title: x.title, text: x.text, acts: btn(x.b[0], { kind: i ? '' : 'dark', attrs: x.b[1] }) })) };
}

export async function render(A, r, el) {
  await A.css('abilities'); await A.css('channels');
  if (!A.isAdmin()) { el.innerHTML = card(null, empty('Kirimdev is for admins', 'Ask an admin of this aqeelOS to open it', 'key', 'cau')); return; }
  if (r.arg[0] === 'line' && r.arg[1]) return lineSettings(A, r, el, r.arg[1]);
  if (r.arg[0] === 'prices' && r.arg[1]) return prices(A, r, el, r.arg[1]);
  return main(A, r, el);
}

async function load(A, fresh) { return A.ui('/kirimdev', { q: fresh ? { fresh: 1 } : null }); }

// ---------------------------------------------------------------- the lines
async function main(A, r, el) {
  // on a phone Check Again stands with the key at the end of the page
  const be = bar(A, { buttons: A.phone() ? '' : btn('Check Again', { icon: 'refresh', act: 'check' }) });
  el.innerHTML = skHead() + `<div class="card">${skLines(3)}</div><div class="km-lines"><div class="card">${skLines(6)}</div><div class="card">${skLines(6)}</div></div>`;
  let d;
  try { d = await load(A); } catch (e) { if (r.alive()) el.innerHTML = A.fail('Kirimdev', e); return; }
  if (!r.alive()) return;
  const draw = () => paint(A, r, el, d);
  const chk = be?.querySelector?.('[data-act="check"]'); if (chk) chk.onclick = () => checkNow(A, r, chk, j => { d = j; draw(); });
  draw();
}

async function checkNow(A, r, b, done) { const j = await A.act(b, async () => { await A.ui('/kirimdev/check', { body: {} }); return load(A, true); }, 'Checked'); if (j && r.alive()) done(j); }

function paint(A, r, el, d) {
  const lines = d.lines || [], N = d.numbers || { list: [] }, a = d.account;
  const free = (N.list || []).filter(n => !n.agent && !n.gone);
  if (!d.keySaved && !a?.ok) {
    A.bar('');
    el.innerHTML = head('Add the Kirimdev API key', '', 'Kirimdev is the team\'s WhatsApp CRM. With its API key, the numbers in your Kirimdev account show here and an agent can answer them.')
      + card(null, empty('No key is saved yet', 'In Kirimdev, open Settings, then API keys, and make one for aqeelOS', 'key', 'blue', btn('Add Key', { kind: 'dark', act: 'key', icon: 'key' })));
    wire(A, r, el, d); return;
  }
  const { broken, rows: needs } = needsOf(A, d, free);
  const drafts = lines.flatMap(l => (l.drafts || []).map(x => ({ ...x, agent: l.agent })));
  const counts = lines.length ? `${Count(lines.length, 'Kirimdev line')} ${lines.length === 1 ? 'answers' : 'answer'} customers` : 'No Kirimdev line answers customers yet';
  const dr = drafts.length ? `${plural(drafts.length, 'draft')} ${drafts.length === 1 ? 'waits' : 'wait'} for a person` : '';
  const title = broken.length === 1 ? broken[0] : broken.length ? `${broken.length} things on Kirimdev need you` : counts, under = broken.length ? (lines.length ? counts : '') : dr;
  const keyTag = !a ? tag('Not checked', 'grey') : a.ok ? tag('Working', 'pos') : tag(a.why === 'key' ? 'Key refused' : a.why === 'nokey' ? 'No key' : 'Not answering', 'neg');
  const who = a?.ok ? [a.org, a.label ? `key ${a.label}` : '', a.last4 ? `ending ${a.last4}` : ''].filter(Boolean).join(', ') : a?.text || 'Saved. The first check runs within a minute.';
  const keyCard = card('Kirimdev API', `<div class="ch-rows">${line(`<span class="icbox" data-tone="blue">${icon('key')}</span>`, 'Key', esc(a?.at ? dot(who) : alone(who)) + (a?.at ? ` <span class="ch-meta">Checked ${esc(when(a.at))}.</span>` : ''), btn('Change Key', { act: 'key' }))}
    ${line(`<span class="icbox">${icon('phone')}</span>`, 'Numbers', esc(N.ok ? `${plural((N.list || []).length, 'number')} in Kirimdev${free.length > 3 ? `, ${wordsLow(free.length)} with no agent` : free.length || !(N.list || []).length ? '' : ', all answered'}` : alone(N.why === 'nokey' ? 'Add the key and the numbers show here' : 'Could not read the numbers: ' + (N.text || 'no answer'))), '')}
    ${(free.length > 3 ? free : []).map(n => line(`<span class="icbox">${icon('phone')}</span>`, esc(alone(n.name || n.phone || 'A number')), esc(`${n.phone || ''}. No agent answers it yet.`), btn('Connect', { act: 'connect-num', attrs: `data-pid="${esc(n.phoneNumberId)}"` }))).join('')}</div>`,
  { flush: true, right: keyTag, cls: 'km-api', foot: A.phone() ? btn('Check Again', { icon: 'refresh', act: 'check' }) : '' });
  const lineCard = l => {
    const h = l.health || {}, s = l.settings || {}, phone = (N.list || []).find(n => n.agent === l.agent)?.phone || l.phone || '';
    const facts = [
      ['API', apiTag(h)], ['Messages', hookTag(l)],
      ['AI hours', `<span class="km-hrs">${hourLines(s.hours).map(x => `<span>${esc(x)}</span>`).join('')}</span>`], ...(nowText(l) ? [['Now', esc(nowText(l))]] : []),
      ['Last customer message', esc(l.last ? when(l.last) : 'None yet')],
      ['Handoffs', esc(l.handoffsWaiting ? `${plural(l.handoffsWaiting, 'handoff')} waiting` : l.team ? 'To the team group' : 'No team group yet')],
      ['Paused chats', l.paused?.length ? `<span>${esc(plural(l.paused.length, 'chat'))}</span>${btn('See Chats', { act: 'paused', attrs: `data-a="${esc(l.agent)}"` })}` : 'None'],
      ['Testers', `<span>${esc((l.testers || []).join(', ') || 'None')}</span>${(l.testers || []).length ? btn('Send Test', { act: 'test', attrs: `data-a="${esc(l.agent)}"` }) : ''}`]];
    const hookBtn = !l.connected && !l.gone && !hookBad(l) && d.reach?.ok !== false ? btn('Connect Webhook', { act: 'hook', icon: 'link', attrs: `data-a="${esc(l.agent)}"` }) : '';
    return `<section class="card km-line" data-line="${esc(l.agent)}"><div class="card-head">${A.av(l.agent, 32)}<span class="two"><h3>${esc(alone(l.business || l.persona))}</h3><small>${esc([phone, `answered by ${A.agentName(l.agent)}`].filter(Boolean).join(', '))}</small></span>
      <button class="icbtn" type="button" data-menu="${esc(l.agent)}" aria-label="More for ${esc(l.persona || l.agent)}" aria-haspopup="menu">${icon('more')}</button></div>
      <div class="card-body"><div class="km-mode"><div class="seg" role="tablist" aria-label="Mode of ${esc(l.business || l.persona || l.agent)}">${MODES.map(([v, t]) => `<button type="button" role="tab" data-mode="${v}" data-a="${esc(l.agent)}" aria-selected="${l.mode === v}">${t}</button>`).join('')}</div></div>
      <div class="km-facts">${facts.map(([k, v]) => `<div class="km-fact"><span>${k}</span><span>${v}</span></div>`).join('')}</div>
      ${h.webhook?.state === 'unknown' && h.webhook.text ? note(esc(alone(h.webhook.text)), 'warn', 'cau') : ''}
      </div><div class="card-foot"><div class="km-acts">${hookBtn}${btn('Line Settings', { icon: 'settings', href: A.href('channels', 'kirimdev', 'line', l.agent) })}${btn('Pick a Group', { act: 'group', attrs: `data-a="${esc(l.agent)}"` })}</div></div></section>`;
  };
  const draftCard = drafts.length ? card('Drafts waiting for a person', `<div class="ch-rows">${drafts.map(x => line(A.av(x.agent, 28), esc(`${x.name || x.who} wrote to ${A.agentName(x.agent)}, ${when(x.at)}`), `<span class="km-draft"><p>${esc(x.text)}</p></span>${x.canSend ? '' : '<small>The customer last wrote over 24 hours ago, so WhatsApp no longer allows a reply</small>'}${x.posted === false ? '<small>It is not in Telegram, so decide here</small>' : ''}`,
    btn('Drop', { kind: 'ghost', act: 'draft', attrs: `data-a="${esc(x.agent)}" data-id="${esc(x.id)}" data-do="discard"` }) + (x.canSend ? btn('Send', { act: 'draft', attrs: `data-a="${esc(x.agent)}" data-id="${esc(x.id)}" data-do="send"` }) : ''))).join('')}</div>`, { flush: true }) : '';
  el.innerHTML = head(esc(title), esc(under), `Each line starts in Test, so only its testers get answers. Draft lets a person approve every reply. Live answers every customer. aqeelOS checks the key and every line every 10 minutes.`)
    + (needs.length ? `<div class="ch-need">${needCard(needs)}</div>` : '')
    + (d.reach && !d.reach.ok && lines.length ? note(esc(d.reach.why), 'pulse', 'grey') : '')
    + draftCard + (lines.length ? `<div class="km-lines">${lines.map(lineCard).join('')}</div>` : '') + keyCard;
  wire(A, r, el, d);
}

function wire(A, r, el, d) {
  const again = async () => { const j = await load(A, true).catch(() => null); if (j && r.alive()) { d = j; paint(A, r, el, d); } };
  const lineOf = a => (d.lines || []).find(l => l.agent === a);
  const cut = async l => { if (await A.confirm({ title: `Disconnect ${l.business || l.persona}?`, body: 'The agent stops answering this number. Its chats, drafts and settings stay; connect it again to go on.', yes: 'Disconnect' }) && await A.act(null, () => A.ui('/kirimdev/disconnect', { body: { agent: l.agent } }), 'Disconnected') !== undefined) again(); };
  el.onclick = async e => {
    const b = e.target.closest('[data-act],[data-mode],[data-menu]'); if (!b) return;
    const a = b.dataset.a, act = b.dataset.act;
    if (act === 'check') return checkNow(A, r, b, j => { d = j; paint(A, r, el, d); });
    if (act === 'cut') return cut(lineOf(a));
    if (act === 'key') {
      const v = await A.form({ title: d.keySaved ? 'Change the Kirimdev key' : 'Add the Kirimdev API key', sub: 'In Kirimdev, open Settings, then API keys. aqeelOS checks it before saving', yes: 'Check and Save', fields: [{ name: 'key', label: 'API key', type: 'password', required: true }] });
      if (v && await A.act(null, () => A.ui('/kirimdev/key', { body: { key: v.key.trim() } }), 'Key saved. Kirimdev took it.') !== undefined) again();
    }
    if (act === 'connect-num') return A.go(A.href('channels', 'kirimdev', 'line', 'new', b.dataset.pid));
    if (act === 'hook' && await A.act(b, () => A.ui('/kirimdev/connect', { body: { agent: a } }), 'Webhook connected') !== undefined) again();
    if (act === 'test') { const l = lineOf(a); const go = i => A.act(b, () => A.ui('/kirimdev/test', { body: { agent: a, tester: i } }), 'Test message sent'); if ((l.testers || []).length < 2) go(0); else A.popover(b, l.testers.map((t, i) => ({ label: t, run: () => go(i) }))); }
    if (act === 'paused') { const l = lineOf(a); drawerOf(A, { title: esc(`Paused chats on ${l.business || l.persona}`), sub: 'A team member replied, so the agent stays out of these chats for a while', body: `<div class="ch-rows">${l.paused.map(p => line(`<span class="icbox">${icon('pause')}</span>`, esc(p.who), esc(`Until ${when(p.until)}`))).join('')}</div>` }); }
    if (act === 'group') groupForm(A, a, again);
    if (act === 'draft' && (b.dataset.do !== 'send' || await A.confirm({ title: 'Send this reply?', body: 'It goes to the customer on WhatsApp now', yes: 'Send', danger: false }))
      && await A.act(b, () => A.ui('/kirimdev/draft', { body: { agent: a, id: Number(b.dataset.id), action: b.dataset.do } }), b.dataset.do === 'send' ? 'Sent' : 'Dropped') !== undefined) again();
    if (b.dataset.mode) {
      const m = b.dataset.mode, l = lineOf(a); if (l.mode === m) return;
      if (m === 'live' && !await A.confirm({ title: 'Answer every customer?', body: `${l.persona || A.agentName(a)} answers everyone who writes to ${l.business || 'this number'}, with no person in between`, yes: 'Go Live', no: 'Cancel', danger: false })) return;
      if (await A.act(b, () => A.ui('/kirimdev/mode', { body: { agent: a, mode: m } }), m === 'live' ? 'Live. It answers every customer.' : m === 'draft' ? 'Draft. A person approves every reply.' : 'Test. Only its testers get answers.') !== undefined) again();
    }
    if (b.dataset.menu) {
      const l = lineOf(b.dataset.menu), ag = l.agent;
      A.popover(b, [
        { label: 'Line settings', icon: 'settings', href: A.href('channels', 'kirimdev', 'line', ag) },
        { label: 'Team group', icon: 'users', run: () => groupForm(A, ag, again) },
        { label: 'Send a test message', icon: 'send', disabled: !(l.testers || []).length, run: () => { const go = i => A.act(null, () => A.ui('/kirimdev/test', { body: { agent: ag, tester: i } }), 'Test message sent'); if (l.testers.length < 2) go(0); else setTimeout(() => A.popover(b, [{ head: 'Send it to' }, ...l.testers.map((t, i) => ({ label: t, run: () => go(i) }))]), 0); } },
        ...(l.connected && !l.gone && d.reach?.ok !== false ? [{ label: 'Connect the webhook again', icon: 'link', run: () => A.act(null, () => A.ui('/kirimdev/connect', { body: { agent: ag } }), 'Webhook connected').then(x => x !== undefined && again()) }] : []),
        { label: 'Renew webhook secret', icon: 'refresh', disabled: !l.connected, run: () => A.act(null, () => A.ui('/kirimdev/renew', { body: { agent: ag } }), 'Webhook secret renewed') },
        { label: 'Approvals and prices', icon: 'doc', href: A.href('channels', 'kirimdev', 'prices', ag) },
        '-', { label: 'Disconnect', icon: 'x', danger: true, run: () => cut(l) }]);
    }
  };
}

async function groupForm(A, agent, done) {
  const t = await A.ui('/team-group', { q: { agent } }).catch(e => { A.toast(e.message, 'neg'); return null; }); if (!t) return;
  const g = t.group || {};
  const roles = t.roles?.length ? t.roles : [{ key: 'questions', label: 'Questions' }];
  const v = await A.form({ title: `Team group for ${A.agentName(agent)}`, sub: 'Handoffs go to the Questions topic of this Telegram group. The agent\'s bot must be in it.', fields: [
    { name: 'name', label: 'Group name', value: g.name || '' },
    { name: 'chatId', label: 'Group id', value: g.chatId ?? '', placeholder: '-1001234567890' },
    ...roles.map(x => ({ name: 't_' + x.key, label: /topic$/i.test(x.label) ? x.label : `${x.label} topic`, value: g.topics?.[x.key] ?? '', placeholder: 'The main chat', hint: x.what ? x.what[0].toUpperCase() + x.what.slice(1) : '' })),
    { name: 'mention', label: 'Who to mention for a person', value: g.mention || '', placeholder: '@name @name' }] });
  if (v && await A.act(null, () => A.ui('/team-group', { body: { agent, name: v.name, chatId: v.chatId, mention: v.mention, topics: Object.fromEntries(roles.map(x => [x.key, v['t_' + x.key]])) } }), 'Team group saved') !== undefined) done();
}

// ---------------------------------------------------------------- line settings (and connecting a free number)
async function lineSettings(A, r, el, agent) {
  const isNew = agent === 'new', pid = r.arg[2];
  const back = A.href('channels', 'kirimdev');
  el.innerHTML = skHead() + `<div class="km-set">${`<div class="card">${skLines(6)}</div>`.repeat(4)}</div>`;
  let d, cfg;
  const fail = e => { if (!r.alive()) return; A.crumb('Line settings'); el.innerHTML = `<div class="banner" data-tone="neg">${icon('warn')}<span>${esc(alone(e.message || 'The settings did not load'))}</span><button class="btn" type="button" data-retry>Try Again</button></div>`; };
  try { [d, cfg] = await Promise.all([load(A), A.ui('/kirimdev/setup', { q: { agent: isNew ? '' : agent } })]); } catch (e) { return fail(e); }
  if (!r.alive()) return;
  let l = isNew ? null : (d.lines || []).find(x => x.agent === agent);
  const num = isNew ? (d.numbers?.list || []).find(n => n.phoneNumberId === pid) : null;
  if (!l && !num) return fail(new Error(isNew ? 'Kirimdev does not list that number any more' : 'No Kirimdev line for that agent'));
  const freeAgents = (cfg.agents || []).filter(x => !x.line).map(x => x.id || x.name || x);
  const agentList = [...(freeAgents.length ? freeAgents.map(a => [a, A.agentName(a)]) : [['', 'Every agent answers a line already']]), ['+new', 'Make a new agent']];
  const name = isNew ? (num.name || num.phone) : (l.business || l.persona);
  A.crumb(isNew ? 'Connect a number' : `${name} settings`);
  // on a phone the header folds its buttons into ⋯, so there Cancel and Connect stand under the form
  const acts = btn('Cancel', { href: back }) + btn('Connect', { kind: 'dark', act: 'save', attrs: 'data-main' }), be = isNew && !A.phone() ? bar(A, { buttons: acts }) : A.bar('');
  const v = k => el.querySelector(`[name="${k}"]`)?.value.trim() ?? '';
  const segVal = k => el.querySelector(`[data-kseg="${k}"] [aria-selected="true"]`)?.dataset.v ?? '';
  const readTesters = () => [...el.querySelectorAll('.km-tester')].map(t => ({ who: t.querySelector('[name="tw"]').value.trim(), phone: t.querySelector('[name="tp"]').value.trim() })).filter(t => t.who || t.phone);
  let s, team, was;
  // what is typed on this page, in groups that are saved together: [name, words for the bar, is or are, what is typed now, what is sent]
  const G = [
    ['persona', 'name customers see', 'is', () => v('persona'), () => ({ persona: v('persona') })],
    ['business', 'business name', 'is', () => v('business'), () => ({ business: v('business') })],
    ['testers', 'testers', 'are', () => JSON.stringify(readTesters()), () => ({ testers: readTesters() })],
    ['hours', 'AI hours', 'are', () => { const h = readHours(); return JSON.stringify(h.map(w => (w.all ? [w.days] : [w.days, w.from, w.to]))) + (h.length && !s.hours?.ai?.length ? segVal('outside') : ''); }, () => ({ hours: { ai: hourWindows(readHours()), outside: segVal('outside') } })],
    ['team', 'handoff group', 'is', () => v('group') + '|' + v('topic'), () => (v('group') ? { team: { chatId: v('group'), questions: v('topic') } } : {})],
    ['pauseMin', 'quiet time', 'is', () => v('pauseMin'), () => ({ pauseMin: v('pauseMin') })],
    ['waits', 'waits', 'are', () => v('quietSec') + '|' + v('maxWaitSec'), () => ({ quietSec: v('quietSec'), maxWaitSec: v('maxWaitSec') })],
    ['resetWords', 'reset word', 'is', () => v('resetWords'), () => ({ resetWords: v('resetWords') })],
    ['resetText', 'reset reply', 'is', () => v('resetText'), () => ({ resetText: v('resetText') })],
    ['payment', 'payment settings', 'are', () => ['pay', 'card', 'currency', 'min', 'max', 'cardMax', 'vaMax'].map(v).join('|') + (typed('pay') ? segVal('payStyle') : ''), () => ({ payment: { ...(v('pay') ? { helper: { path: v('pay'), style: styleOf(v('pay')) } } : {}), card: v('card'), currency: v('currency'), min: v('min'), max: v('max'), cardMax: v('cardMax'), vaMax: v('vaMax') } })],
    ['orders', 'paid orders group', 'is', () => v('ordersChat') + '|' + v('ordersTopic'), () => ({ orders: { chatId: v('ordersChat'), threadId: v('ordersTopic') } })],
    ['forward', 'other paid order topics', 'are', () => v('forward'), () => ({ forwardPaidTo: v('forward') })],
    ['repeat', 'returning customers sheet', 'is', () => v('repeat') + '|' + (v('repeat') ? v('repeatTab') : ''), () => (v('repeat') || s.repeatLookup ? { repeatLookup: { ...(s.repeatLookup || {}), sheetId: v('repeat'), tab: v('repeat') ? v('repeatTab') : '' } } : {})]];
  // the AI hours as they stand on the page, one row per window
  const readHours = () => [...el.querySelectorAll('.km-hrow')].map(x => ({ days: [...x.querySelectorAll('[data-day][aria-pressed="true"]')].map(b => +b.dataset.day).sort(), from: x.dataset.from, to: x.dataset.to, all: x.querySelector('[data-h24]').getAttribute('aria-pressed') === 'true' }));
  const badHours = () => { const w = hourWorry(readHours()); if (w) A.toast(w, 'neg'); return !!w; };
  const press = (attrs, on, text) => `<button type="button" class="km-day" ${attrs} aria-pressed="${on}">${text}</button>`;
  const timeBtn = (k, w) => `<button type="button" class="input ab-sel" data-ht="${k}" aria-haspopup="listbox" aria-label="${k === 'from' ? 'AI hours from' : 'AI hours until'}"${w.all ? ' disabled' : ''}><span class="num">${esc(w.all ? (k === 'from' ? '00:00' : '24:00') : w[k])}</span>${icon('down', 'chev')}</button>`;
  const hourRow = w => `<div class="km-hrow" role="group" aria-label="AI hours" data-from="${esc(w.from)}" data-to="${esc(w.to)}"><div class="km-days" role="group" aria-label="Days">${DAYS.map(([d, n]) => press(`data-day="${d}"`, w.days.includes(d), n)).join('')}</div>
    <div class="km-hft">${timeBtn('from', w)}<span>to</span>${timeBtn('to', w)}${press('data-h24', !!w.all, '24 hours')}<button class="icbtn" type="button" data-rmh aria-label="Remove these AI hours">${icon('x')}</button></div></div>`;
  const noHours = () => { const n = el.querySelector('[data-nohours]'); if (n) n.hidden = !!el.querySelector('.km-hrow'); };
  // a choice from a list that also takes a typed value ("Another group"): the input holds the value and shows only while it is typed
  const groups = cfg.groups || [], topicsOf = id => groups.find(g => String(g.chatId) === String(id))?.topics || [];
  const LISTS = {
    group: () => [['', 'No group yet'], ...groups.map(g => [g.chatId, g.name || `Group ${g.chatId}`, g.own ? '' : 'Another agent\'s'])],
    topic: (id = v('group')) => [['', 'The main chat'], ...topicsOf(id).map(t => [t.n, t.label, `Topic ${t.n}`])],
    pay: () => [['', 'Automatic'], ...(cfg.helpers || []).map(h => [h.path, h.path, h.style === 'send' ? 'Sends it itself' : 'Makes a QR picture'])],
    card: () => [['', 'Automatic'], ...(cfg.cardHelpers || []).map(h => [h.path, h.path])] };
  const OTHER = { group: 'Another group', topic: 'Another topic', pay: 'Another file', card: 'Another file' };
  const orField = (k, label, value, ph, list = LISTS[k]()) => { const on = list.find(o => String(o[0]) === String(value ?? '')); return `<div class="field km-or"><span id="lb-${k}">${esc(label)}</span><button type="button" class="input ab-sel" data-or="${k}" aria-haspopup="listbox" aria-labelledby="lb-${k}"><span>${esc(on ? on[1] : OTHER[k])}</span>${icon('down', 'chev')}</button><input class="input" name="${k}" value="${esc(value ?? '')}" placeholder="${esc(ph)}" aria-label="${esc(label)}, typed" autocomplete="off"${on ? ' hidden' : ''}></div>`; };
  const typed = k => el.querySelector(`input[name="${k}"]`)?.hidden === false;
  // a payment helper picked from the list does what the list says; the saved one, or one typed by hand, what a person said
  const styleOf = p => (typed('pay') ? segVal('payStyle') : p === s.payment?.helper?.path ? s.payment.helper.style : (cfg.helpers || []).find(h => h.path === p)?.style) || 'picture';
  const setOr = (k, val, type) => {
    const b = el.querySelector(`[data-or="${k}"]`), inp = b.nextElementSibling; if (!type) inp.value = val; inp.hidden = !type;
    b.querySelector('span').textContent = type ? OTHER[k] : (LISTS[k]().find(o => String(o[0]) === String(val)) || ['', OTHER[k]])[1];
    if (k === 'pay') el.querySelector('[data-paystyle]').hidden = !type;
    // another group has its own topics: the same number where it exists, else its Questions topic
    if (k === 'group' && !type) { const T = topicsOf(val), cur = v('topic'); setOr('topic', T.some(t => String(t.n) === cur) ? cur : T.find(t => /^Questions/.test(t.label))?.n ?? ''); }
    if (type) inp.focus(); mark();
  };
  const testerRow = t => `<div class="km-tester"><input class="input" name="tw" value="${esc(t.who || '')}" placeholder="Name" aria-label="Tester name"><input class="input" name="tp" value="${esc(t.phone || '')}" placeholder="${t.chat ? 'Known by their chat' : '6281234567890'}" inputmode="numeric" aria-label="Tester number"><button class="icbtn" type="button" data-rmt aria-label="Remove tester">${icon('x')}</button></div>`;
  const chip = x => `<span class="km-chip" data-l="${esc(x)}">${esc(x)}<button type="button" aria-label="Remove ${esc(x)}">${icon('x')}</button></span>`;
  const LANGS = [['', 'Customer\'s own'], ['Indonesian', 'Indonesian'], ['English', 'English']], langName = x => (LANGS.find(o => o[0] === x) || [x, x])[1];
  const seg = (nm, items, on, hint = '') => `<div class="field"><span>${esc(nm[1])}</span><div class="seg" role="tablist" aria-label="${esc(nm[1])}" data-kseg="${nm[0]}">${items.map(([x, tx]) => `<button type="button" role="tab" data-v="${esc(x)}" aria-selected="${x === on}">${esc(tx)}</button>`).join('')}</div>${hint ? `<small class="field-msg">${esc(hint)}</small>` : ''}</div>`;

  const draw = () => {
    s = l?.settings || {}; team = cfg.team || {};
    // the saved testers with their numbers; the line itself only knows their names
    const testers = (s.testers || l?.testers || []).map(x => (typeof x === 'string' ? { who: x, phone: '' } : x));
    const lang = s.language || '', hrs = hourRows(s.hours?.ai);
    const WHO = card('Who answers', `${isNew ? pickField({ name: 'agent', label: 'Agent', value: freeAgents[0] || '', options: agentList }) : `<div class="field"><span>Agent</span><span class="who">${A.av(agent, 24)}<span>${esc(A.agentName(agent))}</span></span></div>`}
      <div class="km-2">${field({ name: 'persona', label: 'Name customers see', value: s.persona || l?.persona || '', placeholder: 'The name in its replies' })}${field({ name: 'business', label: 'Business', value: s.business ?? l?.business ?? num?.name ?? '', placeholder: 'The shop or company' })}</div>
      <div class="field"><span>Testers</span><div class="ab-form" id="km-testers">${testers.map(testerRow).join('')}</div><small class="field-msg">In Test the agent answers only these numbers. Country code first.</small></div>
      <div>${btn('Add a Tester', { act: 'addt', icon: 'plus', kind: 'ghost' })}</div>`);
    const HRS = card('AI hours', `<p class="ch-quiet">When the line is Live, the agent answers every customer in these hours (Jakarta time). A row that ends earlier than it starts runs into the next day.</p>
      <div class="km-hours" id="km-hours">${hrs.map(hourRow).join('')}</div>
      <p class="ch-quiet" data-nohours${hrs.length ? ' hidden' : ''}>No hours are set, so the agent answers all day</p>
      <div>${btn('Add AI Hours', { act: 'addh', icon: 'plus', kind: 'ghost' })}</div>
      ${seg(['outside', 'Outside AI hours'], [['draft', 'Writes drafts'], ['silent', 'Stays silent']], s.hours?.outside === 'silent' ? 'silent' : 'draft', s.hours?.ai?.length ? 'With drafts a person approves each reply. Silent means people answer in Kirimdev.' : 'It counts once AI hours are set')}
      ${isNew ? '' : note(esc(nowText(l) ? `Now: ${nowText(l)[0].toLowerCase()}${nowText(l).slice(1)}` : l.mode === 'live' ? 'Now: the agent answers all day' : `The line is in ${l.mode === 'draft' ? 'Draft' : 'Test'} now, so AI hours count once it is Live`), 'pulse', 'grey')}`);
    const HAND = card('Handoffs and language', `<div class="km-2">${orField('group', 'Handoff group', team.chatId ?? '', '-1001234567890')}${orField('topic', 'Topic', team.topics?.questions ?? '', '3', LISTS.topic(team.chatId ?? ''))}</div>
      <div class="field"><span id="lb-lang">Reply language</span><button type="button" class="input ab-sel" data-lang data-v="${esc(lang)}" aria-haspopup="listbox" aria-labelledby="lb-lang"><span>${esc(langName(lang))}</span>${icon('down', 'chev')}</button></div>`);
    const waits = `${field({ name: 'pauseMin', label: 'Quiet time after a team reply, in minutes', value: s.pauseMin ?? l?.pauseMin ?? 15, attrs: 'inputmode="numeric"' })}
      <div class="km-2">${field({ name: 'quietSec', label: 'Wait for the customer to finish, in seconds', value: s.quietSec ?? 90, attrs: 'inputmode="numeric"' })}${field({ name: 'maxWaitSec', label: 'Longest wait, in seconds', value: s.maxWaitSec ?? 180, attrs: 'inputmode="numeric"' })}</div>
      <div class="km-sw"><span class="two"><span>Check each reply before it is sent</span><small>A second look by the agent's own model</small></span>${toggle(s.review !== 'off', 'data-ksw="review"', 'Check each reply before it is sent')}</div>
      <div class="km-2">${field({ name: 'resetWords', label: 'Reset word', value: (s.resetWords || ['reset']).join(', ') })}${field({ name: 'resetText', label: 'Reset reply', value: s.resetText || '', placeholder: 'Start again as a new customer' })}</div>`;
    const payTyped = !!s.payment?.helper?.path && !LISTS.pay().some(o => o[0] === s.payment.helper.path);
    const pay = `<div class="km-2">${orField('pay', 'Payment helper', s.payment?.helper?.path ?? '', '.tools/qris')}${orField('card', 'Payment helper for card', s.payment?.card ?? '', '.tools/card')}</div>
      <div data-paystyle${payTyped ? '' : ' hidden'}>${seg(['payStyle', 'What the payment helper does'], [['picture', 'Makes a QR picture'], ['send', 'Sends it itself']], s.payment?.helper?.style === 'send' ? 'send' : 'picture')}</div>
      <div class="km-2 km-3">${field({ name: 'currency', label: 'Currency', value: s.payment?.currency ?? 'Rp' })}${field({ name: 'min', label: 'Lowest amount', value: s.payment?.min ?? '', attrs: 'inputmode="numeric"' })}${field({ name: 'max', label: 'Highest amount', value: s.payment?.max ?? '', attrs: 'inputmode="numeric"' })}</div>
      <div class="km-2">${field({ name: 'cardMax', label: 'Highest card amount', value: s.payment?.cardMax ?? '', placeholder: String(cfg.cardMax || ''), attrs: 'inputmode="numeric"' })}${field({ name: 'vaMax', label: 'Highest virtual account amount', value: s.payment?.vaMax ?? '', attrs: 'inputmode="numeric"' })}</div>
      <p class="ch-quiet">Automatic uses the payment helper in the agent's folder. A card link or a virtual account is one payment for the whole total.</p>`;
    const orders = `<div class="km-2">${field({ name: 'ordersChat', label: 'Paid orders group id', value: s.orders?.chatId ?? '', placeholder: '-1001234567890' })}${field({ name: 'ordersTopic', label: 'Orders topic', value: s.orders?.threadId ?? '' })}</div>
      ${field({ name: 'forward', label: 'Also post paid orders to', value: (s.forwardPaidTo || []).map(x => x.chatId + (x.threadId ? ':' + x.threadId : '') + (x.test ? ' test' : '')).join(', '), placeholder: '-1001234567890:12', hint: 'Group id:topic, with a comma between them, 5 at most. Write test after one to send it Test orders too.' })}
      ${field({ name: 'repeat', label: 'Returning customers sheet', value: s.repeatLookup?.sheetId ?? '', placeholder: 'Google Sheets link or id', hint: 'The sales recap. A number in it tells the agent the customer bought before.' })}
      <div data-tabf${s.repeatLookup?.sheetId ? '' : ' hidden'}>${field({ name: 'repeatTab', label: 'Tab in that sheet', value: s.repeatLookup?.tab ?? '', placeholder: 'The tab with the sales' })}</div>
      <div class="field"><span>Labels the agent may set</span><div class="km-chips" id="km-labels">${(s.labels?.allowed || (Array.isArray(s.labels) ? s.labels : [])).map(chip).join('')}</div></div>
      <div>${btn('Add a Label', { act: 'addl', icon: 'plus', kind: 'ghost' })}</div>`;
    const open = [...el.querySelectorAll('.km-folds > details[open]')].map(x => x.id);
    const f = (id, t2, sub, body) => fold(t2, sub, `<div class="card-body">${body}</div>`, { id, open: open.includes(id) });
    el.innerHTML = head(esc(isNew ? `Connect ${name}` : `${name} settings`), isNew ? 'It starts in Test, so only its testers get answers' : 'Changes apply to the next message', isNew ? 'Pick who answers it. It starts in Test, so only its testers get answers.' : `${A.agentName(agent)} answers ${name}. Changes apply to the next message. Switches and choices save at once.`)
      + (A.phone() ? `<div class="km-set">${WHO}${HRS}${HAND}<section class="card km-folds">${f('km-f1', 'Waits and checks', 'Quiet times, the check before sending and the reset word', waits)}${f('km-f2', 'Payments', 'Payment helpers, currency, the lowest and the highest amounts', pay)}${f('km-f3', 'Orders and customers', 'Paid order topics, returning customers and labels', orders)}</section>${isNew ? `<div class="km-foot">${acts}</div>` : ''}</div>`
        : `<div class="km-set"><div class="km-col">${WHO}${HRS}</div><div class="km-col">${HAND}${card('Waits and checks', waits)}${card('Payments', pay)}${card('Orders and customers', orders)}</div></div>`);
    if (isNew) wireSelects(A, el, { agent: agentList }, (k, a) => { if (a === '+new') A.go(A.href('agents', 'profiles', 'new')); });
    was = Object.fromEntries(G.map(([k, , , now]) => [k, now()]));
  };
  draw();

  const post = body => A.ui('/kirimdev/line', { body: { agent, phoneNumberId: l.phoneNumberId, ...body } });
  const changed = () => G.filter(([k, , , now]) => now() !== was[k]);
  const sb = isNew ? null : saveBar(el, { save: async b => {
    const ch = changed(); if (ch.some(([k]) => k === 'hours') && badHours()) return false;
    const ok = await A.act(b, async () => {
      // an emptied handoff group is taken away on its own: the line's settings only take a group with an id
      if (ch.some(([k]) => k === 'team') && !v('group')) await A.ui('/team-group', { body: { agent, chatId: '', topics: { questions: v('topic') } } });
      await post(Object.assign({}, ...ch.map(g => g[4]())));
      return true;
    }, 'Saved');
    if (!ok || !r.alive()) return ok;
    // show what was really saved: the server cleans numbers, words and links
    const got = await Promise.all([load(A, true), A.ui('/kirimdev/setup', { q: { agent } })]).catch(() => null);
    const nl = got && (got[0].lines || []).find(x => x.agent === agent);
    if (nl && r.alive()) { l = nl; cfg = got[1]; draw(); } else was = Object.fromEntries(G.map(([k, , , now]) => [k, now()]));
    return true;
  }, discard: () => draw() });
  const mark = () => { if (!sb) return; const c = changed(); sb.set(c.length, c.length > 2 ? `${Count(c.length, 'change')} are not saved yet` : `The ${c.map(g => g[1]).join(' and the ')} ${c.length === 1 ? c[0][2] : 'are'} not saved yet`); };
  el.oninput = () => { const tf = el.querySelector('[data-tabf]'); if (tf) tf.hidden = !v('repeat'); mark(); };
  // a switch, a choice or a label saves by itself; the picture changes only once the server took it
  const once = (b, body, ok, done) => A.act(b, () => post(body), ok).then(x => { if (x !== undefined) done(); });
  const saveLabels = (b, list, ok, done) => (isNew ? done() : once(b, { labels: list }, ok, () => { s.labels = list; done(); }));
  const labelsNow = () => [...el.querySelectorAll('#km-labels .km-chip')].map(c => c.dataset.l);

  el.onclick = async e => {
    const sg = e.target.closest('[data-kseg] [data-v]');
    if (sg) {
      const k = sg.parentElement.dataset.kseg, pick = () => { sg.parentElement.querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-selected', x === sg)); mark(); };
      if (sg.getAttribute('aria-selected') === 'true') return;
      if (isNew || k === 'payStyle' || k === 'outside' && !s.hours?.ai?.length) return pick();
      return once(sg, { hours: { ai: s.hours.ai, outside: sg.dataset.v } }, sg.dataset.v === 'silent' ? 'It stays silent outside its hours' : 'It writes drafts outside its hours', () => { s.hours.outside = sg.dataset.v; pick(); });
    }
    const hr = e.target.closest('.km-hrow');
    if (hr) {
      const d = e.target.closest('[data-day]'), t = e.target.closest('[data-ht]'), all = e.target.closest('[data-h24]');
      if (d) { d.setAttribute('aria-pressed', d.getAttribute('aria-pressed') !== 'true'); return mark(); }
      if (all) {
        const on = all.getAttribute('aria-pressed') !== 'true', w = { from: hr.dataset.from, to: hr.dataset.to, all: on }; all.setAttribute('aria-pressed', on);
        hr.querySelectorAll('[data-ht]').forEach(x => { x.outerHTML = timeBtn(x.dataset.ht, w); }); return mark();
      }
      if (t) { const k = t.dataset.ht; return pickTime(A, t, hr.dataset[k], x => { hr.dataset[k] = x; t.querySelector('span').textContent = x; mark(); }, HOURS); }
      if (e.target.closest('[data-rmh]')) { hr.remove(); noHours(); return mark(); }
    }
    const or = e.target.closest('[data-or]');
    if (or) { const k = or.dataset.or, inp = or.nextElementSibling; return A.popover(or, [...LISTS[k]().map(([x, t, n]) => ({ label: t, note: n, on: inp.hidden && String(x) === inp.value, run: () => setOr(k, String(x)) })), '-', { label: OTHER[k], on: !inp.hidden, run: () => setOr(k, '', true) }], { role: 'listbox', alignLeft: true, title: or.parentElement.querySelector('span').textContent }); }
    const lg = e.target.closest('[data-lang]');
    if (lg) {
      const cur = lg.dataset.v, set = x => { const ok = () => { s.language = x; lg.dataset.v = x; lg.querySelector('span').textContent = langName(x); }; if (x === cur) return; if (isNew) ok(); else once(lg, { language: x }, `It answers in ${x || 'the customer\'s own language'}`, ok); };
      return A.popover(lg, [...LANGS, ...(LANGS.some(o => o[0] === cur) ? [] : [[cur, cur]])].map(([x, t]) => ({ label: t, on: x === cur, run: () => set(x) })).concat('-', { label: 'Another language', run: async () => { const x = await A.prompt({ title: 'Reply language', label: 'Language, such as Malay', yes: 'Use It' }); if (x) set(x); } }), { role: 'listbox', alignLeft: true, title: 'Reply language' });
    }
    const s2 = e.target.closest('[data-ksw]');
    if (s2) { const on = s2.getAttribute('aria-checked') !== 'true', flip = () => { s2.setAttribute('aria-checked', on); s.review = on ? 'on' : 'off'; }; return isNew ? flip() : once(s2, { review: on ? 'on' : 'off' }, on ? 'Each reply is checked before it is sent' : 'Replies go out without the second look', flip); }
    if (e.target.closest('[data-rmt]')) { e.target.closest('.km-tester').remove(); return mark(); }
    const lc = e.target.closest('.km-chip button'); if (lc) { const c = lc.parentElement; return saveLabels(lc, labelsNow().filter(x => x !== c.dataset.l), `The agent no longer sets ${c.dataset.l}`, () => c.remove()); }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'addt') { el.querySelector('#km-testers').insertAdjacentHTML('beforeend', testerRow({})); el.querySelector('#km-testers .km-tester:last-child input').focus(); }
    if (b.dataset.act === 'addh') { el.querySelector('#km-hours').insertAdjacentHTML('beforeend', hourRow({ days: ALL, from: '22:00', to: '07:00' })); noHours(); mark(); el.querySelector('#km-hours .km-hrow:last-child [data-ht]').focus(); }
    if (b.dataset.act === 'addl') {
      const now = labelsNow(), left = (cfg.labels || []).filter(x => !now.includes(x)), intr = left.filter(x => /^I-/.test(x)), stage = left.filter(x => !/^I-/.test(x));
      const add = list => saveLabels(b, [...now, ...list], list.length > 1 ? `The agent may set ${list.length} more labels` : `The agent may set ${list[0]}`, () => el.querySelector('#km-labels').insertAdjacentHTML('beforeend', list.map(chip).join('')));
      const type = async () => { const x = (await A.prompt({ title: 'Add a label', label: 'Label, as it is in Kirimdev', yes: 'Add' }) || '').trim(); if (x && !now.includes(x)) add([x]); };
      if (!cfg.labels?.length) return type();
      if (!left.length) return A.toast('The agent may set every label already');
      const it = x => ({ label: x, run: () => add([x]) });
      A.popover(b, [...(intr.length > 1 ? [{ label: 'Every interest label (I-)', note: String(intr.length), run: () => add(intr) }, '-'] : []), ...(stage.length ? [{ head: 'Stage' }, ...stage.map(it)] : []), ...(intr.length ? [{ head: 'Interest' }, ...intr.map(it)] : [])], { alignLeft: true, search: left.length > 8 ? 'Find a label' : false, title: 'Add a label' });
    }
  };
  const go = isNew && (el.querySelector('.km-foot [data-act="save"]') || be?.querySelector?.('[data-act="save"]'));
  if (go) go.onclick = async () => {
    const ag = selVal(el, 'agent');
    if (!ag) return A.toast('Pick the agent that answers this number', 'neg');
    if (badHours()) return;
    const body = Object.assign({ agent: ag, phoneNumberId: pid, language: el.querySelector('[data-lang]').dataset.v, review: s.review === 'off' ? 'off' : 'on', labels: labelsNow() }, ...G.map(g => g[4]()));
    if (await A.act(go, () => A.ui('/kirimdev/line', { body }), 'Connected. It starts in Test.') !== undefined) A.go(back);
  };
}

// ---------------------------------------------------------------- approvals, prices and held chats
async function prices(A, r, el, agent) {
  const back = A.href('channels', 'kirimdev');
  A.crumb('Approvals and prices');
  el.innerHTML = skHead() + `<div class="km-price"><div class="card">${skLines(8)}</div><div class="card">${skLines(4)}</div></div>`;
  let s, d;
  try { [s, d] = await Promise.all([A.ui('/kirimdev/settings', { q: { agent } }), load(A)]); } catch (e) { if (r.alive()) el.innerHTML = A.fail('the price list', e); return; }
  if (!r.alive()) return;
  const l = (d.lines || []).find(x => x.agent === agent) || {};
  let P = s.prices || {};
  const COLS = { products: [['id', 'Id'], ['name', 'Product'], ['price', 'Price']], shipping: [['id', 'Id'], ['name', 'Shipping'], ['price', 'Price'], ['freeOver', 'Free over']], discounts: [['code', 'Code'], ['percent', 'Percent off'], ['amount', 'Amount off'], ['until', 'Last day']] };
  const ADD = { products: 'Add a Product', shipping: 'Add Shipping', discounts: 'Add a Promo Code' }, ONE = { products: 'product', shipping: 'shipping choice', discounts: 'promo code' };
  const phone = A.phone(), num = k => (['price', 'percent', 'amount', 'freeOver'].includes(k) ? ' inputmode="numeric"' : k === 'until' ? ' type="date"' : '');
  const inp = ([k, t], x) => `<input class="input" name="${k}" value="${esc(x[k] ?? '')}" placeholder="${esc(k === 'name' && !phone ? 'Name' : t.replace(/ off$/, phone ? ' off' : ''))}" aria-label="${esc(t)}"${num(k)}>`;
  const del = k => `<button class="icbtn" type="button" data-del aria-label="Delete this ${ONE[k]}">${icon('trash')}</button>`;
  // what the page does not show (a code's lowest order, the usual shipping choice) goes back with its row, so a save never drops it
  const keep = (k, x) => `data-row="${k}" data-keep="${esc(JSON.stringify(k === 'discounts' ? { min: x.min, on: x.on } : k === 'shipping' ? { default: x.default } : {}))}"`;
  // on a phone every price is its own small form with its name first; on a computer the same fields stand in a table
  const prow = (k, x) => { const [a, b, ...c] = COLS[k], o = k === 'discounts' ? [a, b, ...c] : [b, a, ...c], f = y => `<label class="field"><span>${esc(y[1])}</span>${inp(y, x)}</label>`; return `<div class="km-pr" ${keep(k, x)}><div class="km-pr-top">${f(o[0])}${del(k)}</div>${o.slice(1).map(f).join('')}</div>`; };
  const tbl = k => (phone ? `<div id="kp-${k}">${(P[k] || []).map(x => prow(k, x)).join('')}</div>` : table([...COLS[k].map(c => ({ l: c[1] })), { l: '', end: true }], (P[k] || []).map(x => ({ a: keep(k, x), c: [...COLS[k].map(c => inp(c, x)), del(k)] })), { id: 'kp-' + k }))
    + `<div class="card-foot">${btn(ADD[k], { kind: 'ghost', icon: 'plus', act: 'add', attrs: `data-k="${k}"` })}</div>`;
  const holds = l.holds || [];
  const ap = s.approvers || { picked: [], others: [] };
  const missing = () => P.leftOut?.missing || [];
  const lowDay = x => when(x).replace('Yesterday', 'yesterday');
  const list = () => card('Products', tbl('products'), { flush: true, right: `<span class="ch-meta">${esc(P.currency || 'Rp')}</span>` })
    + (missing().length ? fold(`${Count(missing().length, 'product')} ${missing().length === 1 ? 'is' : 'are'} not in this list yet`, esc(`${missing().length === 1 ? 'It is' : 'They are'} in ${P.leftOut.file}, the agent's own list`), `<div class="ch-rows">${missing().map((m, i) => line('', esc(m.name), esc(m.text.slice(m.name.length).replace(/^:\s*/, '')), btn('Add', { act: 'take', attrs: `data-i="${i}"` }))).join('')}</div>`, { id: 'kp-miss' }) : '')
    + card('Shipping', tbl('shipping') + '<p class="ch-quiet km-under">With an amount in Free over, this shipping is free from that product total, before discounts</p>', { flush: true })
    + card('Promo codes', tbl('discounts'), { flush: true })
    + card('Card fee', `<div class="km-2">${field({ name: 'cardFee', label: 'Card fee, in percent', value: P.cardFee ?? '', attrs: 'inputmode="decimal"' })}${field({ name: 'currency', label: 'Currency', value: P.currency || 'Rp' })}</div>`);
  const mayApprove = card('Who may approve drafts', ((s.people || []).length ? `<div class="ab-form">${s.people.map(p => `<div class="km-sw"><span class="two"><span>${esc(p.name)}</span><small>${esc(p.team === 'Owner' ? 'Admin' : p.team || '')}</small></span>${toggle(ap.picked.includes(p.name), `data-ap="${esc(p.name)}"`, p.name)}</div>`).join('')}</div>` : '<p class="ch-quiet">Nobody in System, Teams has a Telegram id yet</p>')
      + ((ap.others || []).length ? `<div class="ab-form" data-others>${ap.others.map(o => `<div class="km-sw"><span class="two"><span>${esc(o.who || 'Someone')}</span><small>On no team, Telegram id ending ${esc(String(o.telegramId).slice(-4))}</small></span>${toggle(true, `data-apo="${esc(o.telegramId)}"`, o.who || 'Someone')}</div>`).join('')}</div>` : ''),
    { right: (s.people || []).length ? '<span class="card-note">Saves at once</span>' : '' });
  const held = card('Held chats', holds.length ? `<div class="ch-rows">${holds.map(h => line(`<span class="icbox">${icon('pause')}</span>`, esc(`Chat with ${h.who}`), esc(`Held since ${lowDay(h.since)}, until ${lowDay(h.until)}${h.wrote ? `. The customer wrote ${h.wrote === 1 ? 'once' : `${h.wrote} times`} since.` : ''}`), btn('Release', { act: 'release', attrs: `data-ref="${esc(h.ref || '')}"${h.ref ? '' : ' disabled'}` }))).join('')}</div>` : empty('No chat is held', 'A chat a person takes over after a handoff shows here until it is released', 'check', 'pos'), { flush: true });
  const side = `<div class="stack">${phone ? held + mayApprove : mayApprove + held}</div>`, main2 = `<div class="stack" id="kp-list">${list()}</div>`;
  A.bar('');
  el.innerHTML = head(esc(`Approvals and prices for ${l.business || l.persona || A.agentName(agent)}`), 'The agent charges from this list and never sets a price', 'The price list is what the agent charges from. It never sets a price itself.')
    + `<div class="km-price">${phone ? side + main2 : main2 + side}</div>`;
  const box = el.querySelector('#kp-list'), val = k => box.querySelector(`[name="${k}"]`).value.trim();
  const vals = x => Object.fromEntries([...x.querySelectorAll('input')].map(i => [i.name, i.value.trim()]));
  const rows = k => [...box.querySelectorAll(`[data-row="${k}"]`)].filter(x => Object.values(vals(x)).some(Boolean)).map(x => ({ ...JSON.parse(x.dataset.keep), ...vals(x) }));
  const body = () => ({ currency: val('currency'), products: rows('products'), shipping: rows('shipping'), discounts: rows('discounts'), cardFee: val('cardFee') });
  let was = JSON.stringify(body());
  const redraw = () => { box.innerHTML = list(); was = JSON.stringify(body()); };
  const sb = saveBar(el, { yes: 'Save Price List', discard: redraw, save: async b => {
    const j = await A.act(b, () => A.ui('/kirimdev/prices', { method: 'PUT', body: { agent, ...body() } }), 'Price list saved');
    if (j === undefined) return false;
    if (j?.prices) P = j.prices; if (r.alive() && j?.prices) redraw(); else was = JSON.stringify(body());
    return true;
  } });
  // the bar names the new row when that is all there is; an empty new row counts too, so it can be discarded
  const mark = () => {
    const now = JSON.stringify(body()), fresh = [...box.querySelectorAll('[data-new]')], old = JSON.parse(was), cur = body();
    fresh.forEach(x => { const k = x.dataset.row, f = vals(x), i = cur[k].findIndex(y => COLS[k].every(([n]) => (y[n] || '') === f[n])); if (i > -1) cur[k].splice(i, 1); });
    const only = fresh.length && JSON.stringify(cur) === JSON.stringify(old);
    sb.set(now !== was || fresh.length, only && fresh.length === 1 ? `The new ${ONE[fresh[0].dataset.row]} is not saved yet` : 'The price list is not saved yet');
  };
  box.oninput = mark;
  el.onclick = async e => {
    if (e.target.closest('[data-del]')) { e.target.closest('[data-row]').remove(); return mark(); }
    const sw = e.target.closest('[data-ap]');
    if (sw) { // each switch saves by itself, with the others as they stand; one at a time, so two quick ones never cross
      const all = [...el.querySelectorAll('[data-ap]')], on = sw.getAttribute('aria-checked') !== 'true', who = sw.dataset.ap;
      if (all.some(x => x.dataset.busy)) return;
      sw.dataset.busy = '1';
      const people = all.filter(x => (x === sw ? on : x.getAttribute('aria-checked') === 'true')).map(x => x.dataset.ap);
      const j = await A.act(sw, () => A.ui('/kirimdev/approvers', { method: 'PUT', body: { agent, people, dropOthers: false } }), on ? `${who} may approve drafts` : `${who} may no longer approve drafts`);
      delete sw.dataset.busy;
      if (j !== undefined) { const got = j?.approvers?.picked; all.forEach(x => x.setAttribute('aria-checked', got ? got.includes(x.dataset.ap) : people.includes(x.dataset.ap))); }
      return;
    }
    const so = e.target.closest('[data-apo]');
    if (so) {
      const o = ap.others.find(x => String(x.telegramId) === so.dataset.apo), who = o?.who || 'This person'; if (so.dataset.busy) return;
      if (!await A.confirm({ title: `Take ${who} off the list?`, body: `${who} is on no team, so to add them again you first add them in System, Teams`, yes: 'Take Off' })) return;
      so.dataset.busy = '1';
      const people = [...el.querySelectorAll('[data-ap][aria-checked="true"]')].map(x => x.dataset.ap);
      const j = await A.act(so, () => A.ui('/kirimdev/approvers', { method: 'PUT', body: { agent, people, dropOthers: [so.dataset.apo] } }), `${who} may no longer approve drafts`);
      delete so.dataset.busy; if (j !== undefined) so.closest('.km-sw').remove(); return;
    }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'take') {
      const m = missing()[+b.dataset.i], at = box.querySelector(phone ? '#kp-products' : '#kp-products tbody'), x = { id: m.id, name: m.name, price: m.price }; if (!at) return;
      at.insertAdjacentHTML('beforeend', phone ? prow('products', x) : `<tr ${keep('products', x)}>${COLS.products.map(c => `<td>${inp(c, x)}</td>`).join('')}<td class="end">${del('products')}</td></tr>`);
      at.lastElementChild.dataset.new = '1'; b.closest('.ab-line').remove(); return mark();
    }
    if (b.dataset.act === 'add') {
      const k = b.dataset.k, at = box.querySelector(phone ? `#kp-${k}` : `#kp-${k} tbody`); if (!at) return;
      at.insertAdjacentHTML('beforeend', phone ? prow(k, {}) : `<tr ${keep(k, {})}>${COLS[k].map(c => `<td>${inp(c, {})}</td>`).join('')}<td class="end">${del(k)}</td></tr>`);
      at.lastElementChild.dataset.new = '1'; at.lastElementChild.querySelector('input').focus(); mark();
    }
    if (b.dataset.act === 'release' && await A.confirm({ title: 'Release this chat?', body: 'The agent answers this customer again from their next message', yes: 'Release', danger: false })
      && await A.act(b, () => A.ui('/kirimdev/release', { body: { agent, ref: b.dataset.ref } }), 'Released') !== undefined) { if (sb.on) b.closest('.ab-line').remove(); else prices(A, r, el, agent); }
  };
}
