// Channels › Kirimdev (boards apps10_aqeelos_channels_kirimdev, _kirimline, _kirimprice). Kirimdev is the team's WhatsApp
// CRM: one API key, then one line per WhatsApp number an agent answers, each in Test, Draft or Live. Admins only.
// Addresses: #/channels/kirimdev, .../line/<agent> (line settings), .../prices/<agent> (approvals, prices, held chats).
// Data (old front end kirimdev-page.js, kirimdev-settings-page.js): GET /ui/kirimdev ({lines, account, keySaved, numbers,
// reach}), /ui/kirimdev/setup?agent=, /ui/kirimdev/settings?agent= (approvers, price list), /ui/team-group?agent=.
// Changes: POST /ui/kirimdev/check|key|mode|connect|disconnect|renew|test|draft|release|line, PUT /ui/kirimdev/approvers
// and /ui/kirimdev/prices, POST /ui/team-group.
import { icon } from '../icons.js';
import { esc, when, plural, wordsLow, listWords } from '../fmt.js';
import { head, card, btn, tag, empty, note, skHead, skLines, field, toggle, table } from '../ui.js';
import { Count, bar, dot } from './lib.js';
import { pickField, wireSelects, selVal, line, drawerOf } from './abilities-kit.js';

const MODES = [['test', 'Test'], ['draft', 'Draft'], ['live', 'Live']];
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const apiTag = h => !h?.api ? tag('Not checked', 'grey') : h.api.ok ? tag('Answers', 'pos') : tag(h.api.why === 'key' ? 'Key refused' : 'Not answering', 'neg');
const hookTag = l => {
  if (l.gone) return tag('Not in Kirimdev', 'neg');
  if (l.delivery === 'poll') return l.pollError ? tag('Look failed', 'cau') : tag('Every 20 s', 'grey');
  const w = l.health?.webhook; if (!w) return tag('Webhook', 'pos');
  return { ok: tag('Webhook', 'pos'), none: tag('Every 20 s', 'grey'), off: tag('Webhook off', 'neg'), late: tag('Not arriving', 'cau'), failing: tag('Webhook failing', 'neg'), unknown: tag('Unknown', 'grey') }[w.state] || tag('Webhook', 'pos');
};
const hoursText = h => !h?.ai?.length ? 'All day' : h.ai.map(w => `${w.days.length === 7 ? 'Every day' : DAYS.filter(([v]) => w.days.includes(v)).map(([, n]) => n).join(', ')} ${w.from} to ${w.to}`).join(', ');
const failing = l => l.gone || ['off', 'failing', 'late'].includes(l.health?.webhook?.state) || (l.health?.api && !l.health.api.ok);

export async function render(A, r, el) {
  await A.css('abilities'); await A.css('channels');
  if (!A.isAdmin()) { el.innerHTML = card(null, empty('Kirimdev is for admins.', 'Ask an admin of this aqeelOS to open it.', 'key', 'cau')); return; }
  if (r.arg[0] === 'line' && r.arg[1]) return lineSettings(A, r, el, r.arg[1]);
  if (r.arg[0] === 'prices' && r.arg[1]) return prices(A, r, el, r.arg[1]);
  return main(A, r, el);
}

async function load(A, fresh) { return A.ui('/kirimdev', { q: fresh ? { fresh: 1 } : null }); }

// ---------------------------------------------------------------- the lines
async function main(A, r, el) {
  const be = bar(A, { buttons: btn('Check Now', { icon: 'refresh', act: 'check' }) });
  el.innerHTML = skHead() + `<div class="card">${skLines(3)}</div><div class="km-lines"><div class="card">${skLines(6)}</div><div class="card">${skLines(6)}</div></div>`;
  let d;
  try { d = await load(A); } catch (e) { if (r.alive()) el.innerHTML = A.fail('Kirimdev', e); return; }
  if (!r.alive()) return;
  const draw = () => paint(A, r, el, d);
  be.querySelector('[data-act="check"]').onclick = async e => { const j = await A.act(e.currentTarget, async () => { await A.ui('/kirimdev/check', { body: {} }); return load(A, true); }, 'Checked.'); if (j) { d = j; draw(); } };
  draw();
}

