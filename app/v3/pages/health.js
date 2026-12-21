// System › Health (boards "Apps9 aqeelOS System Health" and "Health History"): are the agents working, what needs a
// person, what the fixer is doing (find, fix, reload, prove), fixes waiting for review, where model use goes, the parts
// of the engine. History (#/system/health/history): every problem of the last 30 days and how it ended, with its proof.
// The AI box has its own section now: one line at the bottom links there.
// Data (old front end health-page.js; server health-routes.mjs): /ui/health/agents, /ui/health/issues,
// /ui/health/issues/{close,retry,report}, /ui/health/fixer/{pause,resume}, /ui/health/cost, /ui/health/memory,
// /ui/health/code-changes[/done], /ui/health/resume, /ui/teams (escalations), /hapi/status (engine and gateway).
import { icon } from '../icons.js';
import { esc, ago, dm, clock, words, wordsLow, plural, n0, bytes, sentence } from '../fmt.js';
import { head, stats, tag, btn, icbtn, empty, skHead, skStats, sk, scopes, seg } from '../ui.js';
import { dot } from './lib.js';
import { brandLogo } from '../cues.js';
import { box, rows, lead, money, loadRate, hbars, failRow, copy, logLine } from './system-lib.js';
import { statuses, agentState, gbOf } from './box-lib.js';

const END = ['fixed', 'declined', 'gone', 'closed', 'expired'], RUN = ['fixing', 'applying', 'verify', 'verifying', 'rollback', 'reloaded-back'];
const ST = { queued: 'Queued', fixing: 'Being fixed', applying: 'Waiting to reload', rollback: 'Putting back', verify: 'Proof next', verifying: 'Proving', 'reloaded-back': 'Put back', needs_human: 'Needs you', stuck: 'Stuck', fixed: 'Fixed and proven', gone: 'Resolved by itself', closed: 'Closed', declined: 'Closed', expired: 'Closed' };
const needsYou = i => i.state === 'needs_human' || (i.state === 'stuck' && i.need);
// a schedule's folder in brackets ("[Client reports] Weekly report") is the list it sits in, not part of its name
const unbracket = t => String(t || '').replace(/\[[^\]]{1,40}\]\s*/g, '');
const ttl = i => dot(unbracket(i.title || i.missing || 'A problem'));

