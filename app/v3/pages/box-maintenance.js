// AI box, Maintenance (boards "05 Before and After", section AI box, approved 23 Dec 2026): what needs you on top, each with its repair
// (a schedule that failed, a hook that does not work or waits, a late clock, a tool server that broke: box-needs.js); then six jobs
// that run in the background with a live log, and the helpers (skill curator, rollback points, shell hooks).
// Data: POST /hapi/ops/doctor, /ops/security-audit, /skills/hub/update, /ops/prompt-size, /ops/dump, /ops/config-migrate (each
// an action followed at /hapi/actions/<name>/status); /hapi/curator, PUT /curator/paused, POST /curator/run;
// /hapi/ops/checkpoints, POST /ops/checkpoints/prune; /hapi/ops/hooks, POST and DELETE /ops/hooks then POST /ui/gateway/restart;
// /ui/automations, POST /ui/automations/fix { agent, server }, POST /ui/automations/run { agent, job }.
import { esc, plural, words, wordsLow, listWords, alone, sentence } from '../fmt.js';
import { head, card, btn, toggle, tag, empty, icbtn, two } from '../ui.js';
import { gb, settle, bad, row, rows, job, loading, memberLock, dayAt, wireCopy, whyFailed } from './box-lib.js';
import { topicPic, withPic } from '../pictures.js';
import { needRows, maintNeeds, maintTitle, wireNeeds, approveHook, hookAttrs, hookWhen, hookWaits, hookBroken, chmodOf, evName as ev, EVENTS } from './box-needs.js';

const JOBS = [
  // id, name, what it looks at, the engine's call, the question before it, its text; KIND says what each one does to the box
  ['doctor', 'Check for problems', 'Broken settings, missing tools and stuck schedules', '/ops/doctor'],
  ['security', 'Security check', 'Keys, open ports and file permissions', '/ops/security-audit'],
  ['skills', 'Update skills', 'New versions of the skills you installed', '/skills/hub/update', 'Update the installed skills?', 'Each skill you installed from the hub moves to its newest version. Skills you wrote yourself are not touched.'],
  ['size', 'Instruction size', 'What each agent sends with every message', '/ops/prompt-size'],
  ['dump', 'Support file', 'Logs and settings for support, keys hidden', '/ops/dump'],
  ['config', 'Settings format', 'Moves settings to the engine\'s newest format', '/ops/config-migrate', 'Move the settings to the newest format?', 'The engine rewrites its settings file in the newest format. A copy of the old file is kept next to it.'],
];
const JOB_PIC = { doctor: 'stethoscope', security: 'shield-check', skills: 'sparkles', size: 'gauge', dump: 'life-buoy', config: 'file-cog' };
const KIND = { skills: 'Changes your skills', config: 'Changes the settings file' }, kindOf = id => KIND[id] || 'Only reads';
// how each job ended last time. The engine keeps no history of these jobs, so this browser remembers the last run it saw.
const LAST = 'aq3-maint-last';
const lastRuns = () => { try { return JSON.parse(localStorage.getItem(LAST) || '{}'); } catch (e) { return {}; } };
const saveRun = (id, ok) => { const l = lastRuns(); l[id] = { at: Date.now(), ok }; try { localStorage.setItem(LAST, JSON.stringify(l)); } catch (e) { /* private mode */ } };

