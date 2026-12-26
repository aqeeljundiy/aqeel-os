// System › Activity (board "Apps9 aqeelOS System Activity"): the quiet log of what happened by itself and needs nobody:
// agents' own runs, silent fixes, restarts, model switches, setting changes. One row per problem: one that came back shows
// "Since 14:02, 3 times". A raw error never leads; a plain line does and the raw text opens under it with Details.
// New version 23 Dec 2026: each day starts with what went wrong and its repair, and the four kinds are chips beside the search.
// Data (old front end activity-page.js; server news.mjs): /ui/activity {items:[{t,title,text,count,since,go,kind,icon}]}.
import { icon } from '../icons.js';
import { esc, clock, listWords, alone, plural } from '../fmt.js';
import { head, empty, skHead, sk, btn, scopes, tryAgain } from '../ui.js';
import { lower } from './lib.js';
import { box, lead } from './system-lib.js';
import { platformName } from './box-lib.js';
import { agentNeed, scheduleFix, fixBtn, runAgain } from './needs.js';

const FAIL = /\b(?:stopped connecting|is broken|is missing its tools|is down|stopped answering|keeps? (?:failing|dropping)|kept dropping|cannot start|does not start|failed|ran out of time|stopped a run|lost \()/i;
const OK = /\b(?:works again|working again|answers again|is back|back on|reconnected|fixed|finished|passed)\b/i;
const RAW = /^\s*[A-Z]\w*(?:Error|Exception)\b|MCP server '|Traceback|transports failed|\bHTTP \d{3}\b|\bE(?:CONN\w+|TIMEDOUT|NOTFOUND)\b/;
const KINDS = [['all', 'All'], ['fail', 'Problems'], ['ok', 'Fixed and back'], ['other', 'Runs and changes']];
export const kindOf = x => FAIL.test(x.title) ? 'fail' : OK.test(x.title) ? 'ok' : 'other';
const dayOf = t => { const d = new Date(t), n = new Date(), y = new Date(n - 864e5); return d.toDateString() === n.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); };

// ["13 things done by itself this week", "2 went wrong"]
export function activityTitle(week) {
  if (!week.length) return ['Nothing happened by itself this week', ''];
  const n = week.length, bad = week.filter(x => kindOf(x) === 'fail').length, asks = week.filter(x => x.ask && !x.resolved).length;
  const more = [bad ? `${bad === n ? (n === 1 ? 'It' : 'All of them') : bad} went wrong` : '', asks ? `${plural(asks, 'fix', 'fixes')} ${asks === 1 ? 'asks' : 'ask'} for your yes` : ''].filter(Boolean);
  return [`${plural(n, 'thing')} done by itself this week`, listWords(more)];
}
// what went wrong first, each part newest first
export const problemsFirst = l => [...l.filter(x => kindOf(x) === 'fail'), ...l.filter(x => kindOf(x) !== 'fail')];
// a channel that is still down now: the agent and the app this event names, with that agent's own reason and repair (needs.js)
export function channelNeed(A, x, agents) {
  const said = lower(x.title);
  for (const a of agents || []) for (const p of a.problems || []) if (p.kind === 'channel' && said.includes(lower(platformName(p.channel?.id || ''))) && said.includes(lower(A.agentName(a.agent)))) return agentNeed(A, a.agent, { eng: { gateway_state: 'running' }, health: { problems: [p] } });
  return null;
}

// the engine's own events since the web app started, for admins (/ui/system-events {t, kind, why}), so a channel that dropped for a moment is explained
const BECAUSE = [[/^restart from the app/, 'Someone pressed Restart.'], [/WhatsApp linked/, 'A WhatsApp number was linked.'], [/removed from/, 'A channel was removed.'], [/^reconnect/, 'A channel of the main agent was reconnected.'], [/^(paused|resumed)/, 'A channel was paused or resumed.'], [/no gateway was running/, 'It had stopped, so it was started again.'], [/restored/, 'An agent was restored.']];
export function eventItem(e) {
  const why = String(e.why || '');
  if (e.kind === 'memory') return { t: e.t, title: 'The AI box was low on memory', text: `${alone(why)}. Idle browsers close by themselves.`, icon: 'pulse', go: 'system/health' };
  if (e.kind === 'memory-freed') return { t: e.t, title: 'Memory was freed on the AI box', text: why, icon: 'pulse', go: 'system/health' };
  return { t: e.t, title: 'Agents restarted for a moment', text: `${e.kind === 'restart-self' ? 'The engine restarted on its own, usually after a settings change.' : BECAUSE.find(b => b[0].test(why))?.[1] || (why ? alone(why).replace(/^./, c => c.toUpperCase()) + '.' : 'aqeelOS restarted them.')} Channels reconnected by themselves.`, icon: 'refresh', go: 'channels/channels' };
}

