// Schedules (board "Apps9 aqeelOS Automations Schedules", 21 Dec 2026): jobs an agent does at a set time and sends
// somewhere, in folders that fold, with what each costs this month. A switch pauses a schedule, the row menu copies it to
// another agent, runs it, edits it, moves it to a folder or deletes it; a schedule can be dragged onto a folder.
// Sub-pages in automations-sched.js: #/automations/schedules/<agent>/<id> (details), .../<id>/edit, /new, /rules; the Runs
// tab is schedules-runs.js, #/automations/schedules/runs.
// Data (old front end schedules.js, pages.js, people.js): /hapi/cron/jobs?profile=all; /ui/schedules/info (folders,
// colours, folds, descriptions, runs and cost per schedule, names of who it sends to, how each starts);
// /hapi/cron/jobs/<id>/pause|resume|trigger; DELETE /hapi/cron/jobs/<id>; PUT /ui/schedules/meta {folder|summary};
// POST /ui/schedules/folder {create|fold|color|delete|from,to}; a copy is a new job on the other agent, switched off.
// Under the list: the prompts Code runs by itself on the person's own computers (code-parts.js).
import { icon } from '../icons.js';
import { brandLogo } from '../cues.js';
import { esc, words, clock, dm, t as tms, alone, plural } from '../fmt.js';
import { tag, btn, toggle, empty, sk, skHead, stateCard, head, setHead } from '../ui.js';
import { wireSwitch, lower, dot, arr } from './lib.js';
import { linkTabs } from './abilities-kit.js';
import { failedNow, failedTitle, failedText, scheduleFix, fixBtn, needCard, runAgain } from './needs.js';
import { money, FOLDER_TONES, TONE_NAME, tools, fltBtn, wireSearch, visit, nameCase, restartAgents } from './automations-ui.js';

const V = visit(); // this page's listeners on el and document, dropped on leaving

