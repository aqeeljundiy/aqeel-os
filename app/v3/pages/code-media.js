// Pictures and videos: the media library of a project (board "media") and the editor of an artifact that is made of them. A picture is
// cropped, made larger or freed from a plain background here in the browser and saved beside the original, which stays as it is.
import { esc } from '../fmt.js';
import { icon } from '../icons.js';
import { btn, skLines } from '../ui.js';
import { listMenu, lightbox, copy, clockDur } from './chat-ui.js';
import { ib, mid, win, col } from './code-ui.js';
import { pickFiles, inside, isPic, isVideo, saveBlob, PICS } from './code-art-kit.js';
import { toolbar } from './code-art-open.js';

const nameOf = p => p.split('/').pop().replace(/\.\w+$/, ''), bare = p => p.replace(/\.[a-z0-9]+$/i, '');
const load = url => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(Error('The picture could not be opened')); i.src = url; });
const toBlob = cv => new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(Error('The picture could not be made'))), 'image/png'));
const RATIO = { square: 1, portrait: 4 / 5, wide: 16 / 9 };

// ---------- changing a picture: each makes a new file and answers its path ----------
async function edit(K, path, how) {
  const img = await load((await K.url(path)).url), w = img.naturalWidth, h = img.naturalHeight, r = RATIO[how]; let sx = 0, sy = 0, sw = w, sh = h;
  if (r) { if (w / h > r) { sw = Math.round(h * r); sx = Math.round((w - sw) / 2); } else { sh = Math.round(w / r); sy = Math.round((h - sh) / 2); } }
  const k = how === 'upscale' ? 2 : 1; if (sw * sh * k * k > 40e6) throw Error('This picture is too large to change here'); const cv = document.createElement('canvas'); cv.width = sw * k; cv.height = sh * k;
  const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height); return K.asset(`${bare(path)}-${how}.png`, await toBlob(cv));
}
// the plain colour around it goes: from the edges inwards, as long as the colour stays the same
async function cutOut(K, path) {
  const img = await load((await K.url(path)).url), w = img.naturalWidth, h = img.naturalHeight; if (w * h > 16e6) throw Error('This picture is too large to change here');
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, w, h), p = d.data, at = (x, y) => (y * w + x) * 4, edge = [];
  for (let x = 0; x < w; x += Math.max(1, w >> 6)) edge.push(at(x, 0), at(x, h - 1)); for (let y = 0; y < h; y += Math.max(1, h >> 6)) edge.push(at(0, y), at(w - 1, y));
  const bg = [0, 1, 2].map(c => edge.map(i => p[i + c]).sort((a, b) => a - b)[edge.length >> 1]), T = 12, S = 18, seen = new Uint8Array(w * h), stack = []; let gone = 0;
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const k = stack.pop(); if (seen[k]) continue; seen[k] = 1; const i = k * 4, far = Math.hypot(p[i] - bg[0], p[i + 1] - bg[1], p[i + 2] - bg[2]); if (far > T + S) continue;
    p[i + 3] = far <= T ? 0 : Math.round(p[i + 3] * (far - T) / S); gone++; if (far > T) continue; const x = k % w; if (x > 0) stack.push(k - 1); if (x < w - 1) stack.push(k + 1); if (k >= w) stack.push(k - w); if (k < w * (h - 1)) stack.push(k + w);
  }
  // the edge of a picture on a plain ground is empty now, but for the few places where the subject runs out of it. Many pieces left: it was a pattern
  let bits = 0, was = false; const kept = k => p[k * 4 + 3] > 40, step = k => { const now = kept(k); if (now && !was) bits++; was = now; };
  for (let x = 0; x < w; x++) step(x); for (let y = 0; y < h; y++) step(y * w + w - 1); for (let x = w - 1; x >= 0; x--) step((h - 1) * w + x); for (let y = h - 1; y >= 0; y--) step(y * w);
  if (gone < w * h * .02 || bits > 6) return null; g.putImageData(d, 0, 0); return K.asset(`${bare(path)}-no-background.png`, await toBlob(cv));
}
const AI = {
  bg: n => `Remove the background of ${n} (use a connected image tool if one is available) and save it as a new PNG next to it.`,
  more: n => `Make three variations of the image ${n} with a connected image tool (keep its subject, try different angles, light or backgrounds), save them next to it with -v1, -v2, -v3 in the names, and show them to me. If no image tool is connected, say so and suggest which tool to connect.`,
};

