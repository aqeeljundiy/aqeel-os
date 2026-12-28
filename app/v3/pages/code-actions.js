// What can be done with a project and with a chat (boards "m-project", "m-chat", "d-new", "d-github", "d-computer", "d-secret"):
// one set for the list, the bar, Manage projects and a project's own page, so each action works the same everywhere.
// Things that only the computer itself may do (its folders, its terminal) are shown greyed, with the reason, in a browser.
import { icon } from '../icons.js';
import { esc, plural, when } from '../fmt.js';
import { btn, two, seg, empty, skLines } from '../ui.js';
import { listMenu, copy } from './chat-ui.js';
import { C, store, pcName, chatTitle, link, isMac } from './code-api.js';
import { win, field, inp, cancel, col, sm, saveAs, slug, downloads, wireDownloads, openApp } from './code-ui.js';
import { KINDS } from './code-kinds.js';

const HERE_ONLY = 'Only on the computer itself';
export const explorer = pc => (pc?.os === 'darwin' ? 'Finder' : pc?.os === 'linux' ? 'the Files App' : 'Explorer');
// words for the message box of a chat that opens next (a template, a handoff from Chat): {text, kind, agent, send}
export const NEXT = {};

export function actions(A) {
  const api = (pc, route, body) => C.api(pc, route, body);
  // change something, say so, and read the list again; a refusal says why
  const run = (fn, done) => A.act(null, async () => { const x = await fn(); await C.refresh(); return x ?? true; }, done);
  const X = {
    async rename(pc, p, c, to) {
      const v = to ?? await A.prompt({ title: c ? 'Rename this chat' : 'Rename this project', label: 'Name', value: c ? chatTitle(c) : p.name });
      if (!v || !v.trim() || v.trim() === (c ? c.title : p.name)) return;
      return run(() => api(pc, c ? '/chat/update' : '/project/update', c ? { projectId: p.id, chatId: c.id, title: v.trim().slice(0, 120) } : { projectId: p.id, name: v.trim().slice(0, 80) }), 'Renamed');
    },
    pin: (pc, p, c) => run(() => api(pc, '/chat/update', { projectId: p.id, chatId: c.id, pinned: !c.pinned }), c.pinned ? 'Unpinned' : 'Pinned'),
    unread: (pc, p, c) => run(() => api(pc, '/chat/update', { projectId: p.id, chatId: c.id, unread: true }), 'Marked as unread'),
    async goal(pc, p, c) {
      const f = await A.form({ title: 'Set a goal for this chat', fields: [{ name: 'v', type: 'textarea', rows: 3, label: 'Code goes on until this is done', value: c.goal || '', placeholder: 'Every dish has a photo' }], yes: c.goal ? 'Save the Goal' : 'Set the Goal' }), v = f ? String(f.v || '') : null;
      if (v == null) return; await run(() => api(pc, '/chat/update', { projectId: p.id, chatId: c.id, goal: v.trim() }), v.trim() ? 'The goal is set' : 'The goal is gone'); return true;
    },
    async fork(pc, p, c, upto) { const x = await run(() => api(pc, '/chat/fork', { projectId: p.id, chatId: c.id, ...(upto == null ? {} : { upto }) }), 'Forked'); if (x?.id) A.go(link(A, p.id, x.id)); },
    // a side chat: a question next to the work, in a chat of its own that knows this one
    async aside(pc, p, c) { const x = await run(() => api(pc, '/chat', { projectId: p.id })); if (x?.id) { NEXT[x.id] = { parent: c.id }; await api(pc, '/chat/update', { projectId: p.id, chatId: x.id, title: ('About: ' + chatTitle(c)).slice(0, 120) }).catch(() => {}); A.go(link(A, p.id, x.id)); } },
    async temporary(pc, p) { const x = await run(() => api(pc, '/chat', { projectId: p.id, temporary: true })); if (x?.id) A.go(link(A, p.id, x.id)); },
    async exportChat(pc, p, c, as) {
      const x = await A.act(null, () => C.chat(pc, p.id, c.id)); if (!x) return;
      const ms = x.messages || [], who = m => (m.role === 'user' ? 'You' : m.role === 'assistant' ? 'Code' : 'Note');
      const text = as === 'json' ? JSON.stringify({ title: x.title, project: p.name, messages: ms }, null, 2) : `# ${chatTitle(x)}\n\n${ms.filter(m => m.text).map(m => `**${who(m)}**\n\n${m.text}`).join('\n\n')}\n`;
      const u = URL.createObjectURL(new Blob([text], { type: as === 'json' ? 'application/json' : 'text/markdown' })); saveAs(u, slug(chatTitle(x)) + (as === 'json' ? '.json' : '.md')); setTimeout(() => URL.revokeObjectURL(u), 5000);
    },
    move: (pc, p, c, to) => run(() => api(pc, '/chat/move', { projectId: p.id, chatId: c.id, toProjectId: to.id }), `Moved to ${to.name}`).then(ok => ok && A.go(link(A, to.id, c.id))),
    async archiveChat(pc, p, c) { return run(() => api(pc, '/chat/update', { projectId: p.id, chatId: c.id, archived: !c.archived }), c.archived ? 'Back in the list' : 'Archived'); },
    async delChat(pc, p, c, open) {
      if (!await A.confirm({ title: `Delete “${chatTitle(c)}”?`, body: 'The chat goes away on every device. The files it made stay in the project.', yes: 'Delete the Chat', no: 'Cancel', danger: true })) return;
      const x = await run(() => api(pc, '/chat/delete', { projectId: p.id, chatId: c.id }), 'Chat deleted'); if (x && open) A.go(link(A, p.id, 'new')); return x;
    },
    async archive(pc, p) { return run(() => api(pc, '/project/update', { projectId: p.id, archived: !p.archived }), p.archived ? `${p.name} is back in the list` : `${p.name} is archived`); },
    async remove(pc, p) {
      if (!await A.confirm({ title: `Take ${p.name} out of Code?`, body: p.path ? `Its chats go away on every device. The folder stays on ${pcName(pc)}.` : 'Its chats and its files go away. This cannot be undone.', yes: p.path ? 'Take It Out' : 'Delete the Project', no: 'Cancel', danger: true })) return;
      return run(() => api(pc, '/project/delete', { projectId: p.id }), `${p.name} is out of Code`);
    },
    section: (pc, p, name) => run(() => api(pc, '/project/update', { projectId: p.id, section: name || '' }), name ? `Moved to ${name}` : 'Moved back to Projects'),
    reveal: (pc, p, target) => A.act(null, () => api(pc, '/reveal', { projectId: p.id, ...(target || {}) })),
    async copyPath(pc, p) { const x = p.path || (pc.on ? (await A.act(null, () => api(pc, '/folder?projectId=' + p.id)))?.path : ''); if (x) copy(A, x, 'Path copied'); else A.toast('This computer is off, and the path is not known here', 'neg'); },
    // chats Claude Code or Codex already had in this folder can go on here
    async cli(pc, p) {
      const w = win({ title: 'Chats from the command line', text: `Claude Code and Codex were used in this folder before. Go on with one of those chats here.`, body: `<div class="cn-list" data-l>${skLines(3)}</div>`, acts: btn('Close', { kind: 'ghost', attrs: 'data-no' }), width: 560 });
      const box = w.box.querySelector('[data-l]');
      try {
        const { sessions = [] } = await api(pc, '/cli-sessions?projectId=' + p.id);
        box.innerHTML = sessions.map((s, i) => `<div class="cn-r"><span class="cn-tile">${icon('terminal')}</span>${two(esc(s.title || 'A chat'), esc([s.provider === 'codex' ? 'Codex' : 'Claude Code', s.time && when(s.time)].filter(Boolean).join(', ')))}${sm('Open', { attrs: `data-i="${i}"` })}</div>`).join('') || empty('No chats from the command line', 'What you start with Claude Code or Codex in this folder shows here', 'terminal');
        box.onclick = async e => { const b = e.target.closest('[data-i]'); if (!b) return; const s = sessions[+b.dataset.i]; const x = await A.act(b, () => api(pc, '/cli-sessions/import', { projectId: p.id, provider: s.provider, id: s.id })); if (x?.id || x?.chatId) { w.end(); await C.refresh(); A.go(link(A, p.id, x.id || x.chatId)); } };
      } catch (e) { box.innerHTML = empty('These chats did not load', esc(e.message), 'warn', 'cau'); }
    },
    publish: (pc, p) => import('./code-publish.js').then(m => m.publish(A, pc, p)),
  };

  // ---------- the menus ----------
  const sections = pc => [...new Set((pc?.projects || []).map(x => x.section).filter(Boolean))];
  X.sectionMenu = (b, pc, p) => listMenu(b, [{ head: 'Move to a section' }, { label: 'Projects', on: !p.section, run: () => X.section(pc, p, '') }, ...sections(pc).map(s => ({ label: s, on: p.section === s, run: () => X.section(pc, p, s) })), '-',
    { label: 'New Section', icon: 'plus', run: async () => { const v = await A.prompt({ title: 'New section', label: 'Name', value: '' }); if (v?.trim()) X.section(pc, p, v.trim().slice(0, 40)); } }], { width: 240 });
  X.projectMenu = (b, pc, p, o = {}) => {
    const off = !pc.on, away = !pc.here, note = off ? 'Off' : HERE_ONLY;
    return listMenu(b, [
      { label: 'New Chat', icon: 'compose', run: () => A.go(link(A, p.id, 'new')) },
      { label: 'New Temporary Chat', icon: 'clock', disabled: off, run: () => X.temporary(pc, p) },
      ...(o.page ? [] : [{ label: 'Open Its Page', icon: 'info', run: () => A.go(link(A, p.id, 'project')) }]),
      { label: p.live ? 'Update Live' : 'Publish', icon: 'upload', disabled: off, run: () => X.publish(pc, p) }, '-',
      { label: 'Show in ' + explorer(pc), icon: 'folder', sub: away ? note : '', disabled: away, run: () => X.reveal(pc, p) },
      { label: 'Copy the Path', icon: 'copy', run: () => X.copyPath(pc, p) },
      { label: 'Chats From the Command Line', icon: 'terminal', disabled: off, run: () => X.cli(pc, p) }, '-',
      { label: 'Move to a Section', icon: 'layers', more: true, disabled: off, run: () => X.sectionMenu(b, pc, p) },
      { label: 'Rename', icon: 'pen', disabled: off, run: () => (o.rename || (() => X.rename(pc, p)))() },
      { label: p.archived ? 'Put It Back in the List' : 'Archive', icon: 'archive', disabled: off, run: () => X.archive(pc, p) },
      { label: 'Take It Out of Code', icon: 'trash', danger: true, disabled: off, run: async () => { if (await X.remove(pc, p)) o.gone?.(); } },
    ], { width: 280, label: p.name, ...o.at });
  };
  X.exportMenu = (b, pc, p, c, o = {}) => listMenu(b, [{ head: 'Export this chat' }, { label: 'As Text', sub: 'Markdown, to read or to share', icon: 'doc', run: () => X.exportChat(pc, p, c, 'md') }, { label: 'As Data', sub: 'JSON, with every detail', icon: 'code', run: () => X.exportChat(pc, p, c, 'json') }], { width: 280, ...o });
  X.moveMenu = (b, pc, p, c, o = {}) => listMenu(b, [{ head: 'Move to a project' }, ...(pc.projects || []).filter(x => x.id !== p.id && !x.archived).map(x => ({ label: x.name, icon: 'folder', run: () => X.move(pc, p, c, x) }))], { width: 260, ...o });
  // o: {open: this chat is on the screen, rename, chapters: [[title, go]], at: how the menu stands}
  X.chatMenu = (b, pc, p, c, o = {}) => {
    const off = !pc.on;
    return listMenu(b, [
      ...(A.phone() ? [{ head: chatTitle(c) }] : []),
      { label: 'Rename', icon: 'pen', disabled: off, run: () => (o.rename || (() => X.rename(pc, p, c)))() },
      { label: c.pinned ? 'Unpin' : 'Pin', icon: 'star', disabled: off, run: () => X.pin(pc, p, c) },
      { label: 'Mark as Unread', icon: 'mail', disabled: off || !c.n, run: async () => { if (await X.unread(pc, p, c) && o.open) A.go(link(A, p.id, 'new')); } },
      { label: c.goal ? 'Change the Goal' : 'Set a Goal', icon: 'check', disabled: off, run: () => X.goal(pc, p, c) },
      { label: 'Fork', icon: 'forward', disabled: off || !c.n, run: () => X.fork(pc, p, c) },
      { label: 'Ask on the Side', icon: 'chat', disabled: off, run: () => X.aside(pc, p, c) },
      ...(o.chapters?.length ? [{ label: 'Chapters', icon: 'menu', note: String(o.chapters.length), more: true, run: () => listMenu(b, [{ head: 'Chapters' }, ...o.chapters.map(([label, go]) => ({ label, run: go }))], { width: 280, ...o.at }) }] : []), '-',
      { label: 'Export', icon: 'download', more: true, disabled: !c.n, run: () => X.exportMenu(b, pc, p, c, o.at) },
      { label: 'Open in a New Window', icon: 'external', run: () => window.open(location.pathname + link(A, p.id, c.id), '_blank') },
      ...((pc.projects || []).length > 1 ? [{ label: 'Move to a Project', icon: 'folder', more: true, disabled: off, run: () => X.moveMenu(b, pc, p, c, o.at) }] : []), '-',
      { label: c.archived ? 'Put It Back in the List' : 'Archive', icon: 'archive', disabled: off, run: async () => { if (await X.archiveChat(pc, p, c) && o.open && !c.archived) A.go(link(A, p.id, 'new')); } },
      { label: 'Delete', icon: 'trash', danger: true, disabled: off, run: () => X.delChat(pc, p, c, o.open) },
    ], { width: 260, label: chatTitle(c), ...o.at });
  };

  // ---------- a new project: empty, a folder, from GitHub, from the team, or one of the ideas ----------
  const made = async (p, next) => { store.set('aq3-cn-open', { ...store.get('aq3-cn-open', {}), [p.id]: 1 }); await C.refresh(); if (next) { const c = p.chats?.[0]; if (c) NEXT[c.id] = next; A.go(link(A, p.id, c?.id || 'new')); } else A.go(link(A, p.id, 'new')); };
  X.openFolder = async pc => { const x = await A.act(null, () => api(pc, '/project/open', {})); if (x && !x.cancelled) await made(x); };
  X.newProject = (pc, from = 'empty') => {
    if (!pc) return X.addComputer();
    if (!pc.on) return A.toast(`${pcName(pc)} is off. Turn it on to make a project there.`, 'neg');
    let on = from, place = '', auto = '', t = 0; const TABS = [['empty', 'Empty'], ['folder', 'Folder'], ['github', 'GitHub'], ['team', 'Team'], ['template', 'Template']];
    win({ title: 'New project', width: 520, body: col(field('Start with', seg('from', TABS, on, 'Start with')) + '<div data-b></div>'), acts: cancel + btn('Make the Project', { kind: 'dark', attrs: 'data-go' }),
      wire(box, end, v) {
        const b = box.querySelector('[data-b]'), go = box.querySelector('[data-go]'), where = () => { const p = b.querySelector('[data-where]'); if (p) p.textContent = `Code makes the folder ${place || auto || '…'}`; };
        const look = async name => { try { auto = (await api(pc, '/project/place?name=' + encodeURIComponent(name || 'Project'))).path; where(); } catch (e) { /* the folder is made in the usual place */ } };
        const err = (box2, e) => { box2.innerHTML = `<p class="note" data-tone="cau">${esc(e.message)}</p>`; };
        const draw = async () => {
          box.querySelectorAll('[data-seg="from"] button').forEach(x => x.setAttribute('aria-selected', String(x.dataset.v === on)));
          go.hidden = on !== 'empty'; b.innerHTML = '';
          if (on === 'empty') { b.innerHTML = col(field('Name', inp('name', { ph: 'lunch-poll', max: 80, focus: true })) + `<div class="field"><span>Where</span><span class="input cn-sel" aria-disabled="true">${icon('laptop')}<span>${esc(pcName(pc))}</span></span><small class="cn-h" data-where></small></div>`); look(''); b.querySelector('input').focus(); b.querySelector('input').oninput = e => { clearTimeout(t); t = setTimeout(() => look(e.target.value.trim()), 250); }; }
          if (on === 'folder') b.innerHTML = pc.here ? `<div class="cn-list"><div class="cn-r"><span class="cn-tile">${icon('folder')}</span>${two('Open a folder', 'It stays where it is, and Code works inside it')}${sm('Choose', { attrs: 'data-folder' })}</div></div>` : `<div class="cn-list">${skLines(3)}</div>`;
          if (on === 'folder' && !pc.here) { try { await folders(''); } catch (e) { err(b, e); } }
          if (on === 'github') {
            b.innerHTML = col(`<label class="search">${icon('search')}<input type="search" placeholder="Search your repositories" aria-label="Search your repositories"></label><div class="cn-list cn-scroll" data-l>${skLines(4)}</div>` + field('Or paste a link', `<div class="cn-inv">${inp('repo', { ph: 'https://github.com/…' })}${btn('Get It', { attrs: 'data-clone' })}</div>`));
            const l = b.querySelector('[data-l]'), q = b.querySelector('[type=search]');
            try { const { repos } = await api(pc, '/github/repos'); if (on !== 'github' || !l.isConnected) return;
              const list = () => { const k = q.value.trim().toLowerCase(), hit = repos.filter(r => r.nameWithOwner.toLowerCase().includes(k)).slice(0, 60); l.innerHTML = hit.map(r => `<div class="cn-r"><span class="cn-tile">${icon('folder')}</span>${two(esc(r.nameWithOwner), `${r.isPrivate ? 'Private' : 'Public'}, changed ${esc(String(when(r.updatedAt)).replace(/^Yesterday/, 'yesterday'))}`)}${sm('Get It', { attrs: `data-clone="${esc(r.nameWithOwner)}"` })}</div>`).join('') || empty('No repository has that name', 'Paste its link below', 'search'); };
              q.oninput = list; list();
            } catch (e) { if (l.isConnected) l.innerHTML = empty('Your repositories did not load', esc(e.message), 'warn', 'cau'); }
          }
          if (on === 'team') {
            b.innerHTML = `<div class="cn-list cn-scroll">${skLines(3)}</div>`;
            try { const x = await api(pc, '/team/folders'), l = x.folders || x || []; if (on !== 'team') return; b.innerHTML = `<div class="cn-list cn-scroll">${l.map(f => `<div class="cn-r"><span class="cn-tile">${icon('users')}</span>${two(esc(f.name), esc(`Shared by ${f.ownerName || 'your team'}`))}${f.here || f.joined ? '<span class="cn-v">Already here</span>' : sm('Get It', { attrs: `data-join="${esc(f.id)}"` })}</div>`).join('') || empty('Nothing is shared with you', 'A project somebody shares with you shows here', 'users')}</div>`; }
            catch (e) { err(b, e); }
          }
          if (on === 'template') b.innerHTML = `<div class="cn-list cn-scroll">${KINDS.flatMap(k => k.ideas.map(([n, text], i) => `<div class="cn-r"><span class="cn-tile">${icon(k.ic)}</span>${two(esc(n), esc(k.name))}${sm('Use It', { attrs: `data-idea="${k.id}:${i}"` })}</div>`)).join('')}</div>`;
        };
        // in a browser the folders of that computer are listed here (its own folder window would open on the computer itself)
        const folders = async at => {
          const x = await api(pc, '/folders' + (at ? '?path=' + encodeURIComponent(at) : '')), sep = x.path.includes('\\') ? '\\' : '/';
          b.innerHTML = `<div class="cn-list cn-scroll"><div class="cn-r">${x.parent ? `<button class="icbtn" type="button" data-in="${esc(x.parent)}" aria-label="Back">${icon('back')}</button>` : `<span class="cn-tile">${icon('laptop')}</span>`}${two(esc(x.path.split(/[\\/]/).pop()), esc(x.path))}${sm('Open This Folder', { attrs: `data-open="${esc(x.path)}"` })}</div>${x.dirs.map(d => `<button type="button" class="cn-r" data-in="${esc(x.path + sep + d)}"><span class="cn-tile">${icon('folder')}</span>${two(esc(d))}${icon('right', 'chev')}</button>`).join('')}</div>`;
        };
        box.addEventListener('click', async e => {
          const s = e.target.closest('[data-seg="from"] button'); if (s) { on = s.dataset.v; draw(); return; }
          if (e.target.closest('[data-go]')) { const name = v('name').trim(); if (!name) { b.querySelector('input').focus(); return; } const x = await A.act(go, () => api(pc, '/project', { name })); if (x) { end(); await made(x); } return; }
          if (e.target.closest('[data-folder]')) { const x = await A.act(e.target.closest('button'), () => api(pc, '/project/open', {})); if (x && !x.cancelled) { end(); await made(x); } return; }
          const into = e.target.closest('[data-in]'); if (into) { folders(into.dataset.in).catch(er => A.toast(er.message, 'neg')); return; }
          const op = e.target.closest('[data-open]'); if (op) { const x = await A.act(op, () => api(pc, '/project/open', { path: op.dataset.open })); if (x) { end(); await made(x); } return; }
          const cl = e.target.closest('[data-clone]'); if (cl) { const repo = cl.dataset.clone || v('repo').trim(); if (!repo) return; const x = await A.act(cl, () => api(pc, '/github/clone', { repo })); if (x) { end(); await made(x.project || x); } return; }
          const j = e.target.closest('[data-join]'); if (j) { const x = await A.act(j, () => api(pc, '/team/join', { id: j.dataset.join })); if (x) { end(); await made(x.project || x); } return; }
          const id = e.target.closest('[data-idea]'); if (id) { const [k, i] = id.dataset.idea.split(':'), kind = KINDS.find(x => x.id === k), idea = kind.ideas[+i], x = await A.act(id, () => api(pc, '/project', { name: idea[0] })); if (x) { end(); await made(x, { text: idea[1], kind: k }); } }
        });
        draw();
      } });
  };
  X.addComputer = () => win({ title: 'Add a computer', body: `<div class="cn-list"><div class="cn-r"><span class="cn-tile">${icon('download')}</span>${two('Install aqeelOS on it', 'For Windows or Mac')}</div><div class="cn-r"><span class="cn-tile">${icon('users')}</span>${two('Sign in with this account', 'Not with a new one')}</div><div class="cn-r"><span class="cn-tile">${icon('laptop')}</span>${two('It then shows here', 'You do not have to do anything')}</div></div><div class="cn-dls">${downloads()}</div>`, acts: btn('Close', { kind: 'ghost', attrs: 'data-no' }), wire: box => wireDownloads(A, box) });
  X.pcMenu = b => listMenu(b, [...C.computers.map(x => ({ label: pcName(x), sub: x.on ? `On, ${plural((x.projects || []).filter(p => !p.archived).length, 'project')}` : x.off ? 'Not open to other devices' : x.last ? 'Off since ' + String(when(x.last)).replace(/^Yesterday/, 'yesterday') : 'Off', icon: 'laptop', on: x.id === C.pc?.id, run: () => X.choosePc(x) })), ...(C.computers.length ? ['-'] : []),
    ...(!window.aqDesktop && !A.phone() ? [{ label: 'Open the aqeelOS App', icon: 'external', run: () => { location.href = openApp; } }] : []),
    { label: 'Add a Computer', icon: 'plus', run: X.addComputer }], { width: 280, label: 'Which computer' });
  X.choosePc = x => { if (x.id === C.pc?.id) return; C.choose(x.id); A.go(A.href('code', 'build')); };
  X.isMac = isMac;
  return X;
}