export const stripB = n => String(n || '').replace(/^\s*\[[^\]]*\]\s*/, '');
export const bracketOf = n => (/^\s*\[([^\]]+)\]/.exec(n || '') || [])[1]?.trim() || '';
export const prof = j => j.profile || 'default';
export const key = j => prof(j) + '|' + j.id;
export const isFailed = j => j.last_status === 'error' || !!j.last_error || j.state === 'error';
export const isOn = j => j.enabled !== false && j.state !== 'paused';
export const modelLabel = m => { if (!m) return ''; const c = /(opus|sonnet|haiku)-(\d+)-(\d+)/i.exec(m); if (c) return c[1][0].toUpperCase() + c[1].slice(1).toLowerCase() + ' ' + c[2] + '.' + c[3]; const g = /^gpt-?([\d.]+)/i.exec(m); return g ? 'GPT ' + g[1] : m; };
export const human = j => j.schedule_display || j.schedule?.display || j.schedule?.expr || (j.schedule?.run_at ? 'Once' : '');
const PLATFORM = { telegram: 'Telegram', slack: 'Slack', email: 'Email', whatsapp: 'WhatsApp', discord: 'Discord', signal: 'Signal', sms: 'SMS', matrix: 'Matrix' };
// round 8: the app a result goes to, as its logo ('' for this app or the chat it came from)
export function whereLogo(d, size = 16) {
  if (!d || d === 'local' || d === 'origin' || /^bot-chat:/.test(d)) return '';
  const raw = /^relay:/.test(d) ? d.split('|')[1] || d.slice(6) : d;
  return brandLogo(raw.split(':')[0], size, false);
}
// a schedule may send through another agent's channel, or a second number of its own agent (25 Dec 2026). The engine knows such a one only as
// "local"; the channel stands in /ui/channels/job-relays ({"<agent>|<id>": {owner, platform}}). Put into the schedule as relay:<owner>|<platform>,
// which is also what the server takes back, so nothing that saves or copies a schedule turns it into "this app" by accident.
export const relaysOf = A => A.ui('/channels/job-relays').catch(() => null);
export const withRelay = (j, relays) => { const t = j && relays?.[key(j)]; return t && (!j.deliver || j.deliver === 'local') ? { ...j, deliver: `relay:${t.owner}|${t.platform}` } : j; };
// where a result goes, in two lines: the place, then to whom (A names the agent whose channel it is)
export function whereTo(d, names, A) {
  if (!d || d === 'local') return ['This app', 'Chat, scheduled runs']; if (d === 'origin') return ['The chat it came from', ''];
  if (/^bot-chat:/.test(d)) return ['Desktop inbox', ''];
  const raw = /^relay:/.test(d) ? d.split('|')[1] || d.slice(6) : d, [pf, ...rest] = raw.split(':'), to = rest.join(':');
  if (A && /^relay:/.test(d)) { const owner = d.slice(6).split('|')[0], n = /--.+-(\d+)$/.exec(owner)?.[1]; return [(PLATFORM[pf] || nameCase(pf)) + (n ? ' ' + n : ''), 'through ' + A.agentName(owner.split('--')[0])]; }
  return [PLATFORM[pf] || pf.charAt(0).toUpperCase() + pf.slice(1), names?.[d] ? 'to ' + names[d] : to ? (to.startsWith('#') ? to : 'to ' + nameCase(to)) : ''];
}
const day0 = v => { const d = new Date(v); d.setHours(0, 0, 0, 0); return d.getTime(); };
// one date format for every run time on Schedules and a schedule's pages (21 Dec audit round 3): "Thu 24 Dec, 07:00", and
// "today, 07:00", "tomorrow, 07:00" or "yesterday, 07:00" close by; cap = true starts it with a capital, for a line of its own
export function dayWord(v, cap = false) {
  const d = tms(v); if (!isFinite(d)) return '';
  const k = Math.round((day0(d) - day0(Date.now())) / 864e5);
  const w = k === 0 ? 'today' : k === 1 ? 'tomorrow' : k === -1 ? 'yesterday' : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d).getDay()] + ' ' + dm(d);
  return (cap ? w.charAt(0).toUpperCase() + w.slice(1) : w) + ', ' + clock(d);
}
export const runTs = x => (x.t > 1e12 ? x.t / 1000 : x.t);
export const monthStart = () => new Date(new Date().getFullYear(), new Date().getMonth(), 1) / 1000;
export const monthRuns = (info, j) => (info.runs?.[key(j)]?.runs || []).filter(x => runTs(x) >= monthStart());
// a cost rounded the way money() shows it (Rp to the rb, or jt to two places; dollars to the cent), in dollars again
const shown = v => { const q = globalThis.AQ, r = q && q.currency === 'IDR' && q.fx && q.fx.IDR; if (!v) return 0; if (!r) return v < 100 ? Math.round(v * 100) / 100 : Math.round(v); const x = v * r, st = x >= 1e9 ? 1e8 : x >= 1e6 ? 1e4 : x >= 1e3 ? 1e3 : 1; return Math.round(x / st) * st / r; };
export const folderOf = (j, info) => info.meta?.[key(j)]?.folder || bracketOf(j.name) || 'General';
// a run that should have started by now, on a schedule that is on and not running: two minutes of grace for the clock's tick
export const lateNow = j => isOn(j) && j.state !== 'running' && !!j.next_run_at && tms(j.next_run_at) < Date.now() - 12e4;
// the two tabs under the heading, and the page's buttons, the same on both
export const schedTabs = (A, on) => { const b = A.href('automations', 'schedules'); return `<div>${linkTabs([[b, 'Schedules'], [b + '/runs', 'Runs']], on === 'runs' ? b + '/runs' : b, 'Schedule views')}</div>`; };
// No schedule is not "nothing runs here": flows have a page of their own, and a phone only shows it in the small menu of the heading
export async function flowsToo(A, el, alive, runs = null) {
  const l = await A.ui('/flows').then(x => x?.flows || [], () => []), on = l.filter(f => f.on).length, box = l.length && alive() && el.querySelector('[data-flows]');
  // the ones that start at a time stand here with their next start: somebody looked for the morning flow on this page and thought it was lost
  const next = l.filter(f => f.next).sort((a, b) => a.next - b.next).slice(0, 6), say = on ? `${plural(on, 'flow')} ${on === 1 ? 'runs' : 'run'} by ${on === 1 ? 'itself' : 'themselves'}` : `${plural(l.length, 'flow')}, all off`;
  // the page of runs: what each flow did today, with its own runs one tap away. Somebody saw "no runs yet" there while four flows had run (2 Jan 2027).
  if (box && runs !== null) box.innerHTML = stateCard('Flows keep their own runs', l.slice(0, 8).map(f => `<a class="sch-flow" href="${esc(A.href('automations', 'flows', f.id))}"><b>${esc(f.name)}</b><span class="num">${esc(f.text)}</span></a>`).join(''), btn('Open Flows', { href: A.href('automations', 'flows') }));
  else if (box) box.innerHTML = stateCard(next.length ? 'Flows that start at a time' : 'Flows have a page of their own', next.length ? next.map(f => `<a class="sch-flow" href="${esc(A.href('automations', 'flows', f.id))}"><b>${esc(f.name)}</b><span class="num">${esc(dayWord(f.next, true))}</span></a>`).join('') : 'None of them starts at a set time', btn('Open Flows', { href: A.href('automations', 'flows') }));
  // "its first job" over a page with flows read as if they were gone
  const h = box && !runs && el.querySelector('.head h2'), p = h && el.querySelector('.head > p'); if (h) h.textContent = say; if (p) p.textContent = 'A schedule is a job an agent does at a set time, a flow goes step by step';
}
export const schedButtons = (A, canMake, list = true) => (A.isAdmin() ? btn('Run Rules', { kind: 'ghost', href: A.href('automations', 'schedules', 'rules') }) + (list ? btn('New Folder', { icon: 'folder', act: 'folder' }) : '') : '') + (canMake ? btn('New Schedule', { icon: 'plus', href: A.href('automations', 'schedules', 'new'), attrs: 'data-main data-keep-ph' }) : '');
export const summaryOf = (j, info) => info.meta?.[key(j)]?.summary || '';

