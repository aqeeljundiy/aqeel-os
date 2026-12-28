// What is picked in a design, in the column beside it (board "design"): its place, text, colours, border, shadow and space inside.
// The page does the change (code/preview-edit.js); this shows the values and sends the new ones. Also the list of layers.
import { esc } from '../fmt.js';
import { icon } from '../icons.js';
import { btn } from '../ui.js';
import { listMenu } from './chat-ui.js';
import { ib } from './code-ui.js';
import { svg, AL, TA } from './code-art-open.js';

const FONTS = ['Plus Jakarta Sans', 'Inter', 'Arial', 'Helvetica', 'Georgia', 'Times New Roman', 'Verdana', 'Trebuchet MS', 'Courier New'];
const WEIGHT = [['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold']];
const SHADOW = [['', 'As designed'], ['none', 'None'], ['0 1px 3px rgba(0,0,0,.12)', 'Soft'], ['0 6px 20px rgba(0,0,0,.14)', 'Medium'], ['0 18px 48px rgba(0,0,0,.22)', 'Strong']];
const ITEMS = [['', 'Auto'], ['flex-start', 'Start'], ['center', 'Middle'], ['flex-end', 'End'], ['stretch', 'Fill']], SPREAD = [['', 'Auto'], ['flex-start', 'Start'], ['center', 'Middle'], ['flex-end', 'End'], ['space-between', 'Spread out']];
export const hex = c => { const m = String(c).match(/[\d.]+/g); return m?.length >= 3 ? '#' + m.slice(0, 3).map(n => Math.round(+n).toString(16).padStart(2, '0')).join('') : ''; };
// a part without words or a name of its own is called what it is
export const plainName = (l, empty) => (empty && /^(div|span|section)\b/.test(l) ? 'Shape' : /^(img|picture)\b/.test(l) ? 'Picture' : /^svg\b/.test(l) ? 'Drawing' : /^video\b/.test(l) ? 'Video' : /^(input|textarea|select)\b/.test(l) ? 'Field' : /^(div|section|main|header|footer|nav|article|aside|ul|ol|form|table|figure|span|a|button)( \.[\w-]+)?$/.test(l) ? 'Group' : l);
const none = c => /rgba\(.*,\s*0\)|transparent/.test(String(c)), px = v => { const n = parseFloat(v); return Number.isFinite(n) ? Math.round(n) : ''; };

