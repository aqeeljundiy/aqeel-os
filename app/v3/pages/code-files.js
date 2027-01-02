// The Files tab (board "Files"): the folders of the project and an editor for its text files. Writing, selecting and undoing are
// the browser's own: the coloured text lies under an ordinary text field. What you wrote and did not save is kept on this device
// (also when you open another file, close the panel or load the page again) and the list says so.
import { keyNames, esc, plural } from '../fmt.js';
import { icon } from '../icons.js';
import { btn, preMark } from '../ui.js';
import { listMenu, copy } from './chat-ui.js';
import { C, store, isMac, scopeKey, blocked, draftCopies, editedPaths } from './code-api.js';
import { ib, mid, sm } from './code-ui.js';
import { paint, checkedRevision } from './code-text.js';

const PIC = /\.(png|jpe?g|gif|webp|avif|ico|bmp)$/i, base = p => p.split('/').pop(), HERE = 'Only on the computer itself';
export function editorDrafts(scope) {
  const copies = new Map(), of = path => {
    if (!copies.has(path)) copies.set(path, draftCopies(scope, path));
    return copies.get(path);
  };
  return {
    read: path => of(path).read(), write: (path, draft) => of(path).write(draft),
    others: path => of(path).others(), select: (path, k) => of(path).select(k),
    paths: () => editedPaths(scope),
  };
}

// A textarea uses LF offsets even when the file doesn't. Keep original breaks
// outside the edit, and use the neighbouring break for new lines.
export function fileText(before, value) {
  if (!before.includes('\r')) return value;
  const ends = before.match(/\r\n?|\n/g), normalized = before.replace(/\r\n?/g, '\n');
  let head = 0, tail = 0, i = 0;
  while (head < normalized.length && normalized[head] === value[head]) head++;
  while (tail < Math.min(normalized.length, value.length) - head && normalized.at(-1 - tail) === value.at(-1 - tail)) tail++;
  const start = normalized.slice(0, head).split('\n').length - 1;
  const end = ends.length - (tail ? normalized.slice(-tail).split('\n').length - 1 : 0);
  let suffix = end;
  return value.replace(/\n/g, (_, at) => at >= value.length - tail ? ends[suffix++] : i < end ? ends[i++] : ends[start] || ends.at(-1));
}
export function findText(text, query) {
  if (!query) return [];
  const re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  return Array.from(text.matchAll(re), m => m.index);
}

