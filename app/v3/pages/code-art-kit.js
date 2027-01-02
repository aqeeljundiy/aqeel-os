// What every artifact page needs from its project: the kinds and their icons, the files (read, save, pictures as addresses this
// page can show), and a small copy of a chart as a picture. An artifact is a folder outputs/<slug>/ with output.json (kind, title,
// entry) on the person's computer; code/outputs.mjs lists them, code/workspace-api.mjs has the routes.
import { fileCheck, fileEdit, newFile } from './code-edit.js';
import { C } from './code-api.js';
import { chartSvg, dsStyle, DEFAULT_DS } from './code-deck-render.js';
import { saveAs } from './code-ui.js';

export const KIND = {
  deck: { ic: 'slides', name: 'Slides', one: 'Slides' }, doc: { ic: 'doc', name: 'Documents', one: 'Document' }, research: { ic: 'search', name: 'Research', one: 'Research' },
  design: { ic: 'image', name: 'Designs', one: 'Design' }, data: { ic: 'chart', name: 'Charts', one: 'Chart' }, media: { ic: 'play', name: 'Pictures and videos', one: 'Pictures and videos' }, task: { ic: 'check', name: 'Tasks', one: 'Task' },
};
export const kindOf = o => KIND[o.kind] || KIND.design;
// which editor opens it: the kind says what it is, the file what it is made of
export const typeOf = o => (o.kind === 'deck' ? 'deck' : /\.md$/i.test(o.entry) ? 'doc' : o.kind === 'data' ? 'data' : o.kind === 'media' ? 'media' : 'design');
export const HERE_ONLY = 'Only on the computer itself';
export const isPic = n => /\.(png|jpe?g|webp|gif|avif)$/i.test(n), isVideo = n => /\.(mp4|webm)$/i.test(n);
export const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => no(Error('The file could not be read')); r.readAsDataURL(blob); });
export const pickFiles = (accept, multiple = false) => new Promise(ok => { const f = Object.assign(document.createElement('input'), { type: 'file', accept, multiple }); f.onchange = () => ok([...f.files]); f.oncancel = () => ok([]); f.click(); });
export const saveBlob = (blob, name) => { const u = URL.createObjectURL(blob); saveAs(u, name); setTimeout(() => URL.revokeObjectURL(u), 5000); };
export const PICS = 'image/png,image/jpeg,image/webp,image/gif';

