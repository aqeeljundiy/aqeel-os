// A project folder shared with people in aqeelOS (boards "d-share", "d-conflict"): who is in it, taking and sending versions,
// going back to an older one, and choosing when two people changed the same lines. The files travel through aqeelOS itself,
// each person's own Code does the work (code/team.mjs); nobody needs GitHub for it.
import { icon } from '../icons.js';
import { esc, plural, alone, when, listWords } from '../fmt.js';
import { btn, two, note, empty, avatar, skLines } from '../ui.js';
import { listMenu, cssReady } from './chat-ui.js';
import { C, link } from './code-api.js';
import { win, field, inp, check, cancel, col, sm, sel, codeAv } from './code-ui.js';
import { askCode, diffHtml } from './code-git.js';

const ROLES = { push: 'Can edit', pull: 'Can look' }, ROLE_BTN = { push: 'Can Edit', pull: 'Can Look' };
const first = n => String(n || 'them').split(' ')[0], names = l => listWords(l || []) || 'your team';
const plain = e => { const m = String(e?.message || ''); return /wait for the ai/i.test(m) ? 'Code is at work in this project. Wait until it is done.' : /conflict markers/i.test(m) ? 'The file still has the marks of both versions in it (<<<<<<<). Finish joining it first.' : alone(m) || 'That did not work'; };
const trim = t => String(t ?? '').replace(/\r?\n$/, '');   // the last line end is not a line
const call = (pc, route, body) => C.api(pc, '/team' + route, body).catch(e => { throw Error(plain(e)); });
const face = (A, id, name, size = 32) => (id === A.me?.id && A.personAv ? A.personAv(A.me, size) : avatar(id, name, size));
// my name for a side of a conflict or a list, and the others' names
const named = (A, id, name) => (id === A.me?.id ? A.me?.name || name || 'You' : name || 'Somebody');