// the buttons under a picked file and what they do. made(path): a new file is there. S: { ask(text), tell(text) }
const acts = (p, ai = true) => (isVideo(p) ? btn('Cut a Part', { attrs: 'data-m="trim"' }) : `${btn('Crop', { attrs: 'data-m="crop" aria-haspopup="menu" aria-expanded="false"' })}${btn('Take Away the Background', { attrs: 'data-m="bg"' })}${btn('Make It Larger', { attrs: 'data-m="upscale"' })}`) + (ai ? btn('Ask for a Change', { attrs: 'data-m="ask"' }) : '') + ib('more', 'More', '', 'data-m="more" aria-haspopup="menu" aria-expanded="false"');
function doer(T, S, made) {
  const { ctx, K } = T, A = ctx.A, off = () => !ctx.pc?.on && (A.toast('The computer is off, so this cannot be done now', 'neg'), true);
  const make = async (b, fn, done) => { if (off()) return; const p = await A.act(b, fn, done); if (p) made(p); return p; };
  const D = {
    async run(what, b, p, o) {
      if (what === 'crop') return listMenu(b, [['square', 'Square', '1:1'], ['portrait', 'Portrait', '4:5'], ['wide', 'Wide', '16:9']].map(([k, l, n]) => ({ label: l, note: n, icon: 'expand', run: () => make(b, () => edit(K, p, k), 'Saved as a new picture') })), { width: 200, label: 'Crop' });
      if (what === 'upscale') return make(b, () => edit(K, p, 'upscale'), 'Saved as a new picture, twice as large');
      if (what === 'bg') { if (off()) return; const r = await A.act(b, async () => await cutOut(K, p) || 'none'); if (r === 'none') { if (await A.confirm({ title: 'Ask Code to take it away?', body: 'This picture has no plain colour around it, so it cannot be cut out here. Code can do it with a connected picture tool.', yes: 'Ask Code', no: 'Cancel', danger: false })) S.tell(AI.bg(p)); } else if (r) { A.toast('Saved as a new picture without its background'); made(r); } return; }
      if (what === 'ask') return S.ask(`Change ${p}: `); if (what === 'trim') return trim(T, p, o, made);
      if (what === 'more') return listMenu(b, [
        { label: 'Look at It Large', icon: 'expand', run: () => D.look(p) }, { label: 'Use in My Message', icon: 'chat', run: () => T.toBox(`Use the ${isVideo(p) ? 'video' : 'image'} ${p} `, S.E) }, { label: 'Copy the Path', icon: 'copy', run: () => copy(A, p, 'Path copied') }, { label: 'Download', icon: 'download', run: async () => { const u = await A.act(null, () => K.url(p)); if (u) saveBlob(await (await fetch(u.url)).blob(), p.split('/').pop()); } },
        ...(isPic(p) ? ['-', { label: 'Take Away the Background With Code', icon: 'sparkle', disabled: off0(ctx), run: () => S.tell(AI.bg(p)) }, { label: 'Make 3 Variations', icon: 'layers', disabled: off0(ctx), run: () => S.tell(AI.more(p)) }] : []),
        '-', { label: 'Delete', icon: 'trash', danger: true, disabled: off0(ctx), run: async () => { const check = await A.act(null, () => K.api('/files' + K.Q({ check: p })));
          if (!check?.safety || !check.revision) return A.toast('Check the file and update Code on the computer before deleting.', 'neg');
          if (!await A.confirm({ title: `Delete ${p.split('/').pop()}?`, body: 'A copy stays in Versions. Pages and slides that show it will miss it.', yes: 'Delete', no: 'Cancel', danger: true })) return; if (await A.act(null, () => K.api('/file/delete', { projectId: K.pid, path: p, expected: check.revision }), 'Deleted')) made(null); } },
      ], { width: 312, alignLeft: false, label: nameOf(p) });
    },
    async look(p) { const u = await A.act(null, () => K.url(p)); if (u) isVideo(p) ? video(p, u.url) : lightbox([{ url: u.url, name: p.split('/').pop() }]); },
    async add(folder) {
      if (off()) return; const l = await pickFiles(PICS + ',video/mp4,video/webm', true); let last = null;
      for (const f of l) { const v = /^video/.test(f.type); if (f.size > (v ? 9e6 : 8e6)) { A.toast(`${f.name} is larger than ${v ? 9 : 8} MB, so it was not added`, 'neg'); continue; } const p = await A.act(null, () => K.asset(`${folder}/${f.name.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^[.-]+/, '')}`, f)); if (p) last = p; }
      if (last) made(last);
    },
  };
  return D;
}
const off0 = ctx => !ctx.pc?.on;
const video = (p, url) => win({ title: nameOf(p), body: `<video class="ca-vid" src="${url}" controls autoplay playsinline></video>`, acts: btn('Close', { kind: 'dark', attrs: 'data-no' }), width: 720 });

