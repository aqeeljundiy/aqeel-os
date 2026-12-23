// Task board (boards "Apps9 aqeelOS Automations Task board" and "Phone", 21 Dec 2026): tasks the agents take from Ready
// and work through, in nine columns from Triage to Archived. A board picker, filters (find, agent, group, by agent, show
// archived), a banner for what needs a person, cards with priority, progress and age; cards are dragged between columns
// or onto the delete zone, picked with Ctrl or Shift for the selection bar (move, priority, give to). A card opens its
// page (automations-task.js, #/automations/kanban/<id>). On a phone: chips Needs you, Running, Ready, All.
// The new version (23 Dec 2026): the columns that need a person come first (Blocked, Review), then the work in order, Done last; the button
// that moves a card on is on the card; Start Ready Tasks is in the bar's ⋯.
// Data (old front end boards.js): /hapi/plugins/kanban /board, /boards, /tasks, /tasks/<id> PATCH and DELETE,
// /tasks/bulk {ids, status|priority|assignee}, /dispatch?max=8 (Start Ready Tasks), POST /boards {slug, name}.
import { icon } from '../icons.js';
import { esc, words, wordsLow } from '../fmt.js';
import { btn, toggle, empty, sk, skHead, failBox } from '../ui.js';
import { causeOf } from './needs.js';
import { arr, lower } from './lib.js';
import { fltBtn, wireSearch, visit, showing, showMenu, signInFor, readLogins } from './automations-ui.js';
import { KB, COLS, COL, MOVABLE, PRIOS, prio, card, taskForm, taskFoot, wireTaskForm, boardSlug, setBoard } from './automations-kb.js';

const V = visit(); // this page's listeners on el and document, dropped on leaving

const ORDER = ['blocked', 'review', 'running', 'ready', 'scheduled', 'todo', 'triage', 'done', 'archived']; // left to right on the board
const F = { q: '', who: '', group: '', lanes: false, archived: false, scope: 'need' }; // filters, kept between visits

