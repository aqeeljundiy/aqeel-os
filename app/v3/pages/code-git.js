// Git and GitHub of a project (boards "m-branch", "m-git"): the branch menu, the menu with everything else, the card of an open
// pull request, and their windows. The Changes tab of the side panel and a project's own page use them.
// ctx: {A, X, pc, p, c, chat} read when it is needed, because the panel is pointed at another project while it stays open.
// git: the answer of GET /git. after(): something changed, read it again.
import { icon } from '../icons.js';
import { esc, plural, alone, when, listWords } from '../fmt.js';
import { btn, two, tag, note, empty, skLines } from '../ui.js';
import { menu, row, listMenu, ring, copy, cssReady } from './chat-ui.js';
import { C, pcName, link } from './code-api.js';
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
  if (/no upstream|no configured push|does not appear to be a git repo/i.test(m)) return 'This branch is not on GitHub yet. Open a pull request, or ask Code to push it.';
  if (/non-fast-forward|fetch first|behind its remote/i.test(m)) return 'GitHub has something newer. Get what is new first, then push.';
  if (/not possible to fast-forward|divergent/i.test(m)) return 'You and GitHub both have new commits. Ask Code to join them.';
  if (/wait for the ai/i.test(m)) return 'Code is at work in this project. Wait until it is done.';
  if (/has conflicts/i.test(m)) return 'The same lines changed on both sides. Let Code join them, or stop the merge.';
  if (/could not resolve host|unable to access|timed out/i.test(m)) return 'GitHub did not answer. Check the connection, then try again.';
  return alone(m) || 'That did not work';
}
const run = (ctx, action, more, done, after) => {
  const { A, pc, p } = ctx;
  return A.act(null, () => C.api(pc, '/git/run', { projectId: p.id, action, ...more }).catch(e => { after?.(); throw Error(plain(e)); }), done).then(x => { if (x !== undefined) after?.(); return x; });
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
    try { await C.api(ctx.pc, '/git/run', { projectId: ctx.p.id, action, branch }); A.toast(action === 'branch' ? `You work on the new branch ${short}` : `You work on ${short} now`); after?.(); }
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
export function gitMenu(ctx, b, git, after) {
  const { A, pc, p } = ctx, pr = ctx.pr || git.pr, away = !pc.here, gh = git.github, base = 'main', copies = (pc.projects || []).filter(w => w.worktreeOf === p.id).length;
  const no = gh ? '' : 'It is not on GitHub yet', dirty = git.changed > 0;
  // a folder that has no history with Git yet: only what makes sense there
  if (!git.git) return listMenu(b, [{ label: 'Put It on GitHub', sub: 'Code asks you for a name first', icon: 'upload', run: () => putThere(ctx) }, { label: 'Put It on GitHub Pages', icon: 'globe', run: () => pages(ctx, git) }, { label: 'Change the Account', icon: 'users', note: p.settings?.github || '', sub: away ? HERE_ONLY : '', disabled: away, run: () => accounts(ctx, after) }], { width: 280, label: 'More for GitHub', alignLeft: false });
  return listMenu(b, [
    ...(git.conflicts ? [{ head: `${plural(git.conflicts, 'file')} ${git.conflicts === 1 ? 'has' : 'have'} two versions` }, { label: 'Let Code Join Them', sub: 'It asks you before each edit', icon: 'sparkle', run: () => askCode(ctx, joinText(git.conflicts)) }, { label: 'Stop the Merge', icon: 'x', run: () => stopMerge(ctx, after) }, '-'] : []),
    { label: 'Get What Is New', icon: 'refresh', sub: git.remote ? '' : no, disabled: !git.remote, run: () => getNew(ctx, after) },
    { label: onMain(git) ? 'Compare With a Branch' : 'Compare With ' + base, icon: 'eye', run: () => compare(ctx, git) },
    { label: onMain(git) ? 'Bring a Branch In' : `Bring ${base} In`, icon: 'download', disabled: !!git.conflicts, run: () => bringIn(ctx, git, after) },
    ...(dirty ? [{ label: 'Let Code Commit It', sub: 'It writes what changed, and does not push', icon: 'check', run: () => askCode(ctx, 'Review the uncommitted changes in this repository and commit them with a clear, conventional commit message. Do not push.') }] : []), '-',
    pr ? { label: 'Open the Pull Request', icon: 'forward', note: '#' + pr.number, run: () => window.open(pr.url, '_blank', 'noopener') }
      : { label: 'Open a Pull Request', icon: 'forward', sub: no || (onMain(git) ? 'Make a branch first' : ''), disabled: !gh || onMain(git), run: () => openPr(ctx, git, after) },
    { label: 'Let Code Write It', icon: 'sparkle', sub: no, disabled: !gh, run: () => askCode(ctx, 'Create a new branch for the current changes if needed, commit them, push the branch and open a pull request with a clear title and description using gh. Ask me before pushing.') }, '-',
    ...(gh ? [{ label: 'Open on GitHub', icon: 'external', run: () => window.open('https://github.com/' + gh, '_blank', 'noopener') }] : []),
    { label: 'Work in a Copy', icon: 'layers', note: copies ? String(copies) : '', sub: away ? HERE_ONLY : '', disabled: away, run: () => copyWin(ctx, git) },
    { label: 'Put It on GitHub Pages', icon: 'globe', run: () => pages(ctx, git) },
    { label: 'Change the Account', icon: 'users', note: p.settings?.github || '', sub: away ? HERE_ONLY : '', disabled: away, run: () => accounts(ctx, after) },
    ...(p.worktreeOf ? ['-', { label: 'Remove This Copy', icon: 'trash', danger: true, sub: away ? HERE_ONLY : '', disabled: away, run: () => dropCopy(ctx) }] : []),
  ], { width: 280, label: 'More for GitHub', alignLeft: false });
}
export const putThere = ctx => askCode(ctx, 'Put this project on GitHub.\n1. If the folder is not a git repository yet, run git init, add a sensible .gitignore and make the first commit.\n2. Ask me for a repository name and whether it is private, then create it with gh repo create and add it as origin.\n3. Ask me before you push.');
const joinText = n => 'This repository has merge conflicts (' + n + ' file' + (n > 1 ? 's' : '') + '). Run git status and git diff to find them, explain each conflict briefly, resolve them by keeping the intent of both sides, remove every conflict marker, run the tests if there are any, then stage the files and finish the merge with git commit --no-edit. Ask me if a conflict needs a product decision.';
async function stopMerge(ctx, after) {
  if (await ctx.A.confirm({ title: 'Stop the merge?', body: 'Your files go back to how they were before it. What you joined by hand since then goes away.', yes: 'Stop the Merge', no: 'Go On' })) run(ctx, 'merge-abort', {}, 'The merge is stopped', after);
}
export async function getNew(ctx, after) {
  const { A, pc, p } = ctx; if (await run(ctx, 'fetch', {}, '', null) === undefined) return;
  const g = await C.api(pc, '/git?projectId=' + p.id).catch(() => null); after?.();
  if (g?.behind) A.toast(`GitHub has ${plural(g.behind, 'new commit')}`, '', { label: 'Get Them', run: () => pull(ctx, after) }); else A.toast('You have everything GitHub has');
}
export const pull = (ctx, after) => run(ctx, 'pull', {}, 'You have the newest version from GitHub', after);
export async function push(ctx, git, after) {
  if (await ctx.A.confirm({ title: `Push to ${git.github || git.remote}?`, body: `${plural(git.ahead, 'commit')} of the branch ${git.branch} ${git.ahead === 1 ? 'goes' : 'go'} there. Everybody who works on it can then get ${git.ahead === 1 ? 'it' : 'them'}.`, yes: 'Push', no: 'Cancel', danger: false })) return run(ctx, 'push', {}, 'Pushed', after);
}
async function pages(ctx, git) {
  const { A } = ctx, gh = git.github;
  if (!await A.confirm({ title: 'Put it on GitHub Pages?', body: 'Everybody can open a site on GitHub Pages, and on a free plan everybody can read its code too. Code asks you before every push.', yes: 'Ask Code to Do It', no: 'Cancel', danger: false })) return;
  askCode(ctx, 'Publish this project as a static website on GitHub Pages.\n1. ' + (gh ? 'The repository is ' + gh + '.' : 'This project has no GitHub repository yet. Ask me for a repository name, then create it with gh repo create (public, since Pages on free plans needs a public repository) and add it as origin.') + '\n2. If the site needs a build step (package.json build script), add a GitHub Actions workflow that builds it and deploys the output with actions/deploy-pages; otherwise publish the default branch root.\n3. Enable Pages with gh api (repos/OWNER/REPO/pages).\n4. Ask me before every push.\n5. Wait for the first deployment, then reply with the public URL.');
}

// a button that picks one of the branches, for the windows below
const branchPick = (b, l, git, on, run2) => listMenu(b, l.all.filter(x => x !== git.branch).map(x => ({ label: x.replace(/^origin\//, ''), icon: 'branch', sub: x.startsWith('origin/') ? 'On GitHub' : '', on: x === on, run: () => { b.querySelector('span').textContent = x; run2(x); } })), { width: Math.max(240, b.offsetWidth), cls: 'cn-pop', label: 'Branch' });

// ---------- compare with a branch ----------
export const diffHtml = (before, after, name) => hunks(diffLines(before, after)).slice(0, 1200).map(l => (l.type === 'skip' ? `<div class="cp-skip">${plural(l.count, 'line')} the same</div>` : `<div class="cn-ln${l.type === 'same' ? '' : ' ' + l.type}"><i>${l.no}</i><code>${paint(l.text, name)}</code></div>`)).join('');
function compare(ctx, git) {
  const { A, pc, p } = ctx; cssReady(A, 'code-project'); let l = null, base = '', d = null, open = new Set();
  win({ title: `What is different on ${git.branch}`, text: 'Uncommitted changes count too', width: 880, body: col(field('Compared with', sel('base', 'Loading the branches', 'branch')) + `<div class="cp-cmp" data-l>${skLines(4)}</div>`), acts: btn('Close', { kind: 'ghost', attrs: 'data-no' }) + btn('Let Code Review It', { attrs: 'data-ask disabled' }),
    wire(box, end) {
      const out = box.querySelector('[data-l]'), pick = box.querySelector('[data-sel]'), ask = box.querySelector('[data-ask]');
      const draw = () => {
        const fs = d.files || [];
        out.innerHTML = fs.map((f, i) => { const lines = f.skipped ? [] : diffLines(f.before, f.after), [a, m] = count(lines); return `<div class="cp-f"><button type="button" class="cn-dh"${f.skipped ? ' disabled' : ` data-f="${i}" aria-expanded="${open.has(i)}"`}>${f.skipped ? '' : icon(open.has(i) ? 'down' : 'right', 'chev')}<span>${esc(f.path)}</span>${f.skipped ? `<small class="cp-dim">${/binary/i.test(f.skipped) ? 'Not a text file' : 'Too big to show'}</small>` : `${f.before == null ? tag('New') : f.after == null ? tag('Deleted') : ''}${pm(a, m)}`}</button>${open.has(i) && !f.skipped ? `<div class="cn-code cn-diff">${diffHtml(f.before, f.after, f.path)}</div>` : ''}</div>`; }).join('')
          || empty('Nothing is different', `${esc(git.branch)} is the same as ${esc(base)}`, 'check');
        if (d.total > fs.length) out.insertAdjacentHTML('beforeend', `<p class="cp-dim">${plural(d.total - fs.length, 'more file')} changed. Ask Code for the rest.</p>`);
        ask.disabled = !fs.length;
      };
      const load = async () => {
        out.innerHTML = skLines(4); ask.disabled = true; open = new Set(); const at = base;
        try { const x = await C.api(pc, `/git/compare?projectId=${p.id}&base=${encodeURIComponent(at)}`); if (at !== base || !out.isConnected) return; d = x; if ((d.files || []).length === 1) open.add(0); draw(); }
        catch (e) { if (at === base && out.isConnected) out.innerHTML = empty('This did not load', esc(plain(e)), 'warn', 'cau'); }
      };
      box.addEventListener('click', e => {
        const f = e.target.closest('[data-f]'); if (f) { const i = +f.dataset.f; if (open.has(i)) open.delete(i); else open.add(i); draw(); out.querySelector(`[data-f="${i}"]`)?.focus(); return; }
        if (e.target.closest('[data-sel]') && l) return branchPick(pick, l, git, base, x => { base = x; load(); });
        if (e.target.closest('[data-ask]')) { end(); askCode(ctx, 'Review the changes on this branch compared with ' + base + ' (git diff ' + base + '...HEAD plus uncommitted changes). Point out bugs, risky changes and missing tests. Do not modify files.'); }
      });
      branches(ctx).then(x => { l = x; base = mainOf(l.all.filter(k => k !== git.branch)); pick.querySelector('span').textContent = base || 'No other branch'; if (base) load(); else out.innerHTML = empty('There is no other branch', 'Make one in the branch menu', 'branch'); })
        .catch(e => { out.innerHTML = empty('The branches did not load', esc(plain(e)), 'warn', 'cau'); });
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
  win({ title: 'Open a pull request', text: `The branch ${git.branch} goes to GitHub, and the others can look at it there`, width: 520, body: col(field('Title', inp('title', { max: 200, focus: true, value: (git.branch || '').split('/').pop().replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase()) })) + field('What it does', area('body', { rows: 5, ph: 'What changed, and why' })) + field('Goes into', sel('base', 'The main branch', 'branch')) + check('draft', 'It is a draft', false, 'Nobody is asked to look at it yet') + (git.changed ? note(`${plural(git.changed, 'file')} ${git.changed === 1 ? 'is' : 'are'} not committed yet and ${git.changed === 1 ? 'stays' : 'stay'} out of it.`, 'warn', 'cau') : '')),
    acts: btn('Let Code Write It', { kind: 'ghost', icon: 'sparkle', attrs: 'data-ask' }) + '<span class="grow"></span>' + cancel + btn('Open It', { kind: 'dark', attrs: 'data-go' }),
    wire(box, end, v) {
      const pick = box.querySelector('[data-sel]'), go = box.querySelector('[data-go]');
      branches(ctx).then(x => { const o = x.all.filter(k => k.startsWith('origin/')).map(k => k.slice(7)).filter(k => k !== git.branch); l = { all: o }; }).catch(() => { l = { all: [] }; });
      box.addEventListener('click', async e => {
        if (e.target.closest('[data-sel]')) return l?.all.length ? branchPick(pick, l, git, base, x => { base = x; }) : A.toast('GitHub has no other branch, so it goes into the main one');
        if (e.target.closest('[data-ask]')) { end(); askCode(ctx, 'Open a pull request for the current branch' + (base ? ' into ' + base : '') + '. Read the commits and diff, write a clear title and description, and use gh pr create. Ask me before pushing.'); return; }
        if (e.target.closest('[data-go]')) {
          const title = v('title').trim(); if (!title) { box.querySelector('[name=title]').focus(); return A.toast('Write a title first', 'neg'); }
          const x = await A.act(go, () => C.api(pc, '/git/pr/create', { projectId: p.id, title, body: v('body'), base, draft: v('draft') }).catch(er => { throw Error(plain(er)); })); if (!x) return;
          end(); after?.(); A.toast('The pull request is open', '', x.url ? { label: 'Open It', run: () => window.open(x.url, '_blank', 'noopener') } : null);
        }
      });
    } });
}
const BAD = ['failure', 'error', 'cancelled', 'timed_out', 'action_required'], GOOD = ['success', 'neutral', 'skipped'];
// the card of an open pull request as html: its checks, what people said, and Merge. A page puts it in with the rest of what it
// draws, as often as it wants, so its buttons are heard once for the whole document and not on the card itself
const CARDS = new Map(); let heard = false;
export function prCard(ctx, pr, after) {
  const bad = pr.checks.filter(c => BAD.includes(c.state)), good = pr.checks.filter(c => GOOD.includes(c.state)), wait = pr.checks.length - bad.length - good.length, clash = pr.mergeable === 'CONFLICTING', open = !pr.state || pr.state === 'OPEN', key = ctx.p.id + '#' + pr.number;
  CARDS.set(key, { ctx, pr, after, bad, wait }); if (!heard) { heard = true; document.addEventListener('click', e => { const b = e.target.closest('[data-prg]'), x = b && CARDS.get(b.closest('[data-prk]')?.dataset.prk); if (x) prDo(b, x); }); }
  const line = (ic, t, s, b = '') => `<div class="cn-r"><span class="cn-tile">${ic[0] === '<' ? ic : icon(ic)}</span>${two(esc(t), esc(s))}${b}</div>`, act = (label, g) => sm(label, { attrs: `data-prg="${g}"` });
  const state = open ? (pr.draft ? 'Draft' : pr.reviewDecision === 'APPROVED' ? 'Approved' : pr.reviewDecision === 'CHANGES_REQUESTED' ? 'Changes asked for' : 'Open') : pr.state === 'MERGED' ? 'Merged' : 'Closed';
  return `<section class="card cn-pr" data-prk="${esc(key)}">` + line(GH, pr.title, `#${pr.number}, ${state.toLowerCase()}${pr.base ? `, into ${pr.base}` : ''}`, sm('Open', { href: pr.url, blank: true }))
    + (pr.checks.length ? line(bad.length ? 'warn' : wait ? 'clock' : 'check', bad.length ? `${bad.length} of ${plural(pr.checks.length, 'check')} failed` : wait ? `${plural(wait, 'check')} still ${wait === 1 ? 'runs' : 'run'}` : pr.checks.length === 1 ? 'The check passed' : `All ${pr.checks.length} checks passed`, bad.length ? listWords([...new Set(bad.map(c => c.name))].slice(0, 3)) : wait ? `${good.length} passed so far` : '', bad.length && open ? act(bad.length === 1 ? 'Fix It' : 'Fix Them', 'fix') : '') : '')
    + (pr.feedback ? line('chat', `${plural(pr.feedback, 'comment')} on it`, pr.reviewDecision === 'CHANGES_REQUESTED' ? 'Somebody asks for changes' : 'Read them, or let Code do what they ask', act('Read', 'talk')) : '')
    + (clash && open ? line('branch', `It clashes with ${pr.base || 'the main branch'}`, 'Both sides changed the same lines', act('Let Code Join Them', 'clash')) : '')
    + (open && !clash ? line('download', pr.draft ? 'It is still a draft' : `Merge it into ${pr.base || 'the main branch'}`, pr.draft ? 'Mark it as ready on GitHub first' : 'Its commits become one', pr.draft ? '' : act('Merge', 'merge')) : '') + '</section>';
}
async function prDo(b, { ctx, pr, after, bad, wait }) {
  const g = b.dataset.prg, base = pr.base || 'main';
  if (g === 'fix') askCode(ctx, 'The pull request ' + pr.url + ' has failing CI checks: ' + bad.map(c => c.name).join(', ') + '. Use gh run view --log-failed to read the logs, fix the causes, commit, and ask me before pushing.');
  if (g === 'talk') comments(ctx);
  if (g === 'clash') askCode(ctx, `The pull request ${pr.url} has merge conflicts with ${base}. Merge origin/${base} into this branch. ` + joinText(1).replace(/^.*?\)\. /, '') + ' Ask me before pushing.');
  if (g === 'merge' && await ctx.A.confirm({ title: `Merge #${pr.number}?`, body: `“${pr.title}” becomes part of ${pr.base || 'the main branch'} on GitHub.${bad.length ? ` ${plural(bad.length, 'check')} failed.` : wait ? ' Some checks still run.' : ''}`, yes: 'Merge', no: 'Cancel', danger: !!bad.length })) { const x = await ctx.A.act(b, () => C.api(ctx.pc, '/git/pr/merge', { projectId: ctx.p.id }).catch(e => { throw Error(plain(e)); }), `#${pr.number} is merged`); if (x) after?.(); }
}
const SAID = { APPROVED: 'approved it', CHANGES_REQUESTED: 'asks for changes' };
function comments(ctx) {
  const { A, pc, p } = ctx; cssReady(A, 'code-project'); let r = null;
  win({ title: 'What people said', width: 640, body: `<div class="cn-list cn-scroll cp-talk" data-l>${skLines(4)}</div>`, acts: btn('Close', { kind: 'ghost', attrs: 'data-no' }) + btn('Let Code Fix Them', { kind: 'dark', icon: 'sparkle', attrs: 'data-go disabled' }),
    wire(box, end) {
      const l = box.querySelector('[data-l]'), go = box.querySelector('[data-go]');
      C.api(pc, '/git/pr/comments?projectId=' + p.id).then(x => { r = x; go.disabled = !x.items.length; l.innerHTML = x.items.map(i => `<div class="cp-said"><b>${esc(i.author || 'Somebody')}${SAID[i.state] ? ' ' + SAID[i.state] : ''}</b><small>${esc([i.path && i.path + (i.line ? `, line ${i.line}` : ''), i.time && String(when(i.time)).replace(/^Y/, 'y')].filter(Boolean).join(', '))}</small>${i.body ? `<p>${esc(i.body)}</p>` : ''}</div>`).join('') || empty('Nobody said anything yet', 'Comments on GitHub show here', 'chat'); })
        .catch(e => { l.innerHTML = empty('The comments did not load', esc(plain(e)), 'warn', 'cau'); });
      go.onclick = () => { end(); askCode(ctx, 'Address the review feedback on pull request ' + r.url + '. Feedback:\n' + r.items.map(i => '- ' + (i.path ? i.path + (i.line ? ':' + i.line : '') + ' ' : '') + '(' + i.author + (i.state ? ', ' + i.state.toLowerCase().replace('_', ' ') : '') + '): ' + i.body.replace(/\s+/g, ' ').slice(0, 800)).join('\n') + '\nMake the changes, commit them, and ask me before pushing.'); };
    } });
}

// ---------- a copy of the project on a branch of its own, so two chats can work at the same time ----------
function copyWin(ctx, git) {
  const { A, pc, p } = ctx, l = (pc.projects || []).filter(w => w.worktreeOf === p.id);
  win({ title: 'Work in a copy', text: 'A copy is a second folder next to this one, on a branch of its own. Two chats can then work at the same time.', body: col((l.length ? `<div class="cn-list">${l.map(w => `<div class="cn-r"><span class="cn-tile">${icon('layers')}</span>${two(esc(w.name), esc(w.path || ''))}${sm('Open', { attrs: `data-open="${esc(w.id)}"` })}</div>`).join('')}</div>` : '') + field('Name of the new branch', inp('branch', { ph: 'menu-dates', max: 60, focus: true }), git.changed ? 'What is not committed yet stays here' : '')), acts: cancel + btn('Make the Copy', { kind: 'dark', attrs: 'data-go' }),
    wire(box, end, v) {
      box.addEventListener('click', async e => {
        const o = e.target.closest('[data-open]'); if (o) { end(); A.go(link(A, o.dataset.open, 'new')); return; }
        const go = e.target.closest('[data-go]'); if (!go) return; const branch = v('branch').trim().replace(/\s+/g, '-');
        if (!BRANCH.test(branch)) { box.querySelector('[name=branch]').focus(); return A.toast('Use letters, numbers, dots, dashes and slashes for the name', 'neg'); }
        const w = await A.act(go, () => C.api(pc, '/git/worktree', { projectId: p.id, branch }).catch(er => { throw Error(/already exists/i.test(er.message) ? `A branch or a folder called ${branch} is already there` : plain(er)); })); if (!w) return;
        end(); await C.refresh(); A.toast('The copy is ready'); A.go(link(A, w.id, 'new'));
      });
    } });
}
async function dropCopy(ctx) {
  const { A, pc, p } = ctx, up = p.worktreeOf, ask = (title, body, yes) => A.confirm({ title, body, yes, no: 'Cancel' });
  if (!await ask('Remove this copy?', `The folder ${p.path || p.name} and its chats go away. What is committed stays on its branch in the project it was made from.`, 'Remove the Copy')) return;
  const go = force => C.api(pc, '/git/worktree/remove', { projectId: p.id, ...(force ? { force: true } : {}) });
  const done = await A.act(null, async () => { try { return await go(); } catch (e) { if (!/modified|untracked|--force/i.test(e.message)) throw Error(plain(e)); if (!await ask('Some changes are not committed', 'They are only in this copy, and they go away with it. This cannot be undone.', 'Remove It Anyway')) return null; return go(true); } });
  if (!done) return; await C.refresh(); A.toast('The copy is gone'); A.go(link(A, up, 'project'));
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
