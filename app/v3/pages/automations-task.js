// One task (board "Apps9 aqeelOS Automations Task", 21 Dec 2026), #/automations/kanban/<id>: move it, what went wrong,
// its details, links, results and files, comments; on the right its runs, history and a new task that waits for it.
// Previous and next walk the tasks of the same column. Data: /hapi/plugins/kanban/tasks/<id> ({task, comments, runs,
// events, links}), PATCH {status|priority|assignee}, /tasks/<id>/comments {body, author}, /tasks/<id>/reassign
// {profile}, DELETE; /board for previous and next; /attachments/<aid> for files.
// The new version (23 Dec 2026): what blocks it stands on top with its three buttons; the work on the left, its details and runs on the right; a
// task after this one is folded at the end. On a phone the work comes first and the details after it.
import { icon } from '../icons.js';
import { esc, dm, clock, t as tms, bytes, alone } from '../fmt.js';
import { tag, btn, toggle, empty, sk, skHead, failBox, fold, head } from '../ui.js';
import { arr, dot } from './lib.js';
import { kvCard, barBtns, visit, signInFor, readLogins } from './automations-ui.js';
import { needCard, fixBtn, causeOf } from './needs.js';
import { KB, COL, PRIOS, prio, taskForm, taskFoot, wireTaskForm, boardSlug } from './automations-kb.js';

const V = visit(); // this page's listeners on el and document, dropped on leaving

const MOVE = ['todo', 'ready', 'running', 'blocked', 'review', 'done'];
const OUT = { completed: ['Finished', 'pos'], done: ['Finished', 'pos'], ok: ['Finished', 'pos'], partial: ['Finished part', 'pos'], blocked: ['Blocked', 'neg'], failed: ['Failed', 'neg'], error: ['Failed', 'neg'], stopped: ['Stopped', 'grey'], crashed: ['Stopped', 'grey'], timed_out: ['Ran out of time', 'cau'], running: ['Running', 'blue'] };
// a run shows the time it ended, when its outcome (Blocked, Finished) was known, so it matches the agent's comment from
// then (21 Dec audit round 3: a Blocked comment at 04:37 beside a Blocked run at 06:21)
const when = v => { const d = tms(v); if (!isFinite(d)) return ''; const k = new Date(d).toDateString() === new Date().toDateString() ? 'Today' : new Date(d + 864e5).toDateString() === new Date().toDateString() ? 'Yesterday' : dm(d); return k + ' ' + clock(d); };