export async function render(A, r, el) {
  await A.css('automations');
  if (r.arg[0]) return (await import('./automations-task.js')).render(A, r, el, r.arg[0]);
  const stop = V.start();
  const phone = A.phone(), admin = A.isAdmin();
  let boards = [], bname = 'Default', cols = {}, sel = new Set(), last = null, logins = [], asked = false, forming = false, barHas = null;
  el.innerHTML = skHead() + `<div class="au-board">${COLS.slice(0, phone ? 1 : 6).map(() => `<div class="board-col">${sk(40)}<div class="au-card">${sk(30)}${sk(80)}${sk(50)}</div><div class="au-card">${sk(30)}${sk(70)}</div></div>`).join('')}</div>`;
  const load = async () => {
    const [b, bs] = await Promise.all([KB(A, '/board', { q: { include_archived: F.archived ? 'true' : undefined } }), KB(A, '/boards').catch(() => null)]);
    cols = Object.fromEntries(arr(b, 'columns').map(c => [c.name, c.tasks || []]));
    boards = arr(bs, 'boards'); const cur = boards.find(x => x.slug === (boardSlug() || bs?.current)) || boards[0]; bname = cur?.name || 'Default';
  };
  try { await load(); }
  catch (e) {
    if (!r.alive()) return;
    if (e.status === 404 || e.status === 403) { A.bar(''); el.innerHTML = `<div class="head"><h2>The task board is not set up.</h2><p>The task board is a plugin of the engine.</p></div><div class="card">${empty('The task board is off.', 'Turn it on under Abilities, Plugins, then come back.', 'archive', '', `<a class="btn" href="${A.href('abilities', 'plugins')}">Open Plugins</a>`)}</div>`; return; }
    if (boardSlug()) { setBoard(''); return render(A, r, el); }
    el.innerHTML = failBox('the task board', e); return;
  }
  if (!r.alive()) return;
  const all = () => Object.values(cols).flat();
  const groups = () => [...new Set(all().map(t => t.tenant).filter(Boolean))];
  const filtersHtml = () => showing(A, F.who) + (groups().length ? fltBtn('group', 'folder', 'Group', F.group || 'All') : '');
  // the header bar has the page's buttons only; the board picker sits in the page's filter row, and New Board is in its menu
  // (frame contract and 21 Dec audit)
  const drawBar = () => { // New Task is dark only while no card has the dark button
    const dark = !of('blocked').some(fixOf); if (barHas === dark) return; barHas = dark;
    const b = A.bar(btn('Start Ready Tasks', { icon: 'play', act: 'dispatch' }) + btn('New Task', { kind: dark ? 'dark' : '', icon: 'plus', act: 'new', attrs: 'data-main data-keep-ph' }));
    b.querySelector('[data-act="dispatch"]').onclick = e => dispatch(e.currentTarget); b.querySelector('[data-act="new"]').onclick = () => newTask('todo');
  };
  // a task blocked on a sign-in has the button to that login on its card; the logins are read once, when a card needs them
  const fixOf = t => (t.status === 'blocked' && A.mayEdit(t.assignee || 'default') ? signInFor(A, t.block_reason, logins) : null);
  const kbCard = (t, o = {}) => card(A, t, { ...o, fix: fixOf(t), quiet: forming });
  const boardBtn = () => fltBtn('board', 'doc', 'Board', bname);
  const of = c => (cols[c] || []).filter(t => (!F.who || t.assignee === F.who) && (!F.group || t.tenant === F.group) && (!F.q || lower(t.id + ' ' + t.title + ' ' + (t.body || '')).includes(F.q)));
  const head = () => {
    const bl = of('blocked'), rv = of('review'), need = bl.length + rv.length, n = all().filter(t => t.status !== 'archived').length;
    const parts = [bl.length && `${wordsLow(bl.length)} ${bl.length === 1 ? 'is' : 'are'} blocked`, rv.length && `${wordsLow(rv.length)} ${rv.length === 1 ? 'waits' : 'wait'} for your review`].filter(Boolean);
    const h = need ? `${words(need)} ${need === 1 ? 'task needs' : 'tasks need'} you: ${parts.join(' and ')}.` : n ? `${words(n)} ${n === 1 ? 'task is' : 'tasks are'} on the board, and none needs you.` : 'No tasks on this board yet.';
    return `<div class="head"><h2>${esc(h)}</h2><p>The agents take tasks from Ready and work through them. Blocked means an agent cannot go on without you. Review means it finished and wants a yes. ${esc(`${words(n)} ${n === 1 ? 'task' : 'tasks'} on this board.`)}</p></div>`;
  };
  const column = c => {
    let l = of(c); const drag = !phone && A.mayEdit('default');
    if (F.lanes) l = l.slice().sort((a, b) => String(a.assignee || '~').localeCompare(String(b.assignee || '~')));
    let lane = null;
    return `<section class="board-col" data-col="${c}"><header><h3>${esc(COL[c])}.</h3>${l.length ? `<span class="count">${l.length}</span>` : ''}<span class="grow"></span>${c !== 'running' && c !== 'archived' ? `<button class="icbtn" type="button" data-add="${c}" aria-label="New task in ${esc(COL[c])}" title="New task">${icon('plus')}</button>` : ''}</header>
      ${l.map(t => { const ln = F.lanes && t.assignee !== lane ? `<p class="au-lane">${esc(t.assignee ? A.agentName(t.assignee) : 'Nobody yet')}</p>` : ''; lane = t.assignee; return ln + kbCard(t, { sel: sel.has(t.id), drag }); }).join('') || '<p class="board-empty">Nothing here.</p>'}</section>`;
  };
  const visible = () => ORDER.filter(c => c !== 'archived' || F.archived);
  const draw = () => {
    drawBar();
    if (phone) {
      const need = [...of('blocked'), ...of('review')], run = of('running'), ready = of('ready');
      const list = { need, running: run, ready, all: visible().flatMap(of) }[F.scope] || need;
      el.innerHTML = head() + `<div class="au-ph-tools">${boardBtn()}<label class="au-sw-l">Archived ${toggle(F.archived, 'data-f="archived"', 'Show archived tasks')}</label></div><div class="scopes au-ph-scopes" role="tablist">${[['need', 'Needs you', need.length], ['running', 'Running', run.length], ['ready', 'Ready', ready.length], ['all', 'All', null]].map(([v, l, n]) => `<button type="button" role="tab" class="scope" data-scope="${v}" aria-selected="${F.scope === v}">${l}${n ? `<span class="cnt">${n}</span>` : ''}</button>`).join('')}</div>
        <div class="au-col">${list.map(t => kbCard(t)).join('') || `<div class="card">${empty(F.scope === 'need' ? 'Nothing needs you.' : 'Nothing here.', F.scope === 'need' ? 'Blocked tasks and tasks to review show here.' : '', 'check')}</div>`}
        ${F.scope === 'need' && run.length ? `<p class="au-sub">Running now.</p>${run.map(t => kbCard(t)).join('')}` : ''}</div>`;
      return;
    }
    el.innerHTML = head() + `<div class="au-kb-flt">${boardBtn()}<label class="search au-bsearch">${icon('search')}<input type="search" placeholder="Find a task" aria-label="Find a task" autocomplete="off" data-q value="${esc(F.q)}"></label>${filtersHtml()}<button class="btn au-kb-view" type="button" data-act="view" aria-haspopup="menu">${icon('filter')}<span>View</span>${icon('down', 'chev')}</button><span class="grow"></span>
        <label class="au-sw-l">By agent ${toggle(F.lanes, 'data-f="lanes"', 'Group cards by agent')}</label><label class="au-sw-l">Show archived ${toggle(F.archived, 'data-f="archived"', 'Show archived tasks')}</label><span class="au-kb-navs"><button class="icbtn au-kb-nav l" type="button" data-kbnav="-1" aria-label="Show the columns before" title="Show the columns before" hidden>${icon('left')}</button><button class="icbtn au-kb-nav r" type="button" data-kbnav="1" aria-label="Show more columns" title="Show more columns" hidden>${icon('right')}</button></span></div>
      <div class="au-board-w"><div class="au-board${sel.size ? ' selecting' : ''}">${visible().map(column).join('')}</div></div>
      <div class="au-trash" aria-hidden="true">${icon('trash')}<span>Drop here to delete the task.</span></div>
      ${sel.size ? `<div class="au-selbar" role="toolbar" aria-label="Selected tasks"><b>${esc(`${words(sel.size)} ${sel.size === 1 ? 'task' : 'tasks'} selected.`)}</b><span class="sep"></span><button class="btn btn-sm" type="button" data-bulk="status">Move To${icon('down')}</button><button class="btn btn-sm" type="button" data-bulk="priority">Priority${icon('down')}</button><button class="btn btn-sm" type="button" data-bulk="assignee">Give To${icon('down')}</button><span class="sep"></span><button class="btn btn-sm" type="button" data-bulk="all">Select All</button><button class="btn btn-sm" type="button" data-bulk="clear">Clear</button></div>` : ''}`;
    wireSearch(v => { F.q = v; draw(); const i = el.querySelector('[data-q]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); });
    // nine columns do not fit: a fade and an arrow button on the side that has more. The board opens at its first column, and the
    // columns that need you are the first two (23 Dec 2026; before, it scrolled to them and cut the ones on the left)
    const bd = el.querySelector('.au-board'), w = bd?.parentElement;
    if (bd) {
      // the arrows sit at the end of the filter row, shown only toward the side that has more (round 3: over the board they
      // covered the Running title at 768 and Review's + at 1440)
      const cue = () => { const r_ = bd.scrollLeft + bd.clientWidth < bd.scrollWidth - 4, l_ = bd.scrollLeft > 4; w.classList.toggle('more-r', r_); w.classList.toggle('more-l', l_); const nv = el.querySelectorAll('[data-kbnav]'); if (nv.length === 2) { nv[0].hidden = !l_; nv[1].hidden = !r_; } };
      bd.scrollLeft = sx ?? 0;
      bd.addEventListener('scroll', () => { sx = bd.scrollLeft; cue(); }, { passive: true }); cue();
      el.querySelectorAll('[data-kbnav]').forEach(b => b.addEventListener('click', () => bd.scrollBy({ left: +b.dataset.kbnav * Math.max(252, bd.clientWidth - 252), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })));
    }
  };
  let sx = null; // the board's sideways scroll, kept between draws
  draw();
  const learn = async () => { if (asked || !of('blocked').some(t => causeOf(t.block_reason) === 'signin')) return; asked = true; logins = await readLogins(A); if (logins.length && r.alive()) draw(); };
  learn();
  const reload = async () => { await load().catch(() => {}); if (r.alive()) { draw(); learn(); } };
  const patch = (id, body, msg) => A.act(null, () => KB(A, `/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body }), msg);
  const bulk = async (body, msg) => { const ids = [...sel]; if (await A.act(null, () => KB(A, '/tasks/bulk', { body: { ids, ...body } }), msg) !== undefined) { sel.clear(); reload(); } };
  const newTask = status => {
    const d = A.drawer({ title: status && status !== 'todo' ? `A new task in ${COL[status]}.` : 'A new task.', sub: 'An agent takes it from Ready. Give it to one agent, or let whoever is free take it.', body: taskForm(A, all(), { assignee: F.who || '' }), foot: '<span class="grow"></span>' + taskFoot(true), onClose: () => { forming = false; if (r.alive()) draw(); } });
    forming = true; draw();
    wireTaskForm(A, d, all(), { assignee: F.who || '' }, { status, onCancel: () => A.closeDrawer(), done: () => { A.closeDrawer(); reload(); } });
    d.querySelector('[data-k="title"]')?.focus();
  };
  const pickBoard = b => A.popover(b, [{ head: 'Boards' }, ...boards.map(x => ({ label: x.name || x.slug, on: x.name === bname, run: () => { setBoard(x.slug === 'default' ? '' : x.slug); sel.clear(); render(A, r, el); } })), ...(admin ? ['-', { label: 'New board', icon: 'plus', run: newBoard }] : [])], { role: 'listbox' });
  const newBoard = async () => {
    const v = await A.form({ title: 'A new board.', sub: 'Each board has its own columns and tasks, for example one per client.', yes: 'Make the Board', fields: [{ name: 'name', label: 'Name', required: true, placeholder: 'Client work' }, { name: 'description', label: 'What it is for', placeholder: 'Tasks for the six ad clients' }] });
    if (!v) return; const slug = v.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'board';
    if (await A.act(null, () => A.h('/plugins/kanban/boards', 'default', { body: { slug, name: v.name.trim(), description: v.description.trim() || undefined } }), 'Board made.') !== undefined) { setBoard(slug); render(A, r, el); }
  };
  const dispatch = b => A.act(b, () => KB(A, '/dispatch', { q: { max: 8 }, body: {} }), 'The agents are taking the ready tasks.').then(v => v !== undefined && setTimeout(reload, 1500));
  const flip = async k => { F[k] = !F[k]; if (k === 'archived') { if (phone && F.archived) F.scope = 'all'; await load().catch(() => {}); } if (r.alive()) draw(); };
  // clicks: filters, cards (open, or pick with Ctrl, Cmd or Shift), column +, the selection bar
  V.on(el, 'click', async e => {
    const t = e.target;
    const sc = t.closest('[data-scope]'); if (sc) { F.scope = sc.dataset.scope; draw(); return; }
    const sw = t.closest('.sw[data-f]'); if (sw) return flip(sw.dataset.f);
    const ad = t.closest('[data-add]'); if (ad) { newTask(ad.dataset.add); return; }
    const a = t.closest('[data-act]')?.dataset.act;
    if (a === 'board') { pickBoard(t.closest('button')); return; }
    if (a === 'who') { showMenu(A, t.closest('button'), { cur: F.who, agents: [...new Set([...A.agents, ...all().map(x => x.assignee).filter(Boolean)])], fn: x => { F.who = x; draw(); } }); return; }
    if (a === 'view') { A.popover(t.closest('button'), [['lanes', 'By agent'], ['archived', 'Show archived']].map(([k, l]) => ({ label: l, on: F[k], run: () => flip(k) })), { checks: true }); return; }
    if (a === 'group') { const b = t.closest('button'); A.popover(b, [{ label: 'All groups', on: !F.group, run: () => { F.group = ''; draw(); } }, '-', ...groups().map(g => ({ label: g, on: F.group === g, run: () => { F.group = g; draw(); } }))], { role: 'listbox' }); return; }
    const bk = t.closest('[data-bulk]');
    if (bk) {
      const k = bk.dataset.bulk;
      if (k === 'clear') { sel.clear(); draw(); return; }
      if (k === 'all') { visible().flatMap(of).forEach(x => sel.add(x.id)); draw(); return; }
      if (k === 'status') A.popover(bk, MOVABLE.map(s => ({ label: COL[s], run: () => bulk({ status: s }, `Moved to ${COL[s]}.`) })));
      if (k === 'priority') A.popover(bk, PRIOS.map(([v, l]) => ({ label: l, run: () => bulk({ priority: v }, `Priority set to ${prio(v)}.`) })));
      if (k === 'assignee') A.popover(bk, [{ label: 'Nobody yet', run: () => bulk({ assignee: '' }, 'Taken from their agents.') }, '-', ...A.agents.map(x => ({ label: A.agentName(x), av: A.av(x, 18), run: () => bulk({ assignee: x }, `Given to ${A.agentName(x)}.`) }))]);
      return;
    }
    if (t.closest('.au-card-fix')) return; // the card's own button goes where it says
    const c = t.closest('.au-card[data-id]'); if (!c) return;
    if (t.closest('a')) e.preventDefault(); // Ctrl and Shift pick the card, they do not open a new tab
    const id = c.dataset.id;
    if (!phone && (e.ctrlKey || e.metaKey || e.shiftKey || t.closest('.au-chk') || sel.size)) {
      if (e.shiftKey && last) { const l = visible().flatMap(of).map(x => x.id), i = l.indexOf(last), j = l.indexOf(id); l.slice(Math.min(i, j), Math.max(i, j) + 1).forEach(x => sel.add(x)); }
      else sel.has(id) ? sel.delete(id) : sel.add(id);
      last = id; draw(); return;
    }
    A.go(A.href('automations', 'kanban', id));
  });
  V.on(el, 'keydown', e => { if (e.key === 'Escape' && sel.size) { sel.clear(); draw(); } });
  // drag: onto another column moves it, onto the delete zone deletes it (after a yes)
  let dragId = null;
  V.on(el, 'dragstart', e => { const c = e.target.closest('.au-card[data-id]'); if (!c) return; dragId = c.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); c.classList.add('au-drag'); el.querySelector('.au-trash')?.classList.add('on'); });
  V.on(el, 'dragend', () => { dragId = null; el.querySelectorAll('.au-drag,.au-over').forEach(x => x.classList.remove('au-drag', 'au-over')); el.querySelector('.au-trash')?.classList.remove('on', 'over'); el.querySelector('.au-drop-ph')?.remove(); });
  V.on(el, 'dragover', e => {
    if (!dragId) return;
    const tr = e.target.closest('.au-trash'); if (tr) { e.preventDefault(); tr.classList.add('over'); return; }
    el.querySelector('.au-trash')?.classList.remove('over');
    const col = e.target.closest('.board-col[data-col]'); if (!col || col.dataset.col === 'running') return;
    e.preventDefault();
    if (!col.classList.contains('au-over')) { el.querySelectorAll('.au-over').forEach(x => x.classList.remove('au-over')); el.querySelector('.au-drop-ph')?.remove(); col.classList.add('au-over'); if (!col.querySelector(`[data-id="${CSS.escape(dragId)}"]`)) col.insertAdjacentHTML('beforeend', `<div class="au-drop-ph">Drop ${esc(dragId)} here.</div>`); }
  });
  V.on(el, 'drop', async e => {
    if (!dragId) return; e.preventDefault(); const id = dragId;
    if (e.target.closest('.au-trash')) { if (await A.confirm({ title: `Delete ${id}?`, body: 'Its comments, runs and files go with it.' }) && await A.act(null, () => KB(A, `/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }), `${id} deleted.`) !== undefined) reload(); return; }
    const col = e.target.closest('.board-col[data-col]'); if (!col) return;
    const to = col.dataset.col, t = all().find(x => x.id === id); if (!t || t.status === to) return;
    for (const k in cols) cols[k] = cols[k].filter(x => x.id !== id); (cols[to] ||= []).unshift({ ...t, status: to }); draw();
    if (await patch(id, { status: to }, `${id} moved to ${COL[to]}.`) === undefined) reload();
  });
  const tick = setInterval(() => { if (document.visibilityState === 'visible' && !dragId && !sel.size && !(el.contains(document.activeElement) && document.activeElement.matches('input'))) reload(); }, 15000);
  V.sig.signal.addEventListener('abort', () => clearInterval(tick)); // also when the page draws itself again for another board
  return stop;
}
