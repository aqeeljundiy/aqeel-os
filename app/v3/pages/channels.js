// Channels › Channels (boards apps10_aqeelos_channels: connections, setup, who can message; phone). Every agent's
// channels in one table, adding a channel step by step, and who may message each one.
// Addresses: #/channels/channels (Connections), .../who (Who can message), .../add[/<platform>[/<agent>]] (Add a channel).
// Data (old front end people.js ChX, pages.js 287-500, connect flows): GET /ui/channels (every agent's connections),
// /ui/channels/who?agent= (the people per channel and the rule for new people), /hapi/pairing (people waiting),
// /hapi/messaging/platforms (the platforms and the settings each needs), /ui/team-group, /ui/slack-quiet.
// Changes: POST /ui/channels/check|pause|remove, PUT /ui/channels/note, POST /ui/agent/restart,
// PUT /hapi/messaging/platforms/<id> {enabled, env}, POST /hapi/messaging/platforms/<id>/test, the guided WhatsApp
// link (/hapi/messaging/whatsapp/onboarding/*), POST /hapi/pairing/approve, /hapi/pairing/clear-pending,
// POST /ui/channels/approve-person and /ui/channels/remove-person.
// The new version (23 Dec 2026): the channel that is down and the people who wait stand first, each with its button; a channel whose agent could
// not start says so; the rule of a channel has one name everywhere; one person can be declined (POST /ui/channels/decline-person); a token is
// tested without saving it (POST /ui/channels/test-token), only Save turns a channel on.
// 25 Dec 2026: the rest of the classic design's Channels page. channels-more.js: who a channel belongs to, other agents that may send with it, one
// message to a person, reconnecting, a second number or bot of the same agent. channels-cloud.js: WhatsApp Business, step by step.
import { icon } from '../icons.js';
import { esc, dmy, ago, plural, words, wordsLow, listWords, alone, sentence } from '../fmt.js';
import { head, card, btn, tag, table, empty, kv, note, skHead, skLines, field, steps, avatar, stateCard, saveBar, fold } from '../ui.js';
import { Count, each, bar, dot } from './lib.js';
import { chLogo, KINDS, GROUPS, groupOf, kindName } from '../cues.js';
import { linkTabs, copyBox, wireCopy, pickField, wireSelects, selVal, line, drawerOf, ctl } from './abilities-kit.js';
import { showing, showMenu } from './automations-ui.js';
import { needCard, fixBtn, agentNeed } from './needs.js';
import { statuses, agentState } from './box-lib.js';
import { waLink, digits } from './channels-wa.js';
import { baseOf, isExtra, extraNo, withExtras, needsSetup, placeOf, moreRows, ownerMenu, again, another, rename, dropExtra, shareDrawer } from './channels-more.js';
import { nameIt } from './abilities-share.js';
import { cloudReady, cloudBody, cloudCheck, cloudSave, cloudDone, moreEnv, CLOUD } from './channels-cloud.js';

const PF = {
  telegram: { n: 'Telegram', say: 'A bot people message in Telegram' },
  whatsapp: { n: 'WhatsApp', say: 'A number the agent answers' },
  whatsapp_cloud: { n: 'WhatsApp Business', say: 'A number on the WhatsApp Business platform' },
  slack: { n: 'Slack', say: 'An app in your Slack workspace' },
  email: { n: 'Email', say: 'An inbox the agent reads and answers' },
  discord: { n: 'Discord', say: 'A bot in your Discord server' },
};
const pfName = (id, name) => PF[id]?.n || KINDS[id]?.[0] || name || id;
// round 5: every channel shows its app's logo in the one standard tile (cues.js chLogo), never a generic icon
const pfIcon = (id, size = 32, name = '') => chLogo(id, size, name);
// the engine's states, as the board says them
const STATE = s => (['connected', 'running'].includes(s) ? 'on' : ['startup_failed', 'fatal', 'retrying'].includes(s) ? 'fail' : s === 'paused' ? 'paused' : ['starting', 'connecting', 'pending_restart'].includes(s) ? 'wait' : 'off');
// who may write to a channel, one name for each rule on every page that shows it
const RULES = [['ask', 'People I approve', 'New people wait for your OK'], ['anyone', 'Anyone', 'Everyone who finds it'], ['ignored', 'Only people on its list', 'New people get no answer']];
const ruleKey = w => (w.star ? 'anyone' : w.newPeople === 'ignored' ? 'ignored' : 'ask');
const ruleWord = w => RULES.find(([k]) => k === ruleKey(w))[1];
const isDown = c => !c.paused && !c.moving && !c.unset && STATE(c.state) === 'fail';
// a second number or bot of the same agent carries its number: WhatsApp 2
const chName = c => pfName(c.id, c.name) + (c.n ? ' ' + c.n : '');
// what is wrong with a channel, in the words Agents uses, then the engine's own reason
const downWord = (c, nm) => (c.needs_link ? `${nm} logged out` : `${nm} is down`);
const downWhy = (c, nm) => `${nm} is ${c.needs_link ? 'logged out' : 'not connected'}, so messages sent there get no answer${c.error || c.identity_error ? '. ' + sentence(c.error || c.identity_error) : ''}`;
const stateOf = (c, nm, to = '') => (c.moving ? tag(to ? `Moving to ${to}` : 'Moving', 'blue') : c.unset ? tag('Not linked yet', 'cau') : c.paused ? tag('Paused', 'grey') : c.state === 'pending_restart' ? tag('Restart needed', 'cau') : isDown(c) ? tag(downWord(c, nm), 'cau') : { on: tag('Working', 'pos'), wait: tag('Starting', 'blue'), off: tag('Off', 'grey') }[STATE(c.state)]);
// the people who wait for an OK, for every agent this person may edit; null when an agent did not answer
const pendingOf = (A, ags) => each(ags, a => A.h('/pairing', a)).then(got => ags.flatMap(a => (got[a]?.pending || []).map(p => ({ ...p, agent: a }))));
const personName = p => p.user_name || p.user_id;
const PAIR_HELP = {
  whatsapp: ['Phone number', '6281234567890', 'Their WhatsApp number with the country code'],
  whatsapp_cloud: ['Phone number', '6281234567890', 'Their WhatsApp number with the country code'],
  telegram: ['Telegram user id', '123456789', 'Ask them to message @userinfobot in Telegram; it replies with their id'],
  slack: ['Slack member id', 'U0123ABCD', 'In Slack, open their profile and choose Copy member ID'],
  discord: ['Discord user id', '123456789012345678', 'In Discord, turn on Developer Mode, then Copy User ID'],
  email: ['Email address', 'name@example.com', 'The address they write from'],
};
const acct = a => !a ? '' : a.phone || a.name || '';
const possessive = n => n + (/s$/.test(n) ? "'" : "'s");
// the second numbers and bots of the agents this person may edit; null when the list did not load
const linksOf = A => A.ui('/channels/links').then(j => j.links || [], () => null);

export async function render(A, r, el) {
  await A.css('abilities'); await A.css('channels');
  const view = r.arg[0] === 'who' ? 'who' : r.arg[0] === 'add' ? 'add' : 'list';
  const base = A.href('channels', 'channels');
  const tabs = n => linkTabs([[base, 'Connections'], [base + '/who', 'Who can message', n || null]], view === 'who' ? base + '/who' : base, 'Channel views');
  wireCopy(A, el);
  if (view === 'add') return addFlow(A, r, el, r.arg[1], r.arg[2]);
  if (view === 'who') return whoView(A, r, el, tabs);
  return listView(A, r, el, tabs);
}

