// One task (board "Apps9 aqeelOS Automations Task", 21 Dec 2026), #/automations/kanban/<id>: move it, what went wrong,
// its details, links, results and files, comments; on the right its runs, history and a new task that waits for it.
// Previous and next walk the tasks of the same column. Data: /hapi/plugins/kanban/tasks/<id> ({task, comments, runs,
// events, links}), PATCH {status|priority|assignee}, /tasks/<id>/comments {body, author}, /tasks/<id>/reassign
// {profile}, DELETE; /board for previous and next; /attachments/<aid> for files.
import { icon } from '../icons.js';
import { esc, dm, clock, t as tms, bytes } from '../fmt.js';
import { tag, btn, toggle, empty, sk, skHead, failBox } from '../ui.js';
import { arr, dot } from './lib.js';
import { kvCard, barBtns, visit } from './automations-ui.js';
import { KB, COL, PRIOS, prio, taskForm, wireTaskForm, boardSlug } from './automations-kb.js';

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
    if (e.status === 404) { A.bar(''); el.innerHTML = `<div class="card">${empty(`${id} is not on this board.`, 'Someone deleted it, or it is on another board.', 'archive', '', `<a class="btn" href="${A.href('automations', 'kanban')}">Open the Task Board</a>`)}</div>`; return; }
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
  const h = `${t.id}: ${dot(t.title)}`;
  const p = [t.assignee ? t.status === 'blocked' ? `${ag} stopped and cannot go on without you.` : `${ag} has had it for ${age || 'a moment'}.` : 'No agent has it yet. Whoever is free takes it from Ready.', t.result || t.latest_summary ? dot(t.result || t.latest_summary) : '', t.status === 'blocked' ? 'Fix what it needs or give the task to someone who can.' : t.status === 'review' ? 'It finished and waits for your yes: move it to Done, or back to Ready with a comment.' : ''].filter(Boolean).join(' ');
  // the three buttons under "What went wrong." are all bordered, never bordered and borderless in one row (21 Dec audit round 2)
  // a task blocked on a sign-in ("The Shopify login for Dagadu expired") gets the board's Sign In to Shopify button, to Connections
  const signIn = t.status === 'blocked' ? (/\b([A-Z][\w]+) (?:login|log-in|session|sign-in|account)\b/.exec(t.block_reason || '') || [])[1] || '' : '';
  const files = arr(t, 'attachments');
  const links = (String(t.body || '') + ' ' + String(t.result || '')).match(/https?:\/\/[^\s)]+/g) || [];
  el.innerHTML = `<div class="head"><h2>${esc(h)}</h2><p>${esc(p)}</p></div>
  <div class="au-grid"><div class="au-col">
    ${may ? `<div class="card"><div class="card-body au-move"><span class="au-txt">Move it to.</span><div class="seg" role="tablist" aria-label="Move it to" data-seg="move">${MOVE.map(s => `<button type="button" role="tab" data-v="${s}" aria-selected="${t.status === s}"${s === 'running' ? ' disabled title="An agent starts it"' : ''}>${COL[s]}</button>`).join('')}</div></div></div>` : ''}
    ${t.status === 'blocked' || t.block_reason ? `<div class="card"><div class="card-head"><h3>What went wrong.</h3>${tag('Blocked', 'neg')}</div><div class="card-body"><p class="au-txt">${esc(dot(t.block_reason || 'The agent stopped and asked for help. Read its last comment.'))}</p>${may ? `<div class="au-acts" style="margin-top:12px">${signIn ? btn(`Sign In to ${esc(signIn)}`, { cls: 'btn-sm', href: A.href('abilities', 'logins') }) : ''}${btn('Retry Now', { cls: 'btn-sm', act: 'retry' })}<button class="btn btn-sm" type="button" data-act="give">Give It to Someone Else${icon('down')}</button></div>` : ''}</div></div>` : ''}
    <div class="card"><div class="card-head"><h3>Details.</h3></div>${kvCard([
      ['Agent', esc(t.assignee ? ag + (A.agentTitle(t.assignee) ? ', ' + A.agentTitle(t.assignee) : '') : 'Nobody yet'), may ? `<button class="btn btn-ghost btn-sm" type="button" data-act="give">Change${icon('down')}</button>` : ''],
      t.model ? ['Model', esc(t.model)] : null,
      ['Priority', esc(`${prio(t.priority)}${t.severity ? ', ' + String(t.severity).toLowerCase() + ' severity' : ''}. P1 goes first.`), may ? `<button class="btn btn-ghost btn-sm" type="button" data-act="prio">Change${icon('down')}</button>` : ''],
      ['Waits for', parents.length ? parents.map(x => `<a class="lnk" href="${A.href('automations', 'kanban', x)}">${esc(x)}</a>`).join(', ') : '<span class="muted">No other task.</span>'],
      t.workspace || t.workdir ? ['Where it works', esc(t.workspace || t.workdir)] : null,
      t.tenant ? ['Group', esc(t.tenant)] : null,
      (t.skills || []).length ? ['Skills', esc(t.skills.join(', '))] : null,
      ['Keep going', `<div class="au-sw"><span class="two"><span>Keep going until it is done.</span><small>It picks the task up again after each restart.</small></span>${toggle(!!t.goal_mode, `data-goal${may ? '' : ' disabled'}`, 'Keep going until it is done')}</div>`],
      ['Made', esc(t.created_at ? when(t.created_at) : '')]])}</div>
    ${t.body ? `<div class="card"><div class="card-head"><h3>What to do.</h3></div><div class="card-body"><p class="au-txt au-wrap">${esc(t.body)}</p></div></div>` : ''}
    <div class="card"><div class="card-head"><h3>Links, results and files.</h3></div><div class="card-body au-form">
      ${links.length ? `<div class="au-acts">${links.slice(0, 6).map(u => `<a class="btn btn-sm" href="${esc(u)}" target="_blank" rel="noopener">${icon('link')}<span>${esc(u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 32))}</span></a>`).join('')}</div>` : ''}
      <p class="au-txt${t.result || t.latest_summary ? '' : ' muted'}">${esc(t.result || t.latest_summary ? 'Results: ' + dot(t.result || t.latest_summary) : 'No result yet. It shows here when the agent writes one.')}</p>
      ${files.length ? `<div class="au-files">${files.map(f => `<a class="au-file" href="/hapi/plugins/kanban/attachments/${encodeURIComponent(f.id)}?profile=default${boardSlug() ? '&board=' + encodeURIComponent(boardSlug()) : ''}" target="_blank" rel="noopener"><span class="icbox">${icon('doc')}</span><span class="two"><span>${esc(f.name || f.filename || 'File')}</span><small>${esc(f.size ? bytes(f.size) : '')}</small></span></a>`).join('')}</div>` : ''}</div></div>
    <div class="card"><div class="card-head"><h3>Comments.</h3>${comments.length ? `<span class="card-note">${comments.length}</span>` : ''}</div>
      ${comments.map(c => `<div class="au-cmt">${A.ids?.[c.author] ? A.av(c.author, 24) : `<span class="av" style="--sz:24px">${esc(String(c.author || '?').slice(0, 2).toUpperCase())}</span>`}<span class="two"><span><b class="au-cmt-a">${esc(A.ids?.[c.author] ? A.agentName(c.author) : c.author || 'Someone')}</b> <small>${esc(when(c.created_at))}</small></span><span>${esc(c.body)}</span></span></div>`).join('')}
      <form class="au-cmt-in" id="tk-c"><input class="input" name="c" placeholder="${esc(t.assignee ? `Write a comment for ${ag}` : 'Write a comment')}" autocomplete="off" aria-label="Comment"><button class="btn btn-dark" type="submit">Send</button></form></div>
  </div><div class="au-col">
    <div class="card"><div class="card-head"><h3>Runs.</h3></div>${runs.length ? runs.slice(0, 6).map(x => { const o = OUT[String(x.outcome || x.status || '').toLowerCase()] || [x.outcome || x.status || 'Ended', 'grey']; return `<div class="au-row"><span class="two"><span>${esc(when(x.ended_at || x.started_at))}</span>${x.profile || x.assignee ? `<small>${esc(A.agentName(x.profile || x.assignee))}</small>` : ''}</span>${tag(String(o[0]).replace(/^./, c => c.toUpperCase()), o[1])}</div>`; }).join('') : '<div class="card-body"><p class="au-txt muted">No agent has run it yet.</p></div>'}</div>
    ${events.length ? `<div class="card"><div class="card-head"><h3>History.</h3></div><div class="card-body au-hist">${events.slice(0, 8).map(x => `<p>${esc(`${when(x.at || x.created_at)}, ${x.actor ? (A.ids?.[x.actor] ? A.agentName(x.actor) : x.actor) + ' ' : ''}${x.kind === 'created' ? 'made it' : x.kind === 'status' && x.to ? 'moved it to ' + (COL[x.to] || x.to) : String(x.kind || 'changed it').replace(/_/g, ' ')}.`)}</p>`).join('')}</div></div>` : ''}
    ${may ? `<p class="au-sub">A task after this one.</p><div class="card"><div class="card-body">${taskForm(A, all, { assignee: t.assignee, parent: t.id })}</div></div>` : ''}
  </div></div>`;
  const reload = () => render(A, r, el, id);
  const patch = (body, msg) => A.act(null, () => KB(A, `/tasks/${encodeURIComponent(t.id)}`, { method: 'PATCH', body }), msg).then(v => { if (v !== undefined) reload(); });
  const give = b => A.popover(b, [{ label: 'Nobody yet', run: () => patch({ assignee: null }, 'Taken from its agent.') }, '-', ...A.agents.filter(a => a !== t.assignee).map(a => ({ label: A.agentName(a), av: A.av(a, 18), run: () => A.act(null, () => KB(A, `/tasks/${encodeURIComponent(t.id)}/reassign`, { body: { profile: a, reclaim_first: t.status === 'running' || t.status === 'blocked' } }), `Given to ${A.agentName(a)}.`).then(v => v !== undefined && reload()) }))]);
  wireTaskForm(A, el, all, { assignee: t.assignee, parent: t.id }, { onCancel: () => el.querySelectorAll('[data-kform] .input').forEach(x => { x.value = ''; }), done: x => x?.id && A.go(A.href('automations', 'kanban', x.id)) });
  V.on(el, 'click', e => {
    const s = e.target.closest('[data-seg="move"] [data-v]'); if (s && s.dataset.v !== t.status) { patch({ status: s.dataset.v }, `Moved to ${COL[s.dataset.v]}.`); return; }
    const a = e.target.closest('[data-act]')?.dataset.act, b = e.target.closest('button');
    if (a === 'retry') patch({ status: 'ready' }, 'Back in Ready. The next free agent takes it.');
    if (a === 'give') give(b);
    if (a === 'prio') A.popover(b, PRIOS.map(([v, l]) => ({ label: l, on: +t.priority === v, run: () => patch({ priority: v }, `Priority set to ${prio(v)}.`) })), { role: 'listbox' });
    const g = e.target.closest('.sw[data-goal]'); if (g && !g.disabled) { const on = g.getAttribute('aria-checked') !== 'true'; g.setAttribute('aria-checked', on); patch({ goal_mode: on }, on ? 'It keeps going until it is done.' : 'It stops after one run.'); }
  });
  el.querySelector('#tk-c').addEventListener('submit', async e => {
    e.preventDefault(); const inp = e.target.c, v = inp.value.trim(); if (!v) return;
    if (await A.act(e.target.querySelector('[type="submit"]'), () => KB(A, `/tasks/${encodeURIComponent(t.id)}/comments`, { body: { body: v, author: A.me?.name || 'Owner' } }), 'Comment sent.') !== undefined) reload();
  });
  const go = d => { const x = sib[(i + d + sib.length) % sib.length]; if (x && x.id !== t.id) A.go(A.href('automations', 'kanban', x.id)); };
  const barEl = document.querySelector('#bar-extra');
  const pv = barEl.querySelector('[data-act="prev"]'), nx = barEl.querySelector('[data-act="next"]');
  if (pv && nx) { if (sib.length < 2) { pv.disabled = true; nx.disabled = true; } pv.addEventListener('click', () => go(-1)); nx.addEventListener('click', () => go(1)); }
  barEl.querySelector('[data-act="more"]').addEventListener('click', e => A.popover(e.currentTarget, [
    { label: 'Open the task board', icon: 'left', href: A.href('automations', 'kanban') }, ...(A.phone() && sib.length > 1 ? [{ label: 'Previous task', icon: 'left', run: () => go(-1) }, { label: 'Next task', icon: 'right', run: () => go(1) }] : []),
    ...(may ? [{ label: 'Give to another agent', icon: 'users', run: () => give(e.currentTarget) }, { label: 'Archive', icon: 'archive', run: () => patch({ status: 'archived' }, 'Archived.') }, '-',
      { label: 'Delete', icon: 'trash', danger: true, run: async () => { if (await A.confirm({ title: `Delete ${t.id}?`, body: 'Its comments, runs and files go with it.' }) && await A.act(null, () => KB(A, `/tasks/${encodeURIComponent(t.id)}`, { method: 'DELETE' }), `${t.id} deleted.`) !== undefined) A.go(A.href('automations', 'kanban')); } }] : [])]));
  return stop;
}
