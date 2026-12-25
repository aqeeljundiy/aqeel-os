// System › Settings (boards "Apps9 aqeelOS System Settings" and "This install"): one agent's engine settings by group,
// from the engine's own schema, saved as you change them, each with Reset when it differs from the engine's default;
// Edit as YAML, Import and Export. Below the engine's groups: this install (address, time zone, Online Code, app
// addresses, automatic updates, install window, frequent schedules, supervision), email sending, the evening summary and the
// cloud fixer. New version 23 Dec 2026: every group says its values, what shows is what the agent uses (a switch that was
// never set shows the engine's default and says so), a phone opens on the list of groups, the search also covers the whole
// install and a short fixed list of other pages, and the cloud fixer's accounts can be connected here.
// Data (old front end pages.js PAGES.settings, install-page.js, people.js mailPanel): /hapi/config[/schema|/defaults|/raw],
// /ui/install, POST /ui/install/{address,timezone,online-code,hosts,auto-update,maintenance,cadence-rule,supervision},
// /ui/mail (PUT), POST /ui/mail/test, /ui/notify-settings (PUT), /ui/cloud-fixer (PUT), POST /ui/cloud-fixer/test.
import { icon } from '../icons.js';
import { esc, words, wordsLow, when, alone, plural } from '../fmt.js';
import { head, btn, icbtn, toggle, empty, skHead, sk, tag, seg, field, fold, saveBar, stateCard, didNotLoad, tryAgain } from '../ui.js';
import { lower, dot } from './lib.js';
import { brandLogo } from '../cues.js';
import { box, rows, lead, pick, agentPick, wireMenus, copy, changesSay } from './system-lib.js';
import { accountHref, groupTitle } from './needs.js';
import { topicSvg } from '../pictures.js';
import { countsCard, countMenu, readCounts } from './usage-counts.js';

const CAT = { agent: 'Chat', model: 'Model', memory: 'Memory', compression: 'Memory', tools: 'Tools', terminal: 'Tools', browser: 'Tools', platforms: 'Channels', gateway: 'Channels', cron: 'Schedules', security: 'Safety', approvals: 'Safety', display: 'Display', voice: 'Voice', tts: 'Voice', stt: 'Voice', logging: 'Logs' };
const GROUP_PIC = { model: 'bot', chat: 'message-circle', memory: 'brain', tools: 'wrench', display: 'monitor', voice: 'mic', safety: 'shield-check', install: 'server', mail: 'mail', summary: 'moon', cloud: 'cloud-cog', counts: 'bar-chart-3' };
const OWN = [['install', 'This install'], ['mail', 'Email sending'], ['summary', 'Evening summary'], ['cloud', 'Cloud fixer'], ['counts', 'Anonymous usage']];
// what went wrong with a load, as a sentence; a bare "Server error" says nothing more than that it did not answer
const whyNot = e => (e?.message && !/^(server error|http \d+)/i.test(e.message) ? dot(e.message) : 'The server did not answer.');
const get = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
const set = (o, p, v) => { const ks = p.split('.'); let x = o; for (const k of ks.slice(0, -1)) x = (x[k] = x[k] && typeof x[k] === 'object' ? x[k] : {}); x[ks[ks.length - 1]] = v; };
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// the first sentence of what a setting does; "(e.g. ...)" is not the end of one
export const settingName = d => alone(String(d || '').trim().split(/(?<=\.)(?<!\b(?:e\.g|i\.e|vs|approx)\.)\s/)[0]);
const pretty = k => k.split('.').pop().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
// values as people say them: model ids as model names, short option codes as words
const OPTW = { low: 'Low', medium: 'Medium', high: 'High', auto: 'Automatic', en: 'English', id: 'Indonesian', off: 'Off', new: 'New steps only', all: 'Every step', ask: 'Ask first', smart: 'Ask for risky ones', DEBUG: 'Everything', INFO: 'Normal', WARNING: 'Warnings only' };
const modelWord = m => /^(claude|gpt|gemini|o\d)/i.test(String(m)) ? String(m).replace(/^claude-/, '').replace(/^gpt-/, 'GPT ').replace(/^(\w)/, c => c.toUpperCase()).replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-/g, ' ') : String(m);
// what a group's row in the list says: one or two of its values, as words. An engine setting without a sentence here is left out.
const SAY = {
  'model.default': v => (v ? `${v} for new chats` : ''), 'agent.max_turns': v => `${v} tool ${+v === 1 ? 'step' : 'steps'}`,
  'agent.reply_language': v => ({ Automatic: 'automatic language' }[v] || `${v} replies`),
  'memory.enabled': v => (v ? 'remembers facts' : 'remembers nothing new'), 'memory.memory_enabled': v => (v ? 'remembers facts' : 'remembers nothing new'), 'compression.enabled': v => (v ? 'shortens long chats' : 'keeps long chats whole'),
  'tools.web.enabled': v => (v ? 'reads web pages' : 'reads no web pages'), 'tools.terminal.enabled': v => (v ? 'runs commands' : 'runs no commands'),
  'display.show_cost': v => (v ? 'cost shown' : 'cost hidden'), 'display.tool_progress': v => ({ Off: 'tool steps hidden' }[v] || String(v).toLowerCase()),
  'voice.reply': v => (v ? 'answers voice notes with a voice note' : 'answers voice notes with text'),
  'security.redact_secrets': v => (v ? 'hides keys' : 'does not hide keys'), 'security.approval': v => ({ 'Ask first': 'asks before commands', 'Ask for risky ones': 'asks for risky commands', Off: 'never asks' }[v] || ''),
};
// list: [[key, the value in words]]
export const groupLine = list => { const l = list.filter(([k, v]) => SAY[k] && v != null).map(([k, v]) => SAY[k](v)).filter(Boolean).slice(0, 2).join(', '); return l ? l.charAt(0).toUpperCase() + l.slice(1) : ''; };
// ["1 setting is not the default", "Ada’s settings"]
export const defaultsTitle = (name, n) => [n ? `${plural(n, 'setting')} ${n === 1 ? 'is' : 'are'} not the default` : 'Every setting is the default', `${name}’s settings`];
// ["4 settings match “memory”", "In Ada’s settings"]
export const matchTitle = (q, name, own, install) => { const n = own + install; return [`${n ? plural(n, 'setting') : 'No setting'} ${n > 1 ? 'match' : 'matches'} “${q}”`, !n ? '' : !install ? `In ${name}’s settings` : own ? `${own} for ${name} and ${install} for the whole install` : 'In the settings of the whole install']; };
// a fixer account works when it is connected and its last test did not fail; an older server that sends no state only knows the sign-in
export const cfState = x => (x.state ? x.state !== 'none' : x.signedIn) ? (x.testOk === false ? 'bad' : x.state === 'limit' ? 'limit' : 'works') : x.signedIn ? 'connect' : 'signin';
export function cloudTitle(list, short) {
  const n = list.length, k = list.filter(x => /works|limit/.test(cfState(x))).length, w = short ? 'accounts' : 'cloud fixer accounts';
  if (!n) return short ? 'No account yet' : 'The cloud fixer has no account yet';
  if (n === 1) return k ? (short ? 'Its account works' : 'The cloud fixer’s account works') : (short ? 'Its account does not work yet' : 'The cloud fixer’s account does not work yet');
  return k === n ? `All ${wordsLow(n)} ${w} work` : !k ? `None of the ${wordsLow(n)} ${w} works` : `${words(k)} of ${wordsLow(n)} ${w} ${k === 1 ? 'works' : 'work'}`;
}
// settings that live on another page, found by the same search: a short fixed list, never a search of the whole app
const PAGES = [
  ['agents/memory', 'note', n => `What ${n} remembers`, 'Its notes are on Memory', 'Open Memory', 'memory notes facts remembers'],
  ['box/overview', 'server', () => 'How much memory the server uses', 'Memory, disk, backups and restarts are on the AI box pages', 'Open the AI Box', 'memory disk backups restarts server ai box'],
  ['system/teams', 'bell', () => 'Where the summary goes', 'It goes where alerts go, set on Teams', 'Open Teams', 'summary alerts teams whatsapp telegram'],
  ['system/usage', 'pulse', () => 'What each agent may spend', 'Budgets and costs are on Usage', 'Open Usage', 'usage cost costs budget tokens limit spend'],
  ['system/people', 'users', () => 'Who may do what', 'Roles, invites and limits are on People', 'Open People', 'people roles invites limits access password'],
  ['system/keys', 'key', () => 'Keys of other services', 'They are on Keys and secrets', 'Open Keys', 'keys secrets api tokens'],
  ['models', 'cpu', () => 'The accounts the agents use', 'Accounts and their order are on Models', 'Open Models', 'models accounts sign-in fallback'],
];
const TZ = (() => { try { return Intl.supportedValuesOf('timeZone'); } catch (e) { return ['Asia/Jakarta', 'Asia/Singapore', 'Europe/Stockholm', 'Europe/London', 'America/New_York', 'UTC']; } })();