function paint(A, r, el, d) {
  const lines = d.lines || [], N = d.numbers || { list: [] }, a = d.account;
  const free = (N.list || []).filter(n => !n.agent && !n.gone);
  if (!d.keySaved && !a?.ok) {
    A.bar('');
    el.innerHTML = head('Add the Kirimdev API key.', 'Kirimdev is the team’s WhatsApp CRM. With its API key, the numbers in your Kirimdev account show here and an agent can answer them.')
      + card(null, empty('No key is saved yet.', 'In Kirimdev, open Settings, then API keys, and make one for aqeelOS.', 'key', 'blue', btn('Add Key', { kind: 'dark', act: 'key', icon: 'key' })));
    wire(A, r, el, d); return;
  }
  const bad = lines.filter(failing);
  const title = lines.length ? `${Count(lines.length, 'Kirimdev line')} ${lines.length === 1 ? 'answers' : 'answer'} customers${bad.length ? `, and ${wordsLow(bad.length)} ${bad.length === 1 ? 'needs' : 'need'} you` : ''}.` : 'No Kirimdev line answers customers yet.';
  const keyTag = !a ? tag('Not checked', 'grey') : a.ok ? tag('Key works', 'pos') : tag(a.why === 'key' ? 'Key refused' : a.why === 'nokey' ? 'No key' : 'Not answering', 'neg');
  const who = a?.ok ? [a.org, a.label ? `key ${a.label}` : '', a.last4 ? `ending ${a.last4}` : ''].filter(Boolean).join(', ') : a?.text || 'Saved. The first check runs within a minute.';
  const keyCard = card('Kirimdev API.', `<div class="ch-rows">${line(`<span class="icbox" data-tone="blue">${icon('key')}</span>`, 'Key.', esc(dot(who)) + (a?.at ? ` <span class="ch-meta">Checked ${esc(when(a.at))}.</span>` : ''), btn('Change Key', { act: 'key' }))}
    ${line(`<span class="icbox">${icon('phone')}</span>`, 'Numbers.', esc(N.ok ? `${plural((N.list || []).length, 'number')} in Kirimdev, ${free.length ? `${wordsLow(free.length)} with no agent` : 'all answered'}.` : dot(N.why === 'nokey' ? 'Add the key and the numbers show here' : 'Could not read the numbers: ' + (N.text || 'no answer'))), '')}
    ${free.map(n => line(`<span class="icbox">${icon('phone')}</span>`, esc(dot(n.name || n.phone || 'A number')), esc(`${n.phone || ''}. No agent answers it yet.`), btn('Connect', { kind: 'dark', act: 'connect-num', attrs: `data-pid="${esc(n.phoneNumberId)}"` }))).join('')}</div>`,
  { flush: true, right: keyTag });
  const lineCard = l => {
    const h = l.health || {}, s = l.settings || {}, phone = (N.list || []).find(n => n.agent === l.agent)?.phone || l.phone || '';
    const facts = [
      ['API', apiTag(h)], ['Messages', hookTag(l)],
      ['AI hours', esc(hoursText(s.hours))],
      ['Handoffs', esc(l.handoffsWaiting ? `${plural(l.handoffsWaiting, 'handoff')} waiting` : 'To the team group')],
      ['Paused chats', l.paused?.length ? `<span>${esc(plural(l.paused.length, 'chat'))}</span>${btn('See Chats', { act: 'paused', attrs: `data-a="${esc(l.agent)}"` })}` : 'None'],
      ['Testers', `<span>${esc((l.testers || []).join(', ') || 'None')}</span>${(l.testers || []).length ? btn('Send Test', { act: 'test', attrs: `data-a="${esc(l.agent)}"` }) : ''}`]];
    const hookBtn = !l.connected && !l.gone && d.reach?.ok !== false ? btn('Connect Webhook', { act: 'hook', icon: 'link', attrs: `data-a="${esc(l.agent)}"` }) : '';
    return `<section class="card km-line" data-line="${esc(l.agent)}"><div class="card-head">${A.av(l.agent, 32)}<span class="two"><h3>${esc(dot(l.business || l.persona))}</h3><small>${esc([phone, `answered by ${A.agentName(l.agent)}`].filter(Boolean).join(', '))}</small></span>
      <div class="seg" role="tablist" aria-label="Mode">${MODES.map(([v, t]) => `<button type="button" data-mode="${v}" data-a="${esc(l.agent)}" aria-selected="${l.mode === v}">${t}</button>`).join('')}</div>
      <button class="icbtn" type="button" data-menu="${esc(l.agent)}" aria-label="More for ${esc(l.persona || l.agent)}" aria-haspopup="menu">${icon('more')}</button></div>
      <div class="card-body"><div class="km-facts">${facts.map(([k, v]) => `<div class="km-fact"><span>${k}</span><span>${v}</span></div>`).join('')}</div>
      ${l.gone ? note('Kirimdev no longer has this number. Connect it in Kirimdev again, or disconnect the line.', 'warn', 'neg') : h.webhook && !['ok', 'none'].includes(h.webhook.state) && h.webhook.text ? note(esc(dot(h.webhook.text)), 'warn', 'cau') : ''}
      </div><div class="card-foot"><div class="km-acts">${hookBtn}${btn('Pick a Group', { act: 'group', attrs: `data-a="${esc(l.agent)}"` })}</div></div></section>`;
  };
  const drafts = lines.flatMap(l => (l.drafts || []).map(x => ({ ...x, agent: l.agent })));
  const draftCard = drafts.length ? card('Drafts waiting for a person.', `<div class="ch-rows">${drafts.map(x => line(A.av(x.agent, 28), esc(`${x.name || x.who} wrote to ${A.agentName(x.agent)}, ${when(x.at)}.`), `<span class="km-draft"><p>${esc(x.text)}</p></span>${x.canSend ? '' : '<small>The customer last wrote over 24 hours ago, so WhatsApp no longer allows a reply.</small>'}`,
    btn('Drop', { kind: 'ghost', act: 'draft', attrs: `data-a="${esc(x.agent)}" data-id="${esc(x.id)}" data-do="discard"` }) + (x.canSend ? btn('Send', { kind: 'dark', act: 'draft', attrs: `data-a="${esc(x.agent)}" data-id="${esc(x.id)}" data-do="send"` }) : ''))).join('')}</div>`, { flush: true }) : '';
  el.innerHTML = head(esc(title), 'Each line starts in Test, so only its testers get answers. Draft lets a person approve every reply. Live answers every customer. aqeelOS checks the key and every line every 10 minutes.')
    + (bad.length ? `<div class="banner" data-tone="neg">${icon('warn')}<span>${esc(`${listWords(bad.map(l => l.business || l.persona))} ${bad.length === 1 ? 'needs' : 'need'} you: ${bad.length === 1 ? 'its' : 'their'} messages may not arrive.`)}</span></div>` : '')
    + (d.reach && !d.reach.ok && lines.length ? note(esc(d.reach.why), 'pulse', 'grey') : '')
    + keyCard + (lines.length ? `<div class="km-lines">${lines.map(lineCard).join('')}</div>` : '') + draftCard;
  wire(A, r, el, d);
}

