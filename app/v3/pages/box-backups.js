// AI box, Backups (board "Apps9 aqeelOS Box Backups"): the last backup, where backups go, the files they skip, the restore test
// and the backup key; Settings, Restore and Back Up Now in the bar. A restore is prepared first and shows what changes before
// anything does; while a job runs, its phase and how much of how much.
// Data: /ui/backups (last, test, google, settings, accounts, running, restoring, testing, preparing, progress, skipped, hasKey,
// keyError, where, local, prepared); POST /ui/backups/run, /test, /prepare { id }, /cancel, /restore; GET /ui/backups/list;
// GET and POST /ui/backups/key; PUT /ui/backups/settings { hour, keep, folder, account }.
import { esc, plural, words } from '../fmt.js';
import { head, card, btn, empty, table, two } from '../ui.js';
import { gb, settle, bad, row, rows, sub, banner, ask, facts, command, wireCopy, skel, memberLock, relAt, dayAt, dayTime, took, track, ring, cap, barBtn } from './box-lib.js';

const PH = { scanning: 'Looking at the files.', 'reading media': 'Reading new media.', 'packing media': 'Packing new media.', 'uploading media': 'Uploading new media.', packing: 'Packing the night\'s archive.', uploading: 'Uploading the night\'s archive.', downloading: 'Downloading the backup.', comparing: 'Comparing the backup with the box.', copying: 'Putting the files back.' };
const hh = h => String(h ?? 3).padStart(2, '0') + ':00';

