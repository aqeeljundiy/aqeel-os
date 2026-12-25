// AI box, Backups (boards "05 Before and After", section AI box, approved 23 Dec 2026): is the last backup safe, the days you can go
// back to with Restore on each, and how backups work (where they go, the files they skip, the restore test, the backup key, how long
// they take, and Settings). A restore is prepared first and shows what changes before anything does; while a job runs, its phase and
// how much of how much, and Back Up Now and Restore wait.
// Data, all for admins only (app/connected-routes.mjs): /ui/backups (last, test, google, settings, accounts, running, restoring,
// testing, preparing, progress, skipped, hasKey, keyError, where, local, prepared, restore); GET /ui/backups/list (read when the page
// opens and after a job, not at every look: it asks Google); POST /ui/backups/run, /test, /prepare { id }, /cancel, /restore; GET /ui/backups/estimate?id; GET and
// POST /ui/backups/key; PUT /ui/backups/settings { hour, keep, folder, account }.
import { esc, plural, words, clock, alone, sentence } from '../fmt.js';
import { head, card, btn, stateCard, preCard } from '../ui.js';
import { gb, settle, bad, row, rows, sub, ask, facts, command, wireCopy, loading, memberLock, dayAt, dayTime, dayLong, took, track, ring, cap, barBtn, whyFailed } from './box-lib.js';
import { needCard } from './needs.js';