// cut a part out of a video: pick the start and the end; the part is played once and recorded, so it takes as long as it lasts
async function trim(T, p, o, made) {
  const { ctx, K } = T, A = ctx.A, u = await A.act(null, () => K.url(p)); if (!u) return; const t1 = x => (Math.round(x * 10) / 10).toFixed(1) + ' s'; let stop = false;
  win({ title: `Cut a part of ${nameOf(p)}`, width: 640, onClose: () => { stop = true; }, body: `<video class="ca-vid" src="${u.url}" controls playsinline></video>${col(`<label class="field"><span>Start</span><input type="range" class="ca-range" min="0" step="0.1" name="a"></label><label class="field"><span>End</span><input type="range" class="ca-range" min="0" step="0.1" name="b"></label><p class="cn-p1 num" data-say></p>`)}`,
    acts: btn('Cancel', { kind: 'ghost', attrs: 'data-no' }) + btn('Save the Part', { kind: 'dark', attrs: 'data-ok disabled' }), wire(box, end) {
      const v = box.querySelector('video'), a = box.querySelector('[name=a]'), b = box.querySelector('[name=b]'), say = box.querySelector('[data-say]'), ok = box.querySelector('[data-ok]');
      const show = () => { if (+a.value > +b.value - .3) a.value = String(Math.max(0, +b.value - .3)); say.textContent = `From ${t1(+a.value)} to ${t1(+b.value)}, ${t1(b.value - a.value)} long`; };
      const init = () => { a.max = b.max = String(v.duration); a.value = '0'; b.value = String(v.duration); ok.disabled = false; show(); };
      // a recorded video does not know its own length until it was read to its end
      v.onloadedmetadata = () => { if (Number.isFinite(v.duration)) return init(); v.currentTime = 1e7; v.ontimeupdate = () => { if (!Number.isFinite(v.duration)) return; v.ontimeupdate = null; v.currentTime = 0; init(); }; }; v.onerror = () => { say.textContent = 'This video cannot be played in this browser'; };
      a.oninput = () => { show(); v.currentTime = +a.value; }; b.oninput = () => { show(); v.currentTime = +b.value; };
      ok.onclick = async () => {
        const s = +a.value, e = +b.value; if (!v.captureStream || !window.MediaRecorder) return A.toast('This browser cannot cut a video. Use Chrome or Edge.', 'neg'); say.textContent = `Recording the part. It takes ${t1(e - s)}, keep this window open.`; a.disabled = b.disabled = true;
        const name = await A.act(ok, async () => {
          v.pause(); v.currentTime = s; await new Promise(r => { v.onseeked = r; }); const vp9 = 'video/webm;codecs=vp9', rec = new MediaRecorder(v.captureStream(), { mimeType: MediaRecorder.isTypeSupported(vp9) ? vp9 : 'video/webm' }), parts = []; rec.ondataavailable = x => x.data.size && parts.push(x.data); const done = new Promise(r => { rec.onstop = r; }); rec.start(250); await v.play();
          await new Promise((r, j) => { let last = -1, still = 0; const t = setInterval(() => { if (stop) { clearInterval(t); v.pause(); return j(Error('Stopped')); } if (v.currentTime >= e || v.ended) { clearInterval(t); v.pause(); return r(); } if (v.currentTime !== last) still = 0; else if (++still > 60) { clearInterval(t); v.pause(); return j(Error('The video stopped playing. Keep this window open while it records.')); } last = v.currentTime; }, 50); });
          rec.stop(); await done; const blob = new Blob(parts, { type: 'video/webm' }); if (blob.size > 9e6) throw Error('The part is larger than 9 MB. Pick a shorter one.'); const to = await K.asset(bare(p) + '-cut.webm', blob);
          if (o) { const mp = `outputs/${o.slug}/output.json`, { value: meta, edit } = await K.meta(mp, { kind: o.kind, entry: o.entry, title: o.title }), f = to.slice(`outputs/${o.slug}/`.length); await edit.save(JSON.stringify({ ...meta, files: [...new Set([...(meta.files || []), f])] }, null, 2)); } return to;
        }, 'The part is saved beside the video');
        if (name) { end(); made(name); } else { a.disabled = b.disabled = false; show(); }
      };
    } });
}

