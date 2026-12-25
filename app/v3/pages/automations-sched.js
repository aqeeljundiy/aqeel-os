// Schedules' own pages (boards "Apps9 aqeelOS Automations Details / Edit / Rules", 21 Dec 2026), routed from schedules.js:
//   #/automations/schedules/<agent>/<id>       what one schedule does, its last result, recent runs and its exact words
//   #/automations/schedules/<agent>/<id>/edit  the form, filled in;  #/automations/schedules/new  the form, empty
//   #/automations/schedules/runs               every schedule's runs (schedules-runs.js)
//   #/automations/schedules/rules              run rules: pause posting, one run at a time, posting checks and limits (admins)
// Data: /hapi/cron/jobs?profile=all, /ui/schedules/info and /ui/schedules/detail (last result), /hapi/cron/jobs/<id>
// (PUT {updates}), POST /hapi/cron/jobs, /hapi/cron/delivery-targets, /hapi/cron/blueprints, /hapi/skills,
// /hapi/tools/toolsets, gateway /api/model/options; /ui/run-rules GET and PUT {agent, serial, rules}, POST /ui/run-rules/pause {agent, on}.
import { icon } from '../icons.js';
import { esc, clock, t as tms, words, wordsLow, alone, plural } from '../fmt.js';
import { tag, btn, toggle, empty, sk, skHead, failBox, fold, saveBar, head } from '../ui.js';
import { arr, dot } from './lib.js';
import { failedNow, failedTitle, failedText, scheduleFix, fixBtn, runAgain, needCard } from './needs.js';
import { money, kvCard, copyLine, wireCopy, swRow, visit, nameCase, saidSaved, showing, showMenu } from './automations-ui.js';
import { stripB, bracketOf, prof, key, isFailed, isOn, modelLabel, human, whereTo, whereLogo, dayWord, runTs, monthRuns, folderOf, summaryOf, runNow, lateNow, del, copyTo, relaysOf, withRelay } from './schedules.js';

const V = visit(); // this page's listeners on el and document, dropped on leaving

export async function route(A, r, el) {
  const stop = V.start(), [a, b, c] = r.arg;
  const done = await (a === 'new' ? form(A, r, el, null) : a === 'rules' ? rules(A, r, el) : a === 'runs' ? (await import('./schedules-runs.js')).runs(A, r, el, V) : c === 'edit' ? form(A, r, el, [a, b]) : details(A, r, el, a, b));
  return () => { if (typeof done === 'function') done(); stop(); };
}
const lowFirst = s => String(s || '').replace(/^./, x => x.toLowerCase());
const agentJobs = async (A, agent) => { const [j, relays] = await Promise.all([A.h('/cron/jobs', agent, { q: { profile: agent } }), relaysOf(A)]); return arr(j, 'jobs').map(x => withRelay({ ...x, profile: x.profile || agent }, relays)); };
// the channels an agent may send through besides its own first ones: its other numbers and bots, the ones other agents share with it, and the
// main agent's to the owner. The server names each one (relay.mjs channelsFor); here in the words of this page
export function sharedWays(A, channels, agent) {
  return (channels || []).filter(c => c.owner !== agent).map(c => {
    const id = `relay:${c.owner}|${c.platform}`, [place] = whereTo(id, null, A), own = String(c.owner).startsWith(agent + '--');
    return { id, name: own ? (c.name && c.name !== place ? `${c.name}, ${place}` : place) : c.toYou ? `${place} to the owner, through ${A.agentName(c.owner)}` : `${place}, shared by ${A.agentName(String(c.owner).split('--')[0])}`, note: own ? c.id : '' };
  });
}
const loadJob = async (A, agent, id) => (await agentJobs(A, agent)).find(j => j.id === id);
// "Mondays at 06:00" reads "on Mondays at 06:00" inside a sentence, "Daily at 07:00" reads "daily at 07:00"
const whenIn = j => { const h = human(j); return /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/.test(h) ? 'on ' + h : lowFirst(h); };
const timeRange = x => { const s = runTs(x); return `${dayWord(s * 1000, true)}${x.secs ? ' to ' + clock((s + x.secs) * 1000) : ''}`; };

