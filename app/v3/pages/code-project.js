// A project's own page (boards "project", "p-project") and the page with every project (board "manage").
// The page: is it live, GitHub, the team, what Code knows here, how new chats start, and the folder. Each card reads its own
// part of the project's computer and is drawn again only when something in it changed, so nothing jumps while you use it.
import { fileEdit, fileCheck, newFile, readAgain } from './code-edit.js';
import { icon } from '../icons.js';
import { esc, plural, alone, when, listWords } from '../fmt.js';
import { btn, two, note, empty, toggle, avatar, preMark, seg, table, failBox, head, setHead } from '../ui.js';
import { listMenu, ring, cssReady } from './chat-ui.js';
import { C, store, pcName, link, busyIn, chatTitle, scopeKey } from './code-api.js';
import { ib, sm, win, area, check, cancel, col, whoAv, whoName, modelLogo, modelName, twin, EFFORT, MODES, modeOf, allowAll, saveAs, slug, offSince } from './code-ui.js';
import { explorer, NEXT } from './code-actions.js';
import { osModels, osChoice, effortsOf, startEffort } from './code-models.js';
import { GH, askCode, gitMenu, branchMenu, prCard, putThere, push as pushGit, pull as pullGit, getNew, accounts } from './code-git.js';
import { share, history, pull, push as pushTeam, conflict, leave } from './code-team.js';
import { host, WHO, whoWin, online, liveMenu, dokploy, onPublish, publishing } from './code-publish.js';

const HERE_ONLY = 'Only on the computer itself', own = pc => pcName(pc).replace(/^This/, 'this');
const at = v => { const w = String(when(v) || ''); return w.includes(':') ? 'at ' + w : w === 'Yesterday' ? 'yesterday' : 'on ' + w; };
const work = p => (busyIn(p) ? 'Code is at work' : p.at ? `last work ${at(p.at)}` : 'no work yet');
const row = (ic, t, s, b = '', more = '') => `<div class="cn-r${more}">${ic[0] === '<' && !ic.startsWith('<svg') ? ic : `<span class="cn-tile">${ic[0] === '<' ? ic : icon(ic)}</span>`}${two(esc(t), esc(s))}${b}</div>`;
const act = (label, g, o = {}) => sm(label, { kind: o.kind, attrs: `data-g="${g}"${o.menu ? ' aria-haspopup="menu" aria-expanded="false"' : ''}${o.off ? ` disabled title="${esc(o.off)}"` : ''}${o.al ? ` aria-label="${esc(o.al)}"` : ''}` });
const wait = '<div class="cp-wait" role="status" aria-label="Loading">' + preMark(24) + '</div>';
// a long path keeps its start and its last two folders, which say the most
const short = p => { const s = String(p || ''), k = s.includes('\\') ? '\\' : '/', l = s.split(k); return s.length <= 44 || l.length < 5 ? s : [l[0] || '', '…', ...l.slice(-2)].join(k); };
const kFile = /\.(md|txt|csv|json|html|ya?ml)$/i;
const NEW_RULES = '# Instructions for AI\n\nDescribe this project and how you want the AI to work on it. Both Claude and GPT read this file on every run.\n';