export function filesTab(ctx, tools, body) {
  const A = ctx.A, id = ctx.p.id; let files = null, edited = new Map(), at = '', text = '', was = '', tree = true, gone = false, find = null, q = null, state = '', told = false, picU = '', over = false;
  const owner = A.me, scope = () => scopeKey(owner, ctx.pc, id, ctx.c?.id);
  let drafts = editorDrafts(scope()), warned = false, generation = 0;
  const active = () => !gone && owner && A.me === owner && (!A.session || A.session.current(owner.id)) && !blocked(ctx.pc);
  const draftOf = (_, p) => active() ? drafts.read(p) : null;
  const keep = (_, p, d) => {
    if (!active()) return false;
    const ok = drafts.write(p, d);
    if (!ok && !warned) A.toast('Could not keep this edit on this device. Copy the text before leaving.', 'neg');
    warned = !ok; return ok;
  };
  let dirtyFiles; const open = new Set(store.get('aq3-cn-tree:' + id, [])), dirty = p => dirtyFiles?.has(p);
  body.innerHTML = '<div class="cn-ed"><div class="cn-tree"></div><div class="cn-edm"></div></div>';
  const list = body.querySelector('.cn-tree'), main = body.querySelector('.cn-edm'), ed = body.firstChild; const ta = () => main.querySelector('textarea.cn-in');

  // ---------- the bar ----------
  function bar() {
    const p = ctx.phone, here = ctx.pc.here, said = state || (at && ta() ? (text !== was ? 'Not saved' : 'Saved') : '');
    const h = `${ib('list', tree ? 'Hide the file list' : 'Show the file list', '', 'data-f="list"')}<span class="cn-fname">${esc(at ? base(at) : 'Files')}</span>${said ? `<span class="cn-dim">${esc(said)}</span>` : ''}<span class="grow"></span>${at && text !== was && ta() ? sm('Save', { attrs: 'data-f="save" title="' + keyNames('Ctrl S') + '"' }) : ''}${ib('search', 'Search in every file', q !== null ? 'cn-on' : '', 'data-f="search"')}${ib('plus', 'New file', '', 'data-f="new"')}${p || !at || !here ? '' : sm('Open in VS Code', { attrs: 'data-f="vs"' })}${at ? ib('more', 'More', '', 'data-f="more" aria-haspopup="menu" aria-expanded="false"') : ''}`;
    if (tools.dataset.h !== h) { tools.dataset.h = h; tools.innerHTML = h; }
    ed.classList.toggle('cn-notree', !tree); ed.classList.toggle('cn-onlytree', p && tree);
  }

  // ---------- the folders ----------
  const nest = l => { const root = { d: Object.create(null), f: [] }; for (const f of l) { let n = root; for (const x of f.split('/').slice(0, -1)) n = n.d[x] ??= { d: Object.create(null), f: [] }; n.f.push(f); } return root; }, abc = (a, b) => a.localeCompare(b);
  function rows(n, pre, depth) {
    const row = (p, name, dir) => `<div class="cn-tf${p === at && !dir ? ' on' : ''}" role="treeitem" tabindex="-1" data-p="${esc(p)}"${dir ? ` aria-expanded="${open.has(p)}"` : ` aria-selected="${p === at}"`} aria-level="${depth + 1}" style="--d:${depth}">${icon(dir ? 'folder' : PIC.test(p) ? 'image' : 'doc')}<span>${esc(name)}</span>${dir ? '' : dirty(p) ? '<small>Not saved</small>' : edited.has(p) ? `<small>${edited.get(p)}</small>` : ''}${dir ? '' : ib('more', 'More for ' + name, 'cn-ib', 'data-m tabindex="-1"')}</div>`;
    return Object.keys(n.d).sort(abc).map(k => row(pre + k, k, true) + (open.has(pre + k) ? rows(n.d[k], pre + k + '/', depth + 1) : '')).join('') + [...n.f].sort(abc).map(f => row(f, base(f))).join('');
  }
  function drawTree(focus) {
    if (q !== null) return; list.setAttribute('role', 'tree'); list.setAttribute('aria-label', 'Files of ' + ctx.p.name);
    const editedHere = dirtyFiles = new Set(drafts.paths()), all = files && [...new Set([...files, ...editedHere])], h = !files ? `<div class="cn-mid">${preMark(24)}</div>` : all.length ? rows(nest(all), '', 0) : '<p class="cn-nop">No files yet</p>', top = list.scrollTop;
    if (list.dataset.h !== h) { list.dataset.h = h; list.innerHTML = h; list.scrollTop = top; }
    const on = [...list.querySelectorAll('.cn-tf')].find(x => x.dataset.p === (focus || at)) || list.querySelector('.cn-tf'); if (on) { on.tabIndex = 0; if (focus) on.focus({ preventScroll: true }); if (focus || at) on.scrollIntoView({ block: 'nearest' }); }
  }
  const fold = p => { open.has(p) ? open.delete(p) : open.add(p); store.set('aq3-cn-tree:' + id, [...open].slice(-200)); drawTree(p); };
  const load = async () => {
    try { const wk = ctx.work(); wk.catch(() => {}); const f = await ctx.api('/files?projectId=' + id); if (gone) return; files = (f.files || []).map(x => x.path || x); drawTree(); const w = await wk.catch(() => []); if (gone) return; edited = new Map(w.map(x => [x.path, x.before == null ? 'New' : 'Edited'])); drawTree(); if (!at && !ctx.phone && q === null) { const first = drafts.paths()[0] || [...edited.keys()].find(x => files.includes(x)) || files.find(x => /^(index\.html|readme\.md)$/i.test(x)) || files.find(x => !x.includes('/')); if (first) openFile(first, { quiet: true }); else paintMain(); } } catch (e) { if (!files && !gone) list.innerHTML = `<p class="cn-nop">${esc(e.message)}</p>`; }
  };

  // ---------- one file ----------
  async function openFile(p, o = {}) {
    let line = 0; const m = /^(.*?):(\d+)(?::\d+)?$/.exec(p); if (m && !files?.includes(p)) { p = m[1]; line = +m[2]; } p = p.replace(/\\/g, '/').replace(/^\.\//, '');
    if (files && !files.includes(p) && o.text === undefined && !dirty(p)) { const l = files.filter(f => f.endsWith('/' + p) || p.endsWith('/' + f)); if (l.length) p = l[0]; }
    if (p === at && ta()) { if (line) goLine(line); return; }
    at = p; state = ''; over = false; find = null; for (let i = 1, s = p.split('/'); i < s.length; i++) open.add(s.slice(0, i).join('/')); if (ctx.phone && !o.quiet) tree = false; if (q !== null && !o.search) q = null; drawTree(); bar();
    if (PIC.test(p)) return picture(p);
    main.innerHTML = `<div class="cn-mid">${preMark(40)}</div>`;
    const gen = ++generation; let t; try { t = (await ctx.api('/file?' + new URLSearchParams({ projectId: id, path: p }))).content; } catch (e) { t = null; if (!active() || generation !== gen || at !== p) return; if (o.text === undefined && !dirty(p)) { main.innerHTML = mid('doc', files?.includes(p) ? 'This file does not open here' : `${base(p)} is not in the project any more`, files?.includes(p) ? e.message : '', ctx.pc.here && files?.includes(p) ? btn('Open in VS Code', { attrs: 'data-f="vs"' }) : ''); return bar(); } }
    if (!active() || generation !== gen || at !== p) return; const d = draftOf(id, p); was = t ?? ''; text = d ? d.text : t ?? o.text ?? ''; if (d && (d.was !== t || d.over)) over = true; if (t === null && !d) keep(id, p, { text, was: null }); if (t === null) was = null;
    paintMain(); if (line) goLine(line); else if (!ctx.phone && !o.quiet) ta()?.focus({ preventScroll: true });
  }
  async function picture(p) {
    main.innerHTML = `<div class="cn-mid">${preMark(40)}</div>`; text = was = '';
    try { const u = await C.blob(ctx.pc, '/raw?' + new URLSearchParams({ projectId: id, path: p })); if (picU) URL.revokeObjectURL(picU); picU = u; if (at === p && !gone) main.innerHTML = `<div class="cn-picv"><img src="${esc(u)}" alt="${esc(base(p))}"></div>`; } catch (e) { if (at === p) main.innerHTML = mid('image', 'This picture did not open', e.message, '', 'neg'); } bar();
  }
  function paintMain() {
    if (!at) { main.innerHTML = files && !files.length ? mid('doc', 'No files yet', 'Tell Code what to make, or start a file yourself', btn('New File', { attrs: 'data-f="new"' })) : mid('doc', 'Pick a file', 'Press one in the list to read or change it'); return bar(); }
    main.innerHTML = `<div class="cn-copies" hidden></div>${over ? `<div class="cn-over"><span>${was === null ? 'Could not find the file. Your draft is still here.' : 'This file changed on the computer while you were writing'}</span>${sm('Use the New One', { attrs: 'data-f="take"' })}${sm('Keep Mine', { kind: 'ghost', attrs: 'data-f="mine"' })}</div>` : ''}<div class="cn-find" hidden></div><div class="cn-code cn-edit"><pre class="cn-gut" aria-hidden="true"></pre><div class="cn-ink"><pre aria-hidden="true"></pre><textarea class="cn-in" aria-label="${esc(at)}" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"></textarea></div></div>`;
    ta().value = text; ink(); bar(); alternatives();
  }
  function alternatives() {
    const el = main.querySelector('.cn-copies'); if (!active() || !el) return;
    const options = drafts.others(at); el.hidden = !options.length;
    el.innerHTML = options.length ? sm(options.some(x => x.old) ? 'Draft from before update' : 'Other drafts (' + options.length + ')', { kind: 'ghost' }) : '';
    if (options.length) el.firstChild.onclick = () => listMenu(el.firstChild, options.map(x => ({
      label: x.old ? 'Before update' : 'Other draft', sub: x.value.text.slice(0, 80), run() {
        if (!active() || warned || state === 'Saving' || !drafts.select(at, x.key)) return A.toast('Could not open this draft.', 'neg');
        const p = at; at = ''; openFile(p);
      },
    })), { label: 'Other drafts' });
  }
  function storage(e) {
    if (e.key?.startsWith('aq3-keep:code-editor:') && active()) { alternatives(); drawTree(); }
  }
  let frame = 0; function ink() { cancelAnimationFrame(frame); const go = () => { const t = ta(); if (!t) return; const n = t.value.split('\n').length, g = main.querySelector('.cn-gut'); if (+g.dataset.n !== n) { g.dataset.n = n; g.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n') + '\n'; } main.querySelector('.cn-ink > pre').innerHTML = paint(t.value, at) + '\n'; }; if (main.querySelector('.cn-ink > pre').firstChild) frame = requestAnimationFrame(go); else go(); }
  // Keep the latest keystroke even if the browser quits before pagehide. Never write a draft back after sign-out.
  function wrote() {
    const t = ta(); if (!t) return; unmark(); const before = text !== was; text = fileText(text, t.value); ink();
    keep(id, at, text === was ? null : { text, was, over });
    if (before !== (text !== was) || state) { state = ''; bar(); drawTree(); }
  }
  async function save() {
    if (!at || !ta() || text === was || state === 'Saving') return;
    if (over) return A.toast('Choose which edit to keep first.', 'neg');
    const p = at, t = text, gen = generation, base = was;
    state = 'Saving'; bar();
    try {
      const expected = await checkedRevision(ctx, p);
      if (!active() || gen !== generation) return;
      const hash = base === null ? null : [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base)))].map(x => x.toString(16).padStart(2, '0')).join('');
      if (!active() || gen !== generation) return;
      if (hash !== expected) { state = ''; at = ''; await openFile(p); return A.toast('This file changed. Review it before saving.', 'neg'); }
      await ctx.api('/file', { projectId: id, path: p, content: t, expected });
      if (!active() || gen !== generation) return;
      was = t; over = false; keep(id, p, text !== t ? { text, was: t } : null);
      if (!files?.includes(p)) files?.push(p); if (!edited.has(p)) edited.set(p, 'Edited'); ctx.changed();
    } catch (e) { if (active()) A.toast(e.message, 'neg'); }
    if (active() && generation === gen) { state = ''; bar(); drawTree(); }
  }
  // write into the field so that undo still knows the step before
  const put = s => { const t = ta(); t.focus(); if (!document.execCommand('insertText', false, s)) { t.setRangeText(s, t.selectionStart, t.selectionEnd, 'end'); wrote(); } };
  const seen = line => { const c = main.querySelector('.cn-edit'), lh = parseFloat(getComputedStyle(c).lineHeight); c.scrollTop = Math.max(0, (line - 6) * lh); };
  // what was found, marked: a field without the focus does not show its selection
  function mark(v, i, n) {
    const l = v.slice(0, i).split('\n'), wide = x => x.replace(/\t/g, '  ').length, box = main.querySelector('.cn-ink'), c = main.querySelector('.cn-edit'); let m = box.querySelector('.cn-hitm'); if (!m) box.append(m = Object.assign(document.createElement('i'), { className: 'cn-hitm' }));
    m.style.cssText = `top:calc(12px + ${l.length - 1}lh);left:${wide(l.at(-1))}ch;width:${wide(v.slice(i, i + n))}ch`; seen(l.length); const g = main.querySelector('.cn-gut').offsetWidth, x = m.offsetLeft, w = c.clientWidth - g; if (x < c.scrollLeft || x + m.offsetWidth > c.scrollLeft + w) c.scrollLeft = Math.max(0, x - w / 2);
  }
  const closeFind = () => { main.querySelector('.cn-find').hidden = true; unmark(); };
  const unmark = () => main.querySelector('.cn-hitm')?.remove();
  function goLine(n) { const t = ta(); if (!t) return; const l = t.value.split('\n'); n = Math.max(1, Math.min(n, l.length)); const s = l.slice(0, n - 1).join('\n').length + (n > 1 ? 1 : 0); t.focus({ preventScroll: true }); t.setSelectionRange(s, s + l[n - 1].length); seen(n); }
  async function askLine() { const n = parseInt(await A.prompt({ title: 'Go to a line', label: 'Line number', yes: 'Go' }), 10); if (n) goLine(n); }

  // ---------- find in this file, and replace ----------
  function finder(rep) {
    const f = main.querySelector('.cn-find'), t = ta(); if (!f || !t) return; const s = t.value.slice(t.selectionStart, t.selectionEnd), had = f.querySelector('input')?.value || '';
    f.hidden = false; f.innerHTML = `<div class="cn-row"><input class="input" name="q" placeholder="Find in this file" aria-label="Find in this file" value="${esc(s && !s.includes('\n') ? s : had)}" autocomplete="off" spellcheck="false"><span class="cn-dim num" data-n></span>${ib('left', 'The one before', '', 'data-d="-1"')}${ib('right', 'The next one', '', 'data-d="1"')}${ib('x', 'Close', '', 'data-d="0"')}</div>${rep ? `<div class="cn-row"><input class="input" name="r" placeholder="Put this in its place" aria-label="Put this in its place" autocomplete="off" spellcheck="false">${sm('Replace', { attrs: 'data-d="r"' })}${sm('Replace All', { kind: 'ghost', attrs: 'data-d="all"' })}</div>` : ''}`;
    f.querySelector('input').focus(); f.querySelector('input').select(); step(0);
  }
  const hits = () => findText(ta().value, main.querySelector('.cn-find [name=q]')?.value);
  function step(d) {
    const f = main.querySelector('.cn-find'), t = ta(), l = hits(), n = f.querySelector('[name=q]').value.length, say = f.querySelector('[data-n]'); if (!l.length) { say.textContent = n ? 'None' : ''; return unmark(); }
    let i = d < 0 ? l.findLastIndex(x => x < t.selectionStart) : l.findIndex(x => (d ? x >= t.selectionEnd : x >= t.selectionStart)); if (i < 0) i = d < 0 ? l.length - 1 : 0;
    const on = document.activeElement; t.focus({ preventScroll: true }); t.setSelectionRange(l[i], l[i] + n); mark(t.value, l[i], n); on?.closest?.('.cn-find') && on.focus({ preventScroll: true }); say.textContent = `${i + 1} of ${l.length}`;
  }
  function replace(all) {
    const f = main.querySelector('.cn-find'), t = ta(), w = f.querySelector('[name=q]').value, r = f.querySelector('[name=r]').value; if (!w) return;
    if (all) { const l = hits(); if (!l.length) return; let o = '', p = 0; for (const i of l) { o += t.value.slice(p, i) + r; p = i + w.length; } o += t.value.slice(p); t.select(); put(o); return A.toast(`${plural(l.length, 'place')} changed`); }
    if (t.selectionEnd - t.selectionStart === w.length && hits().includes(t.selectionStart)) put(r); step(1); f.querySelector('[name=r]').focus();
  }
  main.addEventListener('click', e => { const b = e.target.closest('[data-d]'); if (!b) return; const d = b.dataset.d; if (d === '0') { closeFind(); ta().focus(); } else if (d === 'r' || d === 'all') replace(d === 'all'); else step(+d); });
  main.addEventListener('input', e => { if (e.target.matches('.cn-in')) wrote(); else if (e.target.name === 'q') step(0); });
  main.addEventListener('keydown', e => {
    if (e.target.closest('.cn-find')) { if (e.key === 'Enter') { e.preventDefault(); e.target.name === 'r' ? replace(false) : step(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); ta().focus(); } return; }
    if (!e.target.matches('.cn-in')) return; const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (c && k === 's') { e.preventDefault(); save(); } else if (c && k === 'f') { e.preventDefault(); e.stopPropagation(); finder(); } else if (c && k === 'h') { e.preventDefault(); finder(true); } else if (c && k === 'g') { e.preventDefault(); askLine(); }
    else if (e.key === 'Tab' && !e.shiftKey && !c && !e.altKey) { e.preventDefault(); put('  '); } else if (e.key === 'Escape') { e.stopPropagation(); e.target.blur(); }
  });

  // ---------- a file: renamed, copied, deleted, said to Code ----------
  const say = p => { if (!ctx.chat) return A.toast('Open a chat first', 'neg'); ctx.chat.point({ label: base(p), text: `Look at the file \`${p}\`.` }); A.toast(`${base(p)} is in your message`); };
  async function rename(p) {
    const to = await A.prompt({ title: 'Rename or move this file', label: 'Its new name, with the folder in front', value: p, yes: 'Rename' }); if (!to || to === p) return;
    try { const expected = await checkedRevision(ctx, p); if (gone) return; await ctx.api('/file/move', { projectId: id, from: p, to, expected }); const d = draftOf(id, p); if (d) { if (keep(id, to, d)) keep(id, p, null); } files = files.map(x => (x === p ? to : x)); if (at === p) { at = ''; openFile(to); } else drawTree(); ctx.changed(); A.toast('Renamed'); } catch (e) { A.toast(e.message, 'neg'); }
  }
  async function dupe(p) {
    const m = /^(.*?)(\.[^./]*)?$/.exec(p); let to = `${m[1]} copy${m[2] || ''}`, n = 2; while (files.includes(to)) to = `${m[1]} copy ${n++}${m[2] || ''}`; to = to.replace(/ /g, '-');
    try { const t = draftOf(id, p)?.text ?? (await ctx.api('/file?' + new URLSearchParams({ projectId: id, path: p }))).content; if (await checkedRevision(ctx, to) !== null) throw Error('That file already exists.'); await ctx.api('/file', { projectId: id, path: to, content: t, expected: null }); files.push(to); openFile(to); ctx.changed(); } catch (e) { A.toast(e.message, 'neg'); }
  }
  async function del(p) {
    try {
      const expected = await checkedRevision(ctx, p); if (gone || expected === null) return;
      if (!(await A.confirm({ title: `Delete ${base(p)}?`, body: `${p} will be removed from the folder. Code saves a copy first.${dirty(p) ? ' This also discards your unsaved draft.' : ''}`, yes: 'Delete', no: 'Cancel' })) || gone) return;
      await ctx.api('/file/delete', { projectId: id, path: p, expected }); keep(id, p, null); files = files.filter(x => x !== p); if (at === p) { at = ''; paintMain(); if (ctx.phone) tree = true; } drawTree(); bar(); ctx.changed(); A.toast('Deleted'); } catch (e) { A.toast(e.message, 'neg'); }
  }
  async function make() {
    const p = await A.prompt({ title: 'New file', label: 'Its name, with a folder in front if you like', value: at.includes('/') ? at.slice(0, at.lastIndexOf('/') + 1) : '', yes: 'Create' }); if (!p) return; if (files?.includes(p)) return openFile(p);
    try { if (await checkedRevision(ctx, p) !== null) throw Error('That file already exists.'); await ctx.api('/file', { projectId: id, path: p, content: '', expected: null }); files.push(p); await openFile(p); ctx.changed(); } catch (e) { A.toast(e.message, 'neg'); }
  }
  const reveal = (b, file, editor) => A.act(b, () => ctx.api('/reveal', { projectId: id, ...(editor ? { target: 'editor', file } : {}) }));
  const more = (b, p) => listMenu(b, [
    { label: 'Rename', icon: 'text', note: 'F2', run: () => rename(p) }, { label: 'Make a Copy', icon: 'copy', disabled: PIC.test(p), run: () => dupe(p) }, { label: 'Add to Your Message', icon: 'reply', run: () => say(p) }, '-',
    ...(p === at && ta() ? [{ label: 'Find and Replace', icon: 'search', note: keyNames('Ctrl H'), run: () => finder(true) }, { label: 'Go to a Line', icon: 'list', note: keyNames('Ctrl G'), run: askLine }, '-'] : []),
    { label: 'Open in VS Code', icon: 'external', sub: ctx.pc.here ? '' : HERE, disabled: !ctx.pc.here, run: () => reveal(null, p, true) }, { label: isMac() ? 'Show in Finder' : 'Show in Explorer', icon: 'folder', sub: ctx.pc.here ? '' : HERE, disabled: !ctx.pc.here, run: () => reveal(null, p) }, { label: 'Copy the Path', icon: 'link', run: () => copy(A, p, 'Path copied') }, '-', { label: 'Delete', icon: 'trash', danger: true, run: () => del(p) }], { width: 248, alignLeft: b !== tools.querySelector('[data-f="more"]') && undefined, label: base(p) });

  // ---------- search in every file ----------
  let asked = 0, wait = 0;
  function search(on) {
    q = on ? '' : null; if (on) { tree = true; list.removeAttribute('role'); list.dataset.h = ''; list.innerHTML = `<input class="input" type="search" placeholder="Search in every file" aria-label="Search in every file" autocomplete="off" spellcheck="false"><div class="cn-found"><p class="cn-nop">Write at least two letters</p></div>`; list.querySelector('input').focus(); } else drawTree(); bar();
  }
  async function look() {
    const n = ++asked, box = list.querySelector('.cn-found'); if (q.trim().length < 2) { box.innerHTML = '<p class="cn-nop">Write at least two letters</p>'; return; }
    try { const r = await ctx.api('/search?' + new URLSearchParams({ projectId: id, q })); if (n !== asked || gone || q === null) return; const by = new Map(); for (const m of r.matches) (by.get(m.path) || by.set(m.path, []).get(m.path)).push(m);
      const mark = m => { const i = findText(m.text, q)[0] ?? -1, s = i > 24 ? '…' + m.text.slice(i - 16) : m.text.trimStart(), j = findText(s, q)[0] ?? -1; return j < 0 ? esc(s) : `${esc(s.slice(0, j))}<mark>${esc(s.slice(j, j + q.length))}</mark>${esc(s.slice(j + q.length))}`; };
      box.innerHTML = by.size ? `<p class="cn-nop">${plural(r.matches.length, 'place')} in ${plural(by.size, 'file')}${r.truncated ? ', and more' : ''}</p>` + [...by].map(([p, l]) => `<b class="cn-fp" title="${esc(p)}">${esc(p)}</b>${l.slice(0, 20).map(m => `<button type="button" class="cn-hit" data-go="${esc(p)}" data-l="${m.line}"><i class="num">${m.line}</i><span>${mark(m)}</span></button>`).join('')}`).join('') : `<p class="cn-nop">Nothing found for “${esc(q)}”</p>`; } catch (e) { box.innerHTML = `<p class="cn-nop">${esc(e.message)}</p>`; }
  }
  list.addEventListener('input', e => { q = e.target.value; clearTimeout(wait); wait = setTimeout(look, 250); });
  list.addEventListener('click', e => {
    const h = e.target.closest('[data-go]'); if (h) return openFile(h.dataset.go, { search: true, quiet: true }).then(() => { if (ctx.phone) { tree = false; bar(); } goLine(+h.dataset.l); });
    const r = e.target.closest('.cn-tf'); if (!r) return; const m = e.target.closest('[data-m]'); if (m) return more(m, r.dataset.p); r.hasAttribute('aria-expanded') ? fold(r.dataset.p) : openFile(r.dataset.p);
  });
  list.addEventListener('contextmenu', e => { const r = e.target.closest('.cn-tf:not([aria-expanded])'); if (r) { e.preventDefault(); more(r.querySelector('[data-m]'), r.dataset.p); } });
  list.addEventListener('keydown', e => {
    if (e.target.matches('input')) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); search(false); } return; } const r = e.target.closest('.cn-tf'); if (!r || e.target !== r) return; const l = [...list.querySelectorAll('.cn-tf')], i = l.indexOf(r), p = r.dataset.p, dir = r.hasAttribute('aria-expanded'), to = x => { if (x) { r.tabIndex = -1; x.tabIndex = 0; x.focus(); } };
    const K = { ArrowDown: () => to(l[i + 1]), ArrowUp: () => to(l[i - 1]), Home: () => to(l[0]), End: () => to(l.at(-1)), ArrowRight: () => dir && (open.has(p) ? to(l[i + 1]) : fold(p)), ArrowLeft: () => (dir && open.has(p) ? fold(p) : to(l.find(x => x.dataset.p === p.slice(0, p.lastIndexOf('/'))))), Enter: () => (dir ? fold(p) : openFile(p)), ' ': () => (dir ? fold(p) : openFile(p)), F2: () => !dir && rename(p), Delete: () => !dir && del(p), ContextMenu: () => !dir && more(r.querySelector('[data-m]'), p) };
    const f = e.key === 'F10' && e.shiftKey ? K.ContextMenu : K[e.key]; if (f && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); f(); }
  });
  addEventListener('storage', storage);
  const press = e => {
    const b = e.target.closest('[data-f]'); if (!b) return; const f = b.dataset.f;
    if (f === 'list') { tree = !tree; if (tree && q !== null) search(false); drawTree(); bar(); } if (f === 'save') save(); if (f === 'search') search(q === null); if (f === 'new') make(); if (f === 'vs') reveal(b, at, true); if (f === 'more') more(b, at);
    if (f === 'take') { keep(id, at, null); const p = at; at = ''; openFile(p); } if (f === 'mine') { over = false; keep(id, at, { text, was }); main.querySelector('.cn-over').remove(); }
  }; tools.addEventListener('click', press); body.addEventListener('click', press);


  bar(); drawTree(); if (!ctx.phone) main.innerHTML = `<div class="cn-mid">${preMark(40)}</div>`; let first = load();
  return {
    // Ctrl Shift F, wherever you are in Code
    seek() { if (q === null) search(true); else list.querySelector('input')?.focus(); },
    shown() { if (told) { told = false; load(); } },
    // files changed: the list is read again, and the open file unless you are writing in it
    async changed() {
      if (gone) return; if (body.closest('[hidden]')) told = true; else await load(); const p = at, gen = generation; if (!p || !ta()) { if (p && PIC.test(p)) picture(p); return; }
      const t = await ctx.api('/file?' + new URLSearchParams({ projectId: id, path: p })).then(x => x.content, () => undefined); if (!active() || generation !== gen || p !== at || t === undefined || t === was || state) return;
      if (text === was) { was = text = t; const c = main.querySelector('.cn-edit'), y = c.scrollTop, x = c.scrollLeft, f = ta(), s = f.selectionStart; f.value = t; f.setSelectionRange(s, s); ink(); c.scrollTop = y; c.scrollLeft = x; } else if (t === text) { was = t; keep(id, p, null); bar(); } else if (!over) { over = true; const f = ta(), s = [f.selectionStart, f.selectionEnd], on = document.activeElement === f; was = t; paintMain(); if (on) { ta().focus(); ta().setSelectionRange(...s); } }
    },
    async go(p, t) { await first; if (p) await openFile(p, { text: t, quiet: ctx.phone ? false : undefined }); },
    pointed() { generation++; const p = at; at = ''; text = was = ''; state = ''; drafts = editorDrafts(scope()); drawTree(); if (p) openFile(p, { quiet: true }); },
    leave() { removeEventListener('storage', storage); gone = true; clearTimeout(wait); cancelAnimationFrame(frame); if (picU) URL.revokeObjectURL(picU); },
  };
}