// ---------- one schedule ----------
async function details(A, r, el, agent, id) {
  // running it again and repairing it stand in "Last result.", next to the reason (board "05 Before and After"), so the bar has no
  // dark button; the rest is one ⋯ menu
  A.bar(`<button class="icbtn" type="button" data-act="more" data-main aria-haspopup="menu" aria-label="More for this schedule" title="More">${icon('more')}</button>`);
  el.innerHTML = skHead() + `<div class="au-grid"><div class="card">${Array.from({ length: 8 }, () => `<div class="au-sk-row">${sk(18)}${sk(50)}</div>`).join('')}</div><div class="au-col"><div class="card"><div class="card-body">${sk(80)}${sk(60)}</div></div><div class="card"><div class="card-body">${sk(70)}</div></div></div></div>`;
  let j, info, all = [], tsets = [], every = [];
  try { [all, info, tsets, every] = await Promise.all([agentJobs(A, agent), A.ui('/schedules/info').catch(() => ({})), A.h('/tools/toolsets', agent).then(x => arr(x, 'toolsets')).catch(() => []), A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).then(x => arr(x, 'jobs')).catch(() => [])]); j = all.find(x => x.id === id); }
  catch (e) { if (r.alive()) el.innerHTML = failBox('this schedule', e); return; }
  if (!r.alive()) return;
  if (!j) { A.crumb('Not found'); A.bar(''); el.innerHTML = `<div class="card">${empty('This schedule is gone', 'Someone deleted it, or it belongs to an agent you cannot see', 'calendar', '', `<a class="btn" href="${A.href('automations', 'schedules')}">All Schedules</a>`)}</div>`; return; }
  A.crumb(stripB(j.name));
  const may = A.mayEdit(agent, 'schedules');
  if (!may) A.bar('');
  const runs = (info.runs?.[key(j)]?.runs || []).slice().sort((x, y) => runTs(y) - runTs(x));
  const mruns = monthRuns(info, j), mcost = mruns.reduce((s, x) => s + (+x.cost || 0), 0);
  const [t1, t2] = whereTo(j.deliver, info.names, A);
  const agentModel = (A.profiles || []).find(p => p.name === agent)?.model;
  const self = (j.context_from || []).some(x => String(x).toLowerCase() === 'self');
  const uses = (j.context_from || []).filter(x => String(x).toLowerCase() !== 'self');
  const failed = failedNow(j), name = stripB(j.name) || 'This schedule';
  const h = failed ? failedTitle(name, j.last_run_at)
    : !isOn(j) ? `${name} is paused` : j.state === 'running' ? `${name} is running now` : `${name} runs ${whenIn(j)}`;
  const p = `${A.agentName(agent)} runs it ${whenIn(j)} and sends it to ${[t1, t2].filter(Boolean).join(' ')}`;
  const list = l => (l && l.length ? esc(l.join(', ')) : '');
  const ph = A.phone();
  // what a person looks up most, then everything that seldom changes
  const where = [
    ['When', esc(alone(human(j)))],
    ['Sends to', `<span class="au-logo">${whereLogo(j.deliver)}<span>${esc(alone([t1, t2].filter(Boolean).join(', ')))}</span></span>`],
    ['Next run', !isOn(j) ? 'None while it is paused' : lateNow(j) ? `<span class="au-late">Late, it was due ${esc(dayWord(j.next_run_at).replace(', ', ' at '))}</span>` : esc(j.next_run_at ? `${dayWord(j.next_run_at, true)}` : 'Not set')],
    ['This month', esc(mruns.length ? `${money(mcost)} in ${wordsLow(mruns.length)} ${mruns.length === 1 ? 'run' : 'runs'}` : 'No runs yet this month')]];
  const how = [
    ['Summary', esc(summaryOf(j, info) || String(j.prompt || '').split('\n')[0] || 'No summary yet')],
    info.meta?.[key(j)]?.suggest && may ? ['Suggested title', `<span class="muted">${esc(alone(info.meta[key(j)].suggest))}</span>`, btn('Use It', { act: 'suggest', cls: 'btn-sm' })] : null,
    ['How it runs', esc(`${self ? 'It remembers the last run' : 'A fresh chat each time'}, with ${modelLabel(j.model || agentModel) || 'the agent\'s model'}`)],
    ['Starts by', esc(j.no_agent ? 'Running the script only, without the agent' : j.script ? 'Running the script first' : 'Reading the instructions')],
    j.script ? ['Script', `<code>${esc(j.script)}</code>`] : null,
    ['Skills', list((j.skills || []).map(nameCase)) || '<span class="muted">None picked</span>'],
    ['Tool groups', list((j.enabled_toolsets || []).map(t => tsets.find(x => x.name === t)?.label || nameCase(t))) || '<span class="muted">All the agent has</span>'],
    ['Remembers', esc(self ? 'The last run\'s result' : 'Nothing from earlier runs')],
    uses.length ? ['Uses results of', esc(alone(uses.map(u => stripB([...all, ...every].find(x => x.id === u)?.name || 'a schedule that is gone')).join(', ')))] : null,
    ['Works in', j.workdir ? `<code>${esc(j.workdir)}</code>` : '<span class="muted">Its usual workspace</span>']].filter(Boolean);
  const lines = String(j.prompt || '').split('\n').filter(x => x.trim()).length;
  const pre = `<pre class="au-pre">${esc(j.prompt || 'No instructions: it runs its script only')}</pre>`;
  // the last result: why it failed or what it sent, when, and what to do about it
  const last = (text, session) => {
    const f = failed && may ? scheduleFix(A, agent, id, j.last_error) : [];
    const why = failed ? failedText(j.last_error) : text;
    return `${why ? `<p class="au-txt">${esc(why)}</p>` : ''}<p class="au-txt au-when">${esc(runs[0] ? timeRange(runs[0]) : dayWord(j.last_run_at, true))}</p>
      <div class="au-acts">${failed ? fixBtn(f[0], true) + f.slice(1).map(x => fixBtn(x)).join('') : may && j.state !== 'running' ? btn('Run Now', { icon: 'play', act: 'run' }) : ''}${session ? btn('Open the Chat', { kind: 'ghost', href: A.href('chat', agent, session) }) : ''}${A.can('system/logs') ? btn('Open Logs', { kind: 'ghost', href: A.href('system', 'logs', agent) }) : ''}</div>`;
  };
  const draw = () => {
    const resC = `<div class="card"><div class="card-head"><h3>Last result</h3>${j.state === 'running' ? tag('Running', 'blue') : !j.last_run_at ? tag('Not run yet', 'grey') : failed ? tag('Failed', 'neg') : tag('Sent', 'pos')}</div>
          <div class="card-body" id="sd-last">${j.last_run_at ? last('', runs[0]?.id) : `<p class="au-txt muted">It has not run yet. The first run is ${esc(j.next_run_at ? dayWord(j.next_run_at) : 'not set')}.</p>${may ? `<div class="au-acts">${btn('Run Now', { icon: 'play', act: 'run' })}</div>` : ''}`}</div></div>`;
    const runC = `<div class="card"><div class="card-head"><h3>Recent runs</h3>${runs.length ? `<span class="card-note">${words(runs.length)} kept</span>` : ''}</div>
          ${runs.length ? `<div>${runs.slice(0, 6).map(x => `<div class="au-row"><span class="two"><span>${esc(dayWord(runTs(x) * 1000, true))}</span></span><span class="num">${x.cost ? money(x.cost) : ''}</span>${x.active ? tag('Running', 'blue') : x.end === 'error' || x.end === 'failed' ? tag('Failed', 'neg') : tag('Sent', 'pos')}</div>`).join('')}</div>` : `<div class="card-body"><p class="au-txt muted">No runs kept yet</p></div>`}</div>`;
    const whereC = `<div class="card"><div class="card-head"><h3>When and where</h3>${isOn(j) ? tag('On', 'pos') : tag('Paused', 'grey')}</div>${kvCard(where)}</div>`;
    const foot = `<p class="au-foot">Belongs to ${esc(A.agentName(agent))}${bracketOf(j.name) || info.meta?.[key(j)]?.folder ? `, in the folder ${esc(folderOf(j, info))}` : ''}</p>`;
    const top = head(esc(h), esc(p));
    // a phone keeps the long parts one tap away
    el.innerHTML = top + (ph ? `<div class="au-col">${resC}${whereC}${runC}<div class="card"><div class="rows">${[['how', 'How it works', `${how.length} settings, such as the model and skills`], ['words', 'The exact instructions', lines ? `${words(lines)} ${lines === 1 ? 'line' : 'lines'}, with a copy button` : 'It runs its script only']].map(([v, t, s]) => `<button class="r" type="button" data-fold="${v}"><span class="two"><span>${t}</span><small>${esc(s)}</small></span>${icon('right', 'au-chev')}</button>`).join('')}</div></div></div>`
      : `<div class="au-grid"><div class="au-col">${resC}${runC}<div class="card"><div class="card-head"><h3>The exact instructions.</h3>${j.prompt ? `<button class="icbtn" type="button" data-copy="${esc(j.prompt)}" aria-label="Copy the instructions" title="Copy">${icon('copy')}</button>` : ''}</div><div class="card-body">${pre}</div></div></div>
        <div class="au-col">${whereC}<div class="card"><div class="card-head"><h3>How it works.</h3></div>${kvCard(how)}</div></div></div>`) + foot;
  };
  draw();
  wireCopy(A, el, V.sig);
  // the last result's words and its chat, after the page shows
  if (j.last_run_at) A.ui('/schedules/detail', { q: { profile: agent, id } }).then(d => {
    const box = el.querySelector('#sd-last'); if (!box || !r.alive()) return;
    const t = String(d?.last?.text || '').replace(/\s+/g, ' ');
    box.innerHTML = last(t.slice(0, 220) + (t.length > 220 ? '…' : ''), d?.last?.session || runs[0]?.id);
  }).catch(() => {});
  V.on(el, 'click', async e => {
    const go = e.target.closest('[data-act="run"], [data-act="nd-run"]');
    if (go) { if (go.dataset.act === 'run' ? await A.act(go, () => A.h(`/cron/jobs/${encodeURIComponent(id)}/trigger`, agent, { body: {} }), `${name} started. The result goes to ${t1}.`) !== undefined : await runAgain(A, go) !== undefined) setTimeout(() => r.alive() && details(A, r, el, agent, id), 1500); return; }
    const fold = e.target.closest('[data-fold]')?.dataset.fold;
    if (fold) { const d = A.drawer({ title: fold === 'how' ? 'How it works' : 'The exact instructions', body: fold === 'how' ? kvCard(how) : pre, foot: fold === 'words' && j.prompt ? btn('Copy', { icon: 'copy', attrs: `data-copy="${esc(j.prompt)}"` }) : fold === 'how' && may ? btn('Edit', { icon: 'note', href: A.href('automations', 'schedules', agent, id, 'edit') }) : '' }); if (!d.dataset.auCopy) { d.dataset.auCopy = '1'; wireCopy(A, d); } return; }
    if (e.target.closest('[data-act="suggest"]')) {
      const t = info.meta[key(j)].suggest, nm = (bracketOf(j.name) ? `[${bracketOf(j.name)}] ` : '') + t;
      if (await A.act(e.target.closest('button'), () => A.h(`/cron/jobs/${encodeURIComponent(id)}`, agent, { method: 'PUT', body: { updates: { name: nm } } }), 'Renamed') !== undefined) { A.ui('/schedules/meta', { method: 'PUT', body: { profile: agent, id, dismissSuggest: true } }).catch(() => {}); details(A, r, el, agent, id); }
    }
  });
  const barEl = document.querySelector('#bar-extra');
  barEl.querySelector('[data-act="more"]')?.addEventListener('click', e => A.popover(e.currentTarget, [
    { label: 'Edit', icon: 'note', href: A.href('automations', 'schedules', agent, id, 'edit') },
    { label: 'Copy to another agent', icon: 'copy', run: () => copyTo(A, j, () => {}) },
    { label: isOn(j) ? 'Pause' : 'Resume', icon: isOn(j) ? 'pause' : 'play', run: async () => { if (await A.act(null, () => A.h(`/cron/jobs/${encodeURIComponent(id)}/${isOn(j) ? 'pause' : 'resume'}`, agent, { body: {} }), isOn(j) ? 'Paused' : 'It runs again') !== undefined) details(A, r, el, agent, id); } },
    '-', { label: 'Delete', icon: 'trash', danger: true, run: () => del(A, j, () => A.go(A.href('automations', 'schedules'))) }]));
}