// round 4 (live, 21 Dec): Needs you showed file paths and raw JSON ("(~/.hermes/logs/gateway-exit-diag.log)", 'js: "{\"out\":...').
// A person reads one plain sentence; the detail stays on Logs and in the issue.
export function plainLine(t) {
  let s = String(t || '').replace(/\s*\((?:~|\/)[^)]*\)/g, '').replace(/\bexit\(s\)/g, 'exits').replace(/\b(\w+)\(s\)/g, '$1s');
  const j = s.search(/:\s*(?:js:\s*)?["'{\[]|\{\s*"|\\"/);
  if (j > 0) s = s.slice(0, j);
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > 180) s = s.slice(0, 180).replace(/\s+\S*$/, '') + '…';
  return s ? dot(s) : '';
}
export async function render(A, r, el) {
  await A.css('system');
  if (!A.isAdmin()) return mine(A, r, el);
  const hist = [].concat(r.arg || [])[0] === 'history';
  let D = {}, filt = 'all';
  A.bar(`${btn('Engine Console', { icon: 'terminal', href: A.href('box', 'console'), cls: 'sy-barbtn' })}${btn('Report an Issue', { kind: 'dark', icon: 'warn', attrs: 'id="h-rep" data-main', cls: 'sy-barbtn' })}`).querySelector('#h-rep').addEventListener('click', () => report(A, D, load));
  el.innerHTML = skHead() + (hist ? '' : skStats(4)) + `<div class="sy-split"><div class="stack">${['Needs you.', 'Your agents.'].map(t => `<section class="card"><div class="card-head"><h3>${t}</h3></div><div class="card-body">${sk(70)}${sk(50)}${sk(60)}</div></section>`).join('')}</div><div></div></div><p class="sk-note" data-loading>Checking every agent.</p>`;
  const load = async () => {
    const get = (p, o) => A.ui(p, o).catch(e => ({ _err: e }));
    // one source per number: cost from the usage ledger (as on Usage), agent states from each engine (as on Agents running),
    // the reload window from the install window (as on Updates)
    const [ag, is, led, mem, cc, res, st, tm, eng, inst, sys] = await Promise.all([get('/health/agents'), get('/health/issues'), get('/usage/ledger', { q: { days: 7 } }), get('/health/memory'), get('/health/code-changes'), get('/health/resume'), A.h('/status').catch(e => ({ _err: e })), get('/teams'), statuses(A).catch(() => ({})), get('/install'), A.h('/system/stats', 'default').catch(e => ({ _err: e })), loadRate(A)]);
    const cost = led._err ? led : { byAgent: (led.agent || []).map(a => ({ agent: a.key, name: a.name || A.agentName(a.key), cost: a.usd })).sort((a, b) => b.cost - a.cost), total: led.total?.usd || 0 };
    if (!r.alive()) return;
    if (ag._err && is._err) { el.innerHTML = A.fail('health', ag._err); return; }
    D = { ag, is, cost, mem, cc, res, st, tm, eng, inst, sys };
    hist ? drawHistory() : draw();
  };

  const tabs = items => `<div class="sy-tabsrow">${seg('h-tab', [['now', 'Now'], ['history', items ? `History <span class="cnt num">${items}</span>` : 'History']], hist ? 'history' : 'now', 'Now or history')}${D.is?.fixer?.on && !hist ? `<span class="sy-dim sy-r">${D.is.fixer.paused ? 'The fixer is paused.' : 'The fixer checks again every few minutes.'}</span>` : ''}</div>`;
  const draw = () => {
    const { ag, is, cost, mem, cc, res, st, tm, eng, inst, sys } = D;
    const A_ = ag.agents || [], items = is.items || [], fx = is.fixer || {};
    // an agent whose engine is down or partly working has a problem here too, in the same words as Agents running
    const agents = A_.filter(a => a.agent && (!A.agents?.length || A.agents.includes(a.agent))).map(a => { const k = eng && a.agent in eng ? agentState(eng[a.agent]) : null; return k && k.needs ? { ...a, ok: false, eng: k, problems: [{ kind: 'engine', title: `${a.name} ${k.why}` }, ...a.problems] } : { ...a, eng: k }; }), self = A_.find(a => !a.agent);
    const bad = agents.filter(a => !a.ok), idle = agents.filter(a => a.ok && a.eng && a.eng.label !== 'Online').length, working = agents.length - bad.length - idle, need = items.filter(needsYou), open = items.filter(i => !END.includes(i.state));
    const week = Date.now() - 7 * 864e5, fixedWeek = items.filter(i => i.state === 'fixed' && (i.updated || 0) > week).length;
    // the same number as the Problems column of Your agents; aqeelOS's own problems are counted under Needs you
    const errToday = agents.reduce((s, a) => s + a.problems.length, 0);
    const asks = need.length + (self?.problems.length || 0);
    const title = !bad.length && !asks ? 'Your agents work, and nothing needs you.'
      : !bad.length ? `Your agents work, and ${asks === 1 ? 'one thing waits' : wordsLow(asks) + ' things wait'} for you.`
      : `${words(bad.length)} of ${wordsLow(agents.length)} agents ${bad.length === 1 ? 'has a problem' : 'have problems'}${asks ? `, and ${asks === 1 ? 'one thing needs' : wordsLow(asks) + ' things need'} you` : ''}.`;
    const sub = 'aqeelOS checks every agent all day. The fixer repairs what it can by itself and proves each fix; what only a person can do lands under Needs you.' + (res?.line ? ' ' + dot(res.line) : '');
    const costTot = cost.total ?? (cost.byAgent || []).reduce((s, a) => s + (a.cost || 0), 0);
    const st4 = stats([
      // the same states as Agents running: a stopped or starting engine is not working, and not a problem either
      { k: 'Agents working', v: `${working} of ${agents.length}`, tone: bad.length ? 'cau' : '', sub: [bad.length ? plural(bad.length, 'agent') + ' with a problem' : '', idle ? `${idle} stopped or starting` : ''].filter(Boolean).join(', ') || 'All answer' },
      // round 4: "Problems now 4" with "none with the fixer" and one in Needs you did not add up; the line says where they are
      { k: 'Problems now', v: n0(errToday), tone: errToday ? 'neg' : '', sub: [asks ? `${n0(asks)} need you` : '', open.length ? `${n0(open.length)} with the fixer` : ''].filter(Boolean).join(', ') || 'None with the fixer' },
      { k: 'Fixes this week', v: n0(fixedWeek), sub: 'Each one proven' },
      { k: 'Cost this week', v: cost._err ? '—' : money(costTot), sub: 'At list prices', href: A.href('system', 'usage') },
    ]);

    // needs you: issues that wait on a person, and account problems of aqeelOS itself
    const needRows = [...(self?.problems || []).map(p => ({ lead: (p.kind === 'account' && p.account ? brandLogo([p.account.kind, p.account.provider, p.account.key, p.account.name], 20, false) : '') || lead('warn', 'cau'), main: esc(dot(unbracket(p.title))), sub: esc(plainLine(p.text)), right: btn(p.kind === 'account' ? 'Open Models' : 'Open', { href: p.kind === 'account' ? A.href('models') : A.href('system', 'health') }) })),
      ...need.map(i => ({ lead: lead('warn', 'cau'), main: esc(ttl(i)), sub: esc(plainLine([i.agentName, i.question || i.need].filter(Boolean).join('. '))), right: `${btn('Check Again', { attrs: `data-retry="${esc(i.id)}"` })}${icbtn('more', 'More', { attrs: `data-imenu="${esc(i.id)}"` })}` }))];
    const needCard = box('Needs you.', needRows.length ? rows(needRows) : `<div class="sy-boxline">${lead('check', 'pos')}<span>Nothing waits for you. The fixer handles what it can by itself.</span></div>`, { flush: true, right: needRows.length ? tag(String(needRows.length), 'cau') : '' });

    const memA = mem?.agents || {};
    // Size: what an agent sends with every message (the board's column). Shown when the server reports it.
    const sizeOf = a => a.size ?? a.prompt_bytes ?? memA[a.agent]?.prompt ?? null;
    const hasSize = agents.some(a => sizeOf(a) != null), hasMem = agents.some(a => memA[a.agent]?.used != null);
    const agRows = agents.map(a => {
      const p = a.problems[0], m = memA[a.agent];
      return `<tr data-agent="${esc(a.agent)}"><td class="wrap"><span class="who">${A.av(a.agent, 24)}<span class="two"><span>${esc(a.name)}</span>${p ? `<small>${esc(dot(unbracket(p.title)))}</small>` : ''}</span></span></td>
        <td>${a.ok ? (a.eng && a.eng.label !== 'Online' ? tag(a.eng.label, a.eng.tone) : tag('Online', 'pos')) : a.eng?.needs ? tag(a.eng.label, a.eng.tone) : tag(p?.kind === 'channel' ? 'Channel down' : p?.kind === 'schedule' ? 'A schedule failed' : 'Has a problem', 'cau')}</td>
        <td class="end num" data-l="Problems">${a.problems.length ? n0(a.problems.length) : '<span class="sy-dim">None</span>'}</td>
        ${hasSize ? `<td class="end num" data-l="Size">${sizeOf(a) != null ? esc(bytes(sizeOf(a))) : '<span class="sy-dim">—</span>'}</td>` : ''}
        ${hasMem ? `<td class="end num" data-l="Memory">${m?.used != null ? esc(bytes(m.used)) : '<span class="sy-dim">—</span>'}</td>` : ''}
        <td class="end">${icbtn('right', 'Open ' + a.name, { attrs: `data-go="${esc(a.agent)}"` })}</td></tr>`;
    }).join('');
    const agCard = box('Your agents.', `<div class="tbl-wrap"><table class="tbl sy-agtbl"><thead><tr><th>Agent</th><th>State</th><th class="end">Problems</th>${hasSize ? '<th class="end">Size</th>' : ''}${hasMem ? '<th class="end">Memory</th>' : ''}<th></th></tr></thead><tbody>${agRows}</tbody></table></div>`, { flush: true });

    const mw = !inst?._err && inst?.maintenance, win = mw ? (mw.text || `${mw.from} to ${mw.to}`) : null;
    const fixer = fixerCard(A, fx, items, win);
    const ccItems = cc.items || [];
    const ccCard = ccItems.length ? box('Fixes waiting for review.', rows(ccItems.map(c => ({ lead: lead('doc'), main: esc(c.kind === 'pr' ? `Fix for issue ${c.issue}.` : c.kind === 'hand' ? 'Hand edits on the live box.' : c.kind === 'drift' ? 'Changed on the box before a deploy.' : `Fixer change to code, issue ${c.issue}.`), sub: esc(`${(c.files || []).slice(0, 3).join(', ') || 'No file names'}, ${dm(c.at)} at ${clock(c.at)}.`), right: `${c.kind === 'pr' && /^https:\/\/github\.com\//.test(c.pr || '') ? btn('Open Pull Request', { href: c.pr, blank: true }) : ''}${c.kind === 'drift' || c.kind === 'fixer' ? btn('Taken into Git', { attrs: `data-ccdone="${esc(c.kind)}" data-name="${esc(c.name)}"` }) : ''}` }))), { flush: true, foot: '<span>A person merges each pull request and the next deploy ships it.</span>' }) : '';

    const parts = box('The parts.', rows([
      { lead: lead(st._err ? 'warn' : 'check', st._err ? 'neg' : 'pos'), main: 'The engine.', sub: st._err ? 'The engine did not answer.' : `Version ${esc(String(st.version || '').replace(/^v?/, 'v'))}, up ${esc(upFor(st.uptime_seconds)).replace(' ', '&nbsp;')}.`, right: st._err ? tag('Down', 'neg') : tag('Running', 'pos') },
      { lead: lead(st.gateway_running ? 'check' : 'warn', st.gateway_running ? 'pos' : 'neg'), main: 'The gateway.', sub: st.gateway_running ? 'Channels and schedules run through it.' : 'Channels and schedules wait until it runs again.', right: st._err ? tag('Unknown', 'grey') : st.gateway_running ? tag('Running', 'pos') : tag('Stopped', 'neg') },
    ]), { flush: true });

    const byA = (cost.byAgent || []).filter(a => a.cost > 0).slice(0, 5);
    const useCard = box('Where model use goes.', cost._err ? failRow('Cost', cost._err, false) : byA.length ? hbars(byA.map(a => [esc(a.name), a.cost]), money) : '<p class="sy-empty-line" style="padding:0">No model use in the last 7 days.</p>', { right: `<a class="lnk" href="${A.href('system', 'usage')}">Usage</a>` });
    const esc_ = is.escalations || {}, eA = Object.entries(esc_.agents || {});
    const escCard = box('Team escalations.', eA.length ? rows(eA.map(([a, e]) => ({ lead: A.av(a, 24), main: esc(A.agentName(a)), sub: esc(dot(typeof e === 'string' ? e : e.to || e.note || '')) }))) : `<p class="sy-empty-line">${esc(dot(esc_.note || 'No team gets problems yet.'))} Set it on Teams.</p>`, { flush: true, right: `<a class="lnk" href="${A.href('system', 'teams')}">Teams</a>` });

    const sm = sys && !sys._err ? sys : null;
    const boxSay = sm && sm.memory?.total ? `The AI box uses ${gbOf(sm.memory.used, sm.memory.total)} of RAM${sm.disk?.total ? ` and ${gbOf(sm.disk.used, sm.disk.total)} of disk` : ''}.` : 'The AI box did not send its numbers.';
    const boxLine = `<section class="card"><div class="sy-boxline">${lead('server')}<span>${esc(boxSay)}</span>${btn('Open the AI Box', { href: A.href('box', 'overview') })}</div></section>`;
    el.innerHTML = head(title, sub) + tabs(items.filter(i => END.includes(i.state)).length || null) + `<div class="sy-stats">${st4}</div>`
      + `<div class="sy-split"><div class="stack">${needCard}${agCard}${ccCard}${useCard}</div><div class="stack">${fixer}${parts}${escCard}</div></div><div class="stack" style="margin-top:16px">${boxLine}</div>`;
    A.crumb();
  };

  const drawHistory = () => {
    const items = (D.is.items || []).filter(i => END.includes(i.state) && (i.updated || 0) > Date.now() - 30 * 864e5).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    const proven = items.filter(i => i.state === 'fixed').length;
    const pick = { all: items, fixed: items.filter(i => i.state === 'fixed'), gone: items.filter(i => i.state === 'gone'), closed: items.filter(i => ['closed', 'declined', 'expired'].includes(i.state)) }[filt];
    const title = !items.length ? 'No problems in the last 30 days.' : `${words(items.length)} ${items.length === 1 ? 'problem' : 'problems'} in 30 days${proven === items.length ? ', and every fix was proven' : proven ? `, and ${wordsLow(proven)} ${proven === 1 ? 'was' : 'were'} fixed and proven` : ''}.`;
    const groups = {}; for (const i of pick) (groups[dm(i.updated)] ||= []).push(i);
    const list = pick.length ? Object.entries(groups).map(([d, l]) => `<div class="sy-day">${esc(d)}</div>` + rows(l.map(i => ({ lead: lead(i.state === 'fixed' ? 'check' : i.state === 'gone' ? 'pulse' : 'x', i.state === 'fixed' ? 'pos' : ''), main: esc(ttl(i)), sub: esc([i.agentName, `${dm(i.updated)} at ${clock(i.updated)}`].filter(Boolean).join(', ') + '.'),
      right: `${tag(ST[i.state] || i.state, i.state === 'fixed' ? 'pos' : 'grey')}${btn(i.state === 'fixed' ? 'Proof' : 'Details', { attrs: `data-proof="${esc(i.id)}"` })}` })))).join('')
      : `<p class="sy-empty-line">${items.length ? 'Nothing of this kind in the last 30 days.' : 'Problems the fixer handled show here, with how each one ended.'}</p>`;
    el.innerHTML = head(title, 'Every problem the checks found, how it ended and the proof of each fix. Closed problems come back by themselves if they happen again.') + tabs(items.length || null)
      + `<div class="sy-chip-row" style="margin-bottom:16px">${scopes('h-f', [['all', 'All', items.length], ['fixed', 'Fixed and proven', items.filter(i => i.state === 'fixed').length], ['gone', 'Resolved by itself', items.filter(i => i.state === 'gone').length], ['closed', 'Closed', items.filter(i => ['closed', 'declined', 'expired'].includes(i.state)).length]], filt)}</div>`
      + box(null, list, { flush: true });
    A.crumb('History');
  };

  el.addEventListener('click', async e => {
    const t = e.target;
    const tab = t.closest('[data-seg="h-tab"] [data-v]'); if (tab) return A.go(tab.dataset.v === 'history' ? A.href('system', 'health', 'history') : A.href('system', 'health'));
    const f = t.closest('[data-scope="h-f"] [data-v]'); if (f) { filt = f.dataset.v; return drawHistory(); }
    const g = t.closest('[data-go]'); if (g) return A.go(A.href('agents', g.dataset.go));
    const rt = t.closest('[data-retry]'); if (rt) { if (await A.act(rt, () => A.ui('/health/issues/retry', { method: 'POST', body: { id: rt.dataset.retry } }), 'The fixer checks it again.') !== undefined) load(); return; }
    const im = t.closest('[data-imenu]'); if (im) return A.popover(im, [{ label: 'Not Needed', icon: 'x', run: async () => { if (await A.confirm({ title: 'Close this issue?', body: 'The fixer stops working on it and it goes to History. If the problem comes back, it is filed again.', yes: 'Close Issue', no: 'Keep', danger: false }) && await A.act(null, () => A.ui('/health/issues/close', { method: 'POST', body: { id: im.dataset.imenu } }), 'Closed.') !== undefined) load(); } }]);
    const fp = t.closest('[data-fixer]'); if (fp) { const k = fp.dataset.fixer; if (await A.act(fp, () => A.ui('/health/fixer/' + k, { method: 'POST', body: {} }), k === 'pause' ? 'The fixer is paused.' : 'The fixer runs again.') !== undefined) load(); return; }
    const cd = t.closest('[data-ccdone]'); if (cd) { if (await A.act(cd, () => A.ui('/health/code-changes/done', { method: 'POST', body: { kind: cd.dataset.ccdone, name: cd.dataset.name } }), 'Cleared.') !== undefined) load(); return; }
    const pr = t.closest('[data-proof]'); if (pr) return proof(A, (D.is.items || []).find(i => i.id === pr.dataset.proof));
  });
  await load();
}

