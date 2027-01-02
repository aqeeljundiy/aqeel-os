// The Changes tab (board "Changes"): what is different since the last commit, file by file and line by line, and every version Code
// or a person saved before. One change, one file or everything can be put back; each time that is a new version, so nothing is lost.
import { esc, plural, when, alone } from '../fmt.js';
import { scopeKey } from './code-api.js';
import { draftCopies } from './drafts.js';
import { icon } from '../icons.js';
import { btn, preMark, two } from '../ui.js';
import { listMenu, cssReady } from './chat-ui.js';
import { ib, mid, sm, pm, win, area, cancel } from './code-ui.js';
import { diffLines, count, markBlocks, blockText, hunks, sideRows, linePoint, paint, checkedRevision, chooseRestore } from './code-text.js';
import { fileLabels, checksRow, showChecks, moveFocus, branchMenu, gitMenu, prCard, getNew, push } from './code-git.js';

const base = p => p.split('/').pop(), said = l => String(l || '').replace(/^(Claude|Codex|GPT|Gemini|Hermes|AI): /, '');

export { checkSummary } from './code-git.js';
export function answerFiles(ids, changes) {
  const files = new Map();
  for (const [i, change] of changes.entries()) {
    if (!Array.isArray(change?.files) || change.error) throw Error(change?.error || 'Some files could not be read.');
    for (const f of change.files) {
      const first = files.get(f.path);
      files.set(f.path, first ? { ...f, before: first.before, beforeMode: first.beforeMode, oldRevision: first.oldRevision, version: first.version, hidden: first.hidden || f.hidden, skipped: first.skipped || f.skipped } : { ...f, version: ids[i] });
    }
  }
  return [...files.values()];
}
export async function addComment(chat, point) {
  try { return await chat?.point(point) === true; } catch { return false; }
}

// The workspace row disappears once Changes opens. A slow comparison must not
// move focus if the person has already moved to another control.
export function focusReview(section) {
  const doc = section.ownerDocument;
  if (doc.activeElement === doc.body)
    section.querySelector('[data-tick=file]:enabled, [data-c=fold]:enabled, [data-c=show]:enabled, [data-c=back-changes]')?.focus({ preventScroll: true });
}

export function safeParts(f) {
  if (!f.proof || f.staged || (f.secret && !f.secretHunks)) return new Set();
  const parts = new Set(Array.from({ length: f.parts }, (_, i) => i));
  for (const i of f.secretHunks || []) parts.delete(i);
  return parts;
}
export const needsConsent = f => f.secretHunks ? f.secretHunks.some(i => f.take.has(i)) : !!(f.secret && f.take.size);

export function reviewSelection(f) {
  const { path, proof, take, mode, parts } = f, last = parts - (mode ? 1 : 0);
  const hunks = [...take].filter(i => i < last).sort((a, b) => a - b);
  return { path, proof, ...(mode ? { mode: take.has(last) } : {}), ...(!hunks.length || hunks.length < last ? { hunks } : {}) };
}

export function restoreTicks(files, kept) {
  const old = new Map(kept.map(f => [f.path, f]));
  for (const f of files) {
    const prior = old.get(f.path);
    f.take = new Set(f.proof && f.proof === prior?.proof ? [...prior.take].filter(i => Number.isInteger(i) && i >= 0 && i < f.parts) : []);
  }
}