// ---------- share it, and who is in it ----------
export async function share(A, pc, p, after) {
  await cssReady(A, 'code-project');
  let people = null, team = p.team ? null : false, err = '', role = 'push', me = A.me?.id || '', want = [], remotes = [], chats = true, q = '';
  const owner = () => !team || team.role === 'owner' || team.owner === me;
  const members = () => (team ? (team.members || []).map(m => ({ uid: m.uid, name: m.name, role: m.role })) : want);
  win({ title: `Share ${p.name}`, width: 520, body: '<div class="cn-col2" data-l></div>', acts: '<span data-acts class="cp-acts"></span>',
    wire(box, end, v) {
      const l = box.querySelector('[data-l]'), acts = box.querySelector('[data-acts]');
      const hits = () => { const k = q.trim().toLowerCase(), has = new Set([me, team?.owner, ...members().map(m => m.uid)]); return !k ? [] : (people || []).filter(x => !has.has(x.id) && ((x.name || '') + ' ' + (x.username || '')).toLowerCase().includes(k)).slice(0, 5); };
      const drawHits = () => { const h = hits(), n = l.querySelector('[data-hits]'); if (!n) return; n.innerHTML = q.trim() && people ? (h.length ? `<div class="cn-list">${h.map(x => `<button type="button" class="cn-r" data-add="${esc(x.id)}">${avatar(x.id, x.name, 32)}${two(esc(x.name), esc(x.username || ''))}${icon('plus')}</button>`).join('')}</div>` : `<p class="cp-dim">Nobody in aqeelOS has this name. An admin can invite them under System, Team.</p>`) : ''; };
      const draw = () => {
        const mine = owner(), t = team || null, os = t ? [{ uid: t.owner, name: t.ownerName, own: true }] : [{ uid: me, name: A.me?.name || 'You', own: true }];
        if (err) { l.innerHTML = note(esc(err), 'warn', 'cau'); acts.innerHTML = btn('Close', { kind: 'ghost', attrs: 'data-no' }) + btn('Try Again', { attrs: 'data-again' }); return; }
        if (team === null || !people) { l.innerHTML = `<div class="cn-list">${skLines(3)}</div>`; acts.innerHTML = btn('Close', { kind: 'ghost', attrs: 'data-no' }); return; }
        const rows = [...os, ...members()].map(m => `<div class="cn-r">${face(A, m.uid, m.name)}${two(esc(named(A, m.uid, m.name)), m.own ? 'Owner' : t ? ROLES[m.role] : 'Gets it when you press Share')}${m.own ? '' : mine ? `<button class="btn btn-sm cp-role" type="button" data-role="${esc(m.uid)}" aria-haspopup="menu" aria-expanded="false"><span>${ROLE_BTN[m.role]}</span>${icon('down', 'chev')}</button>` : ''}</div>`).join('');
        l.innerHTML = (mine ? `<div><div class="cn-inv">${inp('who', { ph: 'Name or email', value: q, focus: true })}${sel('role', ROLES[role])}${btn('Invite', { attrs: 'data-invite' })}</div><div data-hits class="cp-hits"></div></div>` : '')
          + `<div class="cn-list cn-scroll">${rows}</div>`
          + (mine && !t ? field('Name your team sees', inp('name', { value: p.name, max: 80 })) : '')
          + (mine ? check('chats', 'Share the chats too', chats, 'Everybody can read what was asked and what Code answered') : '')
          + (mine && chats && remotes.length ? note(`This project also goes to ${esc(listWords(remotes))}. The chats would go there too with the next push.`, 'warn', 'cau') : '');
        acts.innerHTML = t ? (mine ? btn('Stop Sharing', { kind: 'ghost', attrs: 'data-stop' }) : btn('Leave', { kind: 'ghost', attrs: 'data-leave' })) + btn('Done', { kind: 'dark', attrs: 'data-no' }) : cancel + btn('Share', { kind: 'dark', attrs: 'data-share' });
        drawHits();
      };
      // draw again without losing what is being typed or where the focus was
      const redraw = () => { const f = document.activeElement?.getAttribute?.('name'), nm = v('name'); draw(); if (nm != null && box.querySelector('[name=name]')) box.querySelector('[name=name]').value = nm; if (f) { const n = box.querySelector(`[name="${f}"]`); n?.focus(); n?.setSelectionRange?.(n.value.length, n.value.length); } };
      const load = async () => {
        err = ''; draw();
        try {
          const [x, s, r] = await Promise.all([call(pc, '/people'), p.team ? call(pc, '/status?projectId=' + p.id) : null, call(pc, '/remotes?projectId=' + p.id).catch(() => null)]);
          people = x.people || []; me = x.me || me; if (s) { team = s.team; if (s.gone) err = `${team?.ownerName || 'The owner'} does not share this project with you any more. Your copy stays on this computer.`; chats = !!team.chats; } remotes = r?.remotes || [];
        } catch (e) { err = e.message; }
        if (box.isConnected) redraw();
      };
      const save = async (b, next, done) => { const x = await A.act(b, () => call(pc, '/update', { projectId: p.id, members: next.map(({ uid, role: r }) => ({ uid, role: r })), chats }), done); if (x) { team = x.team; after?.(); } if (box.isConnected) redraw(); return x; };
      const add = async (id, b) => {
        const x = people.find(k => k.id === id); if (!x) return; q = ''; const m = { uid: x.id, name: x.name, role };
        if (team) await save(b, [...members(), m], `${x.name} is in it now`); else { want = [...want, m]; redraw(); } box.querySelector('[name=who]')?.focus();
      };
      box.addEventListener('input', e => { if (e.target.name === 'who') { q = e.target.value; drawHits(); } });
      box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.name === 'who') { e.preventDefault(); e.stopImmediatePropagation(); box.querySelector('[data-invite]')?.click(); } }, true);
      box.addEventListener('pick', e => { if (e.detail !== 'chats') return; chats = v('chats'); if (team) save(null, members(), chats ? 'The chats are shared too' : 'The chats stay with you'); else redraw(); });
      box.addEventListener('click', async e => {
        const t = x => e.target.closest(x);
        if (t('[data-again]')) return load();
        const ad = t('[data-add]'); if (ad) return add(ad.dataset.add, ad);
        if (t('[data-invite]')) { const h = hits(), exact = h.find(x => [x.name, x.username].some(n => String(n || '').toLowerCase() === q.trim().toLowerCase())); if (exact || h.length === 1) return add((exact || h[0]).id, t('[data-invite]')); box.querySelector('[name=who]').focus(); return A.toast(!q.trim() ? 'Write a name or an email first' : h.length ? 'More than one person fits. Pick one below.' : 'Nobody in aqeelOS has this name', 'neg'); }
        const rs = t('[data-sel="role"]'); if (rs) return listMenu(rs, Object.entries(ROLES).map(([k, label]) => ({ label, sub: k === 'push' ? 'Gets every version and sends new ones' : 'Gets every version, sends none', on: k === role, run: () => { role = k; rs.querySelector('span').textContent = label; } })), { width: 280, alignLeft: false, cls: 'cn-pop', label: 'What this person may do' });
        const rb = t('[data-role]'); if (rb) {
          const m = members().find(x => x.uid === rb.dataset.role), set = f => { const next = f(members()); if (team) return save(rb, next, next.length < members().length ? `${m.name} is out of it` : `${m.name}: ${ROLES[next.find(x => x.uid === m.uid).role].toLowerCase()}`); want = next; redraw(); };
          return listMenu(rb, [...Object.entries(ROLES).map(([k, label]) => ({ label, on: k === m.role, run: () => k !== m.role && set(l2 => l2.map(x => (x.uid === m.uid ? { ...x, role: k } : x))) })), '-', { label: 'Take ' + first(m.name) + ' Out', icon: 'x', danger: true, run: () => set(l2 => l2.filter(x => x.uid !== m.uid)) }], { width: 240, alignLeft: false, cls: 'cn-pop', label: m.name });
        }
        if (t('[data-stop]')) { if (await stop(A, pc, p, team, after)) end(); return; }
        if (t('[data-leave]')) { if (await leave(A, pc, p, after)) end(); return; }
        const go = t('[data-share]'); if (go) {
          if (!want.length) { box.querySelector('[name=who]').focus(); return A.toast('Invite somebody first', 'neg'); }
          const name = v('name').trim() || p.name, x = await A.act(go, () => call(pc, '/share', { projectId: p.id, name, chats, members: want.map(({ uid, role: r }) => ({ uid, role: r })) })); if (!x) return;
          team = x.team; await C.refresh(); after?.(); if (box.isConnected) redraw();
          if (x.warning) A.toast(alone(x.warning), 'neg'); else A.toast(`${p.name} is shared with ${names(want.map(m => m.name))}`);
        }
      });
      draw(); load();
    } });
}
async function stop(A, pc, p, team, after) {
  if (!await A.confirm({ title: `Stop sharing ${p.name}?`, body: `${names((team?.members || []).map(m => m.name)).replace(/^./, c => c.toUpperCase())} ${team?.members?.length === 1 ? 'keeps' : 'keep'} the files they have, and get nothing new from you. Your folder stays as it is.`, yes: 'Stop Sharing', no: 'Cancel' })) return;
  const x = await A.act(null, () => call(pc, '/unshare', { projectId: p.id }), 'It is not shared any more'); if (x) { await C.refresh(); after?.(); } return x;
}
export async function leave(A, pc, p, after) {
  if (!await A.confirm({ title: `Leave ${p.name}?`, body: 'You get no new versions and send none. The files you have stay on this computer. You can come back under New Project, Team.', yes: 'Leave', no: 'Cancel' })) return;
  const x = await A.act(null, () => call(pc, '/leave', { projectId: p.id }), 'You left it. Your files stay here.'); if (x) { await C.refresh(); after?.(); } return x;
}