// ---------------------------------------------------------------- Connections
async function listView(A, r, el, tabs, quietly = false) {
  const base = A.href('channels', 'channels');
  // round 7 (board "R7 Add A Channel"): the bar button and the list's last row open one picker with every kind; until the
  // page has loaded the kinds, the button opens the full Add a channel page instead
  let pick = null;
  const addBtn = dark => {
    const be = bar(A, { buttons: A.isAdmin() ? btn('Add a Channel', { kind: dark ? 'dark' : '', icon: 'plus', href: base + '/add', attrs: 'data-main data-pick' }) : '' });
    be?.querySelector?.('[data-pick]')?.addEventListener('click', e => { if (pick) { e.preventDefault(); pick(); } });
  };
  addBtn(false);
  clearTimeout(el._chT);
  if (!quietly) el.innerHTML = skHead() + `<div class="card">${skLines(6, 'Asking every agent for its channels')}</div>`;
  let d, links;
  try { [d, links] = await Promise.all([A.ui('/channels', quietly ? { fresh: true } : {}), linksOf(A)]); } catch (e) { if (r.alive() && !quietly) el.innerHTML = A.fail('the channels', e); return; }
  if (!r.alive()) return;
  // agents still being read, and channels on their way to another agent: the list looks again by itself, never under an open panel
  const loading = (d.loading || []).filter(a => A.agents.includes(baseOf(a)));
  const rows = withExtras((d.channels || []).filter(c => A.agents.includes(baseOf(c.agent))), (links || []).filter(l => A.agents.includes(l.agent)), [...(d.failed || []), ...loading]);
  const look = ms => { clearTimeout(el._chT); el._chT = setTimeout(() => { if (!r.alive()) return; if (document.documentElement.classList.contains('drawer-open')) look(2000); else listView(A, r, el, tabs, true); }, ms); };
  if (loading.length || rows.some(c => c.moving)) look(loading.length ? 4000 : 8000);
  const agentsWith = [...new Set(rows.map(c => baseOf(c.agent)))];
  const mine = A.agents.filter(a => A.mayEdit(a));
  const [who, team, quiet, plat, kd, waiting, states, shares] = await Promise.all([
    each([...new Set(rows.filter(c => !c.unset).map(c => c.agent))], a => A.ui('/channels/who', { q: { agent: a } })),
    A.isAdmin() ? A.ui('/team-group', { q: { agent: 'default' } }).catch(() => null) : null,
    A.isAdmin() ? A.ui('/slack-quiet').catch(() => null) : null,
    A.isAdmin() ? A.h('/messaging/platforms', A.agents[0] || 'default').then(j => j.platforms || j || []).catch(() => null) : null,
    A.isAdmin() ? A.ui('/kirimdev').catch(() => null) : null,
    pendingOf(A, [...mine, ...(links || []).filter(l => mine.includes(l.agent)).map(l => l.name)]), statuses(A).catch(() => ({})),
    A.isAdmin() ? A.ui('/channels/shares').then(j => j.shares || {}, () => null) : null]);
  if (!r.alive()) return;
  const ruleOf = c => { const w = (who[c.agent]?.channels || []).find(x => x.platform === c.id); return w ? ruleWord(w) : ''; };
  const down = rows.filter(isDown);
  // the agent itself is down: then its channels cannot answer either, and the repair is the agent's
  const stopped = Object.fromEntries(agentsWith.filter(a => { const s = agentState(states[a]); return a in states && s.needs && !s.run; }).map(a => [a, agentNeed(A, a, { eng: states[a] })]));
  const restart = rows.filter(c => c.state === 'pending_restart' || c.pending);
  // the server shows a member only the channels of agents they may edit, so nothing is said about the others
  const failed = [...new Set((d.failed || []).map(baseOf))].filter(a => A.agents.includes(a));
  const none = A.agents.filter(a => (A.isAdmin() || (a !== 'default' && A.mayEdit(a))) && !failed.includes(a) && !loading.includes(a) && !rows.some(c => baseOf(c.agent) === a));
  const phone = A.phone(), cut = phone && (rows.length + (kd?.lines || []).length) > 6 ? 5 : Infinity;
  // Kirimdev lines (the team's WhatsApp CRM) are channels too: listed here, opened on their own page
  const klines = (kd?.lines || []).filter(l => A.agents.includes(baseOf(l.agent)) && !l.gone);
  const kState = l => l.paused ? 'paused' : (l.health?.api && !l.health.api.ok) || l.pollError ? 'fail' : ['off', 'failing', 'late'].includes(l.health?.webhook?.state) ? (l.delivery === 'poll' ? 'late' : 'fail') : 'on';
  const kRule = l => (l.mode === 'test' ? 'Only its testers' : 'Anyone');
  const say = c => c.own || c.note || c.description || acct(c.account) || '';
  const on = (a, id, name) => `${A.agentName(a)} ${id === 'email' ? 'by' : id === 'web' ? 'in' : 'on'} ${name}`;
  const all = rows.length + klines.length;
  // the headline counts what is down, else who waits, else the channels; which one it is stands in the card under the tabs
  const nW = all ? waiting.length : 0, waitSay = nW ? `${plural(nW, 'person', 'people')} ${nW === 1 ? 'waits' : 'wait'} for your answer` : '';
  const reach = all - rows.filter(c => c.unset).length, partial = failed.length || loading.length;
  const title = down.length ? `${plural(down.length, 'channel')} ${down.length === 1 ? 'is' : 'are'} down` : waitSay || (reach ? `${plural(reach, 'channel')} set up` : failed.length ? 'Channel list unavailable' : loading.length ? 'Checking channels' : 'No channels yet');
  const line = down.length ? waitSay : nW ? `${nW === 1 ? 'Someone wants' : 'They want'} to message an agent` : all || partial ? '' : 'Each channel belongs to 1 agent';
  const how = all ? 'Each channel belongs to 1 agent. Open a row to see its account, who can send to it and what to do when it stops.' : 'A channel is a place people write to an agent, like Telegram or WhatsApp. Each channel belongs to 1 agent.';
  const asks = p => `${personName(p)} wants to message ${A.agentName(baseOf(p.agent))}`;
  const fixHref = c => `${base}/add/${encodeURIComponent(c.id)}/${encodeURIComponent(c.agent)}`;
  const needs = [...down.map((c, i) => { const nm = chName(c); return { tone: 'cau', icon: 'warn', title: `${possessive(A.agentName(baseOf(c.agent)))} ${downWord(c, nm)}`, text: downWhy(c, nm), acts: A.isAdmin() ? fixBtn({ label: 'Reconnect', href: fixHref(c) }, !i) : '' }; }),
    ...(nW ? [{ tone: 'cau', icon: 'users', title: `${Count(nW, 'person', 'people')} ${nW === 1 ? 'waits' : 'wait'} for you to let them message an agent`, text: nW < 3 ? waiting.map(asks).join(', and ') : `${waiting.slice(0, 2).map(asks).join(', ')}, and ${wordsLow(nW - 2)} more ${nW === 3 ? 'person waits' : 'people wait'}`, acts: fixBtn({ label: 'See Who Is Waiting', href: base + '/who' }, !(down.length && A.isAdmin())) }] : [])];
  // what needs you is on top of the list too; data-open keeps the row's place in what the server sent
  const rank = c => (isDown(c) ? 0 : stopped[baseOf(c.agent)] ? 1 : 2), order = rows.map((c, i) => i).sort((x, y) => rank(rows[x]) - rank(rows[y]) || x - y);
  // when the table is narrow (a phone) the hidden columns fold in: who can send shows under the name (.ch-ph)
  const chCell = (id, name, a, sub, rule, fix = '') => ({ h: `<span class="who">${pfIcon(id, 32, name)}<span class="two"><span>${esc(on(a, id, name))}</span>${sub ? `<small>${esc(alone(sub))}</small>` : ''}${rule ? `<small class="ch-ph">${esc(rule)}</small>` : ''}${fix}</span></span>`, v: on(a, id, name) });
  const agCell = a => ({ h: `<span class="who">${A.av(a, 24)}<span>${esc(A.agentName(a))}</span></span>`, v: A.agentName(a) });
  const tbl = all ? table([{ l: 'Channel', sort: 'text' }, { l: 'Agent', sort: 'text', mid: 1 }, { l: 'Who can send', mid: 1 }, { l: 'State', end: phone }],
    [...order.map((i, at) => {
      const c = rows[i], a = baseOf(c.agent), nm = chName(c), s = !c.paused && !c.unset && !c.moving && !isDown(c) && stopped[a], fix = s?.fix?.href ? fixBtn(s.fix, false, 'btn-sm') : '';
      return { a: `data-open="${i}" tabindex="0"${at >= cut ? ' hidden data-more' : ''}`, c: [chCell(c.id, nm, a, say(c), ruleOf(c), fix ? `<span class="ch-ph-fix">${fix}</span>` : ''), agCell(a), esc(ruleOf(c)),
        fix ? { h: `<span class="ch-st">${tag(s.tag, s.tone)}${fix}</span>`, v: s.tag } : s ? tag(s.tag, s.tone) : stateOf(c, nm, c.moving && A.agentName(c.moving.to))] };
    }), ...klines.map((l, j) => {
      const a = baseOf(l.agent), i = rows.length + j;
      return { a: `data-kline="${esc(a)}" tabindex="0"${i >= cut ? ' hidden data-more' : ''}`, c: [chCell('kirimdev', 'Kirimdev WhatsApp', a, [l.business || l.persona, l.phone].filter(Boolean).join(', '), kRule(l)), agCell(a), kRule(l),
        kState(l) === 'fail' ? tag('Not working', 'neg') : kState(l) === 'late' ? tag('Messages late', 'cau') : l.paused ? tag('Paused', 'grey') : l.mode === 'live' || !l.mode ? tag('Working', 'pos') : tag(l.mode === 'test' ? 'Testing' : 'Drafts only', 'blue')] };
    })]) : '';
  const more = all > cut ? `<button class="ch-more" type="button" data-more-btn><span>${esc(`Show ${plural(all - cut, 'more channel')}`)}</span>${icon('down')}</button>` : '';
  const foot = none.length && rows.length ? `<span class="card-note">${esc(listWords(none.map(A.agentName)))} ${none.length === 1 ? 'has' : 'have'} no channel yet</span>` : '';
  const counts = id => new Set(rows.filter(c => c.id === id).map(c => baseOf(c.agent))).size;
  // six kinds (audit round 2): the five the engine connects, then Web chat, which every agent has with nothing to set up
  // round 5 (owner: "it only shows 6 with Add channel on the right"): every kind is on the page, grouped by who uses it
  const kinds = [...(plat || ['telegram', 'whatsapp', 'whatsapp_cloud', 'slack', 'email', 'discord'].map(id => ({ id })))
    .filter(p => !['api_server', 'webhook'].includes(p.id)).map(p => ({ id: p.id, name: pfName(p.id, p.name), href: `${base}/add/${p.id}`, n: counts(p.id) })),
    ...(kd ? [{ id: 'kirimdev', name: 'Kirimdev WhatsApp', href: A.href('channels', 'kirimdev'), n: klines.length, lines: 1 }] : []),
    { id: 'web', name: 'Web chat', href: A.href('chat'), n: A.agents.length, always: 1 }];
  const kindTile = k => `<a class="ch-kind" href="${k.href}">${pfIcon(k.id, 32, k.name)}<span class="two"><span>${esc(k.name)}</span><small class="${k.n ? 'pos' : ''}">${esc(k.always ? 'Always on' : k.n ? `${k.n} set up` : 'Not set up')}</small></span>${icon(k.always ? 'right' : 'plus', 'ch-kind-go')}</a>`;
  // round 7: the tiles under the list read as if they were the only channels there are; now one row ends the list and opens
  // the picker, which names every kind, grouped by who uses it, with how many are set up
  const kindRow = k => `<a class="ch-pk" href="${k.href}">${pfIcon(k.id, 32, k.name)}<span class="two"><span>${esc(k.name)}</span><small class="${k.n ? 'pos' : ''}">${esc(k.always ? 'Always on' : k.n ? `${k.n} set up` : 'Not set up')}</small></span>${icon(k.always ? 'right' : 'plus', 'ch-kind-go')}</a>`;
  const groupsOf = () => GROUPS.map(([g, t]) => { const l = kinds.filter(k => (k.id === 'web' || k.id === 'kirimdev' ? 'most' : groupOf(k.id)) === g); return l.length ? `<div class="ch-pk-g"><div class="cmd-group">${esc(t)}</div>${l.map(kindRow).join('')}</div>` : ''; }).join('');
  const top = ['telegram', 'whatsapp', 'slack', 'email', 'discord'], named = [...kinds.filter(k => top.includes(k.id)).sort((x, y) => top.indexOf(x.id) - top.indexOf(y.id)), ...kinds.filter(k => !k.always && !top.includes(k.id))].slice(0, 3).map(k => k.name), rest = kinds.length - named.length;
  const addRow = A.isAdmin() ? `<button class="ch-addrow" type="button" data-pick-row><span class="icbox">${icon('plus')}</span><span class="two"><span>Add a channel</span><small>${esc(`${named.join(', ')} and ${words(rest).toLowerCase()} more`)}</small></span>${icon('right', 'ch-kind-go')}</button>` : '';
  pick = A.isAdmin() ? () => drawerOf(A, { title: 'Add a channel', sub: esc(`${Count(kinds.length, 'kind')} of channel. Pick one to set it up for an agent.`), body: `<div class="ch-pks">${groupsOf()}</div>` }) : null;
  const g = team?.group;
  const teamCard = team ? card('Team group', g ? kv([
    ['Group', esc(g.name || String(g.chatId || ''))],
    ['Topics per role', esc((team.roles || []).filter(x => g.topics?.[x.key] != null).map(x => x.label).join(', ') || 'The main chat for every role')],
    ['Who to mention', esc(g.mention || 'Nobody')]]) : `<p class="ch-quiet">No team group yet. Handoffs, orders and the log go to a Telegram group once one is set.</p>`,
  { right: btn(g ? 'Edit' : 'Set Up', { act: 'team' }) }) : '';
  // no channel yet: one card with one button, in place of the list, its last row and the button in the bar
  const four = ['Telegram', 'WhatsApp', 'Slack', 'email'], more4 = kinds.length - four.length;
  const first = stateCard('Connect the first one', A.isAdmin() ? `Connect ${more4 > 0 ? `${four.join(', ')} or one of ${wordsLow(more4)} ${more4 === 1 ? 'other' : 'others'}` : 'Telegram, WhatsApp, Slack or email'}, so people can message an agent` : 'An admin of this aqeelOS can connect Telegram, WhatsApp, Slack or email, so people can message an agent', A.isAdmin() ? btn('Add a Channel', { kind: 'dark', icon: 'plus', attrs: 'data-pick-row' }) : '');
  if (!all) A.bar(''); else if (!needs.length && !restart.length) addBtn(true);
  el.innerHTML = head(esc(title), esc(line), how) + ctl(tabs(nW)) + (needs.length ? `<div class="ch-need">${needCard(needs)}</div>` : '')
    + (restart.length ? `<div class="banner" data-tone="cau">${icon('warn')}<span>${esc(`${listWords([...new Set(restart.map(c => possessive(A.agentName(baseOf(c.agent))) + ' ' + chName(c)))])} ${restart.length === 1 ? 'waits' : 'wait'} for a restart to use the new settings`)}</span><button class="btn btn-ghost" type="button" data-act="later">Later</button><button class="btn${needs.length ? '' : ' btn-dark'}" type="button" data-act="restart">Restart Now</button></div>` : '')
    + (failed.length ? note(esc(`${listWords(failed.map(A.agentName))} did not answer, so ${failed.length === 1 ? 'its' : 'their'} channels are missing here. Check Health.`), 'warn', 'cau') : '')
    + (loading.length ? note(esc(`Still asking ${listWords(loading.map(a => A.agentName(baseOf(a))))}. ${loading.length === 1 ? 'Its' : 'Their'} channels show here in a moment.`), 'refresh') : '')
    + (all ? card("Every agent's channels", tbl + more + addRow, { flush: true, cls: 'ch-list', foot }) : partial ? '' : first)
    + teamCard;
  A.wire(el);
  const open = i => openRow(A, r, el, i, rows[i], { who, quiet, shares, rows, base, look });
  el.onclick = async e => {
    const kl = e.target.closest('tr[data-kline]'); if (kl) return A.go(A.href('channels', 'kirimdev', 'line', kl.dataset.kline));
    if (e.target.closest('.btn[href]')) return; // a row's own button goes where it says
    const tr = e.target.closest('tr[data-open]'); if (tr) return open(+tr.dataset.open);
    if (e.target.closest('[data-pick-row]')) return pick && pick();
    const mb = e.target.closest('[data-more-btn]'); if (mb) { el.querySelectorAll('tr[data-more]').forEach(t => { t.hidden = false; }); mb.remove(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'later') b.closest('.banner').remove();
    if (b.dataset.act === 'restart' && await A.act(b, () => Promise.all([...new Set(restart.map(c => c.agent))].map(a => A.ui('/agent/restart', { body: { agent: a } }))), 'Restarting. Replies pause for about a minute.') !== undefined) b.closest('.banner').remove();
    if (b.dataset.act === 'team') teamForm(A, r, el, team);
  };
  el.onkeydown = e => { if (e.target.closest('a, button')) return; const kl = e.target.closest('tr[data-kline]'); if (kl && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); A.go(A.href('channels', 'kirimdev', 'line', kl.dataset.kline)); return; } const tr = e.target.closest('tr[data-open]'); if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(+tr.dataset.open); } };
}