// ---------- the form: new or edit ----------
const PRESETS = [['hourly', 'Hourly'], ['hours', 'Every few hours'], ['daily', 'Daily'], ['weekdays', 'Weekdays'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['once', 'Once'], ['custom', 'Custom']];
const DAYS = [['1', 'Monday'], ['2', 'Tuesday'], ['3', 'Wednesday'], ['4', 'Thursday'], ['5', 'Friday'], ['6', 'Saturday'], ['0', 'Sunday']];
// a cron line back into the form's preset, time and day
function fromCron(j) {
  const run = j?.schedule?.run_at; if (run) { const d = new Date(tms(run)); return { kind: 'once', at: clock(d), on: d.toISOString().slice(0, 10) }; }
  const e = String(j?.schedule?.expr || '').trim(), m = e.split(/\s+/);
  if (!e) return { kind: 'weekly', at: '09:00', on: '1' };
  if (m.length !== 5) return { kind: 'custom', custom: j?.schedule_display || e };
  const [mi, hr, dom, mon, dow] = m, at = /^\d+$/.test(hr) && /^\d+$/.test(mi) ? String(hr).padStart(2, '0') + ':' + String(mi).padStart(2, '0') : '09:00';
  if (hr === '*' && /^\d+$/.test(mi) && dom === '*' && dow === '*') return { kind: 'hourly', at, on: '' };
  if (/^\*\/\d+$/.test(hr) && dom === '*' && dow === '*') return { kind: 'hours', at, on: hr.slice(2) };
  if (mon !== '*' || !/^\d+$/.test(hr)) return { kind: 'custom', custom: e };
  if (dom === '*' && dow === '*') return { kind: 'daily', at, on: '' };
  if (dom === '*' && dow === '1-5') return { kind: 'weekdays', at, on: '' };
  if (dom === '*' && /^\d$/.test(dow)) return { kind: 'weekly', at, on: dow };
  if (/^\d+$/.test(dom) && dow === '*') return { kind: 'monthly', at, on: dom };
  return { kind: 'custom', custom: e };
}
function toCron(w) {
  const [h, mi] = String(w.at || '09:00').split(':').map(x => parseInt(x, 10) || 0);
  switch (w.kind) {
    case 'hourly': return `${mi} * * * *`;
    case 'hours': return `${mi} */${w.on || 3} * * *`;
    case 'daily': return `${mi} ${h} * * *`;
    case 'weekdays': return `${mi} ${h} * * 1-5`;
    case 'weekly': return `${mi} ${h} * * ${w.on || 1}`;
    case 'monthly': return `${mi} ${h} ${w.on || 1} * *`;
    case 'once': return w.on ? new Date(`${w.on}T${w.at || '09:00'}`).toISOString() : '';
    default: return String(w.custom || '').trim();
  }
}
// a new schedule that was not saved stays in this browser until it is saved or cleared (board "New schedule", 23 Dec 2026): leaving the page
// lost every word. Kept per signed-in person, so someone else on the same computer never sees it.
const draftKey = A => 'aq3-sched-draft-' + (A.me?.username || '');
const DRAFT = ['agent', 'name', 'prompt', 'skills', 'when', 'deliver', 'model', 'self', 'uses', 'tools', 'script', 'folder', 'base'];
const draftOf = s => JSON.stringify(Object.fromEntries(DRAFT.map(k => [k, s[k]])));
const readDraft = A => { try { const d = JSON.parse(localStorage.getItem(draftKey(A)) || 'null'); return d && typeof d === 'object' ? Object.fromEntries(DRAFT.filter(k => k in d).map(k => [k, d[k]])) : null; } catch (e) { return null; } };
const keepDraft = (A, v) => { try { v ? localStorage.setItem(draftKey(A), v) : localStorage.removeItem(draftKey(A)); } catch (e) { /* private mode */ } };
// a time as people type it: 7, 730, 7.30, 07:30 -> 07:30; '' when it is no time
export function typedTime(v) {
  const m = /^\s*(\d{1,2})(?:[:.\s]?(\d{2}))?\s*$/.exec(String(v || '')); if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return '';
  return m[1].padStart(2, '0') + ':' + (m[2] || '00');
}
const USUAL = ['06:00', '07:00', '08:00', '09:00', '10:00', '12:00', '15:00', '17:00', '18:00', '21:00'];
const TIMES = Array.from({ length: 48 }, (_, i) => String(Math.floor(i / 2)).padStart(2, '0') + ':' + (i % 2 ? '30' : '00'));

async function form(A, r, el, ids) {
  const editing = !!ids, [agent0, id0] = ids || [];
  const mine = A.agents.filter(a => A.mayEdit(a, 'schedules'));
  if (!mine.length) { A.bar(''); el.innerHTML = `<div class="card">${empty('You cannot make schedules', 'Ask an admin to give you schedules on an agent', 'lock')}</div>`; return; }
  A.crumb(editing ? 'Edit' : 'New schedule'); A.bar('');
  el.innerHTML = skHead() + `<div class="au-grid"><div class="card"><div class="card-body">${Array.from({ length: 7 }, () => sk(90, 36)).join('<br>')}</div></div><div class="card"><div class="card-body">${sk(70)}${sk(50)}</div></div></div>`;
  let j = null;
  if (editing) { try { j = await loadJob(A, agent0, id0); } catch (e) { if (r.alive()) el.innerHTML = failBox('this schedule', e); return; } if (!r.alive()) return; if (!j) { el.innerHTML = `<div class="card">${empty('This schedule is gone', 'Someone deleted it', 'calendar')}</div>`; return; } A.crumb(stripB(j.name), 'Edit'); }
  const info = await A.ui('/schedules/info').catch(() => ({}));
  const fresh = () => ({
    mode: 'own', agent: j ? prof(j) : (mine.includes('default') ? 'default' : mine[0]), name: j ? stripB(j.name) : '', prompt: j?.prompt || '',
    skills: [...(j?.skills || [])], when: fromCron(j), deliver: j?.deliver || 'local', model: j?.model ? (j.provider || '') + '|' + j.model : '',
    self: (j?.context_from || []).some(x => String(x).toLowerCase() === 'self'), uses: (j?.context_from || []).find(x => String(x).toLowerCase() !== 'self') || '',
    tools: [...(j?.enabled_toolsets || [])], script: j?.script || '', folder: j ? folderOf(j, info) : 'General', base: j?.base_url || '', more: !!(j && (j.script || j.base_url || j.enabled_toolsets?.length || (j.context_from || []).length)), err: '', whenErr: ''
  });
  let s = fresh(), back = false;
  const blank = draftOf(s), old = editing ? null : readDraft(A);
  // the draft comes back whole; an agent this person may no longer give schedules to is swapped for one they may
  if (old && draftOf({ ...s, ...old }) !== blank) { s = { ...s, ...old, agent: mine.includes(old.agent) ? old.agent : s.agent }; s.more = !!(s.script || s.base || s.self || s.uses || s.tools.length || s.folder !== 'General'); back = true; }
  // choices: who it sends to, skills, tool groups, models and templates, per agent; each may fail on its own
  let ch = {};
  const loadChoices = async a => {
    const [ways, tg, sk_, ts, mo, bp, jobs] = await Promise.all([A.ui('/channels/for', { q: { agent: a } }).catch(() => null), A.h('/cron/delivery-targets', a).catch(() => null), A.h('/skills', a).catch(() => null), A.h('/tools/toolsets', a).catch(() => null), A.g('/api/model/options', a).catch(() => null), A.h('/cron/blueprints', a).catch(() => null), A.h('/cron/jobs', a, { q: { profile: a } }).catch(() => null)]);
    // a schedule may read the results of another agent's: its name, never its code (23 Dec 2026)
    const all = arr(jobs, 'jobs').some(x => x.id === s.uses) || !s.uses ? [] : arr(await A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).catch(() => null), 'jobs');
    ch = { targets: arr(tg, 'targets'), ways: sharedWays(A, arr(ways, 'channels'), a), skills: arr(sk_, 'skills').map(x => (typeof x === 'string' ? { name: x } : x)), toolsets: arr(ts, 'toolsets').map(x => (typeof x === 'string' ? { name: x } : x)),
      models: (mo?.providers || []).filter(p => p.authenticated !== false).flatMap(p => (p.models || []).map(m => (typeof m === 'string' ? { id: m } : m)).map(m => ({ v: (p.slug || '') + '|' + m.id, l: m.label || modelLabel(m.id) }))),
      blueprints: arr(bp, 'blueprints'), usesName: stripB(all.find(x => x.id === s.uses)?.name || ''), jobs: arr(jobs, 'jobs').filter(x => !j || x.id !== j.id) };
  };
  await loadChoices(s.agent);
  if (!r.alive()) return;
  const agentModel = a => modelLabel((A.profiles || []).find(p => p.name === a)?.model) || 'its own';
  const folders = [...new Set(['General', ...(info.folders || []), ...Object.values(info.meta || {}).map(m => m.folder).filter(Boolean)])];
  const tplName = b => b.title || b.name || b.key || 'Template';
  const pickBtn = (label, value, act, wide, fixed) => `<label class="field${wide ? ' wide' : ''}"><span>${label}</span><button class="input au-pick" type="button" data-pick="${act}" aria-haspopup="listbox"${fixed ? ' disabled title="A schedule stays with its agent. Copy it to give it to another one."' : ''}><span>${esc(value)}</span>${icon('down')}</button></label>`;
  const deliverName = d => { const t = [...ch.targets, ...(ch.ways || [])].find(x => x.id === d); return t ? t.name : whereTo(d, info.names, A).filter(Boolean).join(', '); };
  const modelName = () => (s.model ? ch.models.find(m => m.v === s.model)?.l || modelLabel(s.model.split('|')[1]) : `Same as the agent, ${agentModel(s.agent)}`);
  const onLabel = () => s.when.kind === 'weekly' ? ['On', DAYS.find(d => d[0] === String(s.when.on))?.[1] || 'Monday'] : s.when.kind === 'monthly' ? ['Day of the month', String(s.when.on || 1)] : s.when.kind === 'hours' ? ['Every', `${s.when.on || 3} hours`] : null;
  const whenFields = () => {
    if (s.when.kind === 'custom') return `<label class="field${s.whenErr ? ' bad' : ''}"><span>Custom</span><input class="input" id="sf-custom" value="${esc(s.when.custom || '')}" placeholder="every Friday at 16:00, or 0 16 * * 5" autocomplete="off">${s.whenErr ? `<small class="au-err">${esc(s.whenErr)}</small>` : ''}</label>`;
    if (s.when.kind === 'once') return `<div class="row2"><label class="field"><span>On</span><input class="input" type="date" id="sf-date" value="${esc(s.when.on || '')}"></label>${pickBtn('At', s.when.at || '09:00', 'at')}</div>`;
    const on = onLabel();
    return `<div class="row2">${pickBtn(s.when.kind === 'hourly' || s.when.kind === 'hours' ? 'At minute' : 'At', s.when.kind === 'hourly' || s.when.kind === 'hours' ? ':' + String(s.when.at || '00:00').split(':')[1] : s.when.at || '09:00', 'at')}${on ? pickBtn(on[0], on[1], 'on') : '<span></span>'}</div>`;
  };
  const more = () => `<div class="au-form">
      ${swRow('Remember the last run', 'It reads what it wrote last time before it starts', s.self, 'data-x="self"')}
      ${pickBtn('Use results of', s.uses ? stripB(ch.jobs.find(x => x.id === s.uses)?.name || '') || ch.usesName || 'A schedule that is gone' : 'None', 'uses')}
      ${pickBtn('Tool groups', s.tools.length ? s.tools.map(t => ch.toolsets.find(x => x.name === t)?.label || nameCase(t)).join(', ') : 'All the agent has', 'tools')}
      <div class="row2"><label class="field"><span>Script to run first</span><input class="input" id="sf-script" value="${esc(s.script)}" placeholder="~/scripts/pull.py" autocomplete="off"></label>${pickBtn('Folder', s.folder === 'General' ? 'Not in a folder' : s.folder, 'folder')}</div>
      <label class="field"><span>Model address</span><input class="input" id="sf-base" value="${esc(s.base)}" placeholder="Leave empty to use the account's own" autocomplete="off"></label></div>`;
  const tplList = () => ch.blueprints.length ? ch.blueprints.map(b => `<div class="au-row"><span class="two"><span>${esc(alone(tplName(b)))}</span><small>${esc(alone(b.description || ''))}</small></span>${btn('Use', { cls: 'btn-sm', attrs: `data-tpl="${esc(b.key || b.name)}"` })}</div>`).join('') : `<div class="card-body"><p class="au-txt muted">This agent has no templates</p></div>`;
  // what the last run did, and its repair when it failed: the same words and button as on Schedules
  const ago = v => { const w = dayWord(v); return /^(today|yesterday)/.test(w) ? w : 'on ' + w; };
  const lastRun = () => {
    if (!j.last_run_at) return `<p class="au-txt">It has not run yet${j.next_run_at ? `. The first run is ${esc(dayWord(j.next_run_at))}.` : ''}</p>`;
    const bad = failedNow(j), next = j.next_run_at && isOn(j) ? ` Next run ${dayWord(j.next_run_at)}.` : '', f = bad ? scheduleFix(A, prof(j), j.id, j.last_error)[0] : null;
    return `<p class="au-txt">${esc(alone((isFailed(j) ? `The last run failed ${ago(j.last_run_at)}.${j.last_error ? ' ' + dot(String(j.last_error).trim().replace(/^./, c => c.toUpperCase())) : ' Its log says why.'}` : `The last run went out ${ago(j.last_run_at)}.`) + next))}</p>${f ? `<div class="au-acts">${fixBtn(f, false, 'btn-sm')}</div>` : ''}`;
  };
  const draw = () => {
    if (!editing) { const v = draftOf(s); keepDraft(A, v === blank ? '' : v); }
    const ph = A.phone(), open = s.more || (editing && ph), foot = `<div class="au-form-foot">${btn('Cancel', { href: editing ? A.href('automations', 'schedules', s.agent, j.id) : A.href('automations', 'schedules') })}${btn(editing ? 'Save Changes' : 'Save Schedule', { kind: 'dark', act: 'save' })}</div>`;
    el.innerHTML = `${editing ? head(esc(stripB(j.name).replace(/^./, c => c.toUpperCase())), 'Changes apply from the next run', 'The change applies from the next run. Runs already done stay as they were.') : head('What should the agent do, and when?', 'Write it yourself or start from a template', 'Write it yourself or start from a template. The agent runs it in a fresh chat and sends the result where you say.')}
    <div class="au-grid"><div class="card"><div class="card-body au-form">
      ${back ? `<div class="au-draft" role="status"><span>Your draft is back</span>${btn('Clear', { kind: 'ghost', act: 'clear', cls: 'btn-sm' })}</div>` : ''}
      ${editing ? '' : `<div class="seg" role="tablist" aria-label="How to start" data-seg="mode"><button type="button" role="tab" data-v="own" aria-selected="${s.mode === 'own'}">Write my own</button><button type="button" role="tab" data-v="tpl" aria-selected="${s.mode === 'tpl'}">From a template</button></div>`}
      ${s.mode === 'tpl' ? `<div class="au-tpl">${tplList()}</div>` : `
      <div class="row2">${pickBtn('Agent', A.agentName(s.agent) + (A.agentTitle(s.agent) ? ', ' + A.agentTitle(s.agent) : ''), editing ? 'none' : 'agent', false, editing)}<label class="field"><span>Name</span><input class="input" id="sf-name" value="${esc(s.name)}" placeholder="Friday client wrap-up" autocomplete="off" required></label></div>
      <label class="field"><span>What to do</span><textarea class="input" id="sf-prompt" rows="${editing && ph ? 8 : 4}" placeholder="Read this week's numbers for every client, write 3 lines each on what changed and why">${esc(s.prompt)}</textarea></label>
      <div class="field"><span>Skills</span><div class="au-chips">${s.skills.map(k => `<span class="au-chip">${esc(nameCase(k))}<button type="button" data-unskill="${esc(k)}" aria-label="Take away ${esc(k)}">${icon('x')}</button></span>`).join('')}<button class="btn btn-ghost btn-sm" type="button" data-pick="skill">${icon('plus')}<span>Add a Skill</span></button></div></div>
      ${A.phone() ? pickBtn('When', PRESETS.find(x => x[0] === s.when.kind)?.[1] || 'Weekly', 'when') : `<div class="field"><span>When</span><div class="au-presets" role="group" aria-label="When it runs">${PRESETS.map(([v, l]) => `<button type="button" data-when="${v}" aria-pressed="${s.when.kind === v}">${l}</button>`).join('')}</div></div>`}
      ${whenFields()}
      <div class="row2">${pickBtn('Send the result to', deliverName(s.deliver), 'deliver')}${pickBtn('Model', modelName(), 'model')}</div>
      ${editing && ph ? '' : `<div><button class="au-more-b" type="button" data-act="more" aria-expanded="${s.more}">${icon('right')}<span>More options</span><small>Remember, results, tool groups, script, folder</small></button></div>`}
      ${open && ph ? more() : ''}
      ${s.err ? `<p class="au-err" role="alert">${esc(s.err)}</p>` : ''}
      ${editing && ph ? '' : foot}`}
    </div></div>
    <div class="au-col">${s.more && !A.phone() ? `<p class="au-sub">More options</p><div class="card"><div class="card-body">${more()}</div></div>` : ''}
      ${editing || s.mode === 'tpl' ? '' : `<p class="au-sub">From a template</p><div class="card au-tpl">${tplList()}</div>`}
      ${editing ? `<p class="au-sub">Runs so far</p><div class="card"><div class="card-body">${lastRun()}</div></div>${ph ? foot : ''}` : ''}
    </div></div>`;
  };
  const keep = () => { // what was typed, before a redraw
    const v = id => el.querySelector(id)?.value;
    if (v('#sf-name') != null) s.name = v('#sf-name'); if (v('#sf-prompt') != null) s.prompt = v('#sf-prompt');
    if (v('#sf-custom') != null) s.when.custom = v('#sf-custom'); if (v('#sf-date') != null) s.when.on = v('#sf-date');
    if (v('#sf-script') != null) s.script = v('#sf-script'); if (v('#sf-base') != null) s.base = v('#sf-base');
  };
  const redraw = () => { keep(); draw(); };
  draw();
  if (!editing) V.on(el, 'input', () => { keep(); const v = draftOf(s); keepDraft(A, v === blank ? '' : v); });
  // the usual hours first, a field for any other time, and every half hour behind the last row (board "New schedule, the time list")
  const timeList = p => {
    const set = v => { s.when.at = v; redraw(); }, cur = s.when.at || '09:00', l = USUAL.includes(cur) ? USUAL : [...USUAL, cur].sort();
    const pop = A.popover(p, [...l.map(t => ({ label: t, on: t === cur, run: () => set(t) })), '-', { label: 'Other times, by half hour', sub: 1, run: () => setTimeout(() => A.popover(p, TIMES.map(t => ({ label: t, on: t === cur, run: () => set(t) })), { role: 'listbox', alignLeft: true, title: 'At what time?' }), 0) }], { role: 'listbox', alignLeft: true, search: 'Type a time, such as 07:30', title: 'At what time?', cls: 'au-times' });
    const f = pop?.querySelector('.pop-search input'); if (!f) return;
    f.type = 'text'; f.inputMode = 'numeric'; f.previousElementSibling.outerHTML = icon('calendar');
    // a full time sets itself with Enter, or with the row that says it; the list itself does not shrink to the letters typed
    const say = document.createElement('button'); say.type = 'button'; say.className = 'pop-item'; say.hidden = true; f.closest('label').after(say);
    say.onclick = e => { e.stopPropagation(); go(); };
    const go = () => { const t = typedTime(f.value); if (!t) return; p.click(); set(t); };
    f.addEventListener('input', () => { const t = typedTime(f.value); pop.querySelectorAll('.pop-item').forEach(b => { b.hidden = false; }); say.hidden = !t; say.innerHTML = `<span>${esc(t ? 'Set ' + t : '')}</span>`; });
    f.addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault(); e.stopImmediatePropagation(); if (typedTime(f.value)) go(); else if (f.value) A.toast('Write a time such as 07:30', 'neg'); }, true);
  };
  const choose = (b, items, cur, fn, o = {}) => A.popover(b, items.map(([v, l, n]) => ({ label: l, note: n, on: String(v) === String(cur), run: () => { fn(v); redraw(); } })), { role: 'listbox', alignLeft: true, ...o });
  V.on(el, 'click', async e => {
    const seg = e.target.closest('[data-seg="mode"] [data-v]'); if (seg) { keep(); s.mode = seg.dataset.v; draw(); return; }
    const setWhen = k => { s.when = { ...s.when, kind: k, on: k === 'weekly' ? (/^\d$/.test(s.when.on) ? s.when.on : '1') : k === 'monthly' ? (/^\d+$/.test(s.when.on) && +s.when.on <= 28 ? s.when.on : '1') : k === 'hours' ? '3' : k === 'once' ? new Date(Date.now() + 864e5).toISOString().slice(0, 10) : '' }; s.whenErr = ''; draw(); };
    const w = e.target.closest('[data-when]'); if (w) { keep(); setWhen(w.dataset.when); return; }
    const un = e.target.closest('[data-unskill]'); if (un) { keep(); s.skills = s.skills.filter(k => k !== un.dataset.unskill); draw(); return; }
    const sw = e.target.closest('.sw[data-x="self"]'); if (sw) { s.self = !s.self; sw.setAttribute('aria-checked', s.self); return; }
    const tpl = e.target.closest('[data-tpl]'); if (tpl) { keep(); const b = ch.blueprints.find(x => (x.key || x.name) === tpl.dataset.tpl); if (b) { s.name = tplName(b); s.prompt = b.prompt || b.description || ''; if (b.schedule) s.when = fromCron({ schedule: { expr: b.schedule } }); if (b.deliver) s.deliver = b.deliver; s.mode = 'own'; } draw(); el.querySelector('#sf-name')?.focus(); return; }
    const a = e.target.closest('[data-act]');
    if (a?.dataset.act === 'more') { keep(); s.more = !s.more; draw(); return; }
    if (a?.dataset.act === 'save') return save(a);
    if (a?.dataset.act === 'clear') { const was = s.agent; s = fresh(); back = false; keepDraft(A, ''); if (s.agent !== was) { await loadChoices(s.agent); if (!r.alive()) return; } draw(); el.querySelector('#sf-name')?.focus(); return; }
    if (a?.dataset.act === 'nd-run') { if (await runAgain(A, a) !== undefined) A.go(A.href('automations', 'schedules', prof(j), j.id)); return; }
    const p = e.target.closest('[data-pick]'); if (!p) return;
    keep();
    const k = p.dataset.pick;
    if (k === 'when') return A.popover(p, PRESETS.map(([v, l]) => ({ label: l, on: v === s.when.kind, run: () => { keep(); setWhen(v); } })), { role: 'listbox', alignLeft: true });
    if (k === 'agent') return choose(p, mine.map(x => [x, A.agentName(x), A.agentTitle(x)]), s.agent, async v => { if (v === s.agent) return; s.agent = v; s.deliver = 'local'; s.skills = []; s.tools = []; s.uses = ''; await loadChoices(v); draw(); });
    if (k === 'deliver') return choose(p, [['local', 'This app, scheduled runs'], ['origin', 'The chat it came from'], ...ch.targets.map(t => [t.id, t.name]), ...ch.ways.map(t => [t.id, t.name, t.note]),
      ...(/^relay:/.test(s.deliver) && !ch.ways.some(t => t.id === s.deliver) ? [[s.deliver, deliverName(s.deliver)]] : [])], s.deliver, v => { s.deliver = v; });
    if (k === 'model') return choose(p, [['', `Same as the agent, ${agentModel(s.agent)}`], ...ch.models.map(m => [m.v, m.l])], s.model, v => { s.model = v; });
    if (k === 'at' && s.when.kind !== 'hourly' && s.when.kind !== 'hours') return timeList(p);
    if (k === 'at') return choose(p, s.when.kind === 'hourly' || s.when.kind === 'hours' ? ['00', '15', '30', '45'].map(m => ['00:' + m, ':' + m]) : [], '00:' + String(s.when.at).split(':')[1], v => { s.when.at = v; });
    if (k === 'on') return choose(p, s.when.kind === 'weekly' ? DAYS : s.when.kind === 'hours' ? ['2', '3', '4', '6', '8', '12'].map(n => [n, n + ' hours']) : Array.from({ length: 28 }, (_, i) => [String(i + 1), String(i + 1)]), s.when.on, v => { s.when.on = v; });
    if (k === 'skill') { const left = ch.skills.filter(x => !s.skills.includes(x.name)); if (!left.length) { A.toast(ch.skills.length ? 'Every skill is picked already' : 'This agent has no skills yet'); return; } return A.popover(p, left.map(x => ({ label: x.name, two: x.description ? String(x.description).slice(0, 60) : '', run: () => { s.skills.push(x.name); redraw(); } })).map(x => ({ ...x, label: nameCase(x.label) })), { alignLeft: true, search: left.length > 8 ? 'Find a skill' : false }); }
    if (k === 'uses') return choose(p, [['', 'None'], ...ch.jobs.map(x => [x.id, stripB(x.name)])], s.uses, v => { s.uses = v; });
    if (k === 'tools') return A.popover(p, [{ label: 'All the agent has', on: !s.tools.length, run: () => { s.tools = []; redraw(); } }, '-', ...ch.toolsets.map(x => ({ label: x.label || x.name, on: s.tools.includes(x.name), run: () => { s.tools = s.tools.includes(x.name) ? s.tools.filter(t => t !== x.name) : [...s.tools, x.name]; redraw(); } }))], { role: 'listbox', alignLeft: true, checks: true });
    if (k === 'folder') return choose(p, folders.map(f => [f, f === 'General' ? 'Not in a folder' : f]), s.folder, v => { s.folder = v; });
  });
  async function save(b) {
    keep(); s.err = ''; s.whenErr = '';
    if (!s.name.trim()) { s.err = 'Give it a name'; draw(); el.querySelector('#sf-name')?.focus(); return; }
    if (!s.prompt.trim() && !s.script.trim()) { s.err = 'Say what it should do, or give a script to run'; draw(); el.querySelector('#sf-prompt')?.focus(); return; }
    const schedule = toCron(s.when);
    if (!schedule) { s.whenErr = s.when.kind === 'once' ? 'Pick the day' : 'Say when, for example: every Friday at 16:00'; draw(); return; }
    const [provider, model] = s.model ? s.model.split('|') : [null, null];
    const body = { name: s.name.trim(), prompt: s.prompt, schedule, deliver: s.deliver, skills: s.skills, model: model || null, provider: provider || null,
      context_from: [...(s.self ? ['self'] : []), ...(s.uses ? [s.uses] : [])], enabled_toolsets: s.tools.length ? s.tools : null, script: s.script.trim() || null, base_url: s.base.trim() || null };
    // where it sends goes along only when it was changed: a channel this page could not read is then never overwritten with "this app"
    if (editing && s.deliver === (j.deliver || 'local')) delete body.deliver;
    let res;
    try {
      b.disabled = true;
      res = editing ? await A.h(`/cron/jobs/${encodeURIComponent(j.id)}`, s.agent, { method: 'PUT', body: { updates: body } }) : await A.h('/cron/jobs', s.agent, { body });
    } catch (e) {
      b.disabled = false;
      const m = String(e.message || '');
      if (s.when.kind === 'custom' && /schedul|cron|parse|time/i.test(m)) s.whenErr = `aqeelOS cannot read this. Try: every Friday at 16:00.`; else s.err = m || 'It did not save';
      draw(); return;
    }
    const id = editing ? j.id : res?.id || res?.job?.id;
    const want = s.folder, was = j ? folderOf(j, info) : 'General';
    if (id && want !== was) await A.ui('/schedules/meta', { method: 'PUT', body: { profile: s.agent, id, folder: want } }).catch(() => {});
    if (!editing) keepDraft(A, '');
    A.toast(editing ? 'Saved' : `${s.name.trim()} is made. The first run is soon.`);
    A.go(id ? A.href('automations', 'schedules', s.agent, id) : A.href('automations', 'schedules'));
  }
}

