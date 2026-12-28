// The Changes tab (board "Changes"): what is different since the last commit, file by file and line by line, and every version Code
// or a person saved before. One change, one file or everything can be put back; each time that is a new version, so nothing is lost.
import { esc, plural, when, alone } from '../fmt.js';
import { icon } from '../icons.js';
import { btn, preMark, two } from '../ui.js';
import { listMenu } from './chat-ui.js';
import { ib, mid, sm, pm, win, area, cancel } from './code-ui.js';
import { diffLines, count, markBlocks, blockText, hunks, paint } from './code-text.js';
import { branchMenu, gitMenu, prCard, getNew, push } from './code-git.js';

const base = p => p.split('/').pop(), said = l => String(l || '').replace(/^(Claude|Codex|GPT|Gemini|Hermes|AI): /, '');

export function changesTab(ctx, tools, body) {
  const A = ctx.A, id = ctx.p.id, shut = new Set(), full = new Set(), openV = new Map(); let work = null, pr = null, gone = false, stale = false, msg = '', asked = 0, prN = 0;
  body.classList.add('cn-scroll', 'cn-chg');
  const git = () => ctx.git;

  // ---------- one file: what was taken out and what came in ----------
  function fileHtml(f, v) {
    const k = (v || '') + ':' + f.path, kind = f.before == null ? 'New' : f.after == null ? 'Deleted' : '', lines = f.skipped ? [] : f.l ||= diffLines(f.before, f.after), [a, d] = count(lines);
    if (f.big === undefined) { f.big = lines.length > 400 && a + d > 120; if (f.big && !full.has(k)) shut.add(k); } const n = f.before != null && f.after != null && !f.skipped ? f.n ??= markBlocks(lines) : 0, seen = new Set(), on = !shut.has(k);
    const rows = !on || f.skipped ? '' : f.before === f.after ? '<p class="cn-nop">This was changed back afterwards</p>'
      : `<div class="cn-code cn-diff">${(full.has(k) ? lines.map((l, i) => ({ ...l, no: i + 1 })) : hunks(lines)).slice(0, 3000).map(r => { if (r.type === 'skip') return `<button type="button" class="cn-skip" data-c="whole">${plural(r.count, 'line')} the same</button>`; let u = ''; if (n > 1 && r.block !== undefined && !seen.has(r.block)) { seen.add(r.block); u = `<button type="button" class="cn-undo1" data-c="block" data-b="${r.block}">Undo This Change</button>`; } return `<div class="cn-ln${r.type === 'same' ? '' : ' ' + r.type}" data-l="${r.no}" title="Say something about this line"><i>${r.no}</i><code>${paint(r.text, f.path) || ' '}</code>${u}</div>`; }).join('')}</div>`;
    return `<section class="cn-dfile" data-file="${esc(f.path)}"${v ? ` data-v="${esc(v)}"` : ''}><div class="cn-dh"><button type="button" class="cn-dt" data-c="fold"${f.skipped ? ' disabled' : ` aria-expanded="${on}"`}>${icon('doc')}<span title="${esc(f.path)}">${esc(base(f.path))}</span>${kind ? `<small>${kind}</small>` : ''}</button>${f.skipped ? `<span class="cn-dim">${/binary/i.test(f.skipped) ? 'Not text' : 'Too large to show'}</span>` : pm(a, d)}${ctx.phone ? '' : ib('external', 'Open in Files', 'cn-hov', 'data-c="open"')}${f.before === f.after ? '' : ctx.phone ? ib('undo', 'Undo this file', '', 'data-c="undo"') : sm('Undo This File', { kind: 'ghost', attrs: 'data-c="undo"' })}</div>${rows}</section>`;
  }

  // ---------- the bar and the page ----------
  function bar() {
    const g = git(); let h = '';
    if (!g) h = '<span class="cn-dim">Reading</span>'; else if (!g.git) h = `<span class="cn-dim">Every version is kept on ${esc(ctx.pc.here ? 'this computer' : ctx.pc.name)}</span><span class="grow"></span>${ib('more', 'More for GitHub', '', 'data-c="more" aria-haspopup="menu" aria-expanded="false"')}`;
    else { const s = g.conflicts ? 'Files need joining' : [g.ahead && plural(g.ahead, 'commit') + ' to push', g.behind && `${g.behind} to pull`].filter(Boolean).join(', ') || (g.upstream ? 'Up to date' : g.github ? 'Not on GitHub yet' : ''); h = `<button class="cn-drop" type="button" data-c="branch" aria-haspopup="menu" aria-expanded="false">${icon('branch')}<span>${esc(g.branch || 'No branch')}</span>${icon('down', 'chev')}</button><span class="cn-dim">${esc(s)}</span><span class="grow"></span>${g.remote ? sm('Pull', { attrs: 'data-c="pull"' }) + sm(ctx.phone && g.ahead ? `Push ${g.ahead}` : 'Push', { attrs: 'data-c="push"' }) : ''}${ib('more', 'More for GitHub', '', 'data-c="more" aria-haspopup="menu" aria-expanded="false"')}`; }
    if (tools.dataset.h !== h) { tools.dataset.h = h; tools.innerHTML = h; }
  }
  function draw() {
    if (gone) return; bar(); const g = git(), vs = ctx.versions, y = body.scrollTop, m = body.querySelector('[name="msg"]'); if (m) msg = m.value; const at = m && document.activeElement === m ? m.selectionStart : -1;
    if (!work) { body.innerHTML = `<div class="cn-mid">${preMark(40)}</div>`; return; }
    const l = g?.git ? work : [], sum = l.reduce((s, f) => { if (f.skipped) return s; const [a, d] = count(f.l ||= diffLines(f.before, f.after)); return [s[0] + a, s[1] + d]; }, [0, 0]), n = g?.changed || l.length;
    const commit = g?.conflicts ? `<div class="cn-commit"><div class="cn-row"><span><b>${plural(g.conflicts, 'file')} changed on both sides</b></span></div><div class="cn-row">${btn('Ask Code to Join Them', { attrs: 'data-c="join"' })}${btn('Stop the Merge', { kind: 'ghost', attrs: 'data-c="abort"' })}</div></div>`
      : l.length ? `<div class="cn-commit"><div class="cn-row"><span><b>${plural(Math.max(n, l.length), 'file')} changed since the last commit</b></span>${pm(...sum)}</div><div class="cn-row"><input class="input" name="msg" placeholder="${esc(vs[0]?.label && !/^Edit /.test(vs[0].label) ? said(vs[0].label).replace(/\.$/, '').slice(0, 70) : 'Say what changed')}" aria-label="What changed" maxlength="2000" autocomplete="off" value="${esc(msg)}">${ctx.phone ? '' : sm('Write It for Me', { kind: 'ghost', attrs: 'data-c="write"' })}${btn('Commit', { attrs: 'data-c="commit"' })}</div></div>` : '';
    const past = vs.map(v => { const o = openV.get(v.id); return `<div class="cn-verb" data-ver="${esc(v.id)}"><div class="cn-ver">${two(esc(said(v.label).replace(/\.$/, '')), esc(`${plural(v.files.length, 'file')}, ${when(v.time)}`))}${sm(o ? 'Hide' : 'Show', { kind: 'ghost', attrs: `data-c="show" aria-expanded="${!!o}"` })}${ctx.phone ? ib('more', 'More for this version', '', 'data-c="vmore" aria-haspopup="menu" aria-expanded="false"') : sm('Go Back to Before This', { kind: 'ghost', attrs: 'data-c="restore"' })}</div>${!o ? '' : o === 1 ? `<div class="cn-wait">${preMark(24)}</div>` : typeof o === 'string' ? `<p class="cn-nop">${esc(o)}</p>` : o.map(f => fileHtml(f, v.id)).join('')}</div>`; }).join('');
    body.innerHTML = (pr ? prCard(ctx, pr, again) : '') + commit + l.map(f => fileHtml(f)).join('') + (g?.git && n > l.length && l.length ? `<p class="cn-nop">The first ${l.length} of ${n} files are shown</p>` : '')
      + (past ? `<p class="cn-sec">${g?.git ? 'Earlier versions' : 'Versions'}</p>${past}` : l.length || pr ? '' : mid('branch', 'Nothing changed yet', 'What Code changes shows here line by line, and you can put any of it back'));
    body.scrollTop = y; if (at >= 0) { const x = body.querySelector('[name="msg"]'); x?.focus({ preventScroll: true }); x?.setSelectionRange(at, at); }
  }
  async function load() {
    const n = ++asked; try { const w = await ctx.work(); if (n !== asked || gone) return; work = w.map(f => ({ ...f })); } catch (e) { work = []; } draw();
    if (git()?.github && Date.now() - prN > 60000) { prN = Date.now(); ctx.api('/git/pr?projectId=' + id).then(x => { if (!gone) { pr = x.pr && x.pr.state === 'OPEN' ? x.pr : null; draw(); } }, () => {}); }
  }
  const again = () => { prN = 0; ctx.changed(); };
  const readV = async v => { try { const x = await ctx.api(`/changes?projectId=${id}&versionId=${encodeURIComponent(v)}`); openV.set(v, x.files.map(f => ({ ...f }))); } catch (e) { openV.set(v, alone(e.message)); } if (!gone) draw(); };
  async function openVersion(v, path) {
    if (v && ctx.versions.some(x => x.id === v)) { if (!Array.isArray(openV.get(v))) { openV.set(v, 1); draw(); await readV(v); } } else v = '';
    if (path) { const k = v + ':' + path; if (shut.delete(k)) full.delete(k); draw(); } const box = v ? body.querySelector(`[data-ver="${CSS.escape(v)}"]`) : body, to = path ? box?.querySelector(`[data-file="${CSS.escape(path)}"]`) : v ? box : null;
    if (to) to.scrollIntoView({ block: 'start' }); else if (path) ctx.open('files', path);
  }

  // ---------- presses ----------
  const tell = (t, b) => A.act(b, async () => { await ctx.tell(t); });
  async function undoFile(f, v, b) {
    const add = f.before == null, name = base(f.path); if (!(await A.confirm({ title: add ? `Take ${name} out again?` : `Undo what changed in ${name}?`, body: add ? 'It is new, so it is deleted from the folder. You can bring it back from Versions.' : f.after == null ? 'The file comes back as it was before.' : 'The file goes back to how it was before. That is a new version, so you can undo it too.', yes: add ? 'Delete It' : 'Undo It', no: 'Cancel', danger: add }))) return;
    const x = await A.act(b, () => (v ? ctx.api('/revert-file', { projectId: id, versionId: v, path: f.path }) : add ? ctx.api('/file/delete', { projectId: id, path: f.path }) : ctx.api('/file', { projectId: id, path: f.path, content: f.before })), add ? 'Deleted' : 'Undone'); if (x) { if (v) openV.delete(v); again(); }
  }
  async function undoBlock(f, v, i, b) {
    const l = f.l, out = []; let hit = 0; for (const r of l) { if (r.block === i) { if (r.type === 'del') out.push(r.text); hit = 1; } else if (r.type !== 'del') out.push(r.text); } if (!hit) return;
    const x = await A.act(b, () => (v ? ctx.api('/revert-block', { projectId: id, versionId: v, path: f.path, index: i, expect: blockText(l, i) }) : ctx.api('/file', { projectId: id, path: f.path, content: out.join('\n') })), 'Undone'); if (x) { if (v) openV.delete(v); again(); }
  }
  function remark(f, r) {
    if (!ctx.chat) return A.toast('Open a chat first', 'neg'); win({ title: `Line ${r.no} of ${base(f.path)}`, text: r.text.trim().slice(0, 160), body: area('t', { rows: 3, ph: 'Say what Code should do here', focus: true }), acts: cancel + btn('Add to Your Message', { kind: 'dark', attrs: 'data-ok' }), wire(box, end, v) { box.querySelector('[data-ok]').onclick = () => { const t = v('t').trim(); if (!t) return end(); ctx.chat.point({ label: `${base(f.path)}, line ${r.no}`, text: `${f.path} line ${r.no}${r.type === 'del' ? ' (removed line)' : ''}: \`${r.text.trim().slice(0, 160)}\` — ${t}` }); end(); A.toast('It is in your message'); }; } });
  }
  async function goBack(b, ver) {
    const x = ctx.versions.find(q => q.id === ver); if (await A.confirm({ title: 'Go back to before this?', body: `The files go back to how they were before “${said(x?.label || 'this').replace(/\.$/, '').slice(0, 80)}”. That is a new version, so you can undo it too.`, yes: 'Go Back', no: 'Cancel', danger: false })) { const r = await A.act(b, () => ctx.api('/restore', { projectId: id, versionId: ver }), 'The files are back'); if (r) again(); }
  }
  async function onPress(e) {
    const b = e.target.closest('[data-c]'), ln = e.target.closest('.cn-ln'), s = e.target.closest('[data-file]'), v = s?.dataset.v || '', f = s && (v ? openV.get(v) : work)?.find?.(x => x.path === s.dataset.file), k = f && v + ':' + f.path;
    if (!b) { if (ln && f && !String(getSelection())) { const no = +ln.dataset.l, t = ln.classList.contains('add') ? 'add' : ln.classList.contains('del') ? 'del' : 'same', r = (full.has(k) ? f.l.map((l, i) => ({ ...l, no: i + 1 })) : hunks(f.l)).find(x => x.no === no && x.type === t); if (r) remark(f, r); } return; }
    const c = b.dataset.c, ver = b.closest('[data-ver]')?.dataset.ver, g = git();
    if (c === 'branch') return branchMenu(ctx, b, g, again); if (c === 'more') return gitMenu(ctx, b, g || { git: false }, again); if (c === 'pull') return A.act(b, () => getNew(ctx, again)); if (c === 'push') return A.act(b, () => push(ctx, g, again));
    if (c === 'fold') { shut.has(k) ? shut.delete(k) : shut.add(k); f.big = false; return draw(); } if (c === 'whole') { full.add(k); return draw(); } if (c === 'open') return ctx.open('files', f.path); if (c === 'undo') return undoFile(f, v, b); if (c === 'block') return undoBlock(f, v, +b.dataset.b, b);
    if (c === 'show') { if (openV.has(ver)) { openV.delete(ver); return draw(); } openV.set(ver, 1); draw(); return readV(ver); }
    if (c === 'vmore') return listMenu(b, [{ label: 'Go Back to Before This', icon: 'undo', run: () => goBack(b, ver) }], { label: 'More for this version' });
    if (c === 'restore') return goBack(b, ver);
    if (c === 'write') return tell('Review the uncommitted changes in this repository and commit them with a clear, conventional commit message. Do not push.', b);
    if (c === 'join') return tell('This repository has merge conflicts. Open each conflicted file, join both sides so nothing that matters is lost, remove the markers, check that the project still works, then finish the merge with a commit. Do not push.', b);
    if (c === 'abort') { const r = await A.act(b, () => ctx.api('/git/run', { projectId: id, action: 'merge-abort' }), 'The merge is stopped'); if (r) again(); return; }
    if (c === 'commit') { const i = body.querySelector('[name="msg"]'), t = i.value.trim() || (i.placeholder === 'Say what changed' ? '' : i.placeholder); if (!t) { i.focus(); return A.toast('Say in a few words what changed', 'neg'); } const r = await A.act(b, () => ctx.api('/git/run', { projectId: id, action: 'commit', message: t }), 'Committed'); if (r) { msg = ''; i.value = ''; again(); } }
  }
  tools.addEventListener('click', onPress); body.addEventListener('click', onPress);
  body.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.name === 'msg') { e.preventDefault(); body.querySelector('[data-c="commit"]').click(); } });
  bar(); draw(); const first = load();
  return {
    shown() { if (stale) { stale = false; load(); } }, changed() { openV.forEach((x, k) => { if (Array.isArray(x)) readV(k); }); if (body.closest('[hidden]')) stale = true; else load(); },
    async go(v, path) { await first; await openVersion(v, path); }, leave() { gone = true; },
  };
}
