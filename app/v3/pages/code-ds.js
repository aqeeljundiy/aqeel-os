// Design systems: the colours, fonts, corners, logo and tone that slides, documents, designs and new apps of a project follow (Code
// gets them with every request). Pick one, make one from a website or from files, or change one by hand. They live on the computer;
// the first ones are part of it and cannot be changed. Opened from an artifact, the media row and Settings.
import { esc } from '../fmt.js';
import { btn, skLines } from '../ui.js';
import { icon } from '../icons.js';
import { listMenu, closeMenu, cssReady } from './chat-ui.js';
import { win, field, inp, mid } from './code-ui.js';
import { C } from './code-api.js';
import { slideBlock } from './code-deck-render.js';
import { pickFiles, base64, saveBlob } from './code-art-kit.js';

const COLORS = [['bg', 'Background'], ['surface', 'Surface'], ['ink', 'Text'], ['muted', 'Quiet text'], ['accent', 'Accent'], ['accent2', 'Second accent'], ['onAccent', 'Text on accent']], FONTS = ['Plus Jakarta Sans', 'Inter', 'Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Verdana', 'Trebuchet MS', 'Courier New'];
const SAMPLE = { layout: 'title', eyebrow: 'Design system', title: 'Headline in your style', subtitle: 'Subtitle and body text' }, WEB = /^(https?:\/\/\S+|[\w.-]+\.[a-z]{2,}(\/\S*)?)$/i;
const slide = ds => slideBlock(SAMPLE, { index: 0, total: 1, deck: { title: 'Preview', slides: [SAMPLE] }, ds, resolve: s => (/^data:image\//.test(s) ? s : '') }), chips = ds => `<em class="cn-swat">${['accent', 'accent2', 'ink', 'surface'].map(k => `<i style="background:${esc(ds.colors?.[k] || '#ccc')}"></i>`).join('')}</em>`;
const FROM = 'Create a design system from the files I attach (brand guide, logo, screenshots) or from this project’s code: pick the colours (background, surface, text, muted text, accent, second accent, text on accent), the heading and body fonts, the corner radius and the tone of voice. Then save it with the save_design_system tool.';
export const chosen = p => { const id = p?.settings?.designSystem; return !id || id === 'elkiya' ? 'standard' : id; };   // the first one had another id once

const use = (pc, p, ds) => { const s = { ...(C.project(p.id)?.p.settings || p.settings || {}), designSystem: ds.id }; return C.api(pc, '/project/update', { projectId: p.id, settings: s }).then(() => { p.settings = s; return C.refresh(); }).then(() => true); };

// the short way from an editor: a list to pick from. o.restyle(): Code gives this artifact the new look; o.all(): the whole window
export async function dsMenu(ctx, K, b, o) {
  const A = ctx.A, l = K.dss || await A.act(b, () => K.systems()); if (!l) return; const on = chosen(ctx.p);
  listMenu(b, [{ head: 'Design system of this project' }, ...l.map(d => ({ label: d.name, on: d.id === on, lead: chips(d), run: async () => { if (d.id === on) return A.toast(`${d.name} is in use already`); if (await A.act(null, () => use(ctx.pc, ctx.p, d))) A.toast(`New work uses ${d.name}`, '', { label: 'Restyle This Too', run: o.restyle }); } })), '-', { label: 'Restyle This With It', icon: 'sparkle', sub: 'Code gives it these colours and fonts', run: o.restyle }, { label: 'Change or Add One', icon: 'pen', run: o.all }], { width: 280, alignLeft: false, label: 'Design system' });
}

// p: the project it is for (none from Settings: then it is only a list to change); onPick(ds): one was picked; chat: for "From Files"
export async function designSystems(A, pc, { p = null, onPick, chat, done } = {}) {
  await cssReady(A, 'code-art'); await cssReady(A, 'code-deck'); let list = null, gone = false, w = null, dirty = false;
  // Esc closes only what is on top (a menu, a question), and changes that are not saved are never dropped without asking
  const drop = async () => !dirty || (await A.confirm({ title: 'Leave without saving?', body: 'What you changed in this design system is lost.', yes: 'Leave', no: 'Keep Editing' }) && !(dirty = false));
  const esc1 = e => { if (e.key !== 'Escape') return; const m = document.querySelector('body > .cx-menu'), q = [...document.querySelectorAll('body > .dialog')].pop(); if (!m && q === w?.box && !dirty) return; e.stopImmediatePropagation(); e.preventDefault(); if (m) closeMenu(); else if (q !== w?.box) q?.querySelector('[data-no]')?.click(); else drop().then(ok => ok && w.end()); };
  addEventListener('keydown', esc1, true);
  w = win({ title: p ? 'Design system' : 'Design systems', width: 760, cls: 'ca-dsw', body: '<div class="ca-dsb" data-in></div>', acts: '<span data-acts class="ca-dsa"></span>', onClose: () => { gone = true; removeEventListener('keydown', esc1, true); done?.(); } });
  w.box.previousElementSibling?.addEventListener('click', e => { if (dirty) { e.stopImmediatePropagation(); drop().then(ok => ok && w.end()); } }, true);
  const box = w.box, h3 = box.querySelector('h3'), body = box.querySelector('[data-in]'), acts = box.querySelector('[data-acts]'), api = (r, b) => C.api(pc, r, b); let on = () => {}, typed = () => {};
  box.addEventListener('click', e => { const b = e.target.closest('button'); if (b && !b.disabled) on(b); }); box.addEventListener('input', e => typed(e.target));
  const load = async () => { list = (await api('/design-systems')).designSystems; };

  async function all() {
    typed = () => {}; dirty = false; h3.textContent = p ? 'Design system' : 'Design systems'; acts.innerHTML = `${btn('From Files', { kind: 'ghost', icon: 'upload', attrs: 'data-d="files" title="A brand guide, a logo, screenshots or code"' })}${btn('New', { kind: 'ghost', icon: 'plus', attrs: 'data-d="new"' })}<span class="grow"></span>${btn('Done', { kind: 'dark', attrs: 'data-no' })}`;
    if (!list) { body.innerHTML = skLines(3, 'Reading the design systems'); try { await load(); } catch (e) { if (gone) return; body.innerHTML = mid('warn', 'They did not load', `${esc(e.message)}. Try again in a moment.`, btn('Try Again', { attrs: 'data-d="again"' }), 'neg'); on = b => { if (b.dataset.d === 'again') { list = null; all(); } }; return; } if (gone) return; }
    const now = p ? chosen(p) : '';
    body.innerHTML = `<p class="cn-p1">${p ? 'New slides, documents, designs and pages in this project follow the one you pick' : 'Slides, documents and designs of a project follow the one it uses. Pick it in the project itself.'}</p><form class="ca-dsu"><input class="input" name="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="A website, like example.com" aria-label="Address of a website">${btn('Make It', { attrs: 'data-d="url"' })}</form><div class="ca-dsg">${list.map(d => `<article class="ca-dsc${d.id === now ? ' on' : ''}" data-id="${esc(d.id)}"><button type="button" class="ca-open" data-d="pick" aria-label="${p ? 'Use' : d.builtIn ? 'See' : 'Change'} ${esc(d.name)}"${p ? ` aria-pressed="${d.id === now}"` : ''}></button><div inert>${slide(d)}</div><footer><b>${esc(d.name)}</b>${d.id === now ? `<span class="ca-dsn">${icon('check')}<span>In use</span></span>` : chips(d)}<button class="icbtn" type="button" data-d="edit" aria-label="${d.builtIn ? 'See' : 'Change'} ${esc(d.name)}" title="${d.builtIn ? 'See its colours and fonts' : 'Change it'}">${icon(d.builtIn ? 'eye' : 'pen')}</button></footer></article>`).join('')}</div>`;
    body.querySelector('form').onsubmit = e => e.preventDefault();
    body.querySelector('[name="url"]').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); make(body.querySelector('[data-d="url"]')); } };
    const make = async b => { const i = body.querySelector('[name="url"]'), v = i.value.trim(); if (!WEB.test(v)) { i.focus(); return A.toast('Type the address of a website, like example.com', 'neg'); } A.toast('Reading the website. This can take a moment.'); const d = await A.act(b, () => api('/design-system/from-url', { url: v })); if (d && !gone) edit(d, true); };
    on = b => {
      const d = list.find(x => x.id === b.closest('[data-id]')?.dataset.id), k = b.dataset.d; if (k === 'edit' || k === 'pick' && !p) return edit(d); if (k === 'pick') return d.id === now ? A.toast(`${d.name} is in use already`) : pick(d);
      if (k === 'url') return make(b); if (k === 'new') return edit({ name: 'My brand', colors: { ...list[0].colors }, fonts: { ...list[0].fonts }, radius: 12 }, true); if (k === 'files') { if (!chat) return A.toast('Open a chat of a project first. This is in the menu of every artifact there.', 'neg'); w.end(); chat.text(FROM); A.toast('Attach the files in the chat, then send it'); }
    };
  }
  async function pick(d) { if (await A.act(null, () => use(pc, p, d), `This project uses ${d.name} now`)) { await load().catch(() => {}); if (!gone) all(); onPick?.(d); } }

  // one design system: how it looks on the left, what you can change on the right, tokens to use elsewhere under it
  function edit(start, isNew) {
    const ds = structuredClone(start), own = !start.builtIn; ds.colors = { ...list?.[0]?.colors, ...ds.colors }; ds.fonts = { heading: '', body: '', ...ds.fonts }; ds.radius ??= 12; h3.textContent = isNew ? 'New design system' : ds.name;
    acts.innerHTML = `${btn('Back', { kind: 'ghost', icon: 'back', attrs: 'data-d="back"' })}${own && !isNew ? btn('Delete', { kind: 'ghost', attrs: 'data-d="del"' }) : ''}<span class="grow"></span>${btn('Download', { icon: 'download', attrs: 'data-d="export" aria-haspopup="menu" aria-expanded="false"' })}${own ? btn(isNew && p ? 'Save and Use' : 'Save', { kind: 'dark', attrs: 'data-d="save"' }) : p ? btn('Use This', { kind: 'dark', attrs: 'data-d="use"' }) : btn('Done', { kind: 'dark', attrs: 'data-no' })}`;
    const font = (k, l) => field(l, `<input class="input" name="${k}" value="${esc(ds.fonts[k] || '')}" placeholder="Plus Jakarta Sans" list="ca-fonts" autocomplete="off" maxlength="60">`);
    body.innerHTML = `<div class="ca-dse"><div class="ca-dsp"><div data-slide></div><div data-sample></div></div><fieldset class="ca-dsf"${own ? '' : ' disabled'}>${own ? '' : '<p class="cn-p1">This one is part of aqeelOS. Make a new one to change its colours.</p>'}${field('Name', inp('name', { value: ds.name, max: 40 }))}<div class="field"><span>Colours</span><div class="ca-dsk">${COLORS.map(([k, l]) => `<label><i style="background:${esc(ds.colors[k])}"><input type="color" value="${esc(ds.colors[k])}" data-c="${k}" aria-label="${l}"></i><span>${l}</span></label>`).join('')}</div></div>${font('heading', 'Font of headings')}${font('body', 'Font of text')}<datalist id="ca-fonts">${FONTS.map(f => `<option value="${f}">`).join('')}</datalist>${field('Corners', `<span class="ca-dsr"><input type="range" class="ca-range" name="radius" min="0" max="40" value="${ds.radius}" aria-label="Corners"><b class="num">${ds.radius}</b></span>`)}<div class="field"><span>Logo</span><div class="cn-row0"><span class="ca-dsl"></span>${btn(ds.logo ? 'Replace' : 'Choose a Picture', { attrs: 'data-d="logo"' })}${btn('Remove', { kind: 'ghost', attrs: 'data-d="nologo"' })}</div></div>${field('Tone of voice', `<textarea class="input" name="voice" rows="3" maxlength="400" placeholder="Clear, confident, no jargon">${esc(ds.voice || '')}</textarea>`)}</fieldset></div>`;
    const q = s => body.querySelector(s), fam = f => `font-family:'${esc((f || 'Plus Jakarta Sans').replace(/['"\\;{}]/g, ''))}',system-ui,sans-serif`;
    const paint = () => {
      const c = ds.colors, r = ds.radius; q('[data-slide]').innerHTML = slide(ds); q('.ca-dsl').innerHTML = ds.logo ? `<img src="${esc(ds.logo)}" alt="The logo">` : ''; q('.ca-dsl').hidden = !ds.logo; q('[data-d="nologo"]').hidden = !ds.logo;
      q('[data-sample]').innerHTML = `<div class="ca-dst" style="background:${c.bg};color:${c.ink}">${[[30, 'Headline', 1], [20, 'Section title', 1], [15, 'Body text reads like this, comfortably.', 0], [12, 'Small print and labels', 0]].map(([z, t, h]) => `<p style="font-size:${z}px;line-height:1.35;font-weight:${h ? 700 : 400};${fam(h ? ds.fonts.heading : ds.fonts.body)}">${t}</p>`).join('')}</div><div class="ca-dst ca-dsm" style="background:${c.surface};${fam(ds.fonts.body)}"><span style="background:${c.accent};color:${c.onAccent};border-radius:${r}px">Primary</span><span style="background:${c.bg};color:${c.ink};border-radius:${r}px;box-shadow:inset 0 0 0 1px ${c.muted}55">Secondary</span><div style="background:${c.bg};color:${c.ink};border-radius:${r}px"><b>Card title</b><small style="color:${c.muted}">Quiet text under it</small></div></div><div class="ca-dsk2">${COLORS.map(([k, l]) => `<div><i style="background:${c[k]}"></i><span>${l}</span><code>${c[k]}</code></div>`).join('')}</div>`;
    };
    typed = t => { dirty = true; if (t.dataset.c) { ds.colors[t.dataset.c] = t.value; t.parentElement.style.background = t.value; } else if (t.name === 'radius') { ds.radius = +t.value; t.nextElementSibling.textContent = t.value; } else if (t.name === 'heading' || t.name === 'body') ds.fonts[t.name] = t.value.trim(); else if (t.name) ds[t.name] = t.value; paint(); };
    on = async b => {
      const k = b.dataset.d; if (k === 'back') return void (await drop() && all()); if (k === 'nologo') { ds.logo = ''; dirty = true; return paint(); } if (k === 'use') return pick(start);
      if (k === 'logo') { const [f] = await pickFiles('image/png,image/jpeg,image/webp,image/svg+xml'); if (!f) return; if (f.size > 280000) return A.toast('This picture is too big. Use a logo of 280 KB or less.', 'neg'); ds.logo = `data:${f.type};base64,${await base64(f)}`; dirty = true; return paint(); }
      if (k === 'del') { if (await A.confirm({ title: `Delete ${start.name}?`, body: 'Projects that use it go back to the standard one. This cannot be undone.', yes: 'Delete', no: 'Cancel', danger: true }) && await A.act(b, () => api('/design-system/delete', { id: ds.id }), 'Deleted')) { await load().catch(() => {}); all(); } return; }
      if (k === 'export') return tokens(b, ds);
      if (k === 'save') { if (!ds.name?.trim()) { q('[name="name"]').focus(); return A.toast('Give it a name first', 'neg'); } const x = await A.act(b, async () => { const s = await api('/design-system', { ...ds, name: ds.name.trim() }); if (isNew && p) await use(pc, p, s); await load(); dirty = false; return s; }, isNew && p ? `This project uses ${ds.name.trim()} now` : 'Saved'); if (x && !gone) { if (isNew && p || p && chosen(p) === x.id) onPick?.(x); all(); } }
    };
    paint(); body.scrollTop = 0; if (own && !A.phone()) q('[name="name"]').focus();
  }
  const kebab = k => k.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
  function tokens(b, ds) {
    const n = (ds.name || 'design-system').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'design-system', H = ds.fonts.heading || 'Plus Jakarta Sans', T = ds.fonts.body || 'Plus Jakarta Sans', give = (name, text, type) => { saveBlob(new Blob([text], { type }), name); A.toast('Downloaded'); };
    listMenu(b, [{ label: 'CSS Variables', note: '.css', icon: 'code', run: () => give(n + '.css', `:root {\n${Object.entries(ds.colors).map(([k, v]) => `  --color-${kebab(k)}: ${v};`).join('\n')}\n  --font-heading: '${H}', sans-serif;\n  --font-body: '${T}', sans-serif;\n  --radius: ${ds.radius}px;\n}\n`, 'text/css') },
      { label: 'Tailwind', note: '.js', icon: 'code', run: () => give(`tailwind.${n}.js`, `/** @type {import('tailwindcss').Config} */\nexport default {\n  theme: {\n    extend: {\n      colors: ${JSON.stringify(ds.colors, null, 2).replace(/\n/g, '\n      ')},\n      fontFamily: { heading: ['${H}'], body: ['${T}'] },\n      borderRadius: { DEFAULT: '${ds.radius}px' }\n    }\n  }\n};\n`, 'text/javascript') },
      { label: 'Design Tokens', note: '.json', icon: 'list', run: () => give(n + '.tokens.json', JSON.stringify({ name: ds.name, colors: ds.colors, fonts: ds.fonts, radius: ds.radius, voice: ds.voice }, null, 2), 'application/json') }], { width: 220, alignLeft: false, label: 'Download' });
  }
  all();
}