export async function render(A, r, el) {
  await A.css('system');
  let q = '', kind = 'all', items = [], health = [];
  // search and the kinds are the page's own: a row under the heading (the phone top bar rule)
  A.bar('');
  const tools = () => `<div class="sy-toolrow"><label class="search sy-search">${icon('search')}<input type="search" id="a-q" placeholder="Find in activity" aria-label="Find in activity" value="${esc(q)}" autocomplete="off"></label>${scopes('kind', KINDS.map(([v, l]) => [v, l, v === 'fail' ? items.filter(x => kindOf(x) === 'fail').length : 0]), kind)}</div>`;
  // typing filters the list only, so the search keeps its place and its cursor
  el.addEventListener('input', e => { if (e.target.id === 'a-q') { q = e.target.value.trim(); clearTimeout(qt); qt = setTimeout(list, 150); } });
  let qt = 0, part = false;
  el.innerHTML = skHead() + `<section class="card"><div class="card-head"><h3>Today</h3></div><div class="card-body">${sk(70)}${sk(55)}${sk(62)}${sk(48)}</div></section>`;
  const load = async () => {
    // the activity feed, plus what ran and what was fixed: each schedule's last run, and problems the fixer closed
    const [act, jobs, iss, ag, sys] = await Promise.all([A.ui('/activity').then(v => v, e => ({ _err: e })), A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).catch(() => null), A.ui('/health/issues').catch(() => null), A.isAdmin() ? A.ui('/health/agents').catch(() => null) : null, A.isAdmin() ? A.ui('/system-events').catch(() => null) : null]);
    health = ag?.agents || [];
    if (act._err && !jobs && !iss) { if (r.alive()) { el.innerHTML = A.fail('activity', act._err); } return; }
    const ms = v => (v == null ? 0 : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v) || 0);
    const jl = Array.isArray(jobs) ? jobs : jobs?.jobs || [];
    const runs = jl.filter(j => ms(j.last_run_at) > Date.now() - 7 * 864e5).map(j => { const who = A.agentName(j.profile || j.agent || 'default'), nm = String(j.name || 'A schedule').replace(/\[[^\]]{1,40}\]\s*/g, ''), bad = /error|fail/i.test(j.last_status || j.state || '');
      return { t: ms(j.last_run_at), title: bad ? `${nm} failed` : `${who} ran ${nm}`, text: bad ? (j.last_error || j.error || '') : '', icon: 'clock', agent: j.profile || j.agent || 'default', go: 'automations/schedules', job: bad ? { id: j.id || j.job_id, agent: j.profile || j.agent || 'default', error: j.last_error || j.error || '' } : null }; });
    const fixes = (iss?.items || []).filter(i => ['fixed', 'gone'].includes(i.state) && ms(i.updated) > Date.now() - 7 * 864e5).map(i => ({ t: ms(i.updated), title: `${String(i.title || 'A problem').replace(/\[[^\]]{1,40}\]\s*/g, '').replace(/\.$/, '')}: ${i.state === 'fixed' ? 'fixed and proven' : 'back to normal by itself'}`, text: i.agentName || '', go: 'system/health/history' }));
    items = [...(act.items || []), ...runs, ...fixes, ...(sys?.events || []).map(eventItem)].sort((a, b) => b.t - a.t);
    // a feed that did not load is said, never shown as a week in which nothing happened (23 Dec 2026)
    part = !!act._err; if (part && !items.length) { if (r.alive()) el.innerHTML = A.fail('activity', act._err); return; }
    if (r.alive()) draw();
  };
  const draw = () => {
    // round 3: "this week" is the last seven days, as on Usage and Health (a Monday counted only today)
    const mon = new Date(Date.now() - 7 * 864e5);
    const [title, line] = activityTitle(items.filter(x => x.t >= +mon));
    const how = 'What ran and changed without you: agents’ own runs, quiet fixes, restarts, model switches and setting changes. What needs you is in the bell instead.';
    el.innerHTML = head(title, line, how) + tools() + (part ? `<section class="card sy-part"><span>Restarts, model switches and setting changes did not load. Runs and fixes are here.</span>${tryAgain()}</section>` : '') + '<div class="stack" id="a-list"></div>';
    list(); A.crumb();
  };
  const list = () => {
    const at = el.querySelector('#a-list'); if (!at) return;
    const ql = lower(q), found = items.filter(x => (kind === 'all' || kindOf(x) === kind) && (!ql || lower(x.title + ' ' + (x.text || '')).includes(ql)));
    if (!items.length) { at.innerHTML = `<section class="card">${empty('Nothing yet', 'When an agent runs a schedule, a fix lands or a setting changes, it shows here', 'pulse')}</section>`; return; }
    if (!found.length) { at.innerHTML = `<section class="card">${empty(q ? `Nothing matches “${esc(q)}”` : 'Nothing of this kind', 'Try another word, or show every kind', 'search', '', btn('Show Everything', { attrs: 'id="a-all"' }))}</section>`; at.querySelector('#a-all').onclick = () => { q = ''; kind = 'all'; draw(); }; return; }
    const groups = []; for (const x of found) { const d = dayOf(x.t); (groups.find(g => g[0] === d) || (groups.push([d, []]), groups[groups.length - 1]))[1].push(x); }
    first = true;
    at.innerHTML = groups.map(([d, l]) => box(d, `<div class="rows sy-act">${problemsFirst(l).map(row).join('')}</div>`, { flush: true, right: `<span class="sy-dim sy-r">${plural(l.length, 'event')}</span>` })).join('');
  };
  let first = true; // only the newest repair is the dark button
  const row = x => {
    const k = kindOf(x), raw = x.text && RAW.test(x.text), times = (x.count || 1) > 1 ? `Since ${clock(x.since || x.t)}, ${x.count} times` : clock(x.t), href = x.go ? goHref(A, x.go) : '';
    const more = raw ? `<div class="sy-more"><div class="sy-log">${esc(x.text)}</div></div>` : '', details = raw ? btn('Details', { attrs: 'data-fold aria-expanded="false"' }) : '';
    if (k === 'fail') {
      const need = x.job ? null : channelNeed(A, x, health), fixes = x.job ? (x.job.id ? scheduleFix(A, x.job.agent, x.job.id, x.job.error) : []) : need?.fix ? [need.fix] : [];
      const say = need ? alone(need.say) : raw ? 'It hit an error' : alone(x.text || ''), open = !fixes.length && href ? btn('Open', { href }) : '';
      // on a phone the repair comes first, beside a wide screen's edge it stands last
      const acts = fixes.map((f, i) => { const dark = !i && first; if (dark) first = false; return fixBtn(f, dark); }), all = [...acts, open, details].filter(Boolean);
      return `<div class="r sy-bad">${lead('warn', x.job ? 'neg' : 'cau')}<span class="two"><span>${esc(alone(x.title))}</span>${say ? `<small>${esc(say)}</small>` : ''}</span><span class="num">${esc(times)}</span>${all.length ? `<span class="nd-acts">${(A.phone() ? all : all.reverse()).join('')}</span>` : ''}</div>${more}`;
    }
    const plain = raw ? (k === 'ok' ? 'Back to normal' : 'It hit an error') : alone(x.text || ''), tagName = href && !raw ? 'a' : 'div';
    return `<${tagName} class="r"${tagName === 'a' ? ` href="${esc(href)}"` : ''}>${x.agent && k !== 'ok' ? `<span class="sy-lead sy-who">${A.av(x.agent, 20)}</span>` : lead(k === 'ok' ? 'check' : x.icon === 'clock' ? 'calendar' : 'pulse', k === 'ok' ? 'pos' : '')}<span class="two"><span>${esc(alone(x.title))}</span>${plain ? `<small>${esc(plain)}</small>` : ''}</span><span class="num">${esc(times)}</span>${raw ? details : tagName === 'a' ? icon('right', 'chev') : '<span class="sy-nochev"></span>'}</${tagName}>${more}`;
  };
  el.addEventListener('click', async e => {
    const f = e.target.closest('[data-fold]'); if (f) { const on = f.getAttribute('aria-expanded') !== 'true'; f.setAttribute('aria-expanded', on); f.closest('.r').setAttribute('aria-expanded', on); return; }
    const c = e.target.closest('[data-scope="kind"] [data-v]'); if (c) { kind = c.dataset.v; el.querySelectorAll('[data-scope="kind"] [data-v]').forEach(b => b.setAttribute('aria-selected', b === c)); list(); return; }
    const j = e.target.closest('[data-act="nd-run"]'); if (j) { if (await runAgain(A, j) !== undefined) setTimeout(() => r.alive() && load(), 1500); return; }
    const rs = e.target.closest('[data-act="nd-restart"]'); if (rs && await A.act(rs, () => A.ui('/agent/restart', { method: 'POST', body: { agent: rs.dataset.ag } }), `${A.agentName(rs.dataset.ag)} is restarting. It answers again in about a minute.`) !== undefined) setTimeout(() => r.alive() && load(), 4000);
  });
  await load();
}
// the old app's links ("agents/<id>", "health", "#…") point into the new sections
function goHref(A, go) {
  const g = String(go).replace(/^#\/?/, '');
  if (/^(system|agents|automations|channels|abilities|models|box|code|chat)\b/.test(g)) return '#/' + g;
  if (g.startsWith('health')) return A.href('system', 'health');
  if (g.startsWith('schedules')) return A.href('automations');
  return '#/' + g;
}
