// System › Health (boards "Apps9 aqeelOS System Health" and "Health History"): are the agents working, what needs a
// person, what the fixer is doing (find, fix, reload, prove), fixes waiting for review, what the week cost, the parts
// of the engine. New version 23 Dec 2026: what needs you on top with its repair, and each agent's own repair in its row. History (#/system/health/history): every problem of the last 30 days and how it ended, with its proof.
// The AI box has its own section now: one line at the bottom links there.
// Data (old front end health-page.js; server health-routes.mjs): /ui/health/agents, /ui/health/issues,
// /ui/health/issues/{close,retry,report}, /ui/health/fixer/{pause,resume,move,skip,unskip}, /ui/health/code-changes[/done], /ui/health/resume,
// /ui/teams (escalations), /hapi/status (engine and gateway). What reads every agent's files or records (its size, map and memory, the
// last deploy check, Efficiency) is health-more.js: after the page is drawn, once per visit.
import { esc, dm, clock, words, wordsLow, plural, n0, listWords, alone, ago } from '../fmt.js';
import { head, tag, btn, icbtn, skHead, sk, skLines, scopes, seg, fold, prow } from '../ui.js';
import { dot } from './lib.js';
import { box, rows, lead, money, loadRate, copy, logLine, needBlock, quietBar } from './system-lib.js';
import { statuses, agentState, gbOf } from './box-lib.js';
import { usesCard, moveToMap, mapEveryone, deployRow, deployDrawer, viewChange, changeSay, behind, effHtml, effTitle, effFail } from './health-more.js';
import { openLine, lineCount, whyWaits } from './fixer-line.js';
import { agentNeed, fixBtn, keyFix, causeOf, startReasons, failedTitle, runAgain, accountHref, logHref } from './needs.js';

const END = ['fixed', 'declined', 'gone', 'closed', 'expired'], RUN = ['fixing', 'applying', 'verify', 'verifying', 'rollback', 'reloaded-back'];
const ST = { queued: 'Queued', fixing: 'Being fixed', applying: 'Waiting to reload', rollback: 'Putting back', verify: 'Proof next', verifying: 'Proving', 'reloaded-back': 'Put back', needs_human: 'Needs you', stuck: 'Stuck', fixed: 'Fixed and proven', gone: 'Resolved by itself', closed: 'Closed', declined: 'Closed', expired: 'Closed' };
const needsYou = i => i.state === 'needs_human' || (i.state === 'stuck' && i.need);
// a schedule's folder in brackets ("[Client reports] Weekly report") is the list it sits in, not part of its name
const unbracket = t => String(t || '').replace(/\[[^\]]{1,40}\]\s*/g, '');
const ttl = i => alone(unbracket(i.title || i.missing || 'A problem'));

// round 4 (live, 21 Dec): Needs you showed file paths and raw JSON ("(~/.hermes/logs/gateway-exit-diag.log)", 'js: "{\"out\":...').
// A person reads one plain sentence; the detail stays on Logs and in the issue.
export function plainLine(t) {
  let s = String(t || '').replace(/\s*\((?:~|\/)[^)]*\)/g, '').replace(/\bexit\(s\)/g, 'exits').replace(/\b(\w+)\(s\)/g, '$1s');
  const j = s.search(/:\s*(?:js:\s*)?["'{\[]|\{\s*"|\\"/);
  if (j > 0) s = s.slice(0, j);
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > 180) s = s.slice(0, 180).replace(/\s+\S*$/, '') + '…';
  return s ? alone(s) : '';
}
// what aqeelOS itself reports, as a sentence: "Main account: needs sign-in" reads "The main Claude account is signed out."
export function selfTitle(p) {
  const t = String(p.title || ''), m = /^(.*): (needs sign-in|key rejected|out of credit|plan ended or payment due)$/.exec(t);
  if (p.kind !== 'account' || !m) return alone(unbracket(t));
  const nm = m[1].replace(/\s*account$/i, '').trim(), claude = /^claude:/.test(p.account?.key || '');
  const who = !claude ? `The ${nm} account` : /^main$/i.test(nm) ? 'The main Claude account' : `The Claude account “${m[1]}”`;
  if (/^plan/.test(m[2])) return `Claude refuses ${who.replace(/^The/, 'the')}`;
  return `${who} ${m[2] === 'needs sign-in' ? 'is signed out' : m[2] === 'key rejected' ? 'needs a new key' : 'is out of credit'}`;
}
const askOf = i => (typeof i.question === 'string' ? i.question : i.question?.question) || i.need || '';   // the server sends the question whole, with its choices
const agentOf = (A, i) => i.agent || A.agents.find(a => A.agentName(a) === i.agentName) || '';
// the headline: how many things wait for you (the cards under it), then how many agents have a problem
export function healthTitle({ self = [], bad = 0, need = 0 }) {
  const n = self.length + need, ag = bad ? `${plural(bad, 'agent')} ${bad === 1 ? 'has' : 'have'} a problem` : '';
  if (n) return [`${plural(n, 'thing')} ${n === 1 ? 'needs' : 'need'} you`, ag || 'Your agents work'];
  return ag ? [ag, 'Nothing waits for you'] : ['Your agents work', 'Nothing needs you'];
}