export async function render(A, r, el) {
  await A.css('box');
  if (!A.isAdmin()) { A.bar(''); el.innerHTML = head('Only admins run maintenance', '') + memberLock(); return; }
  const ac = new AbortController(), sig = { signal: ac.signal };
  let stop = null;
  A.bar('');
  el.innerHTML = loading('Maintenance', 'Checking the box');
  const draw = async () => {
    const [cur, ck, hk, au, cron] = await Promise.all([settle(A.h('/curator')), settle(A.h('/ops/checkpoints')), settle(A.h('/ops/hooks')), settle(A.ui('/automations')), A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).catch(() => null)]);
    if (!r.alive()) return;
    const hooks = bad(hk) ? [] : hk.hooks || [], wait = hooks.filter(hookWaits).length, broken = hooks.filter(h => hookBroken(h) && !hookWaits(h)).length, runs = hooks.length - wait - broken;
    const { rows: needs, quiet } = maintNeeds(A, { cron, hooks, au: bad(au) ? null : au });
    const well = !needs.some(n => n.kind === 'tool' || n.kind === 'schedule' || n.kind === 'late');
    const toolSay = bad(au) ? 'aqeelOS did not send the tool check. ' + esc(whyFailed(au.err)) : alone([...quiet.map(q => esc(sentence(q))), well ? 'Every tool server and schedule works.' : ''].filter(Boolean).join(' '));
    const lr = lastRuns();
    // 23 Dec 2026: while no job has run from this browser, one note says so and the column says what each job does to the box;
    // once a job has run, its last result stands there
    const jobs = card('Jobs', `<div class="bx-jobhead" aria-hidden="true"><span>Job</span><span>${Object.keys(lr).length ? 'What it does, or its last result' : 'What it does'}</span><span></span></div>` + rows(JOBS.map(([id, t, say]) => { const l = lr[id];
      return `<div class="bx-row bx-job-row"><div class="bx-v">${withPic(topicPic(JOB_PIC[id] || 'wrench'), two(esc(t), esc(say)))}</div><span class="bx-last">${l ? `${tag(l.ok ? 'Done' : 'Failed', l.ok ? 'pos' : 'neg')}<small>${esc(dayAt(l.at))}</small>` : `<span class="bx-kind">${kindOf(id)}</span>`}</span><span class="bx-acts">${btn('Run', { attrs: `data-job="${id}"` })}</span></div>`; })), { flush: true, right: Object.keys(lr).length ? '' : '<span class="card-note">Not run from here yet</span>' });

    const helpers = card('Helpers', rows([
      row('Skill curator', bad(cur) ? `<span class="bx-text">${esc(alone(whyFailed(cur.err, 'The engine')))}</span>`
        : `<span class="bx-line"><span>${cur.enabled === false ? 'Off in the engine\'s settings' : `Tidies skills aqeelOS made itself, every ${cur.interval_hours || 24} hours.${cur.last_run_at ? ' Last run ' + esc(dayAt(cur.last_run_at)) + '.' : ' Not run yet.'}`}</span><span class="bx-acts">${cur.enabled === false ? '' : toggle(!cur.paused, 'data-cur', 'Skill curator on')}${btn('Run Now', { act: 'cur-run' })}</span></span>`),
      row('Rollback points', bad(ck) ? `<span class="bx-text">${esc(alone(whyFailed(ck.err, 'The engine')))}</span>`
        : `<span class="bx-line"><span>They undo file changes made in chats. ${(ck.sessions || []).length ? `They take ${gb(ck.total_bytes || 0)} for ${plural(ck.sessions.length, 'chat')}.` : 'There are none yet.'}</span>${(ck.sessions || []).length ? `<span class="bx-acts">${btn('Delete Them', { act: 'prune', kind: 'danger-ghost', cls: 'bx-del' })}</span>` : ''}</span>`),
      row('Shell hooks', bad(hk) ? `<span class="bx-text">${esc(alone(whyFailed(hk.err, 'The engine')))}</span>`
        : `<span class="bx-line"><span>${hooks.length ? hooksSay(runs, wait, broken) : 'No hooks yet. A hook runs a command on an event, like after a reply.'}</span><span class="bx-acts">${btn(hooks.length ? 'Manage Hooks' : 'Add a Hook', { act: 'hooks' })}</span></span>`),
      // what aqeelOS repairs by itself: said here when it did something, when all is well, or when the check itself did not answer
      toolSay ? row('Tools and schedules', `<span>${toolSay}</span><small>aqeelOS checks them every few minutes and repairs what breaks by itself</small>`) : '']), { flush: true });

    const [title, line] = maintTitle(needs, bad(hk) || bad(cron) || bad(au));
    el.innerHTML = head(esc(title), esc(line), 'Jobs run in the background and show a live log. Helpers keep skills, rollback points and hooks tidy.')
      + `<div class="bx-side" id="bx-job"></div>` + needRows(A, needs) + jobs + helpers;
  };
  // "One hook runs, one waits for your approval and one does not work."
  const hooksSay = (on, wait, broken) => {
    const l = [on && ['runs', 'run', on], wait && ['waits for your approval', 'wait for your approval', wait], broken && ['does not work', 'do not work', broken]].filter(Boolean)
      .map(([one, many, n], i) => `${i ? wordsLow(n) : words(n) + (n === 1 ? ' hook' : ' hooks')} ${n === 1 ? one : many}`);
    return listWords(l);
  };

  const slot = () => el.querySelector('#bx-job');
  const hooksDrawer = async () => {
    const hk = await settle(A.h('/ops/hooks'));
    const evs = (!bad(hk) && hk.valid_events) || EVENTS;
    // the one that waits for you first, then one that does not work, then the ones that run
    const rank = h => (hookWaits(h) ? 0 : hookBroken(h) ? 1 : 2), hooks = (bad(hk) ? [] : hk.hooks || []).slice().sort((a, b) => rank(a) - rank(b));
    const fix = h => { const c = chmodOf(h); return `The server may not run this file yet. ${c ? `On the server, run ${c}.` : 'Check on the server that the file exists and may run.'}`; };
    const list = bad(hk) ? empty('The hooks did not load', esc(alone(whyFailed(hk.err, 'The engine'))), 'warn', 'cau')
      : hooks.length ? hooks.map(h => `<div class="bx-hook"><span class="two"><span class="bx-hook-n">${esc(hookWhen(h))}${hookWaits(h) ? tag('Waits for you', 'cau') : ''}${hookBroken(h) ? tag('Not working', 'neg') : hookWaits(h) ? '' : tag('On', 'pos')}</span><small class="bx-mono">${esc(h.command)}</small>${hookBroken(h) ? `<small class="bx-bad">${esc(fix(h))}</small>` : ''}</span>${hookWaits(h) ? btn('Approve', { kind: 'dark', cls: 'btn-sm', attrs: hookAttrs(h) }) : ''}${icbtn('trash', 'Remove this hook', { attrs: `data-del-e="${esc(h.event)}" data-del-c="${esc(h.command)}"` })}</div>`).join('')
      : empty('No hooks yet', 'Add one below', 'bolt');
    const dr = A.drawer({ title: 'Shell hooks', sub: 'A hook runs a command on the box when something happens. It does nothing until you approve it.',
      body: `<div>${list}</div>
        <form class="bx-form" id="bx-hook-form"><h4>New hook</h4>
        <label class="field"><span>Event</span><select class="input" name="event">${evs.map(e => `<option value="${esc(e)}">${esc(ev(e))}</option>`).join('')}</select></label>
        <label class="field"><span>Command</span><input class="input mono" name="command" required placeholder="~/hooks/my-hook.sh" autocomplete="off"></label>
        <div class="bx-two"><label class="field"><span>Only for a tool</span><input class="input" name="matcher" placeholder="terminal" autocomplete="off"></label>
        <label class="field"><span>Timeout</span><select class="input" name="timeout">${[10, 30, 60, 120].map(s => `<option value="${s}"${s === 30 ? ' selected' : ''}>${s} seconds</option>`).join('')}</select></label></div>
        <label class="bx-line"><span class="bx-text">I trust this command. Approve it now.</span>${toggle(false, 'data-trust', 'Approve the hook')}</label></form>`,
      foot: `<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn('Add Hook', { act: 'add-hook' })}` });
    dr.querySelector('[data-trust]').addEventListener('click', e => { const s = e.currentTarget; s.setAttribute('aria-checked', String(s.getAttribute('aria-checked') !== 'true')); });
    dr.querySelector('.drawer-body').onclick = async e => {
      const ok = e.target.closest('[data-ok-e]');
      if (ok) { if (await approveHook(A, ok)) { hooksDrawer(); draw(); } return; }
      const d = e.target.closest('[data-del-e]'); if (!d) return;
      if (!await A.confirm({ title: 'Remove this hook?', body: `${ev(d.dataset.delE)}: ${d.dataset.delC}. The agents restart so it stops running. Chats stop for about 25 seconds.`, yes: 'Remove and Restart', no: 'Cancel' })) return;
      if (await A.act(d, () => A.h('/ops/hooks', 'default', { method: 'DELETE', body: { event: d.dataset.delE, command: d.dataset.delC } })) === undefined) return;
      await A.ui('/gateway/restart', { body: {} }).catch(() => {});
      A.toast('Removed. The agents are restarting.'); hooksDrawer(); draw();
    };
    dr.querySelector('[data-act="add-hook"]').onclick = async e => {
      const f = dr.querySelector('#bx-hook-form'); if (!f.reportValidity()) return;
      const v = Object.fromEntries(new FormData(f)), approve = dr.querySelector('[data-trust]').getAttribute('aria-checked') === 'true';
      if (!await A.confirm({ title: 'Add the hook and restart the agents?', body: `${ev(v.event)}, the box runs ${v.command.trim()}. The agents restart so the hook takes effect. Chats stop for about 25 seconds.`, yes: 'Add and Restart', no: 'Cancel', danger: false })) return;
      if (await A.act(e.currentTarget, () => A.h('/ops/hooks', 'default', { body: { event: v.event, command: v.command.trim(), matcher: v.matcher.trim() || undefined, timeout: Number(v.timeout) || undefined, approve } })) === undefined) return;
      await A.ui('/gateway/restart', { body: {} }).catch(() => {});
      A.toast('Hook added. The agents are restarting.'); hooksDrawer(); draw();
    };
  };

  el.addEventListener('click', async e => {
    const j = e.target.closest('[data-job]');
    if (j) {
      const [, t, , path, ask, body] = JOBS.find(x => x[0] === j.dataset.job);
      if (ask && !await A.confirm({ title: ask, body, yes: 'Run', no: 'Cancel', danger: false })) return;
      stop?.(); stop = await job(A, slot(), t, path, {}, ok => { saveRun(j.dataset.job, ok); draw(); });
      return;
    }
    const sw = e.target.closest('[data-cur]');
    if (sw) { const on = sw.getAttribute('aria-checked') !== 'true'; sw.setAttribute('aria-checked', String(on)); if (await A.act(null, () => A.h('/curator/paused', 'default', { method: 'PUT', body: { paused: !on } }), on ? 'The skill curator is on' : 'The skill curator is paused') === undefined) sw.setAttribute('aria-checked', String(!on)); return; }
    const fx = e.target.closest('[data-fix]');
    if (fx) { if (await A.act(fx, () => A.ui('/automations/fix', { body: { agent: fx.dataset.a, server: fx.dataset.fix } }), 'Repairing it. This can take a few minutes.') !== undefined) draw(); return; }
    const rn = e.target.closest('[data-run]');
    if (rn) { if (await A.act(rn, () => A.ui('/automations/run', { body: { agent: rn.dataset.a, job: rn.dataset.run } }), 'The schedule runs now') !== undefined) draw(); return; }
    const hk = e.target.closest('[data-ok-e]'); if (hk) { if (await approveHook(A, hk)) draw(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'cur-run') { stop?.(); stop = await job(A, slot(), 'Skill curator', '/curator/run', {}, () => draw()); }
    if (b.dataset.act === 'prune') {
      if (!await A.confirm({ title: 'Delete the rollback points?', body: 'Chats can no longer roll their file changes back to an earlier point. This cannot be undone.', yes: 'Delete Them', no: 'Cancel' })) return;
      stop?.(); stop = await job(A, slot(), 'Deleting the rollback points', '/ops/checkpoints/prune', {}, () => draw());
    }
    if (b.dataset.act === 'hooks') hooksDrawer();
  }, sig);
  wireNeeds(A, el, sig, { draw: () => r.alive() && draw() });
  wireCopy(A, el, sig);
  await draw();
  return () => { ac.abort(); stop?.(); };
}