function wire(A, r, el, d) {
  const again = async () => { const j = await load(A, true).catch(() => null); if (j && r.alive()) { d = j; paint(A, r, el, d); } };
  const lineOf = a => (d.lines || []).find(l => l.agent === a);
  el.onclick = async e => {
    const b = e.target.closest('[data-act],[data-mode],[data-menu]'); if (!b) return;
    const a = b.dataset.a, act = b.dataset.act;
    if (act === 'key') {
      const v = await A.form({ title: d.keySaved ? 'Change the Kirimdev key.' : 'Add the Kirimdev API key.', sub: 'In Kirimdev, open Settings, then API keys. aqeelOS checks it before saving.', yes: 'Check and Save', fields: [{ name: 'key', label: 'API key', type: 'password', required: true }] });
      if (v && await A.act(null, () => A.ui('/kirimdev/key', { body: { key: v.key.trim() } }), 'Key saved. Kirimdev took it.') !== undefined) again();
    }
    if (act === 'connect-num') return A.go(A.href('channels', 'kirimdev', 'line', 'new', b.dataset.pid));
    if (act === 'hook' && await A.act(b, () => A.ui('/kirimdev/connect', { body: { agent: a } }), 'Webhook connected.') !== undefined) again();
    if (act === 'test') { const l = lineOf(a); const go = i => A.act(b, () => A.ui('/kirimdev/test', { body: { agent: a, tester: i } }), 'Test message sent.'); if ((l.testers || []).length < 2) go(0); else A.popover(b, l.testers.map((t, i) => ({ label: t, run: () => go(i) }))); }
    if (act === 'paused') { const l = lineOf(a); drawerOf(A, { title: esc(`Paused chats on ${l.business || l.persona}.`), sub: 'A team member replied, so the agent stays out of these chats for a while.', body: `<div class="ch-rows">${l.paused.map(p => line(`<span class="icbox">${icon('pause')}</span>`, esc(p.who), esc(`Until ${when(p.until)}.`))).join('')}</div>` }); }
    if (act === 'group') groupForm(A, a, again);
    if (act === 'draft' && (b.dataset.do !== 'send' || await A.confirm({ title: 'Send this reply?', body: 'It goes to the customer on WhatsApp now.', yes: 'Send', danger: false }))
      && await A.act(b, () => A.ui('/kirimdev/draft', { body: { agent: a, id: Number(b.dataset.id), action: b.dataset.do } }), b.dataset.do === 'send' ? 'Sent.' : 'Dropped.') !== undefined) again();
    if (b.dataset.mode) {
      const m = b.dataset.mode, l = lineOf(a); if (l.mode === m) return;
      if (m === 'live' && !await A.confirm({ title: 'Answer every customer?', body: `${l.persona || A.agentName(a)} answers everyone who writes to ${l.business || 'this number'}, with no person in between.`, yes: 'Go Live', no: 'Cancel', danger: false })) return;
      if (await A.act(b, () => A.ui('/kirimdev/mode', { body: { agent: a, mode: m } }), m === 'live' ? 'Live. It answers every customer.' : m === 'draft' ? 'Draft. A person approves every reply.' : 'Test. Only its testers get answers.') !== undefined) again();
    }
    if (b.dataset.menu) {
      const l = lineOf(b.dataset.menu), ag = l.agent;
      A.popover(b, [
        { label: 'Line settings', icon: 'settings', href: A.href('channels', 'kirimdev', 'line', ag) },
        { label: 'Team group', icon: 'users', run: () => groupForm(A, ag, again) },
        { label: 'Send a test message', icon: 'send', disabled: !(l.testers || []).length, run: () => A.act(null, () => A.ui('/kirimdev/test', { body: { agent: ag, tester: 0 } }), 'Test message sent.') },
        { label: 'Renew webhook secret', icon: 'refresh', disabled: !l.connected, run: () => A.act(null, () => A.ui('/kirimdev/renew', { body: { agent: ag } }), 'Webhook secret renewed.') },
        { label: 'Approvals and prices', icon: 'doc', href: A.href('channels', 'kirimdev', 'prices', ag) },
        '-', { label: 'Disconnect', icon: 'x', danger: true, run: async () => { if (await A.confirm({ title: `Disconnect ${l.business || l.persona}?`, body: 'The agent stops answering this number. Its chats, drafts and settings stay; connect it again to go on.', yes: 'Disconnect' }) && await A.act(null, () => A.ui('/kirimdev/disconnect', { body: { agent: ag } }), 'Disconnected.') !== undefined) again(); } }]);
    }
  };
}

