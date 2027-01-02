// Git and GitHub of a project (boards "m-branch", "m-git"): the branch menu, the menu with everything else, the card of an open
// pull request, and their windows. The Changes tab of the side panel and a project's own page use them.
// ctx: {A, X, pc, p, c, chat} read when it is needed, because the panel is pointed at another project while it stays open.
// git: the answer of GET /git. after(): something changed, read it again.
import { icon } from '../icons.js';
import { esc, plural, alone, when, listWords } from '../fmt.js';
import { btn, two, tag, note, empty, skLines } from '../ui.js';
import { menu, row, listMenu, ring, copy, cssReady } from './chat-ui.js';
import { canMakeCopy, C, pcName, link } from './code-api.js';
import { win, field, inp, area, check, cancel, col, sm, sel, pm } from './code-ui.js';
import { NEXT } from './code-actions.js';
import { diffLines, hunks, count, paint } from './code-text.js';

const HERE_ONLY = 'Only on the computer itself', BRANCH = /^(?!-)(?!.*\.\.)[\w./-]{1,60}$/;
export const GH = '<svg class="ic" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true"><path d="M9 1.6a7.5 7.5 0 0 0-2.37 14.6c.37.07.5-.16.5-.36v-1.3c-2.08.46-2.52-.98-2.52-.98-.34-.87-.83-1.1-.83-1.1-.68-.46.05-.45.05-.45.75.05 1.15.77 1.15 .77 .67 1.15 1.75 .82 2.18 .62 .07-.48.26-.81.47-1-1.66-.19-3.4-.83-3.4-3.7 0-.82.29-1.49.77-2.01-.08-.19-.33-.95.07-1.99 0 0 .63-.2 2.06.77a7.1 7.1 0 0 1 3.76 0c1.43-.97 2.06-.77 2.06-.77.4 1.04.15 1.8.07 1.99.48.52.77 1.19.77 2.01 0 2.88-1.75 3.51-3.41 3.7.27.23.5.68.5 1.38v2.05c0 .2.14.43.52.36A7.5 7.5 0 0 0 9 1.6Z"/></svg>';

// ---------- a job for Code: said in the open chat, else it waits in the message box of a new one ----------
export function askCode(ctx, text) {
  const { A, p, chat } = ctx;
  if (chat) return ctx.tell ? ctx.tell(text, { mode: 'ask' }) : chat.say(text, { mode: 'ask' });
  NEXT.new = { text, send: true, mode: 'ask' }; A.go(link(A, p.id, 'new')); A.toast('It is in the message box. Send it when you are ready.');
}
// what Git answers, in words that say what to do
function plain(e) {
  const m = String(e?.message || '');
  if (/would be overwritten|local changes|uncommitted changes/i.test(m)) return 'You have changes that are not committed yet, and this would overwrite them. Commit them first.';
  if (/already (checked out|used by worktree)/i.test(m)) return 'That branch is open in a copy of this project. Go on there.';
  if (/no upstream|no configured push|does not appear to be a git repo/i.test(m)) return 'Check the remote for this branch before pushing.';
  if (/non-fast-forward|fetch first|behind its remote/i.test(m)) return 'GitHub has something newer. Get what is new first, then push.';
  if (/not possible to fast-forward|divergent/i.test(m)) return 'You and GitHub both have new commits. Ask Code to join them.';
  if (/wait for the ai/i.test(m)) return 'Code is at work in this project. Wait until it is done.';
  if (/has conflicts/i.test(m)) return 'The same lines changed on both sides. Let Code join them, or stop the merge.';
  if (/could not resolve host|unable to access|timed out/i.test(m)) return 'GitHub did not answer. Check the connection, then try again.';
  return alone(m) || 'That did not work';
}
const run = (ctx, action, more, done, after) => {
  const { A, pc, p } = ctx;
  return A.act(null, () => C.api(pc, '/git/run', { projectId: p.id, action, ...more }).catch(e => { after?.(); throw Error(plain(e)); }), done).then(x => { if (x !== undefined) after?.(); if (x?.warning) A.toast(x.warning, 'neg'); return x; });
};
const branches = ctx => C.api(ctx.pc, '/git/branches?projectId=' + ctx.p.id).then(x => {
  const l = (x.branches || []).filter(b => b !== 'team/main'), here = l.filter(b => !b.startsWith('origin/'));   // team/main belongs to the shared folder, not to the person
  return { here, there: l.filter(b => b.startsWith('origin/') && !here.includes(b.slice(7))), all: l };
});
const mainOf = l => ['main', 'master'].find(b => l.includes(b)) || ['origin/main', 'origin/master'].find(b => l.includes(b)) || l[0] || '';
const onMain = git => !git.branch || git.branch === 'detached' || /^(main|master)$/.test(git.branch);