async function teamForm(A, r, el, team) {
  const g = team?.group || {};
  const v = await A.form({ title: 'Team group', sub: "The Telegram group where agents post handoffs, orders and their log. The agent's bot must be in it.", yes: 'Save', fields: [
    { name: 'name', label: 'Group name', value: g.name || '' },
    { name: 'chatId', label: 'Group id', value: g.chatId ?? '', placeholder: '-1001234567890', hint: 'A number. Add @userinfobot to the group to see it.' },
    ...(team.roles || []).map(x => ({ name: 't_' + x.key, label: `Topic for ${x.label.toLowerCase()}`, value: g.topics?.[x.key] ?? '', placeholder: 'The main chat', hint: alone(x.what.charAt(0).toUpperCase() + x.what.slice(1)) })),
    { name: 'mention', label: 'Who to mention', value: g.mention || '', placeholder: '@aqeel' }] });
  if (!v) return;
  const topics = Object.fromEntries((team.roles || []).map(x => [x.key, v['t_' + x.key]]));
  if (await A.act(null, () => A.ui('/team-group', { body: { agent: 'default', name: v.name, chatId: v.chatId, mention: v.mention, topics } }), 'Team group saved') !== undefined) render(A, r, el);
}

// all = { who, quiet, shares, rows, base }, what the list has read, and look(ms), which reads it again without the grey lines
function openRow(A, r, el, i, c, all) {
  const { who, quiet, base } = all;
  const a = baseOf(c.agent), nm = chName(c), bad = isDown(c), admin = A.isAdmin(), owns = admin || A.me?.agents?.[a] === 'owner', still = c.unset || c.moving;
  const w = !still && (who[c.agent]?.channels || []).find(x => x.platform === c.id);
  const bot = !still && admin && (quiet?.bots || []).find(b => b.agent === c.agent);
  const setup = `${base}/add/${encodeURIComponent(c.id)}/${encodeURIComponent(c.agent)}`;
  // what is the matter with it first: a login or a token that ended needs its setup again, anything else is started again as it is
  const fix = needsSetup(c) ? (admin ? btn('Reconnect', { kind: 'dark', href: setup }) : '') : `${owns ? btn('Reconnect', { kind: 'dark', act: 'again' }) : ''}${admin ? btn('Set It Up Again', { href: setup }) : ''}`;
  const more = moreRows(A, c, { nm, admin, owns, shares: all.shares, down: bad, phone: acct(c.account), setup });
  // a row with no value is left out, and nothing is said twice
  const body = (bad ? `<div class="ch-down"><p>${esc(downWhy(c, nm))}</p>${fix ? `<div class="ch-down-b">${fix}</div>` : ''}</div>`
    : c.unset ? `<div class="ch-down"><p>${esc(`This second ${placeOf(c.id)} is added, but nothing is linked to it yet, so it gets no messages`)}</p>${admin ? btn('Set It Up', { kind: 'dark', href: setup }) : ''}</div>`
      : c.moving ? note(esc(`${A.agentName(c.moving.to)} gets it ${c.moving.stage === 'restart' ? 'once the replies in progress are finished and the agents have restarted' : 'in a moment'}. You can close this.`), 'refresh') : '')
    + kv([c.label && c.label !== nm && ['Name', esc(c.label)], ['Description', esc(alone(c.description || (c.n ? `Another ${placeOf(c.id)} for ${A.agentName(a)}` : PF[c.id]?.say) || `Messages from ${nm}`))], (!admin || c.n || still) && ['Belongs to', `<span class="who">${A.av(a, 20)}<span>${esc(A.agentName(a))}</span></span>`],
      (c.added_at || c.created_at) && ['Added', esc(dmy(c.added_at || c.created_at))], (c.last_message_at || c.lastMessageAt) && ['Last message', esc(ago(c.last_message_at || c.lastMessageAt))], !bad && ['State', stateOf(c, nm, c.moving && A.agentName(c.moving.to))]].filter(Boolean))
    + (more ? `<div class="ch-can">${more}</div>` : '')
    + `<div class="ch-form">${w ? `<div class="ch-rulef">${pickField({ name: 'rule', label: 'Who can send through it', value: ruleKey(w), options: RULES })}<a class="ch-link" href="${base}/who" data-who>See Who Can Message It</a></div>` : ''}
      ${c.id === 'slack' && bot ? field({ name: 'quiet', label: 'Slack quiet prefix', value: quiet.teams?.[bot.team]?.prefix || '', hint: 'Messages that start with it are left for people' }) : ''}
      ${still ? '' : admin ? field({ name: 'note', label: 'Note for the team', type: 'textarea', rows: 2, value: c.note || '', placeholder: 'What this channel is for', attrs: 'maxlength="120"' }) : c.note ? `<div class="field"><span>Note for the team</span><p class="ch-quiet">${esc(c.note)}</p></div>` : ''}</div>`;
  const foot = c.moving ? '' : `${A.mayEdit(a) ? btn('Remove', { kind: 'danger-ghost', act: 'rm', icon: 'trash' }) : ''}<span class="grow"></span>` + (c.unset ? '' : `${owns ? btn(c.paused ? 'Resume' : 'Pause', { act: 'pause', icon: c.paused ? 'play' : '' }) : ''}${btn('Check Again', { act: 'check', icon: 'refresh' })}`);
  // the page behind has no dark button while the panel is open: the panel's own is the one to press
  const d = drawerOf(A, { title: esc(`${possessive(A.agentName(a))} ${nm}`), sub: esc(acct(c.account)), body, foot, mark: [el, 'data-open', String(i)] });
  const bd = d.querySelector('.drawer-body');
  wireSelects(A, bd, { rule: RULES }, async (k, v) => { if (await setRule(A, c.agent, c.id, v, w)) render(A, r, el); });
  bd.querySelector('[data-who]')?.addEventListener('click', () => sessionStorage.setItem('ch-who', a));
  const redo = () => { A.closeDrawer(); if (r.alive()) render(A, r, el); }, x = { ...all, nm };
  bd.onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'owner') ownerMenu(A, b, c, x, redo);
    if (b.dataset.act === 'share') shareDrawer(A, c, x, () => r.alive() && openRow(A, r, el, i, c, all));
    if (b.dataset.act === 'again' && await again(A, b, c, nm)) all.look(6000);
    if (b.dataset.act === 'another') another(A, b, c, nm, base);
    if (b.dataset.act === 'rename' && await rename(A, c, nm)) redo();
    if (b.dataset.act === 'label') nameIt(A, { kind: 'channel', id: `${c.agent}|${c.id}`, name: c.label !== nm ? c.label : '', description: c.description }, redo);
  };
  const ps = { agent: c.agent, platform: c.id };
  d.querySelector('.drawer-foot').onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'check') { const j = await A.act(b, () => A.ui('/channels/check', { body: ps })); if (j) { A.toast(alone(j.text || (j.connected ? `${nm} answers` : `${nm} did not answer`)), j.connected || j.paused ? undefined : 'neg'); if (!!j.connected === bad && r.alive()) { A.closeDrawer(); render(A, r, el); } } }
    if (b.dataset.act === 'pause' && await A.act(b, () => A.ui('/channels/pause', { body: { ...ps, on: !c.paused } }), c.paused ? 'Resumed' : 'Paused. Messages wait until you resume it.') !== undefined) { A.closeDrawer(); render(A, r, el); }
    if (b.dataset.act === 'rm' && await A.confirm({ title: `Remove ${possessive(A.agentName(a))} ${nm}?`, body: isExtra(c.agent) ? `Its login and settings are deleted. ${A.agentName(a)} and the other channels are not touched.` : 'The agent stops reading it. Its settings are cleared; set it up again to use it.', yes: 'Remove' })
      && await (c.unset ? dropExtra(A, b, c) : A.act(b, () => A.ui(c.id === 'whatsapp' ? '/channels/whatsapp/remove' : '/channels/remove', { body: ps }), 'Removed')) !== undefined) { A.closeDrawer(); render(A, r, el); }
  };
  // the note and the Slack prefix are typed, so they get one bar with Discard and Save, only while something is not saved
  const nt = bd.querySelector('[name="note"]'), q = bd.querySelector('[name="quiet"]'); let was = { n: nt?.value.trim() || '', q: q?.value.trim() || '' };
  const changed = () => [nt && nt.value.trim() !== was.n && 'note', q && q.value.trim() !== was.q && 'quiet prefix'].filter(Boolean);
  const sb = saveBar(bd, { save: async b => {
    const l = changed(), ok = await A.act(b, async () => {
      if (l.includes('note')) await A.ui('/channels/note', { method: 'PUT', body: { agent: c.agent, platform: c.id, note: nt.value.trim() } });
      if (l.includes('quiet prefix')) await A.ui('/slack-quiet', { method: 'PUT', body: { team: bot.team, prefix: q.value.trim(), name: bot.name } });
      return true;
    }, 'Saved');
    if (ok) { was = { n: nt?.value.trim() || '', q: q?.value.trim() || '' }; c.note = was.n; if (bot) quiet.teams = { ...quiet.teams, [bot.team]: { ...quiet.teams?.[bot.team], prefix: was.q } }; }
    return ok;
  }, discard: () => { if (nt) nt.value = was.n; if (q) q.value = was.q; } });
  bd.oninput = () => { const l = changed(); sb.set(l.length, `The ${l.join(' and the ')} ${l.length === 1 ? 'is' : 'are'} not saved yet`); };
}