const tableStart = '<div class="tbl-wrap"><table class="tbl au-st"><thead><tr><th class="c-sw" aria-label="On"></th><th class="c-name">Schedule</th><th class="c-when">When</th><th class="c-to">Sends to</th><th class="c-next">Next and last run</th><th class="c-model">Model</th><th class="c-cost">This month</th><th class="c-more" aria-label="More"></th></tr></thead>';
// The desktop can show real navigation immediately. Until relays and folders arrive, show only
// fields owned by the jobs endpoint. In particular "local" may actually send through another agent.
function pendingList(A, el) {
  el.innerHTML = head('Schedules', '<span role="status">Total — · Paused — · Failed —</span>')
    + schedTabs(A, 'list') + `<div class="card au-st-card" aria-busy="true">${tableStart}<tbody></tbody></table></div></div>`;
}
function previewJobs(A, el, jobs) {
  const failed = jobs.filter(failedNow).length;
  el.querySelector('.head [role=status]').textContent = `Total ${jobs.length} · Paused ${jobs.filter(j => !isOn(j)).length} · Failed ${failed}`;
  A.setPageCount('automations', 'schedules', failed);
  el.querySelector('tbody').innerHTML = jobs.map(j => `<tr><td class="c-sw"></td>
    <td class="c-name"><span class="two"><span>${esc(alone(stripB(j.name) || 'Untitled schedule'))}</span><small>${esc(A.agentName(prof(j)))}</small></span></td>
    <td class="c-when">${esc(human(j))}</td><td class="c-to">—</td>
    <td class="c-next">${!isOn(j) ? 'Paused' : j.state === 'running' ? 'Running now' : j.next_run_at ? esc(dayWord(j.next_run_at, true)) : '—'}</td>
    <td class="c-model">${esc(modelLabel(j.model) || '—')}</td><td class="c-cost">—</td><td class="c-more"></td></tr>`).join('');
}