// ---------- the branch ----------
export function branchMenu(ctx, b, git, after) {
  const { A } = ctx; cssReady(A, 'code-project'); let l = null, err = '', q = '';
  const go = async (action, branch) => {
    const short = branch.replace(/^origin\//, '');
    try { const x = await C.api(ctx.pc, '/git/run', { projectId: ctx.p.id, action, branch }); A.toast((action === 'branch' ? `You work on the new branch ${short}` : `You work on ${short} now`) + (x?.warning ? '. ' + x.warning : '')); after?.(); }
    catch (e) {
      // a computer with an older version of Code cannot do this itself, so its chat does it
      if (/unknown git action/i.test(e.message)) return askCode(ctx, action === 'branch' ? `Make a new branch called ${short} from where we are now and switch to it (git switch -c ${short}). Keep the uncommitted changes. Change nothing else.` : `Switch this project to the branch ${short} (git switch ${short}). If uncommitted changes would get lost, ask me first. Change nothing else.`);
      A.toast(plain(e), 'neg');
    }
  };
  const named = async () => { const v = await A.prompt({ title: 'New branch', label: 'Name', value: q, yes: 'Make the Branch' }); if (!v) return; const n = v.trim().replace(/\s+/g, '-'); if (!BRANCH.test(n)) return A.toast('Use letters, numbers, dots, dashes and slashes for the name', 'neg'); go('branch', n); };
  menu(b, '', (m, close) => {
    const hits = () => { const k = q.toLowerCase(); return [...(l?.here || []), ...(l?.there || [])].filter(x => x.toLowerCase().includes(k)); };
    const list = () => {
      const h = hits(), n = q.trim().replace(/\s+/g, '-'), fresh = n && l && !l.here.includes(n) && !l.there.includes('origin/' + n) && BRANCH.test(n);
      return `${!l && !err ? `<p class="cx-mnote">${ring(14)} Loading the branches</p>` : err ? `<p class="cx-mnote">${esc(err)}</p>` : h.slice(0, 60).map(x => row({ label: x.replace(/^origin\//, ''), icon: 'branch', sub: x.startsWith('origin/') ? 'On GitHub, not here yet' : '', on: x === git.branch }, esc('s:' + x))).join('') || `<p class="cx-mnote">No branch has that name</p>`}<div class="pop-sep"></div>${row({ label: fresh ? 'Make ' + n : 'New Branch', icon: 'plus' }, fresh ? 'n:' + n : 'new')}`;
    };
    m.innerHTML = `<div class="cx-msearch"><label class="search">${icon('search')}<input type="search" placeholder="Search or name a branch" aria-label="Search or name a branch" autocomplete="off" spellcheck="false" autofocus></label></div><div class="cp-blist"></div>`;
    const box = m.querySelector('.cp-blist'), draw = () => { box.innerHTML = list(); }, act = i => { close(); if (i === 'new') return named(); const [k, v] = [i[0], i.slice(2)]; if (k === 'n') return go('branch', v); if (v !== git.branch) go('switch', v); else A.toast(`You are on ${v} already`); };
    draw();
    branches(ctx).then(x => { l = x; }).catch(e => { err = plain(e); }).finally(() => m.isConnected && draw());
    m.addEventListener('input', e => { q = e.target.value; draw(); });
    m.addEventListener('click', e => { const x = e.target.closest('[data-i]'); if (x) act(x.dataset.i); });
    m.addEventListener('keydown', e => {
      const items = [...box.querySelectorAll('[data-i]')], at = items.indexOf(document.activeElement);
      if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); const first = q.trim() && items[0]; if (first) act(first.dataset.i); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = at + (e.key === 'ArrowDown' ? 1 : -1); (n < 0 ? m.querySelector('input') : items[Math.min(n, items.length - 1)])?.focus(); }
    });
  }, { width: 280, label: 'Branch' });
}

