// Parts the three Agents pages share (boards "Apps10 aqeelOS Agents", 21 Dec 2026): where an agent keeps its files,
// reading and writing a text file through the engine, the status of an agent, the model's plain name and the
// "Showing <agent>" picker in the header bar that Memory and Files open with.
import { icon } from '../icons.js';
import { esc } from '../fmt.js';
import { arr } from './lib.js';
import { picOf, picTile, PALETTE, PIC_ICONS } from '../cues.js';
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : '');

const slash = s => String(s || '').replace(/\\/g, '/').replace(/\/+$/, '');
// the agent's own folder on the AI box: the main agent's is the engine's home, the others sit under profiles/
export const agentHome = (A, id) => slash(A.me.hermes_home || '~/.hermes') + (id && id !== 'default' ? '/profiles/' + id : '');
export const workspace = (A, id) => slash(A.me.workspaces || slash(A.me.home || '~') + '/workspaces') + '/' + id;
export const boxHome = A => slash(A.me.home || '~');

// the engine answers a read with a base64 data URL (or plain content from older engines)
export function dataText(u) {
  const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(u || ''); if (!m) return '';
  if (!m[1]) return decodeURIComponent(m[2]);
  const bin = atob(m[2]); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(b);
}
export async function readText(A, agent, path) {
  const f = await A.h('/files/read', agent, { q: { path } });
  return f?.content != null ? String(f.content) : dataText(f?.data_url);
}
export function writeText(A, agent, path, text) {
  const fd = new FormData();
  fd.append('path', path); fd.append('overwrite', 'true');
  fd.append('file', new Blob([text], { type: 'text/markdown' }), path.split('/').pop());
  return A.h('/files/upload-stream', agent, { body: fd });
}
// MEMORY.md and USER.md hold notes split by a line with only §
export const splitNotes = txt => String(txt || '').split(/\n?^\s*§\s*$\n?/m).map(s => s.trim()).filter(Boolean);
export const joinNotes = notes => notes.map(s => s.trim()).filter(Boolean).join('\n§\n');
export const byteLen = s => new TextEncoder().encode(s || '').length;

// "claude-opus-5-5" reads "Opus 5.5"
export const modelName = (m, opts) => {
  for (const p of arr(opts, 'providers')) for (const x of p.models || []) if ((x.id || x) === m && x.label) return x.label;
  return String(m || '').replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
};
export const providerName = (slug, opts) => arr(opts, 'providers').find(p => p.slug === slug)?.name || String(slug || '').replace(/-.*/, '').replace(/^./, c => c.toUpperCase());

// one status per agent, from the engine (running or not), its health and its setup
// tones: pos Online, cau a part is down (which one: "1 channel down", "Has a problem", "Setup not finished"), neg Could not start, grey Offline or Private
// eng is box-lib's agentState of the agent's engine: the same source and words as Health and Agents running
export function statusOf(p, acc, health, setup, eng) {
  const bad = health && health.ok === false && (health.problems || []).length, half = setup && (setup.failed || []).length;
  if (eng && !eng.run && eng.needs) return [eng.label, eng.tone, cap(eng.why) + '.'];
  if (eng?.busy) return [eng.label, eng.tone];
  if (eng && !eng.run) return [acc?.private ? 'Private' : eng.label, 'grey'];
  if (eng?.needs && !bad) return [eng.label, 'cau', 'It ' + eng.why + '.'];
  if (p.gateway_running === false && bad) return ['Could not start', 'neg', health.problems[0]?.title];
  if (bad || half) return [bad ? 'Has a problem' : 'Setup not finished', 'cau', bad ? health.problems[0]?.title : 'Setup is not finished.'];
  if (acc?.private) return ['Private', 'grey'];
  if (p.gateway_running === false) return ['Stopped', 'grey'];
  return ['Online', 'pos'];
}

