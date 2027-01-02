// The Runs tab of Schedules (board "05 Before and After", 23 Dec 2026): what every schedule did, newest first, in one list.
// Until now a run was only on its own schedule's page, so "did last night work" meant opening each one.
// Data: /ui/schedules/info keeps the last 12 runs of each schedule this month (start, seconds, cost, how it ended, its chat);
// /hapi/cron/jobs names them. A run does not carry its own error text: only a schedule's newest run can show last_error.
import { esc, words, secs, t as tms, plural, alone } from '../fmt.js';
import { btn, tag, empty, scopes, sk, skHead, head } from '../ui.js';
import { arr, lower } from './lib.js';
import { money, searchHtml, wireSearch } from './automations-ui.js';
import { stripB, prof, key, whereTo, whereLogo, dayWord, runTs, schedTabs, schedButtons, flowsToo } from './schedules.js';
import { failedNow, scheduleFix, fixBtn, runAgain } from './needs.js';

const PAGE = 50;
export const runFailed = x => !x.active && /^(error|failed)$/.test(x.end || '');
// every kept run of the schedules this person sees, newest first; why: its error, known for a schedule's newest run only
export function allRuns(jobs, info) {
  return jobs.flatMap(j => (info.runs?.[key(j)]?.runs || []).slice().sort((a, b) => runTs(b) - runTs(a)).map((x, i) => ({ x, j, failed: runFailed(x), why: runFailed(x) && i === 0 && j.last_error ? j.last_error : '' }))).sort((a, b) => runTs(b.x) - runTs(a.x));
}

