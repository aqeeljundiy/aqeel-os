// AI box, Agents running (boards "05 Before and After", section AI box, approved 23 Dec 2026): the agents that are down and the
// schedules that failed on top, each with its repair; then every other agent's engine with its state, channels and RAM, and Stop,
// Restart and Start for each; Restart All and Stop All on the card; the one-engine migration when it is offered.
// Data: each agent's /hapi/status (gateway_state, gateway_platforms, gateway_shared_with), and the error log of one that could not
// start; /hapi/cron/jobs for schedules that failed; /ui/box for RAM per agent.
// Stop: POST /ui/agent/pause { agent } where the engine can leave one agent out (it stays stopped until Start), else
// POST /hapi/gateway/stop?profile=<agent> (may return an action to follow). Restart or Start: POST /ui/agent/restart
// { agent } (whole: true when the main agent restarts the engine). Restart All: POST /ui/gateway/restart ({ waiting }).
// Migrate: GET /hapi/gateway/migrate/plan, POST /hapi/gateway/migrate (an action). Every one of them asks first.
import { esc, words } from '../fmt.js';
import { brandLogo } from '../cues.js';
import { head, card, btn, icbtn, tag, two, table } from '../ui.js';
import { gb, settle, bad, statuses, pausedOf, agentState, stateTag, channels, ownPlatforms, needCount, banner, cap, follow, job, loading, memberLock, listWords, ring } from './box-lib.js';
import { needRows, agentRows, startReasons, scheduleRows, jobsOf, downTitle, wireNeeds, startAgent, restartAgents } from './box-needs.js';
import { failedNow } from './needs.js';

