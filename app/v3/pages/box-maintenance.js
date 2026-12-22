// AI box, Maintenance (board "Apps9 aqeelOS Box Maintenance"): six jobs that run in the background with a live log, three
// helpers (skill curator, checkpoints, shell hooks), and the tools and schedules aqeelOS fixes by itself or brings to you.
// Data: POST /hapi/ops/doctor, /ops/security-audit, /skills/hub/update, /ops/prompt-size, /ops/dump, /ops/config-migrate (each
// an action followed at /hapi/actions/<name>/status); /hapi/curator, PUT /curator/paused, POST /curator/run;
// /hapi/ops/checkpoints, POST /ops/checkpoints/prune; /hapi/ops/hooks, POST and DELETE /ops/hooks then POST /ui/gateway/restart;
// /ui/automations, POST /ui/automations/fix { agent, server }, POST /ui/automations/run { agent, job }.
import { esc, plural, words } from '../fmt.js';
import { head, card, btn, toggle, tag, empty, icbtn, two } from '../ui.js';
import { gb, settle, bad, row, rows, sub, banner, job, skel, memberLock, dayAt, cap, listWords } from './box-lib.js';

const JOBS = [
  ['doctor', 'Check for problems.', 'Broken settings, missing tools and stuck schedules.', '/ops/doctor'],
  ['security', 'Security check.', 'Keys, open ports and file permissions.', '/ops/security-audit'],
  ['skills', 'Update skills.', 'New versions of the skills you installed.', '/skills/hub/update', 'Update the installed skills?', 'Each skill you installed from the hub moves to its newest version. Skills you wrote yourself are not touched.'],
  ['size', 'Instruction size.', 'What each agent sends with every message.', '/ops/prompt-size'],
  ['dump', 'Support file.', 'Logs and settings for support, keys hidden.', '/ops/dump'],
  ['config', 'Settings format.', 'Moves settings to the engine\'s newest format.', '/ops/config-migrate', 'Move the settings to the newest format?', 'The engine rewrites its settings file in the newest format. A copy of the old file is kept next to it.'],
];
const EV = { post_llm_call: 'After a reply', pre_llm_call: 'Before a reply', pre_tool_call: 'Before a tool runs', post_tool_call: 'After a tool runs', on_error: 'On an error', on_session_start: 'When a chat starts', on_session_end: 'When a chat ends' };
const ev = e => EV[e] || cap(String(e).replace(/_/g, ' '));
// how each job ended last time. The engine keeps no history of these jobs, so this browser remembers the last run it saw.
const LAST = 'aq3-maint-last';
const lastRuns = () => { try { return JSON.parse(localStorage.getItem(LAST) || '{}'); } catch (e) { return {}; } };
const saveRun = (id, ok) => { const l = lastRuns(); l[id] = { at: Date.now(), ok }; try { localStorage.setItem(LAST, JSON.stringify(l)); } catch (e) { /* private mode */ } };