// the rule for new people lives in the channel's settings in the engine (allowlist.mjs newPeople)
async function setRule(A, agent, pf, v, w) {
  const P = pf.toUpperCase(), env = {};
  if (v === 'anyone') { if (!await A.confirm({ title: 'Let anyone message it?', body: 'Everyone who finds this channel can talk to the agent and use its tools', yes: 'Let Anyone' })) return false; env[P + '_ALLOW_ALL_USERS'] = 'true'; }
  if (v === 'ask') { env[P + '_ALLOW_ALL_USERS'] = 'false'; if (pf.startsWith('whatsapp')) env[P + '_DM_POLICY'] = 'pairing'; }
  if (v === 'ignored') { env[P + '_ALLOW_ALL_USERS'] = 'false'; env[P + '_DM_POLICY'] = 'allowlist'; }
  return await A.act(null, async () => {
    if (v !== 'anyone' && w?.star) await A.ui('/channels/remove-person', { body: { agent, platform: pf, id: '*' } });
    return A.h('/messaging/platforms/' + pf, agent, { method: 'PUT', body: { enabled: true, env } });
  }, 'Saved. It applies once the agent restarts.') !== undefined;
}

// ---------------------------------------------------------------- Who can message
// someone approved by hand carries who added them and the note: GET /ui/channels/approvals-added, { "agent|app|id": { by, t, note } }
const sameId = (pf, a, b) => { const n = v => (/^whatsapp/.test(pf) ? String(v ?? '').trim().replace('+', '').split(':')[0].split('@')[0] : String(v ?? '').trim().toLowerCase()); return n(a) === n(b); };
export const addedBy = (all, c, p) => Object.entries(all || {}).find(([k]) => { const [a, pf, ...id] = k.split('|'); return a === c.agent && pf === c.platform && [p.id, ...(p.aliases || [])].some(x => sameId(pf, x, id.join('|'))); })?.[1] || null;
export const addedSay = v => (v ? `Added by ${v.by || 'someone'}${v.note ? ': ' + v.note : ''}` : '');
async function whoView(A, r, el, tabs) {
  const pick = sessionStorage.getItem('ch-who') || '*';
  const cur = pick === '*' || A.agents.includes(pick) ? pick : '*';
  A.bar('');
  el.innerHTML = skHead() + `<div class="card">${skLines(4)}</div><div class="card">${skLines(5)}</div>`;
  const ags = (cur === '*' ? A.agents : [cur]).filter(a => A.mayEdit(a));
  // a second number or bot has people of its own, so it is asked too
  const links = (await linksOf(A) || []).filter(l => ags.includes(l.agent)), every = ags.flatMap(a => [a, ...links.filter(l => l.agent === a).map(l => l.name)]);
  if (!r.alive()) return;
  const [waiting, who, hand] = await Promise.all([pendingOf(A, every), each(every, a => A.ui('/channels/who', { q: { agent: a } })), A.ui('/channels/approvals-added').catch(() => ({}))]);
  if (!r.alive()) return;
  const chans = every.flatMap(a => (who[a]?.channels || []).filter(c => !isExtra(a) || links.some(l => l.name === a && l.platform === c.platform)).map(c => ({ ...c, agent: a })));
  const failed = [...new Set(every.filter(a => !who[a]).map(baseOf))];
  const names = a => A.agentName(baseOf(a)), chOf = (a, pf) => pfName(pf) + (extraNo(a) ? ' ' + extraNo(a) : '');
  A.crumb('Who can message');
  const head1 = waiting.length ? `${plural(waiting.length, 'person', 'people')} ${waiting.length === 1 ? 'waits' : 'wait'} for your answer` : 'Nobody waits for your answer';
  const since = m => (m < 60 ? Math.max(1, Math.round(m)) + ' min ago' : ago(Date.now() - m * 60000));
  const waitCard = card('People waiting', waiting.length ? `<div class="ch-rows">${waiting.map((p, i) => line(avatar(p.user_id, p.user_name || p.user_id, 32),
    `${esc(p.user_name || 'Someone')} <span class="ch-meta">${esc(p.user_id)}</span>`,
    esc(`Wants to message ${names(p.agent)} on ${chOf(p.agent, p.platform)}, ${since(p.age_minutes)}`),
    btn('Decline', { kind: A.phone() ? '' : 'ghost', act: 'decline', attrs: `data-i="${i}"` }) + btn('Approve', { kind: i ? '' : 'dark', act: 'approve', attrs: `data-i="${i}"` }), 'data-wait')).join('')}</div>`
    : empty('Nobody is waiting', 'When someone new messages a channel that asks first, they show up here', 'check', 'pos'),
  { flush: true, right: waiting.length ? btn('Decline All', { kind: 'ghost', act: 'decline-all' }) : '' });
  const person = (c, p) => line(avatar(p.id, p.name || p.id, 28), esc(p.name || p.id), esc([[p.name && p.id !== p.name ? p.id : '', ...(p.aliases || []).filter(x => x !== p.id)].filter(Boolean).join(', ') || (p.blocked ? 'Blocked' : 'Approved'), addedSay(addedBy(hand, c, p))].filter(Boolean).join('. ')),
    `<button class="txtbtn neg" type="button" data-rm="${esc(p.id)}" data-a="${esc(c.agent)}" data-p="${esc(c.platform)}">Remove Access</button>`);
  const ruleBtn = k => `<button class="btn ch-rule" type="button" data-rule="${k}" aria-haspopup="menu"><span class="ch-rule-k">Rule</span><span>${esc(ruleWord(chans[k]))}</span>${icon('down', 'chev')}</button>`;
  const bare = chans.filter(c => !c.star && !(c.rows || []).length), full = chans.filter(c => !bare.includes(c));
  const chCards = full.map(c => [c, chans.indexOf(c)]).map(([c, k]) => card(esc(`${possessive(names(c.agent))} ${chOf(c.agent, c.platform)}`),
    `<div class="ch-rows">${c.star ? line(`<span class="icbox" data-tone="cau">${icon('globe')}</span>`, esc(`Anyone can message ${names(c.agent)} here`), esc(c.starAfter || 'Strangers can use the agent and its tools'), `<button class="btn" type="button" data-unstar="${k}">Approve People First</button>`, 'data-star') : ''}
      ${(c.rows || []).map(p => person(c, p)).join('') || (c.star ? '' : `<p class="ch-quiet ch-pad">${esc(c.newPeople === 'ignored' ? 'Nobody can message it now' : 'Nobody is approved yet')}</p>`)}</div>`,
    { flush: true, right: ruleBtn(k),
      foot: PAIR_HELP[c.platform] ? `<button class="txtbtn" type="button" data-add="${k}">${icon('plus')}<span>Add a Person</span></button>` : '' }));
  // the channels with nobody approved yet share one card, a row each (audit 21 Dec: eight identical empty cards)
  const bareCard = bare.length ? card(esc(`${bare.length === 1 ? '1 channel has' : words(bare.length) + ' channels have'} nobody approved yet`), `<div class="ch-rows">${bare.map(c => { const k = chans.indexOf(c); return line(`${pfIcon(c.platform)}`, esc(`${possessive(names(c.agent))} ${chOf(c.agent, c.platform)}`), esc(c.newPeople === 'ignored' ? 'Nobody can message it now' : 'New people ask first'), ruleBtn(k) + (PAIR_HELP[c.platform] ? `<button class="btn" type="button" data-add="${k}">${icon('plus')}<span>Add a Person</span></button>` : '')); }).join('')}</div>`, { flush: true, cls: 'ch-bare' }) : '';
  el.innerHTML = head(esc(head1), !waiting.length ? '' : waiting.length === 1 ? 'Someone wants to message an agent' : 'They want to message an agent', 'Approve someone before they write and the agent answers them from their first message. A rule per channel says what happens to people you have not approved.') + ctl(tabs(waiting.length), showing(A, cur === '*' ? '' : cur))
    + (failed.length ? note(esc(`${listWords(failed.map(A.agentName))} did not answer, so ${failed.length === 1 ? 'its' : 'their'} people are missing`), 'warn', 'cau') : '')
    + waitCard + (chans.length ? (chCards.length ? `<div class="grid2 ch-who">${chCards.join('')}</div>` : '') + bareCard : failed.length ? A.fail('who can message your agents', new Error('Not every agent answered')) : card(null, empty('No channel yet', 'Connect a channel first, then choose who may message it', 'forward', 'blue', A.isAdmin() ? btn('Add a Channel', { kind: 'dark', icon: 'plus', href: A.href('channels', 'channels', 'add') }) : '')));
  el.onkeydown = null;
  el.onclick = async e => {
    const b = e.target.closest('[data-act],[data-rm],[data-unstar],[data-rule],[data-add]'); if (!b) return;
    if (b.dataset.act === 'approve') { const p = waiting[+b.dataset.i]; if (await A.act(b, () => A.h('/pairing/approve', p.agent, { body: { platform: p.platform, request_id: p.request_id, profile: p.agent } }), `${p.user_name || 'They'} can message ${names(p.agent)} now`) !== undefined) render(A, r, el); }
    if (b.dataset.act === 'who') return showMenu(A, b, { cur: cur === '*' ? '' : cur, agents: A.agents.filter(a => A.mayEdit(a)), fn: a => { sessionStorage.setItem('ch-who', a || '*'); render(A, r, el); } });
    if (b.dataset.act === 'decline') { const p = waiting[+b.dataset.i]; if (await A.act(b, () => A.ui('/channels/decline-person', { body: { agent: p.agent, platform: p.platform, id: p.user_id } }), `${p.user_name || 'They'} cannot message ${names(p.agent)}. If they write again, they ask again.`) !== undefined) render(A, r, el); }
    if (b.dataset.act === 'decline-all' && await A.confirm({ title: `Decline ${plural(waiting.length, 'request')}?`, body: 'They are not told. If they write again, they ask again.', yes: 'Decline All' })
      && await A.act(b, () => Promise.all([...new Set(waiting.map(p => p.agent))].map(a => A.h('/pairing/clear-pending', a, { body: {} }))), 'Declined') !== undefined) render(A, r, el);
    if (b.dataset.rm && await A.confirm({ title: 'Remove their access?', body: 'They can no longer message this agent here. They can ask again.', yes: 'Remove Access' })) {
      const j = await A.act(b, () => A.ui('/channels/remove-person', { body: { agent: b.dataset.a, platform: b.dataset.p, id: b.dataset.rm } }));
      if (j) { A.toast(j.restart ? 'Removed. It applies once the agent restarts.' : 'Removed'); render(A, r, el); }
    }
    if (b.dataset.unstar) { const c = chans[+b.dataset.unstar]; if (await A.act(b, () => A.ui('/channels/remove-person', { body: { agent: c.agent, platform: c.platform, id: '*' } }), 'Saved. New people now ask first.') !== undefined) render(A, r, el); }
    if (b.dataset.rule) {
      const c = chans[+b.dataset.rule], now = ruleKey(c);
      A.popover(b, RULES.map(([v, l, n]) => ({ label: l, note: n, on: v === now, run: async () => { if (v !== now && await setRule(A, c.agent, c.platform, v, c)) render(A, r, el); } })), { role: 'listbox' });
    }
    if (b.dataset.add) addPerson(A, r, el, chans, chans[+b.dataset.add]);
  };
}