export async function render(A, r, el) {
  await A.css('system');
  if (!A.isAdmin()) return mine(A, r, el);
  const at = [].concat(r.arg || [])[0], hist = at === 'history', eff = at === 'efficiency';
  let D = {}, filt = 'all', M = null, E = null, win = 'd7';   // M: the later reads; E: the efficiency numbers
  A.bar(`${btn('Engine Console', { icon: 'terminal', href: A.href('box', 'console'), cls: 'sy-barbtn' })}${btn('Report an Issue', { kind: 'dark', icon: 'warn', attrs: 'id="h-rep" data-main', cls: 'sy-barbtn' })}`).querySelector('#h-rep').addEventListener('click', () => report(A, D, load));
  if (hist || eff) quietBar(true);
  // one address per tab; the clicks of the other two tabs are under the page's own handler below
  const tabs = items => `<div class="sy-tabsrow">${seg('h-tab', [['now', 'Now'], ['history', items ? `History <span class="cnt num">${items}</span>` : 'History'], ['efficiency', 'Efficiency']], at || 'now', 'Now, history or efficiency')}</div>`;
  if (eff) return efficiency();
  el.innerHTML = skHead() + `<div class="sy-split"><div class="stack">${['Your agents', 'The fixer'].map(t => `<section class="card"><div class="card-head"><h3>${t}</h3></div><div class="card-body">${sk(70)}${sk(50)}${sk(60)}</div></section>`).join('')}</div><div></div></div><p class="sk-note" data-loading>Checking every agent</p>`;
  const load = async () => {
    const get = (p, o) => A.ui(p, o).catch(e => ({ _err: e }));
    // one source per number: cost from the usage ledger (as on Usage), agent states from each engine (as on Agents running),
    // the reload window from the install window (as on Updates)
    const [ag, is, led, cc, res, st, tm, eng, inst, sys] = await Promise.all([get('/health/agents'), get('/health/issues'), get('/usage/ledger', { q: { days: 7 } }), get('/health/code-changes'), get('/health/resume'), A.h('/status').catch(e => ({ _err: e })), get('/teams'), statuses(A).catch(() => ({})), get('/install'), A.h('/system/stats', 'default').catch(e => ({ _err: e })), loadRate(A)]);
    const cost = led._err ? led : { byAgent: (led.agent || []).map(a => ({ agent: a.key, name: a.name || A.agentName(a.key), cost: a.usd })).sort((a, b) => b.cost - a.cost), total: led.total?.usd || 0 };
    if (!r.alive()) return;
    if (ag._err && is._err) { el.innerHTML = A.fail('health', ag._err); return; }
    const why = await startReasons(A, eng).catch(() => ({})); if (!r.alive()) return;   // said here as on Agents running, not only "its log says why"
    D = { why, ag, is, cost, cc, res, st, tm, eng, inst, sys };
    hist ? drawHistory() : draw(); if (!hist) later();
  };
  // the heavier reads, after the page is there and once per visit; again only after a change made here
  const later = async again => {
    if (M && !again) return drawLater();
    const get = p => A.ui(p, again ? { fresh: true } : undefined).catch(e => ({ _err: e })), [graph, mem, live] = await Promise.all([get('/health/graph'), get('/health/memory'), M ? M.live : get('/live-test')]);
    if (!r.alive()) return; M = { graph, mem, live }; drawLater();
  };
  const drawLater = () => {
    const u = usesCard(A, D.agents || [], M), h = el.querySelector('#h-uses'), p = el.querySelector('#h-deploy'), ph = A.phone();
    if (h) h.outerHTML = !u ? '<span id="h-uses" hidden></span>' : ph ? foldIn(u.title, u.look ? `${plural(u.look, 'agent')} to look at` : esc(u.sub), u.body).replace('<details', '<details id="h-uses"') : fold(u.title, esc(u.sub), u.body, { id: 'h-uses', right: u.look ? tag(`${u.look} to look at`, 'cau') : '' });
    if (p) p.outerHTML = deployRow(M.live?.runs?.[0]).replace('class="r"', 'class="r" id="h-deploy"') || '<span id="h-deploy" hidden></span>';
  };

  // one row of "Needs you." for an issue only a person can settle: what is wrong, why, and the repair itself. A key is replaced
  // right here (key-panel.js), a question of the fixer is answered from its button; the rest is done elsewhere, then checked again
  const issueRow = (i, agents) => {
    const id = agentOf(A, i), ask = askOf(i), said = [i.title, i.missing, ask].join('. '), key = causeOf(said) === 'key' && id;
    const job = key ? (agents.find(a => a.agent === id)?.problems || []).find(p => p.kind === 'schedule' && p.job && causeOf(p.job.error) === 'key')?.job : null;
    const text = job ? `${i.agentName}’s ${failedTitle(job.name, job.at).replace(/^The /, '').replace(/\.$/, '')} because of it. Replace the key, then press Check Again.` : plainLine([i.agentName, ask].filter(Boolean).join('. '));
    const opts = i.question?.options || [];
    const fix = key ? fixBtn(keyFix(A, id, [i.title, i.missing, ask].find(t => causeOf(t) === 'key') || said, job?.id)) : opts.length ? btn('Answer', { attrs: `data-answer="${esc(i.id)}"` }) : '';
    const more = icbtn('more', 'More', { attrs: `data-imenu="${esc(i.id)}"` }), again = btn('Check Again', { attrs: `data-retry="${esc(i.id)}"` });
    return { tone: 'neg', icon: 'warn', title: ttl(i), text, acts: A.phone() ? fix + again + more : more + again + fix };
  };
  // the lines of one agent: its first problem with its repair, then each other problem on a line of its own
  const agentLines = a => {
    const engine = a.eng?.needs, list = engine ? a.problems.filter(p => !(a.eng.run && p.kind === 'channel')) : a.problems, first = agentNeed(A, a.agent, { eng: D.eng?.[a.agent] ?? { gateway_state: 'running' }, why: D.why[a.agent], health: { problems: engine ? [] : a.problems.slice(0, 1) } });
    const rest = (engine ? list : list.slice(1)).map(p => agentNeed(A, a.agent, { eng: { gateway_state: 'running' }, health: { problems: [p] } }));
    // this is Health, so never "Open Health": the repair of Things stuck when it has one, else its log, which says more
    const at_ = engine ? [null, ...list] : list;
    const own = (f, i) => { if (f?.fix?.label !== 'Open Health') return f; const p = at_[i], k = p ? a.problems.indexOf(p) : -1; return { ...f, fix: k >= 0 && A.canFix?.({ ...p, agent: a.agent }) ? { label: 'Repair', attrs: `data-nfix="${esc(a.agent)}" data-k="${k}"` } : { label: 'Open the Log', href: logHref(A, a.agent) } }; };
    return [first, ...rest].map(own).filter(Boolean);
  };

  const draw = () => {
    const { ag, is, cost, cc, res, st, tm, eng, inst, sys } = D;
    const A_ = ag.agents || [], items = is.items || [], fx = is.fixer || {}, ph = A.phone();
    // an agent whose engine is down or partly working has a problem here too, in the same words as Agents running
    const agents = A_.filter(a => a.agent && (!A.agents?.length || A.agents.includes(a.agent))).map(a => { const k = eng && a.agent in eng ? agentState(eng[a.agent]) : null; return { ...a, eng: k, ok: a.ok && !k?.needs }; }), self = A_.find(a => !a.agent)?.problems || [];
    agents.sort((a, b) => a.ok - b.ok); D.agents = agents;
    const bad = agents.filter(a => !a.ok), need = items.filter(needsYou);
    const idle = {}; for (const a of agents) if (a.ok && a.eng && a.eng.label !== 'Online') idle[a.eng.label] = (idle[a.eng.label] || 0) + 1;
    const working = agents.length - bad.length - Object.values(idle).reduce((s, n) => s + n, 0);
    const working_ = `${working} of ${agents.length} working` + (ph ? '' : Object.entries(idle).map(([l, n]) => `, ${n} ${n === 1 ? 'is' : 'are'} ${l.toLowerCase()}`).join(''));
    const sub = 'aqeelOS checks every agent all day. The fixer repairs what it can by itself and proves each fix; what only a person can do lands under Needs you.' + (res?.line ? ' ' + alone(res.line) : '');

    // needs you: aqeelOS's own problems first (a signed-out AI account stops every agent on it), then issues that wait on a person
    const rowsNeed = [...self.map(p => { const out = p.kind === 'account' && /needs sign-in$/.test(p.title || ''); return { tone: 'neg', icon: p.kind === 'account' ? 'key' : 'warn', title: selfTitle(p), text: out ? 'Agents that use it cannot answer until you sign in' : plainLine(p.text),
      acts: p.kind !== 'account' ? btn('Open the Log', { href: A.href('system', 'logs') }) : out ? btn('Sign In Again', { href: accountHref(A, p.account?.key) }) : btn('Open Models', { href: A.href('models') }) }; }), ...need.map(i => issueRow(i, agents))];
    // the first repair is the dark one (a link or a button, whichever the row has)
    if (rowsNeed[0]) rowsNeed[0].acts = darkOne(rowsNeed[0].acts);
    quietBar(rowsNeed.length > 0);

    const fixing = a => fx.on && items.some(i => RUN.includes(i.state) && agentOf(A, i) === a.agent);
    const agCard = box('Your agents', agents.length ? (ph ? `<div class="rows sy-agrows">${agents.map(a => {
      const l = a.ok ? [] : agentLines(a);
      return (l.length ? l : [null]).map((n, k) => prow({ pic: k ? '<span class="sy-nopic"></span>' : A.av(a.agent, 32), name: k ? '' : `<a href="${A.href('agents', a.agent)}">${esc(a.name)}</a>`, tag: k ? tag(n.tag, n.tone) : stateOf(a, n), lines: n ? [esc(!k && fixing(a) ? `${dot(n.say)} The fixer is working on it.` : alone(n.say))] : [], acts: n ? fixBtn(n.fix) : '', attrs: `data-go="${esc(a.agent)}"` })).join('');
    }).join('')}</div>` : `<div class="tbl-wrap"><table class="tbl sy-agtbl"><thead><tr><th>Agent</th><th>State</th><th></th></tr></thead><tbody>${agents.map(a => {
      const l = a.ok ? [] : agentLines(a);
      return (l.length ? l : [null]).map((n, k) => `<tr data-go="${esc(a.agent)}"><td class="wrap"><span class="who">${k ? '<span class="sy-nopic"></span>' : A.av(a.agent, 24)}<span class="two">${k ? '' : `<span>${esc(a.name)}</span>`}${n ? `<small>${esc(!k && fixing(a) ? `${dot(n.say)} The fixer is working on it.` : alone(n.say))}</small>` : ''}</span></span></td><td class="sy-st">${k ? tag(n.tag, n.tone) : stateOf(a, n)}</td><td class="end">${n?.fix ? fixBtn(n.fix) : icbtn('right', 'Open ' + a.name)}</td></tr>`).join('');
    }).join('')}</tbody></table></div>`) : '<p class="sy-empty-line">There are no agents yet</p>', { flush: true, right: agents.length ? `<span class="sy-dim sy-r">${working_}</span>` : '' });

    const mw = !inst?._err && inst?.maintenance, win = mw ? (mw.text || `${mw.from} to ${mw.to}`) : null;
    const fixer = fixerCard(A, fx, items, win, ph, lineCount(is));
    const ccItems = cc.items || [], byId = Object.fromEntries(items.map(i => [i.id, i]));
    const ccName = c => { const i = byId[c.issue], n = i ? `“${unbracket(i.title || i.missing).replace(/\.$/, '')}”` : `issue ${c.issue}`; return c.kind === 'pr' ? `The fix for ${n} is ready` : behind(c) ? 'This server is behind GitHub' : c.kind === 'hand' ? 'Someone changed files on the live box by hand' : c.kind === 'drift' ? `${(c.files || []).length > 1 ? words(c.files.length) + ' files were' : 'A file was'} changed on the box before a deploy` : `The fixer changed code for ${n}`; };
    D.ccName = ccName;
    const ccCard = ccItems.length ? box('Fixes waiting for review', rows(ccItems.map(c => ({ lead: lead('doc'), main: esc(ccName(c)), sub: esc(`${(c.files || []).slice(0, 3).join(', ') || 'No file names'}, ${dm(c.at)} at ${clock(c.at)}`) + (changeSay(c) ? `<span class="sy-fact">${esc(changeSay(c))}</span>` : ''), right: `${btn('View', { attrs: `data-ccview="${esc(c.kind)}" data-name="${esc(c.name)}"` })}${c.kind === 'pr' && /^https:\/\/github\.com\//.test(c.pr || '') ? btn('Open Pull Request', { href: c.pr, blank: true }) : ''}${c.kind === 'drift' || c.kind === 'fixer' ? btn('Taken into Git', { attrs: `data-ccdone="${esc(c.kind)}" data-name="${esc(c.name)}"` }) : ''}` }))), { flush: true, foot: '<span>A person merges each pull request and the next deploy ships it</span>' }) : '';

    const partRows = rows([
      { lead: lead(st._err ? 'warn' : 'check', st._err ? 'neg' : 'pos'), main: 'The engine', sub: st._err ? 'The engine did not answer' : `Version ${esc(String(st.version || '').replace(/^v?/, 'v'))}, up ${esc(upFor(st.uptime_seconds)).replace(' ', '&nbsp;')}`, right: st._err ? tag('Down', 'neg') : tag('Running', 'pos') },
      { lead: lead(st.gateway_running ? 'check' : 'warn', st.gateway_running ? 'pos' : 'neg'), main: 'The gateway', sub: st.gateway_running ? 'Channels and schedules run through it' : 'Channels and schedules wait until it runs again', right: st._err ? tag('Unknown', 'grey') : st.gateway_running ? tag('Running', 'pos') : tag('Stopped', 'neg') },
    ]).replace(/<\/div>$/, '<span id="h-deploy" hidden></span></div>');
    const partSay = st._err ? 'The engine did not answer' : st.gateway_running ? 'The engine and the gateway are running' : 'The engine runs, but the gateway is stopped';

    // who a team's problems go to is on Teams (its members); escalations count the messages those people sent about the agent
    const esc_ = is.escalations || {}, goes = {};
    for (const t of tm?.teams || []) for (const a of t.agents || []) if ((t.members || []).length) goes[a] = [...new Set([...(goes[a] || []), ...t.members.map(m => m.name).filter(Boolean)])];
    for (const [a, e] of Object.entries(esc_.agents || {})) if (!goes[a]?.length) goes[a] = [String(typeof e === 'string' ? e : e.to || e.note || '').replace(/^Problems go to /, '').replace(/\.$/, '')].filter(Boolean);
    const eA = Object.entries(goes).filter(([, l]) => l.length), wk = a => esc_.agents?.[a]?.thisWeek || 0;
    const escRows = eA.length ? rows(eA.map(([a, l]) => ({ lead: A.av(a, 24), main: esc(A.agentName(a)), sub: esc(`Problems go to ${listWords(l)}${wk(a) ? `, ${plural(wk(a), 'message')} about it this week` : ''}`) }))) : `<p class="sy-empty-line">${esc(dot(esc_.note || 'No team gets problems yet'))} Set it on Teams.</p>`;
    const escSay = eA.length ? eA.slice(0, 3).map(([a, l], i) => `${A.agentName(a)}${i ? '' : ' goes'} to ${listWords(l)}`).join(', ') + (eA.length > 3 ? `, and ${wordsLow(eA.length - 3)} more` : '') : 'No team gets problems yet';
    const teamsLink = `<a class="lnk" href="${A.href('system', 'teams')}">Teams</a>`;

    const costTot = cost.total ?? 0, top = (cost.byAgent || []).find(a => a.cost > 0), boxRow = (ic, main, s, b) => ({ lead: lead(ic), main: esc(main), sub: s ? esc(s) : '', right: b });
    const topSay = top ? `${top.name} cost the most, ${money(top.cost)}.` : '';
    const sm = sys && !sys._err && sys.memory?.total ? sys : null, ram = sm && `${gbOf(sm.memory.used, sm.memory.total)} of RAM${sm.disk?.total ? ` and ${gbOf(sm.disk.used, sm.disk.total)} of disk` : ''}`;
    const useB = btn('Open Usage', { href: A.href('system', 'usage') }), boxB = btn('Open the AI Box', { href: A.href('box', 'overview') });
    const costSay = cost._err ? 'The cost of this week did not load' : costTot > 0 ? `The agents cost ${money(costTot)} this week${ph ? '' : ', at list prices'}` : 'The agents cost nothing this week';
    const boxSay = ram ? `The whole server uses ${ram}` : 'The AI box did not send its numbers';

    const headHtml = head(...healthTitle({ self, bad: bad.length, need: need.length }), sub) + tabs(items.filter(i => END.includes(i.state)).length || null) + needBlock(rowsNeed);
    el.innerHTML = headHtml + (ph
      ? `<div class="stack">${agCard}${fixer}${ccCard}<section class="card sy-folds">${foldIn('The parts', partSay, partRows)}${foldIn('Team escalations', esc(escSay), escRows + `<div class="sy-foldact">${btn('Open Teams', { href: A.href('system', 'teams') })}</div>`)}</section>
        <section class="card sy-folds">${foldIn(esc(costSay), esc(costTot > 0 ? alone(`At list prices. ${topSay}`) : ''), `<div class="sy-foldact">${useB}</div>`)}${foldIn('The whole server', esc(ram ? `It uses ${ram}` : boxSay), `<div class="sy-foldact">${boxB}</div>`)}<span id="h-uses" hidden></span></section></div>`
      : `<div class="sy-split"><div class="stack">${agCard}${ccCard}<section class="card">${rows([boxRow('pulse', costSay, topSay, useB), boxRow('server', boxSay, '', boxB)], { cls: 'sy-mid' })}</section><span id="h-uses" hidden></span></div><div class="stack">${fixer}${box('The parts', partRows, { flush: true })}${box('Team escalations', escRows, { flush: true, right: teamsLink })}</div></div>`);
    A.crumb();
  };

  // Efficiency (25 Dec 2026): its own tab, read only when it is opened; the server keeps the numbers for a minute
  async function efficiency() {
    const draw = () => { el.innerHTML = head(E._err ? 'Efficiency' : esc(effTitle(E, win)), '', 'Where the use of the AI models goes: which agents and which kinds of work use the most, which chats grew very long, and what aqeelOS does by itself.') + tabs() + (E._err ? effFail(E._err) : effHtml(A, E, win, A.phone())); A.crumb('Efficiency'); };
    const read = async () => { E = await A.ui('/health/efficiency').catch(e => ({ _err: e })); if (r.alive()) draw(); };
    el.innerHTML = head('Efficiency') + tabs() + skLines(4, 'Reading the records of every agent');
    el.addEventListener('click', e => {
      const t = e.target, tab = t.closest('[data-seg="h-tab"] [data-v]'), w = t.closest('[data-seg="h-win"] [data-v]'), a = t.closest('[data-effagain]');
      if (tab) return A.go(tab.dataset.v === 'now' ? A.href('system', 'health') : A.href('system', 'health', tab.dataset.v));
      if (w) { win = w.dataset.v; return draw(); }
      if (a) { a.disabled = true; read(); }
    });
    await read();
  }

  const drawHistory = () => {
    const items = (D.is.items || []).filter(i => END.includes(i.state) && (i.updated || 0) > Date.now() - 30 * 864e5).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    const proven = items.filter(i => i.state === 'fixed').length;
    const pick = { all: items, fixed: items.filter(i => i.state === 'fixed'), gone: items.filter(i => i.state === 'gone'), closed: items.filter(i => ['closed', 'declined', 'expired'].includes(i.state)) }[filt];
    const title = !items.length ? 'No problems in the last 30 days' : `${plural(items.length, 'problem')} in 30 days`, line = !proven ? '' : proven === items.length ? 'Every fix was proven' : `${proven} ${proven === 1 ? 'was' : 'were'} fixed and proven`;
    const groups = {}; for (const i of pick) (groups[dm(i.updated)] ||= []).push(i);
    const list = pick.length ? Object.entries(groups).map(([d, l]) => `<div class="sy-day">${esc(d)}</div>` + l.map(i => histRow(i, A.phone())).join('')).join('')
      : `<p class="sy-empty-line">${items.length ? 'Nothing of this kind in the last 30 days' : 'Problems the fixer handled show here, with how each one ended'}</p>`;
    el.innerHTML = head(title, line, 'Every problem the checks found, how it ended and the proof of each fix. Closed problems come back by themselves if they happen again.') + tabs(items.length || null)
      + `<div class="sy-chip-row">${scopes('h-f', [['all', 'All', items.length], ['fixed', 'Fixed and proven', items.filter(i => i.state === 'fixed').length], ['gone', 'Resolved by itself', items.filter(i => i.state === 'gone').length], ['closed', 'Closed', items.filter(i => ['closed', 'declined', 'expired'].includes(i.state)).length]], filt)}</div>`
      + `<section class="card sy-hist">${list}</section>`;
    A.crumb('History');
  };

  el.addEventListener('click', async e => {
    const t = e.target;
    const tab = t.closest('[data-seg="h-tab"] [data-v]'); if (tab) return A.go(tab.dataset.v === 'now' ? A.href('system', 'health') : A.href('system', 'health', tab.dataset.v));
    const f = t.closest('[data-scope="h-f"] [data-v]'); if (f) { filt = f.dataset.v; return drawHistory(); }
    if (t.closest('summary')) return;
    const na = t.closest('[data-act="nd-ask"]'); if (na) { e.stopPropagation(); await A.act(na, () => statuses(A, true)); if (r.alive()) load(); return; }
    const rt = t.closest('[data-retry]'); if (rt?.dataset.retry) { e.stopPropagation(); if (await A.act(rt, () => A.ui('/health/issues/retry', { method: 'POST', body: { id: rt.dataset.retry } }), 'The fixer checks it again') !== undefined) load(); return; }
    const im = t.closest('[data-imenu]'); if (im) return A.popover(im, [{ label: 'Not Needed', icon: 'x', run: async () => { if (await A.confirm({ title: 'Close this issue?', body: 'The fixer stops working on it and it goes to History. If the problem comes back, it is filed again.', yes: 'Close Issue', no: 'Keep', danger: false }) && await A.act(null, () => A.ui('/health/issues/close', { method: 'POST', body: { id: im.dataset.imenu } }), 'Closed') !== undefined) load(); } }]);
    const an = t.closest('[data-answer]'); if (an) { const q = (D.is.items || []).find(i => i.id === an.dataset.answer)?.question; if (q?.options) A.popover(an, q.options.map(o => ({ label: o.label, two: o.effect || '', run: async () => { if (await A.act(null, () => A.ui('/questions/answer', { method: 'POST', body: { qid: q.qid, choice: o.key } }), 'Answered: ' + o.label) !== undefined) load(); } }))); return; }
    // the repairs needs.js names: run a schedule again, restart an agent, ask it again
    const job = t.closest('[data-act="nd-run"]'); if (job) { if (await runAgain(A, job) !== undefined) setTimeout(() => r.alive() && load(), 1500); return; }
    const rst = t.closest('[data-act="nd-restart"]'); if (rst) { if (await A.act(rst, () => A.ui('/agent/restart', { method: 'POST', body: { agent: rst.dataset.ag } }), `${A.agentName(rst.dataset.ag)} is restarting. It answers again in about a minute.`) !== undefined) setTimeout(() => { if (r.alive()) statuses(A, true).then(load); }, 5000); return; }
    const fp = t.closest('[data-fixer]'); if (fp) { const k = fp.dataset.fixer; if (await A.act(fp, () => A.ui('/health/fixer/' + k, { method: 'POST', body: {} }), k === 'pause' ? 'The fixer is paused' : 'The fixer runs again') !== undefined) load(); return; }
    const cd = t.closest('[data-ccdone]'); if (cd) { if (await A.act(cd, () => A.ui('/health/code-changes/done', { method: 'POST', body: { kind: cd.dataset.ccdone, name: cd.dataset.name } }), 'Cleared') !== undefined) load(); return; }
    const nf = t.closest('[data-nfix]'); if (nf) { const p = (D.ag.agents || []).find(a => a.agent === nf.dataset.nfix)?.problems?.[+nf.dataset.k]; if (p) A.showNeed({ ...p, agent: nf.dataset.nfix }, () => r.alive() && load()); return; }
    const cv = t.closest('[data-ccview]'); if (cv) { const c = (D.cc.items || []).find(x => x.kind === cv.dataset.ccview && x.name === cv.dataset.name); if (c) viewChange(A, c, D.ccName(c), cv); return; }
    const gm = t.closest('[data-gmove]'); if (gm) { if (await moveToMap(A, gm.dataset.gmove, M.graph, gm)) later(true); return; }
    const ga = t.closest('[data-gall]'); if (ga) { if (await mapEveryone(A, ga)) later(true); return; }
    if (t.closest('[data-deploy]')) return deployDrawer(A, M.live.runs[0]);
    if (t.closest('[data-fline]')) return openLine(A, D.is, () => r.alive() && load());
    const pr = t.closest('[data-proof]'); if (pr) return proof(A, (D.is.items || []).find(i => i.id === pr.dataset.proof));
    // last, so a button inside a row does its own work: the row opens the agent
    const g = t.closest('[data-go]'); if (g && !t.closest('a, button:not(.icbtn)')) return A.go(A.href('agents', g.dataset.go));
  });
  await load();
}

