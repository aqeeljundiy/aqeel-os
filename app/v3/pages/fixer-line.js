// System › Health: the line of the fixer, in the side panel (25 Dec 2026: only the old design had it). What waits and why, move one
// up or down, skip it for today and put it back, what is stuck after 3 tries, and what the fixer spent.
// Data: /ui/health/issues (its fixer part), /ui/health/fixer/{move,skip,unskip}, /ui/health/issues/{retry,close}
import { esc, clock, plural, n0, alone, dm } from '../fmt.js';
import { btn, icbtn, note } from '../ui.js';
import { money } from './system-lib.js';

const END = ['fixed', 'declined', 'gone', 'closed', 'expired'], WHY = { proof: 'Proof run', urgent: 'Urgent agent' };
const OTHER = { open: 'Waits for its turn', stopped: 'Stopped by a person', cloud: 'The cloud fixer works on it', cloud_wait: 'Waits for the daily deploy', applying: 'Waits to reload', rollback: 'Putting back', 'reloaded-back': 'Put back', queued: 'Waits for its turn', verify: 'Waits for its proof run' };
const title = i => alone(String(i.title || i.missing || 'A problem').replace(/\[[^\]]{1,40}\]\s*/g, ''));

// why the first of the line does not start now, or nothing when it is about to
export function whyWaits(f, now = Date.now()) {
  const l = f.line || [], day = t => (new Date(t).toDateString() === new Date(now).toDateString() ? 'today' : 'tomorrow'), hh = n => String(n).padStart(2, '0') + ':00';
  if (f.paused) return `Paused${f.paused.by ? ` by ${f.paused.by}` : ''} at ${clock(f.paused.at)}. Nothing new starts until you press Resume. New problems still join the line.`;
  if (f.on === false) return 'The fixer is off under Teams, so nothing starts';
  if (f.wait) return f.wait.kind === 'engine' && !f.wait.quiet ? `${f.wait.back ? 'Putting a change back' : 'This change'} needs the engine to reload. Reloads wait for the quiet hours, ${hh(f.quiet?.from ?? 1)} to ${hh(f.quiet?.to ?? 5)}, so no answer is cut off. Proof runs and urgent fixes go on.` : `${f.wait.back ? 'Putting a change back' : 'This change'} loads as soon as no agent is in the middle of an answer`;
  if (!l.length) return '';
  if (f.held && !f.now) return `Waiting since ${clock(f.held.since)}. ${f.held.why} No run starts as the user of the box, so the line waits until then.`;
  if (f.cap && f.cap.used >= f.cap.cap && !l.some(i => i.why !== 'line')) return `All ${f.cap.cap} fix runs of today are used. The next fix starts ${day(f.cap.resetAt)} at ${clock(f.cap.resetAt)}.`;
  const nb = l.find(i => i.notBefore);
  return !f.now && nb && l.every(i => i.notBefore) ? `The next try starts at ${clock(nb.notBefore)}` : '';
}
// the four lists of the panel; an item that waits for a person is on the page itself, under Needs you
export function lineLists(is) {
  const f = is.fixer || {}, l = f.line || [], skipped = f.skipped || [], stuck = f.stuck || [], shown = new Set([...l, ...skipped, ...stuck, f.now, f.wait].filter(Boolean).map(i => i.id));
  return { line: l, skipped, stuck, other: (is.items || []).filter(i => !END.includes(i.state) && !shown.has(i.id) && !['fixing', 'verifying', 'needs_human'].includes(i.state) && !(i.state === 'stuck' && i.need)) };
}
export const lineCount = is => { const x = lineLists(is); return x.line.length + x.skipped.length + x.stuck.length + x.other.length; };