export async function runs(A, r, el, V) {
  const admin = A.isAdmin(), canMake = admin || A.agents.some(a => A.mayEdit(a, 'schedules')), ph = A.phone();
  let q = '', scope = 'all', show = PAGE;
  // New Folder is about the list of schedules, so it stays on that tab
  A.bar(schedButtons(A, canMake, false));
  el.innerHTML = skHead() + `<div class="card au-sk">${Array.from({ length: 6 }, () => `<div class="au-sk-row">${sk(6, 20)}${sk(40)}${sk(14)}${sk(8)}${sk(12)}</div>`).join('')}</div>`;
  let jobs = [], info = {};
  const load = async () => {
    const [j, i] = await Promise.all([A.h('/cron/jobs', 'default', { q: { profile: 'all' } }), A.ui('/schedules/info')]);
    jobs = arr(j, 'jobs').filter(x => admin || A.agents.includes(prof(x))); info = i || {};
  };
  await load(); if (!r.alive()) return;

  let list = [];
  const page = () => {
    list = allRuns(jobs, info);
    const n = list.length, bad = list.filter(x => x.failed).length;
    const h = info.partial ? 'The runs are loading' : !n ? 'No schedule runs this month yet' : bad ? (n === 1 ? 'The last run failed' : `${bad} of the last ${n} runs failed`) : n === 1 ? 'The last run worked' : `The last ${n} runs all worked`;
    el.innerHTML = `${head(esc(h), 'Every schedule run this month, newest first', 'Every schedule run this month, newest first. Each schedule keeps its last 12.')}${schedTabs(A, 'runs')}${n ? '' : '<div data-flows></div>'}`
      + (n ? `<div class="au-ph-tools au-tools">${searchHtml('Find a run')}${bad ? scopes('runs', [['all', 'All', n], ['failed', 'Failed', bad]], scope) : ''}</div>` : '') + '<div class="card au-runs-card" id="rc"></div>' + (n ? '<div data-flows></div>' : '');
    draw(); A.setPageCount('automations', 'schedules', jobs.filter(failedNow).length);
    flowsToo(A, el, () => r.alive(), n);
    wireSearch(v => { q = v; show = PAGE; draw(); });
  };

  const took = x => (x.active ? 'Running' : secs(x.secs));
  const cost = x => (x.cost ? money(x.cost) : '');
  const res = o => (o.x.active ? tag('Running', 'blue') : o.failed ? tag('Failed', 'neg') : tag('Sent', 'pos'));
  // a run's chat is its own record; the repair stands only on a run that is still the schedule's failure
  const chat = o => (o.x.id ? A.href('chat', prof(o.j), o.x.id) : A.href('automations', 'schedules', prof(o.j), o.j.id));
  const acts = (o, cls) => (o.why && failedNow(o.j) && A.mayEdit(prof(o.j), 'schedules') ? (f => (ph ? fixBtn(f[0], true, cls) + f.slice(1).map(x => fixBtn(x, false, cls)).join('') : f.slice(1).map(x => fixBtn(x, false, cls)).join('') + fixBtn(f[0], true, cls)))(scheduleFix(A, prof(o.j), o.j.id, o.why)) : '');
  const name = o => alone(stripB(o.j.name) || 'Untitled schedule');
  const line = o => (o.why ? alone(o.why) : o.failed ? 'It failed. Its chat says why.' : '');
  const row = o => `<tr data-go="${esc(chat(o))}" tabindex="0"><td class="c-res">${res(o)}</td><td class="c-name"><span class="two"><span>${esc(name(o))}</span><small${o.failed ? ' class="neg"' : ''}>${esc(line(o) || A.agentName(prof(o.j)))}</small></span></td><td>${esc(dayWord(runTs(o.x) * 1000, true))}</td><td class="num c-took">${esc(took(o.x))}</td><td class="c-to"><span class="au-logo">${whereLogo(o.j.deliver)}<span>${esc(whereTo(o.j.deliver, info.names, A)[0])}</span></span></td><td class="num c-cost">${esc(cost(o.x))}</td><td class="end">${acts(o, 'btn-sm') ? `<span class="nd-acts">${acts(o, 'btn-sm')}</span>` : btn('Open the Chat', { kind: 'ghost', href: chat(o), cls: 'btn-sm' })}</td></tr>`;
  const prow = o => `<div class="r nd-prow" data-go="${esc(chat(o))}">${A.av(prof(o.j), 32)}<div class="nd-b"><span class="nd-n"><a href="${esc(chat(o))}">${esc(name(o))}</a>${res(o)}</span><small>${esc([dayWord(runTs(o.x) * 1000, true), took(o.x) === 'Running' ? '' : took(o.x), cost(o.x)].filter(Boolean).join(', '))}</small>${line(o) ? `<small class="neg">${esc(line(o))}</small>` : ''}${acts(o) ? `<span class="nd-acts">${acts(o)}</span>` : ''}</div></div>`;
  const draw = () => {
    const box = el.querySelector('#rc'); if (!box) return;
    if (!list.length) { box.innerHTML = info.partial ? empty('The runs are loading', 'They show here in a moment', 'refresh') : empty('No schedule has run this month yet', 'A run shows here as soon as a schedule starts', 'calendar'); return; }
    const l = list.filter(o => (scope === 'all' || o.failed) && (!q || lower([name(o), A.agentName(prof(o.j)), line(o), whereTo(o.j.deliver, info.names, A).join(' '), dayWord(runTs(o.x) * 1000)].join(' ')).includes(q)));
    if (!l.length) { box.innerHTML = empty('No run matches', 'Try other words or show all runs', 'search'); return; }
    const some = l.slice(0, show), left = l.length - some.length;
    box.innerHTML = (ph ? `<div class="rows">${some.map(prow).join('')}</div>` : `<div class="tbl-wrap"><table class="tbl au-runs"><thead><tr><th>Result</th><th>Schedule</th><th>Started</th><th class="c-took">Took</th><th class="c-to">Sends to</th><th class="c-cost">Cost</th><th aria-label="What to do"></th></tr></thead><tbody>${some.map(row).join('')}</tbody></table></div>`)
      + (left ? `<div class="card-foot au-more-runs">${btn('Show More', { act: 'more-runs' })}<span>${esc(plural(left, 'older run'))}</span></div>` : '');
  };
  page();

  V.on(el, 'click', e => {
    const s = e.target.closest('[data-scope="runs"] [data-v]');
    if (s) { scope = s.dataset.v; show = PAGE; el.querySelectorAll('[data-scope="runs"] [data-v]').forEach(x => x.setAttribute('aria-selected', x === s)); return draw(); }
    if (e.target.closest('[data-act="more-runs"]')) { show += PAGE; return draw(); }
    const job = e.target.closest('[data-act="nd-run"]');
    if (job) return runAgain(A, job).then(v => v !== undefined && setTimeout(again, 1500));
    if (e.target.closest('a, button, input, label')) return;
    const go = e.target.closest('[data-go]'); if (go && !String(getSelection())) A.go(go.dataset.go);
  });
  V.on(el, 'keydown', e => { if (e.key === 'Enter' && e.target.matches('tr[data-go]')) A.go(e.target.dataset.go); });
  // the search and the chosen filter stay as they are while the list follows what runs
  async function again() { await load().catch(() => {}); if (!r.alive()) return; if (q || scope !== 'all') { list = allRuns(jobs, info); draw(); } else page(); }
  // right after a server start the runs are still being read: ask once more in a moment
  const first = info.partial ? setTimeout(again, 2500) : 0;
  const tick = setInterval(() => { if (document.visibilityState === 'visible' && (list.some(o => o.x.active) || jobs.some(j => j.state === 'running'))) again(); }, 15000);
  return () => { clearTimeout(first); clearInterval(tick); };
}
