// The heavier half of System › Health (25 Dec 2026: these were only in the old design): what each agent sends with every message,
// its map and memory, the last deploy check, a look at the text of a code change, and the Efficiency tab.
// Read after the page is drawn, once per visit, and never on a timer: /ui/health/graph[/accept,/enable], /ui/health/memory,
// /ui/live-test, /ui/health/code-changes?kind&name, /ui/health/efficiency (only when its tab is opened).
import { esc, dm, clock, plural, n0, bytes, big, alone, ago, listWords } from '../fmt.js';
import { tag, btn, card, seg, fold, table, two, tryAgain, didNotLoad, empty } from '../ui.js';
import { rows, lead, copy, logLine } from './system-lib.js';

// ---------------------------------------------------------------- words (tested on their own)
export const share = x => (x >= .995 ? '100%' : x >= .1 ? Math.round(x * 100) + '%' : x >= .005 ? (x * 100).toFixed(1).replace(/\.0$/, '') + '%' : x > 0 ? 'Under 1%' : '0%');
const REASON = { rate_limit: 'the AI model was busy', upstream_rate_limit: 'the AI model was busy', overloaded: 'the AI model was busy', server_error: 'the AI model did not answer', timeout: 'the AI model did not answer in time', gateway_connection: 'the connection to the AI model broke', empty_response: 'the AI model sent an empty answer', auth: 'the AI account needs signing in again', auth_permanent: 'the AI account needs signing in again', billing: 'the AI account is out of credit', context_overflow: 'the chat grew too long', interpreter_shutdown: 'the system restarted while it answered', loop_error: 'something went wrong while it answered', unknown: 'the cause was not recorded' };
export function dropSay(d) {
  if (!d?.n) return '';
  return `${plural(d.n, 'failed message')} this week${d.recovered ? `, ${d.recovered} answered after trying again by itself` : ''}${d.failed && d.top ? `. Mostly: ${REASON[d.top] || String(d.top).replace(/_/g, ' ')}` : ''}`;
}
// an agent whose memory only ever grows, and when the box would be full at that pace
export function growSay(g, mem) {
  if (!g) return '';
  const left = mem?.limit && mem.used && g.perDay > 0 ? Math.ceil((mem.limit - mem.used) / g.perDay) : null;
  return `Its memory grew every day for ${g.days} days, from ${bytes(g.from)} to ${bytes(g.to)}` + (left != null && left <= 30 ? `. At this pace the AI box (${bytes(mem.limit)}) is full in about ${plural(left, 'day')}` : '');
}
export function boxSay(b) {
  if (!b?.limit || b.used == null) return '';
  const top = (b.apps || []).slice(0, 4).map(a => `${a.name} ${bytes(a.bytes)}`), g = (b.growing || []).slice(0, 2).map(x => `${x.name} grew from ${bytes(x.from)} to ${bytes(x.to)} in ${plural(x.hours, 'hour')}`);
  return alone([`The AI box uses ${Math.round(b.used / b.limit * 100)}% of its ${bytes(b.limit)} memory limit${b.level === 'low' ? ' and closes idle screens and browsers by itself' : b.level === 'tight' ? ', close to where it closes idle screens by itself' : ''}.`, top.length ? `Biggest: ${listWords(top)}.` : '', g.length ? `${g.join('. ')}.` : ''].filter(Boolean).join(' '));
}
export function mapSay(m) {
  if (!m || m.on === false) return '';
  const w = { ready: `Its map is ready${m.nodes ? `, ${plural(m.nodes, 'item')}` : ''}${m.lastOk ? `, updated ${ago(m.lastOk)}` : ''}`, building: `Its map is being built${m.waiting ? `, ${plural(m.waiting, 'document')} waiting` : ''}`, updating: 'Its map is updating', 'needs-model': 'Its documents wait for an AI model to read them', nothing: 'It has nothing to map yet', failed: 'Its map did not update, it tries again later' }[m.state] || 'Its map is not built yet';
  return w + (m.notice ? `. ${alone(m.notice)}` : '');
}
const over = z => z?.level === 'warn';
export const sizeSay = z => (z?.total ? `Sends ${bytes(z.total)} with every message` + (over(z) ? `, ${bytes(z.over)} over its budget of ${bytes(z.budget)}` : z.budget ? `, of a budget of ${bytes(z.budget)}` : '') : '');
// everything known about one agent, one line each: [text, needs a look]
export function agentFacts(a, mem, graph) {
  const g = graph?.agents?.[a.agent], m = mem?.agents?.[a.agent];
  return [[sizeSay(g?.size), over(g?.size)], [mapSay(g?.map), g?.map?.on !== false && g?.map?.state === 'failed'],
    [m?.growing ? growSay(m.growing, mem) : m?.now ? `Uses ${bytes(m.now)} of memory now` : '', !!m?.growing],
    [dropSay(a.drops), !!a.drops?.failed], [a.posting?.text ? alone(a.posting.text) : '', !!a.posting?.unrecorded], [a.plugins?.text ? alone(a.plugins.text) : '', !!a.plugins?.warn]].filter(f => f[0]);
}
// what the last deploy check said: [tone, title, line]
export function deploySay(x) {
  if (!x) return null;
  const u = x.undo, v = x.sha ? `, version ${String(x.sha).slice(0, 7)}` : '';
  return x.ok ? ['pos', 'The last deploy check', `Passed ${ago(x.at)}${v}`] : ['neg', 'The last deploy check', `Failed ${ago(x.at)}${v}. ${u ? (u.ok ? 'The version before it was put back by itself' : 'Putting the version before it back failed too') : 'Nothing was put back'}`];
}
// a code change on the live box: its title when it is no fix of the Fixer, and what it waits for (code-changes.mjs)
export const behind = c => c.kind === 'hand' && c.name === 'behind-main';
export function changeSay(c) {
  if (behind(c)) return alone(c.note || 'GitHub has newer code. Deploy it so every server runs the same version.');
  if (c.kind === 'drift') return 'The deploy saved this before it put the files from Git in place. If it is a fix, take it into Git, or it is lost.';
  if (c.kind === 'hand') return 'The next deploy puts the old files back. Take the change into Git, or undo it on the box.';
  if (c.kind !== 'pr' || c.state === 'pr' || c.pr) return '';
  return c.state === 'error' ? `The pull request is not open yet: ${alone(c.why || 'GitHub did not answer')}. It tries again.` : 'Waits for review. A GitHub token is needed to open its pull request.';
}