export async function render(A, r, el) {
  const stop = V.start(), signal = V.sig.signal, person = A.me;
  const current = () => !signal.aborted && r.alive() && A.me === person;
  const instant = globalThis.aqDesktop && !r.arg.length;
  const css = A.css('automations');
  if (!instant) await css;
  if (!current()) return;
  if (r.arg.length) return (await import('./automations-sched.js')).route(A, r, el);
  const admin = A.isAdmin();
  const canMake = admin || A.agents.some(a => A.mayEdit(a, 'schedules'));
  let q = '', who = '', sort = 'next';
  const SORTS = [['next', 'Next run'], ['name', 'Name'], ['cost', 'Cost this month'], ['last', 'Last run']];
  // the agent filter says what is on screen: "Showing all agents", or the agent's name
  const whoWord = () => (who ? A.agentName(who) : A.phone() ? 'All agents' : 'Showing all agents');
  const filters = fltBtn('who', 'users', '', whoWord()) + fltBtn('sort', 'sort', 'Sort', 'Next run');
  const listTools = () => tools(A, el, { search: 'Find a schedule', filters,
    buttons: schedButtons(A, canMake) });
  if (instant) {
    A.bar(schedButtons(A, canMake, false));
    pendingList(A, el);
  }
  let phTools = instant ? '' : listTools();
  if (!instant) el.innerHTML = skHead() + `<div class="card au-sk">${Array.from({ length: 6 }, () => `<div class="au-sk-row">${sk(4, 20)}${sk(40)}${sk(14)}${sk(14)}${sk(12)}</div>`).join('')}</div>`;
  const visible = x => arr(x, 'jobs').filter(j => admin || A.agents.includes(prof(j)));
  const read = A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).then(x => {
    if (instant && current() && el.querySelector('.head [role=status]')) previewJobs(A, el, visible(x));
    return x;
  });
  const [jobsJ, relays, info] = await Promise.all([read, relaysOf(A), A.ui('/schedules/info').catch(() => ({ meta: {}, runs: {}, names: {}, folders: [], order: [], colors: {}, folds: {}, partial: true })), css]);
  if (!current()) return;
  const mineOf = x => visible(x).map(j => withRelay(j, relays));
  let jobs = mineOf(jobsJ);
  if (instant && jobs.length) phTools = listTools();
  const colors = info.colors || {}, folds = info.folds || {};
  const cost = j => monthRuns(info, j).reduce((s, x) => s + (+x.cost || 0), 0);
  const agentModel = a => (A.profiles || []).find(p => p.name === a)?.model;

  const headline = () => {
    // the month total is the sum of the folder amounts as shown, rounded once per folder, so the folders always add up to it
    // (21 Dec audit round 2: Rp 457 rb against folders that added up to Rp 458 rb)
    const byF = {}; for (const j of jobs) byF[folderOf(j, info)] = (byF[folderOf(j, info)] || 0) + cost(j);
    const failed = jobs.filter(failedNow), off = jobs.filter(j => !isOn(j)), total = Object.values(byF).reduce((s, c) => s + shown(c), 0);
    if (!jobs.length) return [canMake ? 'Give an agent its first job' : 'No schedules yet', 'For example, a report every Monday at 06:00', 'A schedule is a job an agent does at a set time, like a report every Monday at 06:00, and sends where you say.'];
    // the headline counts every row the table shows (21 Dec audit: "Ten schedules" sat next to 11 rows); paused ones are named in the line under it
    // with a failure it says how many (board "05 Before and After"); which one and why stand in the card under the tabs
    const h = failed.length ? (jobs.length === 1 ? 'Your schedule failed' : `${failed.length} of ${jobs.length} schedules failed`) : `${jobs.length} ${jobs.length === 1 ? 'schedule runs' : 'schedules run'} on ${jobs.length === 1 ? 'its' : 'their'} own`;
    const say = [off.length && `${off.length} ${off.length === 1 ? 'is' : 'are'} paused`, total && `this month ${jobs.length === 1 ? 'it' : 'they'} cost ${money(total)}`].filter(Boolean).join(', and ');
    return [h, say.replace(/^./, c => c.toUpperCase()), 'Each one is a job an agent does at a set time and sends somewhere.'];
  };
  const stale = jobs.find(j => isOn(j) && j.scheduler_heartbeat_age_s > 200); // the schedules' clock is behind
  // what needs you, on top: each failed schedule with its repair (three at most, the rest carry their tag in the list), then a
  // clock that is behind
  const needRows = () => {
    const bad = jobs.filter(failedNow), rows = bad.slice(0, 3).map(j => ({ tone: 'neg', title: failedTitle(j.name, j.last_run_at), text: failedText(j.last_error),
      acts: A.mayEdit(prof(j), 'schedules') ? (f => f.slice(1).map(x => fixBtn(x)).join('') + fixBtn(f[0], true))(scheduleFix(A, prof(j), j.id, j.last_error)) : '' }));
    if (bad.length > 3) rows.push({ tone: 'neg', title: `${words(bad.length - 3)} more ${bad.length === 4 ? 'schedule' : 'schedules'} failed`, text: 'The list below marks each one' });
    if (stale) { const m = Math.round(stale.scheduler_heartbeat_age_s / 60); rows.push({ tone: 'cau', icon: 'calendar', title: `Schedules start ${m} minutes late`, text: `Their clock is behind. ${admin ? 'Restarting the agents sets it right.' : 'An admin can restart the agents to set it right.'}`, acts: admin ? btn('Restart Agents', { act: 'restart' }) : '' }); }
    return needCard(rows);
  };
  const page = () => {
    const [h, p, how] = headline(), top = head(esc(h), esc(p), how);
    // nothing to find yet: one card with the one button, so the bar's New Schedule and the search row wait (board "No schedules yet", 23 Dec 2026)
    if (!jobs.length) {
      A.bar(schedButtons(A, false));
      el.innerHTML = top + schedTabs(A, 'list') + '<div data-flows></div>' + stateCard('No schedules yet', canMake ? 'Ask an agent in a chat, or make one here' : 'One shows here as soon as an agent you use has it', canMake ? btn('New Schedule', { kind: 'dark', icon: 'plus', href: A.href('automations', 'schedules', 'new') }) : '');
      flowsToo(A, el, current); return;
    }
    el.innerHTML = top + schedTabs(A, 'list') + `<div id="s-need">${needRows()}</div>` + phTools
      + (info.partial ? `<div class="au-banner" data-tone="blue">${icon('refresh')}<span>Costs and folders are still loading. They show in a moment.</span></div>` : '')
      + '<div class="card au-st-card" id="sc"></div>';
  };
  page();
  let own = null; const leave = () => { own?.leave(); stop(); };
  import('./code-parts.js').then(m => { if (current()) (own = m.schedulesPart(A, r, el, { day: dayWord })).place(); }).catch(() => {});
  const setN = () => A.setPageCount('automations', 'schedules', jobs.filter(failedNow).length);
  if (!instant) setN();
  const box = el.querySelector('#sc');

  const row = j => {
    const [w1, w2] = (() => { const s = human(j), i = s.indexOf(' at '); return i > 0 ? [s.slice(0, i), s.slice(i + 1)] : [s, '']; })();
    const [t1, t2] = whereTo(j.deliver, info.names, A);
    const desc = alone(summaryOf(j, info) || String(j.prompt || '').split('\n')[0]);
    const may = A.mayEdit(prof(j), 'schedules');
    const bad = failedNow(j), late = lateNow(j), due = late ? dayWord(j.next_run_at) : '';
    const last = j.last_run_at ? `${isFailed(j) ? 'Failed' : 'Sent'} ${dayWord(j.last_run_at)}` : 'Not run yet';
    const next = !isOn(j) ? 'Paused' : j.state === 'running' ? 'Running now' : late ? 'Late, due ' + due.replace(/^today, /, '').replace(/^(yesterday|\w+ \d+ \w+), .*/, '$1') : j.next_run_at ? dayWord(j.next_run_at, true) : 'No next run';
    return `<tr class="au-sr" data-k="${esc(key(j))}" tabindex="0"${may && !A.phone() ? ' draggable="true"' : ''}>
      <td class="c-sw">${toggle(isOn(j), `data-sw data-k="${esc(key(j))}"${may ? '' : ' disabled'}`, 'Runs on its timetable: ' + stripB(j.name))}</td>
      <td class="c-name"><span class="two"><span class="au-nm">${esc(alone(stripB(j.name) || 'Untitled schedule'))}${bad ? ' ' + tag('Failed', 'neg') : j.state === 'running' ? ' ' + tag('Running', 'blue') : ''}</span>${desc ? `<small>${esc(desc)}</small>` : admin ? '<small><button class="lnk-btn au-add" type="button" data-act="desc">Add a description</button></small>' : ''}<small class="au-ph${bad ? ' neg' : late ? ' au-late' : ''}">${esc(bad ? alone(`${last.replace(/, [\d:]+$/, '')}. ${j.last_error ? dot(j.last_error) + ' ' : ''}${late || !j.next_run_at ? '' : `Next run ${dayWord(j.next_run_at)}.`}`) : late ? `Late, it was due ${due.replace(', ', ' at ')}` : j.next_run_at && isOn(j) && j.state !== 'running' ? 'Next run ' + dayWord(j.next_run_at) : next)}</small></span></td>
      <td class="c-when"><span class="two"><span>${esc(w1)}</span><small>${esc(w2)}</small></span></td>
      <td class="c-to"><span class="au-logo">${whereLogo(j.deliver)}<span class="two"><span>${esc(t1)}</span><small>${esc(t2)}</small></span></span></td>
      <td class="c-next"><span class="two"><span${late ? ' class="au-late"' : ''}>${esc(next)}</span><small${isFailed(j) ? ' class="neg"' : ''}>${esc(last)}</small></span></td>
      <td class="c-model"><span class="au-logo">${brandLogo(j.model || agentModel(prof(j)), 16, false)}<span>${esc(modelLabel(j.model || agentModel(prof(j))) || '—')}</span></span></td>
      <td class="c-cost"><span class="au-cost"><span class="num">${cost(j) ? money(cost(j)) : '—'}</span>${tag(A.agentName(prof(j)), 'grey')}</span></td>
      <td class="c-more"><button class="icbtn" type="button" data-act="menu" aria-label="More for ${esc(stripB(j.name))}" aria-haspopup="menu">${icon('more')}</button></td></tr>`;
  };
  const draw = () => {
    if (!box) return;
    const list = jobs.filter(j => (!who || prof(j) === who) && (!q || lower(j.name + ' ' + j.prompt + ' ' + summaryOf(j, info) + ' ' + A.agentName(prof(j))).includes(q)));
    const by = { next: (a, b) => (tms(a.next_run_at) || 9e15) - (tms(b.next_run_at) || 9e15), name: (a, b) => stripB(a.name).localeCompare(stripB(b.name)), cost: (a, b) => cost(b) - cost(a), last: (a, b) => (tms(b.last_run_at) || 0) - (tms(a.last_run_at) || 0) }[sort];
    list.sort(by);
    if (!list.length) {
      box.innerHTML = empty('No schedule matches', 'Try other words or all agents', 'search');
      return;
    }
    const groups = {};
    for (const j of list) (groups[folderOf(j, info)] ??= []).push(j);
    const named = [...new Set([...(info.order || []), ...(info.folders || []), ...Object.keys(groups).filter(f => f !== 'General').sort()])].filter(f => f !== 'General' && (groups[f] || (!q && !who)));
    const order = [...named, ...(groups.General ? ['General'] : [])];
    box.innerHTML = `${tableStart}
      ${order.map(f => {
        const l = groups[f] || [], shut = !q && (f === 'General' ? folds[f] === true : folds[f] === true || (folds[f] !== false && order.length > 1 && !l.some(failedNow)));
        const c = l.reduce((s, j) => s + cost(j), 0), tone = colors[f] || '';
        return `<tbody class="au-fold" data-f="${esc(f)}"${shut ? ' data-shut' : ''}><tr class="grp au-fr" data-f="${esc(f)}"><td colspan="8"><div class="au-fr-in">
          <button type="button" class="au-fr-b" aria-expanded="${!shut}" data-act="fold">${icon('down', 'chev')}<span class="au-fi" data-tone="${tone}">${icon('folder')}</span><span class="au-fn">${esc(f === 'General' ? 'Not in a folder' : f)}</span><span class="count">${l.length}</span></button>
          <span class="au-fc">${c ? `<span class="num">${money(c)}</span><span class="au-ph-hide"> this month</span>` : ''}</span>${admin && f !== 'General' ? `<button class="icbtn" type="button" data-act="fmenu" aria-label="Folder ${esc(f)}" aria-haspopup="menu">${icon('more')}</button>` : '<span class="au-fsp"></span>'}</div></td></tr>
          ${l.map(row).join('')}${!l.length ? '<tr class="au-fe"><td colspan="8">Empty. Drag a schedule here, or pick Move to folder in its menu.</td></tr>' : ''}</tbody>`;
      }).join('')}</table></div><div class="card-foot"><span>${admin && !A.phone() ? 'Drag a schedule onto a folder to move it. Each folder shows what its schedules cost this month.' : 'Each folder shows what its schedules cost this month'}</span></div>`;
  };
  draw();

  const jobOf = k => jobs.find(j => key(j) === k);
  const reload = () => current() && render(A, r, el);
  const folders = () => [...new Set([...(info.folders || []), ...jobs.map(j => folderOf(j, info))])].filter(f => f !== 'General').sort();
  const setFolder = async (j, f) => { if (await A.act(null, () => A.ui('/schedules/meta', { method: 'PUT', body: { profile: prof(j), id: j.id, folder: f } }), f === 'General' ? 'Taken out of its folder' : `Moved to ${f}`) !== undefined) reload(); };
  const newFolder = async j => {
    const n = await A.prompt({ title: 'New folder', label: 'Name', yes: j ? 'Make it and move' : 'Make the folder' }); if (!n) return;
    if (await A.act(null, () => A.ui('/schedules/folder', { body: { create: n } }), j ? undefined : 'Folder made') === undefined) return;
    if (j) setFolder(j, n); else reload();
  };
  if (!jobs.length) { document.querySelector('#bar-extra [data-act="folder"]')?.addEventListener('click', () => newFolder(null)); return leave; }
  wireSwitch(A, box, (sw, on) => { const j = jobOf(sw.dataset.k); return A.h(`/cron/jobs/${encodeURIComponent(j.id)}/${on ? 'resume' : 'pause'}`, prof(j), { body: {} }).then(() => { j.enabled = on; j.state = on ? 'scheduled' : 'paused'; A.toast(on ? `${stripB(j.name)} runs again` : `${stripB(j.name)} is paused`); return true; }); });

  const menu = (b, j) => {
    const may = A.mayEdit(prof(j), 'schedules');
    A.popover(b, [
      ...(may ? [{ label: 'Copy to another agent', icon: 'copy', run: () => copyTo(A, j, reload) }] : []),
      { label: 'Details', icon: 'eye', href: A.href('automations', 'schedules', prof(j), j.id) },
      ...(may ? [{ label: 'Run now', icon: 'play', run: () => runNow(A, j) },
        { label: 'Edit', icon: 'note', href: A.href('automations', 'schedules', prof(j), j.id, 'edit') }] : []),
      ...(admin ? [{ label: 'Move to folder', icon: 'folder', run: () => moveMenu(b, j) }, { label: 'Edit description', icon: 'doc', run: () => describe(j) }] : []),
      ...(may ? ['-', { label: 'Delete', icon: 'trash', danger: true, run: () => del(A, j, reload) }] : [])]);
  };
  const moveMenu = (b, j) => {
    const cur = folderOf(j, info);
    setTimeout(() => A.popover(b, [{ head: 'Move to folder' }, ...folders().map(f => ({ label: f, icon: 'folder', on: f === cur, run: () => f !== cur && setFolder(j, f) })),
      ...(cur !== 'General' ? [{ label: 'Not in a folder', icon: 'x', run: () => setFolder(j, 'General') }] : []), '-', { label: 'New folder', icon: 'plus', run: () => newFolder(j) }]), 0);
  };
  const describe = async j => {
    const v = await A.form({ title: 'Describe this schedule', sub: 'One sentence: what it does and why. It shows under its name.', fields: [{ name: 'summary', label: 'Description', type: 'textarea', rows: 3, value: summaryOf(j, info), required: true }] });
    if (v && await A.act(null, () => A.ui('/schedules/meta', { method: 'PUT', body: { profile: prof(j), id: j.id, summary: v.summary.trim() } }), 'Description saved') !== undefined) reload();
  };
  const fmenu = (b, f) => A.popover(b, [
    { label: 'Rename', icon: 'note', run: async () => { const n = await A.prompt({ title: `Rename ${f}`, label: 'Name', value: f }); if (n && n !== f && await A.act(null, () => A.ui('/schedules/folder', { body: { from: f, to: n, jobs: jobs.filter(j => folderOf(j, info) === f).map(j => [prof(j), j.id]) } }), 'Renamed') !== undefined) reload(); } },
    { label: 'Colour', icon: 'star', run: () => setTimeout(() => A.popover(b, [{ head: 'Colour' }, ...FOLDER_TONES.map(c => ({ label: TONE_NAME[c], av: `<span class="au-sw-c" data-tone="${c}"></span>`, on: colors[f] === c, run: () => A.act(null, () => A.ui('/schedules/folder', { body: { from: f, color: c } })).then(v => v !== undefined && reload()) }))]), 0) },
    '-', { label: 'Delete the folder', icon: 'trash', danger: true, run: async () => { if (await A.confirm({ title: `Delete the folder ${f}?`, body: 'Its schedules stay and move out of the folder', yes: 'Delete the folder' }) && await A.act(null, () => A.ui('/schedules/folder', { body: { delete: f, from: f, jobs: jobs.filter(j => folderOf(j, info) === f).map(j => [prof(j), j.id]) } }), 'Folder deleted') !== undefined) reload(); } }]);

  box.addEventListener('click', async e => {
    const a = e.target.closest('[data-act]'), tr = e.target.closest('tr[data-k]');
    if (a?.dataset.act === 'fold') {
      const tb = a.closest('tbody'), shut = !tb.hasAttribute('data-shut'); tb.toggleAttribute('data-shut', shut); a.setAttribute('aria-expanded', !shut);
      folds[tb.dataset.f] = shut; A.ui('/schedules/folder', { body: { from: tb.dataset.f, fold: shut } }).catch(() => {});
      return;
    }
    if (a?.dataset.act === 'fmenu') return fmenu(a, a.closest('tbody').dataset.f);
    if (a?.dataset.act === 'menu') return menu(a, jobOf(tr.dataset.k));
    if (a?.dataset.act === 'desc') return describe(jobOf(tr.dataset.k));
    if (e.target.closest('.sw, a, button')) return;
    if (tr) { const j = jobOf(tr.dataset.k); A.go(A.href('automations', 'schedules', prof(j), j.id)); }
  });
  box.addEventListener('keydown', e => { const tr = e.target.closest('tr[data-k]'); if (tr && e.key === 'Enter' && e.target === tr) tr.click(); });
  // drag a schedule onto a folder
  let dragK = null;
  box.addEventListener('dragstart', e => { const tr = e.target.closest('tr[data-k]'); if (!tr) return; dragK = tr.dataset.k; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', stripB(jobOf(dragK).name)); tr.classList.add('au-drag'); });
  box.addEventListener('dragend', () => { dragK = null; box.querySelectorAll('.au-drag,.au-drop').forEach(x => x.classList.remove('au-drag', 'au-drop')); });
  box.addEventListener('dragover', e => { const tb = e.target.closest('tbody[data-f]'); if (!dragK || !tb) return; e.preventDefault(); box.querySelectorAll('.au-drop').forEach(x => x !== tb && x.classList.remove('au-drop')); tb.classList.add('au-drop'); });
  box.addEventListener('drop', e => { const tb = e.target.closest('tbody[data-f]'); if (!dragK || !tb) return; e.preventDefault(); const j = jobOf(dragK); if (folderOf(j, info) !== tb.dataset.f) setFolder(j, tb.dataset.f); });

  wireSearch(v => { q = v; draw(); });
  document.querySelector('[data-act="who"]').addEventListener('click', e => { const b = e.currentTarget; A.popover(b, [{ label: 'All agents', on: !who, run: () => { who = ''; b.querySelector('.au-bv').textContent = whoWord(); draw(); } }, '-', ...[...new Set(jobs.map(prof))].map(a => ({ label: A.agentName(a), av: A.av(a, 18), on: who === a, run: () => { who = a; b.querySelector('.au-bv').textContent = whoWord(); draw(); } }))], { role: 'listbox' }); });
  document.querySelector('[data-act="sort"]').addEventListener('click', e => { const b = e.currentTarget; A.popover(b, SORTS.map(([v, l]) => ({ label: l, on: sort === v, run: () => { sort = v; b.querySelector('.au-bv').textContent = l; draw(); } })), { role: 'listbox' }); });
  document.querySelector('#bar-extra [data-act="folder"]')?.addEventListener('click', () => newFolder(null));
  const need = el.querySelector('#s-need');
  need.addEventListener('click', e => { const b = e.target.closest('[data-act="nd-run"]'); if (b) runAgain(A, b).then(v => v !== undefined && setTimeout(fresh, 1500)); const x = e.target.closest('[data-act="restart"]'); if (x) restartAgents(A); });
  // while something runs the list, the card on top, the heading and the menu count follow it together
  async function fresh() { if (!current()) return; const n = await A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).catch(() => null); if (!n || !current()) return; jobs = mineOf(n); draw(); need.innerHTML = needRows(); setHead(el, ...headline()); setN(); }
  const tick = setInterval(() => { if (document.visibilityState === 'visible' && jobs.some(j => j.state === 'running')) fresh(); }, 10000);
  signal.addEventListener('abort', () => clearInterval(tick), { once: true });
  return leave;
}