const upFor = s => !s ? 'a moment' : s >= 86400 ? plural(Math.floor(s / 86400), 'day') : s >= 3600 ? plural(Math.floor(s / 3600), 'hour') : plural(Math.max(1, Math.floor(s / 60)), 'minute');

function fixerCard(A, fx, items, win) {
  if (!fx.on) return box('The fixer.', `<p class="sy-empty-line" style="padding:0">The fixer is off. Problems are listed, and nothing is repaired by itself. Turn it on under Teams.</p>`, { right: `<a class="lnk" href="${A.href('system', 'teams')}">Teams</a>` });
  const run = items.find(i => RUN.includes(i.state)), step = !run ? -1 : ['verify', 'verifying'].includes(run.state) ? 2 : run.state === 'applying' ? 1 : 0;
  const steps = [['Fix.', 'It finds the cause and changes the smallest thing that repairs it.'], ['Reload.', win ? `Engine reloads wait for the install window, ${win}, the same one updates use.` : `Engine reloads wait for the quiet hours, ${String(fx.quiet?.from ?? 1).padStart(2, '0')}:00 to ${String(fx.quiet?.to ?? 5).padStart(2, '0')}:00.`], ['Prove.', 'It runs the failing thing again. Only a passing run counts as fixed.']];
  const cap = fx.cap || {}, line = (fx.line || []).length;
  return box('The fixer.', `<div class="sy-steps">${steps.map(([a, b], i) => `<div class="sy-step">${lead(i < step ? 'check' : i === step ? 'refresh' : 'pulse', i < step ? 'pos' : i === step ? 'blue' : '')}<span><span>${a}</span><small>${b}</small></span></div>`).join('')}</div>
    <div class="sy-kv" style="margin-top:16px">${[['Now', run ? esc(`${run.agentName}: ${ttl(run)}`) : fx.paused ? 'Paused.' : 'Waiting for the next problem.'], ['In line', line ? plural(line, 'issue') : 'None'], ['Fix runs today', `${n0(cap.used || 0)} of ${n0(cap.cap || 0)}`]].map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join('')}</div>`,
  { right: fx.paused ? btn('Resume', { icon: 'play', attrs: 'data-fixer="resume"' }) : btn('Pause', { icon: 'pause', attrs: 'data-fixer="pause"' }) });
}

