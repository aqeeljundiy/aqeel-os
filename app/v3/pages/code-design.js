// The design editor (board "design"): the page of a design on a stage, changed by hand like in Figma, with what is picked in the column
// beside it. The page itself does the changes (code/preview-edit.js, through code/stage.js); its text comes back and is saved a moment
// later. From another computer it is a picture: options, variations, the design system, Build This and Ask Code still work there.
import { btn } from '../ui.js';
import { listMenu } from './chat-ui.js';
import { ib } from './code-ui.js';
import { toolbar, drop, tb } from './code-art-open.js';
import { stage, pageUrl } from './code-stage.js';
import { inspector, layers, plainName } from './code-design-side.js';
import { dsMenu } from './code-ds.js';
import { pickFiles, saveBlob } from './code-art-kit.js';

const V = '<i class="v"></i>', PICS = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';

export async function designView(E) {
  const { K, F, ctx } = E, A = ctx.A, path = E.o.path, title = () => `${E.o.title} (${path})`; let html = '', items = [], can = {}, timer = 0, want = null, hand = false, play = false, layersOn = false, split = null, colours = [], frames = [], svgs = null, S = null, gone = false, mode = 'insp', selKey = '';
  const saver = E.saver(path, () => html, 0), busyToast = () => A.toast('Code is writing. Wait until it is done.');
  const read = async () => { html = await K.read(path); saver.known(html); look(); };
  // the colours this design uses most come first, then those of the design system; the frames also when only a picture is shown
  function look() {
    const n = new Map(); for (const [c] of html.matchAll(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b(?![0-9a-f])/gi)) { const k = (c.length === 4 ? '#' + [...c.slice(1)].map(x => x + x).join('') : c).toLowerCase(); n.set(k, (n.get(k) || 0) + 1); }
    colours = [...new Set([...[...n].sort((a, b) => b[1] - a[1]).slice(0, 5).map(x => x[0]), ...Object.values(K.ds().colors || {}).filter(c => /^#[0-9a-f]{6}$/i.test(c)).map(c => c.toLowerCase())])].slice(0, 6);
    if (!S?.live) frames = [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('.frame,[data-frame]')].slice(0, 60).map((f, i) => ({ i, name: f.dataset.name || f.getAttribute('aria-label') || 'Frame ' + (i + 1), w: parseInt(f.style.width) || 1280, h: parseInt(f.style.height) || 800 }));
  }

  F.body.innerHTML = '<aside class="ca-layers" hidden></aside><div class="ca-pagev"></div><div class="ca-pagev ca-built" hidden></div>';
  const [lay, box, built] = F.body.children;
  // Ask Code means what is picked: a few words stand in the box, Code gets the elements themselves
  const wrap = t => { const l = items.slice(0, 6); if (l.length) setTimeout(() => side('ask')); return l.length ? `In ${title()}, ${l.length > 1 ? 'these elements' : 'this element'}: ${l.map(i => '`' + i.selector + '`').join(', ')}\n\`\`\`html\n${l.map(i => i.html).join('\n').slice(0, 1800)}\n\`\`\`\n${t}` : `In ${title()}: ${t}`; };
  const col = E.side({ ph: 'Change this design', title: 'Ask Code', top: '<div class="ca-look ca-props"></div>', wrap }), b1 = col.querySelector('.cn-sh b'), ta = col.querySelector('textarea');
  b1.insertAdjacentHTML('afterend', `<button class="btn btn-ghost" type="button" data-i="flip"></button>${ib('copy', 'Make a copy', '', 'data-i="dup"')}${ib('trash', 'Delete', '', 'data-i="del"')}`);
  const post = m => S.post(m), I = inspector(col.querySelector('.ca-props'), m => post(m), { colors: () => colours, picture: () => picture('image') }), L = layers(lay, m => post(m), () => layersSet(false));
  const nameOf = () => (items.length > 1 ? `${items.length} parts` : plainName(items[0]?.label || '', items[0]?.text === ''));
  function side(v) {
    if (v) mode = v; const on = items.length && mode === 'insp'; col.dataset.v = on ? 'insp' : 'ask'; b1.textContent = on ? nameOf() : 'Ask Code'; b1.title = b1.textContent; const flip = col.querySelector('[data-i="flip"]'); flip.hidden = !items.length; flip.textContent = on ? 'Ask Code' : 'Style'; for (const k of ['dup', 'del']) col.querySelector(`[data-i="${k}"]`).hidden = !on;
    ta.placeholder = items.length ? `Change “${nameOf().slice(0, 28)}”` : 'Change this design'; I.set(on ? items : []);
  }
  col.addEventListener('click', e => { const k = e.target.closest('[data-i]')?.dataset.i; if (k === 'flip') side(mode === 'insp' ? 'ask' : 'insp'); else if (k) post({ cba: k }); });

  // ---------- the page ----------
  // its text is asked for a moment after the last change; it answers with "page-html"
  const ask = () => new Promise(done => { clearTimeout(timer); timer = 0; if (!S?.live) return done(true); const t = setTimeout(() => { want = null; done(true); }, 1800); want = async x => { clearTimeout(t); want = null; if (gone) return done(true); html = x; saver.touch(); done(await saver.flush()); look(); }; post({ cba: 'html' }); });
  const flush = async () => (timer ? ask() : saver.flush());
  const edits = () => !E.running && !play;
  function heard(m) {
    if (gone) return;
    if (m.cba === 'frames') { frames = m.list || []; return bar(); } if (m.cba === 'zoomed') return bar();
    if (m.cba === 'selection') { items = m.items || []; can = { undo: m.canUndo, redo: m.canRedo }; const k = items.map(i => i.id).join(); if (k !== selKey) { selKey = k; mode = 'insp'; bar(); } side(); E.head({ can }); if (layersOn) L.set(null, items.map(i => i.id)); return; }
    if (m.cba === 'changed') { can = { undo: m.canUndo, redo: m.canRedo }; E.state('saving'); E.head({ can }); clearTimeout(timer); timer = setTimeout(ask, 800); return; }
    if (m.cba === 'page-html') return want?.(String(m.html || '')); if (m.cba === 'layers') return L.set(m.list || [], m.selected); if (m.cba === 'frame-svg') return svgs?.(String(m.svg || ''));
    if (m.cba === 'tool') press({ v: 'sel', h: 'hand', t: 'text', r: 'rect' }[m.name]);
  }
  await read(); if (gone) return;
  S = stage(E, box, { on: heard, words: 'Opening the design', first: () => [{ cba: 'edit', on: edits() }, { cba: 'hand', on: hand }, ...(play ? [{ cba: 'play', on: true }] : []), ...(layersOn ? [{ cba: 'layers', on: true }] : []), ...(E.running ? [{ cba: 'busy', on: true }] : [])], live(on) { items = []; can = {}; E.head({ can: on ? can : null }); if (!on) look(); if (S) { side(); bar(); } } });
  side(); if (innerWidth > 1100) E.showSide(true); E.head({ can: null, main: btn('Build This', { kind: 'dark', attrs: 'data-h="build" title="Code makes a working site from this design"' }) });

  // ---------- the tools ----------
  const options = () => frames.filter(f => /^option\b/i.test(f.name));
  function bar() {
    if (gone) return; const live = S?.live, off = !live || E.running;
    toolbar(E, `${live ? `${tb('pick', 'Pick and move', 'sel', !play && !hand, E.running)}${tb('text', 'Add a text', 'text', undefined, off)}${tb('shape', 'Add a shape', 'rect', undefined, off)}${tb('image', 'Add a picture', 'img', undefined, off)}${tb('layers', 'Layers', 'layers', layersOn, !live)}${tb('expand', 'Move the page, not its parts', 'hand', hand)}${V}` : ''}${drop('frames', options().length ? 'Options' : 'Screens', { disabled: !frames.length })}${btn('Ask for 3 Variations', { kind: 'ghost', attrs: 'data-k="vary"' + (E.running ? ' disabled' : '') })}${live ? btn('Try the Links', { kind: 'ghost', cls: play ? 'cn-on' : '', attrs: `data-k="play" aria-pressed="${play}"` }) : ''}<span class="grow"></span>${drop('ds', 'Design system')}${live ? drop('zoom', Math.round(S.zoom * 100) + '%', { title: 'Zoom' }) : ''}${E.sideB(items.length ? 'Style and Ask Code' : 'Ask Code', items.length ? 'pen' : 'chat')}`, press);
    F.tools.querySelector('.ca-sideb')?.classList.toggle('ca-has', items.length > 0);
  }
  function press(k, b) {
    if (k === 'frames') return frameMenu(b); if (k === 'zoom') return S.zoomMenu(b); if (k === 'ds') return dsMenu(ctx, K, b, { restyle: () => E.say(`Restyle ${title()} with the design system of this project: its colours, fonts and corners. Keep the words and the layout.`), all: () => E.M.system(E.o) });
    if (k === 'vary') return E.say(`In ${title()}, add three variations of the main frame side by side as frames named Option A, Option B and Option C, each trying a clearly different idea.`);
    if (k === 'sel') { if (play) press('play'); if (hand) press('hand'); return post({ cba: 'edit', on: edits() }); }
    if (k === 'hand') { hand = !hand; post({ cba: 'hand', on: hand }); return bar(); } if (k === 'layers') return layersSet(!layersOn);
    if (k === 'play') { play = !play; post({ cba: 'edit', on: edits() }); post({ cba: 'play', on: play }); if (play) { items = []; side(); A.toast('Press the links and buttons of the design. Press Try the Links again to stop.'); } return bar(); }
    if (E.running) return busyToast(); if (play) press('play'); if (hand) press('hand'); if (k === 'text' || k === 'rect') return post({ cba: 'add', kind: k }); if (k === 'img') return picture('add');
  }
  function layersSet(on) { layersOn = on; lay.hidden = !on; post({ cba: 'layers', on }); bar(); }
  async function picture(cba) { const [f] = await pickFiles(PICS); if (!f) return; const n = await A.act(null, () => K.add(E.o, f)); if (n) post({ cba, kind: 'image', src: '../'.repeat((E.o.entry.match(/\//g) || []).length) + n }); }
  function frameMenu(b) {
    const o = options(), jump = f => () => (S.live ? post(play ? { cba: 'play', on: true, i: f.i } : { cba: 'frame', i: f.i }) : A.toast('The picture shows all of them'));
    listMenu(b, [{ head: o.length ? 'Options' : 'Screens' }, ...frames.map(f => ({ label: f.name, sub: `${f.w} x ${f.h}`, icon: 'expand', run: jump(f) })), ...(o.length > 1 ? ['-', ...o.map(f => ({ label: `Keep Only ${f.name}`, icon: 'check', disabled: E.running, run: async () => { if (await A.confirm({ title: `Keep only ${f.name}?`, body: 'Code removes the other options from this design. They stay in its versions.', yes: 'Keep It', no: 'Cancel', danger: false })) E.say(`In ${title()}, keep only "${f.name}" and remove the other options. Keep everything else as it is.`); } })), { label: 'Mix 2 of Them', icon: 'sparkle', run: () => { items = []; post({ cba: 'select', ids: [] }); side('ask'); E.write('Make a new option that mixes '); } }] : [])], { width: 260, label: 'Options' });
  }
  async function compare() {
    if (split) { split.leave(); split = null; built.innerHTML = ''; built.hidden = true; return; } const l = await K.files().catch(() => []); if (!l.includes('index.html')) return A.toast('There is no built site in this project yet. Press Build This first.');
    built.hidden = false; built.innerHTML = `<div class="ca-blab"><b>The built site</b>${ib('x', 'Close it', '', 'data-x')}</div><div class="ca-pagev"></div>`; built.querySelector('[data-x]').onclick = compare; split = stage(E, built.lastChild, { path: 'index.html', words: 'Opening the built site' });
  }
  // keys while the window has the focus and not the page; Esc lets go of what is picked before it closes the editor
  const key = e => {
    if (gone || !S.live || document.querySelector('.cx-menu, .scrim, dialog[open]') || e.target.closest?.('input,textarea,select,[contenteditable]')) return; const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (k === 'escape' && play) { stop(); return press('play'); } if (!mod && !e.altKey && { v: 1, t: 1, r: 1, h: 1 }[k] && !E.running) { stop(); return press({ v: 'sel', h: 'hand', t: 'text', r: 'rect' }[k]); } if (!items.length || E.running) return;
    if (mod && k === 'd') { stop(); post({ cba: 'dup' }); } else if (k === 'escape') { stop(); post({ cba: 'select', ids: [] }); } else if (k === 'delete' || k === 'backspace') { stop(); post({ cba: 'del' }); }
  };
  document.addEventListener('keydown', key, true); bar();

  return {
    flush, frames: () => frames, undo: () => post({ cba: 'undo' }), redo: () => post({ cba: 'redo' }), restyle: () => { look(); side(); },
    async on(what) { if (what !== 'build') return; if (E.running) return busyToast(); if (await A.confirm({ title: 'Build this design?', body: 'Code starts a new chat and makes a working site from it in this project. The design stays as it is.', yes: 'Build It', no: 'Cancel', danger: false }) && await E.close() !== false) E.T.start('app', `Build the design in ${path} as a working site in this project (index.html with its CSS and JavaScript), matching its look closely: the same layout, colours, type and spacing. Turn its frames into the pages or sections of the site.`, true); },
    busy(on) { post({ cba: 'busy', on }); post({ cba: 'edit', on: edits() }); if (on) { items = []; selKey = ''; side(); } bar(); },
    async reread() { if (timer || saver.dirty) return; const t = await K.read(path).catch(() => null); if (t == null || gone || saver.same(t)) return; html = t; saver.known(t); items = []; selKey = ''; look(); side(); S.reload(); },
    // one frame as a drawing: the page makes it itself
    svg(i, name) { if (!S.live) return A.toast('Only on the computer itself', 'neg'); const t = setTimeout(() => { svgs = null; A.toast('The drawing could not be made', 'neg'); }, 8000); svgs = x => { clearTimeout(t); svgs = null; saveBlob(new Blob([x], { type: 'image/svg+xml' }), name.replace(/[^\p{L}\p{N}_-]+/gu, '-') + '.svg'); A.toast('Downloaded'); }; post({ cba: 'svg', i }); },
    more: () => (ctx.pc?.here ? [{ label: split ? 'Close the Built Site' : 'Compare With the Built Site', icon: 'panel', run: compare }, { label: 'Open in the Browser', icon: 'external', run: () => window.open(pageUrl(K, path), '_blank', 'noopener') }] : []),
    leave() { gone = true; clearTimeout(timer); document.removeEventListener('keydown', key, true); S.leave(); split?.leave(); },
  };
}
