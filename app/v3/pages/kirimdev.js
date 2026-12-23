// Channels › Kirimdev (boards apps10_aqeelos_channels_kirimdev, _kirimline, _kirimprice). Kirimdev is the team's WhatsApp
// CRM: one API key, then one line per WhatsApp number an agent answers, each in Test, Draft or Live. Admins only.
// Addresses: #/channels/kirimdev, .../line/<agent> (line settings), .../prices/<agent> (approvals, prices, held chats).
// Data (old front end kirimdev-page.js, kirimdev-settings-page.js): GET /ui/kirimdev ({lines, account, keySaved, numbers,
// reach}), /ui/kirimdev/setup?agent=, /ui/kirimdev/settings?agent= (approvers, price list), /ui/team-group?agent=.
// Changes: POST /ui/kirimdev/check|key|mode|connect|disconnect|renew|test|draft|release|line, PUT /ui/kirimdev/approvers
// and /ui/kirimdev/prices, POST /ui/team-group.
// The new version (23 Dec 2026): what is broken stands first with its repair, then the drafts, the lines and the key. In the line
// settings a switch or a choice saves at once and typed text waits in one bar; only what was changed is sent, so a tester's saved
// number, a second AI hours window or a promo code's end date is never lost by saving something else.
import { icon } from '../icons.js';
import { esc, when, plural, wordsLow, listWords, alone } from '../fmt.js';
import { head, card, btn, tag, empty, note, skHead, skLines, field, toggle, table, saveBar, fold } from '../ui.js';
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
const hoursText = h => !h?.ai?.length ? 'All day' : h.ai.map(w => `${w.days.length === 7 ? 'Every day' : DAYS.filter(([v]) => w.days.includes(v)).map(([, n]) => n).join(', ')} ${w.from} to ${w.to}`).join(', ');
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
      ['AI hours', esc(hoursText(s.hours))],
      ['Handoffs', esc(l.handoffsWaiting ? `${plural(l.handoffsWaiting, 'handoff')} waiting` : 'To the team group')],
      ['Paused chats', l.paused?.length ? `<span>${esc(plural(l.paused.length, 'chat'))}</span>${btn('See Chats', { act: 'paused', attrs: `data-a="${esc(l.agent)}"` })}` : 'None'],
      ['Testers', `<span>${esc((l.testers || []).join(', ') || 'None')}</span>${(l.testers || []).length ? btn('Send Test', { act: 'test', attrs: `data-a="${esc(l.agent)}"` }) : ''}`]];
    const hookBtn = !l.connected && !l.gone && !hookBad(l) && d.reach?.ok !== false ? btn('Connect Webhook', { act: 'hook', icon: 'link', attrs: `data-a="${esc(l.agent)}"` }) : '';
    return `<section class="card km-line" data-line="${esc(l.agent)}"><div class="card-head">${A.av(l.agent, 32)}<span class="two"><h3>${esc(alone(l.business || l.persona))}</h3><small>${esc([phone, `answered by ${A.agentName(l.agent)}`].filter(Boolean).join(', '))}</small></span>
      <button class="icbtn" type="button" data-menu="${esc(l.agent)}" aria-label="More for ${esc(l.persona || l.agent)}" aria-haspopup="menu">${icon('more')}</button></div>
      <div class="card-body"><div class="km-mode"><div class="seg" role="tablist" aria-label="Mode of ${esc(l.business || l.persona || l.agent)}">${MODES.map(([v, t]) => `<button type="button" role="tab" data-mode="${v}" data-a="${esc(l.agent)}" aria-selected="${l.mode === v}">${t}</button>`).join('')}</div></div>
      <div class="km-facts">${facts.map(([k, v]) => `<div class="km-fact"><span>${k}</span><span>${v}</span></div>`).join('')}</div>
      ${h.webhook?.state === 'unknown' && h.webhook.text ? note(esc(alone(h.webhook.text)), 'warn', 'cau') : ''}
      </div><div class="card-foot"><div class="km-acts">${hookBtn}${btn('Pick a Group', { act: 'group', attrs: `data-a="${esc(l.agent)}"` })}</div></div></section>`;
  };
  const draftCard = drafts.length ? card('Drafts waiting for a person', `<div class="ch-rows">${drafts.map(x => line(A.av(x.agent, 28), esc(`${x.name || x.who} wrote to ${A.agentName(x.agent)}, ${when(x.at)}`), `<span class="km-draft"><p>${esc(x.text)}</p></span>${x.canSend ? '' : '<small>The customer last wrote over 24 hours ago, so WhatsApp no longer allows a reply</small>'}`,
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
        { label: 'Send a test message', icon: 'send', disabled: !(l.testers || []).length, run: () => A.act(null, () => A.ui('/kirimdev/test', { body: { agent: ag, tester: 0 } }), 'Test message sent') },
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
  const v = await A.form({ title: `Team group for ${A.agentName(agent)}`, sub: 'Handoffs go to the Questions topic of this Telegram group. The agent\'s bot must be in it.', fields: [
    { name: 'name', label: 'Group name', value: g.name || '' },
    { name: 'chatId', label: 'Group id', value: g.chatId ?? '', placeholder: '-1001234567890' },
    { name: 'questions', label: 'Questions topic', value: g.topics?.questions ?? '', placeholder: 'The main chat' }] });
  if (v && await A.act(null, () => A.ui('/team-group', { body: { agent, name: v.name, chatId: v.chatId, topics: { questions: v.questions } } }), 'Team group saved') !== undefined) done();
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
  const name = isNew ? (num.name || num.phone) : (l.business || l.persona);
  A.crumb(isNew ? 'Connect a number' : `${name} settings`);
  const be = isNew ? bar(A, { buttons: btn('Cancel', { href: back }) + btn('Connect', { kind: 'dark', act: 'save', attrs: 'data-main' }) }) : A.bar('');
  const v = k => el.querySelector(`[name="${k}"]`)?.value.trim() ?? '';
  const segVal = k => el.querySelector(`[data-kseg="${k}"] [aria-selected="true"]`)?.dataset.v ?? '';
  const readTesters = () => [...el.querySelectorAll('.km-tester')].map(t => ({ who: t.querySelector('[name="tw"]').value.trim(), phone: t.querySelector('[name="tp"]').value.trim() })).filter(t => t.who || t.phone);
  let s, team, was;
  // what is typed on this page, in groups that are saved together: [name, words for the bar, is or are, what is typed now, what is sent]
  const G = [
    ['persona', 'name customers see', 'is', () => v('persona'), () => ({ persona: v('persona') })],
    ['business', 'business name', 'is', () => v('business'), () => ({ business: v('business') })],
    ['testers', 'testers', 'are', () => JSON.stringify(readTesters()), () => ({ testers: readTesters() })],
    ['hours', 'AI hours', 'are', () => [v('from'), v('to'), v('from') && !s.hours?.ai?.length ? segVal('outside') : ''].join('|'), () => ({ hours: hoursNow(segVal('outside')) })],
    ['team', 'handoff group', 'is', () => v('group') + '|' + v('topic'), () => (v('group') ? { team: { chatId: v('group'), questions: v('topic') } } : {})],
    ['pauseMin', 'quiet time', 'is', () => v('pauseMin'), () => ({ pauseMin: v('pauseMin') })],
    ['waits', 'waits', 'are', () => v('quietSec') + '|' + v('maxWaitSec'), () => ({ quietSec: v('quietSec'), maxWaitSec: v('maxWaitSec') })],
    ['resetWords', 'reset word', 'is', () => v('resetWords'), () => ({ resetWords: v('resetWords') })],
    ['resetText', 'reset reply', 'is', () => v('resetText'), () => ({ resetText: v('resetText') })],
    ['payment', 'payment amounts', 'are', () => ['currency', 'min', 'max', 'cardMax'].map(v).join('|'), () => ({ payment: { ...(s.payment?.helper ? { helper: s.payment.helper } : {}), ...(s.payment?.card ? { card: s.payment.card } : {}), currency: v('currency'), min: v('min'), max: v('max'), cardMax: v('cardMax') } })],
    ['orders', 'paid orders group', 'is', () => v('ordersChat') + '|' + v('ordersTopic'), () => ({ orders: { chatId: v('ordersChat'), threadId: v('ordersTopic') } })],
    ['repeat', 'returning customers sheet', 'is', () => v('repeat') + '|' + (v('repeat') ? v('repeatTab') : ''), () => (v('repeat') || s.repeatLookup ? { repeatLookup: { ...(s.repeatLookup || {}), sheetId: v('repeat'), tab: v('repeat') ? v('repeatTab') : '' } } : {})]];
  // the page edits the first AI hours window; its days and any other window stay as they are
  const hoursNow = outside => { const [w0, ...rest] = s.hours?.ai || []; return { ai: [...(v('from') && v('to') ? [{ days: w0?.days || [0, 1, 2, 3, 4, 5, 6], from: v('from'), to: v('to') }] : []), ...rest], outside }; };
  const halfHours = () => !!v('from') !== !!v('to') && (A.toast('Give both AI hours, or empty both for all day', 'neg'), true);
  const testerRow = t => `<div class="km-tester"><input class="input" name="tw" value="${esc(t.who || '')}" placeholder="Name" aria-label="Tester name"><input class="input" name="tp" value="${esc(t.phone || '')}" placeholder="${t.chat ? 'Known by their chat' : '6281234567890'}" inputmode="numeric" aria-label="Tester number"><button class="icbtn" type="button" data-rmt aria-label="Remove tester">${icon('x')}</button></div>`;
  const chip = x => `<span class="km-chip" data-l="${esc(x)}">${esc(x)}<button type="button" aria-label="Remove ${esc(x)}">${icon('x')}</button></span>`;
  const LANGS = [['', 'Customer\'s own'], ['Indonesian', 'Indonesian'], ['English', 'English']];
  const seg = (nm, items, on, hint = '') => `<div class="field"><span>${esc(nm[1])}</span><div class="seg" role="tablist" aria-label="${esc(nm[1])}" data-kseg="${nm[0]}">${items.map(([x, tx]) => `<button type="button" role="tab" data-v="${esc(x)}" aria-selected="${x === on}">${esc(tx)}</button>`).join('')}</div>${hint ? `<small class="field-msg">${esc(hint)}</small>` : ''}</div>`;

  const draw = () => {
    s = l?.settings || {}; team = cfg.team || {};
    const w0 = s.hours?.ai?.[0] || { days: [0, 1, 2, 3, 4, 5, 6], from: '', to: '' }, more = (s.hours?.ai?.length || 1) - 1;
    // the saved testers with their numbers; the line itself only knows their names
    const testers = (s.testers || l?.testers || []).map(x => (typeof x === 'string' ? { who: x, phone: '' } : x));
    const lang = s.language || '', langs = LANGS.some(x => x[0] === lang) ? LANGS : [...LANGS, [lang, lang]];
    const hoursNote = [w0.from && w0.days.length < 7 ? `These hours count on ${listWords(DAYS.filter(([d]) => w0.days.includes(d)).map(([, n]) => n))}.` : '', more ? `${Count(more, 'more window')} ${more === 1 ? 'stays as it is' : 'stay as they are'}: ${hoursText({ ai: s.hours.ai.slice(1) })}.` : ''].filter(Boolean).join(' ');
    const WHO = card('Who answers', `${isNew ? pickField({ name: 'agent', label: 'Agent', value: freeAgents[0] || '', options: freeAgents.length ? freeAgents.map(a => [a, A.agentName(a)]) : [['', 'Every agent answers a line already']] }) : `<div class="field"><span>Agent</span><span class="who">${A.av(agent, 24)}<span>${esc(A.agentName(agent))}</span></span></div>`}
      <div class="km-2">${field({ name: 'persona', label: 'Name customers see', value: s.persona || l?.persona || '', placeholder: 'The name in its replies' })}${field({ name: 'business', label: 'Business', value: s.business ?? l?.business ?? num?.name ?? '', placeholder: 'The shop or company' })}</div>
      <div class="field"><span>Testers</span><div class="ab-form" id="km-testers">${testers.map(testerRow).join('')}</div><small class="field-msg">In Test the agent answers only these numbers. Country code first.</small></div>
      <div>${btn('Add a Tester', { act: 'addt', icon: 'plus', kind: 'ghost' })}</div>`);
    const HRS = card('Hours and handoffs', `<div class="km-2">${field({ name: 'from', label: 'AI hours from', value: w0.from, placeholder: '22:00' })}${field({ name: 'to', label: 'To', value: w0.to, placeholder: '07:00' })}</div>${hoursNote ? `<p class="ch-quiet">${esc(hoursNote)}</p>` : ''}
      ${seg(['outside', 'Outside AI hours'], [['draft', 'Writes drafts'], ['silent', 'Stays silent']], s.hours?.outside === 'silent' ? 'silent' : 'draft', s.hours?.ai?.length ? '' : 'It counts once the AI hours are set. Without hours the agent answers all day.')}
      <div class="km-2">${field({ name: 'group', label: 'Handoff group id', value: team.chatId ?? '', placeholder: '-1001234567890' })}${field({ name: 'topic', label: 'Topic', value: team.topics?.questions ?? '', placeholder: 'The main chat' })}</div>
      ${seg(['lang', 'Reply language'], langs, lang)}`);
    const waits = `${field({ name: 'pauseMin', label: 'Quiet time after a team reply, in minutes', value: s.pauseMin ?? l?.pauseMin ?? 15, attrs: 'inputmode="numeric"' })}
      <div class="km-2">${field({ name: 'quietSec', label: 'Wait for the customer to finish, in seconds', value: s.quietSec ?? 90, attrs: 'inputmode="numeric"' })}${field({ name: 'maxWaitSec', label: 'Longest wait, in seconds', value: s.maxWaitSec ?? 180, attrs: 'inputmode="numeric"' })}</div>
      <div class="km-sw"><span class="two"><span>Check each reply before it is sent</span><small>A second look by the agent's own model</small></span>${toggle(s.review !== 'off', 'data-ksw="review"', 'Check each reply before it is sent')}</div>
      <div class="km-2">${field({ name: 'resetWords', label: 'Reset word', value: (s.resetWords || ['reset']).join(', ') })}${field({ name: 'resetText', label: 'Reset reply', value: s.resetText || '', placeholder: 'Start again as a new customer' })}</div>`;
    const pay = `<div class="km-2">${field({ name: 'currency', label: 'Currency', value: s.payment?.currency ?? 'Rp' })}${field({ name: 'cardMax', label: 'Highest card amount', value: s.payment?.cardMax ?? '', attrs: 'inputmode="numeric"' })}</div>
      <div class="km-2">${field({ name: 'min', label: 'Lowest amount', value: s.payment?.min ?? '', attrs: 'inputmode="numeric"' })}${field({ name: 'max', label: 'Highest amount', value: s.payment?.max ?? '', attrs: 'inputmode="numeric"' })}</div>
      <p class="ch-quiet">QRIS, virtual account and card links come from the payment helpers in the agent's folder</p>`;
    const orders = `<div class="km-2">${field({ name: 'ordersChat', label: 'Paid orders group id', value: s.orders?.chatId ?? '', placeholder: '-1001234567890' })}${field({ name: 'ordersTopic', label: 'Orders topic', value: s.orders?.threadId ?? '' })}</div>
      ${field({ name: 'repeat', label: 'Returning customers sheet', value: s.repeatLookup?.sheetId ?? '', placeholder: 'Google Sheets link or id', hint: 'The sales recap. A number in it tells the agent the customer bought before.' })}
      <div data-tabf${s.repeatLookup?.sheetId ? '' : ' hidden'}>${field({ name: 'repeatTab', label: 'Tab in that sheet', value: s.repeatLookup?.tab ?? '', placeholder: 'The tab with the sales' })}</div>
      <div class="field"><span>Labels the agent may set</span><div class="km-chips" id="km-labels">${(s.labels?.allowed || (Array.isArray(s.labels) ? s.labels : [])).map(chip).join('')}</div></div>
      <div>${btn('Add a Label', { act: 'addl', icon: 'plus', kind: 'ghost' })}</div>`;
    const open = [...el.querySelectorAll('.km-folds > details[open]')].map(x => x.id);
    const f = (id, t2, sub, body) => fold(t2, sub, `<div class="card-body">${body}</div>`, { id, open: open.includes(id) });
    el.innerHTML = head(esc(isNew ? `Connect ${name}` : `${name} settings`), isNew ? 'It starts in Test, so only its testers get answers' : 'Changes apply to the next message', isNew ? 'Pick who answers it. It starts in Test, so only its testers get answers.' : `${A.agentName(agent)} answers ${name}. Changes apply to the next message. Switches and choices save at once.`)
      + (A.phone() ? `<div class="km-set">${WHO}${HRS}<section class="card km-folds">${f('km-f1', 'Waits and checks', 'Quiet times, the check before sending and the reset word', waits)}${f('km-f2', 'Payments', 'Currency, the lowest and the highest amounts', pay)}${f('km-f3', 'Orders and customers', 'The paid orders group, returning customers and labels', orders)}</section></div>`
        : `<div class="km-set"><div class="km-col">${WHO}${HRS}</div><div class="km-col">${card('Waits and checks', waits)}${card('Payments', pay)}${card('Orders and customers', orders)}</div></div>`);
    if (isNew) wireSelects(A, el, { agent: freeAgents.map(a => [a, A.agentName(a)]) });
    was = Object.fromEntries(G.map(([k, , , now]) => [k, now()]));
  };
  draw();

  const post = body => A.ui('/kirimdev/line', { body: { agent, phoneNumberId: l.phoneNumberId, ...body } });
  const changed = () => G.filter(([k, , , now]) => now() !== was[k]);
  const sb = isNew ? null : saveBar(el, { save: async b => {
    const ch = changed(); if (ch.some(([k]) => k === 'hours') && halfHours()) return false;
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
      if (isNew || k === 'outside' && !s.hours?.ai?.length) return pick();
      if (k === 'lang') return once(sg, { language: sg.dataset.v }, `It answers in ${sg.dataset.v || 'the customer\'s own language'}`, () => { s.language = sg.dataset.v; pick(); });
      return once(sg, { hours: { ai: s.hours.ai, outside: sg.dataset.v } }, sg.dataset.v === 'silent' ? 'It stays silent outside its hours' : 'It writes drafts outside its hours', () => { s.hours.outside = sg.dataset.v; pick(); });
    }
    const s2 = e.target.closest('[data-ksw]');
    if (s2) { const on = s2.getAttribute('aria-checked') !== 'true', flip = () => { s2.setAttribute('aria-checked', on); s.review = on ? 'on' : 'off'; }; return isNew ? flip() : once(s2, { review: on ? 'on' : 'off' }, on ? 'Each reply is checked before it is sent' : 'Replies go out without the second look', flip); }
    if (e.target.closest('[data-rmt]')) { e.target.closest('.km-tester').remove(); return mark(); }
    const lc = e.target.closest('.km-chip button'); if (lc) { const c = lc.parentElement; return saveLabels(lc, labelsNow().filter(x => x !== c.dataset.l), `The agent no longer sets ${c.dataset.l}`, () => c.remove()); }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'addt') { el.querySelector('#km-testers').insertAdjacentHTML('beforeend', testerRow({})); el.querySelector('#km-testers .km-tester:last-child input').focus(); }
    if (b.dataset.act === 'addl') { const x = (await A.prompt({ title: 'Add a label', label: 'Label, as it is in Kirimdev', yes: 'Add' }) || '').trim(); if (x && !labelsNow().includes(x)) saveLabels(b, [...labelsNow(), x], `The agent may set ${x}`, () => el.querySelector('#km-labels').insertAdjacentHTML('beforeend', chip(x))); }
  };
  const go = isNew && be?.querySelector?.('[data-act="save"]');
  if (go) go.onclick = async () => {
    const ag = selVal(el, 'agent');
    if (!ag) return A.toast('Pick the agent that answers this number', 'neg');
    if (halfHours()) return;
    const body = Object.assign({ agent: ag, phoneNumberId: pid, language: segVal('lang'), review: s.review === 'off' ? 'off' : 'on', labels: labelsNow() }, ...G.map(g => g[4]()));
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
  const COLS = { products: [['id', 'Id'], ['name', 'Product'], ['price', 'Price']], shipping: [['id', 'Id'], ['name', 'Shipping'], ['price', 'Price']], discounts: [['code', 'Code'], ['percent', 'Percent off'], ['amount', 'Amount off']] };
  const ADD = { products: 'Add a Product', shipping: 'Add Shipping', discounts: 'Add a Promo Code' }, ONE = { products: 'product', shipping: 'shipping choice', discounts: 'promo code' };
  const phone = A.phone(), num = k => (['price', 'percent', 'amount'].includes(k) ? ' inputmode="numeric"' : '');
  const inp = ([k, t], x) => `<input class="input" name="${k}" value="${esc(x[k] ?? '')}" placeholder="${esc(k === 'name' && !phone ? 'Name' : t.replace(/ off$/, phone ? ' off' : ''))}" aria-label="${esc(t)}"${num(k)}>`;
  const del = k => `<button class="icbtn" type="button" data-del aria-label="Delete this ${ONE[k]}">${icon('trash')}</button>`;
  // what the page does not show (a code's end date, its lowest order, the usual shipping choice) goes back with its row, so a save never drops it
  const keep = (k, x) => `data-row="${k}" data-keep="${esc(JSON.stringify(k === 'discounts' ? { until: x.until, min: x.min, on: x.on } : k === 'shipping' ? { default: x.default } : {}))}"`;
  // on a phone every price is its own small form with its name first; on a computer the same three fields stand in a table
  const prow = (k, x) => { const [a, b, c] = COLS[k], o = k === 'discounts' ? [a, b, c] : [b, a, c], f = y => `<label class="field"><span>${esc(y[1])}</span>${inp(y, x)}</label>`; return `<div class="km-pr" ${keep(k, x)}><div class="km-pr-top">${f(o[0])}${del(k)}</div>${f(o[1])}${f(o[2])}</div>`; };
  const tbl = k => (phone ? `<div id="kp-${k}">${(P[k] || []).map(x => prow(k, x)).join('')}</div>` : table([...COLS[k].map(c => ({ l: c[1] })), { l: '', end: true }], (P[k] || []).map(x => ({ a: keep(k, x), c: [...COLS[k].map(c => inp(c, x)), del(k)] })), { id: 'kp-' + k }))
    + `<div class="card-foot">${btn(ADD[k], { kind: 'ghost', icon: 'plus', act: 'add', attrs: `data-k="${k}"` })}</div>`;
  const holds = l.holds || [];
  const ap = s.approvers || { picked: [], others: [] };
  const lowDay = x => when(x).replace('Yesterday', 'yesterday');
  const list = () => card('Products', tbl('products'), { flush: true, right: `<span class="ch-meta">${esc(P.currency || 'Rp')}</span>` })
    + card('Shipping', tbl('shipping'), { flush: true })
    + card('Promo codes', tbl('discounts'), { flush: true })
    + card('Card fee', `<div class="km-2">${field({ name: 'cardFee', label: 'Card fee, in percent', value: P.cardFee ?? '', attrs: 'inputmode="decimal"' })}${field({ name: 'currency', label: 'Currency', value: P.currency || 'Rp' })}</div>`);
  const mayApprove = card('Who may approve drafts', ((s.people || []).length ? `<div class="ab-form">${s.people.map(p => `<div class="km-sw"><span class="two"><span>${esc(p.name)}</span><small>${esc(p.team === 'Owner' ? 'Admin' : p.team || '')}</small></span>${toggle(ap.picked.includes(p.name), `data-ap="${esc(p.name)}"`, p.name)}</div>`).join('')}</div>` : '<p class="ch-quiet">Nobody in System, Teams has a Telegram id yet</p>')
      + ((ap.others || []).length ? `<p class="ch-quiet">${esc(`${listWords(ap.others.map(o => o.who || o.telegramId))} may approve too, and ${ap.others.length === 1 ? 'is' : 'are'} on no team`)}</p>` : ''),
    { right: (s.people || []).length ? '<span class="card-note">Saves at once</span>' : '' });
  const held = card('Held chats', holds.length ? `<div class="ch-rows">${holds.map(h => line(`<span class="icbox">${icon('pause')}</span>`, esc(`Chat with ${h.who}`), esc(`Held since ${lowDay(h.since)}, until ${lowDay(h.until)}`), btn('Release', { act: 'release', attrs: `data-ref="${esc(h.ref || '')}"${h.ref ? '' : ' disabled'}` }))).join('')}</div>` : empty('No chat is held', 'A chat a person takes over after a handoff shows here until it is released', 'check', 'pos'), { flush: true });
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
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'add') {
      const k = b.dataset.k, at = box.querySelector(phone ? `#kp-${k}` : `#kp-${k} tbody`); if (!at) return;
      at.insertAdjacentHTML('beforeend', phone ? prow(k, {}) : `<tr ${keep(k, {})}>${COLS[k].map(c => `<td>${inp(c, {})}</td>`).join('')}<td class="end">${del(k)}</td></tr>`);
      at.lastElementChild.dataset.new = '1'; at.lastElementChild.querySelector('input').focus(); mark();
    }
    if (b.dataset.act === 'release' && await A.confirm({ title: 'Release this chat?', body: 'The agent answers this customer again from their next message', yes: 'Release', danger: false })
      && await A.act(b, () => A.ui('/kirimdev/release', { body: { agent, ref: b.dataset.ref } }), 'Released') !== undefined) { if (sb.on) b.closest('.ab-line').remove(); else prices(A, r, el, agent); }
  };
}