export async function render(A, r, el) {
  await A.css('system');
  if (!A.isAdmin()) { el.innerHTML = `<div class="card">${empty('Only admins change settings', 'Your own profile and password are under your name, bottom left', 'settings')}</div>`; return; }
  let agent = A.agents.includes(sessionStorage.getItem('aq3-set-agent')) ? sessionStorage.getItem('aq3-set-agent') : (A.agents[0] || 'default');
  let cat = sessionStorage.getItem('aq3-set-cat') || '', adv = localStorage.getItem('aq3-set-adv') === '1', q = '';
  let S = {}, C = {}, DEF = {}, I = null, M = null, N = null, CF = null, EU = null, DF = {}, MO = [], err = null, qt = 0, bar = null;
  let U = null, asking = null;   // the agents' answers about anonymous usage: read when that group is opened, not with the page
  let mail = null;   // the email form as typed; null while nothing is typed
  let list = A.phone();   // a phone opens on the list of groups
  // search, the agent and YAML are the page's own controls: a row under the heading (the phone top bar rule).
  // The agent picker and YAML show only on an agent's groups; install-wide pages are not one agent's.
  A.bar('');
  // on a phone the agent picker takes the row and Edit as YAML moves into More, so the row never wraps (21 Dec audit round 3:
  // "Showing Donna", "Edit as YAML" and "More" wrapped two and one)
  const tools = own => `<div class="sy-toolrow"><label class="search sy-search">${icon('search')}<input type="search" id="s-q" placeholder="Search settings" aria-label="Search settings" value="${esc(q)}" autocomplete="off"></label>${own ? '' : err ? agentPick(A, agent) : A.phone() ? `${agentPick(A, agent, { cls: 'sy-fill' })}${pick('more', 'More', { icon: 'more', attrs: 'aria-label="Edit as YAML, import or export"' })}` : `${agentPick(A, agent)}<span class="grow"></span>${btn('Edit as YAML', { icon: 'doc', attrs: 'id="s-yaml"' })}${pick('more', 'More', { icon: 'more', attrs: 'aria-label="Import or export"' })}`}</div>`;
  const advSw = () => `<label class="sy-adv"><span>Advanced</span>${toggle(adv, 'id="s-adv"', 'Show advanced settings')}</label>`;
  el.addEventListener('input', e => { if (/^m-(from|host|port|user|pass)$/.test(e.target.id)) { mail = { ...mailNow(), [e.target.id.slice(2)]: e.target.value }; return mark(); } if (e.target.id !== 's-q') return; q = lower(e.target.value.trim()); clearTimeout(qt); qt = setTimeout(() => { draw(); const i = el.querySelector('#s-q'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }, 200); });
  el.innerHTML = skHead() + `<div class="sy-cfg"><div class="sy-cats">${sk(80)}${sk(70)}${sk(75)}${sk(60)}</div><section class="card"><div class="card-body">${sk(70)}${sk(55)}${sk(62)}${sk(48)}</div></section></div>`;
  const load = async () => {
    try { [S, C, DEF] = await Promise.all([A.h('/config/schema', agent), A.h('/config', agent), A.h('/config/defaults', agent).catch(() => ({}))]); err = null; }
    catch (e) { err = e; S = { fields: {} }; C = {}; }
    [I, M, N, CF, EU, DF, MO] = await Promise.all([A.ui('/install').catch(e => ({ _err: e })), A.ui('/mail').catch(e => ({ _err: e })), A.ui('/notify-settings').catch(e => ({ _err: e })), A.ui('/cloud-fixer').catch(e => ({ _err: e })), A.ui('/engine-updates').catch(() => null), A.ui('/defaults').catch(() => ({})),
      A.h('/model/options', agent).then(o => (o?.providers || []).filter(p => p.authenticated !== false).flatMap(p => (p.models || []).map(m => typeof m === 'string' ? { id: m, label: m, from: p.name } : { ...m, from: p.name }))).catch(() => [])]);
    if (r.alive()) draw();
  };
  const fields = () => Object.entries(S.fields || {}).map(([k, f]) => ({ k, ...f, group: CAT[f.category] || CAT[k.split('.')[0]] || pretty(f.category || k.split('.')[0]) })).filter(f => adv || !f.advanced || f.group !== 'Logs' || cat === 'Logs');
  // ---------- email: what is typed waits for Save
  const mailNow = () => mail || { mode: M.mode, from: M.from || '', host: M.host || '', port: String(M.port || ''), user: M.user || '', pass: '' };
  const mailChanges = () => (!mail || !M || M._err ? 0 : ['mode', 'from', 'host', 'port', 'user', 'pass'].filter(k => String(mail[k] ?? '') !== (k === 'pass' ? '' : String(M[k] ?? ''))).length);
  const mark = () => { const n = mailChanges(); if (!n) mail = null; bar?.set(n > 0, changesSay(n)); const f = el.querySelector('#m-foot'); if (f) f.closest('.card-foot').hidden = !n; };
  // the value a setting has now: its own, else the engine's default
  const now = k => { const v = get(C, k); return v === undefined ? get(DEF, k) : v; };
  const differs = f => get(C, f.k) !== undefined && get(DEF, f.k) !== undefined && !same(get(C, f.k), get(DEF, f.k));
  const mailOk = () => !!M && !M._err && (M.mode === 'smtp' ? !!(M.host && M.user) : true);
  const ownLine = id => id === 'install' ? (!I || I._err ? 'Did not load' : `${esc(host(I))}, ${esc(city(I))} time`)
    : id === 'mail' ? (!M || M._err ? 'Did not load' : !mailOk() ? 'Not set up yet' : M.mode === 'smtp' ? `Goes out through ${esc(M.user)}` : 'Goes out from the server itself')
    : id === 'summary' ? (!N || N._err ? 'Did not load' : N.daily ? 'On' : 'Off') : id === 'counts' ? 'Each agent’s own choice' : !CF || CF._err ? 'Did not load' : cloudTitle(CF.rows || [], true);
  const ownTitle = id => id === 'install' ? installTitle(I) : id === 'mail' ? (!M || M._err ? didNotLoad('Email settings') : !mailOk() ? 'Email has no mail account yet' : M.mode === 'smtp' ? `Email goes out through ${esc(M.user)}` : 'Email goes out from the server itself, and may land in spam')
    : id === 'summary' ? (!N || N._err ? didNotLoad('The evening summary') : N.daily ? 'A summary goes out every evening' : 'No summary goes out in the evening') : id === 'counts' ? 'What the makers of the engine may count' : !CF || CF._err ? didNotLoad('The cloud fixer') : cloudTitle(CF.rows || []);
  const draw = () => {
    const F = fields(), nm = esc(A.agentName(agent)), ph = A.phone(), groups = [...new Set(F.map(f => f.group))];
    const own = OWN.find(x => x[0] === cat);
    if (!own && !groups.includes(cat)) cat = err ? '' : groups[0] || 'install';
    const inOwn = OWN.find(x => x[0] === cat), diff = F.filter(differs), listing = ph && list && !q;
    // one group: its name, what it is set to now, how many settings it has
    const G = [...groups.map(g => { const gf = F.filter(f => f.group === g); return [g, g, esc(groupLine(gf.map(f => [f.k, word(f.k, now(f.k))]))), gf.length, gf.some(differs)]; }), null, ...OWN.map(([id, l]) => [id, l, ownLine(id)])];
    const two = ([, l, say, , ch]) => `<span class="two"><span>${esc(l)}</span>${say || ch ? `<small>${say}${ch ? `${say ? ', ' : ''}<span class="sy-ch">${say ? 'changed' : 'Changed'}</span>` : ''}</small>` : ''}</span>`;
    const ico = x => topicSvg(GROUP_PIC[String(x[0]).toLowerCase()] || 'settings-2');
    const half = (l, f) => l.map(x => f(x)).join(''), mine = G.slice(0, groups.length), whole = G.slice(groups.length + 1);
    const open = x => `<button type="button" data-cat="${esc(x[0])}" aria-current="${x[0] === cat && !q}">${ico(x)}${two(x)}${x[3] ? `<span class="count">${x[3]}</span>` : ''}</button>`;
    const go = l => `<section class="card sy-grps">${half(l, x => `<button type="button" data-cat="${esc(x[0])}">${ico(x)}${two(x)}${x[3] ? `<span class="count">${x[3]}</span>` : ''}${icon('right', 'chev')}</button>`)}</section>`;
    const failed = () => stateCard('', `${esc(whyNot(err))} Nothing was changed, and ${nm} keeps working with the settings it has.`, tryAgain());
    let title, sub, main, how = '';
    const about = 'Each agent has its own settings. Changes save as you make them; the engine picks them up on the next message.';
    if (q) {
      const has = t => lower(t).includes(q), hit = F.filter(f => has(f.k + ' ' + (f.description || '') + ' ' + f.group));
      const inst = I && !I._err ? installRows(A, I, EU, DF).filter(x => has(`${x.t} ${x.s}`)) : [], sum = N && !N._err && has('Send a summary every evening. 1 message with what aqeelOS did by itself that day.');
      const ml = M && !M._err && has(`How email goes out. Email sending mail smtp test ${M.user || ''}`), cl = CF && !CF._err && has('Cloud fixer accounts. The cloud fixer repairs aqeelOS’s own code.'), cn = has('Anonymous usage counts. Share statistics metrics telemetry privacy with the makers of the engine.');
      const pages = q.length < 3 ? [] : PAGES.filter(p => A.can(p[0]) && has.call(null, `${p[2](A.agentName(agent))} ${p[5]}`));
      [title, sub] = matchTitle(esc(q), nm, hit.length, inst.length + (sum ? 1 : 0) + (ml ? 1 : 0) + (cl ? 1 : 0) + (cn ? 1 : 0)); how = about;
      const openRow = (t, s, id) => `<div class="sy-set in"><span class="two"><span>${t}</span><small>${s}</small></span><span class="ctl">${btn('Open', { attrs: `data-cat="${id}"` })}</span></div>`;
      const cards = [...[...new Set(hit.map(f => f.group))].map(g => box(`${nm}, ${esc(g)}`, hit.filter(f => f.group === g).map(setRow).join(''), { flush: true })),
        inst.length ? box('The whole install, This install', inst.map(instRow).join(''), { flush: true }) : '', ml ? box('The whole install, Email sending', openRow('How email goes out', ownLine('mail'), 'mail'), { flush: true }) : '',
        sum ? box('The whole install, Evening summary', summaryRow(N, false), { flush: true }) : '', cl ? box('The whole install, Cloud fixer', openRow('Cloud fixer accounts', ownLine('cloud'), 'cloud'), { flush: true }) : '', cn ? box('The whole install, Anonymous usage', openRow('Anonymous usage counts', ownLine('counts'), 'counts'), { flush: true }) : ''].join('');
      main = (cards || pages.length ? cards : `<section class="card">${empty(`No setting matches “${esc(q)}”`, 'Try one word, like memory or model. Advanced settings show with the Advanced switch.', 'search')}</section>`)
        + (pages.length ? box('On other pages', rows(pages.map(p => ({ lead: lead(p[1]), main: esc(p[2](A.agentName(agent))), sub: esc(p[3]), right: btn(p[4], { href: A.href(...p[0].split('/')) }) })), { cls: 'sy-mid' }), { flush: true }) : '');
    } else if (listing) { [title, sub] = err ? [`${nm}’s settings did not load`, 'The settings of the whole install still work'] : defaultsTitle(nm, diff.length); }
    else if (inOwn) {
      title = ownTitle(cat); sub = cat === 'install' && I && !I._err ? `On ${esc(city(I))} time` : ''; how = cat === 'install' && I && !I._err ? 'Settings for the whole install, not one agent. Some take effect after aqeelOS restarts; it says so when they do.' : cat === 'cloud' ? 'The cloud fixer repairs aqeelOS’s own code.' : '';
      if (cat === 'counts' && !U) asking ||= readCounts(A).then(v => { U = v; asking = null; if (r.alive() && cat === 'counts') draw(); });
      const x = { install: I, mail: M, summary: N, cloud: CF }[cat];
      main = cat === 'counts' ? countsCard(A, U) : !x || x._err ? stateCard('', `${esc(whyNot(x?._err))} Nothing was changed.`, tryAgain())
        : cat === 'install' ? installCard(A, I, EU, DF) : cat === 'mail' ? mailCard(M, mailNow(), mailOk()) : cat === 'summary' ? `<section class="card">${summaryRow(N, true)}</section>` : cloudCard(A, CF);
    } else if (err) { title = `${nm}’s settings did not load`; sub = 'The settings of the whole install still work'; main = failed(); }
    else {
      const gf = F.filter(f => f.group === cat), gd = gf.filter(f => diff.includes(f));
      title = `${nm}’s ${esc(/^[A-Z][a-z]/.test(cat) ? cat[0].toLowerCase() + cat.slice(1) : cat)} settings`; sub = 'Changes save as you make them'; how = about;
      main = box(`${esc(cat)}`, gf.map(setRow).join(''), { flush: true, foot: `<span>Changes save as you make them. ${gd.length ? `${gd.length === 1 ? '1 differs' : words(gd.length) + ' differ'} from the engine’s default.` : 'All are the engine’s default.'}</span>${gd.length ? `<span class="grow"></span>${btn('Reset All', { attrs: 'id="s-reset"' })}` : ''}` });
    }
    const curL = inOwn ? inOwn[1] : cat;
    const body = listing ? `${err ? '' : `<div class="sy-catrow">${advSw()}</div>`}${groupTitle(A.agentName(agent))}${err ? failed() : go(mine)}${groupTitle('The whole install')}${go(whole)}`
      : ph ? `<div class="sy-cfg"><div class="sy-catrow">${pick('cat', q ? 'Pick a group' : curL, { cls: 'sy-fill', attrs: 'aria-label="Setting group"' })}${advSw()}</div><div class="stack">${main}</div></div>`
      : `<div class="sy-cfg"><nav class="sy-cats" aria-label="Setting groups">${advSw()}<h3>${nm}</h3>${err ? `<button type="button" data-cat="-" aria-current="${!inOwn && !q}"><span class="two"><span>All settings</span></span></button>` : half(mine, open)}<h3>The whole install</h3>${half(whole, open)}</nav><div class="stack">${main}</div></div>`;
    el.innerHTML = head(title, sub, how) + tools(!!inOwn && !q && !listing) + body;
    A.crumb(inOwn && !q && !listing ? inOwn[1] : null);
    // on a phone the way back from a group of the whole install is the list, which has the same address as the group
    if (ph) document.querySelector('#crumb .crumb-back')?.addEventListener('click', e => { e.preventDefault(); list = true; q = ''; draw(); scrollTo(0, 0); });
    const mf = el.querySelector('#m-foot'); bar = mf ? saveBar(mf, { save: b => mailSave(b), discard: () => { mail = null; draw(); } }) : null; if (bar) mark();
  };
  const word = (k, v) => v == null ? v : /(^|\.)model(\.|$)/.test(k) && typeof v === 'string' ? (MO.find(m => m.id === v)?.label || modelWord(v)) : typeof v === 'string' && OPTW[v] ? OPTW[v] : v;
  const setRow = f => {
    const v = get(C, f.k), d = get(DEF, f.k), changed = differs(f), byDef = v === undefined && d !== undefined;
    const id = 'f-' + f.k.replace(/\W/g, '-');
    let ctl;
    if (f.type === 'boolean') ctl = (byDef ? `<span class="sy-def">${d ? 'On' : 'Off'}, the default</span>` : '') + toggle(!!now(f.k), `data-k="${esc(f.k)}" data-t="bool"`, pretty(f.k));
    else if (/(^|\.)model(\.default)?$|^model\.(default|fallback|summary)/.test(f.k) && MO.length) { const cur = MO.find(m => m.id === (v ?? d)); ctl = pick('model:' + f.k, (cur?.label || v || d || 'Not set') + (v === undefined && d !== undefined ? ', the default' : '')).replace('aria-expanded="false">', 'aria-expanded="false">' + (v ?? d ? brandLogo([v ?? d, cur?.from], 16, false) : '')); }
    else if (f.type === 'select' || Array.isArray(f.options)) ctl = pick('opt:' + f.k, String(v != null ? word(f.k, v) : d !== undefined ? word(f.k, d) + ', the default' : 'Not set'));
    else if (f.type === 'number' || f.type === 'integer' || f.type === 'float') ctl = `${byDef ? '<span class="sy-def">The default</span>' : ''}<input class="input num" id="${id}" data-k="${esc(f.k)}" data-t="num" inputmode="decimal" value="${esc(v ?? d ?? '')}" placeholder="${esc(d ?? '')}">`;
    else if (f.type === 'list' || f.type === 'text' || (typeof v === 'string' && v.length > 60)) ctl = `<textarea class="input" id="${id}" rows="3" data-k="${esc(f.k)}" data-t="${f.type === 'list' ? 'list' : 'str'}">${esc(Array.isArray(v) ? v.join('\n') : v ?? '')}</textarea>`;
    else ctl = `<input class="input" id="${id}" data-k="${esc(f.k)}" data-t="str" value="${esc(v ?? '')}" placeholder="${esc(d ?? 'Not set')}">`;
    const wide = /textarea/.test(ctl), inl = f.type === 'boolean' || /class="input num"/.test(ctl);
    // the sentence leads; the raw key ("agent.max_turns") is only in the tooltip and the search, never a label
    return `<div class="sy-set${wide ? ' wide' : ''}${inl ? ' in' : ''}${changed ? ' changed' : ''}" title="${esc(f.k)}"><span class="two"><span>${esc(settingName(f.description) || pretty(f.k))}</span>${changed ? `<small><button type="button" class="txtbtn" data-reset="${esc(f.k)}">Reset to ${esc(fmtVal(word(f.k, d)))}</button></small>` : ''}</span><span class="ctl">${ctl}</span></div>`;
  };
  // a save reads the agent's settings again and puts in only what was changed here, one save after the other. The page used to send
  // back everything it had read when it opened, so an hour later it undid what was changed elsewhere (audit, 25 Dec 2026)
  let line = Promise.resolve();
  const put = (ag, change) => (line = line.catch(() => {}).then(async () => {
    const c = await A.h('/config', ag, { fresh: true }); change(c);
    await A.h('/config', ag, { method: 'PUT', body: { config: c } });
    if (ag === agent) C = c;
  }));
  const save = async (k, v, msg) => {
    const ag = agent, prev = get(C, k); set(C, k, v);
    try { await put(ag, c => set(c, k, v)); A.toast(msg || `Saved for ${A.agentName(ag)}`); }
    catch (e) { if (ag === agent) set(C, k, prev); A.toast(e.message, 'neg'); }
    draw();
  };
  el.addEventListener('click', async e => {
    const t = e.target;
    const c = t.closest('[data-cat]'); if (c) { const v = c.dataset.cat; cat = v === '-' ? '' : v; sessionStorage.setItem('aq3-set-cat', cat); q = ''; const was = list; list = false; draw(); if (was || c.closest('.stack')) scrollTo(0, 0); return; }
    const cm = t.closest('[data-cfmenu]'); if (cm) return cfMenu(A, cm, CF, again);
    const cn = t.closest('[data-cfjoin]'); if (cn) return cfJoin(A, CF, cn.dataset.cfjoin, again);
    if (t.closest('#s-yaml')) return yaml(A, agent, load);
    const um = t.closest('[data-seg="upd"] [data-v]'); if (um && um.getAttribute('aria-selected') !== 'true') { const mode = um.dataset.v; if (await A.act(null, () => A.ui('/engine-updates/mode', { body: { mode } }), mode === 'off' ? 'Automatic updates are off' : mode === 'ask' ? 'aqeelOS asks first' : 'Adaptive updates are on') !== undefined) { EU = { ...EU, mode }; draw(); } return; }
    const a = t.closest('#s-adv'); if (a) { adv = !adv; localStorage.setItem('aq3-set-adv', adv ? '1' : '0'); return draw(); }
    const sw = t.closest('.sw[data-t="bool"]'); if (sw) return save(sw.dataset.k, sw.getAttribute('aria-checked') !== 'true');
    const rs = t.closest('[data-reset]'); if (rs) return save(rs.dataset.reset, structuredClone(get(DEF, rs.dataset.reset)), 'Back to the engine’s default');
    if (t.closest('#s-reset')) {
      const gd = fields().filter(f => f.group === cat && differs(f));
      if (!await A.confirm({ title: `Reset ${gd.length === 1 ? 'one setting' : wordsLow(gd.length) + ' settings'} in ${cat}?`, body: `They go back to the engine’s default for ${A.agentName(agent)}`, yes: 'Reset', no: 'Keep', danger: false })) return;
      try { await put(agent, c => gd.forEach(f => set(c, f.k, structuredClone(get(DEF, f.k))))); A.toast('Reset to the engine’s default'); } catch (x) { A.toast(x.message, 'neg'); }
      return draw();
    }
    const ia = t.closest('[data-inst]'); if (ia) return install(A, ia, I, load);
    if (t.closest('#m-test')) { if (mailChanges()) return A.toast('Save the change first. The test uses what is saved.', 'neg'); const to = el.querySelector('#m-to')?.value.trim(); if (!to) return A.toast('Type an address to send the test to', 'neg'); return A.act(t.closest('#m-test'), () => A.ui('/mail/test', { method: 'POST', body: { to } }), 'Test sent. Check the inbox and the spam folder.'); }
        const ns = t.closest('#n-daily'); if (ns) { const on = ns.getAttribute('aria-checked') !== 'true'; if (await A.act(ns, () => A.ui('/notify-settings', { method: 'PUT', body: { daily: on } }), on ? 'The evening summary is on' : 'The evening summary is off') !== undefined) { N = { ...N, daily: on }; draw(); } }
  });
  el.addEventListener('change', e => {
    const x = e.target.closest('[data-k]'); if (!x || x.classList.contains('sw')) return;
    let v = x.value; if (x.dataset.t === 'num') { if (v.trim() === '') v = null; else if (!isFinite(+v)) return A.toast('Use a number', 'neg'); else v = +v; }
    if (x.dataset.t === 'list') v = v.split('\n').map(s => s.trim()).filter(Boolean);
    save(x.dataset.k, v);
  });
  wireMenus(A, el, (n, b) => {
    if (n === 'agent') return A.agents.map(a => ({ label: A.agentName(a), av: A.av(a, 20), on: a === agent, run: () => { agent = a; sessionStorage.setItem('aq3-set-agent', a); load(); } }));
    if (n === 'cat') { const pickCat = id => () => { list = false; cat = id; sessionStorage.setItem('aq3-set-cat', cat); q = ''; draw(); };
      return [{ label: 'All Groups', icon: 'back', run: () => { list = true; q = ''; draw(); } }, '-', ...(err ? [] : [{ head: `${A.agentName(agent)}` }, ...[...new Set(fields().map(f => f.group))].map(g => ({ label: g, on: g === cat && !q, run: pickCat(g) })), '-']), { head: 'The whole install' }, ...OWN.map(([id, l]) => ({ label: l, on: id === cat && !q, run: pickCat(id) }))]; }
    if (n === 'more') return [...(A.phone() ? [{ label: 'Edit as YAML', icon: 'doc', run: () => yaml(A, agent, load) }] : []), { label: 'Import a YAML File', icon: 'upload', run: () => importYaml(A, agent, load) }, { label: 'Export as YAML', icon: 'down', run: () => exportYaml(A, agent) }];
    if (n.startsWith('model:')) { const k = n.slice(6); return [...new Set(MO.map(m => m.from))].flatMap((g, i) => [...(i ? ['-'] : []), { head: g }, ...MO.filter(m => m.from === g).map(m => ({ label: m.label || m.id, av: brandLogo([m.id, m.from], 16, false), on: get(C, k) === m.id, run: () => save(k, m.id, `New chats start with ${m.label || m.id}`) }))]); }
    if (n.startsWith('opt:')) { const k = n.slice(4), f = S.fields[k]; return (f.options || []).map(o => ({ label: String(word(k, o)), on: same(get(C, k), o), run: () => save(k, o) })); }
    if (n === 'tz') return TZ.filter(z => /^(Asia|Europe|America|Australia|Africa|Pacific)\//.test(z) || z === 'UTC').map(z => ({ label: z, on: z === (I.timezone.zone || I.timezone.box), run: () => A.act(null, () => A.ui('/install/timezone', { method: 'POST', body: { zone: z } }), `Times now show in ${z}`).then(v => v !== undefined && load()) }));
    if (n === 'money') return [['IDR', 'Rupiah'], ['USD', 'US dollars']].map(([v, l]) => ({ label: l, on: DF.currency ? DF.currency === v : v === 'IDR', run: async () => { const d = await A.act(null, () => A.ui('/defaults', { method: 'POST', body: { currency: v } }), `Costs show in ${l} for people who have not picked`); if (d !== undefined) { DF = d; A.defaultCurrency?.(v); draw(); } } }));
    if (n.startsWith('count:')) return countMenu(A, U, n.slice(6), (a, v) => { U = { ...U, [a]: v }; if (r.alive()) draw(); });
    if (n === 'mode') return [['direct', 'From the server'], ['smtp', 'Through a mail account']].map(([v, l]) => ({ label: l, on: mailNow().mode === v, run: () => { mail = { ...mailNow(), mode: v }; draw(); } }));
  });
  const mailSave = async b => { const m = mailNow();
    const v = await A.act(b, () => A.ui('/mail', { method: 'PUT', body: { mode: m.mode, from: m.from, host: m.host, port: m.port, user: m.user, pass: m.pass || undefined } }), 'Email settings are saved');
    if (v !== undefined) { mail = null; load(); } return v !== undefined; };
  // the cloud fixer answers a save with its new list; a test changes what the list says
  const again = async v => { CF = v || await A.ui('/cloud-fixer', { fresh: true }).catch(e => ({ _err: e })); if (r.alive()) draw(); };
  await load();
}

const fmtVal = v => v === true ? 'on' : v === false ? 'off' : v == null || v === '' ? 'empty' : Array.isArray(v) ? (v.length ? v.join(', ') : 'empty') : String(v).length > 24 ? String(v).slice(0, 24) + '…' : String(v);
const host = I => String(I.address?.url || '').replace(/^https?:\/\//, ''), city = I => String(I.timezone?.zone || I.timezone?.box || 'UTC').split('/').pop().replace(/_/g, ' ');
const installTitle = I => !I || I._err ? didNotLoad('This install') : esc(host(I));

// ---------- this install
// one row: a switch or a tag stays beside its words on a phone, other controls go under them
const instRow = ({ t, s, ctl }) => `<div class="sy-set${/^<(button[^>]*role="switch"|span class="tag)/.test(ctl) ? ' in' : ''}"><span class="two"><span>${t}</span><small>${s}</small></span><span class="ctl">${ctl}</span></div>`;
// the money of people who picked none. The old design knew more currencies: one of those saved here shows in dollars, and it says so
export const moneyWord = c => (!c || c === 'IDR' ? 'Rupiah' : c === 'USD' ? 'US dollars' : `${c}, shown in US dollars`);
function installRows(A, I, EU, DF) {
  const row = (t, s, ctl) => ({ t, s, ctl });
  const sw = (k, on, lbl, dis) => toggle(on, `data-inst="${k}"${dis ? ' disabled' : ''}`, lbl);
  const H = I.hosts || {}, mw = I.maintenance || {};
  return [
    row('Address', I.address.local ? 'Only this computer reaches it now. Set the address people open it at.' : 'Where people open aqeelOS. Invite links and emails use it.', `<span class="sy-val">${esc(I.address.url)}</span>${btn('Change', { attrs: 'data-inst="address"' })}`),
    row('Time zone', `Schedules and times in the app use it. The AI box itself runs on ${esc(I.timezone.box || 'UTC')}.`, pick('tz', I.timezone.zone || I.timezone.box || 'UTC')),
    row('Costs show in', 'For people who have not picked a currency. Everyone picks their own under their name, in Preferences.', pick('money', moneyWord(DF?.currency))),
    row('Online Code', I.onlineCode.from === 'env' ? 'Set in this install’s environment, so it can’t be changed here' : 'Code opens on its own address, so you can use it from your phone. aqeelOS restarts to apply it', sw('online-code', I.onlineCode.on, 'Online Code', I.onlineCode.from === 'env')),
    row('App addresses', esc(['Code at ' + (H.codeHost?.value || ''), 'previews at ' + (H.codePreviewHost?.value || ''), 'live apps at ' + (H.liveDomain?.value || '')].join(', ')), btn('Change', { attrs: 'data-inst="hosts"' })),
    // the same three choices as the AI box's Updates page, saved to the same place
    EU?.mode ? row('Automatic updates', `${{ off: 'Nothing installs by itself', ask: 'aqeelOS asks you before it installs a new version', adaptive: 'New versions install by themselves in the install window, and roll back if a channel breaks' }[EU.mode] || 'Updates follow the AI box'}. This is the same choice as on Updates.`.trim(), seg('upd', [['off', 'Off'], ['ask', 'Ask me first'], ['adaptive', 'Adaptive']], EU.mode, 'Automatic updates'))
      : row('Automatic updates', I.autoUpdate.last ? `The last update came ${esc(new Date(I.autoUpdate.last).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }))}` : 'New versions install by themselves in the install window', sw('auto-update', I.autoUpdate.on, 'Automatic updates')),
    row('Install window', `${esc(dot(mw.text || `${mw.from} to ${mw.to}`))} Updates and engine reloads wait for it, so no reply is cut off.`, btn('Change', { attrs: 'data-inst="maintenance"' })),
    row('Frequent schedules', 'Asks before an agent makes a schedule that runs more than once an hour', sw('cadence-rule', I.cadenceRule.on, 'Frequent schedules rule')),
    row('Team view', (I.supervision.on ? 'The main agent can review everyone’s chats for admins, and the team sees a note in the chat' : 'Admins can still read members’ chats, without changing them. Each look is written down, and an admin’s own chats stay private.'),
      `${I.supervision.recent?.length ? btn('Who Looked', { attrs: 'data-inst="looks"' }) : ''}${sw('supervision', I.supervision.on, 'Team view')}`),
    row('Engine', I.engine?.state === 'ok' ? 'It answers. Its version and uptime are on Health.' : esc(alone(I.engine?.why || 'It does not answer')), I.engine?.state === 'ok' ? tag('Running', 'pos') : tag('Down', 'neg')),
  ];
}
const LOOKED = { overview: 'looked at who chats how much', list: 'read the list of chats', read: 'read a chat', where: 'looked up people’s folders', opened: 'opened a chat', 'opened private agent': 'opened a private agent' };
const installCard = (A, I, EU, DF) => box('This install', installRows(A, I, EU, DF).map(instRow).join(''), { flush: true, foot: `<span>Memory, disk, backups and restarts are in the AI box section</span><span class="grow"></span><a class="lnk" href="${A.href('box', 'overview')}">Open the AI Box</a>` });
async function install(A, b, I, again) {
  const k = b.dataset.inst;
  if (k === 'looks') return void A.drawer({ title: 'Who looked at chats', sub: 'The last 10 times, newest first', label: 'Who looked at chats', body: rows(I.supervision.recent.map(e => ({ lead: lead('eye'), main: esc(`${e.who || 'Someone'} ${LOOKED[e.action] || 'looked at chats'}`), sub: esc([e.person, e.agent && A.agentName(e.agent), when(e.at)].filter(Boolean).join(', ')) }))) });
  if (b.classList.contains('sw')) { const on = b.getAttribute('aria-checked') !== 'true'; const v = await A.act(b, () => A.ui('/install/' + k, { method: 'POST', body: { on } }), on ? 'Turned on' : 'Turned off'); if (v !== undefined) { if (v?.restart) A.toast('Saved. aqeelOS restarts to apply it'); again(); } return; }
  if (k === 'address') {
    const f = await A.form({ title: 'The address of this install', sub: 'The full address people open, like https://ai.example.com. aqeelOS checks that it reaches this install', fields: [{ name: 'url', label: 'Address', value: I.address.url, required: true }], yes: 'Check and Save' });
    if (!f) return;
    const v = await A.act(null, () => A.ui('/install/address', { method: 'POST', body: { url: f.url } })); if (!v) return;
    if (v.saved) { A.toast(`The address is ${v.url}`); return again(); }
    if (await A.confirm({ title: 'The address did not answer', body: `${dot(v.check?.why || 'It did not reach this install')} Save it anyway if the domain is still being set up.`, yes: 'Save Anyway', no: 'Cancel', danger: false }) && await A.act(null, () => A.ui('/install/address', { method: 'POST', body: { url: f.url, anyway: true } }), 'Saved without the check') !== undefined) again();
  }
  if (k === 'hosts') {
    const H = I.hosts || {}, keys = Object.entries(H);
    const f = await A.form({ title: 'App addresses', sub: 'Host names for Code, its previews and the live apps. aqeelOS restarts to apply them', fields: keys.map(([k2, h]) => ({ name: k2, label: { codeHost: 'Code', codePreviewHost: 'Code previews', liveDomain: 'Live apps' }[k2] || k2, value: h.value, hint: h.from === 'env' ? `Set by ${h.env} in the environment` : '' })), yes: 'Save' });
    if (f && await A.act(null, () => A.ui('/install/hosts', { method: 'POST', body: Object.fromEntries(keys.filter(([k2, h]) => h.from !== 'env' && f[k2] !== h.value).map(([k2]) => [k2, f[k2]])) }), 'Saved. aqeelOS restarts to apply them') !== undefined) again();
  }
  if (k === 'maintenance') {
    const m = I.maintenance || {};
    const f = await A.form({ title: 'Install window', sub: `Updates and engine reloads wait for these hours, in ${m.tz || 'the install’s time zone'}`, fields: [{ name: 'from', label: 'From', value: m.from, required: true, hint: 'Like 00:00' }, { name: 'to', label: 'To', value: m.to, required: true }], yes: 'Save' });
    if (f && await A.act(null, () => A.ui('/install/maintenance', { method: 'POST', body: { from: f.from, to: f.to, tz: m.tz } }), 'Saved') !== undefined) again();
  }
}

// ---------- email sending
function mailCard(M, m, ok) {
  const smtp = m.mode === 'smtp';
  // the chip says what we know: set up, or not set up yet; a test is what proves it works
  return box('How email goes out', `<div class="form">
    <div class="field"><span>Send</span>${pick('mode', smtp ? 'Through a mail account' : 'From the server')}<small class="card-note">${smtp ? 'Reliable: mail goes out through your own account' : 'Free, and may land in spam. A mail account is more reliable.'}</small></div>
    <label class="field"><span>Send from</span><input class="input" id="m-from" value="${esc(m.from)}"></label>
    ${smtp ? `<div class="grid2"><label class="field"><span>Server</span><input class="input" id="m-host" value="${esc(m.host)}" placeholder="smtp.gmail.com"></label><label class="field"><span>Port</span><input class="input" id="m-port" inputmode="numeric" value="${esc(m.port)}" placeholder="587"></label></div>
    <div class="grid2"><label class="field"><span>Username</span><input class="input" id="m-user" value="${esc(m.user)}" autocomplete="off"></label><label class="field"><span>Password</span><input class="input" id="m-pass" type="password" autocomplete="new-password" value="${esc(m.pass)}" placeholder="${M.hasPass ? 'Saved. Type to replace it.' : 'An app password'}"></label></div>
    <p class="card-note" style="margin:0">For Gmail, turn on two-step sign-in, make an app password and use smtp.gmail.com on port 587</p>` : ''}</div>`,
  { right: ok ? tag(M.mode === 'smtp' ? 'Account set' : 'Server', 'grey') : tag('Not set up', 'cau'), foot: '<div class="sy-save-in" id="m-foot"></div>' })
    + box('Send a test', `<div class="sy-test"><label class="field"><span>Send a test to</span><input class="input" id="m-to" type="email" placeholder="you@example.com"></label>${btn('Send a Test Email', { icon: 'send', attrs: 'id="m-test"' })}</div>`);
}

// ---------- the evening summary: one switch; the search leaves out where it goes, which it shows as another page
const summaryRow = (N, where) => `<div class="sy-set in"><span class="two"><span>Send a summary every evening</span><small>1 message with what aqeelOS did by itself that day${where ? '. It goes where alerts go, set on Teams.' : ''}</small></span><span class="ctl">${toggle(!!N.daily, 'id="n-daily"', 'Evening summary')}</span></div>`;

// ---------- the cloud fixer: the Claude accounts that repair aqeelOS's own code (cloud-fixer.mjs). An account needs a sign-in on
// Models and one routine on claude.ai, whose id and token are pasted here once; the token never comes back to the browser.
const NTH = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'];
function cloudCard(A, CF) {
  const l = CF.rows || [];
  if (!l.length) return stateCard('No Claude account yet', 'Add a Claude account on Models. Then connect it here.', btn('Open Models', { href: A.href('models') }));
  return `<section class="card">${l.map((x, i) => { const k = cfState(x), n = esc(x.label || x.id);
    const [say, t] = { works: [`${n} is signed in. It takes fixes for aqeelOS’s own code.`, tag('Working', 'pos')], limit: [`${n} is at its limit until ${esc(when(x.until))}. It takes fixes again after that.`, tag('At its limit', 'cau')], bad: [`${n} takes no fixes. ${esc(alone(x.why || 'The last test failed'))}`, tag('Not working', 'neg')],
      connect: [`${n} is not connected yet, so it takes no fixes`, tag('Not connected', 'grey')], signin: [`${n} is not signed in, so it takes no fixes`, tag('Needs sign-in', 'cau')] }[k];
    const act = k === 'signin' ? btn('Sign In', { href: accountHref(A, x.id) }) : k === 'connect' ? btn('Connect', { attrs: `data-cfjoin="${esc(x.id)}"` }) : x.trigId ? icbtn('more', `More for ${x.label || x.id}`, { attrs: `data-cfmenu="${esc(x.id)}"` }) : '';
    return `<div class="sy-set${/^<a|^<button class="btn/.test(act) ? ' fit' : ' in'}"><span class="two"><span>${l.length > 1 && NTH[i] ? NTH[i] + ' fixer' : 'Fixer'} account</span><small>${say}</small></span><span class="ctl">${t}${act}</span></div>`; }).join('')}</section>`;
}
// the routines the server keeps, as a save wants them: an empty token keeps the saved one
const cfKeep = (CF, skip) => (CF.routines || []).filter(x => x.account !== skip).map(x => ({ account: x.account, trigId: x.trigId, token: '' }));
async function cfTest(A, b, trigId, again) {
  const v = await A.act(b, () => A.ui('/cloud-fixer/test', { method: 'POST', body: { trigId } })); if (v === undefined) return;
  if (v.ok) A.toast('It works. A test run started on claude.ai.'); else A.toast(alone(v.why || 'The test did not work'), 'neg');
  again();
}
function cfMenu(A, b, CF, again) {
  const x = (CF.rows || []).find(y => y.id === b.dataset.cfmenu); if (!x) return;
  A.popover(b, [{ label: 'Test', icon: 'play', run: () => cfTest(A, null, x.trigId, again) }, '-', { label: 'Remove', icon: 'trash', danger: true, run: async () => {
    if (!await A.confirm({ title: `Stop using ${x.label || x.id} for fixes?`, body: 'Its routine stays on claude.ai. To use the account again you need a new token.', yes: 'Remove', no: 'Keep' })) return;
    const v = await A.act(null, () => A.ui('/cloud-fixer', { method: 'PUT', body: { routines: cfKeep(CF, x.id) } }), `${x.label || x.id} is no longer used for fixes`); if (v !== undefined) again(v);
  } }]);
}
function cfJoin(A, CF, id, again) {
  const x = (CF.rows || []).find(y => y.id === id); if (!x) return; const n = esc(x.label || x.id);
  const d = A.drawer({ title: `Connect ${n}`, sub: 'You do this once for each Claude account',
    body: `<ol class="sy-steps"><li><span>Open the routines page on claude.ai as ${n}, and press New routine.</span>${btn('Open claude.ai', { icon: 'link', href: 'https://claude.ai/code/routines', blank: true })}</li>
      <li><span>Name it aqeelOS fixer, choose the repository ${esc(CF.repo || '')}, and paste the instructions.</span>${btn('Copy the Instructions', { icon: 'copy', attrs: 'id="cf-copy"' })}</li>
      <li><span>Under Select a trigger, press Add another trigger, choose API and press Generate token. The token is shown once.</span></li></ol>
      <div class="form">${field({ id: 'cf-id', name: 'trig', label: 'Trigger id', placeholder: 'trig_', attrs: 'spellcheck="false"' })}${field({ id: 'cf-tok', name: 'tok', label: 'Token', type: 'password', auto: 'new-password', placeholder: 'Paste the token' })}</div>
      <p class="note" data-tone="neg" id="cf-err" hidden></p>
      ${fold('The first time only, on GitHub', '', '<ol class="sy-steps"><li><span>In the repository’s settings, tick Allow auto-merge</span></li><li><span>Add a rule for the main branch that requires the check called tests. Leave reviews off.</span></li><li><span>On claude.ai, install the Claude GitHub app on the repository</span></li></ol>')}`,
    foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save and Test', { kind: 'dark', attrs: 'id="cf-save"' })}` });
  d.querySelector('#cf-copy').onclick = () => copy(A, CF.prompt || '', 'The instructions are copied');
  d.querySelector('#cf-save').onclick = async e => {
    const b = e.currentTarget, er = d.querySelector('#cf-err'), trigId = d.querySelector('#cf-id').value.trim(), token = d.querySelector('#cf-tok').value.trim();
    const say = t => { er.hidden = !t; er.innerHTML = t ? `${icon('warn')}<span>${esc(alone(t))}</span>` : ''; };
    if (!trigId || !token) return say('Paste both the trigger id and the token');
    say(''); b.disabled = true;
    try { const v = await A.ui('/cloud-fixer', { method: 'PUT', body: { routines: [...cfKeep(CF, id), { account: id, trigId, token }] } }); A.closeDrawer(); again(v); await cfTest(A, null, trigId, again); }
    catch (x2) { say(x2.message); b.disabled = false; }
  };
}

// ---------- YAML: edit, import, export
async function yaml(A, agent, again) {
  let raw = ''; try { raw = (await A.h('/config/raw', agent)).yaml || ''; } catch (e) { return A.toast(e.message, 'neg'); }
  const d = A.drawer({ title: `${esc(A.agentName(agent))}’s settings as YAML`, sub: 'The whole file. It is checked before it is saved; a mistake shows here and nothing changes.',
    body: `<textarea class="sy-yaml" id="y-t" spellcheck="false" aria-label="Settings as YAML">${esc(raw)}</textarea><p class="note" data-tone="neg" id="y-err" hidden></p>`,
    foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Save', { kind: 'dark', attrs: 'id="y-save"' })}` });
  d.querySelector('#y-save').onclick = async e => {
    const er = d.querySelector('#y-err'); er.hidden = true;
    try { e.currentTarget.disabled = true; await A.h('/config/raw', agent, { method: 'PUT', body: { yaml_text: d.querySelector('#y-t').value } }); A.toast('Saved'); A.closeDrawer(); again(); }
    catch (x) { er.hidden = false; er.innerHTML = `${icon('warn')}<span>${esc(dot(x.message))} Nothing was saved.</span>`; }
    finally { if (e.currentTarget) e.currentTarget.disabled = false; }
  };
}
function importYaml(A, agent, again) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.yaml,.yml,text/yaml';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    if (!await A.confirm({ title: `Replace ${A.agentName(agent)}’s settings?`, body: `Every setting is replaced by the ones in ${f.name}. Export the current ones first if you may want them back.`, yes: 'Replace', no: 'Cancel', danger: false })) return;
    if (await A.act(null, async () => A.h('/config/raw', agent, { method: 'PUT', body: { yaml_text: await f.text() } }), `${A.agentName(agent)}’s settings are replaced`) !== undefined) again();
  };
  inp.click();
}
async function exportYaml(A, agent) {
  try { const y = (await A.h('/config/raw', agent)).yaml || ''; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([y], { type: 'text/yaml' })); a.download = `${agent}-settings.yaml`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
  catch (e) { A.toast(e.message, 'neg'); }
}
