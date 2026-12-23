// AI box, Access (board "Apps9 aqeelOS Box Access"): the SSH keys that can sign in to the AI box, one per device or AI tool,
// the user people sign in as, and how to connect. Give a Device Access adds a public key; Remove asks first.
// Data: /ui/ssh-keys (owner only): GET { keys: [{ type, name, fp, protected }], host, port, user }; POST { name, key };
// PUT { fp, protected }; PUT { user }; DELETE { fp }. The server keeps no date a key was added or last used.
import { esc, words } from '../fmt.js';
import { head, card, btn, tag, table, two, empty } from '../ui.js';
import { settle, bad, facts, command, wireCopy, loading, memberLock, barBtn, loop } from './box-lib.js';

// a Linux user name, as the box would send it; anything else (a Windows account, nothing) is not the box's
const linuxUser = u => /^[a-z_][a-z0-9_-]{0,31}$/.test(String(u || ''));
const nice = n => String(n || '').replace(/-/g, ' ');
const short = fp => { const s = String(fp || ''); return s.length > 22 ? s.slice(0, 15) + '…' + s.slice(-4) : s; };

export async function render(A, r, el) {
  await A.css('box');
  if (!A.isAdmin()) { A.bar(''); el.innerHTML = head('Only the main admin manages access.', '') + memberLock('Only the main admin can open this page.', 'The main admin adds and removes the keys that reach the AI box.'); return; }
  const ac = new AbortController(), sig = { signal: ac.signal };
  let d = null;
  const draw = async () => {
    const [got, sys] = await Promise.all([settle(A.ui('/ssh-keys', { fresh: true })), settle(A.h('/system/stats', 'default'))]);
    if (!r.alive()) return;
    if (bad(got)) {
      A.bar('');
      el.innerHTML = got.err?.status === 403
        ? head('Only the main admin manages access.', 'SSH keys reach the whole AI box, so only the main admin of this aqeelOS sees and changes them.') + memberLock('Only the main admin can open this page.', 'Ask the main admin to give your device access.')
        : head('Access.') + A.fail('the SSH keys', got.err);
      return;
    }
    d = got;
    A.bar(barBtn(A, 'Give a Device Access', { kind: 'dark', icon: 'plus', act: 'add', main: true })).querySelector('[data-act="add"]').addEventListener('click', add);
    const keys = d.keys || [], n = keys.length;
    // the box's real address: a loopback name is the machine aqeelOS was opened on, never the box
    const host = [d.host, location.hostname].find(h => h && !loop(h)) || (!sys.err && sys.hostname) || '';
    // only a Linux user name the box sent: a PC account ("Komputer") or nothing means the box did not say
    const user = linuxUser(d.user) ? d.user : '', home = user === 'root' ? '/root' : '/home/' + user;
    const conn = user && host ? `ssh${d.port && +d.port !== 22 ? ' -p ' + d.port : ''} ${user}@${host}` : '';
    el.innerHTML = head(n ? `${words(n)} key${n > 1 ? 's' : ''} can sign in to the AI box.` : 'No key can sign in to the AI box yet.',
      'Each laptop or AI tool gets its own key, so you can remove one without touching the others. Only the public key is ever pasted here.')
      + card('SSH keys.', n ? table([{ l: 'Key', sort: 'text' }, { l: 'Fingerprint', mid: 1 }, { l: '', end: 1 }],
        keys.map(k => ({ c: [{ h: two(esc(nice(k.name)), esc(k.type)), v: k.name }, `<span class="mono" title="${esc(k.fp)}">${esc(short(k.fp))}</span>`,
          `<span class="bx-end">${k.protected ? tag('Protected', 'grey') + btn('Allow Removing', { kind: 'ghost', attrs: `data-prot="${esc(k.fp)}" data-on=""` })
            : btn('Protect', { kind: 'ghost', attrs: `data-prot="${esc(k.fp)}" data-on="1" title="Keep it from being removed by mistake"` }) + btn('Remove', { kind: 'danger-ghost', attrs: `data-del="${esc(k.fp)}" data-n="${esc(k.name)}"` })}</span>`] })), { cls: 'bx-keys' })
        : empty('No keys yet.', 'Give a device access to reach the box over SSH.', 'key', '', `<div class="empty-act">${btn('Give a Device Access', { act: 'add' })}</div>`), { flush: true })
      // round 3: with no user there is nothing to connect with, so one full-width card says so (two empty cards before, and
      // "as." alone on the last line); with a user, How to connect walks the three steps so it matches the six facts beside it
      + (!user ? card('Sign-in user.', empty('The box did not send its sign-in user.', 'Set the Linux user, like root or aqeel. The command to connect then shows here.', 'users', '', `<div class="empty-act">${btn('Set the User', { act: 'user' })}</div>`), { flush: true })
        : `<div class="grid2">${card('Sign-in user.', `<div class="bx-pad">${facts([['User', esc(user)], ['Home folder', esc(d.home || home)], ['Address', esc(host)], ['Port', esc(String(d.port || 22))], ['Run as admin', d.sudo == null ? (user === 'root' ? 'Yes, it is the admin user' : 'Not reported by the box') : d.sudo ? 'Yes, with sudo' : 'No'], ['Password sign-in', d.password == null ? 'Not reported by the box' : d.password ? 'On' : 'Off, keys only']])}</div>`, { flush: true, right: btn('Change', { kind: 'ghost', act: 'user' }) })}
        ${card('How to connect.', conn ? `<p class="bx-text">On a new device, make a key first.</p><div class="bx-gap">${command('ssh-keygen -t ed25519')}</div><p class="bx-text bx-gap">Then paste the line in ~/.ssh/id_ed25519.pub with Give a Device Access.</p><p class="bx-text bx-gap">From a device whose key is listed above, connect with this.</p><div class="bx-gap">${command(conn)}</div>`
          : empty('The command shows once the box sends its address.', 'The box sent its user but not its address.', 'terminal'), conn ? {} : { flush: true })}</div>`);
  };

  const add = async () => {
    const v = await A.form({ title: 'Give a device access.', sub: 'One line starting with ssh-ed25519 or ssh-rsa. Never paste a private key, the file without .pub.', yes: 'Give Access', wide: true, fields: [
      { name: 'name', label: 'Name the device', required: true, placeholder: 'Sam\'s laptop' },
      { name: 'key', label: 'Its public key', type: 'textarea', rows: 4, required: true, placeholder: 'ssh-ed25519 AAAA… my-laptop', hint: 'Copy the whole line from ~/.ssh/id_ed25519.pub.' }] });
    if (!v) return;
    const k = v.key.trim();
    if (!/^(ssh-ed25519|ssh-rsa|ssh-dss|ecdsa-sha2-nistp\d+|sk-\S+)\s+[A-Za-z0-9+/]{40,}={0,3}(\s|$)/.test(k)) { A.toast('This is only part of a key. Copy the whole line from the file.', 'neg'); return; }
    if (/PRIVATE KEY/.test(k)) { A.toast('That is a private key. Paste the .pub file instead.', 'neg'); return; }
    if (await A.act(null, () => A.ui('/ssh-keys', { body: { name: v.name.trim(), key: k } }), `${v.name.trim()} can sign in now.`) !== undefined) draw();
  };
  el.addEventListener('click', async e => {
    const p = e.target.closest('[data-prot]');
    if (p) { if (await A.act(p, () => A.ui('/ssh-keys', { method: 'PUT', body: { fp: p.dataset.prot, protected: !!p.dataset.on } }), p.dataset.on ? 'The key is protected.' : 'This key can be removed now.') !== undefined) draw(); return; }
    const x = e.target.closest('[data-del]');
    if (x) {
      const name = nice(x.dataset.n);
      if (!await A.confirm({ title: `Remove ${name}?`, body: 'That device can no longer reach the AI box. Its AI tools lose access too.', yes: 'Remove', no: 'Cancel' })) return;
      if (await A.act(x, () => A.ui('/ssh-keys', { method: 'DELETE', body: { fp: x.dataset.del } }), `${name} removed.`) !== undefined) draw();
      return;
    }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'add') add();
    if (b.dataset.act === 'user') {
      const v = await A.form({ title: 'Change the sign-in user.', sub: 'The Linux user people sign in as over SSH.', fields: [{ name: 'user', label: 'User', value: linuxUser(d?.user) ? d.user : '', required: true, placeholder: 'root' }] });
      if (!v) return;
      if (await A.act(null, () => A.ui('/ssh-keys', { method: 'PUT', body: { user: v.user.trim() } }), 'Saved.') !== undefined) draw();
    }
  }, sig);
  wireCopy(A, el, sig);
  el.innerHTML = loading('Access.', 'Reading the keys.');
  await draw();
  return () => ac.abort();
}