export async function render(A, r, el) {
  await A.css('box');
  if (!A.isAdmin()) { A.bar(''); el.innerHTML = head('Only admins run maintenance.', '') + memberLock(); return; }
  const ac = new AbortController(), sig = { signal: ac.signal };
  let stop = null, hooksNow = null;
  A.bar('');
  el.innerHTML = skel(1);
  const draw = async () => {
    const [cur, ck, hk, au, cron] = await Promise.all([settle(A.h('/curator')), settle(A.h('/ops/checkpoints')), settle(A.h('/ops/hooks')), settle(A.ui('/automations')), A.h('/cron/jobs', 'default', { q: { profile: 'all' } }).catch(() => null)]);
    if (!r.alive()) return;
    hooksNow = hk;
    const hooks = bad(hk) ? [] : hk.hooks || [], wait = hooks.filter(h => (h.allowed ?? h.approved) === false).length;

    // tools and schedules that need someone
    const fix = [];
    if (!bad(au)) {
      for (const a of au.agents || []) {
        for (const s of a.servers || []) {
          const name = esc(s.label || s.name), who = esc(a.name || A.agentName(a.agent));
          if (s.state === 'repaired') fix.push([`${name} for ${who} stopped answering. aqeelOS fixed it${s.repairedAt ? ' ' + esc(dayAt(s.repairedAt)) : ''}.`, tag('Fixed', 'pos')]);
          else if (s.state === 'fixing') fix.push([`${name} for ${who} is being fixed now.`, tag('Fixing', 'blue')]);
          else if (s.state === 'signin') fix.push([`${name} for ${who} needs a new sign-in, so its tools are off.`, btn('Sign In', { href: A.href('abilities', 'logins') })]);
          else if (s.state === 'broken') fix.push([`${name} for ${who} does not start${s.reason ? ': ' + esc(String(s.reason).replace(/\.$/, '')) : ''}.`, btn('Fix Now', { attrs: `data-fix="${esc(s.name)}" data-a="${esc(s.agent || a.agent)}"` })]);
        }
        for (const j of a.jobs || []) fix.push([`The schedule ${esc(j.name)} failed${j.at ? ' ' + esc(dayAt(j.at)) : ''} because a tool was missing${j.reason ? ': ' + esc(String(j.reason).replace(/\.$/, '')) : ''}.`, j.offer ? btn('Run Now', { attrs: `data-run="${esc(j.id)}" data-a="${esc(j.agent || a.agent)}"` }) : '']);
      }
      // round 4: the schedules' clock running behind, as Schedules shows it (the same 200 s rule), comes first: every schedule waits on it
      const late = (cron?.jobs || (Array.isArray(cron) ? cron : [])).find(j => j && j.enabled !== false && j.scheduler_heartbeat_age_s > 200);
      if (late) fix.unshift([`The schedules' clock is ${Math.round(late.scheduler_heartbeat_age_s / 60)} minutes behind, so schedules start late. A restart sets it right.`, btn('Open Schedules', { href: A.href('automations', 'schedules') })]);
      // a schedule whose last run failed, as Schedules shows it, unless the tool check already named it
      const named = new Set((au.agents || []).flatMap(a => (a.jobs || []).map(j => j.name)));
      for (const j of (cron?.jobs || cron || []).filter?.(j => (j.last_status === 'error' || j.last_error || j.state === 'error') && !named.has(j.name)) || [])
        fix.push([`The schedule ${esc(String(j.name || 'Untitled').replace(/^\s*\[[^\]]*\]\s*/, '').replace(/\.$/, ''))} failed its last run${j.last_error ? ': ' + esc(String(j.last_error).replace(/\.$/, '')) : ''}.`, btn('Open', { href: A.href('automations', 'schedules', j.id) })]);
      for (const v of au.venvs || []) if (v.state !== 'ok') fix.push([`The Python folder ${esc(v.dir.split('/').slice(-2).join('/'))} ${v.state === 'repaired' ? 'was fixed' : 'is broken'}${v.why ? ': ' + esc(String(v.why).replace(/\.$/, '')) : ''}.`, v.state === 'broken' ? btn('Fix Now', { attrs: `data-fix="${esc(v.dir)}" data-a="default"` }) : tag('Fixed', 'pos')]);
    }

    const open = fix.filter(f => !/Fixed|Fixing/.test(f[1])).length;
    // round 4: the heading led with a shell hook while a client report had failed; what is broken comes first
    const hookLine = wait ? `${words(wait)} shell hook${wait > 1 ? 's wait' : ' waits'} for approval.` : '';
    const title = open ? `${words(open)} ${open === 1 ? 'tool or schedule needs' : 'tools or schedules need'} you.${hookLine ? ' ' + hookLine : ''}` : hookLine || 'The box is tidy.';
    const lr = lastRuns();
    const jobs = card('Jobs.', `<div class="bx-jobhead" aria-hidden="true"><span>Job</span><span>Last result</span><span></span></div>` + rows(JOBS.map(([id, t, say]) => { const l = lr[id];
      return `<div class="bx-row bx-job-row"><div class="bx-v">${two(esc(t), esc(say))}</div><span class="bx-last">${l ? `${tag(l.ok ? 'Done' : 'Failed', l.ok ? 'pos' : 'neg')}<small>${esc(dayAt(l.at))}</small>` : '<small>Not run from here yet</small>'}</span><span class="bx-acts">${btn('Run', { attrs: `data-job="${id}"` })}</span></div>`; })), { flush: true });

    const helpers = card('Helpers.', rows([
      row('Skill curator', bad(cur) ? `<span class="bx-text">${esc(cur.err?.message || 'The engine did not answer.')}</span>`
        : `<span class="bx-line"><span>${cur.enabled === false ? 'Off in the engine\'s settings.' : `Tidies skills aqeelOS made itself, every ${cur.interval_hours || 24} hours.${cur.last_run_at ? ' Last run ' + esc(dayAt(cur.last_run_at)) + '.' : ' Not run yet.'}`}</span><span class="bx-acts">${cur.enabled === false ? '' : toggle(!cur.paused, 'data-cur', 'Skill curator on')}${btn('Run Now', { act: 'cur-run' })}</span></span>`),
      row('Checkpoints', bad(ck) ? `<span class="bx-text">${esc(ck.err?.message || 'The engine did not answer.')}</span>`
        : `<span class="bx-line"><span>Rollback points for chats' file changes: ${gb(ck.total_bytes || 0)} in ${plural((ck.sessions || []).length, 'chat')}.</span><span class="bx-acts">${btn('Prune', { act: 'prune', attrs: (ck.sessions || []).length ? '' : 'disabled' })}</span></span>`),
      row('Shell hooks', bad(hk) ? `<span class="bx-text">${esc(hk.err?.message || 'The engine did not answer.')}</span>`
        : `<span class="bx-line"><span>${hooks.length ? `${plural(hooks.length, 'hook')} run${hooks.length === 1 ? 's' : ''} commands on events.${wait ? ` ${words(wait)} wait${wait === 1 ? 's' : ''} for approval.` : ''}` : 'No hooks yet. A hook runs a command on an event, like after a reply.'}</span><span class="bx-acts">${wait ? btn('Approve', { kind: 'dark', act: 'hooks' }) : ''}${btn('Manage', { act: 'hooks' })}</span></span>`)]), { flush: true });

    const tools = card('Tools and schedules.', bad(au) ? empty('aqeelOS did not send the tool check.', esc(au.err?.message || ''), 'bolt', 'cau')
      : fix.length ? rows(fix.map(([say, end]) => `<div class="bx-row bx-fix"><div class="bx-v"><span class="bx-line"><span>${say}</span>${end}</span></div></div>`))
        : empty('Every tool server and schedule works.', 'aqeelOS checks them every few minutes and fixes what breaks by itself.', 'check', 'pos'), { flush: true });

    el.innerHTML = head(esc(title), 'Jobs here run in the background and show a live log. Helpers keep skills, rollback points and hooks tidy, and broken tools and schedules are fixed or brought to you.')
      + `<div class="bx-side" id="bx-job"></div>` + jobs + helpers + tools;
  };

  const slot = () => el.querySelector('#bx-job');
  const hooksDrawer = async () => {
    const hk = await settle(A.h('/ops/hooks'));
    const hooks = bad(hk) ? [] : hk.hooks || [], evs = (!bad(hk) && hk.valid_events) || Object.keys(EV);
    const list = hooks.length ? hooks.map(h => `<div class="bx-hook">${two(esc(ev(h.event) + (h.matcher ? ', for ' + h.matcher : '')), esc(h.command))}${(h.allowed ?? h.approved) === false ? btn('Approve', { cls: 'btn-sm', attrs: `data-ok-e="${esc(h.event)}" data-ok-c="${esc(h.command)}" data-ok-m="${esc(h.matcher || '')}"` }) : ''}${h.executable === false ? tag('Cannot run', 'neg') : ''}${icbtn('trash', 'Remove this hook', { attrs: `data-del-e="${esc(h.event)}" data-del-c="${esc(h.command)}"` })}</div>`).join('')
      : empty('No hooks yet.', 'Add one below.', 'bolt');
    const dr = A.drawer({ title: 'Shell hooks.', sub: 'A hook runs a command on the box when something happens, like after a reply.',
      body: `<div class="bx-drawer-stack">${banner('cau', 'warn', 'Hooks run commands on the box. A hook does nothing until it is approved.')}<div>${list}</div></div>
        <form class="bx-form" id="bx-hook-form"><h4>New hook.</h4>
        <label class="field"><span>Event</span><select class="input" name="event">${evs.map(e => `<option value="${esc(e)}">${esc(ev(e))}</option>`).join('')}</select></label>
        <label class="field"><span>Command</span><input class="input mono" name="command" required placeholder="~/hooks/my-hook.sh" autocomplete="off"></label>
        <div class="bx-two"><label class="field"><span>Only for a tool</span><input class="input" name="matcher" placeholder="terminal" autocomplete="off"></label>
        <label class="field"><span>Timeout</span><select class="input" name="timeout">${[10, 30, 60, 120].map(s => `<option value="${s}"${s === 30 ? ' selected' : ''}>${s} seconds</option>`).join('')}</select></label></div>
        <label class="bx-line"><span class="bx-text">I trust this command. Approve it now.</span>${toggle(false, 'data-trust', 'Approve the hook')}</label></form>`,
      foot: btn('Add Hook', { kind: 'dark', act: 'add-hook' }) });
    dr.querySelector('[data-trust]').addEventListener('click', e => { const s = e.currentTarget; s.setAttribute('aria-checked', String(s.getAttribute('aria-checked') !== 'true')); });
    dr.querySelector('.drawer-body').onclick = async e => {
      const ok = e.target.closest('[data-ok-e]');
      if (ok) {
        if (!await A.confirm({ title: 'Approve this hook?', body: `${ev(ok.dataset.okE)}, the box runs ${ok.dataset.okC}. The agents restart so it takes effect. Chats stop for about 25 seconds.`, yes: 'Approve and Restart', no: 'Cancel', danger: false })) return;
        if (await A.act(ok, () => A.h('/ops/hooks', 'default', { body: { event: ok.dataset.okE, command: ok.dataset.okC, matcher: ok.dataset.okM || undefined, approve: true } })) === undefined) return;
        await A.ui('/gateway/restart', { body: {} }).catch(() => {});
        A.toast('Approved. The agents are restarting.'); hooksDrawer(); draw(); return;
      }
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
    if (sw) { const on = sw.getAttribute('aria-checked') !== 'true'; sw.setAttribute('aria-checked', String(on)); if (await A.act(null, () => A.h('/curator/paused', 'default', { method: 'PUT', body: { paused: !on } }), on ? 'The skill curator is on.' : 'The skill curator is paused.') === undefined) sw.setAttribute('aria-checked', String(!on)); return; }
    const fx = e.target.closest('[data-fix]');
    if (fx) { if (await A.act(fx, () => A.ui('/automations/fix', { body: { agent: fx.dataset.a, server: fx.dataset.fix } }), 'Fixing it. This can take a few minutes.') !== undefined) draw(); return; }
    const rn = e.target.closest('[data-run]');
    if (rn) { if (await A.act(rn, () => A.ui('/automations/run', { body: { agent: rn.dataset.a, job: rn.dataset.run } }), 'The schedule runs now.') !== undefined) draw(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'cur-run') { stop?.(); stop = await job(A, slot(), 'Skill curator.', '/curator/run', {}, () => draw()); }
    if (b.dataset.act === 'prune') {
      if (!await A.confirm({ title: 'Prune the checkpoints?', body: 'The rollback points are deleted. Chats can no longer roll their file changes back to an earlier point.', yes: 'Prune', no: 'Cancel' })) return;
      stop?.(); stop = await job(A, slot(), 'Pruning the checkpoints.', '/ops/checkpoints/prune', {}, () => draw());
    }
    if (b.dataset.act === 'hooks') hooksDrawer();
  }, sig);
  await draw();
  return () => { ac.abort(); stop?.(); };
}