export function projectPage(A, r, el, X) {
  const id = r.arg[0], S = {}, drawn = {}, more = document.querySelector('#bar-more'); let gone = false, tick = 0, sig = '', shell = false, css = false;
  const W = () => C.project(id), pc = () => W()?.pc, p = () => W()?.p, set = change => C.api(pc(), '/project/update', { projectId: id, settings: { ...(p().settings || {}), ...change } }).then(() => C.refresh()).then(() => true);
  const ctx = { A, X, get pc() { return pc(); }, get p() { return p(); }, get c() { return null; }, get chat() { return null; } };
  cssReady(A, 'code-project').then(() => { css = true; if (!gone) draw(); });

  // ---------- reading: S.x is undefined while it loads, {err} when it did not ----------
  const read = async (k, fn) => { try { const x = await fn(); if (gone) return; S[k] = x ?? null; } catch (e) { if (gone) return; if (S[k] === undefined || S[k]?.err) S[k] = { err: alone(e.message) || 'That did not load' }; } draw(); };
  const get = route => C.api(pc(), route + (route.includes('?') ? '&' : '?') + 'projectId=' + id);
  const LOAD = {
    apps: () => A.ui('/apps', { fresh: true }),
    git: async () => { const g = await get('/git'); if (g?.github) g.pr = await get('/git/pr').then(x => x.pr).catch(() => null); return g; },
    team: () => (p().team ? get('/team/status') : null),
    know: async () => {
      const fs = (await get('/files')).files.map(f => f.path || f.name || f), file = fs.find(f => f === 'AGENTS.md') || fs.find(f => f === 'CLAUDE.md') || '';
      const [a, m] = await Promise.all([file ? get('/file?path=' + file) : { content: '', revision: null }, C.api(pc(), '/memory?scope=' + encodeURIComponent(id)).then(x => x.text || '')]);
      return { file, source: a, text: a.content, memory: m, files: fs.filter(f => f.startsWith('knowledge/')) };
    },
    tools: () => (pc().here ? C.api(pc(), '/settings').then(s => (s.mcpServers || []).filter(m => m.enabled !== false)) : null),
    gh: () => (pc().here ? C.api(pc(), '/github/accounts').then(x => x.accounts || []) : null),
    cli: () => (pc().here ? get('/cli-sessions').then(x => x.sessions || []) : null),
    path: () => (p().path ? p().path : get('/folder').then(x => x.path)),
  };
  const load = (...ks) => { if (W()) for (const k of ks) if (k === 'apps' || pc().on) read(k, LOAD[k]); };
  const again = (...ks) => async () => { await C.refresh(); if (!gone) load(...ks); };

  // ---------- the cards ----------
  const app = () => (p().live && S.apps && !S.apps.err ? (S.apps.apps || []).find(a => a.id === p().live.id) || null : null);
  const missing = () => { const a = app(); return a && p().edits ? p().edits.filter(t => t > Date.parse(a.updated || a.created) + 60000).length : 0; };
  const failed = (what, k) => row('warn', `${what} did not load`, S[k].err, act('Try Again', 're:' + k));
  const lost = () => !!p().live && !!S.apps && !S.apps.err && S.apps.connected !== false && !app();   // published once, and taken off Live since
  const VISIT = a => (a.visits30 ? `, ${plural(a.visits30, 'visit')} in 30 days` : '');
  const cardOf = (title, right, body) => `<div class="card-head"><h3>${title}</h3>${right ? `<span class="right cn-acts2">${right}</span>` : ''}</div>${body}`;
  const live = () => {
    const l = p().live, off = pc().on ? '' : 'The computer is off', job = publishing(id), a = app(), n = missing(), dok = p().settings?.dokployApp ? row('server', 'Your own Dokploy', p().settings.dokployApp, act('Deploy', 'dokploy', { off })) : '';
    const menu = ib('more', 'More for Live', '', 'data-g="livemenu" aria-haspopup="menu" aria-expanded="false"');
    if (job) return cardOf('Live', menu, row(`<span class="cn-tile">${ring(16)}</span>`, job.state === 'send' ? 'Sending the project' : 'Building it on the server', 'This goes on when you leave the page', act('See It', 'job')) + dok);
    if (!l) return cardOf('Live', menu, row('globe', 'Not live yet', S.apps?.connected === false ? 'Live is not connected to a server yet' : 'Publish it, and it gets an address of its own', act('Publish', 'publish', { off })) + dok);
    if (S.apps === undefined) return cardOf('Live', menu, row('globe', host(l.url), '', sm('Open', { href: l.url, blank: true })) + wait + dok);
    if (S.apps?.err) return cardOf('Live', menu, row('globe', host(l.url), '', sm('Open', { href: l.url, blank: true })) + failed('Live', 'apps') + dok);
    if (!a) return cardOf('Live', menu, row('globe', host(l.url), S.apps.connected === false ? 'Live is not connected to a server now' : 'Live does not have this app any more', act('Publish Again', 'publish', { off })) + dok);
    const why = { building: 'Building it now', failed: 'The last publish did not work', offline: 'Offline, its address shows a closed page' }[a.status] || `Updated ${at(a.updated || a.created)}${VISIT(a)}`;
    const who = WHO[a.visibility] || WHO.unlisted;
    return cardOf('Live', menu, row(a.status === 'building' ? `<span class="cn-tile">${ring(16)}</span>` : a.status === 'failed' ? 'warn' : 'globe', host(a.url), why, a.status === 'offline' ? (a.canManage ? act('Put Online', 'online') : '') : sm('Open', { href: a.url, blank: true }))
      + row(a.visibility === 'private' ? 'lock' : 'users', who[0] + ' can open it', a.db ? 'Its data lives on the same server' : 'It has no database', a.canManage ? act('Change', 'who') : '')
      + (n ? row('clock', `${plural(n, 'change')} ${n === 1 ? 'is' : 'are'} not live yet`, `The newest one is from ${String(when(p().edits[0])).replace(/^Y/, 'y')}`, act('Update Live', 'publish', { off }))
        : p().edits && a.status !== 'failed' ? row('check', 'Everything is live', 'Publish again after your next change', act('Publish Again', 'publish', { off, kind: 'ghost' }))
          : row('clock', 'Put the newest version online', a.status === 'failed' ? 'What was live before stays until it works' : `Live has the one from ${String(when(a.updated || a.created)).replace(/^Y/, 'y')}`, act('Update Live', 'publish', { off }))) + dok);
  };
  const git = () => {
    const g = S.git, off = pc().on ? '' : 'The computer is off', acc = S.gh?.length > 1 ? row('users', p().settings?.github || S.gh.find(a => a.active)?.user || 'No account', 'The GitHub account Code uses here', act('Change', 'account')) : '';
    if (off) return cardOf('GitHub', '', p().repo ? row(GH, p().repo.replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, ''), offSince(pc()), sm('Open', { href: p().repo, blank: true })) : row(GH, 'Not known now', offSince(pc())));
    if (g === undefined) return cardOf('GitHub', '', wait); if (g?.err) return cardOf('GitHub', '', failed('GitHub', 'git'));
    if (!g.git) return cardOf('GitHub', '', row(GH, 'Not on GitHub yet', 'Code can put it there, and asks you first', act('Put It There', 'start')) + acc);
    const right = act(esc(g.branch || 'Branch'), 'branch', { menu: true, al: 'Branch ' + (g.branch || '') }) + ib('more', 'More for GitHub', '', 'data-g="gitmenu" aria-haspopup="menu" aria-expanded="false"');
    return cardOf('GitHub', right, (g.github ? row(GH, g.github, `Branch ${g.branch}`, sm('Open', { href: 'https://github.com/' + g.github, blank: true })) : g.remote ? row('server', g.remote, `Branch ${g.branch}`) : row(GH, 'Only on ' + own(pc()), `Branch ${g.branch}`, act('Put It on GitHub', 'start')))
      + (g.conflicts ? row('warn', `${plural(g.conflicts, 'file')} ${g.conflicts === 1 ? 'has' : 'have'} two versions`, 'Both sides changed the same lines', act('See Them', 'gitmenu', { menu: true })) : '')
      + (g.behind ? row('download', `${plural(g.behind, 'new commit')} on GitHub`, 'Somebody pushed since you last looked', act(g.behind === 1 ? 'Get It' : 'Get Them', 'gitpull')) : '')
      + (g.changed && !g.conflicts ? row('pen', `${plural(g.changed, 'file')} not committed yet`, 'Choose files or individual changes', act('Review', 'commit')) : '')
      + (g.ahead ? row('upload', `${plural(g.ahead, 'commit')} to push`, `Your team sees ${g.ahead === 1 ? 'it' : 'them'} after that`, act('Push', 'push')) : g.remote && !g.behind && !g.changed ? row('check', 'GitHub has everything', 'Nothing to push', act('Look Again', 'gitnew', { kind: 'ghost' })) : '')
      + (g.github ? row('sparkle', g.fix?.on ? 'Automatic fixes on' : 'Automatic fixes off', g.fix?.on ? (g.fix.push ? 'Can push fixes' : 'Ask before pushing') : 'Open a chat when a check fails', toggle(g.fix?.on, 'data-g="autofix"', 'Fix failing checks by itself')) + (g.fix?.last ? `<p class="cn-p1">${esc(g.fix.last)}</p>` : '') : '') + acc);
  };
  const team = () => {
    const t = p().team, off = pc().on ? '' : 'The computer is off'; if (!t) return cardOf('Team', '', row('users', 'Only you work on it', 'Share it, and others get the files and send changes back', act('Share', 'share', { off })));
    if (off) return cardOf('Team', '', row('users', 'Shared with your team', offSince(pc()))); const s = S.team; if (s === undefined || s === null) return cardOf('Team', '', wait); if (s.err) return cardOf('Team', '', failed('The team', 'team'));
    if (s.gone) return cardOf('Team', '', row('users', 'It is not shared with you any more', 'Your files stay on this computer', act('Leave', 'leave')));
    const me = A.me?.id, f = s.team, mine = f.role === 'owner', face = (uid, name) => (uid === me && A.personAv ? A.personAv(A.me, 32) : avatar(uid, name, 32)), can = f.role !== 'pull';
    const p1 = [{ uid: f.owner, name: f.ownerName, say: 'Owner' }, ...f.members.map(m => ({ ...m, say: m.role === 'push' ? (f.chats ? 'Can edit, gets the chats too' : 'Can edit') : 'Can look' }))];
    const names = l => listWords(l || []) || 'your team';
    const state = s.conflicts?.length ? row('warn', `${plural(s.conflicts.length, 'file')} ${s.conflicts.length === 1 ? 'has' : 'have'} two versions`, 'You and somebody else changed the same lines', act('Choose', 'conflict'))
      : (s.n ? row('download', `${plural(s.n, 'new version')} from ${names(s.from)}`, `Get ${s.n === 1 ? 'it' : 'them'} before you go on`, act(s.n === 1 ? 'Get It' : 'Get Them', 'pull')) : '') + (s.files || s.chats ? row('upload', s.files ? `${plural(s.files, 'file')} your team does not have yet` : 'Your chats are newer', can ? 'Send them when they are ready' : 'You can look, so they stay with you', can ? act('Send', 'send') : '') : '') || row('refresh', 'Everybody has the newest version', `Looked ${at(Date.now())}`);
    return cardOf('Team', act('History', 'history', { kind: 'ghost' }) + (mine ? act('Invite', 'share') : act('Leave', 'leave', { kind: 'ghost' })), p1.slice(0, 6).map(m => row(face(m.uid, m.name), m.uid === me ? A.me?.name || 'You' : m.name, m.say)).join('') + (p1.length > 6 ? row('users', plural(p1.length - 6, 'more person', 'more people'), '', act('See All', 'share')) : '') + state);
  };
  const know = () => {
    const k = S.know, off = pc().on ? '' : 'The computer is off'; if (off) return cardOf('What Code knows here', '', row('note', 'Its notes are on the computer', offSince(pc())));
    if (k === undefined) return cardOf('What Code knows here', '', wait); if (k.err) return cardOf('What Code knows here', '', failed('What Code knows', 'know'));
    const said = k.text.replace(/^#.*$/gm, '').replace(/[*_`>#]/g, '').replace(/\s+/g, ' ').trim(), n = k.memory.split('\n').filter(l => l.trim()).length;
    return cardOf('What Code knows here', act(k.text ? 'Edit' : 'Write', 'rules') + act('Add a File', 'addfile'), `${said ? `<p class="cn-quote cp-quote">${esc(said.slice(0, 280))}${said.length > 280 ? '…' : ''}</p>` : row('text', 'No instructions yet', 'What Code should always keep to in this project')}`
      + k.files.map(f => row('doc', f.slice(10), 'Code reads it when it needs it', ib('x', `Remove ${f.slice(10)}`, '', `data-g="delfile" data-f="${esc(f)}"`))).join('') + row('note', 'Memory of this project', n ? plural(n, 'note') : 'Code writes here what it should remember', act(n ? 'Edit' : 'Write', 'memory')));
  };
  // how a new chat starts. An older version of Code keeps "model|how long it thinks" in one word, and so does this page
  let readingModels;
  const start = () => {
    const s = p().settings || {}, [mid = '', effort = ''] = String(s.model || '').split('|');
    const catalog = osModels(A.me, pc(), A.ids[s.agent] ? s.agent : ''), l = catalog.list;
    if (catalog.busy && catalog.busy !== readingModels) { readingModels = catalog.busy; readingModels.then(() => !gone && draw()); }
    const choice = osChoice(l, { provider: s.provider, model: mid, effort });
    return { s, catalog, eff: choice?.effort, l, m: choice?.m };
  };
  const begin = () => {
    const { s, catalog, eff, m } = start(), off = pc().on ? '' : 'The computer is off', ag = s.agent && A.ids[s.agent] ? s.agent : '', md = MODES.find(x => x.id === s.mode), tl = Array.isArray(S.tools) ? S.tools : null, use = tl && Array.isArray(s.tools) ? tl.filter(t => s.tools.includes(t.name)) : tl;
    const word = m ? modelName(m.name) + (eff ? ', ' + (EFFORT[eff] || eff).toLowerCase() : '') : catalog.busy ? 'Loading models' : !catalog.list.length ? 'No models available' : 'Last used';
    return cardOf('Project defaults', '', row(whoAv(A, ag, 32), whoName(A, ag), 'Agent', act('Change', 'agent', { menu: true, off, al: 'Change who does the work' }))
      + row(m ? `<span class="cn-tile">${modelLogo(m, 16)}</span>` : 'cpu', word, 'The model', act('Change', 'model', { menu: true, off, al: 'Change the model' }))
      + row(modeOf(s.mode).icon || 'lock', md ? md.label : 'Last used', md ? md.sub : 'It asks first in a chat that is new to you', act('Change', 'mode', { menu: true, off, al: 'Change what it may do by itself' }))
      + (tl?.length ? row('sparkle', use.length === tl.length ? `All ${tl.length === 1 ? 'tools, 1 server' : tl.length + ' tool servers'}` : `${use.length} of ${plural(tl.length, 'tool server')}`, use.length ? listWords([...new Set(use.map(t => t.service || t.name))].slice(0, 4)) : 'Code works without them here', act('Change', 'tools', { off, al: 'Change the tool servers' })) : ''));
  };
  const folder = () => {
    const off = pc().on ? '' : 'The computer is off', away = off || (pc().here ? '' : HERE_ONLY), path = typeof S.path === 'string' ? S.path : p().path || '', cl = Array.isArray(S.cli) ? S.cli : null, up = p().worktreeOf && C.project(p().worktreeOf)?.p;
    return cardOf('This folder', '', row('folder', short(path) || p().name, 'On ' + own(pc()), away ? act('Copy the Path', 'path') : act('Show in ' + explorer(pc()), 'reveal'))
      + (up ? row('layers', 'A copy of ' + up.name, 'It works on a branch of its own', act('Open That', 'up')) : '')
      + (cl?.length ? row('terminal', `${plural(cl.length, 'chat')} from the command line`, listWords([...new Set(cl.map(x => (x.provider === 'codex' ? 'Codex' : 'Claude Code')))]), act('Open', 'cli')) : '')
      + row('download', 'Save a copy', 'Project files as one ZIP file', act('Download', 'zip', { off }))
      + (p().archived ? row('archive', 'It is archived', 'It is not in the list of projects', act('Put It Back', 'archive', { off })) : row('archive', 'Archive this project', 'It leaves the list, the folder stays', act('Archive', 'archive', { off })))
      + row('trash', 'Take it out of Code', p().path ? `The folder stays on ${own(pc())}` : 'Its chats and its files go away', act(p().path ? 'Remove' : 'Delete', 'remove', { off })));
  };
  const CARDS = { live, github: git, team, start: begin, know, folder };

  // ---------- drawing ----------
  const title = () => {
    const P = p(), n = missing(), a = app(), nm = A.phone() ? '' : P.name + ' is ', s = !pc().on ? `on ${pcName(pc())}, which is off` : P.archived ? 'archived' : publishing(id) ? 'being published' : !P.live ? 'not live yet' : lost() ? 'not live any more' : a?.status === 'offline' ? 'offline' : a?.status === 'failed' ? 'live, but the last publish did not work' : a?.status === 'building' ? 'being published' : n ? `live, with ${plural(n, 'change')} to publish` : 'live';
    return nm ? nm + s : s.replace(/^./, c => c.toUpperCase());
  };
  const put = (box, html) => {
    const k = box.dataset.card || 'pr'; if (drawn[k] === html) return; drawn[k] = html; const f = box.contains(document.activeElement) ? document.activeElement.dataset : null, g = f?.g, file = f?.f; box.innerHTML = html;
    if (g) (box.querySelector(`[data-g="${CSS.escape(g)}"]${file ? `[data-f="${CSS.escape(file)}"]` : ''}`) || box.querySelector('button, a'))?.focus({ preventScroll: true });
  };
  let prSig = '';
  function draw() {
    if (gone || !css) return; const w = W();
    if (!w) {
      shell = false; const st = C.state; A.crumb('Project');
      el.innerHTML = st === 'load' ? `<div class="cp-page">${wait}</div>` : st === 'fail' ? failBox('this project', C.err) : `<div class="card">${empty('This project is not here', 'It was taken out of Code, or it is on a computer that is not connected', 'folder', '', btn('See Every Project', { href: A.href('code', 'build', 'manage') }))}</div>`; return;
    }
    if (!shell) {
      shell = true; for (const k in drawn) delete drawn[k]; prSig = '';
      el.innerHTML = head('') + `<div data-off></div><div class="cn-pg even cp-pg"><div class="cn-col">${['live', 'team', 'start'].map(k => `<section class="card" data-card="${k}"></section>`).join('')}</div><div class="cn-col">${['github', 'know', 'folder'].map(k => `<section class="card" data-card="${k}"></section>${k === 'github' ? '<div data-pr></div>' : ''}`).join('')}</div></div><input type="file" hidden multiple accept=".md,.txt,.csv,.json,.html,.yaml,.yml" data-pick>`;
      const bar = A.bar(ib('more', 'More for this project', '', 'data-g="more" aria-haspopup="menu" aria-expanded="false"') + btn('New Chat', { kind: 'dark', icon: 'compose', attrs: 'data-g="new" data-main data-keep-ph' })); bar.onclick = click;
      load(...Object.keys(LOAD));
    }
    const P = w.p, n = P.chats.filter(c => !c.archived).length; if (drawn.name !== P.name) { drawn.name = P.name; A.crumb(P.name); }
    setHead(el, title(), `${n ? plural(n, 'chat') : 'No chat yet'}, ${work(P)}${A.phone() ? '' : ' on ' + own(w.pc)}`);
    const off = el.querySelector('[data-off]'), o = w.pc.on ? '' : note(`${esc(pcName(w.pc))} is off. You can look, and change things when it is on again.`, 'laptop', 'cau'); if (drawn.off !== o) { drawn.off = o; off.innerHTML = o; }
    for (const [k, fn] of Object.entries(CARDS)) put(el.querySelector(`[data-card="${k}"]`), fn());
    const pr = w.pc.on && S.git?.pr, ps = pr ? JSON.stringify([pr, S.git.head]) : ''; if (ps !== prSig) { prSig = ps; el.querySelector('[data-pr]').innerHTML = pr ? prCard(ctx, pr, again('git'), S.git.head || '') : ''; }
    clearTimeout(tick); if (app()?.status === 'building' && !publishing(id)) tick = setTimeout(() => load('apps'), 6000);   // published from somewhere else
  }
  // something happened in Code: read again only the parts it can have changed
  const news = () => {
    const w = W(), s = w ? JSON.stringify([w.p.at, busyIn(w.p), w.pc.on]) + '|' + JSON.stringify([w.p.live?.id, w.p.live?.url]) + '|' + (w.p.team?.id || '') : ''; const [a, b, c] = sig.split('|'), [a2, b2, c2] = s.split('|'), was = sig; sig = s;
    if (w && shell && was) { if (a !== a2) load('git', 'team', 'know', ...['tools', 'gh', 'cli', 'path'].filter(k => S[k] === undefined));   /* the computer came on just now */ if (b !== b2) load('apps'); if (c !== c2) { S.team = undefined; load('team'); } } draw();
  };

  // ---------- the windows of this page ----------
  const text = (o, save) => win({ title: o.title, text: o.text, width: 640, body: area('t', { rows: 14, value: o.value, ph: o.ph, focus: true }), acts: cancel + btn('Save', { kind: 'dark', attrs: 'data-go' }), wire(box, end, v) { const go = box.querySelector('[data-go]'), field = box.querySelector('textarea');
    field.setAttribute('aria-label', o.title);
    const fail = o.file && readAgain(A, field, o.api, id, o.file, disk => { o.edit = fileEdit(o.api, id, o.file, disk); });
    go.onclick = async () => { const sent = v('t'); if (await A.act(go, () => o.edit ? o.edit.save(sent).catch(fail) : save(sent).then(() => true)) && v('t') === sent) { end(); load('know'); } }; } });
  const menuModel = b => {
    const { s, catalog, eff, l, m } = start(), to = (x, e) => A.act(null, () => set({ provider: x.provider, model: x.id + '|' + (e || '') }), `New chats start with ${modelName(x.name)}`), efs = effortsOf(m);
    if (!l.length) { if (catalog.busy) { A.toast('The models are loading. Try again in a moment.'); return; } return A.toast(catalog.err ? alone(catalog.err.message) : 'No models available. Refresh or switch agents.', 'neg'); }
    listMenu(b, [{ label: 'Last used', icon: 'clock', on: !s.provider, run: () => A.act(null, () => set({ provider: null, model: null }), 'New chats start with the model you used last') }, '-',
      ...l.map(x => ({ label: modelName(x.name), sub: x.off || twin(x, l), lead: modelLogo(x, 18), disabled: !!x.off, on: !!m && x.provider === m.provider && x.id === m.id, run: () => to(x, startEffort(x)) })),
      ...(efs.length > 1 ? ['-', { label: 'Thinking time', icon: 'cpu', more: true, note: eff ? EFFORT[eff] || eff : 'Auto', run: () => listMenu(b, [{ head: 'How long it thinks' }, ...efs.map(e => ({ label: e ? EFFORT[e] || e : 'Auto', on: e === eff, run: () => to(m, e) }))], { width: 240, alignLeft: false }) }] : [])], { width: 300, alignLeft: false, label: 'The model of new chats' });
  };
  const tools = () => {
    const l = S.tools || [], s = p().settings?.tools, all = !Array.isArray(s);
    win({ title: 'Tool servers for this project', text: 'New chats here can use the ones you leave on. More servers are under Code, Settings.', width: 520, body: col(`<div class="cp-opts">${l.map(t => check('t:' + t.name, t.service || t.name, all || s.includes(t.name), t.account || '')).join('')}</div>`), acts: cancel + btn('Save', { kind: 'dark', attrs: 'data-go' }),
      wire(box, end, v) { const go = box.querySelector('[data-go]'); go.onclick = async () => { const on = l.filter(t => v('t:' + t.name)).map(t => t.name); if (await A.act(go, () => set({ tools: on.length === l.length ? null : on }), 'Saved')) end(); }; } });
  };
  const addFiles = async fs => {
    let n = 0; for (const f of fs) { if (!kFile.test(f.name)) { A.toast(`${f.name} is not a text file. Use .md, .txt, .csv, .json, .html or .yaml.`, 'neg'); continue; } if (f.size > 500000) { A.toast(`${f.name} is bigger than 500 KB`, 'neg'); continue; } if (await A.act(null, async () => { await newFile(C.api.bind(C, pc()), id, 'knowledge/' + f.name.replace(/[^\w.-]/g, '_'), { content: await f.text() }); return true; })) n++; }
    if (n) { A.toast(n === 1 ? 'Code knows the file now' : `Code knows ${n} more files now`); load('know'); }
  };

  // ---------- what the buttons do ----------
  const DO = {
    new: () => A.go(link(A, id, 'new')), more: b => X.projectMenu(b, pc(), p(), { page: true, gone: () => A.go(A.href('code', 'build', 'manage')) }),
    publish: () => X.publish(pc(), p()), job: () => X.publish(pc(), p()), who: () => whoWin(A, app(), again('apps')), online: b => online(A, app(), true, b, again('apps')), livemenu: b => liveMenu(A, b, pc(), p(), app(), again('apps')), dokploy: () => dokploy(A, pc(), p(), again('apps')),
    branch: b => branchMenu(ctx, b, S.git, again('git')), gitmenu: b => gitMenu(ctx, b, S.git, again('git')), gitnew: b => A.act(b, () => getNew(ctx, again('git')).then(() => true)), gitpull: b => A.act(b, () => pullGit(ctx, again('git')).then(() => true)), push: () => pushGit(ctx, S.git, again('git')), account: () => accounts(ctx, again('gh')),
    commit: () => { NEXT.reviewProject = id; A.go(link(A, id, p().chats.find(c => !c.archived)?.id || 'new')); },
    start: () => putThere(ctx),
    autofix: async b => {
      if (!S.git?.fix) return A.toast('Update Code on the computer first.', 'neg');
      if (S.git.fix.on) { if (await A.act(b, () => set({ autofix: false }))) load('git'); return; }
      const { s, m } = start();
      if (!m || !s.model || s.provider !== 'aqeelos') return A.toast('Choose a signed-in model in Project defaults first.', 'neg');
      const mode = modeOf(s.mode || 'ask').label;
      win({ title: 'Fix failed checks?', text: `${modelName(m.name)} · ${mode}. Code opens a chat and commits only its own edits. Commands stay off.`,
        body: check('push', 'Push fixes automatically', false, 'Leave off to review each commit before pushing.'),
        acts: cancel + btn('Turn On', { kind: 'dark', attrs: 'data-go' }), wire(box, end, value) {
          box.querySelector('[data-go]').onclick = async e => {
            const push = !!value('push'), target = push && await A.act(null, () => get('/git?publish=push'));
            if (push && (!target?.proof || !await A.confirm({ title: 'Allow automatic pushes?', body: `${target.account} · ${target.remote} · ${target.branch}. Only a fix based on the current remote commit can go.`, yes: 'Allow Pushes' }))) return;
            const result = await A.act(e.currentTarget, () => C.api(pc(), '/project/update', { projectId: id, settings: { ...s, autofix: true }, fix: { push, proof: target?.proof } }));
            if (result) { end(); await C.refresh(); load('git'); }
          };
        } });
    },
    share: () => share(A, pc(), p(), again('team')), history: () => history(A, pc(), p(), again('team')), leave: () => leave(A, pc(), p(), again('team')), pull: b => pull(A, pc(), p(), { btn: b, after: again('team', 'git', 'know') }), send: b => pushTeam(A, pc(), p(), { btn: b, after: again('team') }), conflict: () => conflict(A, pc(), p(), { st: S.team, after: again('team') }),
    rules: () => { const { file: name, text: value, source } = S.know, file = name || 'AGENTS.md', api = C.api.bind(C, pc());
      text({ title: `What Code should know about ${p().name}`, text: `Every chat reads it first. It is the file ${file} in the folder.`, value: value || NEW_RULES, file, api, edit: fileEdit(api, id, file, source) }); },
    memory: () => text({ title: 'Memory of this project', text: 'One note on each line. Code adds to it when you ask it to remember something.', value: S.know.memory, ph: 'The menu changes every Friday' }, v => C.api(pc(), '/memory', { scope: id, text: v.slice(0, 19999) })),
    addfile: () => el.querySelector('[data-pick]').click(),
    delfile: async b => { const f = b.dataset.f, api = C.api.bind(C, pc()), expected = await A.act(b, () => fileCheck(api, id, f)); if (!expected) return load('know'); if (!await A.confirm({ title: `Remove ${f.slice(10)}?`, body: 'It is deleted from the project, and Code does not know it any more.', yes: 'Remove', no: 'Cancel' })) return; if (await A.act(b, () => api('/file/delete', { projectId: id, path: f, expected }).then(() => true))) load('know'); },
    agent: b => { const { s } = start(), to = ag => A.act(null, async () => { await set({ agent: ag || null }); store.set('aq3-cn-agents:' + scopeKey(A.me, pc(), id), null); return true; }, `${whoName(A, ag)} works in new chats here`); listMenu(b, [{ label: 'Code on Its Own', lead: whoAv(A, '', 24), on: !s.agent, run: () => to('') }, ...A.agents.map(a => a.id || a).filter(k => A.ids[k]).map(k => ({ label: A.agentName(k), lead: A.av(k, 24), on: s.agent === k, run: () => to(k) }))], { width: 260, alignLeft: false, label: 'Agent' }); },
    model: menuModel, tools,
    mode: b => { const s = p().settings || {}, to = async m => { if (m === 'full' && !await allowAll(A, own(pc()))) return; A.act(null, () => set({ mode: m }), m ? `New chats start with “${modeOf(m).label}”` : 'New chats start the way you used last'); }; listMenu(b, [...MODES.map(m => ({ label: m.label, sub: m.sub, icon: m.icon, on: s.mode === m.id, run: () => to(m.id) })), '-', { label: 'The Way You Used Last', icon: 'clock', on: !s.mode, run: () => to(null) }], { width: 300, alignLeft: false, label: 'What it may do by itself' }); },
    reveal: () => X.reveal(pc(), p()), path: () => X.copyPath(pc(), p()), cli: () => X.cli(pc(), p()), up: () => A.go(link(A, p().worktreeOf, 'project')),
    zip: b => A.act(b, async () => {
      let left; const u = await C.blob(pc(), '/project/zip?projectId=' + id, note => { left = note; });
      saveAs(u, slug(p().name) + '.zip'); setTimeout(() => URL.revokeObjectURL(u), 60000);
      if (left) win({ title: 'Saved in your downloads', body: `<p style="overflow-wrap:anywhere">${esc(left)}</p>`, acts: btn('Close', { attrs: 'data-no' }) });
      else A.toast('Saved in your downloads');
    }),
    archive: () => X.archive(pc(), p()), remove: async () => { if (await X.remove(pc(), p())) A.go(A.href('code', 'build', 'manage')); },
  };
  function click(e) {
    const b = e.target.closest('[data-g]'); if (e.target.closest('[data-retry]')) return C.refresh(true); if (!b || b.disabled || !W()) return;
    const g = b.dataset.g; if (g.startsWith('re:')) { const k = g.slice(3); S[k] = undefined; draw(); return load(k); } DO[g]?.(b);
  }
  // on a phone the ⋯ of the bar opens this project's menu at once, not a menu with one line that opens it
  const phoneMore = e => { if (!A.phone() || !W()) return; e.stopImmediatePropagation(); e.preventDefault(); DO.more(more); };
  const picked = e => { if (!e.target.matches('[data-pick]')) return; addFiles([...e.target.files]); e.target.value = ''; };
  const job = k => { if (k !== id) return; draw(); if (!publishing(id)) again('apps')(); };
  el.addEventListener('click', click); el.addEventListener('change', picked); more?.addEventListener('click', phoneMore, true); onPublish.add(job); const un = C.on(news);
  sig = ''; news();
  return () => { gone = true; un?.(); clearTimeout(tick); onPublish.delete(job); el.removeEventListener('click', click); el.removeEventListener('change', picked); more?.removeEventListener('click', phoneMore, true); const bar = document.querySelector('#bar-extra'); if (bar) bar.onclick = null; };
}