// tiles that show their picture when they come into view; a video shows its first moment
const tile = p => `<button class="cn-ph1 ca-tile" type="button" data-p="${esc(p)}" aria-label="${esc(nameOf(p))}" title="${esc(p)}"><span>${esc(nameOf(p))}</span></button>`;
function watch(T, root, got) {
  const io = new IntersectionObserver(l => { for (const x of l) if (x.isIntersecting) { io.unobserve(x.target); const b = x.target, p = b.dataset.p; T.K.url(p).then(u => { if (!b.isConnected) return; if (isVideo(p)) { b.innerHTML = `<video src="${u.url}#t=0.1" muted playsinline preload="metadata"></video><i class="cn-play"></i>`; b.firstChild.onloadedmetadata = e => { b.dataset.s = Number.isFinite(e.target.duration) ? clockDur(e.target.duration * 1000) : ''; got?.(p, b); }; } else { b.innerHTML = `<img src="${u.url}" alt="" draggable="false">`; b.firstChild.onload = e => { b.dataset.s = `${e.target.naturalWidth} x ${e.target.naturalHeight}`; got?.(p, b); }; } }, () => { b.classList.add('bad'); b.innerHTML = `<span>${esc(nameOf(p))}</span>`; b.dataset.s = 'Too large to show here'; got?.(p, b); }); } }, { root: null, rootMargin: '200px' });
  root.querySelectorAll('.ca-tile').forEach(b => io.observe(b)); return io;
}