// the files of the project a tab is about. ctx is the panel's (its computer and project are read when they are used)
export function kit(ctx) {
  const pid = ctx.p.id, urls = new Map(), old = []; let told = 0;
  const api = (route, body, o) => C.api(ctx.pc, route, body, o), Q = more => '?' + new URLSearchParams({ projectId: pid, ...more });
  const K = {
    pid, api, Q, onpic: null,
    list: async () => (await api('/outputs' + Q())).outputs,
    systems: async () => (K.dss = (await api('/design-systems')).designSystems),
    dss: null,
    ds: () => (K.dss || []).find(d => d.id === ctx.p?.settings?.designSystem) || K.dss?.[0] || DEFAULT_DS,
    source: path => api('/file' + Q({ path })),
    read: async path => (await K.source(path)).content,
    edit: (path, source) => fileEdit(api, pid, path, source),
    async meta(path, or = {}) {
      const source = await fileCheck(api, pid, path) === null ? { revision: null } : await K.source(path);
      return { value: source.revision === null ? or : JSON.parse(source.content), edit: K.edit(path, source), source };
    },
    // Editor reads stay separate from card previews. Only known() adopts a read, even after a background refresh.
    editor() {
      const reads = new Map();
      return { ...K, async read(path) { const x = await K.source(path); reads.set(path, x); return x.content; },
        accepted(path, text, source) { const x = reads.get(path); return K.edit(path, source || (x?.content === text ? x : { content: text })); } };
    },
    retry(path, e, again) {
      const changed = /changed|read .*again/i.test(e.message);
      ctx.A.toast(e.message || 'This could not be saved', 'neg', changed ? { label: 'Read again', run: () => ctx.A.act(null, async () => {
        const disk = await K.read(path);
        await ctx.A.confirm({ title: 'Copy on the computer', body: 'Your edits are still open. Copy what you need before reopening the file.', list: [['doc', disk]], yes: 'Close', no: 'Back', danger: false });
      }) } : { label: 'Try Again', run: again });
    },
    json: async (path, or = null) => { try { return JSON.parse(await K.read(path)); } catch (e) { return or; } },
    asset: async (path, blob) => (await newFile(api, pid, path, { data: await base64(blob) })).path,
    // a picture picked on this device goes into the artifact's own folder, under a name that is free
    async add(o, file, folder = 'images') { const name = `${folder}/${Date.now().toString(36)}-${file.name.toLowerCase().replace(/[^a-z0-9.]+/g, '-').slice(-40)}`; await K.asset(`outputs/${o.slug}/${name}`, file); return name; },
    files: async () => (await api('/files' + Q())).files,
    // an address for a picture of the project; pic() answers at once ('' until it is here, then onpic() says to draw again)
    url(path) { let u = urls.get(path); if (!u) { u = {}; urls.set(path, u); u.p = C.blob(ctx.pc, '/raw' + Q({ path })).then(x => { u.url = x; return u; }); u.p.catch(() => {}); } return u.p; },
    pic(path) { const u = urls.get(path); if (!u) K.url(path).catch(() => {}).then(() => { clearTimeout(told); told = setTimeout(() => K.onpic?.(), 60); }); return u?.url || ''; },
    // files were changed: ask for the pictures again when they are next drawn (the addresses now on screen stay good)
    fresh() { for (const u of urls.values()) if (u.url) old.push(u.url); urls.clear(); },
    leave() { K.fresh(); for (const u of old) URL.revokeObjectURL(u); old.length = 0; },
  };
  return K;
}
// a path inside an artifact's folder, or '' when it points outside of it
export const inside = (o, src) => (/^[\w][\w./ -]*$/.test(String(src || '')) && !src.includes('..') ? `outputs/${o.slug}/${src}` : '');

// ---------- charts ----------
export const chartsOf = async (K, o) => { const l = await K.json(`outputs/${o.slug}/charts.json`, []); return Array.isArray(l) ? l : []; };
// a chart as a picture file, drawn from its numbers in the colours of the design system
export function chartPng(c, ds) {
  const art = document.createElement('div'); art.style.cssText = dsStyle(ds) + ';position:fixed;left:-9999px;top:0;width:800px'; art.innerHTML = chartSvg(c); document.body.append(art);
  const svg = art.querySelector('svg'); if (!svg) { art.remove(); return false; }
  const x = svg.cloneNode(true), cs = getComputedStyle(art), muted = cs.getPropertyValue('--ds-muted').trim() || '#646875';
  x.querySelectorAll('[fill^="var("],[stroke^="var("]').forEach(n => { for (const a of ['fill', 'stroke']) { const v = n.getAttribute(a); if (v?.startsWith('var(')) n.setAttribute(a, cs.getPropertyValue(v.slice(4, -1)).trim() || '#0158cb'); } });
  x.querySelectorAll('text').forEach(n => { n.setAttribute('fill', muted); n.setAttribute('font-family', 'Arial, sans-serif'); n.setAttribute('font-size', '18'); }); x.querySelectorAll('.s-axis').forEach(n => n.setAttribute('stroke', muted)); art.remove();
  const img = new Image(); img.onload = () => { const cv = document.createElement('canvas'); cv.width = 1600; cv.height = 880; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1600, 880); g.drawImage(img, 0, 0, 1600, 880); cv.toBlob(b => saveBlob(b, (c.title || 'chart').replace(/[^\p{L}\p{N} _-]/gu, '').trim() + '.png')); };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(x)); return true;
}

// ---------- tables ----------
export function parseCsv(text) {
  const s = String(text || '').replace(/^\uFEFF/, ''), rows = [], first = s.split('\n', 1)[0], sep = first.includes('\t') && !first.includes(',') ? '\t' : !first.includes(',') && first.includes(';') ? ';' : ','; let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"' && !cell) q = true; else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return Object.assign(rows.filter(r => r.some(v => v !== '')), { sep });
}
export const toCsv = (rows, sep = ',') => rows.map(r => r.map(c => { const v = String(c ?? ''); return /[",;\t\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(sep)).join('\n') + '\n';