// the "Showing Donna" picker: a button in the header bar with a menu of every agent the person may open
export function showingBtn(A, id) {
  return `<button class="btn ag-show" type="button" id="ag-show" aria-haspopup="menu" aria-expanded="false">${A.av(id, 20)}<span><span class="ag-show-k">Showing </span>${esc(A.agentName(id))}</span>${icon('down', 'chev')}</button>`;
}
export function wireShowing(A, root, list, cur, pick) {
  root.querySelector('#ag-show')?.addEventListener('click', e => A.popover(e.currentTarget, [
    { head: 'Agents' },
    ...list.map(a => ({ label: A.agentName(a), av: A.av(a, 20), note: a === 'default' ? 'Main agent' : A.agentTitle(a), on: a === cur, run: () => pick(a) })),
  ], { role: 'listbox' }));
}
// the agent a page shows: ?agent= in the address, then the last one picked, then the main agent
export function pickedAgent(A, list, key) {
  const u = new URLSearchParams(location.hash.split('?')[1] || '').get('agent');
  const s = u || localStorage.getItem('aq3-' + key + '-agent');
  return list.includes(s) ? s : list.includes('default') ? 'default' : list[0];
}
export const rememberAgent = (key, id) => localStorage.setItem('aq3-' + key + '-agent', id);

// ---------- pictures: a photo cropped to a 256 px square, or a drawn picture (pickPicture, at the end) ----------
// pick an image file, then drag it and zoom it inside a square; resolves with a 256 px JPEG blob, or null
export function pickPhoto(A) {
  return new Promise(done => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp,image/gif';
    inp.onchange = () => { const f = inp.files[0]; if (!f) return done(null); if (f.size > 15e6) { A.toast('That picture is over 15 MB. Pick a smaller one.', 'neg'); return done(null); } cropPhoto(A, f).then(done); };
    inp.click();
  });
}
function cropPhoto(A, file) {
  return new Promise(done => {
    const url = URL.createObjectURL(file); let out = null;
    const d = A.drawer({ title: 'Place the photo.', sub: 'Drag to move it. Use the slider or pinch to zoom.',
      body: `<div class="ag-crop"><div class="ag-crop-box"><img alt="The photo to place" draggable="false"></div><label class="field"><span>Zoom</span><input class="ag-zoom" type="range" min="1" max="4" step="0.01" value="1" aria-label="Zoom"></label></div>`,
      foot: `<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-dark" type="button" data-use>Use Photo</button>`,
      onClose: () => { URL.revokeObjectURL(url); done(out); } });
    const box = d.querySelector('.ag-crop-box'), img = box.querySelector('img'), zoom = d.querySelector('.ag-zoom');
    let z = 1, x = 0, y = 0, base = 1;
    const fit = () => { const s = box.clientWidth; base = Math.max(s / img.naturalWidth, s / img.naturalHeight); clamp(); paint(); };
    const clamp = () => { const s = box.clientWidth, w = img.naturalWidth * base * z, h = img.naturalHeight * base * z; x = Math.min(0, Math.max(s - w, x)); y = Math.min(0, Math.max(s - h, y)); };
    const paint = () => { img.style.width = img.naturalWidth * base * z + 'px'; img.style.transform = `translate(${x}px, ${y}px)`; };
    img.onload = () => { const s = box.clientWidth; base = Math.max(s / img.naturalWidth, s / img.naturalHeight); x = (s - img.naturalWidth * base) / 2; y = (s - img.naturalHeight * base) / 2; paint(); };
    img.onerror = () => { A.toast('That file is not a picture this browser can open.', 'neg'); A.closeDrawer(); };
    img.src = url;
    const pts = new Map(); let pinch = 0;
    box.addEventListener('pointerdown', e => { box.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); });
    box.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId); if (!p) return;
      if (pts.size === 2) { const [a, b] = [...pts.values()]; const dist = Math.hypot(a[0] - b[0], a[1] - b[1]); pts.set(e.pointerId, [e.clientX, e.clientY]); const [c, d2] = [...pts.values()]; const nd = Math.hypot(c[0] - d2[0], c[1] - d2[1]); if (pinch) { z = Math.min(4, Math.max(1, z * nd / dist)); zoom.value = z; } pinch = 1; }
      else { x += e.clientX - p[0]; y += e.clientY - p[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); }
      clamp(); paint();
    });
    const up = e => { pts.delete(e.pointerId); pinch = 0; };
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    zoom.addEventListener('input', () => { const s = box.clientWidth / 2, k = +zoom.value / z; x = s - (s - x) * k; y = s - (s - y) * k; z = +zoom.value; clamp(); paint(); });
    addEventListener('resize', fit, { once: true });
    d.querySelector('[data-use]').addEventListener('click', () => {
      const c = document.createElement('canvas'); c.width = c.height = 256; const s = box.clientWidth, k = 256 / s;
      c.getContext('2d').drawImage(img, x * k, y * k, img.naturalWidth * base * z * k, img.naturalHeight * base * z * k);
      c.toBlob(b => { out = b; A.closeDrawer(); }, 'image/jpeg', 0.9);
    });
  });
}
// the agent's internal name from the name people see: "Sari's helper" reads "saris-helper"
export const slugOf = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
export const NAME_OK = /^[a-z0-9][a-z0-9_-]{0,63}$/;