// ---------- the library, in the place of the cards ----------
export function library(T, tools, body, back, path) {
  const { ctx, K } = T, A = ctx.A; let files = null, on = path || '', kind = 'all', io = null, gone = false;
  const D = doer(T, { ask: t => T.toBox(t), tell: t => { if (!ctx.chat) return T.start('media', t, true); if (A.phone()) import('./code-panel.js').then(m => m.panel.close()); ctx.chat.say(t); A.toast('Code is on it. The new picture shows here when it is done.'); } }, p => { on = p || ''; K.fresh(); read(); });
  const top = () => { tools.hidden = false; tools.innerHTML = `${ib('back', 'Back to artifacts', '', 'data-b="back"')}<span class="cn-fname">Media library</span><span class="grow"></span><button class="cn-drop" type="button" data-b="kind" aria-haspopup="menu" aria-expanded="false">${{ all: 'All kinds', pic: 'Pictures', vid: 'Videos' }[kind]}${icon('down', 'chev')}</button>${btn('Add Files', { icon: 'plus', attrs: 'data-b="add"' })}`; };
  const press = e => {
    const b = e.target.closest('[data-b]'); if (!b) return; if (b.dataset.b === 'back') return back(); if (b.dataset.b === 'add') return D.add('media');
    if (b.dataset.b === 'kind') listMenu(b, [['all', 'All kinds'], ['pic', 'Pictures', 'image'], ['vid', 'Videos', 'play']].map(([k, l, ic]) => ({ label: l, icon: ic, on: k === kind, run: () => { kind = k; on = ''; top(); draw(); } })), { width: 200, alignLeft: false });
  };
  const click = e => {
    const t = e.target.closest('.ca-tile'), m = e.target.closest('[data-m]');
    if (t) { if (on === t.dataset.p) return D.look(on); on = t.dataset.p; mark(); } else if (m) D.run(m.dataset.m, m, on, artOf(on)); else if (e.target.closest('[data-again]')) { files = null; draw(); read(); }
  };
  const artOf = p => { const s = /^outputs\/([^/]+)\//.exec(p)?.[1]; return s && T.list().find(o => o.slug === s && o.kind === 'media'); };
  const under = () => { const b = body.querySelector('.ca-tile[aria-pressed="true"]'); return `<div class="card-head"><h3 title="${esc(on)}">${esc(nameOf(on))}</h3><span class="cn-dim num">${esc(b?.dataset.s || '')}</span></div><div class="ca-mact cn-mact">${acts(on)}</div>`; };
  function mark() { body.querySelectorAll('.ca-tile').forEach(b => { const x = b.dataset.p === on; b.classList.toggle('on', x); b.setAttribute('aria-pressed', x); }); const c = body.querySelector('.ca-mc'); if (c) { c.hidden = !on; if (on) c.innerHTML = under(); } }
  function draw(err) {
    if (gone) return; io?.disconnect(); if (!files) { body.innerHTML = err ? mid('warn', 'The pictures did not load', `${err.message}. Try again in a moment.`, btn('Try Again', { attrs: 'data-again' }), 'neg') : skLines(3, 'Reading the pictures'); return; }
    const l = files.filter(p => kind === 'all' || (kind === 'pic' ? isPic(p) : isVideo(p)));
    if (!l.length) { body.innerHTML = mid('image', kind === 'vid' ? 'No videos yet' : 'No pictures yet', 'Pictures and videos of this project show here. Add your own, or ask Code to make some with a connected picture tool.', btn('Add Files', { icon: 'plus', attrs: 'data-m="add"' })); body.querySelector('[data-m=add]').onclick = e => { e.stopPropagation(); D.add('media'); }; return; }
    if (on && !l.includes(on)) on = ''; body.innerHTML = `<div class="ca-scroll"><div class="cn-media ca-media">${l.slice(0, 300).map(tile).join('')}</div>${l.length > 300 ? `<p class="cn-nop">The newest 300 of ${l.length} show here</p>` : ''}</div><div class="card cn-mcard ca-mc" hidden></div>`;
    io = watch(T, body, p => { if (p === on) { const d = body.querySelector('.ca-mc .cn-dim'); if (d) d.textContent = body.querySelector('.ca-tile[aria-pressed="true"]')?.dataset.s || ''; } }); mark(); if (on) body.querySelector('.ca-tile.on')?.scrollIntoView({ block: 'nearest' });
  }
  async function read() { try { const l = (await K.files()).filter(p => isPic(p) || isVideo(p)); if (gone) return; const s = JSON.stringify(l), was = JSON.stringify(files); files = l.sort((a, b) => /^media\//.test(b) - /^media\//.test(a)); if (s !== was || on) draw(); } catch (e) { if (!files) draw(e); } }
  top(); body.addEventListener('click', click); tools.addEventListener('click', press); draw(); read();
  return { changed: () => { files = null; return read(); }, leave() { gone = true; io?.disconnect(); body.removeEventListener('click', click); tools.removeEventListener('click', press); } };
}

// ---------- an artifact made of pictures and videos, filling the window ----------
export async function mediaView(E) {
  const { K, T, F, ctx } = E, A = ctx.A, root = `outputs/${E.o.slug}/`; let l = [], on = '', io = null;
  const list = async () => { const meta = await K.json(root + 'output.json', {}); let x = (meta.files || []).map(f => inside(E.o, f)).filter(p => p && (isPic(p) || isVideo(p))); if (!x.length) x = (await K.files()).filter(p => p.startsWith(root) && (isPic(p) || isVideo(p))); return x; };
  F.body.innerHTML = '<div class="cn-stagec"><div class="cn-stage ca-mstage"></div><div class="cn-foot ca-mfoot"></div></div>'; const stage = F.body.querySelector('.ca-mstage'), foot = F.body.querySelector('.ca-mfoot');
  // a new file beside the others belongs to the artifact too
  const D = doer(T, { E, ask: t => E.write(t), tell: t => E.say(t) }, async p => { K.fresh(); if (p?.startsWith(root)) await A.act(null, async () => {
    const { value, edit } = await K.meta(root + 'output.json'), files = value.files || (await list()).map(x => x.slice(root.length)), name = p.slice(root.length);
    if (!files.includes(name)) await edit.save(JSON.stringify({ kind: E.o.kind, entry: E.o.entry, title: E.o.title, ...value, files: [...files, name] }, null, 2));
  }); read(p); });
  E.side({ ph: 'Change this picture', wrap: t => (on && !t.includes(on) ? `In ${E.o.title} (${root}), about ${on}: ${t}` : t) });
  const bar = () => toolbar(E, on ? `<span class="cn-fname">${esc(nameOf(on))}</span><span class="cn-dim num" data-size></span><span class="grow"></span>${acts(on, false).replace(/data-m=/g, 'data-k=')}${E.sideB()}` : `<span class="grow"></span>${E.sideB()}`, (k, b) => D.run(k, b, on, E.o));
  async function draw() {
    bar(); io?.disconnect(); foot.innerHTML = l.map(tile).join(''); foot.hidden = l.length < 2; io = watch(T, foot); foot.querySelectorAll('.ca-tile').forEach(b => b.classList.toggle('on', b.dataset.p === on));
    if (!on) { stage.innerHTML = mid('image', 'No pictures yet', E.running ? 'Code is making them. They show here one by one.' : 'Ask Code beside this what to make'); return; }
    const p = on; try { const u = await K.url(p); if (p !== on) return; stage.innerHTML = isVideo(p) ? `<video class="ca-big" src="${u.url}" controls playsinline></video>` : `<img class="ca-big" src="${u.url}" alt="${esc(nameOf(p))}">`; const m = stage.firstChild, s = () => { const d = F.tools.querySelector('[data-size]'); if (d) d.textContent = m.videoWidth ? `${m.videoWidth} x ${m.videoHeight}, ${clockDur(m.duration * 1000)}` : `${m.naturalWidth} x ${m.naturalHeight}`; }; m.onload = m.onloadedmetadata = s; } catch (e) { stage.innerHTML = mid('warn', 'It cannot be shown here', 'The file is larger than what can be sent from the computer. Download works on the computer itself.', '', 'neg'); }
  }
  async function read(p) { const x = await list(); l = x; on = p && l.includes(p) ? p : l.includes(on) ? on : l[0] || ''; await draw(); }
  foot.addEventListener('click', e => { const b = e.target.closest('.ca-tile'); if (b) { on = b.dataset.p; draw(); } });
  const key = e => { if (e.target.closest?.('input,textarea,video') || document.querySelector('.cx-menu,.dialog') || !['ArrowLeft', 'ArrowRight'].includes(e.key) || l.length < 2) return; on = l[(l.indexOf(on) + (e.key === 'ArrowRight' ? 1 : -1) + l.length) % l.length]; draw(); }; document.addEventListener('keydown', key);
  await read(); return { reread: () => { K.fresh(); return read(); }, big: () => on && D.look(on), more: () => [{ label: 'Add Files', icon: 'plus', run: () => D.add(root + 'images') }, { label: 'Open the Media Library', icon: 'image', run: async () => { if (await E.close() !== false) T.media(on); } }], leave() { io?.disconnect(); document.removeEventListener('keydown', key); } };
}
