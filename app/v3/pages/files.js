// Files (boards "Apps9 aqeelOS Agents Files Browse" and "Files Preview", 21 Dec 2026): one agent's folders on the AI
// box. Places (its workspace, memory and skills, then the box's shared folders), the path, Grid or List, find in this
// folder, sort, hidden files, a menu per file, drop to upload; #/agents/files/view/<path> previews a file (pictures,
// video, audio, PDF, Markdown, code) with Prev, Next, Download and Delete.
// 23 Dec 2026, board "Agents": what finds a file (search, agent, sort, List or Grid) is one row under the heading, what changes
// the folder is on the folder's own card; on a phone that is the three dots of the top bar, and Upload stands beside the search.
// Data (old front end files.js): /hapi/files?path=, /hapi/files/read, /hapi/files/download, /hapi/files/stream,
// /hapi/files/mkdir, /hapi/files/upload-stream, DELETE /hapi/files {path, recursive}, /ui/files/search?path&q&hidden (names in
// every folder below this one, 200 at most: the words typed in the search look there too, after a short pause; 25 Dec 2026).
import { icon } from '../icons.js';
import { esc, ago, bytes as size, plural, n0, whenLong } from '../fmt.js';
import { head, btn, icbtn, card, empty, seg, sk, skHead, skLines, toggle, working } from '../ui.js';
import { arr, wirePick } from './lib.js';
import { md } from '../md.js';
import { agentHome, workspace, boxHome, readText, showingBtn, pickedAgent, rememberAgent } from './agents-lib.js';