// ================================================================ every project
export function managePage(A, r, el, X) {
  let tab = 'active', q = '', gone = false, last = '', shell = false, css = false, drag = null, rows = [];
  cssReady(A, 'code-project').then(() => { css = true; if (!gone) draw(); });
  A.crumb('Projects'); A.bar(btn('New Project', { kind: 'dark', icon: 'plus', attrs: 'data-main' })).onclick = e => { if (e.target.closest('button')) X.newProject(C.pc || C.computers.find(c => c.on)); };
  const me = () => A.me?.id;
  // one line per project; the same shared project on two computers is one line with both names
  const read = () => {
    const out = [], by = new Map();
    for (const pc of C.computers) for (const p of pc.projects || []) {
      const k = p.team?.id && !p.archived ? 't:' + p.team.id : pc.id + ':' + p.id, had = by.get(k); if (had) { had.pcs.push(pc); if (pc.on && !had.pc.on) { had.pc = pc; had.p = p; } had.at = Math.max(had.at, p.at || 0); had.busy ||= busyIn(p); had.n = Math.max(had.n, p.chats.length); continue; }
      const x = { k, p, pc, pcs: [pc], at: p.at || 0, busy: busyIn(p), n: p.chats.filter(c => !c.archived).length }; by.set(k, x); out.push(x);
    }
    return out;
  };
  const shared = x => x.p.team && x.p.team.owner && x.p.team.owner !== me(), inTab = (x, t) => (t === 'archived' ? x.p.archived : !x.p.archived && (t === 'active' || shared(x)));
  const sub = x => { const t = x.p.team, s = t ? (shared(x) ? `Shared by ${t.ownerName || t.name || 'your team'}` : t.n ? `Shared with ${plural(t.n, 'person', 'people')}` : 'Shared with your team') : x.p.worktreeOf ? 'A copy on a branch of its own' : short(x.p.path) || 'A project of Code'; return s + (x.busy && t ? ', Code is at work' : ''); };
  const line = x => {
    const p = x.p, off = !x.pc.on, l = p.live, lastly = x.busy ? 'Now' : x.at ? String(when(x.at)) : 'Never', pcs = listWords(x.pcs.map((c, i) => (i ? pcName(c).replace(/^This/, 'this') : pcName(c))));
    const nm = `<a class="cn-n" href="${esc(link(A, p.id, 'project'))}"${p.path ? ` title="${esc(p.path)}"` : ''}><span class="cn-tile">${x.busy ? ring(16) : icon(p.archived ? 'archive' : p.worktreeOf ? 'layers' : 'folder')}</span>${two(esc(p.name), esc(sub(x)))}</a>`;
    return { cls: 'cp-tr', a: `data-k="${esc(x.k)}"${tab === 'active' && !q ? ' draggable="true"' : ''}`, c: [nm, { h: x.n ? String(x.n) : 'None' }, l ? `<a class="cp-live" href="${esc(l.url)}" target="_blank" rel="noopener" title="${esc(host(l.url))}">${esc(host(l.url))}</a>` : '<span class="cn-dim">Not live</span>', `<span class="cp-pc" title="${esc(pcs)}">${esc(pcs)}${off ? '<small>Off</small>' : ''}</span>`, esc(lastly), `<span class="cp-mm">${p.archived ? act('Put Back', 'back', { off: off ? 'The computer is off' : '' }) : ''}${ib('more', `More for ${p.name}`, '', 'data-g="more" aria-haspopup="menu" aria-expanded="false"')}</span>`] };
  };
  const chatsGone = () => C.computers.flatMap(pc => (pc.projects || []).filter(p => !p.archived).flatMap(p => p.chats.filter(c => c.archived).map(c => ({ pc, p, c })))).filter(x => !q || (chatTitle(x.c) + ' ' + x.p.name).toLowerCase().includes(q)).sort((a, b) => b.c.at - a.c.at);
  const NONE = { active: ['No project yet', 'Start an empty one, open a folder, or take one from GitHub', 'folder'], shared: ['Nobody shared a project with you yet', 'When somebody does, take it under New Project, Team', 'users'], archived: ['Nothing is archived', 'Archive a project to keep it out of the list', 'archive'] };
  const list = () => {
    const hits = rows.filter(x => inTab(x, tab) && (!q || (x.p.name + ' ' + (x.p.path || '') + ' ' + (x.p.live?.url || '') + ' ' + x.pcs.map(pcName).join(' ')).toLowerCase().includes(q)));
    const secs = [...new Set(hits.map(x => x.p.section || ''))].sort((a, b) => (a ? 1 : 0) - (b ? 1 : 0)), many = secs.some(Boolean);
    const body = secs.flatMap(s => [...(many ? [{ cls: 'sec', c: [`<b>${esc(s || 'Projects')}</b>`, '', '', '', '', ''] }] : []), ...hits.filter(x => (x.p.section || '') === s).map(line)]);
    const cols = [{ l: 'Project' }, { l: 'Chats', end: true, w: 72, cls: 'cp-n' }, { l: 'Live', w: 230, cls: 'cp-l' }, { l: 'Computer', w: 200, cls: 'cp-c' }, { l: 'Last work', end: true, w: 104, cls: 'cp-w' }, { l: '<span class="sr">More</span>', end: true, w: tab === 'archived' ? 152 : 56, cls: 'cp-m' }], ar = tab === 'archived' ? chatsGone() : [];
    return `<section class="card flush">${hits.length ? table(cols, body, { cls: 'cn-tbl cp-tbl' }) : q ? empty('No project matches', 'Try other words', 'search') : empty(...NONE[tab], '', tab === 'active' ? btn('New Project', { icon: 'plus', attrs: 'data-g="add"' }) : '')}</section>`
      + (ar.length ? `<section class="card"><div class="card-head"><h3>Archived chats</h3></div><div class="cp-scr">${ar.slice(0, 200).map(x => `<div class="cn-r" data-chat="${esc(x.pc.id + ':' + x.p.id + ':' + x.c.id)}"><span class="cn-tile">${icon('chat')}</span>${two(esc(chatTitle(x.c)), esc(`${x.p.name}, ${String(when(x.c.at)).replace(/^Y/, 'y')}`))}<span class="cn-acts2">${sm('Open', { kind: 'ghost', href: link(A, x.p.id, x.c.id) })}${act('Put Back', 'chatback', { off: x.pc.on ? '' : 'The computer is off' })}</span></div>`).join('')}</div></section>` : '');
  };
  const draw = () => {
    if (gone || !css || drag) return;
    if (!C.computers.length) { shell = false; el.innerHTML = C.state === 'load' ? `<div class="cp-page">${wait}</div>` : C.state === 'fail' ? failBox('the projects', C.err) : `<div class="card">${empty('No computer is connected yet', 'Code works on your own computer. Add it, and its projects show here.', 'laptop', '', btn('Add a Computer', { kind: 'dark', attrs: 'data-g="pc"' }))}</div>`; return; }
    rows = read(); const n = t => rows.filter(x => inTab(x, t)).length, on = rows.filter(x => x.busy && !x.p.archived).length, chats = rows.filter(x => !x.p.archived).reduce((s, x) => s + x.n, 0), pcs = C.computers.length;
    if (!shell) {
      shell = true; last = '';
      el.innerHTML = head('') + `<div class="cn-toolrow cp-tools"><span data-seg-box></span><span class="grow"></span><label class="search">${icon('search')}<input type="search" placeholder="Search projects" aria-label="Search projects" autocomplete="off" value="${esc(q)}"></label></div><div data-l></div>`;
    }
    setHead(el, `${plural(n('active'), 'project')}${on ? `, ${on} ${on === 1 ? 'has' : 'have'} Code at work` : ''}`, `${plural(chats, 'chat')} on ${plural(pcs, 'computer')}`);
    const s = seg('tab', [['active', `Active <i>${n('active')}</i>`], ['shared', `Shared with me <i>${n('shared')}</i>`], ['archived', `Archived <i>${n('archived')}</i>`]], tab, 'Which projects'), sb = el.querySelector('[data-seg-box]'); if (sb.dataset.h !== s) { const f = sb.contains(document.activeElement); sb.dataset.h = s; sb.innerHTML = s; if (f) sb.querySelector('[aria-selected="true"]')?.focus(); }
    const h = list(), l = el.querySelector('[data-l]'); if (h === last) return; last = h;
    const f = l.contains(document.activeElement) ? document.activeElement : null, k = f?.closest('[data-k]')?.dataset.k, ch = f?.closest('[data-chat]')?.dataset.chat, g = f?.dataset.g; l.innerHTML = h;
    if (k || ch) l.querySelector(`${k ? `[data-k="${CSS.escape(k)}"]` : `[data-chat="${CSS.escape(ch)}"]`} ${g ? `[data-g="${g}"]` : 'a'}`)?.focus({ preventScroll: true });
  };
  const rowOf = n => rows.find(x => x.k === n?.closest('[data-k]')?.dataset.k);
  // the order of the list is kept by each computer for its own projects
  const move = async (x, before) => {
    const pc = x.pc, ids = (pc.projects || []).map(p => p.id).filter(i => i !== x.p.id), i = before ? ids.indexOf(before) : ids.length; ids.splice(i < 0 ? ids.length : i, 0, x.p.id);
    if (!pc.on) return A.toast(`${pcName(pc)} is off, so its order stays`, 'neg'); await A.act(null, async () => { await C.api(pc, '/project/order', { order: ids }); await C.refresh(); return true; });
  };
  const near = (x, d) => { const l = rows.filter(y => y.pc.id === x.pc.id && inTab(y, 'active') && (y.p.section || '') === (x.p.section || '')), i = l.indexOf(x), j = i + d; if (j < 0 || j >= l.length) return null; return { before: d < 0 ? l[j].p.id : l[j + 1]?.p.id || null }; };
  const step = async (x, d) => { const t = near(x, d); if (!t) return A.toast(d < 0 ? 'It is the first one already' : 'It is the last one already'); await move(x, t.before); };
  const click = async e => {
    if (e.target.closest('[data-retry]')) return C.refresh(true);
    const t = e.target.closest('[data-seg] [data-v]'); if (t) { tab = t.dataset.v; draw(); return; }
    const b = e.target.closest('[data-g]'), g = b?.dataset.g, x = rowOf(e.target);
    if (g === 'add') return X.newProject(C.pc || C.computers.find(c => c.on)); if (g === 'pc') return X.addComputer();
    if (g === 'back') return A.act(b, () => X.archive(x.pc, x.p));
    if (g === 'chatback') { const [pi, pr, ci] = b.closest('[data-chat]').dataset.chat.split(':'), w = C.computers.find(c => c.id === pi), p = w?.projects.find(y => y.id === pr), c = p?.chats.find(y => y.id === ci); if (c) await X.archiveChat(w, p, c); return; }
    if (g === 'more') return X.projectMenu(b, x.pc, x.p, { at: { alignLeft: false }, extra: tab === 'active' && !q ? [{ label: 'Move Up', icon: 'up', disabled: !x.pc.on || !near(x, -1), run: () => step(x, -1) }, { label: 'Move Down', icon: 'down', disabled: !x.pc.on || !near(x, 1), run: () => step(x, 1) }] : [] });
    if (x && !e.target.closest('a, button')) A.go(link(A, x.p.id, 'project'));
  };
  const input = e => { if (e.target.matches('input[type=search]')) { q = e.target.value.trim().toLowerCase(); draw(); } };
  const key = e => { const x = e.altKey && /^Arrow(Up|Down)$/.test(e.key) && rowOf(e.target); if (x && tab === 'active' && !q) { e.preventDefault(); step(x, e.key === 'ArrowUp' ? -1 : 1); } };
  // drag a line to another place among the projects of its own computer
  const mark = (tr, side) => { el.querySelectorAll('.cp-drop').forEach(n => n.classList.remove('cp-drop', 'low')); if (tr) { tr.classList.add('cp-drop'); tr.classList.toggle('low', side); } };
  const DR = {
    dragstart: e => { const x = rowOf(e.target); if (!x || !e.target.closest('tr')) return; drag = { x }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.p.name); e.target.closest('tr').classList.add('cp-dragged'); },
    dragover: e => { if (!drag) return; const tr = e.target.closest('tr[data-k]'), y = rowOf(tr); if (!y || y === drag.x || y.pc.id !== drag.x.pc.id || (y.p.section || '') !== (drag.x.p.section || '')) { drag.to = null; return mark(); } e.preventDefault(); const b = tr.getBoundingClientRect(), low = e.clientY > b.top + b.height / 2; drag.to = { y, low }; mark(tr, low); },
    drop: e => { if (!drag?.to) return; e.preventDefault(); const { x, to: { y, low } } = drag, l = rows.filter(z => z.pc.id === x.pc.id && z !== x), i = l.indexOf(y); const before = low ? l[i + 1]?.p.id || null : y.p.id; drag = null; mark(); move(x, before); },
    dragend: () => { el.querySelector('.cp-dragged')?.classList.remove('cp-dragged'); mark(); drag = null; draw(); },
  };
  el.addEventListener('click', click); el.addEventListener('input', input); el.addEventListener('keydown', key); for (const k in DR) el.addEventListener(k, DR[k]); const un = C.on(draw); draw();
  return () => { gone = true; un?.(); el.removeEventListener('click', click); el.removeEventListener('input', input); el.removeEventListener('keydown', key); for (const k in DR) el.removeEventListener(k, DR[k]); const bar = document.querySelector('#bar-extra'); if (bar) bar.onclick = null; };
}