// ---------- run rules ----------
const PAUSE = '.tools/PAUSE_POSTS'; // the pause file offered when none is set, a path inside the agent's folder (posting-limits.mjs)
const KIND = { comment: 'Comments', dm: 'Messages to people', thread: 'Own posts', reply: 'Answers in chats' };
const FIELD = { perHour: 'hourly limit', perDay: 'daily limit', quietPerHour: 'night limit', checkUrl: 'page to check', stopFile: 'pause file' };
// what was typed and is not on the server yet, one name per field: "daily limit", "daily limit for comments"
export function unsaved(now, was) {
  const l = ['perHour', 'perDay', 'quietPerHour', 'checkUrl', 'stopFile'].filter(k => String(now[k] ?? '') !== String(was[k] ?? '')).map(k => FIELD[k]);
  for (const [kind, x] of Object.entries(now.subjects || {})) {
    const w = was.subjects?.[kind], k3 = ['perHour', 'perDay', 'quietPerHour'].filter(k => !w || String(x[k] ?? '') !== String(w[k] ?? ''));
    if (!w) l.push(`limits for ${KIND[kind].toLowerCase()}`); else l.push(...k3.map(k => `${FIELD[k]} for ${KIND[kind].toLowerCase()}`));
  }
  return l;
}
// Run rules (board "Run rules", 23 Dec 2026): posting is one card with a real Pause Posting button, switches and the alert save at once,
// typed numbers wait for one bar with Discard and Save Rules, and the pause file with its two commands is under Advanced.
async function rules(A, r, el) {
  A.crumb('Run rules'); A.bar('');
  if (!A.isAdmin()) { el.innerHTML = `<div class="card">${empty('Only admins set run rules', 'Ask an admin if an agent posts too much or too little', 'lock')}</div>`; return; }
  let agent = A.agents.includes('default') ? 'default' : A.agents[0];
  let v, s, targets = [], open = false, bar = null;
  // the server's rules, ready to edit. No pause file yet: the usual name is offered, and pausing or saving puts it in use
  const copyOf = x => { const s = { serial: !!x.serial, rules: JSON.parse(JSON.stringify(x.rules || {})) }; s.rules.subjects ||= {}; if (!s.rules.stopFile) s.rules.stopFile = PAUSE; return s; };
  const load = async () => {
    el.innerHTML = skHead() + `<div class="au-grid"><div class="card">${Array.from({ length: 5 }, () => `<div class="au-sk-row">${sk(18)}${sk(50)}</div>`).join('')}</div><div class="card">${Array.from({ length: 4 }, () => `<div class="au-sk-row">${sk(60)}</div>`).join('')}</div></div>`;
    try { [v, targets] = await Promise.all([A.ui('/run-rules', { q: { agent } }), A.h('/cron/delivery-targets', agent).then(x => arr(x, 'targets')).catch(() => [])]); } catch (e) { if (r.alive()) el.innerHTML = failBox('the run rules', e); return; }
    if (!r.alive()) return;
    s = copyOf(v); draw();
  };
  const num = (k, kind, val) => `<input class="input" type="number" min="0" max="999" inputmode="numeric" data-n="${k}" data-kind="${kind}" value="${esc(val ?? '')}" aria-label="${esc((KIND[kind] || 'Every post') + ', ' + { perHour: 'per hour', perDay: 'per day', quietPerHour: 'at night per hour' }[k])}">`;
  // the two commands that do by hand what the button does, each with a copy button
  const cmds = R => R.stopFile ? `<div><span class="au-cmd-l">To pause every post, in ${esc(A.agentName(agent))}'s folder</span>${copyLine('touch ' + R.stopFile)}</div><div><span class="au-cmd-l">To go on again</span>${copyLine('rm ' + R.stopFile)}</div>` : '<span class="au-cmd-l">Give the file a name to see the commands</span>';
  const draw = () => {
    const R = s.rules, on = !!v.rules?.on, today = (v.recent || []).filter(x => new Date(x.at).toDateString() === new Date().toDateString()), held = today.filter(x => x.over);
    const kinds = ['', ...Object.keys(KIND).filter(k => R.subjects[k])];
    const night = `Night is ${String(R.quietFrom ?? 1).padStart(2, '0')}:00 to ${String(R.quietTo ?? 5).padStart(2, '0')}:00.`;
    const nm = A.agentName(agent), n = v.unrecorded || 0;
    // the headline says what is true now: paused first, then whether posting checks hold posts to the numbers the table shows
    el.innerHTML = `${head(esc(v.stopped ? `${nm}'s posting is paused` : on ? `${nm}'s posting limits` : 'Posting checks are off'),
      esc(v.stopped && today.length ? `Today ${plural(today.length, 'post')} went out${held.length ? ` and ${held.length} ${held.length === 1 ? 'was' : 'were'} held` : ''}` : v.stopped ? '' : on ? `${words(today.length)} ${today.length === 1 ? 'post' : 'posts'} went out today${held.length ? `, and ${held.length} ${held.length === 1 ? 'was' : 'were'} held` : ''}` : `${nm} still has its limits`),
      `These rules apply to every schedule ${nm} runs and every post it sends on its own. Only admins can change them.`)}
    ${v.stopped ? needCard([{ tone: 'cau', title: 'Nothing goes out until you start posting again', text: on ? `It covers every schedule ${nm} runs and every post it sends on its own` : 'The check against the limits is off, so only scripts that look at the pause file wait. Turn the check on to hold every post.', acts: btn('Start Posting Again', { kind: 'dark', act: 'go-on' }) }]) : ''}
    <div class="au-ph-tools au-tools">${showing(A, agent, 'agent')}</div>
    ${v.status && !v.status.allow && !v.stopped && on ? `<div class="au-banner">${icon('warn')}<span>${esc(alone(v.status.reason || v.status.why || 'The limit is reached. The next post waits.'))}</span></div>` : ''}
    <div class="au-grid">
      <div class="au-col">
        <div class="card"><div class="card-head"><h3>Posting</h3>${v.stopped ? tag('Paused', 'cau') : tag('On', 'pos')}</div>
          ${v.stopped ? '' : `<div class="au-row"><span class="two"><span>${esc(nm)} may post on its own</span><small>${on ? 'Pausing stops every post at once, until you start it again' : 'Pausing stops the scripts that look at the pause file. With the check below on, it stops every post.'}</small></span>${btn('Pause Posting', { act: 'pause', cls: 'btn-sm' })}</div>`}
          <div class="au-row">${swRow('Check every post against the limits', `A post over a limit waits for the next hour${on ? '' : '. Turn this on to hold posts to the limits below.'}`, on, 'data-x="on"')}</div>
          <div class="au-row">${swRow('Run one schedule at a time', 'The next waits until the one running ends', s.serial, 'data-x="serial"')}</div></div>
        <div class="card"><div class="card-head"><h3>Limits by hour, day, night and kind</h3></div>
          <div class="tbl-wrap"><table class="tbl au-rule-tbl"><thead><tr><th>Kind</th><th class="num">Per hour</th><th class="num">Per day</th><th class="num">At night</th></tr></thead><tbody>
            ${kinds.map(k => { const x = k ? R.subjects[k] : R; return `<tr><td>${esc(k ? KIND[k] : kinds.length > 1 ? 'Everything else' : 'Every post')}</td><td class="num">${num('perHour', k, x.perHour ?? R.perHour)}</td><td class="num">${num('perDay', k, x.perDay ?? R.perDay)}</td><td class="num">${num('quietPerHour', k, x.quietPerHour ?? R.quietPerHour)}</td></tr>`; }).join('')}
          </tbody></table></div>
          <div class="card-foot"><span class="card-note">${esc(night)} A post over a limit waits for the next hour.</span>${Object.keys(KIND).some(k => !R.subjects[k]) ? `<button class="btn btn-ghost btn-sm" type="button" data-act="kind">${icon('plus')}<span>Add a Kind</span></button>` : ''}</div></div>
        ${fold('Advanced', 'The pause file, and the 2 commands that do the same by hand', `<div class="card-body au-form"><label class="field"><span>Pause file</span><input class="input" data-r="stopFile" value="${esc(R.stopFile || '')}" placeholder="${esc(PAUSE)}" autocomplete="off"><small class="card-note">While this file exists on the box, nothing posts. The button above makes it and removes it.${v.rules?.stopFile ? '' : ' aqeelOS looks for it after your first pause or save.'}</small></label><div id="rr-cmds" class="au-form">${cmds(R)}</div></div>`, { id: 'rr-adv', open })}
      </div>
      <div class="au-col">
        <div class="card"><div class="card-head"><h3>Recent posts</h3>${today.length ? `<span class="card-note">${today.length} today</span>` : ''}</div>
          ${(v.recent || []).length ? `<div>${v.recent.slice(0, 6).map(x => `<div class="au-row"><span class="two"><span>${esc(alone((KIND[x.kind] || 'Post').replace(/s$/, '')))}</span><small>${esc(String(x.text || x.post || '').slice(0, 60))} ${esc(clock(x.at))}</small></span>${x.status === 'missing' ? tag('Missing', 'neg') : x.over ? tag('Held', 'cau') : x.rechecked || x.status === 'ok' ? tag('Checked', 'pos') : tag('Sent', 'grey')}</div>`).join('')}</div>` : `<div class="card-body"><p class="au-txt muted">${on ? 'Posts are counted from now on' : 'Posts are counted once posting checks are on'}</p></div>`}
          ${n ? `<div class="card-foot"><span class="card-note">${words(n)} ${n === 1 ? 'run' : 'runs'} posted without saying what. ${n === 1 ? 'It counts' : 'They count'} against the limits.</span></div>` : ''}</div>
        <div class="card"><div class="card-head"><h3>After a post</h3></div><div class="card-body au-form">
          <label class="field"><span>Page to check after posting</span><input class="input" data-r="checkUrl" value="${esc(R.checkUrl || '')}" placeholder="https://threads.net/@yourpage" inputmode="url" autocomplete="off"></label>
          <label class="field"><span data-alert-l>Tell someone when a post is missing</span><button class="input au-pick" type="button" data-act="alert" aria-haspopup="listbox"><span>${esc(alertName(R.alert))}</span>${icon('down')}</button></label></div></div>
      </div>
    </div>`;
    bar = saveBar(el, { yes: 'Save Rules', save: saveTyped, discard: () => { const a = s.rules.alert; s = copyOf(v); s.rules.alert = a; draw(); } });
    mark();
  };
  const alertName = a => !a ? 'Nobody' : targets.find(t => t.id === a)?.name || whereTo(a, null, A).filter(Boolean).join(' ');
  const mark = () => { const l = unsaved(s.rules, copyOf(v).rules); bar.set(l.length > 0, l.length === 1 ? `The ${l[0]} ${/^limits/.test(l[0]) ? 'are' : 'is'} not saved yet` : 'Your changes are not saved yet'); };
  // every answer of the server is the new truth; what is typed and not saved stays in its field
  const took = (nv, keep) => { const typed = keep ? s.rules : null; v = nv; s = copyOf(v); if (typed) for (const k of ['perHour', 'perDay', 'quietPerHour', 'checkUrl', 'stopFile', 'subjects']) s.rules[k] = typed[k]; draw(); };
  async function saveTyped(b) {
    const { perHour, perDay, quietPerHour, checkUrl, stopFile, subjects } = s.rules;
    const nv = await A.act(b, () => A.ui('/run-rules', { method: 'PUT', body: { agent, rules: { perHour, perDay, quietPerHour, checkUrl, stopFile, subjects } } }), 'Rules saved');
    if (nv && r.alive()) took(nv); return nv;
  }
  const now = (body, b) => A.act(b, () => A.ui('/run-rules', { method: 'PUT', body: { agent, ...body } }));
  V.on(el, 'click', async e => {
    const sum = e.target.closest('#rr-adv > summary'); if (sum) { open = !sum.parentElement.open; return; } // stays open when the page draws itself again
    const sw = e.target.closest('.sw[data-x]');
    if (sw) { // a switch saves at once and says so; it goes back when the save fails
      const k = sw.dataset.x, to = sw.getAttribute('aria-checked') !== 'true'; sw.setAttribute('aria-checked', to);
      const nv = await now(k === 'serial' ? { serial: to } : { rules: { on: to, ...(v.rules?.stopFile ? {} : { stopFile: PAUSE }) } }, sw); if (!r.alive()) return;
      if (!nv) { sw.setAttribute('aria-checked', !to); return; }
      took(nv, true); const again = el.querySelector(`.sw[data-x="${k}"]`); saidSaved(again); again.focus({ preventScroll: true }); return;
    }
    const a = e.target.closest('[data-act]'), act = a?.dataset.act;
    if (act === 'pause' || act === 'go-on') {
      const nv = await A.act(a, () => A.ui('/run-rules/pause', { body: { agent, on: act === 'pause' } }), act === 'pause' ? `${A.agentName(agent)}'s posting is paused` : `${A.agentName(agent)} may post again`);
      if (nv && r.alive()) { took(nv, true); el.querySelector(act === 'pause' ? '[data-act="go-on"]' : '[data-act="pause"]')?.focus({ preventScroll: true }); } return;
    }
    if (act === 'alert') { // alerts go to a Telegram chat (posting-limits.mjs), so only those are offered
      const cur = s.rules.alert || '', l = targets.filter(t => /^telegram:-?\d+(:\d+)?$/.test(t.id)), items = [['', 'Nobody'], ...l.map(t => [t.id, t.name]), ...(cur && !l.some(t => t.id === cur) ? [[cur, alertName(cur)]] : [])];
      A.popover(a, items.map(([id, name]) => ({ label: name, on: cur === id, run: async () => { if (id === cur) return; const nv = await now({ rules: { alert: id } }, a); if (nv && r.alive()) { took(nv, true); saidSaved(el.querySelector('[data-alert-l]'), true); } } })), { role: 'listbox', alignLeft: true }); return;
    }
    if (act === 'kind') { A.popover(a, Object.keys(KIND).filter(k => !s.rules.subjects[k]).map(k => ({ label: KIND[k], run: () => { s.rules.subjects[k] = { perHour: s.rules.perHour, perDay: s.rules.perDay, quietPerHour: s.rules.quietPerHour }; draw(); } })), { alignLeft: true }); return; }
    if (act === 'agent') showMenu(A, a, { cur: agent, all: false, fn: x => { agent = x; load(); } });
  });
  wireCopy(A, el, V.sig);
  V.on(el, 'input', e => {
    const i = e.target;
    if (i.dataset.r) s.rules[i.dataset.r] = i.value.trim();
    if (i.dataset.r === 'stopFile') el.querySelector('#rr-cmds').innerHTML = cmds(s.rules);
    if (i.dataset.n) { const n = i.value === '' ? undefined : Math.max(0, parseInt(i.value, 10) || 0); if (i.dataset.kind) s.rules.subjects[i.dataset.kind][i.dataset.n] = n; else s.rules[i.dataset.n] = n; }
    mark();
  });
  await load();
}