const FT = {
  image: /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i, video: /\.(mp4|webm|mov|m4v|mkv)$/i, audio: /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i,
  pdf: /\.pdf$/i, md: /\.(md|markdown)$/i, code: /\.(js|mjs|cjs|ts|tsx|jsx|py|sh|bash|json|ya?ml|toml|ini|css|html?|xml|sql|go|rs|rb|php|java|c|h|cpp|env|txt|log|csv|conf|cfg|lock|gitignore|dockerfile)$/i,
  archive: /\.(zip|tar|gz|tgz|bz2|xz|7z|rar)$/i,
};
const kindOf = f => (f.is_directory ? 'folder' : Object.keys(FT).find(k => FT[k].test(f.name)) || 'file');
const KIC = { folder: 'folder', image: 'image', video: 'play', audio: 'play', pdf: 'doc', md: 'note', code: 'terminal', archive: 'archive', file: 'doc' };
const KLABEL = { folder: 'Folder', image: 'Picture', video: 'Video', audio: 'Sound', pdf: 'PDF', md: 'Markdown', code: 'Text', archive: 'Archive', file: 'File' };
const SORTS = [['mtime', 'Changed'], ['name', 'Name'], ['size', 'Size'], ['kind', 'Type']];
const V = { view: localStorage.getItem('aq3-files-view') === 'grid' ? 'grid' : 'list', sort: localStorage.getItem('aq3-files-sort') || 'mtime', hidden: localStorage.getItem('aq3-files-hidden') === '1', q: '', path: {} };
const url = (A, id, p, kind = 'download') => A.qs('/hapi/files/' + kind, { path: p, profile: id });
// a download arrow (icons.js has only the upload one): the same tray, the arrow pointing down
const dlIcon = () => icon('upload').replace(/<path[\s\S]*<\/svg>$/, '<path d="M9 3 L9 12"/><path d="M5.5 8.5 L9 12 L12.5 8.5"/><path d="M3 11.5 L3 15 L15 15 L15 11.5"/></svg>');
const dlBtn = (href, small, iconOnly) => iconOnly ? `<a class="icbtn" href="${esc(href)}" aria-label="Download" title="Download">${dlIcon()}</a>` : `<a class="btn${small ? ' btn-sm' : ''}" href="${esc(href)}">${dlIcon()}<span>Download</span></a>`;
const bytes = b => size(b).replace(',', '.');   // 1.1 MB in every language, like the rest of the page
// "The reports folder in Donna's workspace holds six items."; a place itself is named by its own name
// the headline and the line under it: "6 items in Design" and "In the team's workspace"
export const folderSays = (where, folder, n) => [folder ? `${n ? plural(n, 'item') : 'Nothing'} in ${folder}` : n ? plural(n, 'item') : 'This folder is empty', where ? `In ${where}` : ''];
const holds = n => (n ? plural(n, 'item') : 'Empty');
// what the folders below answered: { list, more, err }; this folder's own hits are in the list above already
export const below = x => ({ list: (x?.results || []).filter(f => f.rel !== '.').map(f => ({ ...f, path: String(f.path).replace(/\\/g, '/'), rel: String(f.rel).replace(/\\/g, '/') })), more: !!x?.more });
const COUNT = new Map();   // folder path -> how many items it holds, for the Size column
const fwhen = s => (s ? new Date(s * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

export async function render(A, r, el) {
  await Promise.all([A.css('agents'), A.css('files')]);
  const admin = A.isAdmin();
  const list = A.agents;
  let id = pickedAgent(A, list, 'files');
  if (r.arg[0] === 'view' && r.arg[1]) return preview(A, r, el, id, r.arg[1]);
  const places = () => admin
    ? [['Workspace', workspace(A, id), 'folder'], ['Memory', agentHome(A, id) + '/memories', 'journal'], ['Skills', agentHome(A, id) + '/skills', 'sparkle'], '-', ['Home', boxHome(A), 'folder'], ['Apps', boxHome(A) + '/apps', 'website'], ['Code projects', boxHome(A) + '/code-projects', 'terminal']]
    : [['My files', boxHome(A), 'folder'], ...list.filter(a => a !== 'default' && ['owner', 'edit'].includes(A.level(a))).map(a => [`${A.agentName(a)}'s workspace`, workspace(A, a), 'folder'])];
  const go = a => { id = a; rememberAgent('files', a); page(); };

  let pg = 0;   // which drawing of the page the search below belongs to
  async function page(keepQ) {
    const my = ++pg; let deep = null, dt = 0;
    const name = A.agentName(id), path = V.path[id] || places()[0][1];
    if (!keepQ) V.q = '';
    const ph = A.phone();
    const bb = A.bar(ph ? icbtn('more', 'Folder actions', { attrs: 'data-main data-fmore aria-haspopup="menu"' }) : btn('Upload', { kind: 'dark', icon: 'upload', attrs: 'data-main data-upload' }));
    bb.onclick = e => {
      if (e.target.closest('[data-upload]')) pick();
      const fm = e.target.closest('[data-fmore]');
      if (fm) A.popover(fm, [{ label: 'Show hidden files', icon: 'eye', note: V.hidden ? 'On' : 'Off', run: hidden }, { label: 'Check Again', icon: 'refresh', run: again }, { label: 'Go to a folder', icon: 'search', run: goto }, { label: 'New folder', icon: 'folder', run: mkdir }]);
    };
    const find = () => `<label class="search">${icon('search')}<input type="search" id="ag-fq" placeholder="Find a file" aria-label="Find a file in this folder and the ones below it" value="${esc(V.q)}" autocomplete="off"></label>`;
    const view = () => seg('fview', [['list', 'List'], ['grid', 'Grid']], V.view, 'Show as');
    const toolsRow = () => (ph
      ? `<div class="ag-tools ag-ft1">${find()}${btn('Upload', { kind: 'dark', icon: 'upload', attrs: 'data-upload' })}</div><div class="ag-tools ag-ft2">${showingBtn(A, id)}<button class="btn ag-show" type="button" data-sortm aria-haspopup="menu"><span><span class="ag-show-k">Sorted by </span>${SORTS.find(x => x[0] === V.sort)?.[1] || 'Changed'}</span>${icon('down', 'chev')}</button></div>`
      : `<div class="ag-tools ag-ftl">${find()}${showingBtn(A, id)}<label class="ag-sort"><span>Sort</span><select class="input" id="ag-sort" aria-label="Sort by">${SORTS.map(([v, l2]) => `<option value="${v}"${V.sort === v ? ' selected' : ''}>${l2}</option>`).join('')}</select></label><span class="grow"></span>${btn('Check Again', { kind: 'ghost', icon: 'refresh', attrs: 'data-refresh' })}${view()}</div>`);
    el.innerHTML = skHead() + `<div class="ag-files"><nav class="card ag-places">${skLines(5)}</nav><div class="stack">${card(null, skLines(6))}</div></div>`;
    let d;
    try { d = await A.h('/files', id, { q: { path } }); }
    catch (e) {
      if (!r.alive()) return;
      d = { path, entries: null, err: e };
    }
    if (!r.alive()) return;
    const cur = String(d.path || path).replace(/\\/g, '/');
    V.path[id] = cur;
    const pl = places(), on = pl.filter(x => x !== '-').reduce((b, x) => (cur === x[1] || cur.startsWith(x[1] + '/')) && (!b || x[1].length > b[1].length) ? x : b, null);
    const root = on ? on[1] : '';
    const crumbs = on ? [[on[0], on[1]], ...cur.slice(root.length).split('/').filter(Boolean).map((s, i, a) => [s, root + '/' + a.slice(0, i + 1).join('/')])] : cur.split('/').filter(Boolean).map((s, i, a) => [s, (cur.startsWith('/') ? '/' : '') + a.slice(0, i + 1).join('/')]);
    const all = arr(d, 'entries');
    const cmps = { name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }), mtime: (a, b) => (b.mtime || 0) - (a.mtime || 0), size: (a, b) => (b.size || 0) - (a.size || 0), kind: (a, b) => kindOf(a).localeCompare(kindOf(b)) || a.name.localeCompare(b.name) };
    const items = () => all.filter(f => (V.hidden || !f.name.startsWith('.')) && (!V.q || f.name.toLowerCase().includes(V.q))).sort((a, b) => (b.is_directory - a.is_directory) || (cmps[V.sort] || cmps.mtime)(a, b));
    const placeLabel = on ? (on[0] === 'Workspace' ? `${name}'s workspace` : on[0] === 'Memory' ? `${name}'s memory` : on[0] === 'Skills' ? `${name}'s skills folder` : on[0] === 'My files' ? 'your own folder' : on[0]) : cur.split('/').pop() ? '' : 'the top of the box';
    const inner = cur === root || !cur.split('/').pop() ? '' : cur.split('/').pop(), here = inner ? `the ${inner} folder${placeLabel ? ` in ${placeLabel}` : ''}` : placeLabel;

    // what a file or folder is, in one line: "1.1 MB, 3 days ago", or how many items a folder holds
    const sizeOf = f => (f.is_directory ? (COUNT.has(f.path) ? holds(COUNT.get(f.path)) : '') : bytes(f.size)), whenOf = f => (f.mtime ? ago(f.mtime) : '');
    const about = f => `<small${f.is_directory ? ` data-cnt="${esc(f.path)}" data-w="${esc(whenOf(f))}"` : ''}>${esc([sizeOf(f) || (f.is_directory ? 'Folder' : ''), whenOf(f)].filter(Boolean).join(', '))}</small>`;
    const nameCell = (f, i) => { const b = `<button class="lnk-btn" type="button" data-open="${i}">${esc(f.name)}</button>`; return `<span class="ag-fname"><span class="ag-fk" data-k="${kindOf(f)}">${icon(KIC[kindOf(f)])}</span>${f.rel ? `<span class="two">${b}<small>${esc(['In ' + f.rel, ph ? sizeOf(f) || whenOf(f) : ''].filter(Boolean).join(', '))}</small></span>` : ph ? `<span class="two">${b}${about(f)}</span>` : b}</span>`; };
    const shown = () => [...items(), ...(deep?.list || [])];   // what the rows count in: this folder, then the folders below
    const moreBtn = (f, i) => icbtn('more', 'More for ' + f.name, { attrs: `data-menu="${i}" aria-haspopup="menu"` });
    const tableHtml = (l, from = 0) => `<div class="tbl-wrap"><table class="tbl ag-ftbl"><thead><tr><th>Name</th><th class="end ag-col-s">Size</th><th class="ag-col-s">Changed</th><th class="end" style="width:48px" aria-label="More"></th></tr></thead><tbody>
      ${l.map((f, k) => [f, k + from]).map(([f, i]) => `<tr data-row="${i}"><td>${nameCell(f, i)}</td><td class="end ag-col-s"${f.is_directory ? ` data-cnt="${esc(f.path)}"` : ''}>${esc(sizeOf(f))}</td><td class="ag-col-s" title="${esc(fwhen(f.mtime))}">${esc(whenOf(f))}</td><td class="end">${moreBtn(f, i)}</td></tr>`).join('')}</tbody></table></div>`;
    const gridHtml = (l, from = 0) => `<div class="ag-fgrid">${l.map((f, k) => [f, k + from]).map(([f, i]) => `<div class="ag-tile" data-row="${i}"><button class="ag-thumb" type="button" data-open="${i}" aria-label="Open ${esc(f.name)}">${kindOf(f) === 'image' && (f.size || 0) < 6e6 ? `<img src="${esc(url(A, id, f.path))}" alt="" loading="lazy">` : `<span class="ag-fk big" data-k="${kindOf(f)}">${icon(KIC[kindOf(f)])}</span>`}</button><div class="ag-tile-t"><span class="two"><span>${esc(f.name)}</span>${f.rel ? `<small>${esc('In ' + f.rel)}</small>` : about(f)}</span>${moreBtn(f, i)}</div></div>`).join('')}</div>`;
    // the folders below: names that hold the typed words, two letters or more, after a pause in the typing
    const deepHtml = () => {
      if (V.q.length < 2 || !deep) return '';
      const l = deep.list, line = t => `<p class="ag-line">${t}</p>`;
      return `<div class="ag-deep-h"><h4>In the folders below</h4>${deep.busy ? working(14) : l.length ? `<span class="cnt num">${n0(l.length)}</span>` : ''}</div>` + (deep.busy ? '' : deep.err ? `<div class="ag-deep-e">${line(esc(deep.err.message || 'The search did not answer'))}${btn('Try Again', { attrs: 'data-deep' })}</div>`
        : !l.length ? line(esc(`Nothing there is called ${V.q}`)) : (V.view === 'grid' ? gridHtml : tableHtml)(l, items().length) + (deep.more ? line('Only the first ones are shown. Type more of the name to see fewer.') : ''));
    };
    const paintDeep = () => { const h = el.querySelector('#ag-deep'); if (h) h.innerHTML = deepHtml(); };
    function look() {
      if (V.q.length < 2 || d.err) { clearTimeout(dt); deep = null; return; }
      if (deep?.q === V.q) return;
      clearTimeout(dt); const q = V.q; deep = { q, list: [], busy: true };
      dt = setTimeout(async () => {
        const x = await A.ui('/files/search', { q: { path: cur, q, hidden: V.hidden ? 1 : 0 } }).then(below, err => ({ list: [], err }));
        if (r.alive() && my === pg && deep?.q === q) { deep = { q, ...x }; paintDeep(); }
      }, 350);
    }
    function draw() {
      look();
      const l = items(), tot = l.reduce((s, f) => s + (f.is_directory ? 0 : f.size || 0), 0);
      const body = d.err ? empty(esc(d.err.status === 403 ? `${name}'s user cannot open this folder` : d.err.status === 404 ? 'This folder does not exist' : `Could not open this folder`), esc(d.err.status === 403 ? 'It belongs to another user on the AI box' : d.err.status === 404 ? 'It may have been moved or deleted' : 'The AI box did not answer. Try again in a minute.'), 'warn', 'cau', `<div class="empty-act">${btn('Try Again', { attrs: 'data-again' })}${on && cur !== on[1] ? btn('Back to ' + esc(on[0]), { kind: 'ghost', attrs: `data-cd="${esc(on[1])}"` }) : ''}</div>`)
        : !l.length ? (V.q.length > 1 ? `<p class="ag-line">${esc(`Nothing in this folder is called ${V.q}`)}</p>` : V.q ? empty(esc(`Nothing in this folder is called ${V.q}`), 'Type one more letter to look in the folders below too', 'search') : empty('This folder is empty', 'Drop files here, or upload them', 'folder', null, `<div class="empty-act">${btn('Upload', { icon: 'upload', attrs: 'data-upload' })}</div>`))
          : V.view === 'grid' ? gridHtml(l) : tableHtml(l);
      const [says, inWhere] = d.err ? [`Could not open ${inner || here}`, inner && placeLabel ? `In ${placeLabel}` : ''] : folderSays(placeLabel, inner, all.filter(f => V.hidden || !f.name.startsWith('.')).length);
      el.innerHTML = head(esc(says), esc(inWhere), admin ? 'Every agent shares Home, Apps and Code projects. Workspace, Memory and Skills are the chosen agent\'s own.' : 'You see your own folder and the workspaces of the agents you can edit.')
        + toolsRow() + `<div class="ag-files"><nav class="card ag-places" aria-label="Places">${pl.map(x => x === '-' ? '<span class="ag-pl-sep">Shared by every agent</span>' : `<button class="ag-pl" type="button" data-cd="${esc(x[1])}"${on === x ? ' aria-current="true"' : ''}>${icon(x[2])}<span>${esc(x[0])}</span></button>`).join('')}</nav>
          <section class="card ag-fmain" id="ag-drop">
            <div class="ag-ftop"><nav class="ag-path" aria-label="Folder path">${crumbs.map(([t, pth], i) => `${i ? '<span class="sl" aria-hidden="true">/</span>' : ''}${i === crumbs.length - 1 ? `<span aria-current="page">${esc(t)}</span>` : `<button class="lnk-btn" type="button" data-cd="${esc(pth)}">${esc(t)}</button>`}`).join('') || '<span>/</span>'}</nav><span class="grow"></span>${ph ? view() : btn('Go to Folder', { icon: 'search', cls: 'btn-sm', attrs: 'data-goto' }) + btn('New Folder', { icon: 'folder', cls: 'btn-sm', attrs: 'data-mkdir' })}</div>
            <div class="ag-fbody">${body}<div id="ag-deep">${deepHtml()}</div></div>
            ${!d.err && (l.length || !ph) ? `<div class="card-foot"><span>${l.length ? `${plural(l.length, 'item')}${tot ? ', ' + esc(bytes(tot)) : ''}` : ''}</span><span class="grow"></span>${ph ? '' : `<span class="ag-hid"><span id="ag-hid-l">Show hidden files</span>${toggle(V.hidden, 'data-hidden aria-labelledby="ag-hid-l"')}</span>`}</div>` : ''}
            <div class="ag-dropzone" aria-hidden="true">${icon('upload')}<b>Drop to upload</b><span>Into ${esc(crumbs.map(x => x[0]).join(' / '))}</span></div>
          </section></div>`;
      wirePick(el, '[data-seg="fview"]', v => { V.view = v; localStorage.setItem('aq3-files-view', v); draw(); });
      const q = el.querySelector('#ag-fq');
      q.oninput = () => { V.q = q.value.trim().toLowerCase(); const p0 = q.selectionStart; draw(); const n = el.querySelector('#ag-fq'); n.focus(); n.setSelectionRange(p0, p0); };
      const so = el.querySelector('#ag-sort'); if (so) so.onchange = () => sortBy(so.value);
      const dz = el.querySelector('#ag-drop'); let depth = 0;
      dz.ondragenter = e => { if (e.dataTransfer?.types?.includes('Files')) { depth++; dz.classList.add('dropping'); } };
      dz.ondragleave = () => { if (--depth <= 0) { depth = 0; dz.classList.remove('dropping'); } };
      dz.ondragover = e => e.preventDefault();
      dz.ondrop = e => { e.preventDefault(); depth = 0; dz.classList.remove('dropping'); if (e.dataTransfer.files.length) upload([...e.dataTransfer.files]); };
      counts(l);
    }
    // the Size column of a folder: how many items it holds (one listing per folder on screen, kept for the visit)
    function counts(l) {
      l.filter(f => f.is_directory && !COUNT.has(f.path)).slice(0, 40).forEach(f => A.h('/files', id, { q: { path: f.path } }).then(x => {
        const n = arr(x, 'entries').filter(e => V.hidden || !e.name.startsWith('.')).length; COUNT.set(f.path, n);
        el.querySelectorAll(`[data-cnt="${CSS.escape(f.path)}"]`).forEach(c => { c.textContent = [holds(n), c.dataset.w].filter(Boolean).join(', '); });
      }).catch(() => {}));
    }
    draw();

    function hidden() { V.hidden = !V.hidden; localStorage.setItem('aq3-files-hidden', V.hidden ? '1' : ''); COUNT.clear(); deep = null; draw(); }
    function again() { COUNT.clear(); page(true); }
    function sortBy(v) { V.sort = v; localStorage.setItem('aq3-files-sort', v); draw(); }
    const cd = p => { V.path[id] = p; V.q = ''; page(true); };
    el.onclick = e => {
      const t = e.target;
      const c = t.closest('[data-cd]'); if (c) return cd(c.dataset.cd);
      if (t.closest('[data-again]')) return page(true);
      if (t.closest('[data-upload]')) return pick();
      if (t.closest('[data-refresh]')) return again();
      if (t.closest('[data-goto]')) return goto();
      if (t.closest('[data-mkdir]')) return mkdir();
      const sm = t.closest('[data-sortm]'); if (sm) return A.popover(sm, SORTS.map(([v, l]) => ({ label: l, on: V.sort === v, run: () => sortBy(v) })), { role: 'listbox', title: 'Sorted by' });
      const shw = t.closest('#ag-show'); if (shw) return A.popover(shw, [{ head: 'Agents' }, ...list.map(a => ({ label: A.agentName(a), av: A.av(a, 20), note: a === 'default' ? 'Main agent' : A.agentTitle(a), on: a === id, run: () => go(a) }))], { role: 'listbox' });
      if (t.closest('[data-hidden]')) return hidden();
      const mn = t.closest('[data-menu]'); if (mn) return menu(mn, shown()[+mn.dataset.menu]);
      if (t.closest('[data-deep]')) { deep = null; look(); return paintDeep(); }
      const o = t.closest('[data-open]') || (!t.closest('button, a, input, select') && t.closest('[data-row]'));
      if (o) open(shown()[+(o.dataset.open ?? o.dataset.row)]);
    };
    const open = f => { if (!f) return; if (f.is_directory) cd(f.path); else A.go(A.href('agents', 'files', 'view', f.path)); };
    function menu(b, f) {
      A.popover(b, [
        { label: 'Open', icon: f.is_directory ? 'folder' : 'eye', run: () => open(f) },
        ...(f.is_directory ? [] : [{ label: 'Download', av: dlIcon(), href: url(A, id, f.path) }]),
        ...(f.rel ? [{ label: 'Open Its Folder', icon: 'folder', run: () => cd(f.path.slice(0, f.path.lastIndexOf('/')) || '/') }] : []),
        { label: 'Copy path', icon: 'copy', run: () => { navigator.clipboard?.writeText(f.path); A.toast('Path copied'); } },
        { label: `Ask ${A.agentName(id)} about it`, icon: 'chat', run: () => { localStorage.setItem(`draft:${id}:new`, JSON.stringify(`Look at ${f.path} and tell me what is in it.`)); A.go(A.href('chat', id)); } },
        '-', { label: 'Delete', icon: 'trash', danger: true, run: () => remove(f) },
      ]);
    }
    async function remove(f) {
      if (!await A.confirm({ title: `Delete ${f.name}?`, body: f.is_directory ? 'The folder and everything in it are deleted from the AI box. This cannot be undone.' : 'It is deleted from the AI box. This cannot be undone.' })) return;
      if (await A.act(null, () => A.h('/files', id, { method: 'DELETE', body: { path: f.path, recursive: !!f.is_directory } }), `${f.name} deleted`) !== undefined) page(true);
    }
    async function goto() {
      const v = await A.prompt({ title: 'Go to a folder', label: 'Folder path, like ~/apps or /tmp', value: cur.replace(boxHome(A), '~'), yes: 'Go' });
      if (!v) return;
      let p = v.trim(); if (p === '~' || p.startsWith('~/')) p = boxHome(A) + p.slice(1); else if (!/^([a-zA-Z]:)?\//.test(p)) p = cur + '/' + p;
      cd(p.replace(/\/+$/, '') || '/');
    }
    async function mkdir() {
      const v = await A.prompt({ title: 'New folder', label: `Name, in ${crumbs.map(x => x[0]).join(' / ')}`, yes: 'Make Folder' });
      if (!v) return;
      if (/[\\/]/.test(v)) { A.toast('A folder name cannot have a slash', 'neg'); return; }
      if (await A.act(null, () => A.h('/files/mkdir', id, { body: { path: cur + '/' + v.trim() } }), 'Folder made') !== undefined) page(true);
    }
    function pick() { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.onchange = () => i.files.length && upload([...i.files]); i.click(); }
    async function upload(files) {
      const have = new Set(all.map(f => f.name)), clash = files.filter(f => have.has(f.name));
      if (clash.length && !await A.confirm({ title: clash.length === 1 ? `Replace ${clash[0].name}?` : `Replace ${clash.length} files?`, body: 'A file with that name is already in this folder. The old one is replaced.', yes: 'Replace', no: 'Cancel' })) return;
      const fb = el.querySelector('.ag-fbody');
      const bar = document.createElement('div'); bar.className = 'ag-up'; fb.prepend(bar);
      let ok = 0;
      for (const [i, f] of files.entries()) {
        bar.innerHTML = `<span class="two"><span>${esc(`Uploading ${f.name}`)}</span><small>${i + 1} of ${files.length}, ${esc(bytes(f.size))}</small></span><span class="ag-up-bar"><i style="width:${Math.round(i / files.length * 100)}%"></i></span>`;
        const fd = new FormData(); fd.append('path', cur + '/' + f.name); fd.append('overwrite', have.has(f.name) ? 'true' : 'false'); fd.append('file', f, f.name);
        try { await A.h('/files/upload-stream', id, { body: fd }); ok++; } catch (e) { A.toast(`${f.name}: ${e.message}`, 'neg'); }
      }
      if (ok) A.toast(ok === 1 ? `${files[0].name} uploaded` : `${n0(ok)} files uploaded`);
      page(true);
    }
  }
  page();
}

// ---------------------------------------------------------------- the preview
async function preview(A, r, el, id, path) {
  const fname = path.split('/').pop(), dir = path.slice(0, -fname.length - 1), ph = A.phone();
  A.crumb(fname);
  // one way back: Back to the Folder in the bar on a computer, the frame's back arrow on a phone (no second close)
  A.bar(A.phone() ? '' : btn('Back to the Folder', { kind: 'ghost', icon: 'left', href: A.href('agents', 'files'), attrs: 'data-main' }));
  el.innerHTML = `<section class="card ag-pv">${skLines(3)}<div class="ag-stage">${sk(60, 200)}</div></section>`;
  const d = await A.h('/files', id, { q: { path: dir } }).catch(() => null);
  if (!r.alive()) return;
  const files = arr(d, 'entries').filter(f => !f.is_directory && (V.hidden || !f.name.startsWith('.'))).sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  const i = files.findIndex(f => f.path.replace(/\\/g, '/') === path || f.name === fname), f = files[i] || { name: fname, path };
  const k = kindOf(f), to = n => files[n] && A.href('agents', 'files', 'view', files[n].path);
  const meta = [f.size != null && bytes(f.size), f.mtime && `changed ${whenLong(f.mtime).replace(/^./, c => c.toLowerCase())}`].filter(Boolean).join(', ');
  el.innerHTML = `<section class="card ag-pv"><div class="ag-pv-head"><span class="ag-fk" data-k="${k}">${icon(KIC[k])}</span><span class="two"><span>${esc(f.name)}</span><small>${esc(meta || KLABEL[k])}${i >= 0 ? `, file ${i + 1} of ${files.length}` : ''}</small></span>${ph ? '' : '<span class="grow"></span>'}
      <span class="ag-pv-acts">${files.length > 1 ? (ph ? `${to(i - 1) ? `<a class="icbtn" href="${to(i - 1)}" aria-label="Previous file" title="Previous file">${icon('left')}</a>` : `<button class="icbtn" type="button" disabled aria-label="Previous file">${icon('left')}</button>`}${to(i + 1) ? `<a class="icbtn" href="${to(i + 1)}" aria-label="Next file" title="Next file">${icon('right')}</a>` : `<button class="icbtn" type="button" disabled aria-label="Next file">${icon('right')}</button>`}`
        : (to(i - 1) ? `<a class="btn btn-sm" href="${to(i - 1)}" data-prev>${icon('left')}<span>Prev</span></a>` : `<button class="btn btn-sm" type="button" disabled>${icon('left')}<span>Prev</span></button>`) + (to(i + 1) ? `<a class="btn btn-sm" href="${to(i + 1)}" data-next><span>Next</span>${icon('right')}</a>` : `<button class="btn btn-sm" type="button" disabled><span>Next</span>${icon('right')}</button>`)) : ''}
      ${ph ? '<span class="grow"></span>' : ''}${dlBtn(url(A, id, f.path), true, ph)}${icbtn('trash', 'Delete ' + f.name, { attrs: 'data-del' })}</span></div>
    <div class="ag-stage" data-k="${k}">${sk(60, 200)}</div></section>`;
  const stage = el.querySelector('.ag-stage');
  const cant = why => `<div class="empty"><span class="icbox">${icon(KIC[k])}</span><b>${esc(`This file cannot be shown here`)}</b><small>${esc(why)}</small><div class="empty-act">${dlBtn(url(A, id, f.path))}</div></div>`;
  try {
    if (k === 'image') stage.innerHTML = `<img class="ag-pv-img" src="${esc(url(A, id, f.path))}" alt="${esc(f.name)}">`;
    else if (k === 'video') stage.innerHTML = `<video class="ag-pv-media" src="${esc(url(A, id, f.path, 'stream'))}" controls playsinline></video>`;
    else if (k === 'audio') stage.innerHTML = `<div class="ag-pv-audio"><span class="ag-fk big" data-k="audio">${icon('play')}</span><b>${esc(f.name)}</b><audio src="${esc(url(A, id, f.path, 'stream'))}" controls></audio></div>`;
    else if (k === 'pdf') { const res = await A.api(url(A, id, f.path), { raw: true }); const b = await res.blob(); if (!r.alive()) return; const u = URL.createObjectURL(new Blob([b], { type: 'application/pdf' })); stage.innerHTML = `<iframe class="ag-pv-pdf" src="${u}" title="${esc(f.name)}"></iframe>`; }
    else if (k === 'md' || k === 'code' || (f.size || 0) < 512e3) {
      const t = await readText(A, id, f.path); if (!r.alive()) return;
      if (k !== 'md' && k !== 'code' && /\uFFFD/.test(t.slice(0, 2000))) stage.innerHTML = cant('It is not text, and this browser cannot open its kind of file');
      else stage.dataset.k = k === 'md' ? 'md' : 'code', stage.innerHTML = k === 'md' ? `<article class="md ag-pv-doc">${md(t)}</article>` : `<pre class="ag-pv-code">${esc(t.length > 400000 ? t.slice(0, 400000) + '\n' : t)}</pre>`;
    } else stage.innerHTML = cant(`It is ${bytes(f.size)}, too big to show. Download it to open it.`);
  } catch (e) { if (r.alive()) stage.innerHTML = cant(e.message || 'The AI box did not answer'); }
  const keys = e => { if (e.target.closest('input, textarea')) return; if (e.key === 'ArrowLeft' && to(i - 1)) A.go(to(i - 1)); if (e.key === 'ArrowRight' && to(i + 1)) A.go(to(i + 1)); };
  addEventListener('keydown', keys);
  el.querySelector('[data-del]').onclick = async () => {
    if (!await A.confirm({ title: `Delete ${f.name}?`, body: 'It is deleted from the AI box. This cannot be undone.' })) return;
    if (await A.act(null, () => A.h('/files', id, { method: 'DELETE', body: { path: f.path, recursive: false } }), `${f.name} deleted`) !== undefined) A.go(to(i + 1) || to(i - 1) || A.href('agents', 'files'));
  };
  return () => removeEventListener('keydown', keys);
}