export function changesTab(ctx, tools, body) {
  const A = ctx.A, id = ctx.p.id, shut = new Set(), full = new Set(), openV = new Map(); let work = null, reply = null, pr = null, gone = false, stale = false, msg = '', asked = 0, prN = 0;
  body.classList.add('cn-scroll', 'cn-chg');
  cssReady(A, 'code-review');
  let legacy = [], warning = '', error = '', refused = '', reviewedHead = '', detached = false, sending = false, running = false, split = false;
  const git = () => ctx.git;
  const checked = () => git()?.checked ?? legacy;
  const selected = () => (work || []).filter(f => f.proof && f.take?.size).map(reviewSelection);
  const owner = A.me, draft = draftCopies(scopeKey(owner, ctx.pc, id), null, 'commit');
  let kept = draft.read(), writes = 0, warned = false;
  msg = kept?.text || '';
  function saveTitle() {
    if (gone || owner !== A.me || (A.session && !A.session.current(owner.id))) return;
    writes++;
    const files = (work || []).filter(f => f.take.size).map(f => ({ path: f.path, proof: f.proof, take: [...f.take] }));
    const ok = draft.write(msg || files.length ? { text: msg, files } : null);
    if (!ok && !warned) A.toast('Copy the title before leaving. Could not save this draft.');
    warned = !ok;
  }
  const unwatch = draft.onReceipt(() => {
    if (warned || gone) return;
    msg = ''; kept = null; const input = body.querySelector('[name=msg]'); if (input) input.value = '';
    for (const f of work || []) f.take.clear();
    if (!sending) { draw(); again(); }
  });
  body.addEventListener('input', e => { if (e.target.name === 'msg') { msg = e.target.value; saveTitle(); } });
  const tick = (f, block) => {
    const whole = block === undefined, name = whole ? 'file' : 'hunk';
    const what = !whole && f.mode && block === f.parts - 1 ? (f.mode.after === '100755' ? 'Make executable' : 'Stop being executable') : f.skipped ? 'Contents' : 'Change ' + (block + 1);
    const warning = !whole && f.secretHunks?.includes(block) ? ' · Possible secret' : '';
    const label = whole ? f.path : what + warning + ' in ' + f.path;
    return `<label class="cr-tick"><input type="checkbox" data-tick="${name}" aria-label="Include ${esc(label)}" ${whole ? '' : 'data-part="' + block + '"'}${!f.proof ? ' disabled' : (whole ? f.take.size === f.parts : f.take.has(block)) ? ' checked' : ''}>${whole ? '' : what + warning}</label>`;
  };
  let jump = null;
  function picked() {
    const button = body.querySelector('[data-c=commit]'), chosen = selected(), n = chosen.length;
    const summary = body.querySelector('[data-selected]');
    if (summary) summary.textContent = running ? 'Checks are running. Wait before you edit these files.' : chosen.map(x => labels.get(x.path)).join(', ') || 'Tick the files to commit';
    if (button) { button.disabled = !n || sending; button.textContent = n ? 'Commit ' + plural(n, 'file') : 'Commit'; }
    const lookup = new Map((work || []).map(x => [x.path, x]));
    for (const el of body.querySelectorAll('[data-tick=file]')) {
      const f = lookup.get(el.closest('[data-file]').dataset.file);
      el.indeterminate = !!f?.take?.size && f.take.size !== f.parts;
    }
  }
  body.addEventListener('change', e => {
    const el = e.target.closest('[data-tick]'); if (!el) return;
    const box = el.closest('[data-file]'), f = work.find(x => x.path === box.dataset.file); if (!f?.proof) return;
    if (el.dataset.tick === 'file') {
      f.take = new Set(el.checked ? Array.from({ length: f.parts }, (_, i) => i) : []);
      for (const x of box.querySelectorAll('[data-tick=hunk]')) x.checked = el.checked;
    } else {
      if (el.checked) f.take.add(+el.dataset.part); else f.take.delete(+el.dataset.part);
      box.querySelector('[data-tick=file]').checked = f.take.size === f.parts;
    }
    saveTitle(); picked(); jump = el.checked ? el : null;
  });

  // ---------- one file: what was taken out and what came in ----------
  let labels = new Map();
  function fileList(files, v) {
    const names = fileLabels(files.flatMap(f => f.from ? [f.from, f.path] : [f.path]));
    if (!v) labels = names;
    return files.length ? `<div data-review-list role="toolbar" aria-label="File changes. Use arrow keys to move and Space to select." aria-orientation="vertical">${files.map(f => fileHtml(f, f.version || v, names)).join('')}</div>` : '';
  }
  function fileHtml(f, v, names) {
    const k = (v || '') + ':' + f.path, kind = f.state || (f.before == null ? 'New' : f.after == null ? 'Deleted' : ''), lines = f.skipped ? [] : f.l ||= diffLines(f.before, f.after), [a, d] = count(lines);
    if (f.big === undefined) { f.big = lines.length > 400 && a + d > 120; if (f.big && !full.has(k)) shut.add(k); } const n = !f.skipped ? f.n ??= markBlocks(lines) : 0, seen = new Set(), on = !shut.has(k);
    const title = (f.from ? f.from + ' → ' : '') + f.path;
    const short = (f.from ? names.get(f.from) + ' → ' : '') + names.get(f.path);
    const change = r => {
      if (r.block === undefined || seen.has(r.block)) return '';
      seen.add(r.block);
      const pick = !v && f.proof ? tick(f, r.block) : '';
      const undo = n > 1 && !f.from && !f.hidden ? `<button type="button" class="cn-undo1" data-c="block" data-b="${r.block}">Undo This Change</button>` : '';
      return pick || undo ? `<div class="cr-hunk">${pick}${undo}</div>` : '';
    };
    f.coords = [];
    const line = r => {
      if (!r) return '<span></span>';
      const index = f.coords.push(r) - 1;
      return `<button type="button" class="cn-ln${r.type === 'same' ? '' : ' ' + r.type}" data-l="${r.no}" data-at="${index}" aria-label="Comment on ${r.side} line ${r.no} of ${esc(f.path)}" title="Comment on ${r.side} line ${r.no}"><i>${r.no}</i><code>${paint(r.text, f.path) || ' '}</code></button>`;
    };
    const skip = r => `<button type="button" class="cn-skip" data-c="whole">${plural(r.count, 'line')} the same</button>`;
    const permissions = v && f.beforeMode != null && f.afterMode != null && f.beforeMode !== f.afterMode;
    let rows = '';
    if (on && !f.skipped && f.before !== f.after) {
      const visible = hunks(lines, full.has(k) ? Infinity : 3);
      rows = '<div class="cn-code cn-diff">' + (split
        ? '<div class="cr-pair cr-sides"><span>Before</span><span>Now</span></div>' + sideRows(visible).map(pair => pair.skip ? skip(pair.skip) : change(pair.old || pair.new) + `<div class="cr-pair">${line(pair.old)}${line(pair.new)}</div>`).join('')
        : visible.map(r => r.type === 'skip' ? skip(r) : change(r) + line(r)).join('')) + '</div>';
    } else if (on && !f.skipped && !f.from && !permissions) rows = '<p class="cn-nop">' + (v ? 'This was changed back afterwards' : 'No text changes') + '</p>';
    if (permissions) rows = `<div class="cr-hunk">Permissions · ${Number(f.beforeMode).toString(8)} → ${Number(f.afterMode).toString(8)}</div>` + rows;
    if (f.mode && !v) rows = `<div class="cr-hunk" style="flex-wrap:wrap;height:auto;column-gap:12px">${f.proof && f.skipped ? tick(f, 0) : ''}${f.proof ? tick(f, f.parts - 1) : ''}<span>${esc(f.mode.before)} → ${esc(f.mode.after)}</span></div>` + rows;
    return `<section class="cn-dfile" data-file="${esc(f.path)}"${v ? ` data-v="${esc(v)}"` : ''}><div class="cn-dh" style="height:auto;min-height:44px${v ? ';padding-left:16px' : ''}">${v ? '' : tick(f)}<button type="button" class="cn-dt" data-c="fold" style="height:auto;min-height:40px;display:block;padding:5px 0" aria-label="${esc(title)}"${f.skipped ? ' disabled' : ` aria-expanded="${on}"`}><span style="white-space:normal;overflow-wrap:anywhere" title="${esc(title)}">${esc(short)}</span>${kind ? `<small style="display:block">${esc(kind)}</small>` : ''}</button>${f.skipped ? `<span class="cn-dim">${esc(f.skipped)}${f.size ? ' · ' + Math.ceil(f.size / 1024).toLocaleString('en') + ' KB' : ''}</span>` : pm(a, d)}${ctx.phone || f.secret || f.blocked ? '' : ib('external', 'Open in Files', 'cn-hov', 'data-c="open"')}${f.from || f.blocked || f.secret || f.hidden || (!permissions && (f.skipped ? f.same || (!v && f.before != null) : f.before === f.after)) ? '' : ctx.phone ? ib('undo', 'Undo this file', '', 'data-c="undo"') : sm('Undo This File', { kind: 'ghost', attrs: 'data-c="undo"' })}</div>${f.hidden ? '<p class="cr-note">Part of this is hidden.</p>' : ''}${f.staged ? '<p class="cr-note">Already staged. Your staged copy stays as it is.</p>' : ''}${rows}</section>`;
  }

  // ---------- the bar and the page ----------
  function bar() {
    const g = git(); let h = '';
    if (!g) h = '<span class="cn-dim">Reading</span>'; else if (!g.git) h = `<span class="cn-dim">Versions on ${esc(ctx.pc.here ? 'this computer' : ctx.pc.name)}</span><span class="grow"></span>${ib('more', 'More for GitHub', '', 'data-c="more" aria-haspopup="menu" aria-expanded="false"')}`;
    else { const s = g.conflicts ? 'Files need joining' : ctx.phone && (g.ahead || g.behind) ? '' : [g.ahead && plural(g.ahead, 'commit') + ' to push', g.behind && `${g.behind} to pull`].filter(Boolean).join(', ') || (g.upstream ? 'Up to date' : g.github ? 'Not on GitHub yet' : ''); h = `<button class="cn-drop" type="button" data-c="branch" aria-haspopup="menu" aria-expanded="false">${icon('branch')}<span>${esc(g.branch || 'No branch')}</span>${icon('down', 'chev')}</button><span class="cn-dim">${esc(s)}</span><span class="grow"></span>${g.remote ? sm(ctx.phone && g.behind ? `Pull ${g.behind}` : 'Pull', { attrs: 'data-c="pull"' }) + sm(ctx.phone && g.ahead ? `Push ${g.ahead}` : 'Push', { attrs: 'data-c="push"', title: 'Push to ' + (g.github || g.remote) }) + `<span class="cr-dest" title="${esc(g.github || g.remote)}">${esc(g.github || g.remote)}</span>` : ''}${ib('more', 'More for GitHub', '', 'data-c="more" aria-haspopup="menu" aria-expanded="false"')}`; }
    if (tools.dataset.h !== h) {
      const active = tools.contains(document.activeElement) && document.activeElement.dataset.c;
      tools.dataset.h = h; tools.innerHTML = h;
      if (active) focusBar(active);
    }
  }
  const focusBar = c => (tools.querySelector('[data-c="' + c + '"]') || tools.querySelector('[data-c=more]'))?.focus({ preventScroll: true });
  const controls = 'button:not(:disabled),input:not(:disabled)';
  body.addEventListener('focusin', e => {
    const list = e.target.closest('[data-review-list]'); if (!list) return;
    const old = list.querySelector('[tabindex="0"]'); if (old) old.tabIndex = -1;
    e.target.tabIndex = 0;
  });
  body.addEventListener('focusout', () => { jump = null; });
  body.addEventListener('keydown', e => {
    const list = e.target.closest('[data-review-list]'); if (!list) return;
    const message = body.querySelector('[name=msg]');
    if (message && e.key === 'Tab' && !e.shiftKey && jump === e.target) { e.preventDefault(); message.focus(); return; }
    moveFocus(e, list, controls);
  });
  function draw() {
    if (gone) return;
    const active = body.contains(document.activeElement) && document.activeElement, file = active && active.closest('[data-file]'), version = active && active.closest('[data-ver]');
    const key = active && ['data-tick','data-c','data-at','name'].find(k => active.hasAttribute(k));
    render();
    for (const list of body.querySelectorAll('[data-review-list]')) {
      const items = list.querySelectorAll(controls);
      items.forEach((el, i) => { el.tabIndex = i ? -1 : 0; });
    }
    if (!key) return;
    const attr = (el, k) => el?.hasAttribute?.(k) ? `[${k}="${CSS.escape(el.getAttribute(k))}"]` : '';
    const parent = file ? attr(file, 'data-file') + (file.dataset.v ? attr(file, 'data-v') : ':not([data-v])') : attr(version, 'data-ver');
    const target = body.querySelector(parent + ' ' + attr(active, key) + attr(active, 'data-part') + attr(active, 'data-b'));
    if (target && !target.disabled) target.focus({ preventScroll: true });
    else (body.querySelector('[name=msg]') || tools.querySelector('[data-c=more]'))?.focus({ preventScroll: true });
  }
  function render() {
    if (gone) return; bar(); const g = git(), vs = ctx.versions, y = body.scrollTop, m = body.querySelector('[name="msg"]'); if (m) msg = m.value; const at = m && document.activeElement === m ? m.selectionStart : -1;
    if (reply) {
      const files = reply.files;
      body.innerHTML = `<div class="cn-ver"><b>This reply${files ? ' · ' + plural(files.length, 'file') : ''}</b>${sm('All changes', { kind: 'ghost', attrs: 'data-c="back-changes"' })}</div>`
        + (reply.error ? `<p role="alert">${esc(reply.error)} ${sm('Retry', { attrs: 'data-c="retry-answer"' })}</p>` : !files ? `<div class="cn-wait">${preMark(24)}</div>` : fileList(files, 'reply'));
      body.scrollTop = y; return;
    }
    if (!work) { body.innerHTML = `<div class="cn-mid">${preMark(40)}</div>`; return; }
    const l = !error && g?.git ? work : [], sum = l.reduce((s, f) => { if (f.skipped) return s; const [a, d] = count(f.l ||= diffLines(f.before, f.after)); return [s[0] + a, s[1] + d]; }, [0, 0]), n = l.length;
    const others = draft.others();
    const commit = error ? `<div class="cn-commit" role="alert"><b>Could not compare files</b><span>${esc(error)}</span>${sm('Retry', { attrs: 'data-c="retry"' })}</div>` : g?.conflicts ? `<div class="cn-commit"><div class="cn-row"><span><b>${plural(g.conflicts, 'file')} changed on both sides</b></span></div><div class="cn-row">${btn('Ask Code to Join Them', { attrs: 'data-c="join"' })}${btn('Stop the Merge', { kind: 'ghost', attrs: 'data-c="abort"' })}</div></div>`
      : g?.inside ? `<div class="cn-commit"><b>This folder is part of a bigger repository</b><span>Open ${esc(g.inside)} as a project to commit and push. Versions here still work.</span></div>`
      : l.length ? `<div class="cn-commit"><div class="cn-row"><span><b>${plural(n, 'file')} changed since the last commit</b></span>${pm(...sum)}</div><div class="cr-choices">${sm('Select all', { kind: 'ghost', attrs: 'data-c="all" title="Skip possible secrets and staged files"' })}${sm('Clear', { kind: 'ghost', attrs: 'data-c="clear"' })}${sm('Refresh', { kind: 'ghost', attrs: 'data-c="retry"' })}${others.length ? sm('Other drafts', { kind: 'ghost', attrs: 'data-c="drafts"' }) : ''}</div>${detached ? '<span>Detached HEAD · this commit will have no branch.</span>' : ''}${l.some(f => !f.proof && !f.blocked) ? '<span>Update Code on the computer to choose files.</span>' : ''}${refused ? `<span role="alert" class="cr-error">${esc(refused)}</span>` : ''}<span data-selected hidden aria-live="polite" style="overflow-wrap:anywhere;max-height:5em;overflow:auto"></span><div class="cn-row"><input class="input" name="msg"  placeholder="${esc(vs[0]?.label && !/^Edit /.test(vs[0].label) ? said(vs[0].label).replace(/\.$/, '').slice(0, 70) : 'Say what changed')}" aria-label="What changed" maxlength="2000" autocomplete="off" value="${esc(msg)}">${btn('Commit', { kind: 'dark', attrs: 'data-c="commit"' })}</div></div>` : '';
    const storage = vs[0]?.storage, mib = n => (n / 1048576).toFixed(1).replace(/\.0$/, '');
    const space = storage ? `<div class="cn-ver"><span>Saved versions take ${mib(storage.used)} of ${mib(storage.limit)} MB</span>${sm('Remove oldest', { kind: 'ghost', attrs: 'data-c="oldest"' })}</div>` : '';
    const past = vs.map(v => { const o = openV.get(v.id); return `<div class="cn-verb" data-ver="${esc(v.id)}"><div class="cn-ver">${two(esc(said(v.label).replace(/\.$/, '')), esc(`${v.incomplete ? 'Stopped · ' : ''}${plural(v.files.length, 'file')}, ${when(v.time)}`))}${sm(o ? 'Hide' : 'Show', { kind: 'ghost', attrs: `data-c="show" aria-expanded="${!!o}"` })}${ctx.phone ? ib('more', 'More for this version', '', 'data-c="vmore" aria-haspopup="menu" aria-expanded="false"') : sm('Go Back to Before This', { kind: 'ghost', attrs: 'data-c="restore"' })}</div>${!o ? '' : o === 1 ? `<div class="cn-wait">${preMark(24)}</div>` : typeof o === 'string' ? `<p class="cn-nop">Could not compare files · ${esc(o)} ${sm('Retry', { attrs: 'data-c="retry-version"' })}</p>` : fileList(o, v.id)}</div>`; }).join('');
    const layout = l.some(f => !f.skipped) || [...openV.values()].some(Array.isArray) ? `<div class="cr-layout">${sm(split ? 'One column' : 'Side by side', { kind: 'ghost', attrs: 'data-c="layout" aria-pressed="' + split + '"' })}</div>` : '';
    const changes = checksRow(checked());
    body.innerHTML = changes + (pr && !error ? prCard(ctx, pr, again, reviewedHead) : '') + (refused && !l.length ? '<p role="alert">' + esc(refused) + '</p>' : '') + commit + layout + fileList(l)
      + (past ? `<p class="cn-sec">${g?.git ? 'Earlier versions' : 'Versions'}</p>${space}${past}` : changes || error || l.length || pr ? '' : mid('branch', 'Nothing changed yet', 'Saved versions appear here'));
    picked(); body.scrollTop = y; if (at >= 0) { const x = body.querySelector('[name="msg"]'); x?.focus({ preventScroll: true }); x?.setSelectionRange(at, at); }
  }
  async function load() {
    const n = ++asked;
    try {
      if (!git()) await ctx.work();
      if (n !== asked || gone) return;
      if (git()?.error) throw Error(typeof git().error === 'string' ? git().error : 'Git did not answer.');
      const review = git()?.git ? await ctx.api('/git/compare?' + new URLSearchParams({ projectId: id, base: 'HEAD' })) : { files: [] };
      if (n !== asked || gone) return;
      if (review?.error) throw Error(review.error);
      if (!Array.isArray(review?.files) || review.total > review.files.length) throw Error('The file list is incomplete. Update Code on the computer.');
      const old = work || kept?.files || []; kept = null;
      reviewedHead = review.head || ''; detached = review.detached; error = '';
      work = review.files.map(f => {
        const l = f.skipped ? [] : diffLines(f.before, f.after);
        const parts = (f.skipped ? 1 : markBlocks(l)) + (f.mode ? 1 : 0) || 1;
        return { ...f, l, parts };
      });
      restoreTicks(work, old);
    } catch (e) { if (n !== asked || gone) return; error = e.message || 'The computer did not answer.'; work ||= []; }
    draw();
    if (git()?.github && Date.now() - prN > 60000) { prN = Date.now(); ctx.api('/git/pr?projectId=' + id).then(x => { if (!gone && n === asked) { pr = x.pr && x.pr.state === 'OPEN' ? x.pr : null; draw(); } }, () => {}); }
  }
  const again = () => { prN = 0; ctx.changed(); };
  const readV = async v => { try { const x = await ctx.api(`/changes?projectId=${id}&versionId=${encodeURIComponent(v)}`); if (x?.error) throw Error(x.error); openV.set(v, x.files.map(f => ({ ...f }))); } catch (e) { openV.set(v, alone(e.message)); } if (!gone) draw(); };
  async function openVersion(v, path) {
    const prior = reply; reply = null;
    if (Array.isArray(v) && v.length) {
      const ids = [...new Set(v)], current = reply = { ids, path }; draw();
      try {
        const changes = [];
        for (const id0 of ids) {
          if (gone || current !== reply) return;
          changes.push(await ctx.api('/changes?' + new URLSearchParams({ projectId: id, versionId: id0, recorded: 1 })));
        }
        current.files = answerFiles(ids, changes);
      } catch (e) { current.error = alone(e.message); }
      if (gone || current !== reply) return;
      draw(); body.scrollTop = 0;
      const file = path && body.querySelector(`[data-file="${CSS.escape(path)}"]`);
      if (file) file.scrollIntoView({ block: 'start' });
      focusReview(file || body);
      return;
    }
    if (prior) draw();
    if (v && ctx.versions.some(x => x.id === v)) { if (!Array.isArray(openV.get(v))) { openV.set(v, 1); draw(); await readV(v); } } else v = '';
    if (path) { const k = v + ':' + path; if (shut.delete(k)) full.delete(k); draw(); } const box = v ? body.querySelector(`[data-ver="${CSS.escape(v)}"]`) : body, to = path ? box?.querySelector(`[data-file="${CSS.escape(path)}"]`) : v ? box : null;
    if (to) { to.scrollIntoView({ block: 'start' }); focusReview(to); } else if (path) ctx.open('files', path);
  }

  // ---------- presses ----------
  const tell = (t, b) => A.act(b, async () => { await ctx.tell(t); });
  async function undoFile(f, v, b) {
    const add = f.before == null, name = f.path;
    let expected;
    try {
      expected = await checkedRevision(ctx, name);
      if (f.revision !== undefined && f.revision !== expected) { again(); return A.toast('This file changed. Review it again.', 'neg'); }
    } catch (e) { return A.toast(e.message, 'neg'); }
    if (gone || !(await A.confirm({ title: add ? `Delete ${name}?` : `Undo changes to ${name}?`, body: add ? 'Remove this file from the folder. Code saves a copy first.' : 'Replace the current file with the earlier version. Code saves a copy first.', yes: add ? 'Delete It' : 'Undo It', no: 'Cancel', danger: true })) || gone) return;
    const x = await A.act(b, () => ctx.api(v ? '/revert-file' : add ? '/file/delete' : '/file', { projectId: id, path: name, expected, ...(v ? { versionId: v } : !add ? { content: f.before } : {}) }), add ? 'Deleted' : 'Undone'); if (x) { if (v) openV.delete(v); again(); }
  }
  async function undoBlock(f, v, i, b) {
    const l = f.l, out = []; let hit = 0; for (const r of l) { if (r.block === i) { if (r.type === 'del') out.push(r.text); hit = 1; } else if (r.type !== 'del') out.push(r.text); } if (!hit) return;
    let expected;
    try { expected = await checkedRevision(ctx, f.path); } catch (e) { return A.toast(e.message, 'neg'); }
    if (gone || f.revision !== expected) { again(); return A.toast('This file changed. Review it again.', 'neg'); }
    const x = await A.act(b, () => (v ? ctx.api('/revert-block', { projectId: id, versionId: v, path: f.path, expected, index: i, expect: blockText(l, i) }) : ctx.api('/file', { projectId: id, path: f.path, expected, content: out.join('\n') })), 'Undone'); if (x) { if (v) openV.delete(v); again(); }
  }
  function remark(f, r, version) {
    if (!ctx.chat) return A.toast('Open a chat first', 'neg');
    const point = linePoint(f, r, version, ''), chatId = ctx.c?.id;
    win({ title: point.label, text: [point.path, point.revision?.slice(0, 10), r.text.trim().slice(0, 160)].filter(Boolean).join(' · '),
      body: area('t', { rows: 3, ph: 'Say what Code should do here', focus: true }) + '<p role="alert" hidden></p>', acts: cancel + btn(ctx.phone ? 'Add to draft' : 'Add to Your Message', { kind: 'dark', attrs: 'data-ok' }),
      wire(box, end, value) {
        const input = box.querySelector('[name=t]'); input.classList.add('cn-comment');
        input.oninput = () => { input.style.height = 'auto'; input.style.height = input.scrollHeight + 20 + 'px'; box.querySelector('[role=alert]').hidden = true; };
        box.querySelector('[data-ok]').onclick = async e => {
        const comment = value('t').trim(), button = e.currentTarget, warning = box.querySelector('[role=alert]');
        button.disabled = true;
        if (comment && !gone && ctx.c?.id === chatId && await addComment(ctx.chat, linePoint(f, r, version, comment))) return end();
        button.disabled = false; warning.hidden = false;
        warning.textContent = !comment ? 'Write a comment first.' : gone || ctx.c?.id !== chatId ? 'Open the same chat to add this comment.' : 'Could not save the comment. Keep this window open and try again.';
        box.querySelector('[name=t]').focus();
      }; } });

  }
  async function goBack(b, ver) {
    const plan = await A.act(b, () => ctx.api('/changes?' + new URLSearchParams({ projectId: id, versionId: ver, preview: 1 })));
    if (!plan || gone) return;
    chooseRestore(A, plan, 'Go back to before this version?', false, async opts => {
      if (gone) return false;
      await ctx.api('/restore', { projectId: id, versionId: ver, ...opts }); again(); A.toast('The files are back'); return true;
    });
  }
  async function onPress(e) {
    const b = e.target.closest('[data-c]'), ln = e.target.closest('.cn-ln'), s = e.target.closest('[data-file]'), v = s?.dataset.v || '', f = s && (reply?.files || (v ? openV.get(v) : work))?.find?.(x => x.path === s.dataset.file), k = f && v + ':' + f.path;
    if (!b) { if (ln && f && !String(getSelection())) { const r = f.coords[+ln.dataset.at]; if (r) remark(f, r, v); } return; }
    const c = b.dataset.c, ver = b.closest('[data-ver]')?.dataset.ver, g = git();
    if (c === 'check') return showChecks(ctx, checked(), b, warning);
    if (c === 'retry-answer') return openVersion(reply.ids, reply.path);
    if (c === 'back-changes') { reply = null; draw(); body.scrollTop = 0; return; }
    if (c === 'layout') { split = !split; draw(); body.querySelector('[data-c=layout]')?.focus({ preventScroll: true }); return; }
    if (c === 'retry-version') return readV(ver);
    if (c === 'branch') return branchMenu(ctx, b, g, again); if (c === 'more') return gitMenu(ctx, b, g || { git: false }, again); if (c === 'pull') return A.act(b, () => getNew(ctx, again));
    if (c === 'push') {
      await A.act(b, () => push(ctx, g, () => { again(); queueMicrotask(() => { if (!gone && (document.activeElement === document.body || tools.contains(document.activeElement))) focusBar('more'); }); }, () => focusBar('push')));
      if (!gone && document.activeElement === document.body) focusBar('push');
      return;
    }
    if (c === 'fold') { shut.has(k) ? shut.delete(k) : shut.add(k); f.big = false; return draw(); } if (c === 'whole') { full.add(k); return draw(); } if (c === 'open') return ctx.open('files', f.path); if (c === 'undo') return undoFile(f, v, b); if (c === 'block') return undoBlock(f, v, +b.dataset.b, b);
    if (c === 'show') { if (openV.has(ver)) { openV.delete(ver); return draw(); } openV.set(ver, 1); draw(); return readV(ver); }
    if (c === 'vmore') return listMenu(b, [{ label: 'Go Back to Before This', icon: 'undo', run: () => goBack(b, ver) }], { label: 'More for this version' });
    if (c === 'oldest') {
      const x = ctx.versions[0]?.storage;
      if (!x || !await A.confirm({ title: `Remove the oldest ${plural(x.count, 'version')}?`, body: `This permanently deletes saved copies through ${new Date(x.through).toLocaleString()}. Your current files stay as they are.`, yes: 'Remove', no: 'Cancel', danger: true }) || gone) return;
      const result = await A.act(b, () => ctx.api('/restore', { projectId: id, removeOldest: x.token }), 'Versions removed');
      if (result) openV.clear(); again(); return;
    }
    if (c === 'restore') return goBack(b, ver);
    if (c === 'retry') { refused = ''; if (git()?.error) return again(); return load(); }
    if (c === 'drafts') return listMenu(b, draft.others().map(x => ({
      label: x.value.text || 'File selection', sub: plural(x.value.files.length, 'file'), run() {
        if (gone || sending || warned || !draft.select(x.key)) return;
        writes++; msg = x.value.text; restoreTicks(work, x.value.files);
        body.querySelector('[name=msg]').value = msg; draw(); body.querySelector('[name=msg]')?.focus();
      },
    })), { label: 'Other drafts' });
    if (c === 'all' || c === 'clear') {
      for (const x of work) x.take = c === 'all' ? safeParts(x) : new Set();
      saveTitle(); draw(); body.querySelector('[data-c="' + c + '"]')?.focus({ preventScroll: true }); return;
    }
    if (c === 'join') return tell('This repository has merge conflicts. Open each conflicted file, join both sides so nothing that matters is lost, remove the markers and check that the project still works. Stop for review before staging, committing or pushing.', b);
    if (c === 'abort') { const r = await A.act(b, () => ctx.api('/git/run', { projectId: id, action: 'merge-abort' }), 'The merge is stopped'); if (r) again(); return; }
    if (c === 'commit' && !sending && !error) {
      const i = body.querySelector('[name="msg"]'), message = i.value.trim(), selection = selected(), sent = draft.key(), revision = writes;
      if (!message) { i.focus(); return A.toast('Say in a few words what changed', 'neg'); }
      if (!selection.length) return;
      const secrets = work.filter(needsConsent).map(x => x.path);
      if (secrets.length && !await A.confirm({ title: 'Include possible secrets?', body: secrets.join(', ') + ' may contain private keys or passwords. Anyone with the repository can read them.', yes: 'Include Changes', danger: true })) return;
      if (gone) return;
      sending = true; picked();
      const slow = setTimeout(() => { if (!gone) { running = true; picked(); } }, 2000);
      try {
        const r = await ctx.api('/git/run', { projectId: id, action: 'commit-selection', selection, message, allowSecrets: !!secrets.length });
        if (writes === revision) draft.received(sent);
        if (owner !== A.me || ctx.p?.id !== id) return;
        again(); // A reopened panel can still be showing the status from before the commit.
        if (gone) return;
        if (writes === revision) { msg = ''; i.value = ''; }
        const files = r?.changed || [];
        warning = files.length ? r.warning || '' : '';
        // Older computers have just the immediate reply. Current ones serve the comparison on demand.
        if (g?.checked == null) legacy = files.length ? [{ commit: r.commit, files, changed: files }] : [];
        else if (files.length) g.checked.unshift({ commit: r.commit, files: files.map(({ path, change }) => ({ path, change })) });
        refused = ''; draw(); if (files.length) body.scrollTop = 0;
        if (writes === revision) focusBar('push');
        if (!warning && r?.warning) A.toast(r.warning, '', { label: 'Versions', run: () => body.querySelector('.cn-verb button')?.focus() });
      } catch (e) { refused = e.message; if (!gone) { await load(); body.querySelector('[name=msg]')?.focus(); } }
      finally { clearTimeout(slow); running = sending = false; if (!gone) picked(); }
    }
  }
  tools.addEventListener('click', onPress); body.addEventListener('click', onPress);
  body.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.name === 'msg') { e.preventDefault(); body.querySelector('[data-c="commit"]').click(); } });
  bar(); draw(); const first = load();
  return {
    async focusFirst(from) {
      // A docked comparison can open alongside an unfinished message.
      if (!ctx.overlay && from.matches('.cx-comp textarea') && from.value) return;
      await first;
      if (!gone && (document.activeElement === from || (ctx.overlay && document.activeElement.matches('[data-p=x]'))) && !body.closest('[hidden]'))
        (body.querySelector('[data-tick=file]:enabled, [data-c=fold]:enabled, [data-c=show]:enabled') || tools.querySelector('button:enabled'))?.focus();
    },
    pointed() { if (reply) { reply = null; draw(); } },
    shown() { if (stale) { stale = false; load(); } }, changed() { openV.forEach((x, k) => { if (Array.isArray(x)) readV(k); }); if (body.closest('[hidden]')) stale = true; else load(); },
    async go(v, path) { await first; await openVersion(v, path); }, leave() { gone = true; unwatch(); },
  };
}