const PH = { scanning: 'Looking at the files', 'reading media': 'Reading new media', 'packing media': 'Packing new media', 'uploading media': 'Uploading new media', packing: 'Packing the night\'s archive', uploading: 'Uploading the night\'s archive', downloading: 'Downloading the backup', comparing: 'Comparing the backup with the box', copying: 'Putting the files back' };
const SHOWN = 7;   // days shown before Show Every Backup
// when a backup was made, from its own name (the server writes it in Jakarta time, app/backup.mjs nameOf); Drive's date is the end of the upload
export const nameAt = n => { const m = /^aqeelos-(\d{4}-\d\d-\d\d)-(\d\d)-(\d\d)\.tar\.gz/.exec(n || ''); return m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:00+07:00`) : NaN; };
const long = v => (dayLong(v) ? `${dayLong(v)}, ${clock(v)}` : '');
// inside a sentence: "the backup from Sunday 20 December, 03:00", or the copy the box keeps of itself before each restore
export function backupSay(n, at) {
  const m = /^aqeelos-before-restore-(\d{4}-\d\d-\d\d)-(\d\d)-(\d\d)-(\d\d)\.tar\.gz$/.exec(n || '');
  if (m) return `the copy from before the restore of ${long(Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`))}`;
  const d = long(Number.isFinite(nameAt(n)) ? nameAt(n) : at); return d ? `the backup from ${d}` : n ? 'the backup ' + n : 'the backup';
}
// what preparing a backup takes, before anyone says yes (GET /ui/backups/estimate)
export const lasts = s => (s < 90 ? 'about a minute' : s < 3600 ? `about ${Math.round(s / 60)} minutes` : `about ${String(Math.round(s / 360) / 10)} hours`);
export const takes = x => `${x.local ? `It unpacks ${gb(x.size)} on the box` : `It downloads ${gb(x.size)} from Google Drive`} and compares it with the box, ${lasts(x.secs)}${x.measured && !x.local ? ' at the speed of the last time' : ''}. It needs ${gb(x.tmpNeed)} of free space, and there is ${gb(x.tmpFree)}.${x.memFree != null ? ` It needs ${gb(x.memNeed)} of free memory, and there is ${gb(Math.max(0, x.memFree))}.` : ''} Nothing on the box changes, and you can stop it any time.`;
// why it cannot start now, in the same words and sizes as above; the server's own sentence only when it is about something else
export const lacks = x => (x.tmpFree < x.tmpNeed ? `The box is short on space: it needs ${gb(x.tmpNeed)} free, and there is ${gb(x.tmpFree)}.`
  : x.memFree != null && x.memFree < x.memNeed ? `The box is short on memory right now: it needs ${gb(x.memNeed)} free, and there is ${gb(Math.max(0, x.memFree))}. Try again at night, when the agents are quiet.` : sentence(x.why || 'The box has no room for it'));
const hh = h => String(h ?? 3).padStart(2, '0') + ':00';

export async function render(A, r, el) {
  await A.css('box');
  if (!A.isAdmin()) { A.bar(''); el.innerHTML = head('Only admins see the backups', '') + memberLock(); return; }
  const ac = new AbortController(), sig = { signal: ac.signal };
  // list: null while it is read; seen: the state it was read for, so it is asked again only after a backup or a restore
  let d = null, again = 0, list = null, seen = '', every = false;
  A.bar('').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) act(b.dataset.act, b); }, sig);
  el.innerHTML = loading('Backups', 'Reading the backups');

  const readList = async () => {
    list = null; const l = await settle(A.ui('/backups/list', { fresh: true })); if (!r.alive()) return;
    list = l; if (d) paint();
  };
  const draw = async () => {
    const got = await settle(A.ui('/backups', { fresh: true }));
    if (!r.alive()) return;
    if (bad(got)) { A.bar(''); el.innerHTML = head('Backups') + A.fail('the backups', got.err); return; }
    d = got;
    const key = [d.last?.at, d.last?.ok, !!d.restoring, !!d.google?.connected].join();
    if (key !== seen) { seen = key; readList(); }
    paint();
    clearTimeout(again);
    if (d.running || d.testing || d.preparing || d.restoring) again = setTimeout(() => r.alive() && draw(), 4000);
  };

  const paint = () => {
    const g = d.google || {}, s = d.settings || {}, last = d.last && d.last.at ? d.last : null, busy = d.running || d.testing || d.preparing || d.restoring;
    const inDrive = !!g.connected && !last?.local, where = inDrive ? 'in Google Drive' : 'on this box', items = list && !bad(list) ? list.items || [] : [];
    // the line under the headline names the day and the place
    const title = d.restoring ? 'A restore is running' : d.running ? 'A backup is running'
      : !last ? 'No backup yet' : !last.ok ? 'The last backup did not finish' : 'The last backup is safe';
    const line = last?.ok ? (busy ? `The last one is safe, from ${dayLong(last.at)} at ${clock(last.at)}` : `${dayLong(last.at)} at ${clock(last.at)}, ${where}`) : last ? `${dayLong(last.at)} at ${clock(last.at)}` : g.connected ? `The first one runs at ${hh(s.hour)}` : 'Connect Google to keep backups off the box';
    const about = g.connected ? `Every night at ${hh(s.hour)} aqeelOS sends an encrypted copy of every agent to Google Drive and keeps the newest ${s.keep || 7}. A restore shows what changes before anything does.`
        : `Every night at ${hh(s.hour)} aqeelOS keeps an encrypted copy of every agent on this box, the newest ${d.local?.keep || 3}. Connect Google to keep them off the box.`;

    // what runs now
    const p = d.progress;
    const now = busy ? `<section class="card bx-progress"><span class="bx-busy">${ring()}<span>${esc(p && PH[p.phase] || (d.restoring ? 'Restoring the backup.' : d.testing ? 'Testing a restore.' : d.preparing ? 'Getting the backup ready.' : 'Backing up.'))}</span></span>`
      + (p && p.total ? `${track((p.done || 0) / p.total)}<small class="num">${gb(p.done || 0)} of ${gb(p.total)}${p.bps ? ', ' + (p.bps / 1e6).toFixed(1).replace('.0', '') + ' MB/s' : ''}${p.parts > 1 ? `, pack ${p.part} of ${p.parts}` : ''}</small>` : '')
      + (d.restoring ? '<small>The agents stop for a few minutes and start again by themselves</small>' : '') + '</section>' : '';

    // what waits for you: a prepared restore, a backup or a restore that failed, Google that is not connected
    const need = [], pr = d.prepared && !d.restoring ? d.prepared : null, rs = d.restore;
    if (pr) need.push({ tone: 'cau', icon: 'archive', title: cap(backupSay(pr.name)) + ' is ready to restore', text: `It was ${g.connected && !pr.local ? 'downloaded and ' : ''}compared with the box. Nothing has changed yet.`, acts: btn('Throw It Away', { act: 'cancel' }) + btn('See What Changes', { kind: 'dark', act: 'preview' }) });
    // a restore that stopped used to leave no word on this page; it is said for a day
    if (!pr && !busy && rs?.phase === 'failed' && Date.now() - rs.at < 864e5) need.push({ tone: 'neg', icon: 'warn', title: `Restoring ${backupSay(rs.name)} did not finish`, text: alone(rs.error || 'The box did not say why') });
    if (last && !last.ok && !d.running) need.push({ tone: 'neg', icon: 'warn', title: cap(backupSay('', last.at)) + ' did not finish', text: alone(cap(last.error || 'The box did not say why')) });
    if (!g.connected) need.push({ tone: 'cau', icon: 'folder', title: 'Backups stay on this box only', text: 'Google is not connected. Connect it to keep a copy off the box.', acts: btn('Connect Google', { kind: pr ? '' : 'dark', href: A.href('abilities', 'logins') }) });

    // the days to go back to
    const newest = x => last?.ok && x.name === last.name, at = x => (newest(x) ? last.at : Number.isFinite(nameAt(x.name)) ? nameAt(x.name) : x.at);
    const dayRow = x => {
      const from = x.local ? 'On this box, from before a restore' : 'In Google Drive', media = newest(x) && last.media?.packBytes ? `, with ${gb(last.media.packBytes)} of new media` : '';
      return `<div class="bx-day"><span class="two"><span>${esc(long(at(x)) || x.name)}</span><small><span class="bx-ph">${gb(x.size)}, </span>${A.phone() ? from[0].toLowerCase() + from.slice(1) : from}${media}</small></span><span class="bx-sz num">${gb(x.size)}</span>${btn('Restore', { cls: 'btn-sm', attrs: `data-prep="${esc(x.id)}" data-at="${esc(at(x) || '')}"${x.local ? ' data-local="1"' : ''}${busy ? ' disabled' : ''}` })}</div>`;
    };
    const failed = list && (bad(list) || (list.error && g.connected)), hidden = items.length > SHOWN && !every;
    const wait = d.running ? 'You can restore once the backup that runs now has finished' : d.testing ? 'You can restore once the test has finished' : d.restoring ? 'You can restore again once this one has finished' : d.preparing ? 'You can pick another day once this one is ready' : 'Restore gets the backup and compares it with the box first. Nothing changes until you say so.';
    const days = !list ? card('Go back to an earlier day', preCard('Reading the backups'))
      : failed ? stateCard('The list of backups did not load', esc(whyFailed(list.err || list.error)) + ' Check the connection, then try again.', btn('Try Again', { icon: 'refresh', act: 'list' }))
        : items.length ? card('Go back to an earlier day', `<div>${(hidden ? items.slice(0, SHOWN) : items).map(dayRow).join('')}</div>`, { flush: true, foot: `<span>${wait}</span>${hidden ? btn('Show Every Backup', { act: 'every' }) : ''}` })
          : last?.ok ? card('Go back to an earlier day', `<p class="bx-text">${g.connected ? 'Google Drive holds no backup in this folder yet' : 'This page restores the backups in Google Drive. Connect Google, and the next one shows here.'}</p>`) : '';
    const first = !last && !d.running ? stateCard(`The first backup runs tonight at ${hh(s.hour)}`, 'You can also make one now. Each backup then shows here with its day, its size and Restore.', btn('Back Up Now', { icon: 'archive', act: 'run', attrs: busy ? 'disabled' : '' })) : '';

    const sk = d.skipped, t = d.test, listed = !list || items.some(newest);
    const how = card('How backups work', rows([
      // the first row of the list has the day, the size and the media; when the list has no such row they stand here
      last?.ok && !listed ? row('Last backup', `<span>${esc(cap(dayAt(last.at)))}. A ${gb(last.size)} archive${last.media?.packBytes ? ` and ${gb(last.media.packBytes)} of new media` : ''}.</span>`) : '',
      row('Where', `<span>${g.connected ? `Google Drive, folder ${esc(s.folder || d.where || 'aqeelOS Backups')}, account ${esc(g.email || s.account || '')}` : 'This box'}</span>${!g.connected && /^\//.test(d.local?.dir || '') ? sub('In ' + esc(d.local.dir)) : ''}`),
      sk && sk.count ? row('Skipped files', `<span>${plural(sk.count, 'file')} cannot be read and ${sk.count === 1 ? 'is' : 'are'} left out${sk.since ? ', since ' + esc(dayAt(sk.since).replace(/ at .*/, '')) : ''}</span>${sub(esc((sk.reasons || []).map(x => `${x.n} ${String(x.reason).replace(/\.$/, '')}`).join(', ')) + (sk.reasons?.length ? '. The box still has them.' : 'The box still has them'))}`) : '',
      row('Restore test', `<span>${t && t.at ? (t.ok ? `${esc(cap(dayAt(t.at)))}. ${esc(String(t.detail || 'Every agent, memory and setting was found').replace(/\.?$/, '.'))}` : `<span class="bx-bad">${esc(cap(dayAt(t.at)))}. ${esc(String(t.error || 'It failed').replace(/\.?$/, '.'))}</span>`) : 'Not tested yet'}</span>${sub('It unpacks the newest backup into a scratch folder. Nothing on the box changes.')}${busy || !last?.ok ? sub(busy ? 'You can test once the backup that runs now has finished' : 'You can test once a backup has finished') : `<span class="bx-acts">${btn('Test a Restore', { act: 'test' })}</span>`}`),
      row('Backup key', `<span>${d.keyError ? `<span class="bx-bad">${esc(d.keyError)}</span>` : d.hasKey ? 'It opens every backup. Keep a copy outside the AI box, in your password manager.' : 'No key yet. The first backup makes one.'}</span><span class="bx-acts">${d.hasKey ? btn('Show Key', { act: 'key' }) : ''}${btn(d.hasKey ? 'Enter Another Key' : 'Enter a Key', { act: 'enter-key' })}</span>`),
      last?.ok && Number.isFinite(last.secs) ? row('Time it took', `<span>The last backup took ${took(last.secs)}</span>${timeWent(last)}`) : '']), { flush: true, right: btn('Settings', { icon: 'settings', act: 'settings', cls: 'btn-sm' }) });

    // Back Up Now: in the top bar of a computer, full width under the headline on a phone; quiet when another button is the main one
    const o = { kind: pr || !g.connected ? '' : 'dark', icon: 'archive', act: 'run', attrs: busy ? 'disabled' : '' }, main = last || d.running;
    A.bar(main && !A.phone() ? barBtn(A, 'Back Up Now', { ...o, main: true }) : '');
    el.innerHTML = head(esc(title), esc(line), about) + (main && A.phone() ? btn('Back Up Now', { ...o, cls: 'bx-main' }) : '') + now + needCard(need) + first + days + how;
  };
  const timeWent = l => {
    const p = l.parts || {};
    const bits = [['looking at the files', p.scan], ['reading and packing new media', (p.read || 0) + (p.pack || 0)], ['uploading new media', p.uploadMedia], ['packing the archive', p.archive], ['uploading', p.upload]].filter(x => x[1] >= 1);
    return bits.length ? sub(cap(bits.map(([k, s]) => `${k} ${took(s)}`).join(', '))) : '';
  };
  // Restore on a day: what it takes is read first (download, time, space, memory; 25 Dec 2026, as the old design did), then it gets that
  // backup and compares it; nothing on the box changes before the second question
  const prepare = async pb => {
    const x = await A.act(pb, () => A.ui('/backups/estimate', { q: { id: pb.dataset.prep } })); if (x === undefined || !r.alive()) return;
    const day = dayTime(+pb.dataset.at) || 'that night';
    if (!x.ok) { if (await A.confirm({ title: 'This backup cannot be prepared now', body: `${lacks(x)} Nothing was changed.`, yes: 'Look Again', no: 'Close', danger: false })) prepare(pb); return; }
    if (!await A.confirm({ title: `Get the backup from ${day} ready?`, body: takes(x), yes: 'Prepare', no: 'Cancel', danger: false })) return;
    if (await A.act(pb, () => A.ui('/backups/prepare', { body: { id: pb.dataset.prep } }), 'Getting it ready. Nothing on the box changes.') !== undefined) draw();
  };

  const act = async (what, b) => {
    if (what === 'run') { if (await A.act(b, () => A.ui('/backups/run', { body: {} }), 'The backup started') !== undefined) draw(); }
    if (what === 'test') { if (await A.act(b, () => A.ui('/backups/test', { body: {} }), 'Testing a restore. Nothing on the box changes.') !== undefined) draw(); }
    if (what === 'key') {
      const k = await A.act(b, () => A.ui('/backups/key'));
      if (!k || !k.key) return;
      A.drawer({ title: 'The backup key', sub: 'Keep a copy in your password manager. Without it, no backup can be opened.', body: command(k.key) });
      wireCopy(A, document.querySelector('.drawer'));
    }
    if (what === 'enter-key') {
      const has = !!d?.hasKey;
      const f = await A.form({ title: has ? 'Enter another backup key' : 'Enter a backup key', sub: 'Paste the key you kept from the box that made the backups. aqeelOS checks that it opens the newest backup', yes: 'Check the Key', fields: [{ name: 'key', label: 'Backup key', type: 'password', required: true, placeholder: 'The key, one line' }] });
      if (!f) return;
      if (has && !await A.confirm({ title: 'Replace the backup key?', body: 'New backups use this key. Backups made with the old key need the old key to open.', yes: 'Replace the Key', no: 'Cancel' })) return;
      if (await A.act(null, () => A.ui('/backups/key', { body: { key: f.key.trim(), replace: true } }), 'The key is saved') !== undefined) draw();
    }
    if (what === 'settings') {
      const s = d?.settings || {}, accts = (d?.accounts || []).filter(x => x.drive);
      const f = await A.form({ title: 'Backup settings', sub: 'To add a Google account, connect it under Connections first', yes: 'Save', fields: [
        accts.length ? { name: 'account', label: 'Google account', type: 'select', value: s.account || d.google?.file, options: accts.map(x => [x.file, x.email]) } : null,
        { name: 'hour', label: 'Time', type: 'select', value: s.hour ?? 3, options: Array.from({ length: 24 }, (_, h) => [h, hh(h)]) },
        { name: 'keep', label: 'How many to keep', type: 'select', value: s.keep ?? 7, options: [3, 5, 7, 14, 30].map(n => [n, `The newest ${n}`]) },
        { name: 'folder', label: 'Drive folder', value: s.folder || 'aqeelOS Backups', required: true }].filter(Boolean) });
      if (!f) return;
      if (await A.act(null, () => A.ui('/backups/settings', { method: 'PUT', body: { hour: Number(f.hour), keep: Number(f.keep), folder: f.folder.trim(), ...(f.account ? { account: f.account } : {}) } }), 'Saved') !== undefined) draw();
    }
    if (what === 'list') { b.disabled = true; readList(); }
    if (what === 'every') { every = true; paint(); }
    if (what === 'cancel') {
      if (!await A.confirm({ title: 'Throw the prepared backup away?', body: 'The downloaded copy is deleted. The backup itself stays where it is.', yes: 'Throw It Away', no: 'Cancel' })) return;
      const v = await A.act(b, () => A.ui('/backups/cancel', { body: {} })); if (v === undefined) return;
      A.toast(v?.stopped ? 'Stopped. Nothing on the box changed.' : 'The prepared backup is thrown away'); draw();
    }
    if (what === 'preview') {
      const p = d?.prepared; if (!p || !p.preview) { draw(); return; }
      const v = p.preview, ag = v.agents || { both: [], back: [], stay: [] }, names = l => l.map(A.agentName).join(', ');
      const pick = await ask(A, { title: `Restore ${backupSay(p.name)}?`, body: `It was ${d.google?.connected && !p.local ? 'downloaded and ' : ''}compared with the box. This is what changes.`,
        html: facts([
          ['Agents that go back to that day', ag.both.length ? words(ag.both.length) : 'None'],
          ag.back.length && ['Come back', esc(names(ag.back))],
          ag.stay.length && ['Agents made later, kept', esc(names(ag.stay))],
          ['Files replaced', (v.change || 0).toLocaleString()],
          ['Files that come back', (v.add || 0).toLocaleString()],
          ['Files not in the backup, kept', (v.stay || 0).toLocaleString()]])
          + `<p class="note" data-tone="blue">What the agents have now is kept on the box first. The agents stop for a few minutes.</p>${p.name ? `<p class="bx-raw">File: ${esc(p.name)}</p>` : ''}`,
        buttons: [['Cancel', ''], ['Restore Now', 'go', 'dark']] });
      if (pick !== 'go') return;
      if (await A.act(null, () => A.ui('/backups/restore', { body: {} }), 'Restoring. The agents stop for a few minutes.') !== undefined) draw();
    }
  };
  el.addEventListener('click', e => { const pb = e.target.closest('[data-prep]'); if (pb) { prepare(pb); return; } const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act, b); }, sig);
  await draw();
  return () => { ac.abort(); clearTimeout(again); };
}