export const runNow = (A, j) => A.act(null, () => A.h(`/cron/jobs/${encodeURIComponent(j.id)}/trigger`, prof(j), { body: {} }), `${stripB(j.name)} started. The result goes where it sends to.`);
export async function del(A, j, done) {
  if (!await A.confirm({ title: `Delete ${stripB(j.name)}?`, body: 'It stops running. What it already sent stays where it went.' })) return;
  if (await A.act(null, () => A.h(`/cron/jobs/${encodeURIComponent(j.id)}`, prof(j), { method: 'DELETE' }), 'Deleted') !== undefined) done();
}
// a copy on another agent, switched off so the person can check it first
export async function copyTo(A, j, done) {
  const others = A.agents.filter(a => a !== prof(j) && A.mayEdit(a, 'schedules'));
  if (!others.length) { A.toast('There is no other agent you may give schedules to', 'neg'); return; }
  const v = await A.form({ title: `Copy ${stripB(j.name).replace(/^./, c => c.toLowerCase())}?`, sub: 'The copy starts switched off, so you can check it first', yes: 'Copy', fields: [
    { name: 'agent', label: 'Copy to', type: 'select', options: others.map(a => [a, A.agentName(a) + (A.agentTitle(a) ? ', ' + A.agentTitle(a) : '')]) },
    { name: 'name', label: 'Name', value: stripB(j.name) + ' for ' + A.agentName(others[0]), required: true }] });
  if (!v) return;
  // through another agent's channel only when the new agent may use it too
  const [owner, pf] = /^relay:/.test(j.deliver || '') ? j.deliver.slice(6).split('|') : [];
  const ok = !owner || arr(await A.ui('/channels/for', { q: { agent: v.agent } }).catch(() => null), 'channels').some(c => c.owner === owner && c.platform === pf);
  const body = { name: (bracketOf(j.name) ? `[${bracketOf(j.name)}] ` : '') + v.name.trim(), prompt: j.prompt || '', schedule: j.schedule?.expr || j.schedule?.run_at || human(j), deliver: ok ? j.deliver || 'local' : 'local', skills: j.skills || [], enabled_toolsets: j.enabled_toolsets || null, context_from: (j.context_from || []).filter(x => String(x).toLowerCase() === 'self') };
  const made = await A.act(null, () => A.h('/cron/jobs', v.agent, { body }));
  if (!made) return;
  const id = made.id || made.job?.id;
  if (id) await A.h(`/cron/jobs/${encodeURIComponent(id)}/pause`, v.agent, { body: {} }).catch(() => {});
  A.toast(ok ? `Copied to ${A.agentName(v.agent)}, switched off` : `Copied to ${A.agentName(v.agent)}, switched off. It sends to this app, because that agent may not use the channel.`); done();
}
