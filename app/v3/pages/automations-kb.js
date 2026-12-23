// The task board's shared parts (boards "Apps9 aqeelOS Automations Task board / Task / Phone"): the engine's kanban
// plugin calls on the chosen board, column names, a card, short ages, and the new-task form used on the board (in a
// drawer) and on a task's page (in the right column).
import { icon } from '../icons.js';
import { esc, t as tms } from '../fmt.js';
import { tag, btn, toggle } from '../ui.js';
import { dot } from './lib.js';
import { ring } from './automations-ui.js';
import { fixBtn } from './needs.js';

export const boardSlug = () => { try { return localStorage.getItem('aq.kb.board') || ''; } catch { return ''; } };
export const setBoard = s => { try { s ? localStorage.setItem('aq.kb.board', s) : localStorage.removeItem('aq.kb.board'); } catch { /* private mode */ } };
// every call goes to the chosen board (old front end boards.js kbSlug)
export const KB = (A, p, o = {}) => { const b = boardSlug(); return A.h('/plugins/kanban' + p, 'default', { ...o, q: { ...(o.q || {}), ...(b ? { board: b } : {}) } }); };
export const COLS = [['triage', 'Triage'], ['todo', 'To do'], ['scheduled', 'Scheduled'], ['ready', 'Ready'], ['running', 'Running'], ['blocked', 'Blocked'], ['review', 'Review'], ['done', 'Done'], ['archived', 'Archived']];
export const COL = Object.fromEntries(COLS);
export const MOVABLE = ['triage', 'todo', 'ready', 'blocked', 'review', 'done', 'archived'];
// priority: the engine's number, higher is picked first; shown the way the boards write it, P1 first (3 reads P1, 2 P2,
// 1 P3, 0 P4), and only P1 in blue (21 Dec audit: P0 and P2 chips had the wrong colours)
const pn = n => 4 - Math.max(0, Math.min(3, +n || 0));
export const prio = n => `P${pn(n)}`;
export const prioTone = n => (pn(n) === 1 ? 'blue' : 'grey');
export const PRIOS = [[3, 'P1, first'], [2, 'P2'], [1, 'P3, normal'], [0, 'P4, last']];
const prioWord = n => PRIOS.find(([v]) => v === 4 - pn(n))[1];
export const ageShort = s => { s = Math.max(0, s); if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min'; if (s < 86400) return Math.round(s / 3600) + ' h'; if (s < 2 * 86400) return 'Yesterday'; if (s < 14 * 86400) return Math.round(s / 86400) + ' d'; return Math.round(s / 604800) + ' wk'; };
export const ageOf = t => (t.status === 'running' && t.age?.started_age_seconds != null ? t.age.started_age_seconds : t.created_at ? Date.now() / 1000 - tms(t.created_at) / 1000 : null);
// what a person must do, in a few words: blocked says why, review asks for a yes
export const needOf = t => t.status === 'blocked' ? 'Needs you: ' + (t.block_reason ? String(t.block_reason).split(/\.(\s|$)/)[0].replace(/^./, c => c.toLowerCase()) : 'it is blocked') + '.' : t.status === 'review' ? 'Needs you: a yes.' : '';
// a card shows one priority chip, P1 to P4, and never the engine's severity next to it (21 Dec audit round 2: T-148 read
// "High" and "P1", T-151 only "P1"); the severity stays in the task's Details.
// 23 Dec 2026: a card that waits for a person has the button that moves it on (o.fix: Sign In Again; a review opens the task). A card with a button is
// never a button itself: its title is the link that covers the card, and the button lies above it
export function card(A, t, o = {}) {
  const age = ageOf(t), late = (t.warnings || []).length;
  const pct = t.progress_pct != null ? Math.max(0, Math.min(100, +t.progress_pct)) : null;
  return `<div class="au-card${o.sel ? ' sel' : ''}${late ? ' late' : ''}" data-id="${esc(t.id)}"${o.drag ? ' draggable="true"' : ''}>
    <span class="au-card-top"><span class="au-chk" aria-hidden="true">${icon('check')}</span><span>${esc(t.id)}</span><span class="grow"></span>${tag(prio(t.priority), prioTone(t.priority))}</span>
    <a class="au-card-t" href="${A.href('automations', 'kanban', t.id)}" draggable="false" aria-label="${esc(t.id + ', ' + dot(t.title))}">${esc(dot(t.title))}</a>
    ${needOf(t) ? `<span class="au-card-need">${esc(needOf(t))}</span>` : ''}
    ${o.fix ? `<span class="au-card-fix">${fixBtn(o.fix, !o.quiet, 'btn-sm')}</span>` : t.status === 'review' ? `<span class="au-card-fix">${btn('Review', { href: A.href('automations', 'kanban', t.id), cls: 'btn-sm' })}</span>` : ''}
    ${pct != null ? `<span class="au-prog" aria-label="${pct} percent done"><b style="width:${pct}%"></b></span>` : ''}
    <span class="au-card-meta">${t.assignee ? A.av(t.assignee, 20) : '<span class="muted">Nobody yet</span>'}${t.status === 'running' ? ring() : ''}<span class="grow"></span>${t.comment_count ? `<span>${icon('chat')}${t.comment_count}</span>` : ''}${age != null ? `<span${late ? ' class="neg"' : ''}>${esc(ageShort(age))}</span>` : ''}</span></div>`;
}
// the new-task form: title, details, who gets it, priority, what it waits for, keep going
// the form's two buttons: at the foot of the board's panel, or under the form on a task's page
export const taskFoot = dark => btn('Cancel', { attrs: 'data-kcancel' }) + btn('Add Task', { kind: dark ? 'dark' : '', attrs: 'data-kadd' });
export function taskForm(A, tasks, v = {}, foot = '') {
  const p = (label, act, val) => `<label class="field"><span>${label}</span><button class="input au-pick" type="button" data-kpick="${act}" aria-haspopup="listbox"><span>${esc(val)}</span>${icon('down')}</button></label>`;
  const waits = v.parent ? tasks.find(t => t.id === v.parent) : null;
  return `<div class="au-form" data-kform>
    <label class="field"><span>What to do</span><input class="input" data-k="title" value="${esc(v.title || '')}" placeholder="Check the Continue Meta spend" autocomplete="off"></label>
    <label class="field"><span>Details</span><textarea class="input" data-k="body" rows="3" placeholder="Anything the agent should know.">${esc(v.body || '')}</textarea></label>
    <div class="row2">${p('Give to', 'assignee', v.assignee ? A.agentName(v.assignee) : 'Whoever is free')}${p('Priority', 'priority', prioWord(v.priority ?? 1))}</div>
    ${p('Waits for', 'parent', waits ? `${waits.id}, ${waits.title}` : 'No other task')}
    <div class="au-sw"><span class="two"><span>Keep going until it is done.</span><small>It picks the task up again after each restart.</small></span>${toggle(!!v.goal, 'data-kgoal', 'Keep going until it is done')}</div>
    <p class="au-err" data-kerr role="alert" hidden></p>${foot ? `<div class="au-form-foot">${foot}</div>` : ''}</div>`;
}
// wire a form inside root: pickers, the switch, and Add Task (calls done(task) after it is made)
export function wireTaskForm(A, root, tasks, v, { status, onCancel, done }) {
  const f = root.querySelector('[data-kform]'); if (!f) return;
  const st = { assignee: v.assignee || '', priority: v.priority ?? 1, parent: v.parent || '', goal: !!v.goal };
  const onClick = async e => {
    const pk = e.target.closest('[data-kpick]');
    if (pk) {
      const k = pk.dataset.kpick, set = (val, l) => { st[k] = val; pk.querySelector('span').textContent = l; };
      const items = k === 'assignee' ? [['', 'Whoever is free'], ...A.agents.map(a => [a, A.agentName(a)])] : k === 'priority' ? PRIOS : [['', 'No other task'], ...tasks.filter(t => t.status !== 'done' && t.status !== 'archived').map(t => [t.id, `${t.id}, ${t.title}`])];
      A.popover(pk, items.map(([val, l]) => ({ label: l, on: String(val) === String(st[k]), run: () => set(val, l) })), { role: 'listbox', alignLeft: true, search: items.length > 10 ? 'Find a task' : false });
      return;
    }
    const sw = e.target.closest('[data-kgoal]'); if (sw) { st.goal = !st.goal; sw.setAttribute('aria-checked', st.goal); return; }
    if (e.target.closest('[data-kcancel]')) { onCancel && onCancel(); return; }
    const add = e.target.closest('[data-kadd]'); if (!add) return;
    const title = f.querySelector('[data-k="title"]').value.trim(), body = f.querySelector('[data-k="body"]').value.trim(), err = f.querySelector('[data-kerr]');
    if (!title) { err.hidden = false; err.textContent = 'Say what to do.'; f.querySelector('[data-k="title"]').focus(); return; }
    const b = { title, body: body || undefined, assignee: st.assignee || undefined, priority: +st.priority || 0, triage: status === 'triage', parents: st.parent ? [st.parent] : undefined, goal_mode: st.goal || undefined };
    const j = await A.act(add, () => KB(A, '/tasks', { body: b }));
    if (!j) return;
    const t = j.task || j;
    if (status && !['triage', 'todo', 'ready'].includes(status) && t?.id) await KB(A, `/tasks/${encodeURIComponent(t.id)}`, { method: 'PATCH', body: { status } }).catch(() => {});
    A.toast(`${t?.id || 'The task'} is on the board.`); done && done(t);
  };
  [f, ...root.querySelectorAll('.drawer-foot [data-kcancel], .drawer-foot [data-kadd]')].forEach(x => x.addEventListener('click', onClick));
}
