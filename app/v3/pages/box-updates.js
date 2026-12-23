// AI box, Updates (board "Apps9 aqeelOS Box Updates"): is a new engine release ready, how updates happen (Off, Ask me first,
// Adaptive), the quiet hours, the maintenance window, what waits for tonight, and the last tries. Update Now asks first and
// offers Update Tonight; a running update shows its step.
// Data: /hapi/hermes/update/check (?force=true for Check Again); /ui/engine-updates (mode, window, running, tonight, waiting,
// log); POST /ui/engine-updates/mode { mode }, POST /ui/engine-updates/tonight { on }; Update Now = POST /hapi/hermes/update
// (an action, followed); /ui/install (maintenance window) and POST /ui/install/maintenance { from, to, tz, resumeHours }.
import { esc, plural, alone } from '../fmt.js';
import { head, card, btn, seg, tag, empty } from '../ui.js';
import { settle, bad, row, rows, sub, ask, job, command, wireCopy, memberLock, dayTime, ring, cap, barBtn, loading, whyFailed } from './box-lib.js';
import { needCard } from './needs.js';

const TEXT = { off: 'Updates only when you press Update Now', ask: 'aqeelOS tells you when a stable release is ready. Update Tonight installs it in the quiet hours.',
  adaptive: 'Installs each stable release once it is 3 days old, in the quiet hours, when nobody is chatting and no schedule is due. Every channel is checked after, and the engine goes back to its earlier version if something broke.' };
const v = x => (x ? 'v' + String(x).replace(/^v/, '') : '');
const LOG = {
  updated: e => [`Updated to ${v(e.to) || 'the new version'}. Every check passed.`, tag('Updated', 'pos')],
  'rolled-back': e => [`Went back to ${v(e.from) || 'the earlier version'}${e.to ? ` after ${v(e.to)}` : ''}${(e.problems || []).length ? ' because ' + String(e.problems[0]).replace(/\.$/, '') : ''}`, tag('Went back', 'cau')],
  'check-failed': e => [`Updated to ${v(e.to) || 'the new version'}, but some checks failed`, tag('Checks failed', 'cau')],
  failed: e => [`The update${e.to ? ' to ' + v(e.to) : ''} did not finish${e.reason ? ': ' + String(e.reason).replace(/\.$/, '') : ''}`, tag('Failed', 'neg')],
  skipped: e => [`Skipped ${v(e.to) || 'the update'}${e.reason ? ' because ' + String(e.reason).replace(/\.$/, '') : ''}`, tag('Skipped', 'grey')],
};