// ---------- the newest version from the others, and mine to them ----------
// o: {btn, after, c: the chat that is open, chat}. A chat of somebody else that was gone on with gets a name of its own, so the address follows it
const follow = async (A, p, r, o) => { await C.refresh(); const to = o.c && r.renamed?.[o.c.id]; if (to) A.go(link(A, p.id, to)); o.after?.(); };
export async function pull(A, pc, p, o = {}) {
  const r = await A.act(o.btn, () => call(pc, '/pull', { projectId: p.id })); if (!r) return; await follow(A, p, r, o);
  if (r.conflicts?.length) { conflict(A, pc, p, { ...o, st: r }); return r; }
  A.toast(r.pulled ? `You have the newest version from ${names(r.from)}` : 'You have the newest version already'); return r;
}
export async function push(A, pc, p, o = {}) {
  const r = await A.act(o.btn, () => call(pc, '/push', { projectId: p.id })); if (!r) return; await follow(A, p, r, o);
  if (r.conflicts?.length) { A.toast('Somebody changed the same lines. Choose first, then send it.', 'neg'); conflict(A, pc, p, { ...o, st: r }); return r; }
  A.toast(r.pushed ? `Your team has ${r.pushed === 1 ? 'your file' : `your ${r.pushed} files`} now` : 'Your team has everything already'); return r;
}