export async function render(A, r, el) {
  await A.css('box');
  if (!A.isAdmin()) { A.bar(''); el.innerHTML = head('Only admins see the backups.', '') + memberLock(); return; }
  const ac = new AbortController(), sig = { signal: ac.signal };
  let d = null, again = 0;
  // Back Up Now is the main action; Settings and Restore fold into the frame's ⋯ on a phone. Round 3: Restore is in the bar
  // only once a backup exists. A disabled Restore went into the ⋯ sheet under its "none yet" title and did nothing when
  // tapped. Back Up Now has the archive icon (the upload arrow read as Share); Restore has download, as it fetches one back.
  let hasRestore = null;
  const setBar = any => { if (any !== hasRestore) { hasRestore = any; A.bar(barBtn(A, 'Settings', { icon: 'settings', act: 'settings' }) + (any ? barBtn(A, 'Restore', { icon: 'download', act: 'restore' }) : '') + barBtn(A, 'Back Up Now', { kind: 'dark', icon: 'archive', act: 'run', main: true })); } return document.querySelector('#bar-extra'); };
  const bar = setBar(false);
  bar.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) act(b.dataset.act, b); }, sig);
  el.innerHTML = skel(1);

  const draw = async () => {
    const got = await settle(A.ui('/backups', { fresh: true }));
    if (!r.alive()) return;
    if (bad(got)) { el.innerHTML = head('The backups did not load.', '') + A.fail('the backups', got.err); return; }
    d = got;
    setBar(!!(d.last && d.last.ok) || !!d.prepared);
    const g = d.google || {}, s = d.settings || {}, last = d.last, busy = d.running || d.testing || d.preparing || d.restoring;
    const where = g.connected ? 'Google Drive' : 'this box';
    const title = d.restoring ? 'A restore is running.' : !last || !last.at ? 'No backup yet.' : !last.ok ? 'The last backup did not finish.'
      : `${relAt(last.at).includes('today') || relAt(last.at).startsWith('yesterday') ? 'Last night\'s' : 'The last'} backup is safe in ${where}.`;
    const line = g.connected ? `Every night at ${hh(s.hour)} aqeelOS sends an encrypted copy of every agent to Google Drive and keeps the newest ${s.keep || 7}. A restore shows what changes before anything does.`
      : `Every night at ${hh(s.hour)} aqeelOS keeps an encrypted copy of every agent on this box, the newest ${d.local?.keep || 3}. Connect Google to keep them off the box.`;

    // what runs now
    const p = d.progress;
    const now = busy ? `<section class="card bx-progress"><span class="bx-busy">${ring()}<span>${esc(p && PH[p.phase] || (d.restoring ? 'Restoring the backup.' : d.testing ? 'Testing a restore.' : d.preparing ? 'Getting the backup ready.' : 'Backing up.'))}</span></span>`
      + (p && p.total ? `${track((p.done || 0) / p.total)}<small class="num">${gb(p.done || 0)} of ${gb(p.total)}${p.bps ? ', ' + (p.bps / 1e6).toFixed(1).replace('.0', '') + ' MB/s' : ''}${p.parts > 1 ? `, pack ${p.part} of ${p.parts}` : ''}</small>` : '')
      + (d.restoring ? '<small>The agents stop for a few minutes and start again by themselves.</small>' : '') + '</section>' : '';

    // a prepared restore waits for a yes
    const ready = d.prepared && !d.restoring ? card('A backup is ready to restore.', `<span class="bx-line"><span class="bx-text">${esc(bkName(d.prepared.name))} is ${d.google?.connected ? 'downloaded and ' : ''}compared with the box. Nothing has changed yet.</span><span class="bx-acts">${btn('Throw It Away', { act: 'cancel' })}${btn('See What Changes', { kind: 'dark', act: 'preview' })}</span></span>`) : '';

    const connect = !g.connected ? banner('cau', 'folder', 'Connect Google first. Until then backups stay on this box only.', btn('Connect Google', { href: A.href('abilities', 'logins') })) : '';
    const lastRow = !last || !last.at ? row('Last backup', '<span>None yet.</span>' + sub(`The first one runs tonight at ${hh(s.hour)}.`))
      : last.ok ? row('Last backup', `<span>${esc(cap(dayAt(last.at)))}. A ${gb(last.size)} archive${last.media?.packBytes ? ` and ${gb(last.media.packBytes)} of new media` : ''}.${Number.isFinite(last.secs) ? ` It took ${took(last.secs)}.` : ''}</span>${timeWent(last)}`)
        : row('Last backup', `<span class="bx-bad">${esc(cap(dayAt(last.at)))}. ${esc(String(last.error || 'It did not finish').replace(/\.?$/, '.'))}</span>`);
    const sk = d.skipped;
    const t = d.test;
    const card1 = card('This box\'s backups.', rows([
      lastRow,
      row('Where', `<span>${g.connected ? `Google Drive, folder ${esc(s.folder || d.where || 'aqeelOS Backups')}, account ${esc(g.email || s.account || '')}.` : 'This box.'}</span>${!g.connected && /^\//.test(d.local?.dir || '') ? sub('In ' + esc(d.local.dir) + '.') : ''}`),
      sk && sk.count ? row('Skipped files', `<span>${plural(sk.count, 'file')} cannot be read and ${sk.count === 1 ? 'is' : 'are'} left out${sk.since ? ', since ' + esc(dayAt(sk.since).replace(/ at .*/, '')) : ''}.</span>${sub(esc((sk.reasons || []).map(x => `${x.n} ${String(x.reason).replace(/\.$/, '')}`).join(', ')) + (sk.reasons?.length ? '. ' : '') + 'The box still has them.')}`) : '',
      row('Restore test', `<span>${t && t.at ? (t.ok ? `${esc(cap(dayAt(t.at)))}. ${esc(String(t.detail || 'Every agent, memory and setting was found').replace(/\.?$/, '.'))}` : `<span class="bx-bad">${esc(cap(dayAt(t.at)))}. ${esc(String(t.error || 'It failed').replace(/\.?$/, '.'))}</span>`) : 'Not tested yet.'}</span>${sub('It unpacks the newest backup into a scratch folder. Nothing on the box changes.')}${busy || !last?.ok ? sub(busy ? 'You can test once the backup that runs now has finished.' : 'You can test once a backup has finished.') : `<span class="bx-acts">${btn('Test a Restore', { act: 'test' })}</span>`}`),
      row('Backup key', `<span>${d.keyError ? `<span class="bx-bad">${esc(d.keyError)}</span>` : d.hasKey ? 'It opens every backup. Keep a copy outside the AI box, in your password manager.' : 'No key yet. The first backup makes one.'}</span><span class="bx-acts">${d.hasKey ? btn('Show Key', { act: 'key' }) : ''}${btn(d.hasKey ? 'Enter Another Key' : 'Enter a Key', { act: 'enter-key' })}</span>`)]), { flush: true });

    el.innerHTML = head(esc(title), esc(line)) + now + ready + connect + card1;
    clearTimeout(again);
    if (busy) again = setTimeout(() => r.alive() && draw(), 4000);
  };
  const timeWent = l => {
    const p = l.parts || {};
    const bits = [['looking at the files', p.scan], ['reading and packing new media', (p.read || 0) + (p.pack || 0)], ['uploading new media', p.uploadMedia], ['packing the archive', p.archive], ['uploading', p.upload]].filter(x => x[1] >= 1);
    return bits.length ? sub('Where the time went: ' + bits.map(([k, s]) => `${k} ${took(s)}`).join(', ') + '.') : '';
  };
  const bkName = n => { const m = /^aqeelos-before-restore-(\d{4}-\d\d-\d\d)-(\d\d)-(\d\d)-(\d\d)\.tar\.gz$/.exec(n || ''); return m ? 'The agents before the restore of ' + dayTime(m[1] + 'T' + m[2] + ':' + m[3] + ':' + m[4] + 'Z') : n ? 'The backup ' + n : 'The backup'; };

  const act = async (what, b) => {
    if (what === 'run') { if (await A.act(b, () => A.ui('/backups/run', { body: {} }), 'The backup started.') !== undefined) draw(); }
    if (what === 'test') { if (await A.act(b, () => A.ui('/backups/test', { body: {} }), 'Testing a restore. Nothing on the box changes.') !== undefined) draw(); }
    if (what === 'key') {
      const k = await A.act(b, () => A.ui('/backups/key'));
      if (!k || !k.key) return;
      A.drawer({ title: 'The backup key.', sub: 'Keep a copy in your password manager. Without it, no backup can be opened.', body: command(k.key) });
      wireCopy(A, document.querySelector('.drawer'));
    }
    if (what === 'enter-key') {
      const has = !!d?.hasKey;
      const f = await A.form({ title: has ? 'Enter another backup key.' : 'Enter a backup key.', sub: 'Paste the key you kept from the box that made the backups. aqeelOS checks that it opens the newest backup.', yes: 'Check the Key', fields: [{ name: 'key', label: 'Backup key', type: 'password', required: true, placeholder: 'The key, one line' }] });
      if (!f) return;
      if (has && !await A.confirm({ title: 'Replace the backup key?', body: 'New backups use this key. Backups made with the old key need the old key to open.', yes: 'Replace the Key', no: 'Cancel' })) return;
      if (await A.act(null, () => A.ui('/backups/key', { body: { key: f.key.trim(), replace: true } }), 'The key is saved.') !== undefined) draw();
    }
    if (what === 'settings') {
      const s = d?.settings || {}, accts = (d?.accounts || []).filter(x => x.drive);
      const f = await A.form({ title: 'Backup settings.', sub: 'To add a Google account, connect it under Connections first.', yes: 'Save', fields: [
        accts.length ? { name: 'account', label: 'Google account', type: 'select', value: s.account || d.google?.file, options: accts.map(x => [x.file, x.email]) } : null,
        { name: 'hour', label: 'Time', type: 'select', value: s.hour ?? 3, options: Array.from({ length: 24 }, (_, h) => [h, hh(h)]) },
        { name: 'keep', label: 'How many to keep', type: 'select', value: s.keep ?? 7, options: [3, 5, 7, 14, 30].map(n => [n, `The newest ${n}`]) },
        { name: 'folder', label: 'Drive folder', value: s.folder || 'aqeelOS Backups', required: true }].filter(Boolean) });
      if (!f) return;
      if (await A.act(null, () => A.ui('/backups/settings', { method: 'PUT', body: { hour: Number(f.hour), keep: Number(f.keep), folder: f.folder.trim(), ...(f.account ? { account: f.account } : {}) } }), 'Saved.') !== undefined) draw();
    }
    if (what === 'restore') {
      const drive = !!d?.google?.connected;
      const dr = A.drawer({ title: 'Restore a backup.', sub: drive ? 'Pick one. It is downloaded and compared with the box first, and nothing changes until you say so.' : 'Pick one. It is compared with the box first, and nothing changes until you say so.', body: `<div class="bx-drawer-stack">${skLines()}</div>` });
      const l = await settle(A.ui('/backups/list'));
      if (!dr.isConnected) return;
      const items = bad(l) ? [] : l.items || [];
      dr.querySelector('.drawer-body').innerHTML = bad(l) || l.error ? empty('The backups could not be listed.', esc(l.error || l.err?.message || ''), 'folder', 'cau')
        : !items.length ? empty('No backups yet.', 'The first one runs tonight.', 'folder')
          : table([{ l: 'Backup' }, { l: 'Size', end: 1 }, { l: '', end: 1 }], items.map(x => ({ c: [two(esc(cap(dayTime(x.at) || x.name)), x.local ? 'On this box' : 'In Google Drive'), gb(x.size), btn('Prepare', { attrs: `data-prep="${esc(x.id)}" data-at="${esc(x.at || '')}"` })] })));
      dr.querySelector('.drawer-body').onclick = async e => {
        const pb = e.target.closest('[data-prep]'); if (!pb) return;
        if (!await A.confirm({ title: `Get the backup from ${dayTime(pb.dataset.at) || 'that night'} ready?`, body: drive ? 'It is downloaded and compared with the box. Nothing on the box changes yet.' : 'It is unpacked next to the agents and compared with them. Nothing on the box changes yet.', yes: 'Prepare', no: 'Cancel', danger: false })) return;
        if (await A.act(pb, () => A.ui('/backups/prepare', { body: { id: pb.dataset.prep } }), 'Getting it ready. Nothing on the box changes.') !== undefined) { A.closeDrawer(); draw(); }
      };
    }
    if (what === 'cancel') {
      if (!await A.confirm({ title: 'Throw the prepared backup away?', body: 'The downloaded copy is deleted. The backup itself stays where it is.', yes: 'Throw It Away', no: 'Keep It' })) return;
      if (await A.act(b, () => A.ui('/backups/cancel', { body: {} }), 'Thrown away. Nothing on the box changed.') !== undefined) draw();
    }
    if (what === 'preview') {
      const p = d?.prepared; if (!p || !p.preview) { draw(); return; }
      const v = p.preview, ag = v.agents || { both: [], back: [], stay: [] }, names = l => l.map(A.agentName).join(', ');
      const pick = await ask(A, { title: `Restore from ${bkName(p.name).replace(/^The backup /, '')}?`, body: d.google?.connected ? 'The backup was downloaded and compared with the box.' : 'The backup was compared with the box.',
        html: facts([
          ['Agents', `${words(ag.both.length)} go${ag.both.length === 1 ? 'es' : ''} back`],
          ag.back.length && ['Come back', esc(names(ag.back))],
          ag.stay.length && ['Made since, stay', esc(names(ag.stay))],
          ['Files replaced', (v.change || 0).toLocaleString()],
          ['Files that come back', (v.add || 0).toLocaleString()],
          ['Files not in the backup, kept', (v.stay || 0).toLocaleString()]])
          + `<p class="note" data-tone="blue">What the agents have now is kept on the box first. The agents stop for a few minutes.</p>`,
        buttons: [['Cancel', '', 'ghost'], ['Restore Now', 'go', 'dark']] });
      if (pick !== 'go') return;
      if (await A.act(null, () => A.ui('/backups/restore', { body: {} }), 'Restoring. The agents stop for a few minutes.') !== undefined) draw();
    }
  };
  el.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act, b); }, sig);
  await draw();
  return () => { ac.abort(); clearTimeout(again); };
}
const skLines = () => '<span class="sk" style="width:70%"></span><span class="sk" style="width:55%"></span><span class="sk" style="width:82%"></span>';