// host: the scrolling part of the column. o: { colors(): the first colours to offer, picture(): swap the picture }
export function inspector(host, post, o) {
  let items = [], key = ''; const f = {}, style = (styles, k) => post({ cba: 'style', styles, key: k });
  const num = (k, label, min = 0, max = 4000) => `<label class="ca-fld"><span>${label}</span><input class="input" type="number" inputmode="numeric" data-f="${k}" min="${min}" max="${max}"></label>`, pick = (k, label) => `<button type="button" class="input cn-sel" data-p="${k}" aria-haspopup="menu" aria-expanded="false" aria-label="${label}"><span></span>${icon('down', 'chev')}</button>`;
  const colour = (k, label, no) => `<div class="ca-crow"><span>${label}</span><div class="cn-sw ca-sws" data-cl="${k}"></div>${no ? btn('None', { kind: 'ghost', attrs: `data-none="${k}"` }) : ''}</div>`, sec = (h, x) => `<section class="cn-insp"><h4>${h}</h4>${x}</section>`, one = () => (items.length === 1 ? items[0] : null);
  const isText = () => items.some(i => i.text && i.tag !== 'img') || /^(p|h\d|span|a|li|button|label|strong|em|small|td|th|blockquote)$/.test(one()?.tag || '');
  function build() {
    const x = one(), s = items[0].st, flex = x && /flex/.test(s.display), box = x && /flex|grid/.test(s.display), al = Object.keys(AL).slice(0, 6).concat(items.length > 2 ? ['dist-h', 'dist-v'] : []), bt = (how, a) => `<button class="icbtn" type="button" data-${a}="${how}" aria-label="${AL[how][0]}" title="${AL[how][0]}">${svg(AL[how][1])}</button>`;
    host.innerHTML = sec('Position', `<div class="ca-arow">${al.map(k => bt(k, 'al')).join('')}</div>${x ? `<div class="cn-duo">${num('x', 'X', -9999, 9999)}${num('y', 'Y', -9999, 9999)}${num('w', 'Width', 1, 9999)}${num('h', 'Height', 1, 9999)}</div>` : ''}<div class="ca-arow">${bt('front', 'or')}${bt('back', 'or')}</div>`)
      + (isText() ? sec('Text', `${x?.text != null ? '<textarea class="input" rows="2" data-f="text" aria-label="The words"></textarea>' : ''}<div class="cn-duo">${pick('font', 'Font')}${pick('weight', 'Weight')}${num('size', 'Size', 4, 400)}${num('line', 'Line', 4, 600)}</div><div class="ca-arow">${Object.entries(TA).map(([v, [l, d]]) => `<button class="icbtn" type="button" data-ta="${v}" aria-label="${l}" title="${l}" aria-pressed="false">${svg(d)}</button>`).join('')}</div>`) : '')
      + sec('Colour', (isText() ? colour('color', 'Text') : '') + colour('bg', 'Fill', true))
      + (items.some(i => i.image) ? sec('Picture', `<div class="cn-row0">${btn('Replace the Picture', { icon: 'image', attrs: 'data-pic' })}</div>`) : '')
      + sec('Spacing inside', `<div class="cn-duo">${num('padY', 'Top', 0, 400)}${num('padX', 'Sides', 0, 400)}${box ? num('gap', 'Between', 0, 400) : ''}${flex ? pick('dir', 'Direction') : ''}${box ? pick('ai', 'Line up the parts') + pick('jc', 'Spread the parts') : ''}</div>`)
      + sec('Border and shadow', `<div class="cn-duo">${num('bw', 'Border', 0, 64)}${num('radius', 'Corners', 0, 999)}${pick('shadow', 'Shadow')}${num('opacity', 'Opacity', 0, 100)}</div>${colour('bc', 'Border')}`);
    for (const k of Object.keys(f)) delete f[k]; host.querySelectorAll('[data-f],[data-p],[data-cl]').forEach(e => { f[e.dataset.f || e.dataset.p || e.dataset.cl] = e; }); host.scrollTop = 0;
  }
  const say = (k, list, v, or, pre = '') => { if (f[k]) { const x = list.find(l => (Array.isArray(l) ? l[0] : l) === v); f[k].v = v; f[k].querySelector('span').textContent = pre + (x ? (Array.isArray(x) ? x[1] : x) : or); } };
  function swatches(k, now) {
    const box = f[k]; if (!box) return; const cur = none(now) ? '' : hex(now), l = [...new Set([...(cur && !o.colors().includes(cur) ? [cur] : []), ...o.colors()])].slice(0, k === 'bg' ? 5 : 7), h = l.map(c => `<button type="button" style="background:${c}" data-c="${c}" class="${c === cur ? 'on' : ''}" aria-label="${c}" title="${c}" aria-pressed="${c === cur}"></button>`).join('') + `<label class="ca-any" title="Another colour"><input type="color" value="${cur || '#ffffff'}" aria-label="Another colour">${icon('plus')}</label>`;
    if (box.contains(document.activeElement) && document.activeElement.type === 'color') return; if (box.h !== h) box.innerHTML = box.h = h;
  }
  function update() {
    const x = one(), s = items[0].st, set = (k, v) => { if (f[k] && document.activeElement !== f[k] && v != null) f[k].value = v; };
    if (x) for (const k of ['x', 'y', 'w', 'h']) set(k, px(x[k])); if (x?.text != null) set('text', x.text); const fam = String(s.fontFamily).split(',')[0].replace(/["']/g, '').trim();
    set('size', px(s.fontSize)); set('line', px(s.lineHeight) || Math.round(parseFloat(s.fontSize) * 1.2) || ''); set('padY', px(s.padding)); set('padX', px(s.paddingX ?? s.padding)); set('gap', px(s.gap) || 0); set('bw', px(s.borderWidth) || 0); set('radius', px(s.radius) || 0); set('opacity', Math.round(Number(s.opacity) * 100));
    say('font', FONTS, fam, fam || 'Font'); say('weight', WEIGHT, String(s.fontWeight), 'Weight'); say('dir', [['row', 'Across'], ['column', 'Down']], s.direction, s.direction); say('ai', ITEMS, s.alignItems, 'Auto', 'Line up: '); say('jc', SPREAD, s.justify, 'Auto', 'Spread: '); say('shadow', [], '', s.shadow === 'none' ? 'No shadow' : 'Shadow');
    swatches('color', s.color); swatches('bg', s.background); swatches('bc', s.borderColor); if (f.bc) f.bc.parentElement.hidden = !px(s.borderWidth); const a = s.textAlign === 'start' ? 'left' : s.textAlign; host.querySelectorAll('[data-ta]').forEach(b => { b.classList.toggle('cn-on', b.dataset.ta === a); b.setAttribute('aria-pressed', b.dataset.ta === a); });
  }
  const paint = (k, c) => { if (k === 'color') style({ color: c }, 'color'); if (k === 'bg') style({ 'background-color': c }, 'bg'); if (k === 'bc') style({ border: `${f.bw.value || 1}px solid ${c}` }, 'border'); };
  host.addEventListener('input', e => {
    const t = e.target, k = t.dataset.f, v = t.value; if (t.type === 'color') return paint(t.closest('[data-cl]').dataset.cl, v); if (k === 'text') return post({ cba: 'style', styles: {}, text: v, key: 'text' }); if (v === '' || 'xywh'.includes(k)) return;
    if (k === 'size') style({ 'font-size': v + 'px' }, 'fs'); if (k === 'line') style({ 'line-height': v + 'px' }, 'lh'); if (k === 'padY') style({ 'padding-top': v + 'px', 'padding-bottom': v + 'px' }, 'pad'); if (k === 'padX') style({ 'padding-left': v + 'px', 'padding-right': v + 'px' }, 'padx'); if (k === 'gap') style({ gap: v + 'px' }, 'gap'); if (k === 'radius') style({ 'border-radius': v + 'px' }, 'radius');
    if (k === 'opacity') style({ opacity: String(Math.min(100, Math.max(0, v)) / 100) }, 'opacity'); if (k === 'bw') { f.bc.parentElement.hidden = !+v; style({ border: +v ? `${v}px solid ${f.bc.querySelector('.on')?.dataset.c || hex(items[0].st.borderColor) || '#000000'}` : 'none' }, 'border'); }
  });
  host.addEventListener('change', e => { const k = e.target.dataset.f; if (k && k.length === 1 && 'xywh'.includes(k) && e.target.value !== '') post({ cba: 'box', [k]: Number(e.target.value) }); });
  host.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.type === 'number') e.target.dispatchEvent(new Event('change', { bubbles: true })); });
  host.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset; if (d.al) return post({ cba: 'align', how: d.al }); if (d.or) return post({ cba: 'order', how: d.or }); if (d.ta) return style({ 'text-align': d.ta }); if (d.c) return paint(b.closest('[data-cl]').dataset.cl, d.c); if (d.none) return style({ 'background-color': 'transparent' }); if ('pic' in d) return o.picture();
    const menu = (list, run) => listMenu(b, list.map(l => (Array.isArray(l) ? l : [l, l])).map(([v, l]) => ({ label: l, on: v === b.v, run: () => run(v) })), { label: b.getAttribute('aria-label') });
    if (d.p === 'font') menu(FONTS, v => style({ 'font-family': `"${v}",system-ui,sans-serif` })); if (d.p === 'weight') menu(WEIGHT, v => style({ 'font-weight': v })); if (d.p === 'shadow') menu(SHADOW, v => style({ 'box-shadow': v })); if (d.p === 'dir') menu([['row', 'Across'], ['column', 'Down']], v => style({ 'flex-direction': v })); if (d.p === 'ai') menu(ITEMS, v => style({ 'align-items': v })); if (d.p === 'jc') menu(SPREAD, v => style({ 'justify-content': v }));
  });
  return { set(list) { items = list; const k = list.map(i => i.id).join(); if (!list.length) { key = ''; host.innerHTML = ''; return; } if (k !== key) { key = k; build(); } update(); } };
}

