// AI box, Overview (board "Apps9 aqeelOS Box Overview", phones.png): how much room the box has, what uses its RAM, each
// agent's share, the six parts of the box with their state, and the box's own facts.
// Data: the engine's /system/stats (CPU, memory, disk, up time, versions); /ui/box (admins: the box's own memory against its
// limit, what uses it, RAM per agent, screens awake); each agent's /status; /ui/engine-updates and /hermes/update/check;
// /ui/backups; /hapi/ops/hooks; /ui/ssh-keys (owner only); /ui/install (time zone).
import { icon } from '../icons.js';
import { esc, pct as pc, dm, words } from '../fmt.js';
import { head, stats, card, tag, icbtn, meter, empty } from '../ui.js';
import { gb, gbOf, settle, bad, statuses, agentState, needLine, needCount, relAt, upFor, strip, facts, skel, memberLock, cap, loop, plainErr } from './box-lib.js';

export async function render(A, r, el) {
  await A.css('box');
  if (!A.isAdmin()) { A.bar(''); el.innerHTML = head('The AI box is for admins.', 'An admin starts, stops and updates the box and its agents.') + memberLock(); return; }
  A.bar('');
  el.innerHTML = skel(2);
  const [sys, box, st, eu, chk, bk, hooks, ssh, inst] = await Promise.all([
    settle(A.h('/system/stats', 'default', { fresh: true })), settle(A.ui('/box')), statuses(A).catch(() => ({})),
    settle(A.ui('/engine-updates')), settle(A.h('/hermes/update/check')), settle(A.ui('/backups')),
    settle(A.h('/ops/hooks')), settle(A.ui('/ssh-keys')), settle(A.ui('/install'))]);
  if (!r.alive()) return;
  if (bad(sys) && bad(box)) { el.innerHTML = head('The AI box did not answer.', 'Neither the engine nor aqeelOS sent the box\'s numbers.') + A.fail('the AI box', sys.err || box.err); return; }

  const mem = !bad(box) && box.memory && box.memory.limit ? box.memory : null, sm = sys.memory || {}, dk = sys.disk || {};
  const memPct = mem ? mem.used / mem.limit : sm.total ? sm.used / sm.total : NaN, diskPct = dk.total ? dk.used / dk.total : NaN;
  const tight = [memPct > 0.85 && 'RAM', diskPct > 0.85 && 'disk'].filter(Boolean);
  const n = needCount(st);
  // no numbers at all: say so, never "room to spare" over a row of dashes
  const blind = !Number.isFinite(memPct) && !Number.isFinite(diskPct);
  const room = blind ? 'The box did not send its numbers' : tight.length ? `The box is short of ${tight.join(' and ')}` : 'The box has room to spare';
  const title = `${room}${n ? `, and ${words(n).toLowerCase()} agent${n > 1 ? 's' : ''} ${n > 1 ? 'need' : 'needs'} you` : ''}.`;
  const last = !bad(bk) && bk.last;
  const subBits = [needLine(A, st),
    Number.isFinite(memPct) ? `Memory is at ${pc(memPct)} of its ${gb(mem ? mem.limit : sm.total)}.` : '',
    last && last.at ? (last.ok ? `The last backup finished ${relAt(last.at)}.` : `The last backup, from ${relAt(last.at)}, did not finish.`) : ''];

  const cpuSub = [Number.isFinite(sys.cpu_percent) && Math.round(sys.cpu_percent) + '% used', sys.load_avg && Number.isFinite(sys.load_avg[0]) && 'load ' + sys.load_avg[0].toFixed(1)].filter(Boolean).join(', ');
  const up = sys.uptime_seconds, since = Number.isFinite(up) ? Date.now() - up * 1000 : NaN;
  const strp = strip(stats([
    { k: 'CPU', v: sys.cpu_count ? `${sys.cpu_count} cores` : '—', sub: esc(cap(cpuSub)) },
    { k: 'RAM', v: mem ? gbOf(mem.used, mem.limit) : gbOf(sm.used, sm.total), sub: mem && isFinite(memPct) ? `${Math.round(memPct * 100)}% of its limit` : 'The whole server', tone: memPct > 0.9 ? 'neg' : memPct > 0.85 ? 'cau' : '' },
    { k: 'Disk', v: gbOf(dk.used, dk.total), sub: Number.isFinite(dk.free) ? gb(dk.free) + ' free' : '', tone: diskPct > 0.9 ? 'neg' : diskPct > 0.85 ? 'cau' : '' },
    { k: 'Up for', v: upFor(up), sub: Number.isFinite(since) ? 'Since the restart on ' + dm(since) : '' }]));

  // what uses the box's RAM
  const parts = !bad(box) && Array.isArray(box.parts) ? box.parts : [];
  const of = mem ? mem.limit : sm.total;
  const kills = mem && mem.oom_kills;
  const ramCard = card('What uses RAM.', bad(box)
    ? empty('The box did not say what uses its RAM.', esc(plainErr(box.err, 'The box')), 'cpu', 'cau')
    : parts.length ? `<div class="bx-meters"><p>Near the limit the box stops the biggest program, often a browser or a reply in progress.${kills ? ` It has done that ${kills === 1 ? 'once' : kills === 2 ? 'twice' : kills + ' times'} since the box started.` : ''}</p>${parts.slice(0, 6).map(p => meter(esc(p.name), gb(p.bytes), '', of ? p.bytes / of : 0)).join('')}</div>`
      // no breakdown: show the same total as the RAM tile, and say plainly why there is no list by program
      : sm.total ? `<div class="bx-meters"><p>The box sent only its total, not what each program uses. A list by program needs the box to run aqeelOS under its own memory limit.</p>${meter('In use', gb(sm.used), 'of ' + gb(sm.total), sm.used / sm.total)}${Number.isFinite(sm.available) ? meter('Free', gb(sm.available), '', sm.available / sm.total, 'pos') : ''}</div>`
      : empty('The box did not send its memory parts.', 'Read the box again in a minute. aqeelOS reads them from the box\'s memory limit.', 'cpu'),
  { right: mem ? `<span class="card-note">${gb(mem.limit)} of its own</span>` : '' });

  // each agent's share
  const awake = (!bad(box) && box.screens && box.screens.awake) || {};
  const nAwake = Object.keys(awake).length;
  const ag = !bad(box) && Array.isArray(box.agents) ? box.agents.filter(x => A.agents.includes(x.agent)) : [];
  const top = Math.max(...ag.map(x => x.bytes), 1);
  const agentCard = card('RAM per agent.', ag.length
    ? `<div class="bx-meters"><p>What each agent with its own user runs: its screen, its Chrome and its commands. A screen sleeps when nobody uses it.</p>${ag.map(x => {
      const s = agentState(st[x.agent]);
      const say = [A.agentName(x.agent), awake[x.agent] != null && 'screen awake', s.busy && s.label.toLowerCase()].filter(Boolean).join(', ');
      return meter(esc(say), gb(x.bytes), '', of ? x.bytes / of : x.bytes / top);
    }).join('')}</div>`
    : empty('No agent runs as its own user yet.', bad(box) ? esc(plainErr(box.err, 'The box')) : 'Agents with their own user show their RAM here.', 'users'),
  { right: nAwake ? `<span class="card-note">${words(nAwake)} screen${nAwake > 1 ? 's' : ''} awake</span>` : '' });

  // the six parts of the box
  const on = A.agents.filter(a => agentState(st[a]).run).length;
  const upd = (() => {
    if (!bad(eu) && eu.running) return ['Updating to ' + esc(eu.running.to || 'a new version') + '.', tag('Updating', 'blue')];
    if (!bad(eu) && eu.tonight) return [esc(eu.tonight.to || eu.tonight.version || 'An update') + ' waits for tonight.', tag('Tonight', 'blue')];
    if (!bad(chk) && chk.update_available) return [esc(chk.latest_version || 'A new version') + ' is ready.', tag('Ready', 'blue')];
    if (!bad(chk) && chk.current_version) return ['Up to date at ' + esc(chk.current_version) + '.', tag('Up to date', 'pos')];
    return ['Could not check for updates.', tag('Not checked', 'grey')];
  })();
  const bkp = bad(bk) ? ['Could not read the backups.', tag('Not read', 'grey')]
    : bk.running ? ['A backup is running now.', tag('Running', 'blue')]
      : !last || !last.at ? ['No backup yet.', tag('None yet', 'cau')]
        : last.ok ? [`Last one at ${relAt(last.at)}${last.size ? ', ' + gb(last.size) : ''}.`, tag('Safe', 'pos')]
          : [`The last one, at ${relAt(last.at)}, failed.`, tag('Failed', 'neg')];
  const hk = bad(hooks) ? [] : hooks.hooks || [];
  const waiting = hk.filter(h => (h.allowed ?? h.approved) === false).length;
  const mnt = waiting ? [`${words(waiting)} shell hook${waiting > 1 ? 's wait' : ' waits'} for approval.`, tag(`${waiting} to approve`, 'cau')] : ['Jobs and helpers that keep the box tidy.', ''];
  const keys = !bad(ssh) && Array.isArray(ssh.keys) ? ssh.keys.length : null;
  const acc = keys == null ? [ssh.err?.status === 403 ? 'Only the owner sees the SSH keys.' : 'Could not read the SSH keys.', tag('Main admin only', 'grey')]
    : [keys ? `${words(keys)} key${keys > 1 ? 's' : ''} can sign in.` : 'No key can sign in.', keys ? tag(`${keys} key${keys === 1 ? '' : 's'}`, 'grey') : '']; // round 3: no 0 chip, the sentence says it
  const PARTS = [
    ['running', 'users', 'Agents running', [`${words(on)} of ${words(A.agents.length).toLowerCase()} ${on === 1 ? 'is' : 'are'} on.`, n ? tag(`${n} need${n > 1 ? '' : 's'} you`, 'cau') : tag('All fine', 'pos')]],
    ['updates', 'refresh', 'Updates', upd],
    ['backups', 'folder', 'Backups', bkp],
    ['maintenance', 'settings', 'Maintenance', mnt],
    ['access', 'lock', 'Access', acc],
    ['console', 'terminal', 'Console', ['Engine commands, for admins.', tag('Admins', 'grey')]]];
  const partsCard = card('The parts of the AI box.', `<nav class="bx-parts" aria-label="The parts of the AI box">${PARTS.map(([id, ic, name, [say, t]]) =>
    `<a class="bx-part" href="${A.href('box', id)}">${icon(ic)}<span>${name}</span><span class="bx-say">${say}</span><span>${t}</span>${icon('right')}</a>`).join('')}</nav>`, { flush: true });

  // the box's own facts
  const tz = !bad(inst) && (inst.timezone?.zone || inst.timezone) ;
  const addr = [!bad(ssh) && ssh.host, location.hostname].find(h => h && !loop(h));
  const aboutCard = card('About this box.', bad(sys) ? empty('The engine did not send the box\'s facts.', esc(plainErr(sys.err, 'The engine')), 'server', 'cau')
    : `<div class="bx-pad">${facts([
      sys.hostname && ['Name', esc(sys.hostname)],
      addr && ['Address', esc(addr)],
      sys.arch && ['Chip', esc(sys.arch)],
      sys.python_version && ['Python', esc([sys.python_version, sys.python_impl].filter(Boolean).join(', '))],
      (sys.hermes_version || chk.current_version) && ['Engine', 'aqeelOS engine ' + esc(String(sys.hermes_version || chk.current_version).replace(/^v?/, 'v'))],
      sys.os && ['System', esc([sys.os, sys.os_release].filter(Boolean).join(' '))],
      typeof tz === 'string' && tz && ['Time zone', esc(tz)]])}</div>`, { flush: true, right: icbtn('refresh', 'Read the box again', { act: 'again' }) });

  el.innerHTML = head(esc(title), esc(subBits.filter(Boolean).join(' ')))
    // round 3: About this box (five short facts) sat half-empty beside the six parts; it now pairs with What uses RAM, and
    // RAM per agent (a list or a centred empty state) sits beside the parts
    + strp + `<div class="grid2">${ramCard}${aboutCard}</div><div class="grid2">${partsCard}${agentCard}</div>`;
  el.querySelector('[data-act="again"]')?.addEventListener('click', () => r.alive() && render(A, r, el));
}