function proof(A, i) {
  if (!i) return;
  const res = i.result?.summary || '', pf = i.proof || '';
  A.drawer({ title: esc(ttl(i)), sub: esc([i.agentName, ST[i.state], `${dm(i.updated)} at ${clock(i.updated)}`].filter(Boolean).join(', ') + '.'),
    body: `<div class="sy-proof"><div class="sy-kv">${[['Broke', esc(dot(i.missing || i.title || ''))], ['How it ended', esc(ST[i.state] || i.state) + '.'], ['Tries', n0(i.tries || 0)], ...(res ? [['How', esc(dot(res))]] : [])].map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join('')}</div>
      ${pf ? `<div class="sy-log">${String(pf).split('\n').slice(0, 60).map(logLine).join('')}</div>` : '<p class="sy-dim" style="margin:0;font-size:13px">No proof run was needed: the problem went away before a fix.</p>'}</div>`,
    foot: `${pf ? btn('Copy Log', { icon: 'copy', attrs: 'id="pf-copy"' }) : ''}<span class="grow"></span>${btn('Open in Logs', { href: A.href('system', 'logs') })}` });
  document.getElementById('pf-copy')?.addEventListener('click', () => copy(A, pf, 'The proof log is copied.'));
}

function report(A, D, again) {
  const ags = (D.is?.agents || A.agents.map(a => ({ id: a, name: A.agentName(a) })));
  A.form({ title: 'Report an issue', sub: 'The fixer looks at it like a problem the checks found. Say what is wrong in plain words.', fields: [
    { name: 'agent', label: 'Which agent', type: 'select', value: ags[0]?.id, options: ags.map(a => [a.id, a.name]) },
    { name: 'missing', label: 'What is wrong', required: true, hint: 'For example: the morning brief did not arrive today.' },
    { name: 'evidence', label: 'What you saw', type: 'textarea', hint: 'An error, a time, or what it answered. Optional.' }], yes: 'Send to the Fixer' })
    .then(async v => { if (v && await A.act(null, () => A.ui('/health/issues/report', { method: 'POST', body: v }), 'Sent. The fixer picks it up next.') !== undefined) again(); });
}

// members see only their own agents' health
async function mine(A, r, el) {
  el.innerHTML = skHead();
  let d; try { d = await A.ui('/health/mine'); } catch (e) { if (r.alive()) el.innerHTML = A.fail('health', e); return; }
  if (!r.alive()) return;
  const l = d.agents || d.items || [];
  el.innerHTML = head(l.some(a => !a.ok) ? 'One of your agents has a problem.' : 'Your agents work.', 'An admin sees the whole of Health. Here are the agents shared with you.')
    + box('Your agents.', l.length ? rows(l.map(a => ({ lead: A.av(a.agent || a.id, 24), main: esc(a.name || A.agentName(a.agent || a.id)), sub: esc(a.problems?.[0] ? dot(a.problems[0].title) : 'Working.'), right: a.ok === false ? tag('Has a problem', 'cau') : tag('Online', 'pos') }))) : '<p class="sy-empty-line">No agents are shared with you yet.</p>', { flush: true });
  A.crumb();
}