// every part of the design as a list: press one to pick it, drag it to move it before or after another
export function layers(host, post, close) {
  let list = [], on = [], drag = null; host.innerHTML = `<div class="cn-sh"><b>Layers</b>${ib('x', 'Close the layers', '', 'data-x')}</div><div class="ca-lys" role="tree" aria-label="Layers"></div>`; const box = host.lastChild, id = e => e.target.closest?.('[data-id]'), marks = () => box.querySelectorAll('.before,.after').forEach(x => x.classList.remove('before', 'after'));
  host.querySelector('[data-x]').onclick = close; const of = t => (t === 'frame' ? 'expand' : /^(p|h\d|span|a|li|strong|em|label|button)$/.test(t) ? 'text' : t === 'img' ? 'image' : 'shape');
  const draw = () => { const h = list.map(l => `<button type="button" class="ca-ly${on.includes(l.id) ? ' on' : ''}" role="treeitem" data-id="${l.id}" data-tag="${l.tag}" draggable="${l.tag !== 'frame'}" aria-selected="${on.includes(l.id)}" style="padding-left:${8 + Math.min(6, l.depth) * 12}px">${icon(of(l.tag))}<span>${esc(plainName(l.label, l.kids === 0 || l.kids === false))}</span></button>`).join('') || '<p class="cn-nop">Nothing on this page yet</p>'; if (box.h !== h) { box.innerHTML = box.h = h; box.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); } };
  box.addEventListener('click', e => { const b = id(e); if (!b) return; const n = +b.dataset.id; post({ cba: 'select', ids: e.shiftKey ? [...new Set([...on, n])] : [n] }); on = e.shiftKey ? [...on, n] : [n]; draw(); }); box.addEventListener('mouseover', e => { const b = id(e); post({ cba: 'hover', id: b ? +b.dataset.id : null }); }); box.addEventListener('mouseleave', () => post({ cba: 'hover', id: null }));
  box.addEventListener('dragstart', e => { const b = id(e); if (!b) return; drag = b; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); }); box.addEventListener('dragover', e => { const b = id(e); marks(); if (!drag || !b || b === drag || b.dataset.tag === 'frame') return; e.preventDefault(); const r = b.getBoundingClientRect(); b.classList.add(e.clientY > r.top + r.height / 2 ? 'after' : 'before'); });
  box.addEventListener('drop', e => { const b = box.querySelector('.before,.after'); if (!drag || !b) return; e.preventDefault(); post({ cba: 'reorder', id: +drag.dataset.id, target: +b.dataset.id, after: b.classList.contains('after') }); }); box.addEventListener('dragend', () => { drag = null; marks(); });
  return { set(l, sel) { if (l) list = l; if (sel) on = sel; draw(); } };
}