// ---------------------------------------------------------------- what each agent uses
// { title, sub, body, look } of the card, for the phone's fold and the computer's
export function usesCard(A, agents, M) {
  const { mem, graph } = M, all = agents.map(a => ({ a, f: agentFacts(a, mem, graph), p: graph?.agents?.[a.agent]?.proposal })).filter(x => x.f.length);
  if (!all.length) return null;
  const look = all.filter(x => x.f.some(f => f[1])).length, on = graph?.enabled;
  all.sort((x, y) => y.f.some(f => f[1]) - x.f.some(f => f[1]));
  const list = rows(all.map(({ a, f, p }) => ({ lead: A.av(a.agent, 24), main: esc(a.name), sub: f.map(([t, w]) => `<span class="sy-fact"${w ? ' data-tone="cau"' : ''}>${esc(t)}</span>`).join(''),
    right: p?.sections?.length ? btn(`Move ${plural(p.sections.length, 'Section')} to Its Map`, { attrs: `data-gmove="${esc(a.agent)}"` }) : '', cls: 'sy-uses' })));
  const maps = on && !on.all ? `<div class="r sy-uses">${lead('search')}<span class="two"><span>Agent maps</span><small>${esc(on.agents?.length ? `On for ${listWords(on.agents.map(id => A.agentName(id)))} only` : 'On for no agent yet')}. A map lets an agent find its own documents without reading them all</small></span>${btn('Turn On for Every Agent', { attrs: 'data-gall' })}</div>` : '';
  const bx = boxSay(mem?.box), boxRow = bx ? `<div class="r sy-uses">${lead('server', mem.box.level !== 'ok' && mem.box.level ? 'cau' : '')}<span class="two"><span>The AI box</span><small>${esc(bx)}</small></span>${btn('Open the AI Box', { href: A.href('box', 'overview') })}</div>` : '';
  return { title: 'What each agent uses', sub: 'What it sends with every message, its map, its memory and failed messages', body: list + (maps || boxRow ? `<div class="rows sy-usesmore">${maps}${boxRow}</div>` : ''), look };
}
// the two changes of that card; true when something changed
export async function moveToMap(A, agent, graph, b) {
  const p = graph?.agents?.[agent]?.proposal; if (!p) return false;
  if (!await A.confirm({ title: `Move ${plural(p.sections.length, 'section')} to the map of ${A.agentName(agent)}?`, body: `These parts of its instructions are things to look up, not rules. They move into its map and a one-line pointer stays, so every message gets ${bytes(p.saves)} smaller. The old instructions are kept as a backup and in History.`,
    list: p.sections.map(x => ['note', `${alone(x.title)}, ${bytes(x.bytes)}`]), yes: 'Move Them', no: 'Keep as It Is', danger: false })) return false;
  const r = await A.act(b, () => A.ui('/health/graph/accept', { method: 'POST', body: { agent, ids: p.sections.map(s => s.id) } }));
  if (r === undefined) return false;
  A.toast(`Moved ${plural(r.moved?.length || 0, 'section')} to the map`); return true;
}
export async function mapEveryone(A, b) {
  if (!await A.confirm({ title: 'Map every agent?', body: 'Each agent gets a map of its own documents and code and a small search tool. The documents are read for free through your Google AI plan. Each tool is one more small program on the AI box, about 1 GB of memory for all agents together.', yes: 'Turn On', no: 'Not Now', danger: false })) return false;
  return await A.act(b, () => A.ui('/health/graph/enable', { method: 'POST', body: { all: true } }), 'Maps are on for every agent') !== undefined;
}