const spent = i => (i.spent?.cost > 0 ? `${money(i.spent.cost)} in ${plural(i.spent.runs, 'run')}` : '');
const said = (i, more) => esc([i.agentName, ...more, i.count > 1 ? `${i.count} reports of the same` : '', spent(i)].filter(Boolean).join(', '));
export function lineHtml(A, is) {
  const f = is.fixer || {}, L = lineLists(is), cap = f.cap || {}, sp = is.spend, why = whyWaits(f);
  const row = (i, sub, acts, cls = '') => `<div class="r sy-line${cls}">${A.av(i.agent, 24)}<span class="two"><span>${esc(title(i))}</span><small>${sub}</small></span><span class="sy-lineacts">${acts}</span></div>`;
  const part = (t, sub, list) => (list.length ? `<h4 class="sy-dh">${t} <span class="num">${n0(list.length)}</span></h4>${sub ? `<p class="sy-dtext">${sub}</p>` : ''}<div class="rows sy-sections">${list.join('')}</div>` : '');
  const again = i => btn('Try Again', { attrs: `data-fl="retry" data-id="${esc(i.id)}"` }), x = i => icbtn('x', 'Close this issue', { attrs: `data-fl="close" data-id="${esc(i.id)}"` });
  const money_ = sp && (sp.today?.runs || sp.month?.runs) ? `<div><span>Spent today</span><span>${money(sp.today.cost)} in ${plural(sp.today.runs, 'run')}</span></div><div><span>Spent this month</span><span>${money(sp.month.cost)} in ${plural(sp.month.runs, 'run')}</span></div>` : '';
  return `<div class="sy-proof">${why ? note(esc(why), 'pause', '') : ''}
    ${part('In line', 'Proof runs go first, then urgent agents, then the oldest', L.line.map((i, k) => row(i, said(i, [WHY[i.why], i.tries && i.why !== 'proof' ? `try ${i.tries + 1} of 3 next` : '', i.notBefore ? `starts after ${clock(i.notBefore)}` : '', i.moved ? 'moved by hand' : '']),
      `${icbtn('up', 'Move up', { attrs: `data-fl="up" data-id="${esc(i.id)}"${k ? '' : ' disabled'}` })}${icbtn('more', 'More', { attrs: `data-flmore="${esc(i.id)}"` })}`, ' one')))}
    ${part('Skipped for today', f.cap?.resetAt ? `They come back at ${clock(f.cap.resetAt)}` : '', L.skipped.map(i => row(i, said(i, []), btn('Put Back', { attrs: `data-fl="unskip" data-id="${esc(i.id)}"` }))))}
    ${part('Stuck after 3 tries', 'Nothing a person can do was found. Try again after a change, or close it.', L.stuck.map(i => row(i, said(i, []), again(i) + x(i))))}
    ${part('Also waiting', '', L.other.map(i => row(i, said(i, [i.sorting ? 'Being sorted' : OTHER[i.state] || '']), (/^https:\/\//.test(i.cloud?.url || '') ? btn('Open the Run', { href: i.cloud.url, blank: true }) : ['stopped', 'open', 'cloud', 'cloud_wait'].includes(i.state) ? again(i) : '') + x(i))))}
    ${L.line.length + L.skipped.length + L.stuck.length + L.other.length ? '' : '<p class="sy-empty-line">Nothing waits. New problems join the line by themselves.</p>'}
    ${part('Ran on another model', '', (f.elsewhere || []).map(e => `<div class="r"><span class="two"><span>${esc(alone(e.title || 'A fix'))}</span><small>${esc(`Asked for ${e.asked}, ran on ${e.actual}${e.reason ? `: ${alone(e.reason)}` : ''}, ${dm(e.at)} at ${clock(e.at)}`)}</small></span></div>`))}
    <div class="sy-kv"><div><span>Fix runs today</span><span>${n0(cap.used || 0)} of ${n0(cap.cap || 0)}${cap.resetAt ? `, starts again at ${clock(cap.resetAt)}` : ''}</span></div>${cap.costLimit ? `<div><span>Limit for a day</span><span>${money(cap.cost || 0)} of ${money(cap.costLimit)}</span></div>` : ''}${money_}${f.cloud && (f.cloud.on || f.cloud.sent) ? `<div><span>Cloud fixer</span><span>${n0(f.cloud.sent)} sent, ${n0(f.cloud.merged)} merged, ${n0(f.cloud.waiting)} waiting</span></div>` : ''}</div></div>`;
}

const DONE = { skip: 'Skipped for today', unskip: 'Back in the line', retry: 'The fixer tries again', close: 'Closed' };
// is: the issues the page has; again: the page reads itself again when the panel changed something
export function openLine(A, is, again) {
  const el = A.drawer({ title: 'The line of the fixer', sub: 'What it works on next, and what waits', body: `<div>${lineHtml(A, is)}</div>`, foot: `<span class="grow"></span>${btn('Fixer Settings', { href: A.href('system', 'teams') })}` }), root = el.querySelector('.drawer-body').firstElementChild;   // new with every opening, so nothing is wired twice
  const run = async (b, k, id) => {
    if (k === 'close' && !await A.confirm({ title: 'Close this issue?', body: 'The fixer stops working on it and it goes to History. If the problem comes back, it is filed again.', yes: 'Close Issue', no: 'Keep', danger: false })) return;
    const p = k === 'up' || k === 'down' ? ['/health/fixer/move', { id, dir: k }] : k === 'skip' || k === 'unskip' ? ['/health/fixer/' + k, { id }] : ['/health/issues/' + k, { id }];
    if (await A.act(b, () => A.ui(p[0], { method: 'POST', body: p[1] }), DONE[k]) === undefined) return;
    is = await A.ui('/health/issues', { fresh: true }).catch(() => is); again?.();
    if (root.isConnected) root.innerHTML = lineHtml(A, is);
  };
  root.addEventListener('click', e => {
    const m = e.target.closest('[data-flmore]'), b = e.target.closest('[data-fl]');
    if (b) return run(b, b.dataset.fl, b.dataset.id);
    if (!m) return;
    const id = m.dataset.flmore, l = is.fixer?.line || [], k = l.findIndex(i => i.id === id);
    A.popover(m, [k > 0 && { label: 'Move Up', icon: 'up', run: () => run(null, 'up', id) }, k < l.length - 1 && { label: 'Move Down', icon: 'down', run: () => run(null, 'down', id) }, { label: 'Skip for Today', icon: 'forward', run: () => run(null, 'skip', id) }, { label: 'Close Issue', icon: 'x', run: () => run(null, 'close', id) }].filter(Boolean));
  });
}
