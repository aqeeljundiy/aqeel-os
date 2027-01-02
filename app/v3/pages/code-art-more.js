// What can be done with an artifact as a whole, from its card and from the head of its editor (boards "m-art", "m-down", "d-art"):
// rename, copy, versions and going back, the design system, share, download, delete.
import { esc, plural, when, whenLong } from '../fmt.js';
import { btn } from '../ui.js';
import { listMenu, copy, cssReady } from './chat-ui.js';
import { APP, isMac } from './code-api.js';
import { win, field, col, check, mid } from './code-ui.js';
import { full } from './code-full.js';
import { toHtml } from './code-md.js';
import { slideBlock } from './code-deck-render.js';
import { designSystems } from './code-ds.js';
import { KIND, kindOf, typeOf, HERE_ONLY, chartsOf, chartPng, saveBlob, inside } from './code-art-kit.js';

// T: { ctx, K, list(), open(slug), reload() } of the tab
export function more(T) {
  const { ctx, K } = T, A = ctx.A, on = () => ctx.pc?.on, off = () => !on() && (A.toast('The computer is off, so this cannot be done now', 'neg'), true);
  const act = (fn, done) => A.act(null, fn, done);
  const M = {
    async rename(o) {
      if (off()) return; const path = `outputs/${o.slug}/output.json`; let draft = o.title;
      while (true) {
        const meta = await act(() => K.meta(path)); if (!meta) return;
        const v = String(await A.prompt({ title: 'Rename this artifact', label: 'Name', value: draft }) || '').trim().slice(0, 80); if (!v || v === (meta.value.title || o.title)) return;
        try { await meta.edit.save(JSON.stringify({ kind: o.kind, entry: o.entry, ...meta.value, title: v }, null, 2)); }
        catch (e) { if (!/changed/i.test(e.message)) return A.toast(e.message, 'neg'); if (!await A.confirm({ title: 'The name changed', body: v, yes: 'Read again', no: 'Cancel', danger: false })) return; draft = v; continue; }
        o.title = v; await T.reload(); return v;
      }
    },
    async copy(o) { if (off()) return; const x = await act(() => K.api('/output/copy', { projectId: K.pid, slug: o.slug }), 'Copied'); if (x) { await T.reload(); return x.slug; } },
    async remove(o) {
      if (off()) return;
      const check = await act(() => K.api('/files' + K.Q({ output: o.slug })));
      if (!check) return; if (!check.token || !Array.isArray(check.paths)) return A.toast('Update Code on the computer to save a copy before deleting.', 'neg');
      if (!await A.confirm({ title: `Delete “${o.title}”?`, list: check.paths.map(p => ['doc', p]), body: 'Its files leave the project. A copy stays in Versions. Links you shared keep working until you stop them.', yes: 'Delete', no: 'Cancel', danger: true })) return;
      const x = await act(() => K.api('/output/delete', { projectId: K.pid, slug: o.slug, token: check.token })); if (x) await T.reload(); return x;
    },
    system(o) { designSystems(A, ctx.pc, { p: ctx.p, onPick: async () => { await K.systems().catch(() => {}); T.restyled?.(); }, chat: ctx.chat }); },

    // ---------- versions: who made it and when; one press shows it next to how it is now, and from there you can go back to it
    versions(b, o, done) {
      const l = o.versions || [], n = i => l.length - i, who = v => /^(Claude|GPT|Gemini)/.exec(v.label)?.[1] || (/^Restore/.test(v.label) ? 'Went back' : 'You');
      if (!l.length) return listMenu(b, [{ label: 'No versions yet', sub: 'One is kept after each change', icon: 'clock', disabled: true }], { width: 260 });
      listMenu(b, [{ head: 'Versions' }, ...l.map((v, i) => ({ label: 'Version ' + n(i), sub: `${who(v)}, ${whenLong(v.time)}`, icon: 'clock', on: !i, note: i ? '' : 'Now', run: () => (i ? M.compare(o, i, n(i), done) : A.toast('This is the version you see now')) }))], { width: 280, label: 'Versions' });
    },
    async compare(o, i, n, done) {
      const versionId = o.versions[i].id, artifact = o.slug;
      const r = await act(async () => {
        const x = await K.api('/changes' + K.Q({ versionId, artifact, preview: 1 }));
        if (!x.token || x.artifact !== artifact) throw Error('Update Code on the computer to go back safely.');
        const blocked = x.files.find(f => f.blocked);
        if (blocked) throw Error(blocked.path + ' · ' + blocked.reason);
        const entry = x.files.find(f => f.path === o.path);
        if (entry?.skipped) throw Error('The main file is too large or is not text.');
        const now = entry ? entry.after : await K.read(o.path);
        return { ...x, now, was: entry ? entry.before : now };
      });
      if (!r) return;
      const { was, files, token } = r, same = was === r.now, paths = files.map(f => f.path), conflicts = files.filter(f => f.conflict).map(f => f.path);
      await cssReady(A, 'code-restore');
      const F = full(A, {
        ic: 'clock', name: `Version ${n} of ${o.title}`, ver: `From ${whenLong(o.versions[i].time)}`, plain: true, share: false, download: false, main: btn('Go Back to This Version', { kind: 'dark', attrs: 'data-h="back-to"' + (on() && paths.length ? '' : ' disabled') }),
        on: async what => {
          const warning = conflicts.length ? 'Another edit may be replaced in ' + conflicts.join(', ') + '. ' : '';
          const other = files.filter(f => !f.conflict).map(f => f.action + ' ' + f.path).join(', ');
          if (what !== 'back-to' || !await A.confirm({ title: `Go back to version ${n}?`, body: warning + (other ? other + '. ' : '') + 'The current files stay in Versions.', yes: 'Go Back', no: 'Cancel', danger: !!conflicts.length })) return;
          const x = await act(() => K.api('/restore', { projectId: K.pid, versionId, artifact, paths, token }), `Back to version ${n}`);
          if (x) { await F.close(true); await T.reload(); done?.(); }
        } });
      F.el.classList.add('ca-full', 'ca-restore');
      const name = F.head.querySelector('[data-h=name]'), title = name.querySelector('b');
      title.className = 'cn-fn'; name.replaceWith(title); F.head.querySelector('[data-h=more]').remove();
      const pane = (title, text) => `<section class="ca-cmp"><h4>${esc(title)}</h4><div class="ca-cmp-b" tabindex="0">${show(o, text)}</div></section>`;
      F.body.innerHTML = `<div class="ca-cmps">${pane('Version ' + n, was)}${pane('Now', r.now)}</div>`; if (same) A.toast('The text is the same in both versions');
    },

    // ---------- share: a link to a copy that this computer shows
    async share(o) {
      const here = ctx.pc?.here, url = s => `${APP.replace(/\d+$/, x => +x + 1)}/share/${s.token}/`;
      if (!here) return void win({ title: `Share “${o.title}”`, text: 'A link is made on the computer itself, and it opens only there. To send this to someone, download it and send the file.', acts: btn('Cancel', { kind: 'ghost', attrs: 'data-no' }) + btn('Download', { kind: 'dark', icon: 'download', attrs: 'data-dl aria-haspopup="menu"' }), wire(box, end) { box.querySelector('[data-dl]').onclick = e => M.download(e.currentTarget, o, null, end); } });
      const get = async () => ((await K.api('/output/shares' + K.Q({ slug: o.slug }))).shares || []).sort((a, b) => b.time - a.time);
      let l = await act(get); if (!l) return;
      const w = win({ title: `Share “${o.title}”`, body: '<div data-in></div>', acts: '<span data-acts class="cn-row0"></span>', width: 480 }), box = w.box, body = box.querySelector('[data-in]'), acts = box.querySelector('[data-acts]');
      const draw = () => {
        const s = l[0];
        body.innerHTML = col((s ? field('The link', `<div class="cn-inv"><input class="input" readonly value="${esc(url(s))}" aria-label="The link">${btn('Copy', { attrs: 'data-copy' })}</div>`, `It opens on ${isMac() ? 'this Mac' : 'this PC'} only. To send this to someone, download it and send the file.`) + check('live', 'They always see the newest version', s.live, s.live ? '' : `The link shows how it looked ${whenLong(s.time).replace(/^(Today|Yesterday)/, x => x.toLowerCase())}`) : '<p class="cn-p1">The link opens it in a browser on this computer. To send it to someone else, download it and send the file.</p>')
          + (l.length > 1 ? `<div class="cn-list">${l.slice(1).map(x => `<div class="cn-r"><span class="two"><span>Older link</span><small>${esc(whenLong(x.time))}</small></span>${btn('Copy', { attrs: `data-copy="${x.token}"` })}${btn('Stop', { kind: 'ghost', attrs: `data-stop="${x.token}"` })}</div>`).join('')}</div>` : ''));
        acts.innerHTML = s ? btn('Stop Sharing', { kind: 'ghost', attrs: `data-stop="${s.token}"` }) + (s.live ? '' : btn('Update the Link', { attrs: 'data-new' })) + btn('Done', { kind: 'dark', attrs: 'data-no' }) : btn('Cancel', { kind: 'ghost', attrs: 'data-no' }) + btn('Make a Link', { kind: 'dark', attrs: 'data-new' });
      };
      draw();
      box.addEventListener('click', async e => {
        const b = e.target.closest('button'); if (!b) return;
        if ('copy' in b.dataset) copy(A, url(b.dataset.copy ? { token: b.dataset.copy } : l[0]), 'Link copied');
        else if (b.dataset.stop) { if (await A.act(b, () => K.api('/output/unshare', { token: b.dataset.stop }), 'The link does not work any more')) { l = await get(); draw(); } }
        else if ('new' in b.dataset) { const old = l[0]; if (await A.act(b, () => K.api('/output/share', { projectId: K.pid, slug: o.slug, ...(old ? { token: old.token } : { live: true }) }), old ? 'The link shows how it looks now' : 'The link is ready')) { l = await get(); draw(); } }
        else if (b.dataset.check === 'live') { const s = l[0]; if (await A.act(b, () => K.api('/output/share', { projectId: K.pid, slug: o.slug, token: s.token, live: !s.live }))) l = await get(); draw(); }
      });
    },

    // ---------- download: what fits its kind. V is the editor that is open, for "this slide" and the frames of a design
    async download(b, o, V, done) {
      if (off()) return; const type = typeOf(o), it = (icon, label, note, run) => ({ icon, label, note, run: () => { done?.(); run(); } }), get = (f, x) => () => M.save(o, f, x), items = [{ head: kindOf(o).one }];
      if (type === 'deck') { const n = V?.slide?.(); items.push(it('slides', 'PowerPoint', '.pptx', get('pptx')), it('doc', 'PDF', '.pdf', get('pdf')), ...(n != null ? [it('image', `Picture of Slide ${n + 1}`, '.png', get('png', { slide: n }))] : []), it('image', 'Pictures', '.png', () => M.pictures(o)), '-', it('copy', 'Copy the Text', '', () => M.copyText(o)), it('code', 'Slide Data', '.json', get('json'))); }
      else if (type === 'doc') items.push(it('doc', 'Word', '.docx', get('docx')), it('doc', 'PDF', '.pdf', get('pdf')), it('text', 'Markdown', '.md', get('md')), '-', it('copy', 'Copy the Text', '', () => M.copyText(o)));
      else {
        const frames = V?.frames?.() || [];
        if (type === 'data') { const files = await K.files().catch(() => []), ch = await chartsOf(K, o); items.push(it('chart', 'Excel', '.xlsx', get('xlsx')), ...files.filter(p => p.startsWith(`outputs/${o.slug}/`) && /\.csv$/i.test(p)).map(p => it('list', p.split('/').pop().replace(/\.csv$/i, ''), '.csv', () => act(async () => { saveBlob(new Blob([await K.read(p)], { type: 'text/csv' }), p.split('/').pop()); return true; }, 'Downloaded'))), ...ch.slice(0, 12).map((c, i) => it('image', c.title || 'Chart ' + (i + 1), '.png', () => chartPng(c, K.ds()) || A.toast('This chart has no numbers yet', 'neg'))), '-', { head: 'The whole page' }); }
        if (type === 'media') { const meta = await K.json(`outputs/${o.slug}/output.json`, {}); items.push(...(meta.files || []).filter(f => inside(o, f)).slice(0, 40).map(f => it(/\.(mp4|webm)$/i.test(f) ? 'play' : 'image', f.split('/').pop().replace(/\.\w+$/, ''), /\.\w+$/.exec(f)?.[0] || '', () => act(async () => { const x = await K.api('/raw' + K.Q({ path: inside(o, f) }), undefined, { raw: true }); saveBlob(new Blob([x.bytes], { type: x.type }), f.split('/').pop()); return true; }, 'Downloaded'))), '-', { head: 'The whole page' }); }
        items.push(it('doc', 'PDF', '.pdf', get('pdf')), it('image', 'Picture', '.png', get('png')), it('globe', 'Web page', '.html', get('html')));
        if (frames.length) items.push('-', { head: 'One screen' }, ...frames.slice(0, 12).map(f => ({ label: f.name, sub: `${f.w} x ${f.h}`, icon: 'expand', more: true, run: () => listMenu(b, [{ head: f.name }, it('image', 'Picture', '.png', get('frame', { frame: f.i, w: f.w, h: f.h })), it('doc', 'PDF', '.pdf', get('frame', { frame: f.i, w: f.w, h: f.h, as: 'pdf' })), ...(V.svg ? [it('shape', 'Drawing', '.svg', () => V.svg(f.i, `${o.slug}-${f.name}`))] : [])], { width: 240, alignLeft: false }) })));
      }
      listMenu(b, items, { width: 240, alignLeft: false, label: 'Download' });
    },
    async save(o, format, x = {}) {
      A.toast('Making the file on the computer');
      return act(async () => { const r = await K.api('/output/export' + K.Q({ slug: o.slug, format, ...x }), undefined, { raw: true }); if (!r.bytes) throw Error('The file could not be made'); saveBlob(new Blob([r.bytes], { type: r.type }), decodeURIComponent(/''(.+)$/.exec(r.name)?.[1] || `${o.slug}.${format}`)); return true; }, 'Downloaded');
    },
    async pictures(o) {
      const d = await K.json(o.path); const n = d?.slides?.length || 0; if (!n) return A.toast('There are no slides yet', 'neg'); A.toast(`Making ${plural(n, 'picture')}. This takes a moment.`);
      await act(async () => { for (let i = 0; i < n; i++) { const r = await K.api('/output/export' + K.Q({ slug: o.slug, format: 'png', slide: i }), undefined, { raw: true }); saveBlob(new Blob([r.bytes], { type: r.type }), `${o.slug}-${String(i + 1).padStart(2, '0')}.png`); } return true; }, `${plural(n, 'picture')} downloaded`);
    },
    async copyText(o) { const t = await act(() => K.read(o.path)); if (t === undefined) return; let x = t; if (typeOf(o) === 'deck') try { x = deckText(JSON.parse(t)); } catch (e) { return A.toast('Code is still writing these slides', 'neg'); } copy(A, x, 'Text copied'); },

    // slides from a document or a dashboard: a new chat makes them, the original stays as it is
    async slides(o, E) { if (E && await E.close() === false) return; T.start('deck', `Make a slide deck from ${o.path} ("${o.title}") in a new folder outputs/${o.slug}-slides (leave ${o.path} unchanged): one idea per slide, the key numbers as big-number or chart slides, and its sources in the speaker notes.`, true); },

    // the menu of an artifact. E is the open editor (its own actions come first), without it the card's menu opens it
    menu(b, o, E) {
      const phone = matchMedia('(max-width: 640px)').matches, no = !on(), ds = K.ds()?.name || '', n = o.versions?.length || 0, after = E ? () => E.reread() : undefined;
      listMenu(b, [
        ...(E ? [] : [{ label: 'Open', icon: kindOf(o).ic, run: () => T.open(o.slug) }]),
        ...(phone && E?.view?.undo ? [{ label: 'Undo', icon: 'undo', disabled: no, run: () => E.view.undo() }, { label: 'Do It Again', icon: 'redo', disabled: no, run: () => E.view.redo() }, '-'] : []),
        { label: 'Rename', icon: 'pen', disabled: no, run: async () => { const v = await M.rename(o); if (v) E?.named(v); } },
        { label: 'Make a Copy', icon: 'copy', disabled: no, run: async () => { const s = await M.copy(o); if (s && E) { await E.close(); T.open(s); } } },
        { label: 'Versions', icon: 'clock', note: n ? String(n) : '', more: true, disabled: no, run: () => M.versions(b, o, after) },
        ...(['task', 'media'].includes(o.kind) ? [] : [{ label: 'Design System', icon: 'layers', note: ds, more: true, disabled: no, run: () => M.system(o) }]),
        ...(E ? [{ label: 'Full Screen', icon: 'expand', run: () => E.big() }] : []),
        ...(phone || !E ? ['-', { label: 'Share', icon: 'forward', disabled: no, run: () => M.share(o) }, { label: 'Download', icon: 'download', more: true, disabled: no, run: () => M.download(b, o, E?.view) }] : []),
        ...(['doc', 'research', 'data'].includes(o.kind) ? [{ label: 'Make Slides From This', icon: 'slides', disabled: no, run: () => M.slides(o, E) }] : []),
        ...(E?.view?.more ? ['-', ...E.view.more(b)] : []),
        ...(ctx.pc?.here ? ['-', { label: `Show in ${ctx.pc.os === 'darwin' ? 'Finder' : ctx.pc.os === 'linux' ? 'Files' : 'Explorer'}`, icon: 'folder', run: () => ctx.X.reveal(ctx.pc, ctx.p, { path: `outputs/${o.slug}` }) }] : []),
        '-', { label: 'Delete', icon: 'trash', danger: true, disabled: no, run: async () => { if (await M.remove(o)) E?.close(true); } },
      ].filter((x, i, l) => x !== '-' || l[i - 1] !== '-'), { width: 264, alignLeft: false, label: o.title });
    },
    // the switcher under the name: the other artifacts, one press away
    names(b, o, E) {
      const l = T.list();
      listMenu(b, [{ head: 'Artifacts' }, ...l.slice(0, 40).map(x => ({ label: x.title, sub: `${kindOf(x).one}, ${when(x.mtime)}`, icon: kindOf(x).ic, on: x.slug === o.slug, run: async () => { if (x.slug !== o.slug && await E.close() !== false) T.open(x.slug); } })), '-', { label: 'Rename', icon: 'pen', disabled: !on(), run: async () => { const v = await M.rename(o); if (v) E.named(v); } }], { width: 300, label: 'Artifacts' });
    },
  };

  // one version as it looks: slides as slides, a document as a document, a page as its text
  function show(o, text) {
    if (text == null) return mid('clock', 'It did not exist yet');
    if (o.kind === 'deck') { let d; try { d = JSON.parse(text); } catch (e) { return mid('slides', 'It was not finished then'); } return (d.slides || []).map((s, i) => slideBlock(s, { index: i, total: d.slides.length, deck: d, ds: K.ds(), resolve: x => { const p = inside(o, x); return p ? K.pic(p) : ''; } })).join(''); }
    return /\.md$/i.test(o.entry) ? `<div class="cn-paper ca-doc">${toHtml(text, { image: x => { const p = inside(o, x); return p ? K.pic(p) : ''; } })}</div>` : `<pre class="ca-src">${esc(text.slice(0, 200000))}</pre>`;
  }
  return M;
}

// every slide as plain text, with its notes
const deckText = d => (d.title ? d.title + '\n\n' : '') + (d.slides || []).map((s, i) => (i + 1) + '. ' + [s.eyebrow, s.title, s.subtitle, s.text, s.number, s.quote, ...(s.bullets || []).map(b => '- ' + b), s.left?.title, ...(s.left?.bullets || []).map(b => '- ' + b), s.right?.title, ...(s.right?.bullets || []).map(b => '- ' + b), ...(s.items || []).map(x => (x.title || x.name || x.text ? '- ' + [x.title || x.name, x.text || x.role].filter(Boolean).join(': ') : '')), s.notes ? 'Notes: ' + s.notes : ''].filter(Boolean).join('\n')).join('\n\n');
export { KIND, HERE_ONLY };