// ---------- everything else ----------
export function moveFocus(e, box, selector, wrap = false) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || !['Home', 'End', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const items = [...box.querySelectorAll(selector)], i = items.indexOf(e.target);
  if (i < 0) return;
  e.preventDefault(); e.stopPropagation();
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : i + (['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 1);
  items[wrap ? (next + items.length) % items.length : next]?.focus();
}
function options(b, items, settings) {
  const menu = listMenu(b, items, settings), rows = 'button[data-i]:not(:disabled)';
  if (menu && !menu.contains(document.activeElement)) menu.querySelector(rows)?.focus();
  menu?.addEventListener('keydown', e => moveFocus(e, menu, rows, true));
  return menu;
}
export function gitMenu(ctx, b, git, after) {
  const { A, pc, p } = ctx, pr = ctx.pr || git.pr, away = !pc.here, gh = git.github, base = 'main', copies = (pc.projects || []).filter(w => w.worktreeOf === p.id).length;
  const no = gh ? '' : 'It is not on GitHub yet', dirty = git.changed > 0;
  // a folder that has no history with Git yet: only what makes sense there
  if (!git.git) return options(b, [{ label: 'Put It on GitHub', sub: 'Code asks you for a name first', icon: 'upload', run: () => putThere(ctx) }, { label: 'Put It on GitHub Pages', icon: 'globe', run: () => pages(ctx, git) }, { label: 'Change the Account', icon: 'users', note: p.settings?.github || '', sub: away ? HERE_ONLY : '', disabled: away, run: () => accounts(ctx, after) }], { width: 280, label: 'More for GitHub', alignLeft: false });
  return options(b, [
    ...(git.conflicts ? [{ head: `${plural(git.conflicts, 'file')} ${git.conflicts === 1 ? 'has' : 'have'} two versions` }, { label: 'Let Code Join Them', sub: 'It asks you before each edit', icon: 'sparkle', run: () => askCode(ctx, joinText(git.conflicts)) }, { label: 'Stop the Merge', icon: 'x', run: () => stopMerge(ctx, after) }, '-'] : []),
    { label: 'Get What Is New', icon: 'refresh', sub: git.remote ? '' : no, disabled: !git.remote, run: () => getNew(ctx, after) },
    pr ? { label: 'Open the Pull Request', icon: 'forward', note: '#' + pr.number, run: () => window.open(pr.url, '_blank', 'noopener') }
      : { label: 'Open a Pull Request', icon: 'forward', sub: no || (onMain(git) ? 'Make a branch first' : ''), disabled: !gh || onMain(git), run: () => openPr(ctx, git, after) },
    { label: onMain(git) ? 'Compare With a Branch' : 'Compare With ' + base, icon: 'eye', run: () => compare(ctx, git) },
    { label: onMain(git) ? 'Bring a Branch In' : `Bring ${base} In`, icon: 'download', disabled: !!git.conflicts, run: () => bringIn(ctx, git, after) },
    ...(dirty ? [{ label: 'Suggest a Commit Message', icon: 'check', run: () => askCode(ctx, 'Suggest a short commit message for the current changes. Do not edit, stage, commit or push anything.') }] : []), '-',
    { label: 'Let Code Write It', icon: 'sparkle', sub: no, disabled: !gh, run: () => askCode(ctx, 'Draft a pull request title and description for the current branch. Do not edit, commit, push or publish anything.') }, '-',
    ...(gh ? [{ label: 'Open on GitHub', icon: 'external', run: () => window.open('https://github.com/' + gh, '_blank', 'noopener') }] : []),
    { label: 'A separate copy', icon: 'layers', note: copies ? String(copies) : '', sub: canMakeCopy(pc, git) ? '' : 'Update Code or make a first commit', disabled: !canMakeCopy(pc, git), run: () => copyWin(ctx, git) },
    { label: 'Put It on GitHub Pages', icon: 'globe', run: () => pages(ctx, git) },
    { label: 'Change the Account', icon: 'users', note: p.settings?.github || '', sub: away ? HERE_ONLY : '', disabled: away, run: () => accounts(ctx, after) },
    ...(p.worktreeOf ? ['-', { label: 'Remove This Copy', icon: 'trash', danger: true, sub: away ? HERE_ONLY : '', disabled: away, run: () => dropCopy(ctx, git) }] : []),
  ], { width: 280, label: 'More for GitHub', alignLeft: false });
}
export const putThere = ctx => askCode(ctx, 'Put this project on GitHub.\n1. If the folder is not a git repository yet, run git init, prepare a .gitignore and show me the files for review.\n2. Ask me for a repository name and whether it is private, then create it with gh repo create and add it as origin.\n3. Do not stage, commit or push. I will choose the files in Changes.');
const joinText = n => 'This repository has merge conflicts (' + n + ' file' + (n > 1 ? 's' : '') + '). Run git status and git diff to find them, explain each conflict briefly, resolve them by keeping the intent of both sides, remove every conflict marker, run the tests if there are any, then stop for review. Do not stage, commit or push. Ask me if a conflict needs a product decision.';
async function stopMerge(ctx, after) {
  if (await ctx.A.confirm({ title: 'Stop the merge?', body: 'Your files go back to how they were before it. What you joined by hand since then goes away.', yes: 'Stop the Merge', no: 'Go On' })) run(ctx, 'merge-abort', {}, 'The merge is stopped', after);
}
export async function getNew(ctx, after) {
  const { A, pc, p } = ctx; if (await run(ctx, 'fetch', {}, '', null) === undefined) return;
  const g = await C.api(pc, '/git?projectId=' + p.id).catch(() => null); after?.();
  if (g?.behind) A.toast(`GitHub has ${plural(g.behind, 'new commit')}`, '', { label: 'Get Them', run: () => pull(ctx, after) }); else A.toast('You have everything GitHub has');
}
export const pull = (ctx, after) => run(ctx, 'pull', {}, 'You have the newest version from GitHub', after);
// Give each file its shortest unique suffix, even when the file names match.
export function fileLabels(paths) {
  const parts = [...new Set(paths)].map(path => path.split('/')), counts = new Map();
  for (const a of parts) for (let i = a.length - 1; i >= 0; i--) {
    const suffix = a.slice(i).join('/'); counts.set(suffix, (counts.get(suffix) || 0) + 1);
  }
  return new Map(parts.map(a => {
    let i = a.length - 1; while (i && counts.get(a.slice(i).join('/')) > 1) i--;
    return [a.join('/'), a.slice(i).join('/')];
  }));
}
const changeOf = f => f.change || (f.after === null ? 'removed' : f.before === null || (f.before === undefined && f.added) ? 'added' : 'changed');
export function checkSummary(files = [], compact = false) {
  if (!files.length) return '';
  if (files.length === 1) return `The checks ${changeOf(files[0])} ${files[0].path}.`;
  const parts = ['changed', 'added', 'removed'].flatMap(verb => {
    const n = files.filter(f => changeOf(f) === verb).length;
    return n ? [[verb, n]] : [];
  });
  if (compact && parts.length > 2) return 'Checks affected ' + plural(files.length, 'file') + '.';
  if (compact && parts.length > 1) return 'Checks ' + parts.map(([verb, n]) => verb + ' ' + n).join(', ') + '.';
  return 'The checks ' + parts.map(([verb, n], i) => verb + ' ' + (i ? n : plural(n, 'file'))).join(' and ') + '.';
}
export function checksRow(checked = []) {
  if (!checked.length) return '';
  // Newest first. A file that two commits changed is one file.
  const files = [...new Map(checked.flatMap(x => x.files).reverse().map(f => [f.path, f])).values()], summary = esc(checkSummary(files));
  return summary ? `<div class="cn-checked"><span role="status" title="${summary}"><span>${summary}</span><span>${esc(checkSummary(files, true))}</span></span><button type="button" data-c="check" aria-haspopup="dialog">See what changed</button></div>` : '';
}
function checkFile(f) {
  const verb = changeOf(f), mode = f.mode ? `<p>Permission · ${f.mode[1] === '100755' ? 'Made executable' : 'No longer executable'} (${esc(f.mode.join(' → '))})</p>` : '';
  const text = f.skipped ? `<p>${esc(f.skipped)}</p>` : f.before === f.after ? '' : `<div class="cn-code cn-diff">${diffHtml(f.before, f.after, f.path)}</div>`;
  return `<section><h4>${verb[0].toUpperCase() + verb.slice(1)} ${esc(f.path)}</h4>${mode}${text}</section>`;
}
// The project computer keeps Git object ids. Ask for one masked comparison at a time.
export function showChecks(ctx, checked, from, warning = '') {
  const { A, p, pc } = ctx;
  return win({ title: 'What the checks changed', width: 820, onClose: () => from.focus({ preventScroll: true }),
    body: `<div class="cn-checks"><p>${esc(warning || 'From your selection to the commit. Files on disk may differ.')}</p>${checked.map(({ commit, files }) =>
      checked.length === 1 ? '<div data-result></div>' : `<details><summary>${esc(commit.slice(0, 8))} · ${esc(checkSummary(files))}</summary><div data-result></div></details>`).join('')}</div>`,
    acts: btn('Close', { attrs: 'data-no' }),
    wire(box) {
      box.querySelectorAll('[data-result]').forEach((el, i) => {
        const { commit, changed } = checked[i];
        async function read() {
          if (el.childElementCount) return;
          el.innerHTML = skLines(2);
          try {
            const data = changed ? { commit, changed } : await C.api(pc, '/git/compare?' + new URLSearchParams({ projectId: p.id, commit }));
            if (data.commit !== commit || !data.changed?.length) throw Error('This comparison is no longer available. Review the branch again.');
            if (el.isConnected) el.innerHTML = data.changed.map(checkFile).join('');
          } catch (e) {
            if (!el.isConnected) return;
            el.textContent = alone(e.message); ctx.changed?.();
          }
        }
        if (checked.length === 1) read();
        else { el.parentNode.ontoggle = () => { if (el.parentNode.open) read(); }; if (!i) el.parentNode.open = true; }
      });
    } });
}
export function pushTitle(plan) {
  return 'Push ' + plan.branch + ' to ' + (plan.repo || plan.remote.split('/').filter(Boolean).pop() || 'origin');
}
export async function push(ctx, git, after, restore) {
  const { A, pc, p } = ctx, plan = await A.act(null, () => C.api(pc, '/git?projectId=' + p.id + '&publish=push'));
  if (!plan || ctx.p.id !== p.id) return;
  if (!plan.proof) return A.toast('Update Code on the computer to review this push.', 'neg');
  if (plan.old === plan.head) return A.toast('Nothing to push');
  const files = fileLabels(plan.files || []);
  let sent = false;
  win({ onClose: () => { if (!sent) restore?.(); }, cls: 'cn-push-review', title: pushTitle(plan), text: plan.account + ' · ' + plan.remote,
    body: checksRow(plan.checked) + col(`<b>${plural(plan.commits.length, 'commit')}</b><div class="cn-list">${plan.commits.map(c => `<div class="cn-r"><span>${esc(c)}</span></div>`).join('') || 'Create the branch at ' + esc(plan.head.slice(0, 10))}</div>` + (files.size ? `<b>${plural(files.size, 'file')}</b><div class="cn-list" style="padding:8px 12px;overflow-wrap:anywhere">${[...files].map(([path, name]) => `<div title="${esc(path)}">${esc(name)}</div>`).join('')}</div>` : '')),
    acts: cancel + btn('Push', { kind: 'dark', attrs: 'data-go' }),
    wire(box, end) {
      const link = box.querySelector('[data-c=check]');
      if (link) link.onclick = () => showChecks(ctx, plan.checked, link);
      box.querySelector('[data-go]').onclick = async e => {
        const button = e.currentTarget, result = await A.act(button, () => C.api(pc, '/git/run', { projectId: p.id, action: 'push-reviewed', proof: plan.proof }));
        if (!result) return button.focus();
        sent = true; end(); after?.(); if (result.warning) A.toast(result.warning);
      };
    } });
}
async function pages(ctx, git) {
  const { A } = ctx, gh = git.github;
  if (!await A.confirm({ title: 'Put it on GitHub Pages?', body: 'Everybody can open a site on GitHub Pages, and on a free plan everybody can read its code too. Review files and push separately in Changes.', yes: 'Ask Code to Do It', no: 'Cancel', danger: false })) return;
  askCode(ctx, 'Publish this project as a static website on GitHub Pages.\n1. ' + (gh ? 'The repository is ' + gh + '.' : 'This project has no GitHub repository yet. Ask me for a repository name, then create it with gh repo create (public, since Pages on free plans needs a public repository) and add it as origin.') + '\n2. If the site needs a build step (package.json build script), add a GitHub Actions workflow that builds it and deploys the output with actions/deploy-pages; otherwise publish the default branch root.\n3. Enable Pages with gh api (repos/OWNER/REPO/pages).\n4. Leave working files for review in Changes. Do not stage, commit or push.\n5. Show me where to check the deployment after I push.');
}

// a button that picks one of the branches, for the windows below
const branchPick = (b, l, git, on, run2) => listMenu(b, l.all.filter(x => x !== git.branch).map(x => ({ label: x.replace(/^origin\//, ''), icon: 'branch', sub: x.startsWith('origin/') ? 'On GitHub' : '', on: x === on, run: () => { b.querySelector('span').textContent = x; run2(x); } })), { width: Math.max(240, b.offsetWidth), cls: 'cn-pop', label: 'Branch' });

// ---------- compare with a branch ----------
export const diffHtml = (before, after, name) => hunks(diffLines(before, after)).map(l => (l.type === 'skip' ? `<div class="cp-skip">${plural(l.count, 'line')} the same</div>` : `<div class="cn-ln${l.type === 'same' ? '' : ' ' + l.type}"><i>${l.no}</i><code>${paint(l.text, name)}</code></div>`)).join('');
function compare(ctx, git) {
  const { A, pc, p } = ctx; cssReady(A, 'code-project'); let l = null, base = '', d = null, open = new Set();
  win({ title: `What is different on ${git.branch}`, text: 'Uncommitted changes count too', width: 880, body: col(field('Compared with', sel('base', 'Loading the branches', 'branch')) + `<div class="cp-cmp" data-l>${skLines(4)}</div>`), acts: btn('Close', { kind: 'ghost', attrs: 'data-no' }) + btn('Let Code Review It', { attrs: 'data-ask disabled' }),
    wire(box, end) {
      const out = box.querySelector('[data-l]'), pick = box.querySelector('[data-sel]'), ask = box.querySelector('[data-ask]');
      const draw = () => {
        const fs = d.files || [];
        out.innerHTML = fs.map((f, i) => { const lines = f.skipped ? [] : diffLines(f.before, f.after), [a, m] = count(lines); return `<div class="cp-f"><button type="button" class="cn-dh"${f.skipped ? ' disabled' : ` data-f="${i}" aria-expanded="${open.has(i)}"`}>${f.skipped ? '' : icon(open.has(i) ? 'down' : 'right', 'chev')}<span>${esc(f.path)}</span>${f.skipped ? `<small class="cp-dim">${esc(f.skipped)}</small>` : `${f.before == null ? tag('New') : f.after == null ? tag('Deleted') : ''}${pm(a, m)}`}</button>${open.has(i) && !f.skipped ? `<div class="cn-code cn-diff">${diffHtml(f.before, f.after, f.path)}</div>` : ''}</div>`; }).join('')
          || empty('Nothing is different', `${esc(git.branch)} is the same as ${esc(base)}`, 'check');
        ask.disabled = !fs.length;
      };
      const load = async () => {
        out.innerHTML = skLines(4); ask.disabled = true; open = new Set(); const at = base;
        try { const x = await C.api(pc, `/git/compare?projectId=${p.id}&base=${encodeURIComponent(at)}`); if (at !== base || !out.isConnected) return;
          if (x?.error || !Array.isArray(x?.files) || x.total > x.files.length) throw Error(x?.error || 'The file list is incomplete. Update Code on the computer.');
          d = x; if (d.files.length === 1) open.add(0); draw(); }
        catch (e) { if (at === base && out.isConnected) out.innerHTML = empty('Could not compare files', esc(plain(e)), 'warn', 'cau') + sm('Retry', { attrs: 'data-retry' }); }
      };
      box.addEventListener('click', e => {
        if (e.target.closest('[data-retry]')) return l ? load() : readBranches();
        const f = e.target.closest('[data-f]'); if (f) { const i = +f.dataset.f; if (open.has(i)) open.delete(i); else open.add(i); draw(); out.querySelector(`[data-f="${i}"]`)?.focus(); return; }
        if (e.target.closest('[data-sel]') && l) return branchPick(pick, l, git, base, x => { base = x; load(); });
        if (e.target.closest('[data-ask]')) { end(); askCode(ctx, 'Review the changes on this branch compared with ' + base + ' (git diff ' + base + '...HEAD plus uncommitted changes). Point out bugs, risky changes and missing tests. Do not modify files.'); }
      });
      const readBranches = () => branches(ctx).then(x => { l = x; base = mainOf(l.all.filter(k => k !== git.branch)); pick.querySelector('span').textContent = base || 'No other branch'; if (base) load(); else out.innerHTML = empty('There is no other branch', 'Make one in the branch menu', 'branch'); })
        .catch(e => { out.innerHTML = empty('The branches did not load', esc(plain(e)), 'warn', 'cau') + sm('Retry', { attrs: 'data-retry' }); });
      readBranches();
    } });
}
// ---------- bring another branch into this one ----------
function bringIn(ctx, git, after) {
  const { A } = ctx; let l = null, from = '';
  win({ title: `Bring a branch into ${git.branch}`, text: 'Its commits join yours. When both sides changed the same lines, you decide which ones stay.', body: col(field('Branch', sel('from', 'Loading the branches', 'branch')) + (git.changed ? note(`${plural(git.changed, 'file')} ${git.changed === 1 ? 'is' : 'are'} not committed yet. Commit first, so you can go back to how it was.`, 'warn', 'cau') : '')), acts: cancel + btn('Bring It In', { kind: 'dark', attrs: 'data-go disabled' }),
    wire(box, end) {
      const pick = box.querySelector('[data-sel]'), go = box.querySelector('[data-go]'), set = x => { from = x; go.disabled = !x; };
      branches(ctx).then(x => { l = x; set(mainOf(l.all.filter(k => k !== git.branch))); pick.querySelector('span').textContent = from || 'No other branch'; }).catch(e => { pick.querySelector('span').textContent = 'The branches did not load'; A.toast(plain(e), 'neg'); });
      pick.onclick = () => l && branchPick(pick, l, git, from, set);
      go.onclick = async () => { go.disabled = true; go.classList.add('busy'); await run(ctx, 'merge', { branch: from }, `${from.replace(/^origin\//, '')} is part of ${git.branch} now`, after); end(); };
    } });
}
// ---------- a pull request ----------
async function openPr(ctx, git, after) {
  const { A, pc, p } = ctx; let base = '', l = null;
  const had = await A.act(null, () => C.api(pc, '/git/pr?projectId=' + p.id).catch(() => ({})));
  if (had?.pr?.state === 'OPEN') { A.toast(`${git.branch} has a pull request already`, '', { label: 'Open It', run: () => window.open(had.pr.url, '_blank', 'noopener') }); after?.(); return; }
  const plan = await A.act(null, () => C.api(pc, '/git?projectId=' + p.id + '&publish=pr'));
  if (!plan) return;
  if (!plan.proof || !plan.base) return A.toast('Update Code to check the GitHub account and base.', 'neg');
  base = plan.base;
  win({ title: 'Open a pull request', text: `${plan.account} · ${plan.repo} · ${plan.branch}`, width: 520, body: col(field('Title', inp('title', { max: 200, focus: true, value: (git.branch || '').split('/').pop().replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase()) })) + field('What it does', area('body', { rows: 5, ph: 'What changed, and why' })) + field('Goes into', sel('base', base, 'branch')) + check('draft', 'It is a draft', false, 'Nobody is asked to look at it yet') + (git.changed ? note(`${plural(git.changed, 'file')} ${git.changed === 1 ? 'is' : 'are'} not committed yet and ${git.changed === 1 ? 'stays' : 'stay'} out of it.`, 'warn', 'cau') : '')),
    acts: btn('Let Code Write It', { kind: 'ghost', icon: 'sparkle', attrs: 'data-ask' }) + '<span class="grow"></span>' + cancel + btn('Open It', { kind: 'dark', attrs: 'data-go' }),
    wire(box, end, v) {
      const pick = box.querySelector('[data-sel]'), go = box.querySelector('[data-go]');
      branches(ctx).then(x => { const o = x.all.filter(k => k.startsWith('origin/')).map(k => k.slice(7)).filter(k => k !== git.branch); l = { all: o }; }).catch(() => { l = { all: [] }; });
      box.addEventListener('click', async e => {
        if (e.target.closest('[data-sel]')) return l?.all.length ? branchPick(pick, l, git, base, x => { base = x; }) : A.toast('GitHub has no other branch, so it goes into the main one');
        if (e.target.closest('[data-ask]')) { end(); askCode(ctx, 'Draft a pull request for the current branch' + (base ? ' into ' + base : '') + '. Read the commits and diff, write a clear title and description, and show me the draft. Do not commit, push or publish anything.'); return; }
        if (e.target.closest('[data-go]')) {
          const title = v('title').trim(); if (!title) { box.querySelector('[name=title]').focus(); return A.toast('Write a title first', 'neg'); }
          const x = await A.act(go, () => C.api(pc, '/git/pr/create', { projectId: p.id, proof: plan.proof, title, body: v('body'), base, draft: v('draft') }).catch(er => { throw Error(plain(er)); })); if (!x) return;
          end(); if (after) after(); else A.toast('The pull request is open', '', x.url ? { label: 'Open It', run: () => window.open(x.url, '_blank', 'noopener') } : null);
        }
      });
    } });
}
const BAD = ['failure', 'error', 'cancelled', 'timed_out', 'action_required'], GOOD = ['success', 'neutral', 'skipped'];
// the card of an open pull request as html: its checks, what people said, and Merge. A page puts it in with the rest of what it
// draws, as often as it wants, so its buttons are heard once for the whole document and not on the card itself
const CARDS = new Map(); let heard = false;
export function prCard(ctx, pr, after, current = ctx.git?.head || pr.local) {
  const checked = pr.checked?.slice(0, 10), old = !checked || pr.checked !== current || pr.checked !== pr.local;
  const bad = pr.checks.filter(c => BAD.includes(c.state)), good = pr.checks.filter(c => GOOD.includes(c.state)), wait = pr.checks.length - bad.length - good.length, clash = pr.mergeable === 'CONFLICTING', open = !pr.state || pr.state === 'OPEN', key = ctx.p.id + '#' + pr.number;
  CARDS.set(key, { ctx, pr, after, bad, wait }); if (!heard) { heard = true; document.addEventListener('click', e => { const b = e.target.closest('[data-prg]'), x = b && CARDS.get(b.closest('[data-prk]')?.dataset.prk); if (x) prDo(b, x); }); }
  const line = (ic, t, s, b = '') => `<div class="cn-r"><span class="cn-tile">${ic[0] === '<' ? ic : icon(ic)}</span>${two(esc(t), esc(s))}${b}</div>`, act = (label, g) => sm(label, { attrs: `data-prg="${g}"` });
  const state = open ? (pr.draft ? 'Draft' : pr.reviewDecision === 'APPROVED' ? 'Approved' : pr.reviewDecision === 'CHANGES_REQUESTED' ? 'Changes asked for' : 'Open') : pr.state === 'MERGED' ? 'Merged' : 'Closed';
  return `<section class="card cn-pr" data-prk="${esc(key)}">` + line(GH, pr.title, `#${pr.number}, ${state.toLowerCase()}${pr.base ? `, into ${pr.base}` : ''}`, sm('Open', { href: pr.url, blank: true }))
    + (old ? line('clock', checked ? 'Old checks · ' + checked : 'Checks not verified', 'Check the latest commit before merging', act('Refresh', 'refresh'))
      : !pr.checks.length ? line('clock', 'No checks · ' + checked, '', act('Refresh', 'refresh'))
      : line(bad.length ? 'warn' : wait ? 'clock' : 'check', bad.length ? plural(bad.length, 'check') + ' failed' : wait ? plural(wait, 'check') + ' pending' : good.every(c => c.state === 'success') ? plural(good.length, 'check') + ' passed' : 'Checks finished',
        checked + (bad.length ? ' · ' + listWords([...new Set(bad.map(c => c.name))].slice(0, 3)) : ''), bad.length && open ? act(bad.length === 1 ? 'Fix It' : 'Fix Them', 'fix') : act('Refresh', 'refresh')))
    + (pr.feedback ? line('chat', `${plural(pr.feedback, 'comment')} on it`, pr.reviewDecision === 'CHANGES_REQUESTED' ? 'Somebody asks for changes' : 'Read them, or let Code do what they ask', act('Read', 'talk')) : '')
    + (clash && open ? line('branch', `It clashes with ${pr.base || 'the main branch'}`, 'Both sides changed the same lines', act('Let Code Join Them', 'clash')) : '')
    + (open && !clash && !old && !bad.length && !wait ? line('download', pr.draft ? 'It is still a draft' : `Merge it into ${pr.base || 'the main branch'}`, pr.draft ? 'Mark it as ready on GitHub first' : 'Its commits become one', pr.draft ? '' : act('Merge', 'merge')) : '') + '</section>';
}
async function prDo(b, { ctx, pr, after, bad, wait }) {
  const g = b.dataset.prg, base = pr.base || 'main';
  if (g === 'refresh') return after?.();
  if (g === 'fix') askCode(ctx, 'The pull request ' + pr.url + ' has failing CI checks: ' + bad.map(c => c.name).join(', ') + '. Use gh run view --log-failed to read the logs, fix the causes, then stop for my review. Do not commit or push.');
  if (g === 'talk') comments(ctx);
  if (g === 'clash') askCode(ctx, `The pull request ${pr.url} has merge conflicts with ${base}. Merge origin/${base} into this branch. ` + joinText(1).replace(/^.*?\)\. /, '') + ' Do not push.');
  if (g === 'merge' && await ctx.A.confirm({ title: `Merge #${pr.number}?`, body: `“${pr.title}” becomes part of ${pr.base || 'the main branch'} on GitHub.${bad.length ? ` ${plural(bad.length, 'check')} failed.` : wait ? ' Some checks still run.' : ''}`, yes: 'Merge', no: 'Cancel', danger: !!bad.length })) { const x = await ctx.A.act(b, () => C.api(ctx.pc, '/git/pr/merge', { projectId: ctx.p.id, checked: pr.checked }).catch(e => { throw Error(plain(e)); }), `#${pr.number} is merged`); if (x) after?.(); }
}
const SAID = { APPROVED: 'approved it', CHANGES_REQUESTED: 'asks for changes' };
function comments(ctx) {
  const { A, pc, p } = ctx; cssReady(A, 'code-project'); let r = null;
  win({ title: 'What people said', width: 640, body: `<div class="cn-list cn-scroll cp-talk" data-l>${skLines(4)}</div>`, acts: btn('Close', { kind: 'ghost', attrs: 'data-no' }) + btn('Let Code Fix Them', { kind: 'dark', icon: 'sparkle', attrs: 'data-go disabled' }),
    wire(box, end) {
      const l = box.querySelector('[data-l]'), go = box.querySelector('[data-go]');
      C.api(pc, '/git/pr/comments?projectId=' + p.id).then(x => { r = x; go.disabled = !x.items.length; l.innerHTML = x.items.map(i => `<div class="cp-said"><b>${esc(i.author || 'Somebody')}${SAID[i.state] ? ' ' + SAID[i.state] : ''}</b><small>${esc([i.path && i.path + (i.line ? `, line ${i.line}` : ''), i.time && String(when(i.time)).replace(/^Y/, 'y')].filter(Boolean).join(', '))}</small>${i.body ? `<p>${esc(i.body)}</p>` : ''}</div>`).join('') || empty('Nobody said anything yet', 'Comments on GitHub show here', 'chat'); })
        .catch(e => { l.innerHTML = empty('The comments did not load', esc(plain(e)), 'warn', 'cau'); });
      go.onclick = () => { end(); askCode(ctx, 'Address the review feedback on pull request ' + r.url + '. Feedback:\n' + r.items.map(i => '- ' + (i.path ? i.path + (i.line ? ':' + i.line : '') + ' ' : '') + '(' + i.author + (i.state ? ', ' + i.state.toLowerCase().replace('_', ' ') : '') + '): ' + i.body.replace(/\s+/g, ' ').slice(0, 800)).join('\n') + '\nAddress the relevant comments and stop for review. Do not stage, commit or push.'); };
    } });
}

// ---------- a copy of the project on a branch of its own, so two chats can work at the same time ----------
export function copyWin(ctx, git, opened) {
  const { A, pc, p } = ctx, l = (pc.projects || []).filter(w => w.worktreeOf === p.id && !w.archived);
  if (!canMakeCopy(pc, git)) return A.toast('Update Code and make a first commit before making a copy.', 'neg');
  const start = opened || (id => A.go(link(A, id, 'new')));
  win({ title: 'A separate copy', text: `Starts from ${git.branch} · ${git.head.slice(0, 10)}. Uncommitted changes stay in this folder.`, body: col((l.length ? `<div class="cn-list">${l.map(w => `<div class="cn-r"><span class="cn-tile">${icon('layers')}</span>${two(esc(w.name), esc(w.path || ''))}${sm('Open', { attrs: `data-open="${esc(w.id)}"` })}</div>`).join('')}</div>` : '') + field('Name of the new branch', inp('branch', { ph: 'menu-dates', max: 60, focus: true }), '')), acts: cancel + btn('Make the Copy', { kind: 'dark', attrs: 'data-go' }),
    wire(box, end, v) {
      box.addEventListener('click', async e => {
        const o = e.target.closest('[data-open]'); if (o) { end(); start(o.dataset.open); return; }
        const go = e.target.closest('[data-go]'); if (!go) return; const branch = v('branch').trim().replace(/\s+/g, '-');
        if (!BRANCH.test(branch)) { box.querySelector('[name=branch]').focus(); return A.toast('Use letters, numbers, dots, dashes and slashes for the name', 'neg'); }
        const w = await A.act(go, () => C.api(pc, '/git/worktree', { projectId: p.id, branch, base: git.head, from: git.branch }).catch(er => { throw Error(/already exists/i.test(er.message) ? `A branch or a folder called ${branch} is already there` : plain(er)); })); if (!w) return;
        end(); C.touch(pc); await C.refresh(true); A.toast('The copy is ready'); start(w.id);
      });
    } });
}
async function dropCopy({ A, pc, p }, git) {
  if (!pc.here || git.copyVersion !== 1) return A.toast('Update Code on your computer to review this copy.', 'neg');
  const go = data => C.api(pc, '/git/worktree/remove', { projectId: p.id, ...data });
  const plan = await A.act(null, () => go({ preview: true })); if (!plan?.proof) return;
  const { branch, files, commits, archive, proof } = plan;
  const list = (title, items) => items.length ? '<strong>' + title + '</strong><div class="cr-kept">' + items.map(x => '<div>' + esc(x) + '</div>').join('') + '</div>' : '';
  cssReady(A, 'code-review');
  win({ title: archive ? 'Archive this copy?' : 'Remove this copy?', text: archive ? 'Keep the folder and all its files. You can open it again in Archived.' : `Remove ${p.path || p.name} and its chats. All commits stay on ${branch}.`,
    body: col(list('Files to keep', files) + list('Commits with no known remote copy', commits)),
    acts: cancel + btn(archive ? 'Archive' : 'Remove the Copy', { kind: 'dark', attrs: 'data-go' }),
    wire(box, end) {
      const b = box.querySelector('[data-go]');
      b.onclick = async () => {
        const done = await A.act(b, () => go({ proof })); if (!done) return;
        end(); C.touch(pc); await C.refresh(true); A.toast(archive ? 'Copy archived' : 'Copy removed'); A.go(link(A, p.worktreeOf, 'project'));
      };
    } });
}

// ---------- which GitHub account Code uses: for this project, or for everything on the computer ----------
export function accounts(ctx, after) {
  const { A, pc, p } = ctx; cssReady(A, 'code-project'); let list = null, code = '', err = '', gone = false;
  win({ title: 'GitHub account', text: `Code pushes and opens pull requests with it. ${p.name} can have one of its own.`, width: 520, body: '<div class="cn-col2" data-l></div>', acts: btn('Add an Account', { attrs: 'data-add' }) + '<span class="grow"></span>' + btn('Done', { kind: 'dark', attrs: 'data-no' }), onClose: () => { gone = true; },
    wire(box) {
      const l = box.querySelector('[data-l]'), add = box.querySelector('[data-add]'), own = () => C.project(p.id)?.p.settings?.github || '';
      const draw = () => {
        const act = list?.find(a => a.active)?.user || '', here = own() || act;
        l.innerHTML = (!list ? (err ? note(esc(err), 'warn', 'cau') : `<div class="cn-list">${skLines(2)}</div>`) : `<div class="cn-list">${list.map(a => `<div class="cn-r"><span class="cn-tile">${GH}</span>${two(esc(a.user), a.user === here ? (a.active ? `Used here and everywhere on ${esc(pcName(pc).replace(/^This/, 'this'))}` : 'Used for this project') : a.active ? 'Used for the other projects' : 'Not used')}<span class="cn-acts2">${a.user === here ? '' : sm('Use Here', { attrs: `data-here="${esc(a.user)}"` })}${a.active ? '' : sm('Use Everywhere', { kind: 'ghost', attrs: `data-all="${esc(a.user)}"` })}</span></div>`).join('') || empty('No account yet', 'Add the one your repositories are in', 'key')}</div>`)
          + (code ? `<div class="cn-code2">${esc(code)}</div><p class="cp-dim">Type this code on github.com. The page is open in the browser of this computer. This window goes on by itself when you are done.</p><div>${sm('Copy the Code', { attrs: 'data-copy' })}</div>` : '');
        add.disabled = !!code;
      };
      const load = async () => { try { const x = await C.api(pc, '/github/accounts'); list = x.accounts || []; err = ''; return x; } catch (e) { err = alone(e.message); return null; } finally { if (!gone) draw(); } };
      box.addEventListener('click', async e => {
        const h = e.target.closest('[data-here]'), all = e.target.closest('[data-all]'), set = github => C.api(pc, '/project/update', { projectId: p.id, settings: { ...(C.project(p.id)?.p.settings || {}), github } }).then(() => C.refresh());
        if (h) { if (await A.act(h, async () => { await set(h.dataset.here); return true; }, `${p.name} uses ${h.dataset.here} now`)) { draw(); after?.(); } }
        if (all) { if (await A.act(all, async () => { await C.api(pc, '/github/account/switch', { user: all.dataset.all }); await set(null); return true; }, `Code uses ${all.dataset.all} now`)) { await load(); after?.(); } }
        if (e.target.closest('[data-copy]')) copy(A, code, 'Code copied');
        if (e.target.closest('[data-add]')) {
          const n = list?.length || 0, x = await A.act(add, () => C.api(pc, '/github/account/add', {})); if (!x) return; code = x.code; draw();
          for (let i = 0; i < 100 && !gone && code; i++) { await new Promise(ok => setTimeout(ok, 3000)); if (gone) return; const s = await load(); if (s && (s.accounts.length > n || !s.signingIn)) { code = ''; draw(); A.toast(s.accounts.length > n ? 'The account is added' : 'GitHub did not add an account. Try again.', s.accounts.length > n ? '' : 'neg'); after?.(); } }
          if (code && !gone) { code = ''; draw(); A.toast('The code is too old now. Add the account again.', 'neg'); }
        }
      });
      draw(); load();
    } });
}
