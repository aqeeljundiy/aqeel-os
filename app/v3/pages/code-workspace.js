// Workspace opens on demand. Reuse the current thread, project and Git read. Never
// start a model or run a command as a side effect of opening a panel or choosing a draft.
import { waitLabel, waitingAge } from './chat-bell.js';
import { icon } from '../icons.js';
import { esc, plural } from '../fmt.js';
import { pcName, link, blocked } from './code-api.js';
import { ib, pm } from './code-ui.js';
import { diffLines, count } from './code-text.js';
import { listMenu } from './chat-ui.js';
import { branchMenu, gitMenu } from './code-git.js';

const drafts = {
  plan: ['Outline the smallest safe change for this project. Read the relevant files, identify risks and propose verification steps before editing.', 'plan'],
  review: ['Review the current project changes. Look for regressions, missing tests and unintended changes. Give file and line references for each finding. Do not edit or publish anything.', 'plan'],
  test: ['Identify the tests relevant to the current changes, run them and report any failures with the evidence. Ask before changing files.', 'ask'],
};
const row = (key, ic, text, detail = '') => `<button type="button" class="cw-row" data-cw="${key}">${icon(ic)}<span>${esc(text)}</span>${detail ? `<small>${esc(detail)}</small>` : ''}${icon('right')}</button>`;
const section = (name, contents) => `<section class="cw-part"><h3>${esc(name)}</h3>${contents}</section>`;
// Use the same line rules as Changes. Bound the work for a large replacement on the
// overview. Whole files added or deleted need no diff at all.
export function fileCounts(f) {
  if (f.skipped || (f.before == null && f.after == null)) return '';
  if (f.before == null) return pm(f.after.split('\n').length, 0);
  if (f.after == null) return pm(0, f.before.split('\n').length);
  const a = f.before.split('\n'), b = f.after.split('\n');
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (a.length > i && b.length > i && a.at(-1) === b.at(-1)) { a.pop(); b.pop(); }
  if (a.length + b.length - 2 * i > 600 || (a.length === i && b.length === i)) return '';
  return pm(...count(diffLines(a.length === i ? null : a.slice(i).join('\n'), b.length === i ? null : b.slice(i).join('\n'))));
}
export function runDetails(info) {
  if (!info) return '';
  const { plan, current, waiting, context, synced } = info;
  const pct = Number.isFinite(context?.pct) ? Math.max(0, Math.min(100, Math.round(context.pct))) : null;
  const status = waiting ? waitLabel(info.waitReason) + ' · ' + waitingAge(info.since) : current || (synced ? 'Offline, as last saved' : '');
  const items = (plan || []).map(i => `<li class="${i.status === 'completed' ? 'done' : i.status === 'inProgress' ? 'active' : ''}">${icon(i.status === 'completed' ? 'check' : i.status === 'inProgress' ? 'play' : 'clock')}${esc(i.text)}</li>`).join('');
  return (pct == null ? '' : `<div class="cw-meter"><progress aria-label="Context used" max="100" value="${pct}"></progress><span>${pct}% context used</span></div>`)
    + (status ? `<p class="cw-current">${esc(status)}</p>` : '') + (items ? `<ol>${items}</ol>` : '');
}
export function workspaceTab(ctx, tools, body) {
  const { A, pc, p } = ctx, me = A.me;
  const current = () => tools.isConnected && A.me === me && ctx.pc.id === pc.id && ctx.p.id === p.id && ctx.pc.on && !blocked(ctx.pc);
  body.classList.add('cw');
  tools.innerHTML = `<strong>${esc(p.name)}</strong><button class="cw-waits" type="button" data-cw="waits" hidden></button>${ib('more', 'Workspace actions', '', 'data-cw="more" aria-haspopup="menu" aria-expanded="false"')}`;
  body.innerHTML = '<div class="cw-files"></div><div class="cw-git"></div><div class="cw-live" aria-live="polite"></div><div class="cw-device"></div>';
  const fill = (selector, html) => {
    const el = body.querySelector(selector);
    if (el._drawn !== html) { el.innerHTML = html; el._drawn = html; }
  };
  const waits = tools.querySelector('[data-cw=waits]');
  const marks = A.panelWaits = () => {
    const n = current() ? A.needsNow?.().waits?.length || 0 : 0;
    waits.hidden = !n;
    if (n && waits.textContent !== n + ' waiting') waits.textContent = n + ' waiting';
  };
  const activity = () => {
    if (!current() || body.parentNode.hidden) return;
    marks();
    const c = ctx.c, info = ctx.chat?.workspace?.();
    fill('.cw-live', runDetails({ ...c, ...info, waiting: info?.waiting || c?.busy === 'waiting' }));
  };
  let files = [], version = '', request, gone = false;
  function drawFiles(git) {
    const v = !git.git && ctx.versions?.[0];
    version = v?.id || '';
    const total = git.git ? Math.max(git.changed || 0, files.length) : files.length;
    const rows = files.map((f, i) => `<button class="cw-row" type="button" data-cw="file" data-index="${i}">${icon('doc')}<span>${esc(f.path)}</span>${f.skipped ? '<small>' + esc(f.skipped) + '</small>' : fileCounts(f)}${icon('right')}</button>`).join('');
    const more = total > files.length ? row('changes', 'layers', rows ? `Showing ${files.length} of ${total} files` : 'File details unavailable', 'Changes') : '';
    fill('.cw-files', section(git.git ? total ? plural(total, 'changed file') : 'No changes' : v ? 'Latest version' : 'No saved versions', rows + more));
  }
  function draw() {
    if (gone || !current() || body.parentNode.hidden) return;
    const { pc, p, git } = ctx;
    fill('.cw-device', `<p class="cw-pc">${icon('laptop')}<span>Runs on ${esc(pcName(pc))} · ${pc.here ? 'Local' : 'Paired'}${p.worktreeOf ? ' · A separate copy' : ''}</span></p>`);
    activity();
    if (!git || git.error) {
      request = null; files = []; fill('.cw-git', '');
      fill('.cw-files', !git ? '<p>Checking files…</p>' : '<p>Git status unavailable. Use Workspace actions to refresh.</p>'); return;
    }
    const state = [git.conflicts && plural(git.conflicts, 'conflict'), git.ahead && git.ahead + ' ahead', git.behind && git.behind + ' behind'].filter(Boolean).join(', ');
    fill('.cw-git', git.git ? row('branch', 'branch', git.branch || 'Choose branch', state || (git.changed ? 'Uncommitted' : 'Clean')) : '');
    if (!git.git || !git.changed) {
      request = null; files = git.git ? [] : (ctx.versions?.[0]?.files || []).map(path => ({ path })); drawFiles(git); return;
    }
    const next = ctx.work();
    if (request === next) return;
    request = next;
    fill('.cw-files', section(plural(git.changed, 'changed file'), '<p>Reading changes…</p>'));
    next.then(list => {
      if (gone || !current() || request !== next) return;
      if (list?.error) {
        files = []; fill('.cw-files', section('Could not compare files', '<p>' + esc(list.error) + '</p>' + row('changes', 'refresh', 'Retry'))); return;
      }
      files = list || []; drawFiles(git);
    });
  }
  const canDraft = () => {
    const info = ctx.chat?.workspace?.();
    return info && !info.current && !info.waiting && !info.synced && info.model && ctx.chat?.insertDraft;
  };
  const act = (key, b) => {
    if (gone || !current()) return;
    if (key === 'waits') return A.openWaits(undefined, ctx.navigate);
    if (key === 'more') {
      const item = (key, label, icon) => ({ label, icon, run: () => act(key, b) });
      return listMenu(b, [
        item('refresh', 'Refresh workspace', 'refresh'), item('project', 'Project settings', 'settings'),
        ...(ctx.pc.here ? [item('folder', 'Show project folder', 'folder')] : []),
        ...(ctx.git?.git ? [item('git', 'Git actions', 'branch')] : []),
        ...(canDraft() ? ['-', { head: 'Start a draft' }, item('plan', 'Plan', 'note'), item('review', 'Review', 'eye'), item('test', 'Test', 'check')] : []),
      ], { label: 'Workspace actions', alignLeft: false });
    }
    if (key === 'file') { const f = files[+b.dataset.index]; if (f) return ctx.open('changes', version, f.path); }
    if (key === 'refresh') return ctx.changed();
    if (key === 'folder' && ctx.pc.here) return ctx.X.reveal(ctx.pc, ctx.p);
    if (key === 'branch' && ctx.git?.git) return branchMenu(ctx, b, ctx.git, ctx.changed);
    if (key === 'git' && ctx.git?.git) return gitMenu(ctx, b, ctx.git, ctx.changed);
    if (key === 'changes') return ctx.open(key);
    if (key === 'project') return ctx.navigate(link(A, p.id, 'project'));
    if (Object.hasOwn(drafts, key) && canDraft() && ctx.chat.insertDraft(...drafts[key])) {
      if (ctx.overlay) ctx.close();
      ctx.chat?.focus();
    }
  };
  const click = e => { const b = e.target.closest('[data-cw]'); if (b) act(b.dataset.cw, b); };
  body.addEventListener('click', click); tools.addEventListener('click', click);
  draw();
  return { shown: draw, pointed: draw, activity, changed: draw, leave() { gone = true; if (A.panelWaits === marks) delete A.panelWaits; tools.removeEventListener('click', click); body.removeEventListener('click', click); } };
}