// ---------------------------------------------------------------- the last deploy check
export function deployRow(x) {
  const s = deploySay(x); if (!s) return '';
  return `<div class="r">${lead(x.ok ? 'check' : 'warn', s[0])}<span class="two"><span>${s[1]}</span><small>${esc(s[2])}</small></span>${btn('Details', { attrs: 'data-deploy' })}</div>`;
}
export function deployDrawer(A, x) {
  const line = (t, l, tone, ic) => (l?.length ? `<h4 class="sy-dh">${t}</h4><div class="rows sy-sections">${l.map(f => `<div class="r sy-plain">${lead(ic, tone)}<span class="two"><span>${esc(alone(f))}</span></span></div>`).join('')}</div>` : '');
  A.drawer({ title: 'The last deploy check', sub: esc(`${dm(x.at)} at ${clock(x.at)}`), body: `<div class="sy-proof"><div>${tag(x.ok ? 'Passed' : 'Failed', x.ok ? 'pos' : 'neg')}</div>
    <p class="sy-dtext">After each deploy a test checks the tool servers, the schedules, the engine, a test message and the answer of a test agent. When it fails, the version before it comes back by itself.</p>
    <div class="sy-kv">${[['Version', x.sha ? String(x.sha).slice(0, 12) : 'Not recorded'], ...(x.undo ? [['Now running', `${String(x.undo.to || '').slice(0, 12) || 'The version before it'}${x.undo.ok ? '' : ', putting it back failed'}`]] : [])].map(([k, v]) => `<div><span>${k}</span><span>${esc(v)}</span></div>`).join('')}</div>
    ${line('What failed', x.failed, 'neg', 'warn')}${line('The test agent could not take part', x.setup, 'cau', 'warn')}${line('Seen, but not counted: it depends on what the AI model chose', x.warned, '', 'info')}</div>`,
  foot: `<span class="grow"></span>${btn('Open the Log', { href: A.href('system', 'logs') })}` });
}

