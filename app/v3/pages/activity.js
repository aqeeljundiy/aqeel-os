// System › Activity (board "Apps9 aqeelOS System Activity"): the quiet log of what happened by itself and needs nobody:
// agents' own runs, silent fixes, restarts, model switches, setting changes. One row per problem: one that came back shows
// "since 14:02, 3 times". A raw error never leads; a plain line does and the raw text opens under it.
// Data (old front end activity-page.js; server news.mjs): /ui/activity {items:[{t,title,text,count,since,go,kind,icon}]}.
import { icon } from '../icons.js';
import { esc, clock, words, wordsLow } from '../fmt.js';
import { head, empty, skHead, sk, btn } from '../ui.js';
import { lower, dot } from './lib.js';
import { box, lead, pick, wireMenus, failRow } from './system-lib.js';

const FAIL = /\b(?:stopped connecting|is broken|is missing its tools|is down|stopped answering|keeps? (?:failing|dropping)|kept dropping|cannot start|does not start|failed|ran out of time|stopped a run|lost \()/i;
const OK = /\b(?:works again|working again|answers again|is back|back on|reconnected|fixed|finished|passed)\b/i;
const RAW = /^\s*[A-Z]\w*(?:Error|Exception)\b|MCP server '|Traceback|transports failed|\bHTTP \d{3}\b|\bE(?:CONN\w+|TIMEDOUT|NOTFOUND)\b/;
const KINDS = [['all', 'All kinds'], ['fail', 'Problems'], ['ok', 'Fixed and back'], ['other', 'Runs and changes']];
const kindOf = x => FAIL.test(x.title) ? 'fail' : OK.test(x.title) ? 'ok' : 'other';
const dayOf = t => { const d = new Date(t), n = new Date(), y = new Date(n - 864e5); return d.toDateString() === n.toDateString() ? 'Today.' : d.toDateString() === y.toDateString() ? 'Yesterday.' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + '.'; };

export async function render(A, r, el) {
  await A.css('system');
  let q = '', kind = 'all', items = [];
  // search and the kind filter are the page's own: a row under the heading (the phone top bar rule)
  A.bar('');
  const tools = () => `<div class="sy-toolrow"><label class="search sy-search">${icon('search')}<input type="search" id="a-q" placeholder="Find in activity" aria-label="Find in activity" value="${esc(q)}" autocomplete="off"></label>${pick('kind', KINDS.find(k => k[0] === kind)[1], { icon: 'filter', attrs: 'id="a-kind"' })}</div>`;
  wireMenus(A, el, () => KINDS.map(([v, l]) => ({ label: l, on: v === kind, run: () => { kind = v; draw(); } })));
  el.addEventListener('input', e => { if (e.target.id === 'a-q') { q = e.target.value.trim().toLowerCase(); clearTimeout(qt); qt = setTimeout(() => { draw(); const i = el.querySelector('#a-q'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }, 200); } });
  let qt = 0;
  el.innerHTML = skHead() + `<section class="card"><div class="card-head"><h3>Today.</h3></div><div class="card-body">${sk(70)}${sk(55)}${sk(62)}${sk(48)}</div></section>`;
  const load = async () => {
    // the activity feed, plus what ran and what was fixed: each schedule's last run, and problems the fixer closed
    const [act, jobs, iss] = await Promise.all([A.ui('/activity').then(v => v, e => ({ _err: e })), A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).catch(() => null), A.ui('/health/issues').catch(() => null)]);
    if (act._err && !jobs && !iss) { if (r.alive()) { el.innerHTML = head('Activity did not load.', '') + `<section class="card">${failRow('Activity', act._err)}</section>`; el.querySelector('[data-retry]').onclick = load; } return; }
    const ms = v => (v == null ? 0 : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v) || 0);
    const jl = Array.isArray(jobs) ? jobs : jobs?.jobs || [];
    const runs = jl.filter(j => ms(j.last_run_at) > Date.now() - 7 * 864e5).map(j => { const who = A.agentName(j.profile || j.agent || 'default'), nm = String(j.name || 'A schedule').replace(/\[[^\]]{1,40}\]\s*/g, ''), bad = /error|fail/i.test(j.last_status || j.state || '');
      return { t: ms(j.last_run_at), title: bad ? `${nm} failed` : `${who} ran ${nm}`, text: bad ? (j.last_error || j.error || '') : '', icon: 'clock', go: 'automations/schedules' }; });
    const fixes = (iss?.items || []).filter(i => ['fixed', 'gone'].includes(i.state) && ms(i.updated) > Date.now() - 7 * 864e5).map(i => ({ t: ms(i.updated), title: `${String(i.title || 'A problem').replace(/\[[^\]]{1,40}\]\s*/g, '').replace(/\.$/, '')}: ${i.state === 'fixed' ? 'fixed and proven' : 'back to normal by itself'}`, text: i.agentName || '', go: 'system/health/history' }));
    items = [...(act.items || []), ...runs, ...fixes].sort((a, b) => b.t - a.t);
    if (r.alive()) draw();
  };
  const draw = () => {
    // this week starts on Monday at 00:00, so last Monday is not counted
    const mon = new Date(); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
    const week = items.filter(x => x.t >= +mon), asks = items.filter(x => x.ask && !x.resolved).length;
    const title = !week.length ? 'Nothing happened by itself this week.' : `aqeelOS did ${week.length < 20 ? wordsLow(week.length) : week.length} ${week.length === 1 ? 'thing' : 'things'} by itself this week${asks ? `, and ${asks === 1 ? 'one fix asks' : wordsLow(asks) + ' fixes ask'} for your yes` : ''}.`;
    const sub = 'What ran and changed without you: agents’ own runs, quiet fixes, restarts, model switches and setting changes. What needs you is in the bell instead.';
    const ql = lower(q), list = items.filter(x => (kind === 'all' || kindOf(x) === kind) && (!ql || lower(x.title + ' ' + (x.text || '')).includes(ql)));
    if (!items.length) { el.innerHTML = head(title, sub) + tools() + `<section class="card">${empty('Nothing yet.', 'When an agent runs a schedule, a fix lands or a setting changes, it shows here.', 'pulse')}</section>`; A.crumb(); return; }
    if (!list.length) { el.innerHTML = head(title, sub) + tools() + `<section class="card">${empty(q ? `Nothing matches “${esc(q)}”.` : 'Nothing of this kind.', 'Try another word, or pick All kinds.', 'search', '', btn('Show Everything', { attrs: 'id="a-all"' }))}</section>`; el.querySelector('#a-all').onclick = () => { q = ''; kind = 'all'; draw(); }; A.crumb(); return; }
    const groups = []; for (const x of list) { const d = dayOf(x.t); (groups.find(g => g[0] === d) || (groups.push([d, []]), groups[groups.length - 1]))[1].push(x); }
    el.innerHTML = head(title, sub) + tools() + `<div class="stack">${groups.map(([d, l]) => box(d, `<div class="rows sy-act">${l.map(row).join('')}</div>`, { flush: true, right: `<span class="sy-dim sy-r">${l.length === 1 ? 'One event' : words(l.length) + ' events'}</span>` })).join('')}</div>`;
    A.crumb();
  };
  const row = x => {
    const k = kindOf(x), raw = x.text && RAW.test(x.text), times = (x.count || 1) > 1 ? `since ${clock(x.since || x.t)}, ${x.count} times` : clock(x.t);
    const plain = raw ? (OK.test(x.title) ? 'Back to normal.' : 'Hit an error.') : dot(x.text || '');
    const main = x.go ? `<a class="lnk" href="${esc(goHref(A, x.go))}">${esc(dot(x.title))}</a>` : esc(dot(x.title));
    return `<div class="r"${raw ? ' aria-expanded="false"' : ''}>${lead(k === 'fail' ? 'warn' : k === 'ok' ? 'check' : x.icon === 'clock' ? 'calendar' : 'pulse', k === 'fail' ? 'cau' : k === 'ok' ? 'pos' : '')}<span class="two"><span>${main}</span>${plain ? `<small>${esc(plain)}</small>` : ''}</span><span class="num">${esc(times)}</span>${raw ? `<button type="button" class="sy-fold" aria-label="Details">${icon('right')}</button>` : ''}</div>${raw ? `<div class="sy-more"><div class="sy-log">${esc(x.text)}</div></div>` : ''}`;
  };
  el.addEventListener('click', e => { const f = e.target.closest('.sy-fold'); if (f) { const rw = f.closest('.r'); rw.setAttribute('aria-expanded', rw.getAttribute('aria-expanded') !== 'true'); } });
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