const upFor = s => !s ? 'a moment' : s >= 86400 ? plural(Math.floor(s / 86400), 'day') : s >= 3600 ? plural(Math.floor(s / 3600), 'hour') : plural(Math.max(1, Math.floor(s / 60)), 'minute');

// the state tag of an agent: its problem in the shared words (needs.js), else its engine's own state
const stateOf = (a, n) => (n ? tag(n.tag, n.tone) : a.eng && a.eng.label !== 'Online' ? tag(a.eng.label, a.eng.tone) : tag('Online', 'pos'));
const darkOne = html => (/btn-dark/.test(html) ? html : html.replace(/class="btn(?=["\s])(?![^>]*data-(?:retry|imenu))/, 'class="btn btn-dark'));
// a fold inside a card of folds
const foldIn = (title, sub, body) => fold(title, sub, body).replace('class="card fold"', 'class="fold"');
// one line of the history: on a phone the state stands under the words, so the button keeps the right edge
const histRow = (i, ph) => {
  const l = lead(i.state === 'fixed' ? 'check' : i.state === 'gone' ? 'pulse' : 'x', i.state === 'fixed' ? 'pos' : ''), tg = tag(ST[i.state] || i.state, i.state === 'fixed' ? 'pos' : 'grey');
  const at = esc([i.agentName, clock(i.updated)].filter(Boolean).join(', ')), b = btn(i.state === 'fixed' ? 'Proof' : 'Details', { attrs: `data-proof="${esc(i.id)}"` });
  return `<div class="r">${l}<span class="two"><span>${esc(ttl(i))}</span><small>${at}</small>${ph ? `<span class="sy-tagline">${tg}</span>` : ''}</span>${ph ? '' : tg}<span class="sy-col">${b}</span></div>`;
};