// ---------- the versions, with a way back ----------
const DID = { A: 'New', M: 'Changed', D: 'Deleted' };
export function history(A, pc, p, after) {
  cssReady(A, 'code-project'); let l = null, open = -1; const look = p.team?.role === 'pull';
  win({ title: `Versions of ${p.name}`, text: look ? 'Only people who can edit can go back to one' : 'Going back makes a new version with the old files. Nothing in this list goes away.', width: 560, body: `<div class="cn-list cn-scroll" data-l>${skLines(4)}</div>`, acts: btn('Close', { kind: 'ghost', attrs: 'data-no' }),
    wire(box, end) {
      const out = box.querySelector('[data-l]');
      const draw = () => { out.innerHTML = l.map((h, i) => { const fs = (h.files || []).filter(([, f]) => !f.startsWith('.code-team/')); return `<div class="cn-r cp-v"><button type="button" class="cp-vh" data-v="${i}" aria-expanded="${open === i}">${face(A, h.user, h.name)}${two(esc(h.summary || 'Changes'), esc(`${named(A, h.user, h.name)}, ${String(when(h.at)).replace(/^Yesterday/, 'yesterday')}`))}${fs.length ? icon(open === i ? 'down' : 'right', 'chev') : ''}</button>${i === 0 ? '<span class="cn-v">The newest</span>' : look ? '' : sm('Go Back', { attrs: `data-back="${i}"` })}${open === i && fs.length ? `<ul class="cp-files">${fs.slice(0, 40).map(([s, f]) => `<li><span>${esc(f)}</span><small>${DID[s[0]] || 'Changed'}</small></li>`).join('')}${fs.length > 40 ? `<li><small>${plural(fs.length - 40, 'more file')}</small></li>` : ''}</ul>` : ''}</div>`; }).join('') || empty('No version yet', 'Each time somebody sends changes, a version shows here', 'clock'); };
      const load = () => call(pc, '/history?projectId=' + p.id).then(x => { l = x.pushes || []; if (out.isConnected) draw(); }).catch(e => { if (out.isConnected) out.innerHTML = empty('The versions did not load', esc(e.message), 'warn', 'cau', sm('Try Again', { attrs: 'data-again' })); });
      out.addEventListener('click', async e => {
        if (e.target.closest('[data-again]')) { out.innerHTML = skLines(4); return load(); }
        const h = e.target.closest('[data-v]'); if (h) { const i = +h.dataset.v; open = open === i ? -1 : i; draw(); out.querySelector(`[data-v="${i}"]`)?.focus(); return; }
        const b = e.target.closest('[data-back]'); if (!b) return; const x = l[+b.dataset.back];
        if (!await A.confirm({ title: `Go back to the version of ${String(when(x.at)).replace(/^Yesterday/, 'yesterday')}?`, body: `Everybody gets the files as ${named(A, x.user, x.name)} sent them then. The versions after it stay in the list, so you can come back.`, yes: 'Go Back', no: 'Cancel', danger: false })) return;
        const r = await A.act(b, () => call(pc, '/restore', { projectId: p.id, commit: x.after })); if (!r) return;
        await C.refresh(); after?.(); if (r.conflicts?.length) { end(); return conflict(A, pc, p, { st: r, after }); }
        A.toast('Everybody has that version again'); open = -1; load();
      });
      load();
    } });
}