// ---------- a drawn picture (round 5): a line icon on a colour, both picked here; resolves { pic }, { photo: true } or null ----------
export function pickPicture(A, { name, pic, photo, id }) {
  return new Promise(done => {
    let cur = picOf(id || name, pic);
    if (cur.auto) cur = { ...cur, auto: false };
    const scrim = document.createElement('div'); scrim.className = 'scrim top';
    const box = document.createElement('div'); box.className = 'dialog wide ag-pick'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', `Pick a picture for ${name}.`);
    const icons = () => PIC_ICONS.map(i => `<button type="button" class="ag-pick-i" data-i="${i}" aria-pressed="${i === cur.icon}" aria-label="${esc(i.replace(/-\d$/, '').replace(/-/g, ' '))}">${picTile({ icon: i, color: i === cur.icon ? cur.color : 'slate' }, 32)}</button>`).join('');
    const swatches = () => Object.entries(PALETTE).map(([k, [l, a, b]]) => `<button type="button" class="ag-pick-c" data-c="${k}" aria-pressed="${k === cur.color}" aria-label="${l}" title="${l}" style="--a:${a};--b:${b}">${k === cur.color ? icon('check') : ''}</button>`).join('');
    const paint = () => {
      box.innerHTML = `<div class="ag-pick-top">${picTile(cur, 64)}<span class="two"><h3>${esc(`Pick a picture for ${name}.`)}</h3><p>${esc(photo ? 'A picture replaces the photo.' : 'It shows next to its name everywhere in aqeelOS.')}</p></span></div>
        <div class="ag-pick-l">Icon.</div><div class="ag-pick-grid" role="group" aria-label="Icon">${icons()}</div>
        <div class="ag-pick-l">Colour.</div><div class="ag-pick-sw" role="group" aria-label="Colour">${swatches()}</div>
        <div class="dialog-acts"><button class="btn" type="button" data-photo>${icon('upload')}<span>Upload a Photo</span></button><span class="grow"></span><button class="btn" type="button" data-no>Cancel</button><button class="btn btn-dark" type="button" data-yes>Save Picture</button></div>`;
    };
    const end = v => { scrim.remove(); box.remove(); removeEventListener('keydown', key, true); done(v); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); end(null); } };
    addEventListener('keydown', key, true);
    scrim.addEventListener('click', () => end(null));
    box.addEventListener('click', e => {
      const i = e.target.closest('[data-i]'), c = e.target.closest('[data-c]');
      if (i) { cur = { ...cur, icon: i.dataset.i }; paint(); box.querySelector(`[data-i="${i.dataset.i}"]`).focus(); return; }
      if (c) { cur = { ...cur, color: c.dataset.c }; paint(); box.querySelector(`[data-c="${c.dataset.c}"]`).focus(); return; }
      if (e.target.closest('[data-photo]')) return end({ photo: true });
      if (e.target.closest('[data-no]')) return end(null);
      if (e.target.closest('[data-yes]')) return end({ pic: cur.icon + ':' + cur.color });
    });
    paint(); document.body.append(scrim, box); box.querySelector('[aria-pressed="true"]')?.focus();
  });
}