function addPerson(A, r, el, chans, c) {
  const opts = chans.map((x, i) => [String(i), `${possessive(A.agentName(baseOf(x.agent)))} ${pfName(x.platform)}${extraNo(x.agent) ? ' ' + extraNo(x.agent) : ''}`]).filter(([i]) => PAIR_HELP[chans[+i].platform]);
  const help = x => PAIR_HELP[x.platform];
  const body = `<p class="ch-quiet">Approve someone before they message, so the agent answers them from their first message</p><div class="ch-form">
    ${pickField({ name: 'ch', label: 'Channel', value: String(chans.indexOf(c)), options: opts })}
    ${field({ name: 'id', label: help(c)[0], placeholder: help(c)[1], hint: help(c)[2] })}
    ${field({ name: 'name', label: 'Name', placeholder: 'Rina Putri' })}
    ${field({ name: 'note', label: 'Note', placeholder: 'Sales team, Jakarta' })}</div>`;
  const d = drawerOf(A, { title: 'Add a person', body, foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Add Person', { kind: 'dark', act: 'add' })}` });
  const bd = d.querySelector('.drawer-body');
  wireSelects(A, bd, { ch: opts }, (k, v) => { const h = help(chans[+v]), f = bd.querySelector('[name="id"]').closest('.field'); f.querySelector('span').textContent = h[0]; f.querySelector('input').placeholder = h[1]; f.querySelector('.field-msg').textContent = h[2]; });
  d.querySelector('[data-act="add"]').onclick = async e => {
    const x = chans[+selVal(bd, 'ch')], id = bd.querySelector('[name="id"]'), nm = bd.querySelector('[name="name"]');
    const bad = (inp, m) => { const f = inp.closest('.field'); f.classList.add('bad'); inp.setAttribute('aria-invalid', 'true'); f.querySelector('.field-msg').textContent = m; inp.focus(); };
    bd.querySelectorAll('.field.bad').forEach(f => { f.classList.remove('bad'); f.querySelector('[aria-invalid]')?.removeAttribute('aria-invalid'); });
    if (!id.value.trim()) return bad(id, `Type their ${help(x)[0].toLowerCase()}`);
    if (!nm.value.trim()) return bad(nm, 'Give their name, so everyone knows who it is');
    if (await A.act(e.currentTarget, () => A.ui('/channels/approve-person', { body: { agent: x.agent, platform: x.platform, id: id.value.trim(), name: nm.value.trim(), note: bd.querySelector('[name="note"]').value.trim() } }), `${nm.value.trim()} can message ${A.agentName(baseOf(x.agent))} now`) !== undefined) { A.closeDrawer(); render(A, r, el); }
  };
}

// ---------------------------------------------------------------- Add a channel
let TYPED = null; // what was typed for a channel, carried over once when only the agent changes; kept in this page alone
async function addFlow(A, r, el, pf, agent) {
  const base = A.href('channels', 'channels');
  A.crumb('Add a channel');
  bar(A, { buttons: btn('Cancel', { href: base }) });
  if (!A.isAdmin()) { el.innerHTML = card(null, empty('Only admins add channels', 'Ask an admin of this aqeelOS to connect one', 'key', 'cau')); return; }
  if (!el.querySelector('.ch-ags')) el.innerHTML = skHead() + `<div class="card">${skLines(6)}</div>`;
  const have = await A.ui('/channels').catch(() => null);
  if (!r.alive()) return;
  // which channels each agent has; unknown (the list did not load) says nothing rather than "No channel yet"
  const chans = a => (have?.channels || []).filter(c => c.agent === a), silent = a => !have || (have.failed || []).includes(a);
  const saved = sessionStorage.getItem('ch-add-agent');
  // a second number or bot (default--whatsapp-2) is set up as itself, never as the agent's first one
  const extra = isExtra(agent) && A.agents.includes(baseOf(agent)) ? agent : '';
  const ag = extra || A.agents.includes(agent) ? agent : A.agents.includes(saved) ? saved : A.agents.find(a => !silent(a) && !chans(a).length) || A.agents[0];
  const agents = say => `<div class="ch-ags" role="radiogroup" aria-label="Which agent answers here">${A.agents.map(a => `<button class="ch-ag" type="button" role="radio" aria-checked="${a === ag}" data-ag="${esc(a)}">${A.av(a, 32)}<span class="two"><span>${esc(A.agentName(a))}</span><small>${esc(say(a))}</small></span>${a === ag ? icon('check') : ''}</button>`).join('')}</div>`;
  let list;
  try { const j = await A.h('/messaging/platforms', ag); list = (j.platforms || j || []).filter(p => !['api_server', 'webhook'].includes(p.id)); }
  catch (e) { if (r.alive()) el.innerHTML = A.fail('the channels this agent can use', e); return; }
  if (!r.alive()) return;
  const p = list.find(x => x.id === pf);
  if (!p) {
    // step 1: which agent, which channel
    const has = a => (silent(a) ? '' : listWords([...new Set(chans(a).map(c => pfName(c.id, c.name)))]) || 'No channel yet');
    el.innerHTML = head('Pick an agent and a channel', 'It takes about 2 minutes', 'Pick the agent, then the channel people will use to message it. A test checks the settings and saves nothing. Save turns the channel on.')
      + '<div class="ch-flow ch-narrow">' + card('Which agent answers here?', `<div class="card-body">${agents(has)}</div>`, { flush: true, right: tag('Step 1 of 3', 'blue') })
      + card(esc(`Pick a channel for ${A.agentName(ag)}`), `
        <div class="ch-pick-grid">${list.map(x => `<a class="ch-pick" href="${base}/add/${esc(x.id)}/${esc(ag)}">${pfIcon(x.id)}<span class="two"><span>${esc(pfName(x.id, x.name))}</span><small>${esc(x.configured ? 'Set up already. Open it to change it.' : PF[x.id]?.say || x.description || 'Connect it to this agent')}</small></span></a>`).join('')}<a class="ch-pick" href="${A.href('chat', ag)}">${pfIcon("web")}<span class="two"><span>Web chat</span><small>The chat in aqeelOS. Always on, nothing to set up.</small></span></a></div>`,
      { flush: true }) + '</div>';
    el.onclick = e => { const b = e.target.closest('[data-ag]'); if (b && b.dataset.ag !== ag) { sessionStorage.setItem('ch-add-agent', b.dataset.ag); addFlow(A, r, el).then(() => el.querySelector('[data-ag][aria-checked="true"]')?.focus()); } };
    return;
  }
  const name = pfName(p.id, p.name) + (extra ? ' ' + extraNo(extra) : ''), agName = A.agentName(baseOf(ag)), title = `${name} for ${agName}`;
  const envs = p.env_vars || [];
  const fld = (e, o = {}) => field({ name: e.key, label: o.label || e.prompt || e.key, type: e.is_password ? 'password' : 'text', placeholder: e.is_set ? (e.redacted_value || 'Saved. Leave empty to keep it.') : o.ph || '', hint: o.hint || e.description || '', attrs: e.is_password ? 'autocomplete="new-password"' : '' });
  // a token field with its test beside it. Only the services that say who a token belongs to can be asked before it is saved
  const TOKENS = { telegram: 'TELEGRAM_BOT_TOKEN', slack: 'SLACK_BOT_TOKEN', discord: 'DISCORD_BOT_TOKEN' }, tokKey = TOKENS[p.id];
  const testRow = l => btn(l, { act: 'test' });
  const tokFld = (e, o = {}) => `<div class="field"><span id="lb-${esc(e.key)}">${esc(o.label || e.prompt || e.key)}</span><div class="ch-tokrow"><input class="input" id="f-${esc(e.key)}" name="${esc(e.key)}" type="password" autocomplete="new-password" placeholder="${esc(e.is_set ? e.redacted_value || 'Saved. Leave empty to keep it.' : o.ph || '')}" aria-labelledby="lb-${esc(e.key)}">${testRow('Test the Token')}</div><small class="field-msg">${esc(alone(`${dot(o.hint || e.description || '')} The test checks the token and saves nothing.`))}</small></div><p class="ch-check" role="status" hidden></p>`;
  const env = k => envs.find(e => e.key === k) || { key: k, prompt: k };
  // a channel that is set up already shows the rule it has now, so saving a new token never looks like changing it
  const w = p.configured ? await A.ui('/channels/who', { q: { agent: ag } }).then(d => (d.channels || []).find(c => c.platform === p.id), () => null) : null;
  if (!r.alive()) return;
  const rule0 = w ? ruleKey(w) : 'ask', rulePick = pickField({ name: 'rule', label: 'Who can send', value: rule0, options: RULES });
  let bodyHtml = '', people = '', adv = '', wa = false;
  if (p.id === 'telegram') { bodyHtml = '<h4 class="ch-sub">Make the bot in BotFather</h4>' + steps([{ say: 'Open BotFather in Telegram and send /newbot' }, { say: 'Give the bot a name people see, then a username that ends in bot' }, { say: 'BotFather answers with a token. Copy it and paste it below.' }, { say: 'Send /setprivacy and choose Disable, so the bot reads group messages' }])
    + `<div class="ch-row-btn">${btn('Open BotFather', { href: 'https://t.me/BotFather', blank: 1, icon: 'external' })}</div>`
    + tokFld(env('TELEGRAM_BOT_TOKEN'), { label: 'Bot token', ph: '123456789:AAE...', hint: 'BotFather sends it after /newbot' }), people = rulePick
    + fld(env('TELEGRAM_ALLOWED_USERS'), { label: 'People who may message it now', ph: '123456789, 987654321', hint: 'Telegram user ids, comma separated. Anyone else asks first.' }), adv = fold('Advanced', p.ingress_url || p.webhook_url ? 'The webhook address' : 'The webhook address. Telegram needs none', `<div class="card-body"><div class="field"><span>Webhook address</span>${p.ingress_url || p.webhook_url ? copyBox(p.ingress_url || p.webhook_url) : '<p class="ch-quiet">None needed. The agent asks Telegram for new messages itself, so nothing points at this box.</p>'}<small class="field-msg">${p.ingress_url || p.webhook_url ? 'Telegram sends new messages to it. Save sets it for you.' : ''}</small></div></div>`); }
  else if (p.id === 'whatsapp') {
    bodyHtml = `<div class="seg" role="tablist" aria-label="Which number" data-seg="wamode"><button type="button" data-v="bot" aria-selected="true">A number for the agent</button><button type="button" data-v="self-chat" aria-selected="false">My own number</button></div>
      <div class="ch-qr"><div class="ch-qr-box"><div class="ch-qr-img" id="wa-qr">${skLines(3)}</div><p class="ch-qr-t" id="wa-t" aria-live="polite"></p></div>${steps([{ say: 'Open WhatsApp on the phone with the number' }, { say: 'Go to Linked devices and tap Link a device' }, { say: 'Point the phone at this code' }])}</div>`;
    people = fld(env('WHATSAPP_ALLOWED_USERS'), { label: 'Allowed numbers', ph: '6281234567890', hint: 'With the country code, comma separated. Anyone else asks first.' });
    wa = true;
  } else if (p.id === 'slack') { bodyHtml = steps([{ say: 'Create a Slack app at api.slack.com/apps and install it to your workspace' }, { say: 'Turn on Socket Mode and make an app token with connections:write' }, { say: 'Copy the bot token and the app token below' }])
    + `<div class="ch-row-btn">${btn('Open Slack Apps', { href: 'https://api.slack.com/apps', blank: 1, icon: 'external' })}</div>`
    + fld(env('SLACK_BOT_TOKEN'), { label: 'Bot token', ph: 'xoxb-...', hint: 'Under OAuth and Permissions' }) + fld(env('SLACK_APP_TOKEN'), { label: 'App token', ph: 'xapp-...', hint: 'Under Basic Information, App-Level Tokens. The test checks both tokens and saves nothing.' })
    + `<div class="ch-row-btn">${testRow('Test the Tokens')}</div><p class="ch-check" role="status" hidden></p>`; people = rulePick
    + fld(env('SLACK_ALLOWED_USERS'), { label: 'Member ids who may message it now', ph: 'U0123ABCD', hint: 'In Slack, open a profile and choose Copy member ID' }); }
  else {
    bodyHtml = envs.map(e => (e.key === tokKey ? tokFld(e) : fld(e))).join('') + (p.ingress_url ? `<div class="field"><span>Callback address</span>${copyBox(p.ingress_url)}<small class="field-msg">Paste it in the provider's webhook settings</small></div>` : '')
      // the other kinds cannot be asked before they are saved: what is saved now can be tested, and a new one once it is saved
      + (!tokKey && p.configured ? `<div class="ch-row-btn">${testRow('Test What Is Saved')}</div><p class="ch-check" role="status" hidden></p>` : '');
    if (PAIR_HELP[p.id]) people = rulePick;
  }
  // WhatsApp Business has steps of its own; without the server's answer the engine's plain settings stay
  const cloud = p.id === 'whatsapp_cloud' && !extra ? await A.ui('/channels/wa-cloud', { q: { agent: ag } }).catch(() => null) : null, cloudEnv = cloud ? moreEnv(envs) : [];
  if (!r.alive()) return;
  if (cloud) bodyHtml = cloudBody(cloud, cloudEnv) + (p.configured ? `<div class="ch-row-btn">${testRow('Test What Is Saved')}</div><p class="ch-check" role="status" hidden></p>` : '');
  const kind = p.id === 'email' ? 'email' : name;
  const has = a => (silent(a) ? '' : chans(a).some(c => c.id === p.id) ? (['telegram', 'slack', 'discord'].includes(p.id) ? `Has a ${name} bot already` : `Has ${kind} already`) : `No ${kind} yet`);
  const whoCard = extra ? card(null, `<div class="ch-me">${A.av(baseOf(ag), 32)}<span class="two"><span>${esc(agName)} answers here too</span><small>${esc(`A second ${placeOf(p.id)}, with chats of its own`)}</small></span></div>`, { flush: true })
    : A.phone() ? card(null, `<div class="ch-me">${A.av(ag, 32)}<span class="two"><span>${esc(A.agentName(ag))} answers here</span><small>${esc(has(ag).replace(/^[HN]/, c => 'It ' + (c === 'N' ? 'has n' : 'h')))}</small></span>${btn('Change', { act: 'agent', attrs: 'aria-haspopup="listbox"' })}</div>`, { flush: true })
    : card('Which agent answers here?', `<div class="card-body">${agents(has)}<p class="card-note ch-agnote">${tokKey ? 'Choosing an agent that has a bot already changes that bot' : `Choosing an agent that has ${esc(kind)} already changes what it has`}</p></div>`, { flush: true });
  el.innerHTML = head(esc(title), esc(p.configured ? 'Saving replaces its settings' : `So people can message ${agName} there`))
    + `<div class="ch-flow ch-narrow">${whoCard}${card(wa ? 'Link the phone' : { telegram: 'Connect the bot', discord: 'Connect the bot', slack: 'Connect the app', whatsapp_cloud: cloud && 'Connect the number' }[p.id] || 'Fill in the settings', cloud ? `<div class="ch-cloud">${bodyHtml}</div>` : `<div class="ch-form">${bodyHtml}</div>`, { right: tag('Step 2 of 3', 'blue') })}${people ? card('Who can message it', `<div class="ch-form">${people}</div>`) : ''}${adv ? `<div>${adv}</div>` : ''}
      <div class="ch-foot">${btn('Back', { act: 'back', icon: 'left' })}<span class="grow"></span>${wa ? btn('Test', { act: 'test', attrs: 'disabled title="Link the phone first."' }) : ''}${btn(wa ? 'Done' : 'Save', { kind: 'dark', act: 'save' })}</div></div>`;
  if (TYPED?.pf === p.id) for (const [k, v] of Object.entries(TYPED.vals)) { const i = el.querySelector(`[name="${k}"]`); if (i) i.value = v; }
  TYPED = null;
  const toAgent = a => { if (a === ag) return; TYPED = { pf: p.id, vals: { ...envOut(), ...(cloud ? Object.fromEntries(CLOUD.map(([k]) => [k, val(k)])) : {}) } }; sessionStorage.setItem('ch-add-agent', a); A.go(`${base}/add/${encodeURIComponent(p.id)}/${encodeURIComponent(a)}`); };
  wireSelects(A, el, { rule: RULES });
  const val = k => el.querySelector(`[name="${k}"]`)?.value.trim() || '';
  const bad = (k, m) => { const i = el.querySelector(`[name="${k}"]`), f = i.closest('.field'); f.classList.add('bad'); i.setAttribute('aria-invalid', 'true'); f.querySelector('.field-msg').textContent = m; i.focus(); return false; };
  const clear = () => el.querySelectorAll('.field.bad').forEach(f => { f.classList.remove('bad'); f.querySelector('[aria-invalid]')?.removeAttribute('aria-invalid'); });
  const check = () => {
    clear();
    if (p.id === 'telegram') { const t = val('TELEGRAM_BOT_TOKEN'); if (!t && !env('TELEGRAM_BOT_TOKEN').is_set) return bad('TELEGRAM_BOT_TOKEN', 'Paste the token from BotFather'); if (t && !/^\d+:[A-Za-z0-9_-]{30,}$/.test(t)) return bad('TELEGRAM_BOT_TOKEN', 'That is not a bot token. It looks like 123456789:AAE and 35 more letters.'); const u = val('TELEGRAM_ALLOWED_USERS'); if (u && !u.split(/[\s,]+/).filter(Boolean).every(x => /^\d+$/.test(x))) return bad('TELEGRAM_ALLOWED_USERS', 'Telegram user ids are numbers, not @names'); }
    if (p.id === 'slack') { const t = val('SLACK_BOT_TOKEN'), a = val('SLACK_APP_TOKEN'); if (t && !t.startsWith('xoxb-')) return bad('SLACK_BOT_TOKEN', 'The bot token starts with xoxb-'); if (a && !a.startsWith('xapp-')) return bad('SLACK_APP_TOKEN', 'The app token starts with xapp-'); if (!t && !env('SLACK_BOT_TOKEN').is_set) return bad('SLACK_BOT_TOKEN', 'Paste the bot token'); if (!a && !env('SLACK_APP_TOKEN').is_set) return bad('SLACK_APP_TOKEN', 'Paste the app token'); const u = val('SLACK_ALLOWED_USERS'); if (u && !u.split(/[\s,]+/).filter(Boolean).every(x => /^[UW][A-Z0-9]{2,}$/.test(x))) return bad('SLACK_ALLOWED_USERS', 'Member ids look like U0123ABCD'); }
    for (const e of envs) if (e.required && !e.is_set && el.querySelector(`[name="${e.key}"]`) && !val(e.key)) return bad(e.key, `Fill in ${String(e.prompt || e.key).toLowerCase()}`);
    return true;
  };
  const envOut = () => Object.fromEntries(envs.map(e => [e.key, val(e.key)]).filter(([k, v]) => v && el.querySelector(`[name="${k}"]`)));
  const finish = j => {
    el.innerHTML = head(esc(`${name} is connected to ${agName}`), esc(j?.waiting ? `It starts working when ${j.waiting === 1 ? 'the reply' : j.waiting + ' replies'} in progress ${j.waiting === 1 ? 'finishes' : 'finish'}` : j?.hot_served === false ? 'It starts working once the agent restarts' : 'Send it a message to try it'))
      + card('Done', `<div class="ch-done">${steps([{ say: `${name} is saved for ${agName}`, done: 1 }, { say: 'Choose who may message it' }, { say: 'Send it a message to try it' }])}</div>`, { cls: 'ch-narrow', right: tag('Step 3 of 3', 'blue'), foot: `<div class="ch-foot">${btn('Check the Connection', { act: 'check' })}<span class="grow"></span>${btn('Who Can Message', { href: base + '/who' })}${btn('Back to Channels', { kind: 'dark', href: base })}</div>` });
  };
  // saved, and what is left stands at Meta: the address and the check word, each with its Copy
  const cloudEnd = j => {
    el.innerHTML = head(esc(`${name} is saved for ${agName}`), esc(j.on === false ? 'It could not be switched on yet. Press Check the Connection in a minute.' : cloudReady(cloud) ? 'Its settings are up to date' : 'One step is left, at Meta'))
      + card('Connect Meta to it', `<div class="ch-cloud">${cloudDone(j)}</div>`, { cls: 'ch-narrow', flush: true, right: tag('Step 3 of 3', 'blue'), foot: `<div class="ch-foot">${btn('Check the Connection', { act: 'check' })}<span class="grow"></span>${btn('Who Can Message', { href: base + '/who' })}${btn('Back to Channels', { kind: 'dark', href: base })}</div>` });
  };
  const ck = el.querySelector('.ch-check');
  let link = null, waMode = 'bot';
  el.onclick = async e => {
    const g = e.target.closest('[data-ag]'); if (g) return toAgent(g.dataset.ag);
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'back') return A.go(extra ? base : base + '/add');
    if (b.dataset.act === 'agent') { A.popover(b, A.agents.map(a => ({ label: A.agentName(a), note: has(a), av: A.av(a, 18), on: a === ag, run: () => toAgent(a) })), { role: 'listbox', title: 'Which agent answers here?' }); return; }
    if (b.dataset.act === 'check') { const j = await A.act(b, () => A.ui('/channels/check', { body: { agent: ag, platform: p.id } })); if (j) A.toast(alone(j.text || (j.connected ? `${name} answers` : `${name} did not answer`)), j.connected ? undefined : 'neg'); return; }
    if (b.dataset.act === 'test') {
      if (tokKey && !check()) return;
      // a typed token is asked about and forgotten; with nothing typed the engine tests what is saved. Nothing is saved here
      const tok = tokKey ? val(tokKey) : '';
      const j = await A.act(b, () => (tok ? A.ui('/channels/test-token', { body: { platform: p.id, token: tok, ...(val('SLACK_APP_TOKEN') ? { app: val('SLACK_APP_TOKEN') } : {}) } }) : A.h(`/messaging/platforms/${encodeURIComponent(p.id)}/test`, ag, { body: {} })));
      if (j && !ck) A.toast(alone(j.message || (j.ok === false ? 'It did not answer' : 'Checked. It answers')), j.ok === false ? 'neg' : undefined);
      if (j && ck) { ck.hidden = false; ck.dataset.tone = j.ok === false ? 'neg' : 'pos'; ck.innerHTML = icon(j.ok === false ? 'warn' : 'check') + `<span>${esc(alone(j.message || (j.ok === false ? 'It did not answer' : 'Checked. It answers')))}</span>`; }
    }
    if (b.dataset.act === 'save') {
      if (wa) {
        const nums = digits(val('WHATSAPP_ALLOWED_USERS'));
        const allowed = [...new Set(nums)].join(',');
        // a number that works already keeps its link: only the allowed numbers can be new here
        if (!link.linked()) { if (!allowed || await A.act(b, () => A.h('/messaging/platforms/whatsapp', ag, { method: 'PUT', body: { enabled: true, env: { WHATSAPP_ALLOWED_USERS: allowed } } }), 'Saved')) A.go(base); return; }
        const j = await A.act(b, () => link.apply({ mode: waMode, ...(allowed ? { allowed_users: allowed } : {}) }));
        if (j) finish(j); return;
      }
      const typed = cloud && Object.fromEntries(CLOUD.map(([k]) => [k, val(k)])), no = cloud && cloudCheck(typed, cloud.set);
      if (cloud) clear();
      if (no) return bad(...no);
      if (!cloud && !check()) return;
      const rule = selVal(el, 'rule'), P = p.id.toUpperCase(), e2 = envOut();
      if (!w) { if (rule === 'anyone') e2[P + '_ALLOW_ALL_USERS'] = 'true'; else if (rule === 'ignored') e2[P + '_DM_POLICY'] = 'allowlist'; }
      const j = await A.act(b, () => (cloud ? cloudSave(A, ag, typed, e2) : A.h('/messaging/platforms/' + p.id, ag, { method: 'PUT', body: { enabled: true, env: e2 } })));
      if (j && w && rule !== rule0) await setRule(A, ag, p.id, rule, w);
      if (j) (cloud ? cloudEnd : finish)(j);
    }
  };
  if (!wa) return;
  // WhatsApp: the guided link, step by step (channels-wa.js holds the order that never harms a link that works)
  const qr = el.querySelector('#wa-qr'), tl = el.querySelector('#wa-t'), saveB = el.querySelector('[data-act="save"]'), testB = el.querySelector('[data-act="test"]');
  const tline = t => { if (tl) tl.textContent = t; };
  let end = 0, tt = null, src = '';
  const tick = () => { clearTimeout(tt); if (!end || !qr.isConnected || !src) return; const s = Math.max(0, Math.round((end - Date.now()) / 1000));
    tline(s ? `You have ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} to scan it. The code changes by itself.` : 'The time is up'); tt = setTimeout(tick, 1000); };
  const box = (ic, title, text, button) => `<div class="ch-err">${icon(ic)}<span class="two"><span>${esc(alone(title))}</span>${text ? `<small>${esc(text)}</small>` : ''}</span>${button}</div>`;
  const again = '<button class="btn" type="button" data-again>Try Again</button>';
  const show = (state, d) => {
    if (!r.alive() || !qr.isConnected) return;
    const on = state === 'linked' || state === 'connected'; qr.closest('.ch-qr').dataset.state = state;
    for (const b of [saveB, testB]) if (b) { b.disabled = !on; b.toggleAttribute('title', !on); if (!on) b.title = 'Link the phone first'; }
    if (state !== 'code') { src = ''; clearTimeout(tt); tline(''); }
    if (state === 'wait') { if (!qr.querySelector('.sk')) qr.innerHTML = skLines(3); tline(d.status === 'installing' ? 'Preparing WhatsApp on the AI box' : 'Getting a code'); }
    if (state === 'code') {
      const u = d.qr_data_url || '/ui/qr?d=' + encodeURIComponent(d.qr_payload);
      if (u !== src) {
        src = u; qr.innerHTML = `<img src="${esc(u)}" alt="QR code to link WhatsApp" width="176" height="176">`;
        // a code that does not draw says so, never a broken picture (audit 21 Dec)
        qr.querySelector('img').onerror = () => { src = ''; qr.innerHTML = box('warn', 'The code did not load', 'The AI box could not draw it', again); tline(''); };
      }
      end = Date.parse(d.expires_at || '') || 0; tick();
    }
    if (state === 'linked') qr.innerHTML = `<div class="ch-linked">${icon('check')}<span>${esc(`Linked${d.account_phone ? ` as +${String(d.account_phone).replace(/\D/g, '')}` : ''}${d.account_name ? `, ${d.account_name}` : ''}. Press ${saveB.textContent.trim()} to use it.`)}</span></div>`;
    if (state === 'connected') qr.innerHTML = `<div class="ch-works"><span class="icbox" data-tone="pos">${icon('check')}</span><span class="two"><span>This number works</span><small>${esc(d.account?.phone ? `Linked as +${String(d.account.phone).replace(/\D/g, '')}` : `${agName} answers on it now`)}</small></span><button class="btn" type="button" data-replace>Link a Different Phone</button></div>`;
    if (state === 'failed') qr.innerHTML = box('warn', d.error || 'The link did not start', '', again);
  };
  const ob = id => '/messaging/whatsapp/onboarding/' + encodeURIComponent(id);
  link = waLink({
    prepare: replace => A.ui('/channels/whatsapp/prepare', { body: { agent: ag, replace } }),
    start: mode => A.h('/messaging/whatsapp/onboarding/start', ag, { body: { mode } }),
    status: id => A.h(ob(id), ag), cancel: id => A.h(ob(id), ag, { method: 'DELETE' }),
    apply: (id, body) => A.h(ob(id) + '/apply', ag, { body }),
    restore: (kept, force) => A.ui('/channels/whatsapp/restore', { body: { agent: ag, kept, force } }),
  }, show);
  // how it is used is only told to the engine at the end, so changing it keeps the code on screen
  el.querySelector('[data-seg="wamode"]').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; el.querySelectorAll('[data-seg="wamode"] [data-v]').forEach(x => x.setAttribute('aria-selected', x === b)); waMode = b.dataset.v; });
  qr.addEventListener('click', async e => {
    if (e.target.closest('[data-again]')) link.start({ mode: waMode });
    if (e.target.closest('[data-replace]') && await A.confirm({ title: 'Link a different phone?', body: `The phone linked now stops answering for ${agName}. Leave before you scan the new one and it comes back. Chats and approved people stay.`, yes: 'Link a Different Phone', no: 'Cancel', danger: false })) link.start({ mode: waMode, replace: true });
  });
  link.start({ mode: waMode });
  return () => { clearTimeout(tt); link.stop(); };
}