export async function render(A, r, el, id) {
  const stop = V.start();
  A.crumb(id);
  A.bar(barBtns(A, [...(A.phone() ? [] : [{ label: 'Previous task', icon: 'left', act: 'prev', iconOnly: true }, { label: 'Next task', icon: 'right', act: 'next', iconOnly: true }]), { label: 'More', icon: 'more', act: 'more', iconOnly: true }]));
  el.innerHTML = skHead() + `<div class="au-grid"><div class="au-col"><div class="card"><div class="card-body">${sk(60, 32)}</div></div><div class="card">${Array.from({ length: 5 }, () => `<div class="au-sk-row">${sk(18)}${sk(50)}</div>`).join('')}</div></div><div class="card"><div class="card-body">${sk(70)}${sk(50)}</div></div></div>`;
  let j, board;
  try { [j, board] = await Promise.all([KB(A, `/tasks/${encodeURIComponent(id)}`), KB(A, '/board').catch(() => null)]); }
  catch (e) {
    if (!r.alive()) return;
    if (e.status === 404) { A.bar(''); el.innerHTML = `<div class="card">${empty(`${id} is not on this board`, 'Someone deleted it, or it is on another board', 'archive', '', `<a class="btn" href="${A.href('automations', 'kanban')}">Open the Task Board</a>`)}</div>`; return; }
    el.innerHTML = failBox('this task', e); return;
  }
  if (!r.alive()) return;
  const t = j.task || j, comments = arr(j, 'comments'), runs = arr(j, 'runs'), events = arr(j, 'events');
  const all = arr(board, 'columns').flatMap(c => c.tasks || []);
  const sib = all.filter(x => x.status === t.status), i = sib.findIndex(x => x.id === t.id);
  const may = A.mayEdit(t.assignee || 'default');
  const ag = t.assignee ? A.agentName(t.assignee) : 'Nobody yet';
  const secs = t.age?.started_age_seconds != null ? t.age.started_age_seconds : t.created_at ? Date.now() / 1000 - tms(t.created_at) / 1000 : null;
  const age = secs == null ? '' : secs < 3600 ? `${Math.max(1, Math.round(secs / 60))} minutes` : secs < 86400 ? `${Math.round(secs / 3600)} hours` : `${Math.round(secs / 86400)} days`;
  const parents = arr(j.links || {}, 'parents').map(x => (typeof x === 'string' ? x : x.id || x.parent_id)).filter(Boolean);
  const h = `${t.id}: ${alone(t.title)}`;
  const blocked = t.status === 'blocked';
  // the line under the title is the first sentence; what to do about it waits behind the i
  const p = blocked ? `${t.assignee ? ag : 'The agent'} stopped and cannot go on without you. ${may ? 'Fix what it needs, or give the task to someone who can.' : 'Someone who may change this agent can fix it.'}`
    : alone([t.assignee ? `${ag} has had it for ${age || 'a moment'}.` : 'No agent has it yet. Whoever is free takes it from Ready.', t.status === 'review' ? 'It finished and waits for your yes: move it to Done, or back to Ready with a comment.' : ''].filter(Boolean).join(' ')), p1 = t.status === 'review' ? 'It finished and waits for your yes' : alone((/^.*?[.!?](?=\s|$)/.exec(p) || [p])[0]);
  // the reason in its own words, the first sentence as the title. A sign-in that expired gets the button to that login, every other reason only the two
  const why = String(t.block_reason || '').trim(), cut = /^(.+?[.!?])\s+(\S[\s\S]*)$/.exec(why), signin = causeOf(why) === 'signin';
  let fix = blocked && may && signin ? signInFor(A, why) : null;
  const needRow = () => needCard([{ tone: 'cau', icon: signin ? 'key' : 'warn', title: alone((cut ? cut[1] : why) || `${t.assignee ? ag : 'The agent'} stopped and asked for help`).replace(/^./, c => c.toUpperCase()),
    text: alone([cut ? dot(cut[2]) : why ? '' : 'Read its last comment.', !may ? '' : fix ? 'Sign in again, then retry the task.' : cut || !why ? '' : 'Fix it, then retry the task.'].filter(Boolean).join(' ')),
    acts: may ? `<button class="btn" type="button" data-act="give" aria-haspopup="listbox"><span>Give It to Someone Else</span></button>${btn('Retry Now', { act: 'retry' })}${fix ? fixBtn(fix, true) : ''}` : '' }]);
  const files = arr(t, 'attachments');
  const links = (String(t.body || '') + ' ' + String(t.result || '')).match(/https?:\/\/[^\s)]+/g) || [];
  // each card on its own, so the phone can put them in its own order
  const C = {
    move: `${may ? `<div class="card"><div class="card-body au-move"><span class="au-txt">Move it to</span><div class="seg" role="tablist" aria-label="Move it to" data-seg="move">${MOVE.map(s => `<button type="button" role="tab" data-v="${s}" aria-selected="${t.status === s}"${s === 'running' ? ' disabled title="An agent starts it"' : ''}>${COL[s]}</button>`).join('')}</div></div></div>` : ''}`,
    todo: `${t.body ? `<div class="card"><div class="card-head"><h3>What to do</h3></div><div class="card-body"><p class="au-txt au-wrap">${esc(t.body)}</p></div></div>` : ''}`,
    res: `<div class="card"><div class="card-head"><h3>Links, results and files</h3></div><div class="card-body au-form">
      ${links.length ? `<div class="au-acts">${links.slice(0, 6).map(u => `<a class="btn btn-sm" href="${esc(u)}" target="_blank" rel="noopener">${icon('link')}<span>${esc(u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 32))}</span></a>`).join('')}</div>` : ''}
      <p class="au-txt${t.result || t.latest_summary ? '' : ' muted'}">${esc(t.result || t.latest_summary ? 'Results: ' + alone(t.result || t.latest_summary) : 'No result yet. It shows here when the agent writes one.')}</p>
      ${files.length ? `<div class="au-files">${files.map(f => `<a class="au-file" href="/hapi/plugins/kanban/attachments/${encodeURIComponent(f.id)}?profile=default${boardSlug() ? '&board=' + encodeURIComponent(boardSlug()) : ''}" target="_blank" rel="noopener"><span class="icbox">${icon('doc')}</span><span class="two"><span>${esc(f.name || f.filename || 'File')}</span><small>${esc(f.size ? bytes(f.size) : '')}</small></span></a>`).join('')}</div>` : ''}</div></div>`,
    com: `<div class="card"><div class="card-head"><h3>Comments</h3>${comments.length ? `<span class="card-note">${comments.length}</span>` : ''}</div>
      ${comments.map(c => `<div class="au-cmt">${A.ids?.[c.author] ? A.av(c.author, 24) : `<span class="av" style="--sz:24px">${esc(String(c.author || '?').slice(0, 2).toUpperCase())}</span>`}<span class="two"><span><b class="au-cmt-a">${esc(A.ids?.[c.author] ? A.agentName(c.author) : c.author || 'Someone')}</b> <small>${esc(when(c.created_at))}</small></span><span>${esc(c.body)}</span></span></div>`).join('')}
      <form class="au-cmt-in" id="tk-c"><input class="input" name="c" placeholder="${esc(t.assignee ? `Write a comment for ${ag}` : 'Write a comment')}" autocomplete="off" aria-label="Comment"><button class="btn" type="submit">Send</button></form></div>`,
    det: `<div class="card"><div class="card-head"><h3>Details</h3></div>${kvCard([
      ['Agent', esc(t.assignee ? ag + (A.agentTitle(t.assignee) ? ', ' + A.agentTitle(t.assignee) : '') : 'Nobody yet'), may ? `<button class="btn btn-ghost btn-sm" type="button" data-act="give">Change${icon('down')}</button>` : ''],
      t.model ? ['Model', esc(t.model)] : null,
      ['Priority', esc(`${prio(t.priority)}${t.severity ? ', ' + String(t.severity).toLowerCase() + ' severity' : ''}. P1 goes first.`), may ? `<button class="btn btn-ghost btn-sm" type="button" data-act="prio">Change${icon('down')}</button>` : ''],
      ['Waits for', parents.length ? parents.map(x => `<a class="lnk" href="${A.href('automations', 'kanban', x)}">${esc(x)}</a>`).join(', ') : '<span class="muted">No other task</span>'],
      t.workspace || t.workdir ? ['Where it works', esc(t.workspace || t.workdir)] : null,
      t.tenant ? ['Group', esc(t.tenant)] : null,
      (t.skills || []).length ? ['Skills', esc(t.skills.join(', '))] : null,
      ['Keep going', `<div class="au-sw"><span class="two"><span>Keep going until it is done</span><small>It picks the task up again after each restart</small></span>${toggle(!!t.goal_mode, `data-goal${may ? '' : ' disabled'}`, 'Keep going until it is done')}</div>`],
      ['Made', esc(t.created_at ? when(t.created_at) : '')]])}</div>`,
    runs: `<div class="card"><div class="card-head"><h3>Runs</h3></div>${runs.length ? runs.slice(0, 6).map(x => { const o = OUT[String(x.outcome || x.status || '').toLowerCase()] || [x.outcome || x.status || 'Ended', 'grey']; return `<div class="au-row"><span class="two"><span>${esc(when(x.ended_at || x.started_at))}</span>${x.profile || x.assignee ? `<small>${esc(A.agentName(x.profile || x.assignee))}</small>` : ''}</span>${tag(String(o[0]).replace(/^./, c => c.toUpperCase()), o[1])}</div>`; }).join('') : '<div class="card-body"><p class="au-txt muted">No agent has run it yet</p></div>'}</div>`,
    hist: `${events.length ? `<div class="card"><div class="card-head"><h3>History</h3></div><div class="card-body au-hist">${events.slice(0, 8).map(x => `<p>${esc(`${when(x.at || x.created_at)}, ${x.actor ? (A.ids?.[x.actor] ? A.agentName(x.actor) : x.actor) + ' ' : ''}${x.kind === 'created' ? 'made it' : x.kind === 'status' && x.to ? 'moved it to ' + (COL[x.to] || x.to) : String(x.kind || 'changed it').replace(/_/g, ' ')}`)}</p>`).join('')}</div></div>` : ''}`,
    last: !blocked && why ? `<div class="card"><div class="card-head"><h3>What stopped it last time</h3></div><div class="card-body"><p class="au-txt">${esc(alone(why))}</p></div></div>` : '',
    next: may ? fold('Add a task after this one', `It waits until ${esc(t.id)} is done`, `<div class="card-body">${taskForm(A, all, { assignee: t.assignee, parent: t.id }, taskFoot(!fix))}</div>`, { id: 'tk-next' }) : '',
  };
  const put = l => l.map(k => C[k]).join('');
  el.innerHTML = `${head(esc(h), esc(p1), p === p1 ? '' : p)}<div id="tk-need">${blocked ? needRow() : ''}</div>
  ${A.phone() ? `<div class="au-col au-tk">${put(['todo', 'res', 'com', 'move', 'last', 'det', 'runs', 'hist', 'next'])}</div>` : `<div class="au-grid au-tk"><div class="au-col">${put(['move', 'last', 'todo', 'res', 'com'])}</div><div class="au-col">${put(['det', 'runs', 'hist', 'next'])}</div></div>`}`;
  // which login it is: read after the page stands, and only when a sign-in stopped the task
  if (fix && !/accounts/.test(fix.href)) readLogins(A).then(l => { if (!l.length || !r.alive()) return; fix = signInFor(A, why, l); el.querySelector('#tk-need').innerHTML = needRow(); });
  const reload = () => render(A, r, el, id);
  const patch = (body, msg) => A.act(null, () => KB(A, `/tasks/${encodeURIComponent(t.id)}`, { method: 'PATCH', body }), msg).then(v => { if (v !== undefined) reload(); });
  const give = b => A.popover(b, [{ label: 'Nobody yet', run: () => patch({ assignee: null }, 'Taken from its agent') }, '-', ...A.agents.filter(a => a !== t.assignee).map(a => ({ label: A.agentName(a), av: A.av(a, 18), run: () => A.act(null, () => KB(A, `/tasks/${encodeURIComponent(t.id)}/reassign`, { body: { profile: a, reclaim_first: t.status === 'running' || t.status === 'blocked' } }), `Given to ${A.agentName(a)}`).then(v => v !== undefined && reload()) }))]);
  wireTaskForm(A, el, all, { assignee: t.assignee, parent: t.id }, { onCancel: () => el.querySelectorAll('[data-kform] .input').forEach(x => { x.value = ''; }) || el.querySelector('#tk-next').removeAttribute('open'), done: x => x?.id && A.go(A.href('automations', 'kanban', x.id)) });
  V.on(el, 'click', e => {
    const s = e.target.closest('[data-seg="move"] [data-v]'); if (s && s.dataset.v !== t.status) { patch({ status: s.dataset.v }, `Moved to ${COL[s.dataset.v]}`); return; }
    const a = e.target.closest('[data-act]')?.dataset.act, b = e.target.closest('button');
    if (a === 'retry') patch({ status: 'ready' }, 'Back in Ready. The next free agent takes it.');
    if (a === 'give') give(b);
    if (a === 'prio') A.popover(b, PRIOS.map(([v, l]) => ({ label: l, on: +t.priority === v, run: () => patch({ priority: v }, `Priority set to ${prio(v)}`) })), { role: 'listbox' });
    const g = e.target.closest('.sw[data-goal]'); if (g && !g.disabled) { const on = g.getAttribute('aria-checked') !== 'true'; g.setAttribute('aria-checked', on); patch({ goal_mode: on }, on ? 'It keeps going until it is done' : 'It stops after one run'); }
  });
  el.querySelector('#tk-c').addEventListener('submit', async e => {
    e.preventDefault(); const inp = e.target.c, v = inp.value.trim(); if (!v) return;
    if (await A.act(e.target.querySelector('[type="submit"]'), () => KB(A, `/tasks/${encodeURIComponent(t.id)}/comments`, { body: { body: v, author: A.me?.name || A.me?.username || 'Someone' } }), 'Comment sent') !== undefined) reload();
  });
  const go = d => { const x = sib[(i + d + sib.length) % sib.length]; if (x && x.id !== t.id) A.go(A.href('automations', 'kanban', x.id)); };
  const barEl = document.querySelector('#bar-extra');
  const pv = barEl.querySelector('[data-act="prev"]'), nx = barEl.querySelector('[data-act="next"]');
  if (pv && nx) { if (sib.length < 2) { pv.disabled = true; nx.disabled = true; } pv.addEventListener('click', () => go(-1)); nx.addEventListener('click', () => go(1)); }
  barEl.querySelector('[data-act="more"]').addEventListener('click', e => A.popover(e.currentTarget, [
    { label: 'Open the task board', icon: 'left', href: A.href('automations', 'kanban') }, ...(A.phone() && sib.length > 1 ? [{ label: 'Previous task', icon: 'left', run: () => go(-1) }, { label: 'Next task', icon: 'right', run: () => go(1) }] : []),
    ...(may ? [{ label: 'Give to another agent', icon: 'users', run: () => give(e.currentTarget) }, { label: 'Archive', icon: 'archive', run: () => patch({ status: 'archived' }, 'Archived') }, '-',
      { label: 'Delete', icon: 'trash', danger: true, run: async () => { if (await A.confirm({ title: `Delete ${t.id}?`, body: 'Its comments, runs and files go with it' }) && await A.act(null, () => KB(A, `/tasks/${encodeURIComponent(t.id)}`, { method: 'DELETE' }), `${t.id} deleted`) !== undefined) A.go(A.href('automations', 'kanban')); } }] : [])]));
  return stop;
}