// ---------- two versions of one file ----------
// o: {st: an answer that has the conflicts already, after, chat, tell, c}. One file after the other, until none is left
export async function conflict(A, pc, p, o = {}) {
  await cssReady(A, 'code-project');
  let l = o.st?.conflicts || null, from = names(o.st?.from), d = null, err = '', see = false, busy = false;
  win({ title: 'Two versions of one file', width: 560, body: '<div data-l class="cn-col2"></div>', acts: btn('Undo the Update', { kind: 'ghost', attrs: 'data-abort' }) + btn('Close', { attrs: 'data-no' }),
    wire(box, end) {
      const h = box.querySelector('h3'), out = box.querySelector('[data-l]'), cur = () => l?.[0], they = () => (d?.from?.length ? names(d.from) : from);
      const side = s => (!s ? '' : s.gone ? 'The file is deleted' : s.big ? 'A big file' : s.binary ? 'Not a text file' : plural(trim(s.text).split('\n').length, 'line'));
      const draw = () => {
        const c = cur(); h.textContent = c ? `${c.path.split('/').pop()} was changed by 2 people` : 'Two versions of one file';
        if (err) { out.innerHTML = note(esc(err), 'warn', 'cau'); return; } if (!l || !d) { out.innerHTML = `<div class="cn-list">${skLines(3)}</div>`; return; }
        const w = they(), text = x => x && !x.gone && !x.big && !x.binary, show = text(d.mine) && text(d.theirs), r = (av, t, s, label, k) => `<div class="cn-r">${av}${two(esc(t), esc(s))}${btn(label, { attrs: `data-k="${k}"${busy ? ' disabled' : ''}` })}</div>`;
        out.innerHTML = `<p class="cp-dim">You and ${esc(w)} changed the same lines${l.length > 1 ? `. ${plural(l.length - 1, 'more file')} after this one.` : ''}</p><div class="cn-list">${r(face(A, A.me?.id, A.me?.name || 'You'), 'Your version', side(d.mine), 'Keep Mine', 'mine')}${r(avatar(w, w, 32), w === 'your team' ? 'Their version' : `The version of ${w}`, side(d.theirs), 'Take Theirs', 'theirs')}${r(codeAv(32), 'Both together', 'Code joins them, you check', 'Join Them', 'join')}${r(`<span class="cn-tile">${icon('doc')}</span>`, 'The file as it is now', 'After you or Code joined it', 'Use It', 'combined')}</div>`
          + (show ? `<button type="button" class="cp-see" data-see aria-expanded="${see}">${icon(see ? 'down' : 'right', 'chev')}<span>See the lines</span></button>${see ? `<div class="cn-code cn-diff cp-diff">${diffHtml(trim(d.mine.text), trim(d.theirs.text), c.path)}</div><p class="cp-dim">Red is yours, green is from ${esc(w)}</p>` : ''}` : '');
      };
      const load = async () => {
        d = null; err = ''; see = false; draw();
        try { if (!l) { const s = await call(pc, '/status?projectId=' + p.id); l = s.conflicts || []; from = names(s.from); } if (!l.length) return finish(); const at = cur().path, x = await call(pc, `/conflict?projectId=${p.id}&path=${encodeURIComponent(at)}`); if (cur()?.path === at) d = x; }
        catch (e) { err = e.message; } if (box.isConnected) draw();
      };
      const finish = () => { end(); C.refresh(); o.after?.(); A.toast('Everything is joined', '', p.team?.role === 'pull' ? null : { label: 'Send It', run: () => push(A, pc, p, { after: o.after, c: o.c, chat: o.chat }) }); };
      box.addEventListener('click', async e => {
        if (e.target.closest('[data-see]')) { see = !see; draw(); out.querySelector('[data-see]')?.focus(); return; }
        if (e.target.closest('[data-abort]')) { if (!await A.confirm({ title: 'Undo the update?', body: `Your files go back to how they were before you took the version of ${they()}. What you joined so far goes away. You can take it again at any time.`, yes: 'Undo the Update', no: 'Cancel' })) return; if (await A.act(e.target.closest('button'), () => call(pc, '/abort', { projectId: p.id }), 'Your files are as they were')) { end(); C.refresh(); o.after?.(); } return; }
        const b = e.target.closest('[data-k]'); if (!b) return; const k = b.dataset.k, c = cur().path;
        if (k === 'join') {
          const w = they(), t = x => (x?.gone ? '(the file is deleted)' : x?.text || ''), small = !d.mine.big && !d.theirs.big && t(d.mine).length + t(d.theirs).length < 9000;
          end(); askCode({ A, p, chat: o.chat, tell: o.tell }, 'Combine two versions of ' + c + ' after a team folder pull: keep what each version adds, and write the result to ' + c + ' with no conflict markers left. Do not run git commands; I mark it as combined in Code afterwards.\n\n' + (small ? 'My version:\n```\n' + t(d.mine) + '\n```\n\n' + w + '’s version:\n```\n' + t(d.theirs) + '\n```' : 'The versions are big: read mine with git show :2:' + c + ' and ' + w + '’s with git show :3:' + c + '.')); return;
        }
        busy = true; draw(); const x = await A.act(null, () => call(pc, '/resolve', { projectId: p.id, path: c, choice: k }), k === 'mine' ? 'Your version stays' : k === 'theirs' ? `The version of ${they()} stays` : 'The file is used as it is'); busy = false;
        if (!x) return draw(); l = x.left || []; if (!l.length) finish(); else load();
      });
      draw(); load();
    } });
}