function fixerCard(A, fx, items, win, ph, waits) {
  const see = btn('See the Line', { attrs: 'data-fline' });
  if (!fx.on) return box('The fixer', `<p class="sy-empty-line" style="padding:0">The fixer is off. Problems are listed, and nothing is repaired by itself. Turn it on under Teams.</p>`, { right: `<a class="lnk" href="${A.href('system', 'teams')}">Teams</a>`, foot: waits ? `<span>${plural(waits, 'problem')} ${waits === 1 ? 'waits' : 'wait'}</span>${see}` : '' });
  const run = items.find(i => RUN.includes(i.state)), step = !run ? -1 : ['verify', 'verifying'].includes(run.state) ? 2 : run.state === 'applying' ? 1 : 0;
  const steps = [['Fix', 'It finds the cause and changes the smallest thing that repairs it'], ['Reload', win ? `Engine reloads wait for the install window, ${win}, the same one updates use` : `Engine reloads wait for the quiet hours, ${String(fx.quiet?.from ?? 1).padStart(2, '0')}:00 to ${String(fx.quiet?.to ?? 5).padStart(2, '0')}:00`], ['Prove', 'It runs the failing thing again. Only a passing run counts as fixed.']];
  const cap = fx.cap || {}, line = (fx.line || []).length, week = Date.now() - 7 * 864e5, fixed = items.filter(i => i.state === 'fixed' && (i.updated || 0) > week).length;
  const kv = `<div class="sy-kv">${[['Now', run ? esc(`${run.agentName}: ${ttl(run)}`) : fx.paused ? 'Paused' : 'Waiting for the next problem'], ['In line', line ? plural(line, 'issue') : waits ? `None, ${plural(waits, 'other')} ${waits === 1 ? 'waits' : 'wait'}` : 'None'], ...(whyWaits(fx) && !fx.paused ? [['Why it waits', esc(whyWaits(fx))]] : []), ['Fix runs today', `${n0(cap.used || 0)} of ${n0(cap.cap || 0)}`], ['Fixes this week', !fixed ? 'None' : fixed === 1 ? '1, proven' : `${n0(fixed)}, each one proven`]].map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join('')}</div>`;
  const how = `<div class="sy-steps">${steps.map(([a, b], i) => `<div class="sy-step">${lead(i < step ? 'check' : i === step ? 'refresh' : 'pulse', i < step ? 'pos' : i === step ? 'blue' : '')}<span><span>${a}</span><small>${esc(b)}</small></span></div>`).join('')}</div>`;
  const right = fx.paused ? btn('Resume', { icon: 'play', attrs: 'data-fixer="resume"' }) : btn('Pause', { icon: 'pause', attrs: 'data-fixer="pause"' });
  const every = fx.paused ? 'The fixer is paused' : 'The fixer checks again every few minutes';
  return ph ? `<section class="card sy-fx"><div class="card-head"><h3>The fixer</h3><span class="grow"></span>${right}</div><div class="card-body">${kv}<div class="sy-seeline">${see}</div></div><div class="sy-folds in">${foldIn('How the fixer works', `It fixes, reloads and proves. ${fx.paused ? 'It is paused.' : 'It checks every few minutes.'}`, `<div class="card-body">${how}</div>`)}</div></section>`
    : box('The fixer', `${kv}<div class="sy-under">${how}</div>`, { right, foot: `<span>${every}</span>${see}` });
}