export async function render(A, r, el) {
  await A.css('box');
  if (!A.isAdmin()) { A.bar(''); el.innerHTML = head('Only admins start and stop agents', '') + memberLock(); return; }
  // Stop All and Restart All stop chats, so they sit on the card, not in the top bar (the phone top bar rule)
  A.bar('');
  el.innerHTML = loading('Agents running', 'Reading the agents\' engines');
  let stopFollow = null, watch = 0, why = {}, whyOf = '';
  const ac = new AbortController(), sig = { signal: ac.signal };
  const draw = async force => {
    const [st, box, plan, cron] = await Promise.all([statuses(A, force), settle(A.ui('/box')), settle(A.h('/gateway/migrate/plan')), settle(A.h('/cron/jobs', 'default', { q: { profile: 'all' } }))]);
    if (!r.alive()) return;
    // why an engine did not start is read once per change, not at every look while an agent starts
    const off = A.agents.filter(a => agentState(st[a]).label === 'Could not start').join();
    if (off !== whyOf) { why = off ? await startReasons(A, st) : {}; whyOf = off; if (!r.alive()) return; }
    const all = A.agents, n = needCount(st);
    if (all.every(a => !st[a])) { el.innerHTML = head('Agents running') + A.fail('the agents\' engines', new Error('No agent sent its state')); return; }
    const ram = Object.fromEntries((!bad(box) && box.agents || []).map(x => [x.agent, x.bytes]));
    const hasRam = Object.keys(ram).length > 0;
    const shared = [...new Set(all.flatMap(a => st[a]?.gateway_shared_with || []).map(String))].filter(a => all.includes(a));
    const jobs = jobsOf(cron), failed = jobs.filter(failedNow), on = all.filter(a => agentState(st[a]).run).length;
    const [title = on === all.length ? (on === 1 ? 'Your agent is running' : `All ${on} agents are running`) : `${on} of ${all.length} agents ${on === 1 ? 'is' : 'are'} running`, line = ''] = downTitle(A, n, failed.length);
    const how = 'Each agent\'s chats, channels and schedules run here. Start, stop and restart ask first, because chats in progress stop.';
    // an agent that is down is a row on top, with everything it can be told to do; the table holds the others
    const need = needRows(A, [...agentRows(A, st, { why, ram, full: true }), ...scheduleRows(A, jobs)]), others = all.filter(a => !agentState(st[a]).needs);
    const failedOf = new Set(failed.map(j => j.profile || j.agent || 'default'));
    const rows = others.map(a => {
      const s = st[a], k = agentState(s), ch = channels(s);
      // round 9: each channel's app logo before the names
      const pl = ownPlatforms(s), lg = on => pl.filter(([, v]) => ((v?.state || v) === 'connected') === on).map(([p]) => brandLogo(p, 16, false).replace('role="img"', 'aria-hidden="true"')).join('');
      const chan = k.busy && k.label === 'Starting' ? (ch.off.length + ch.on.length ? `<span class="bx-chs"><span class="bx-lgs">${lg(true)}${lg(false)}</span><span class="two"><span>${esc(cap(listWords([...ch.on, ...ch.off])))}</span><small>Waiting to start</small></span></span>` : 'Waiting to start')
          : !k.run ? 'Stopped'
            : ch.off.length ? `<span class="bx-chs bx-off"><span class="bx-lgs">${lg(false)}</span><span>${esc(listWords(ch.off))} offline</span></span>` : ch.on.length ? `<span class="bx-chs"><span class="bx-lgs">${lg(true)}</span><span>${esc(cap(listWords(ch.on)))}</span></span>` : 'No channels';
      // a phone says the same without the logos, as one line with the RAM
      const say = k.busy && k.label === 'Starting' ? [cap(listWords([...ch.on, ...ch.off])), 'waiting to start'].filter(Boolean).join(', ').replace(/^w/, 'W') : k.run ? cap(listWords(ch.on)) || 'No channels' : 'Stopped';
      // two fixed slots, so every Stop and every Restart sits in the same place: [Stop] [Restart or Start]
      const stop = btn('Stop', { kind: 'ghost', attrs: `data-stop="${esc(a)}"` });
      const [left, right] = k.label === 'Starting' ? [stop, ''] : k.run ? [stop, btn('Restart', { attrs: `data-restart="${esc(a)}"` })] : ['', btn('Start', { attrs: `data-start="${esc(a)}"` })];
      const st1 = k.run && !k.busy && failedOf.has(a) ? tag('Schedule failed', 'cau') : stateTag(k);
      if (A.phone()) {
        // one action per card: the main one, the rest in its ⋯ menu
        const main = right || left, more = right && left ? [left] : [];
        return `<div class="bx-arow"><div class="bx-line"><span class="bx-agent">${A.av(a, 32)}${two(esc(A.agentName(a)), esc(say) + (a in ram ? ', ' + gb(ram[a]) : ''))}</span>${st1}</div><span class="bx-end">${main}${more.length ? icbtn('more', 'More for ' + A.agentName(a), { attrs: `data-rowmore="${esc(a)}"` }) : ''}<span hidden data-rest="${esc(a)}">${more.join('')}</span></span></div>`;
      }
      const acts = `<span class="bx-slot">${left}</span><span class="bx-slot">${right}</span>`;
      return { c: [
        { h: `<span class="bx-agent">${A.av(a, 32)}${two(esc(A.agentName(a)), esc(A.agentTitle(a)))}</span>`, v: A.agentName(a) },
        // round 3: where the table hides its Channels column (768), the channels show under the state instead
        { h: `${st1}<small class="bx-ch-t">${chan}</small>`, v: st1.replace(/<[^>]+>/g, '') },
        { h: chan },
        ...(hasRam ? [{ h: a in ram ? gb(ram[a]) : '—', v: ram[a] || 0 }] : []),
        { h: `<span class="bx-end bx-slots">${acts}</span>` }] };
    });
    const offer = !bad(plan) && !plan.already_multiplexed && (plan.profiles || []).length > 1 && (plan.eligible || (plan.blockers || []).length);
    const migrate = offer ? card('Run every agent from one engine', `<p class="bx-text">Each agent runs its own engine now. One engine for all of them uses less RAM. Chats stop for about a minute while the agents move.${(plan.blockers || []).map(b => ' ' + esc(String(b.message || b).replace(/\.?$/, '.'))).join('')}</p>`,
      { right: btn('Migrate', { act: 'migrate', attrs: plan.eligible ? '' : 'disabled title="The text beside it says what comes first"' }) }) : '';
    const sharedNote = shared.length > 1 ? banner('blue', 'note', `One engine runs ${esc(listWords(shared.map(A.agentName)))}. Stopping it stops all ${words(shared.length).toLowerCase()}.`) : '';
    const name = others.length === all.length ? 'Every agent\'s engine' : others.length === 1 ? 'The other engine' : `The other ${words(others.length).toLowerCase()} engines`;
    el.innerHTML = head(esc(title), esc(line), how) + `<div class="bx-side" id="bx-job"></div>` + need + sharedNote
      + card(others.length ? name : 'All engines at once', !others.length ? '' : A.phone() ? `<div class="bx-alist">${rows.join('')}</div>` : table([{ l: 'Agent', sort: 'text', cls: 'bx-c-agent' }, { l: 'State', sort: 'text', cls: 'bx-c-state' }, { l: 'Channels', mid: 1 }, ...(hasRam ? [{ l: 'RAM', end: 1, sort: 'num', cls: 'bx-c-ram' }] : []), { l: '', end: 1, cls: 'bx-c-acts' }], rows, { cls: 'bx-run' }),
        { flush: true, right: `<span class="bx-acts">${btn('Restart All', { icon: 'refresh', act: 'restart-all', cls: 'btn-sm' })}${icbtn('more', 'Stop every agent', { act: 'all-more' })}</span>`, foot: `<span>Schedules wait while an agent is stopped and run when it starts again${hasRam ? '' : '. The box did not send how much RAM each agent uses.'}</span>` }) + migrate;
    A.wire(el);
    // while an agent starts or stops, read again every 4 seconds
    clearTimeout(watch);
    if (all.some(a => agentState(st[a]).busy)) watch = setTimeout(() => r.alive() && draw(), 4000);
  };

  // a restart's progress: the agents' real states, read every 3 seconds until they run again
  const progress = (label, who) => {
    const slot = el.querySelector('#bx-job'); if (!slot) return;
    const t0 = Date.now(), lines = [];
    slot.innerHTML = `<section class="card bx-job"><div class="bx-job-top">${ring()}<b>${esc(label)}</b><span class="bx-secs num">0 s</span></div><pre class="bx-log" role="log" aria-live="polite">Asked the engine to restart</pre></section>`;
    const log = slot.querySelector('.bx-log'), secs = slot.querySelector('.bx-secs');
    let seen = false;
    const tick = async () => {
      if (!slot.isConnected || !r.alive()) return;
      secs.textContent = Math.round((Date.now() - t0) / 1000) + ' s';
      const st = await statuses(A, true);
      const say = who.map(a => { const k = agentState(st[a]); return `${A.agentName(a)}: ${k.label.toLowerCase()}${k.run && channels(st[a]).on.length ? ', ' + listWords(channels(st[a]).on) + ' online' : ''}`; }).join('\n');
      if (say !== lines.at(-1)) { lines.push(say); log.textContent = 'Asked the engine to restart.\n' + lines.join('\n'); log.scrollTop = log.scrollHeight; }
      const down = who.some(a => !agentState(st[a]).run || agentState(st[a]).busy);
      if (down) seen = true;
      if ((seen || Date.now() - t0 > 20000) && !down) { slot.querySelector('.bx-ring').outerHTML = '<span class="bx-done"></span>'; slot.querySelector('b').textContent = label.replace(/\.$/, '') + ', done'; slot.querySelector('.bx-job-top').classList.add('ok'); draw(); return; }
      if (Date.now() - t0 > 300000) { slot.querySelector('b').textContent = 'Still not back after 5 minutes. See the log.'; return; }
      setTimeout(tick, 3000);
    };
    setTimeout(tick, 3000);
  };

  el.addEventListener('click', async e => {
    const rm = e.target.closest('[data-rowmore]');
    if (rm) { const rest = [...el.querySelectorAll(`[data-rest="${CSS.escape(rm.dataset.rowmore)}"] > *`)]; A.popover(rm, rest.map(x => ({ label: x.textContent.trim(), danger: !!x.dataset.stop, run: () => x.click() }))); return; }
    const all = e.target.closest('[data-act="restart-all"],[data-act="all-more"]');
    if (all) { if (all.dataset.act === 'all-more') A.popover(all, [{ label: 'Stop All', icon: 'pause', danger: true, run: () => onBar('stop-all', null) }]); else onBar('restart-all', all); return; }
    const b = e.target.closest('[data-stop],[data-restart],[data-start],[data-act="migrate"]'); if (!b) return;
    if (b.dataset.stop) {
      const a = b.dataset.stop, name = A.agentName(a), [st, pz] = await Promise.all([A.h('/status', a).catch(() => null), pausedOf(A)]);
      const sh = (st?.gateway_shared_with || []).map(String).filter(x => A.agents.includes(x));
      const many = sh.length > 1;
      if (many && a !== 'default' && pz.can) {
        if (!await A.confirm({ title: `Stop ${name}?`, body: 'Its channels, schedules and chats stop until you start it again. Nothing is deleted. The other agents keep running.', yes: `Stop ${name}`, no: 'Cancel' })) return;
        if (await A.act(b, () => A.ui('/agent/pause', { body: { agent: a } }), `${name} is stopped`) !== undefined) setTimeout(() => r.alive() && draw(true), 1500);
        return;
      }
      if (!await A.confirm({ title: many ? 'Stop the shared engine?' : `Stop ${name}?`, body: many ? `One engine runs ${listWords(sh.map(A.agentName))}. Their channels, schedules and chats stop until you start them again.` : 'Its channels, schedules and chats stop until you start it again. A reply in progress ends where it is.', yes: many ? 'Stop all ' + words(sh.length).toLowerCase() : `Stop ${name}`, no: 'Cancel' })) return;
      const j = await A.act(b, () => A.h('/gateway/stop', a, { method: 'POST', body: {} }));
      if (j === undefined) return;
      if (j && j.name) { stopFollow?.(); stopFollow = follow(A, el.querySelector('#bx-job'), `Stopping ${name}`, j.name, () => draw()); }
      else { A.toast(`${name} is stopping`); setTimeout(() => r.alive() && draw(), 2500); }
      return;
    }
    if (b.dataset.restart || b.dataset.start) {
      const a = b.dataset.restart || b.dataset.start, name = A.agentName(a), start = !!b.dataset.start;
      const j = await startAgent(A, b, a, start);
      if (j === undefined) return;
      progress(`${start ? 'Starting' : 'Restarting'} ${j?.whole ? 'every agent' : name}`, j?.whole ? A.agents : [a]);
      return;
    }
    if (b.dataset.act === 'migrate') {
      if (!await A.confirm({ title: 'Run every agent from one engine?', body: 'All agents move to one engine. Chats stop for about a minute while they move, and channels reconnect by themselves.', yes: 'Migrate', no: 'Cancel', danger: false })) return;
      stopFollow?.(); stopFollow = await job(A, el.querySelector('#bx-job'), 'Moving the agents to one engine', '/gateway/migrate', {}, () => draw());
    }
  }, sig);
  const onBar = async (act, b) => {
    if (act === 'restart-all') {
      const j = await restartAgents(A, b); if (j === undefined) return;
      progress('Restarting every agent', A.agents);
    }
    if (act === 'stop-all') {
      if (!await A.confirm({ title: 'Stop every agent?', body: 'Channels, schedules and chats stop for every agent until you start them again. Replies in progress end where they are.', yes: 'Stop All', no: 'Cancel' })) return;
      const st = await statuses(A, true);
      const on = A.agents.filter(a => agentState(st[a]).run);
      // agents that share one engine are stopped with one request; one each made the engine refuse the rest, and the press looked failed
      const engines = new Set(on.map(a => { const sh = (st[a]?.gateway_shared_with || []).map(String); return sh.length > 1 ? (sh.includes('default') ? 'default' : sh[0]) : a; }));
      const res = await A.act(b, () => Promise.all([...engines].map(a => A.h('/gateway/stop', a, { method: 'POST', body: {} }))));
      if (res === undefined) return;
      A.toast(on.length ? `Stopping ${words(on.length).toLowerCase()} agent${on.length > 1 ? 's' : ''}` : 'Every agent was already stopped');
      setTimeout(() => r.alive() && draw(), 2500);
    }
  };
  wireNeeds(A, el, sig, { draw: force => r.alive() && draw(force), progress });
  await draw();
  return () => { ac.abort(); clearTimeout(watch); stopFollow?.(); };
}