export async function render(A, r, el) {
  await A.css('box');
  if (!A.isAdmin()) { A.bar(''); el.innerHTML = head('Only admins update the engine', '') + memberLock(); return; }
  const ac = new AbortController(), sig = { signal: ac.signal };
  let stop = null, again = 0;
  el.innerHTML = loading('Updates', 'Reading the updates');
  const draw = async force => {
    const [chk, eu, inst] = await Promise.all([settle(A.h('/hermes/update/check' + (force ? '?force=true' : ''), 'default', { fresh: !!force })), settle(A.ui('/engine-updates')), settle(A.ui('/install'))]);
    if (!r.alive()) return;
    const ready = !bad(chk) && chk.update_available, outside = ready && !chk.can_apply;
    const cur = !bad(chk) && v(chk.current_version), next = !bad(chk) && v(chk.latest_version);
    // the bar holds the one main action; Check Again sits on the card
    // 23 Dec 2026: on a phone it is a full-width button under the line, where a thumb reaches it and its words fit
    const can = ready && !outside && !(!bad(eu) && eu.running), wide = can && A.phone();
    const bar = A.bar(can && !wide ? barBtn(A, 'Update Now', { kind: 'dark', icon: 'download', act: 'now', main: true }) /* round 3: download, not a bare up arrow */ : '');
    bar.querySelector('[data-act="now"]')?.addEventListener('click', () => updateNow());

    // one window for everything that restarts the engine: the maintenance window when it is set, else the quiet hours
    const m = !bad(inst) && inst.maintenance, w = (m && (m.text || (m.from && `${m.from} to ${m.to}`))) || (!bad(eu) && eu.window?.label);
    let title, line, about = '';
    if (bad(chk) || chk.error) { title = 'Could not check for updates'; line = ''; }
    else if (!bad(eu) && eu.running) { title = `Updating to ${esc(v(eu.running.to) || 'a new version')}`; line = esc(cap(eu.running.step || 'Working')); }
    else if (ready) {
      title = next ? `${esc(next)} is ready` : 'An update is ready';
      const tonight = !outside && !bad(eu) && eu.tonight, at = w ? ' between ' + w.replace(/\s*[-–]\s*|\s+to\s+/, ' and ') : '';
      about = `You have ${cur || 'an earlier version'}${chk.behind ? ', ' + plural(chk.behind, 'change') + ' behind' : ''}`
        + '.' + (outside ? ' Updates are handled outside aqeelOS.' : tonight ? ` aqeelOS installs it tonight${at}, when nobody is chatting. Every channel is checked after.` : '');
      line = tonight ? esc(`It installs tonight${at}`.replace(/ \((.+)\)$/, ', $1')) : outside ? 'Updates are handled outside aqeelOS' : esc(about.replace(/\.$/, ''));
      if (!tonight && !outside) about = '';
    } else { title = 'Up to date'; line = `${esc(cur || 'This version')} is the newest stable release`; }

    const mode = !bad(eu) ? eu.mode : null;
    const how = bad(eu) ? card('How updates happen', empty('aqeelOS did not send its update settings', esc(alone(whyFailed(eu.err))), 'refresh', 'cau'))
      : card('How updates happen', rows([
        row('Automatic', `${seg('mode', [['off', 'Off'], ['ask', 'Ask me first'], ['adaptive', 'Adaptive']], mode, 'Automatic updates')}${sub(esc(TEXT[mode] || ''))}`),
        row('Install window', `${btn(esc(w || 'Not set'), { icon: 'calendar', act: 'window' })}${sub(m ? 'Updates, planned restarts and the fixer\'s reloads happen only inside it' : 'The quietest hours of the last 4 weeks of messages. Set a window to choose them yourself.')}`),
        eu.running ? row('Now', `<span class="bx-busy">${ring()}<span>${esc(eu.running.to ? 'Updating to ' + v(eu.running.to) : 'Updating')}${eu.running.step ? ', ' + esc(eu.running.step) : ''}</span></span>`)
          : eu.tonight ? row('Tonight', `<span class="bx-line"><span>${esc(next || 'The update')} waits for tonight${eu.waiting ? ', ' + esc(eu.waiting) : ''}.</span>${btn('Cancel', { act: 'not-tonight' })}</span>`)
            : mode === 'adaptive' && eu.waiting ? row('Tonight', `<span>${esc(cap(eu.waiting))}</span>`)
              : ready && !outside ? row('Tonight', `<span class="bx-line"><span>Nothing is planned for tonight.</span>${btn('Update Tonight', { act: 'tonight' })}</span>`) : ''].filter(Boolean)), { flush: true, right: bad(chk) || chk.error ? '' : btn('Check Again', { icon: 'refresh', act: 'check2', cls: 'btn-sm' }) }); // a check that failed has it on its own row

    const log = !bad(eu) && Array.isArray(eu.log) ? eu.log : [];
    const tries = card('Last tries', log.length ? rows(log.slice(0, 8).map(e => {
      const [say, t] = (LOG[e.kind] || LOG.skipped)(e);
      return `<div class="bx-row bx-try"><span class="bx-k num">${esc(dayTime(e.at))}</span><div class="bx-v"><span class="bx-line"><span>${esc(say)}</span>${t}</span></div></div>`;
    })) : bad(eu) ? empty('The last tries did not load', esc(alone(whyFailed(eu.err))), 'refresh', 'cau') : empty('No updates tried yet', 'Each try shows here with what happened', 'refresh'), { flush: true });

    const outsideCard = outside ? card('Updates are handled outside aqeelOS', `<p class="bx-text">Whoever runs the box updates it. On the box, run:</p><div class="bx-gap">${command(chk.update_command || 'sudo aqeelos update')}</div>`) : '';
    el.innerHTML = head(title, line, about, wide ? 'bx-say' : '') + (wide ? btn('Update Now', { kind: 'dark', icon: 'download', act: 'now', cls: 'bx-main' }) : '') + `<div class="bx-side" id="bx-job"></div>`
      + (bad(chk) || chk.error ? needCard([{ tone: 'neg', icon: 'refresh', title: alone(whyFailed(chk.error || chk.err, 'The server')), text: 'aqeelOS cannot see if a newer version is ready. Try again in a minute.', acts: btn('Check Again', { kind: 'dark', icon: 'refresh', act: 'check2' }) }]) : '')
      + outsideCard + how + tries;
    clearTimeout(again);
    if (!bad(eu) && eu.running) again = setTimeout(() => r.alive() && draw(), 15000);
  };

  const updateNow = async () => {
    const eu = await A.ui('/engine-updates').catch(() => ({})), chk = await A.h('/hermes/update/check').catch(() => ({}));
    const inst = await A.ui('/install').catch(() => ({})), mw = inst.maintenance, w = (mw && (mw.text || (mw.from && `${mw.from} to ${mw.to}`))) || eu.window?.label;
    const pick = await ask(A, { title: 'Update the aqeelOS engine?',
      body: `Tonight installs it${w ? ' between ' + w.replace(/\s*[-–]\s*|\s+to\s+/, ' and ') : ' in the quiet hours'} when nobody is chatting. Now pulls ${chk.behind ? plural(chk.behind, 'change') : 'the new version'} and restarts at once, so chats in progress may stop. Either way every channel is checked after, and the engine goes back if one broke.`,
      buttons: [['Cancel', '', 'ghost'], ['Update Now', 'now'], ['Update Tonight', 'tonight', 'dark']] });
    if (pick === 'tonight') { if (await A.act(null, () => A.ui('/engine-updates/tonight', { body: { on: true } }), 'The update installs tonight') !== undefined) draw(); }
    if (pick === 'now') { stop?.(); stop = await job(A, el.querySelector('#bx-job'), `Updating to ${v(chk.latest_version) || 'the new version'}`, '/hermes/update', {}, () => setTimeout(() => r.alive() && draw(), 2000)); }
  };

  el.addEventListener('click', async e => {
    const s = e.target.closest('[data-seg="mode"] [data-v]');
    if (s && s.getAttribute('aria-selected') !== 'true') {
      const mode = s.dataset.v;
      if (await A.act(null, () => A.ui('/engine-updates/mode', { body: { mode } }), mode === 'off' ? 'Automatic updates are off' : mode === 'ask' ? 'aqeelOS asks first' : 'Adaptive updates are on') !== undefined) draw();
      return;
    }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'now') updateNow();
    if (b.dataset.act === 'check2') A.act(b, () => draw(true));
    if (b.dataset.act === 'tonight') { if (await A.act(b, () => A.ui('/engine-updates/tonight', { body: { on: true } }), 'The update installs tonight') !== undefined) draw(); }
    if (b.dataset.act === 'not-tonight') { if (await A.act(b, () => A.ui('/engine-updates/tonight', { body: { on: false } }), 'Not tonight') !== undefined) draw(); }
    if (b.dataset.act === 'window') {
      const inst = await A.ui('/install').catch(() => ({})), m = inst.maintenance || { from: '00:00', to: '01:00', tz: 'Asia/Jakarta', resumeHours: 2 };
      const f = await A.form({ title: 'Maintenance window', sub: 'Updates and restarts that can wait happen here. A reply or schedule that gets interrupted continues by itself afterwards.', yes: 'Save', fields: [
        { name: 'from', label: 'From', type: 'time', value: m.from, required: true }, { name: 'to', label: 'To', type: 'time', value: m.to, required: true },
        { name: 'tz', label: 'Time zone', value: m.tz, required: true }, { name: 'resumeHours', label: 'Continue interrupted work for up to (hours)', type: 'number', value: m.resumeHours }] });
      if (!f) return;
      const res = await A.act(null, () => A.ui('/install/maintenance', { body: { from: f.from, to: f.to, tz: f.tz.trim(), resumeHours: Number(f.resumeHours) || 2 } }));
      if (res !== undefined) { A.toast('Maintenance window: ' + (res?.text || f.from + ' to ' + f.to)); draw(); }
    }
  }, sig);
  wireCopy(A, el, sig);
  await draw();
  return () => { ac.abort(); clearTimeout(again); stop?.(); };
}