// the proof of one fix. How it ended is the tag on top and the time is under the title, so neither is said twice (23 Dec 2026)
function proof(A, i) {
  if (!i) return;
  const res = i.result?.summary || '', pf = i.proof || '', broke = i.missing && i.missing !== i.title ? alone(i.missing) : '';
  A.drawer({ title: esc(ttl(i)), sub: esc([i.agentName, `${dm(i.updated)} at ${clock(i.updated)}`].filter(Boolean).join(', ')),
    body: `<div class="sy-proof"><div>${tag(ST[i.state] || i.state, i.state === 'fixed' ? 'pos' : 'grey')}</div><div class="sy-kv">${[...(broke ? [['Broke', esc(broke)]] : []), ['Tries', n0(i.tries || 0)], ...(res ? [['How', esc(alone(res))]] : [])].map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join('')}</div>
      ${pf ? `<div class="sy-log">${String(pf).split('\n').slice(0, 60).map(logLine).join('')}</div>` : '<p class="sy-dim" style="margin:0;font-size:13px">No proof run was needed: the problem went away before a fix</p>'}</div>`,
    foot: `${pf ? btn('Copy Log', { icon: 'copy', attrs: 'id="pf-copy"' }) : ''}<span class="grow"></span>${btn('Open in Logs', { href: agentOf(A, i) ? A.href('system', 'logs', agentOf(A, i)) : A.href('system', 'logs') })}` });
  document.getElementById('pf-copy')?.addEventListener('click', () => copy(A, pf, 'The proof log is copied'));
}