// ---------------------------------------------------------------- the text of a code change
export async function viewChange(A, c, name, b) {
  const d = await A.act(b, () => A.ui('/health/code-changes', { q: { kind: c.kind, name: c.name } })); if (d === undefined) return;
  const text = String(d.text || '');
  A.drawer({ title: esc(alone(name)), sub: esc(`${(c.files || []).slice(0, 3).join(', ') || 'No file names'}, ${dm(c.at)} at ${clock(c.at)}`), body: text.trim() ? `<div class="sy-log">${text.split('\n').slice(0, 1200).map(logLine).join('')}</div>` : empty('Nothing to show', 'The saved change is empty', 'doc'),
    foot: text.trim() ? `${btn('Copy', { icon: 'copy', attrs: 'id="cc-copy"' })}<span class="grow"></span>` : '' });
  document.getElementById('cc-copy')?.addEventListener('click', () => copy(A, text, 'The change is copied'));
}

// ---------------------------------------------------------------- the Efficiency tab
const none = t => `<p class="sy-empty-line">${t}</p>`;
export function effHtml(A, d, win, ph) {
  if (d.error && !d.d7) return card(null, `<p class="sy-empty-line">${esc(alone(d.error))}</p>`, { flush: true });
  const W = d[win] || { agents: [], total: {} }, fl = d.flags || [], shown = fl.slice(0, 6), span = win === 'h24' ? 'in the last 24 hours' : 'in the last 7 days';
  const look = card('What to look at', shown.length ? rows(shown.map(f => ({ lead: lead(f.level === 'note' ? 'info' : 'warn', f.level === 'note' ? '' : 'cau'), main: esc(alone(f.text)), cls: 'sy-plain' }))) + (fl.length > shown.length ? none(`And ${fl.length - shown.length} more`) : '')
    : rows([{ lead: lead('check', 'pos'), main: 'Nothing to look at', sub: 'No very long chat, no schedule that mostly finds nothing to do, no agent that reads everything again' }]), { flush: true });
  const idOf = x => (A.agents || []).find(a => a === x.agent) || (A.agents || []).find(a => A.agentName(a) === x.name), ags = (W.agents || []).slice(0, 12);
  const kindT = a => table([{ l: 'Kind of work' }, { l: 'Share', end: true }, { l: 'Runs', end: true }, { l: 'New text', end: true }], a.kinds.slice(0, 8).map(k => ({ c: [
    two(esc(alone(k.label)), esc(alone([k.kind === 'schedule' ? 'Schedule' : '', k.gate?.skips ? `${plural(k.gate.skips, 'check')} skipped before using the model` : ''].filter(Boolean).join(', ')))), share(k.share), n0(k.runs),
    k.reuse == null ? '—' : k.reuse < 60 && k.tokens >= 3e5 ? `<span class="sy-val cau">${100 - k.reuse}%</span>` : `${100 - k.reuse}%`] })), { cls: 'sy-kinds' }) + (a.kinds.length > 8 ? none(`And ${a.kinds.length - 8} smaller ones`) : '');
  const where = card('By agent', ags.length ? `<div class="sy-folds">${ags.map((a, i) => { const id = idOf(a);
    return fold(esc(a.name), esc([plural(a.runs, 'run'), a.reuse != null ? `${100 - a.reuse}% new text` : '', a.folded ? `${plural(a.folded, 'chat')} went on after shortening` : ''].filter(Boolean).join(', ')), kindT(a), { open: !ph && !i, right: `<span class="sy-share"><b class="num">${share(a.share)}</b><i><i style="width:${Math.max(2, Math.round(a.share * 100))}%"></i></i></span>` }).replace('class="card fold"', 'class="fold"').replace('<summary>', `<summary>${id ? A.av(id, 24) : lead('users')}`); }).join('')}</div>` : none(`No model use ${span}`), { flush: true, right: effSeg(win) });
  const bg = (d.biggest || []).slice(0, 6), bigC = card('The biggest chats', bg.length ? rows(bg.map(b => ({ lead: idOf(b) ? A.av(idOf(b), 24) : lead('chat'), main: esc(alone(b.title || 'A chat')), sub: `<span class="sy-fact"${b.context > 2e5 ? ' data-tone="cau"' : ''}>${big(b.context)} tokens with every message</span><span class="sy-fact">${esc([b.name, b.source, plural(b.calls || 0, 'message'), ago(b.at)].filter(Boolean).join(', '))}</span>` }))) : none('No chats this week'), { flush: true, foot: '<span>Over 200,000 tokens, start a new chat</span>' });
  const lp = d.loops || [], loops = fold('What aqeelOS does by itself', `${plural(lp.length, 'background job')} since it started`, lp.length ? table([{ l: 'Job' }, { l: 'Ran', end: true }, { l: 'Skipped', end: true }, { l: 'Took', end: true }], lp.slice(0, 14).map(l => ({ c: [two(esc(alone(l.name)), esc(alone(l.why || ''))), n0(l.runs), n0(l.skipped), l.errors ? `<span class="sy-val cau">${esc(l.text)}, ${plural(l.errors, 'error')}</span>` : esc(l.text)] })), { cls: 'sy-kinds' }) + none('Skipped means it looked and nothing had changed, so no work was done') : none('Nothing counted yet'));
  const acc = (d.accounts || []).filter(a => a.windows?.length), accC = acc.length ? card('Claude accounts now', rows(acc.map(a => ({ lead: lead('key'), main: esc(a.name), sub: esc(a.windows.map(x => `${x.label} ${x.used}% used`).join(', ')) }))), { flush: true, right: `<a class="lnk" href="${A.href('models')}">Models</a>` }) : '';
  const cad = d.cadence?.d7 ? `The 30-minute rule left out ${plural(d.cadence.h24, 'start')} in 24 hours and ${plural(d.cadence.d7, 'start')} in 7 days of schedules that have no check of their own.` : '';
  const how = fold('How this is counted', 'From the agents’ own records', `<div class="card-body sy-dtext"><p>Share is the part of all model use ${span}. New text counts once, text the model saves for later 1.25 times, text it has read before a tenth, and text it writes five times. The price of the model counts too. A chat counts in full while it still goes on.</p><p>${esc([W.folded ? `${plural(W.folded, 'chat')} went on in a new chat after shortening ${span}.` : `No chat was shortened into a new one ${span}.`, d.proxyFolds != null ? `Long chats have ${plural(d.proxyFolds, 'older part')} folded into summaries so far, over all agents.` : '', cad].filter(Boolean).join(' '))}</p>${d.failed?.length ? `<p>${esc(`Not read this time: ${listWords(d.failed)}`)}</p>` : ''}</div>`);
  return ph ? `<div class="stack">${look}${where}${bigC}${accC}${loops}${how}</div>` : `<div class="sy-split sy-eff"><div class="stack">${where}${loops}</div><div class="stack">${look}${bigC}${accC}${how}</div></div>`;
}
// the headline: who uses the most of it
export const effTitle = (d, win) => { const a = (d?.[win]?.agents || [])[0]; return !a ? `No model use in ${win === 'h24' ? '24 hours' : '7 days'}` : d[win].agents.length === 1 ? `${a.name} uses all of it` : `${a.name} uses the most, ${share(a.share)}`; };
const effSeg = win => seg('h-win', [['h24', '24 hours'], ['d7', '7 days']], win, 'Time');
export const effFail = e => card(null, `<div class="st-card"><h3>${didNotLoad('The efficiency numbers')}</h3><p>${esc(alone(e?.message || 'The server did not answer'))}</p><div class="nd-acts">${tryAgain('data-effagain')}</div></div>`, { flush: true });