async function groupForm(A, agent, done) {
  const t = await A.ui('/team-group', { q: { agent } }).catch(e => { A.toast(e.message, 'neg'); return null; }); if (!t) return;
  const g = t.group || {};
  const v = await A.form({ title: `Team group for ${A.agentName(agent)}.`, sub: 'Handoffs go to the Questions topic of this Telegram group. The agent’s bot must be in it.', fields: [
    { name: 'name', label: 'Group name', value: g.name || '' },
    { name: 'chatId', label: 'Group id', value: g.chatId ?? '', placeholder: '-1001234567890' },
    { name: 'questions', label: 'Questions topic', value: g.topics?.questions ?? '', placeholder: 'The main chat' }] });
  if (v && await A.act(null, () => A.ui('/team-group', { body: { agent, name: v.name, chatId: v.chatId, topics: { questions: v.questions } } }), 'Team group saved.') !== undefined) done();
}

// ---------------------------------------------------------------- line settings (and connecting a free number)
async function lineSettings(A, r, el, agent) {
  const isNew = agent === 'new', pid = r.arg[2];
  const back = A.href('channels', 'kirimdev');
  el.innerHTML = skHead() + `<div class="km-set">${`<div class="card">${skLines(6)}</div>`.repeat(4)}</div>`;
  let d, cfg;
  const fail = e => { if (!r.alive()) return; A.crumb('Line settings'); el.innerHTML = `<div class="banner" data-tone="neg">${icon('warn')}<span>${esc(dot(e.message || 'The settings did not load'))}</span><button class="btn" type="button" data-retry>Try Again</button></div>`; };
  try { [d, cfg] = await Promise.all([load(A), A.ui('/kirimdev/setup', { q: { agent: isNew ? '' : agent } })]); } catch (e) { return fail(e); }
  if (!r.alive()) return;
  const l = isNew ? null : (d.lines || []).find(x => x.agent === agent);
  const num = isNew ? (d.numbers?.list || []).find(n => n.phoneNumberId === pid) : null;
  if (!l && !num) return fail(new Error(isNew ? 'Kirimdev does not list that number any more' : 'No Kirimdev line for that agent'));
  const s = l?.settings || {};
  const name = isNew ? (num.name || num.phone) : (l.business || l.persona);
  A.crumb(isNew ? 'Connect a number' : `${name} settings`);
  const be = bar(A, { buttons: btn('Cancel', { href: back }) + btn(isNew ? 'Connect' : 'Save', { kind: 'dark', act: 'save', attrs: 'data-main' }) });
  const freeAgents = (cfg.agents || []).filter(x => !x.line).map(x => x.id || x.name || x);
  const team = cfg.team || {};
  const w0 = s.hours?.ai?.[0] || { days: [0, 1, 2, 3, 4, 5, 6], from: '', to: '' };
  const LANGS = [['', 'Customer’s own'], ['Indonesian', 'Indonesian'], ['English', 'English']];
  const seg = (name, items, on) => `<div class="field"><span>${esc(name[1])}</span><div class="seg" role="tablist" aria-label="${esc(name[1])}" data-kseg="${name[0]}">${items.map(([v, t]) => `<button type="button" data-v="${esc(v)}" aria-selected="${v === on}">${esc(t)}</button>`).join('')}</div></div>`;
  const testers = (l?.testers || []).map(t => (typeof t === 'string' ? { who: t, phone: '' } : t));
  const testerRow = t => `<div class="km-tester"><input class="input" name="tw" value="${esc(t.who || '')}" placeholder="Name" aria-label="Tester name"><input class="input" name="tp" value="${esc(t.phone || '')}" placeholder="6281234567890" inputmode="numeric" aria-label="Tester number"><button class="icbtn" type="button" data-rmt aria-label="Remove tester">${icon('x')}</button></div>`;
  const labels = s.labels?.allowed || [];
  const sw = (k, title, sub, on) => `<div class="km-sw"><span class="two"><span>${esc(title)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${toggle(on, `data-ksw="${k}"`, title)}</div>`;
  el.innerHTML = head(esc(isNew ? `Connect ${name}.` : `${name} settings.`), esc(isNew ? 'Pick who answers it. It starts in Test, so only its testers get answers.' : `${A.agentName(agent)} answers ${name}. Changes apply to the next message.`))
    + `<div class="km-set">`
    + card('Who answers.', `${isNew ? pickField({ name: 'agent', label: 'Agent', value: freeAgents[0] || '', options: freeAgents.length ? freeAgents.map(a => [a, A.agentName(a)]) : [['', 'Every agent answers a line already']] }) : `<div class="field"><span>Agent</span><span class="who">${A.av(agent, 24)}<span>${esc(A.agentName(agent))}</span></span></div>`}
      <div class="km-2">${field({ name: 'persona', label: 'Name customers see', value: s.persona || l?.persona || '', placeholder: 'Gino' })}${field({ name: 'business', label: 'Business', value: s.business ?? l?.business ?? num?.name ?? '', placeholder: 'Toko Sample' })}</div>
      <div class="field"><span>Testers</span><div class="ab-form" id="km-testers">${testers.map(testerRow).join('')}</div><small class="field-msg">In Test the agent answers only these numbers. Country code first.</small></div>
      <div>${btn('Add a Tester', { act: 'addt', icon: 'plus', kind: 'ghost' })}</div>`)
    + card('Hours and handoffs.', `<div class="km-2">${field({ name: 'from', label: 'AI hours from', value: w0.from, placeholder: '22:00' })}${field({ name: 'to', label: 'To', value: w0.to, placeholder: '07:00' })}</div>
      ${seg(['outside', 'Outside AI hours'], [['draft', 'Writes drafts'], ['silent', 'Stays silent']], s.hours?.outside === 'silent' ? 'silent' : 'draft')}
      <div class="km-2">${field({ name: 'group', label: 'Handoff group id', value: team.chatId ?? '', placeholder: '-1001234567890' })}${field({ name: 'topic', label: 'Topic', value: team.topics?.questions ?? '', placeholder: 'The main chat' })}</div>
      ${seg(['lang', 'Reply language'], LANGS, LANGS.some(x => x[0] === (s.language || '')) ? (s.language || '') : '')}`)
    + card('Waits and checks.', `${field({ name: 'pauseMin', label: 'Quiet time after a team reply, in minutes', value: s.pauseMin ?? l?.pauseMin ?? 15, attrs: 'inputmode="numeric"' })}
      <div class="km-2">${field({ name: 'quietSec', label: 'Wait for the customer to finish, in seconds', value: s.quietSec ?? 90, attrs: 'inputmode="numeric"' })}${field({ name: 'maxWaitSec', label: 'Longest wait, in seconds', value: s.maxWaitSec ?? 180, attrs: 'inputmode="numeric"' })}</div>
      ${sw('review', 'Check each reply before it is sent.', 'A second look by the agent’s own model.', s.review !== 'off')}
      <div class="km-2">${field({ name: 'resetWords', label: 'Reset word', value: (s.resetWords || ['reset']).join(', ') })}${field({ name: 'resetText', label: 'Reset reply', value: s.resetText || '', placeholder: 'Start again as a new customer.' })}</div>`)
    + card('Payments.', `<div class="km-2">${field({ name: 'currency', label: 'Currency', value: s.payment?.currency ?? 'Rp' })}${field({ name: 'cardMax', label: 'Highest card amount', value: s.payment?.cardMax ?? '', attrs: 'inputmode="numeric"' })}</div>
      <div class="km-2">${field({ name: 'min', label: 'Lowest amount', value: s.payment?.min ?? '', attrs: 'inputmode="numeric"' })}${field({ name: 'max', label: 'Highest amount', value: s.payment?.max ?? '', attrs: 'inputmode="numeric"' })}</div>
      <p class="ch-quiet">QRIS, virtual account and card links come from the payment helpers in the agent’s folder.</p>`)
    + card('Orders and customers.', `<div class="km-2">${field({ name: 'ordersChat', label: 'Paid orders group id', value: s.orders?.chatId ?? '', placeholder: '-1001234567890' })}${field({ name: 'ordersTopic', label: 'Orders topic', value: s.orders?.threadId ?? '' })}</div>
      ${field({ name: 'repeat', label: 'Returning customers sheet', value: s.repeatLookup?.sheetId ?? '', placeholder: 'Google Sheets link or id', hint: 'The sales recap. A number in it tells the agent the customer bought before.' })}
      <div class="field"><span>Labels the agent may set</span><div class="km-chips" id="km-labels">${labels.map(x => `<span class="km-chip" data-l="${esc(x)}">${esc(x)}<button type="button" aria-label="Remove ${esc(x)}">${icon('x')}</button></span>`).join('')}</div></div>
      <div>${btn('Add a Label', { act: 'addl', icon: 'plus', kind: 'ghost' })}</div>`)
    + `</div>`;
  if (isNew) wireSelects(A, el, { agent: freeAgents.map(a => [a, A.agentName(a)]) });
  const segVal = k => el.querySelector(`[data-kseg="${k}"] [aria-selected="true"]`)?.dataset.v ?? '';
  el.onclick = async e => {
    const sg = e.target.closest('[data-kseg] [data-v]'); if (sg) { sg.parentElement.querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-selected', x === sg)); return; }
    const s2 = e.target.closest('[data-ksw]'); if (s2) { s2.setAttribute('aria-checked', s2.getAttribute('aria-checked') !== 'true'); return; }
    if (e.target.closest('[data-rmt]')) { e.target.closest('.km-tester').remove(); return; }
    const lc = e.target.closest('.km-chip button'); if (lc) { lc.parentElement.remove(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'addt') { el.querySelector('#km-testers').insertAdjacentHTML('beforeend', testerRow({})); el.querySelector('#km-testers .km-tester:last-child input').focus(); }
    if (b.dataset.act === 'addl') { const v = await A.prompt({ title: 'Add a label.', label: 'Label, as it is in Kirimdev', yes: 'Add' }); if (v) el.querySelector('#km-labels').insertAdjacentHTML('beforeend', `<span class="km-chip" data-l="${esc(v)}">${esc(v)}<button type="button" aria-label="Remove ${esc(v)}">${icon('x')}</button></span>`); }
  };
  be.querySelector('[data-act="save"]').onclick = async e => {
    const v = k => el.querySelector(`[name="${k}"]`)?.value.trim() ?? '';
    const ag = isNew ? selVal(el, 'agent') : agent;
    if (!ag) return A.toast('Pick the agent that answers this number.', 'neg');
    const body = { agent: ag, phoneNumberId: isNew ? pid : l.phoneNumberId, persona: v('persona'), business: v('business'), language: segVal('lang'), review: el.querySelector('[data-ksw="review"]').getAttribute('aria-checked') === 'true' ? 'on' : 'off',
      pauseMin: v('pauseMin'), quietSec: v('quietSec'), maxWaitSec: v('maxWaitSec'), resetWords: v('resetWords'), resetText: v('resetText'),
      testers: [...el.querySelectorAll('.km-tester')].map(t => ({ who: t.querySelector('[name="tw"]').value.trim(), phone: t.querySelector('[name="tp"]').value.trim() })),
      hours: { ai: v('from') && v('to') ? [{ days: w0.days, from: v('from'), to: v('to') }] : [], outside: segVal('outside') },
      payment: { ...(s.payment?.helper ? { helper: s.payment.helper } : {}), currency: v('currency'), min: v('min'), max: v('max'), cardMax: v('cardMax') },
      orders: { chatId: v('ordersChat'), threadId: v('ordersTopic') },
      labels: [...el.querySelectorAll('#km-labels .km-chip')].map(c => c.dataset.l),
      ...(v('repeat') || s.repeatLookup ? { repeatLookup: { ...(s.repeatLookup || {}), sheetId: v('repeat') } } : {}),
      ...(v('group') ? { team: { chatId: v('group'), questions: v('topic') } } : {}) };
    if (await A.act(e.currentTarget, () => A.ui('/kirimdev/line', { body }), isNew ? 'Connected. It starts in Test.' : 'Saved.') !== undefined) A.go(back);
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
  const P = s.prices || {};
  const be = bar(A, { buttons: btn('Back', { href: back, icon: 'back' }) + btn('Save Price List', { kind: 'dark', act: 'save', attrs: 'data-main' }) });
  const inp = (name, v, ph = '', x = '') => `<input class="input" name="${name}" value="${esc(v ?? '')}" placeholder="${esc(ph)}" aria-label="${esc(ph || name)}" ${x}>`;
  const del = `<button class="icbtn" type="button" data-del aria-label="Delete row">${icon('trash')}</button>`;
  const ROW = {
    products: x => [inp('id', x.id, 'Id'), inp('name', x.name, 'Name'), inp('price', x.price, 'Price', 'inputmode="numeric"'), del],
    shipping: x => [inp('id', x.id, 'Id'), inp('name', x.name, 'Name'), inp('price', x.price, 'Price', 'inputmode="numeric"'), del],
    discounts: x => [inp('code', x.code, 'Code'), inp('percent', x.percent ?? '', 'Percent', 'inputmode="numeric"'), inp('amount', x.amount ?? '', 'Amount', 'inputmode="numeric"'), del],
  };
  const COLS = { products: ['Id', 'Product', 'Price', ''], shipping: ['Id', 'Shipping', 'Price', ''], discounts: ['Code', 'Percent off', 'Amount off', ''] };
  const tbl = k => table(COLS[k].map((c, i) => ({ l: c, end: i === 3 })), (P[k] || []).map(x => ({ a: `data-row="${k}"`, c: ROW[k](x) })), { id: 'kp-' + k }) + `<div class="card-foot">${btn(k === 'products' ? 'Add a Product' : k === 'shipping' ? 'Add Shipping' : 'Add a Promo Code', { kind: 'ghost', icon: 'plus', act: 'add', attrs: `data-k="${k}"` })}</div>`;
  const holds = l.holds || [];
  const ap = s.approvers || { picked: [], others: [] };
  el.innerHTML = head(esc(`Approvals and prices for ${l.business || l.persona || A.agentName(agent)}.`), 'The price list is what the agent charges from. It never sets a price itself.')
    + `<div class="km-price"><div class="stack">`
    + card('Products.', tbl('products'), { flush: true, right: `<span class="ch-meta">${esc(P.currency || 'Rp')}</span>` })
    + card('Shipping.', tbl('shipping'), { flush: true })
    + card('Promo codes.', tbl('discounts'), { flush: true })
    + card('Card fee.', `<div class="km-2">${field({ name: 'cardFee', label: 'Card fee, in percent', value: P.cardFee ?? '', attrs: 'inputmode="decimal"' })}${field({ name: 'currency', label: 'Currency', value: P.currency || 'Rp' })}</div>`)
    + `</div><div class="stack">`
    + card('Who may approve drafts.', (s.people || []).length ? `<div class="ab-form">${s.people.map(p => `<div class="km-sw"><span class="two"><span>${esc(p.name)}</span><small>${esc(p.team || '')}</small></span>${toggle(ap.picked.includes(p.name), `data-ap="${esc(p.name)}"`, p.name)}</div>`).join('')}</div>` : `<p class="ch-quiet">Nobody in System, Teams has a Telegram id yet.</p>`,
      { foot: (s.people || []).length ? btn('Save Approvers', { act: 'approvers' }) : '' })
    + card('Held chats.', holds.length ? `<div class="ch-rows">${holds.map(h => line(`<span class="icbox">${icon('pause')}</span>`, esc(`Chat with ${h.who}.`), esc(`Held since ${when(h.since)}, ends ${when(h.until)}.`), btn('Release', { act: 'release', attrs: `data-ref="${esc(h.ref || '')}"${h.ref ? '' : ' disabled'}` }))).join('')}</div>` : empty('No chat is held.', 'A chat a person takes over after a handoff shows here until it is released.', 'check', 'pos'), { flush: true })
    + `</div></div>`;
  el.onclick = async e => {
    if (e.target.closest('[data-del]')) { e.target.closest('tr').remove(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'add') { const k = b.dataset.k, tb = el.querySelector(`#kp-${k} tbody`); if (tb) tb.insertAdjacentHTML('beforeend', `<tr data-row="${k}">${ROW[k]({}).map((c, i) => `<td${i === 3 ? ' class="end"' : ''}>${c}</td>`).join('')}</tr>`); }
    if (b.dataset.act === 'release' && await A.confirm({ title: 'Release this chat?', body: 'The agent answers this customer again from their next message.', yes: 'Release', danger: false })
      && await A.act(b, () => A.ui('/kirimdev/release', { body: { agent, ref: b.dataset.ref } }), 'Released.') !== undefined) prices(A, r, el, agent);
    if (b.dataset.act === 'approvers') await A.act(b, () => A.ui('/kirimdev/approvers', { method: 'PUT', body: { agent, people: [...el.querySelectorAll('[data-ap][aria-checked="true"]')].map(x => x.dataset.ap), dropOthers: false } }), 'Approvers saved.');
    const sw = e.target.closest('[data-ap]'); if (sw) sw.setAttribute('aria-checked', sw.getAttribute('aria-checked') !== 'true');
  };
  be.querySelector('[data-act="save"]').onclick = async e => {
    const rows = k => [...el.querySelectorAll(`tr[data-row="${k}"]`)].map(tr => Object.fromEntries([...tr.querySelectorAll('input')].map(i => [i.name, i.value.trim()]))).filter(x => Object.values(x).some(Boolean));
    await A.act(e.currentTarget, () => A.ui('/kirimdev/prices', { method: 'PUT', body: { agent, currency: el.querySelector('[name="currency"]').value.trim(), products: rows('products'), shipping: rows('shipping'), discounts: rows('discounts'), cardFee: el.querySelector('[name="cardFee"]').value.trim() } }), 'Price list saved.');
  };
}