function report(A, D, again) {
  const ags = (D.is?.agents || A.agents.map(a => ({ id: a, name: A.agentName(a) })));
  A.form({ title: 'Report an issue', sub: 'The fixer looks at it like a problem the checks found. Say what is wrong in plain words.', fields: [
    { name: 'agent', label: 'Which agent', type: 'select', value: ags[0]?.id, options: ags.map(a => [a.id, a.name]) },
    { name: 'missing', label: 'What is wrong', required: true, hint: 'For example: the morning brief did not arrive today' },
    { name: 'evidence', label: 'What you saw', type: 'textarea', hint: 'An error, a time, or what it answered. Optional.' }], yes: 'Send to the Fixer' })
    .then(async v => { if (v && await A.act(null, () => A.ui('/health/issues/report', { method: 'POST', body: v }), 'Sent. The fixer picks it up next.') !== undefined) again(); });
}

// members see only their own agents' health, and what the fixer has open about them (what needs a person first)
export const mineLine = i => alone([i.needsYou && i.need ? plainLine(i.need) : '', [i.agentName, i.stateText, i.updated ? ago(i.updated) : ''].filter(Boolean).join(', ')].filter(Boolean).map(dot).join(' '));
async function mine(A, r, el) {
  el.innerHTML = skHead();
  let d; try { d = await A.ui('/health/mine'); } catch (e) { if (r.alive()) el.innerHTML = A.fail('health', e); return; }
  if (!r.alive()) return;
  const l = d.agents || d.items || [], fx = d.fixer || [], F = [...fx.filter(i => i.needsYou), ...fx.filter(i => !i.needsYou)], idOf = i => agentOf(A, i);
  el.innerHTML = head((n => (n ? `${n} of your agents ${n === 1 ? 'has' : 'have'} a problem` : 'Your agents work'))(l.filter(a => !a.ok).length), '', 'An admin sees the whole of Health. Here are the agents shared with you.')
    + `<div class="stack">${box('Your agents', l.length ? rows(l.map(a => ({ lead: A.av(a.agent || a.id, 24), main: esc(a.name || A.agentName(a.agent || a.id)), sub: (a.problems?.length ? a.problems.map(p => alone(unbracket(p.title))) : ['It works']).map(t => `<span class="sy-fact">${esc(t)}</span>`).join(''), right: a.ok === false ? tag('Has a problem', 'cau') : tag('Online', 'pos') }))) : '<p class="sy-empty-line">No agents are shared with you yet</p>', { flush: true })}
    ${box('The fixer on your agents', F.length ? rows(F.map(i => ({ lead: idOf(i) ? A.av(idOf(i), 24) : lead('pulse'), main: esc(ttl(i)), sub: esc(mineLine(i)), right: i.needsYou ? tag('Needs a person', 'cau') : tag(i.ended ? 'Done' : 'In work', i.ended ? 'grey' : 'blue') }))) : '<p class="sy-empty-line">The fixer has nothing open about your agents this week</p>', { flush: true })}</div>`;
  A.crumb();
}
