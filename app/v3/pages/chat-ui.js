// Chat's own small parts (boards "Apps10 aqeelOS Chat"): a menu that holds any content (search, check boxes, a
// segmented choice, a limit card), the working ring, the source tile of a chat, a picture viewer, file uploads with
// progress, and tool names in plain words. Shared parts that other pages may want later are marked "shared".
import { icon } from '../icons.js';
import { esc, alone } from '../fmt.js';
import { working, preMark } from '../ui.js';

// ---------- shared: the working ring (a turning arc), 14 px unless told otherwise ----------
// the working ring from the part sheets (ui.js working), at the size the board shows
export const ring = (size = 14) => working(size);
// the one way Chat waits: the aqeelOS mark in the middle with what loads under it; after 8 seconds it says why it takes long
export function markIn(box, words) {
  const had = box.querySelector('.cx-hold'); if (had?.dataset.w === words) return;
  box.innerHTML = `<div class="pre-card cx-hold" role="status" data-w="${esc(words)}">${preMark(40)}<span>${esc(words)}</span></div>`;
  const el = box.firstElementChild;
  setTimeout(() => { if (!el.isConnected) return; el.classList.add('late'); el.lastElementChild.textContent = `${words}. The AI box is slow to answer right now.`; }, 8000);
}
// a ring that shows how full something is (the account limit): f from 0 to 1
export const fillRing = (f, size = 16) => {
  const r = 6.5, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, f || 0));
  return `<svg class="cx-fill" viewBox="0 0 16 16" style="width:${size}px;height:${size}px" aria-hidden="true"><circle cx="8" cy="8" r="${r}" class="bg"/><circle cx="8" cy="8" r="${r}" class="fg${v > 0.9 ? ' neg' : v > 0.8 ? ' cau' : ''}" stroke-dasharray="${(v * c).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 8 8)"/></svg>`;
};

// ---------- where a chat came from: its tile and its name ----------
const SRC = { api_server: ['globe', 'This app'], web: ['globe', 'This app'], cli: ['terminal', 'Code'], acp: ['terminal', 'Code'], telegram: ['send', 'Telegram'], whatsapp: ['phone', 'WhatsApp'], slack: ['slack', 'Slack'], discord: ['chat', 'Discord'], email: ['mail', 'Email'], cron: ['calendar', 'Schedule'], api_server_runs: ['calendar', 'Schedule'], webhook: ['link', 'Webhook'], oneshot: ['bolt', 'One run'], tool: ['bolt', 'Tool'], hermes_flow: ['bolt', 'Flow'], vulcan_delegate: ['users', 'Hand-off'] };
export const AUTO = ['cron', 'api_server_runs', 'tool', 'acp', 'webhook', 'oneshot', 'hermes_flow', 'vulcan_delegate'];
export const srcIcon = s => (SRC[s] || ['chat'])[0];
export const srcName = s => (SRC[s] || [null, s ? String(s).replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase()) : 'This app'])[1];
export const srcTile = s => `<span class="icbox cx-src">${icon(srcIcon(s))}</span>`;

// ---------- a tool step in plain words (run-status.js NAMES and the boards' step names) ----------
const STEP = {
  read_file: ['Read a file', 'doc'], write_file: ['Wrote a file', 'doc'], patch: ['Edited a file', 'doc'], search_files: ['Searched files', 'search'],
  terminal: ['Ran a command', 'terminal'], process: ['Checked a running command', 'terminal'], execute_code: ['Ran code', 'terminal'],
  web_search: ['Searched the web', 'globe'], search_web: ['Searched the web', 'globe'], web_extract: ['Read a web page', 'globe'],
  session_search: ['Searched past chats', 'chat'], memory: ['Checked its memory', 'sparkle'], skill_view: ['Read a skill', 'note'], skills_list: ['Looked through its skills', 'note'],
  todo: ['Updated its checklist', 'check'], todo_list: ['Updated its checklist', 'check'], todo_write: ['Updated its checklist', 'check'],
  send_message: ['Sent a message', 'send'], ask_secret: ['Asked for a secret', 'key'], vision_analyze: ['Looked at a picture', 'image'], image_generate: ['Made a picture', 'image'],
  delegate_task: ['Handed part of it to another agent', 'users'], clarify: ['Asked you a question', 'chat'], cronjob: ['Changed a schedule', 'calendar'],
};
const APPS = { gmail: ['Searched Gmail', 'mail'], google_sheets: ['Read a Google Sheet', 'doc'], sheets: ['Read a Google Sheet', 'doc'], drive: ['Opened Google Drive', 'doc'], calendar: ['Checked the calendar', 'calendar'], slack: ['Used Slack', 'slack'] };
export function stepInfo(tool) {
  const t = String(tool || '');
  if (STEP[t]) return { name: STEP[t][0], ic: STEP[t][1] };
  if (/^browser_/.test(t)) return { name: 'Used the browser', ic: 'globe' };
  for (const [key, v] of Object.entries(APPS)) if (t.toLowerCase().includes(key)) return { name: v[0], ic: v[1] };
  const m = /^mcp__?([^_]+(?:_[^_]+)*?)__/.exec(t) || /^mcp_([a-z]+)/.exec(t);
  if (m) { const k = m[1].replace(/^aqeelos[_-]?/, '').toLowerCase(); for (const [key, v] of Object.entries(APPS)) if (k.includes(key)) return { name: v[0], ic: v[1] }; return { name: alone('Used ' + (k.replace(/[_-]+/g, ' ') || 'an app')), ic: 'bolt' }; }
  for (const [key, v] of Object.entries(APPS)) if (t.toLowerCase().includes(key)) return { name: v[0], ic: v[1] };
  return { name: alone(t.replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase()) || 'A step'), ic: 'bolt' };
}
// the step's one-line summary: what it worked on, in its own words (the command, the query, the file)
export function stepSum(args, out) {
  const a = args || {};
  const v = a.command || a.query || a.q || a.url || a.path || a.file_path || a.pattern || a.prompt || a.title || a.name || '';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.replace(/\/home\/[\w.-]+\/\.hermes\/profiles\/([\w-]+)/g, '[$1]').replace(/\/home\/[\w.-]+\/\.hermes/g, '[aqeelOS]').slice(0, 200) || (out ? String(out).split('\n')[0].slice(0, 160) : '');
}

// ---------- shared: a menu that holds any content, attached to its button; a sheet from the bottom on a phone ----------
let openMenu = null;
export function closeMenu(focus = true) {
  if (!openMenu) return;
  const m = openMenu; openMenu = null;
  m.el.remove(); m.scrim?.remove(); m.btn?.setAttribute('aria-expanded', 'false');
  removeEventListener('keydown', m.key, true); document.removeEventListener('pointerdown', m.out, true);
  m.onClose?.();
  if (focus) m.btn?.focus({ preventScroll: true });
}
// html: the menu's content; wire(el, close) adds its handlers. o: { width, above, alignLeft, cls, label, onClose }
export function menu(btn, html, wire, o = {}) {
  if (openMenu && openMenu.btn === btn) { closeMenu(); return null; }
  closeMenu(false);
  const el = document.createElement('div');
  el.className = 'pop cx-menu' + (o.cls ? ' ' + o.cls : '');
  el.setAttribute('role', o.role || 'dialog'); if (o.label) el.setAttribute('aria-label', o.label);
  el.innerHTML = html;
  document.body.append(el);
  let scrim = null;
  const phone = matchMedia('(max-width: 640px)').matches;
  if (phone) { el.classList.add('as-sheet'); scrim = document.createElement('div'); scrim.className = 'scrim'; document.body.insertBefore(scrim, el); scrim.addEventListener('click', () => closeMenu()); }
  else {
    const r = btn.getBoundingClientRect(), w = Math.min(innerWidth - 32, o.width || Math.max(r.width, el.offsetWidth));
    el.style.width = w + 'px';
    el.style.left = Math.min(Math.max(16, o.alignLeft === false ? r.right - w : r.left), innerWidth - w - 16) + 'px';
    const h = el.offsetHeight, below = r.bottom + 4, upTop = r.top - h - 4;
    // over the button it is held at its bottom, so a list that is still loading grows upwards
    if (upTop > 8 && (o.above || below + h > innerHeight - 8)) { el.style.top = 'auto'; el.style.bottom = (innerHeight - r.top + 4) + 'px'; el.style.maxHeight = (r.top - 12) + 'px'; }
    else el.style.top = (below + h > innerHeight - 8 ? 8 : below) + 'px';
    // beside: open to the right of the button (a list row's menu), so it never covers the row or the rows under it
    if (o.beside && r.right + 4 + w <= innerWidth - 16) { el.style.left = (r.right + 4) + 'px'; el.style.bottom = 'auto'; el.style.maxHeight = ''; el.style.top = Math.max(8, Math.min(r.top, innerHeight - h - 8)) + 'px'; }
  }
  btn?.setAttribute('aria-expanded', 'true');
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeMenu(); } };
  const out = e => { if (!el.contains(e.target) && !btn?.contains(e.target) && !scrim) closeMenu(false); };
  addEventListener('keydown', key, true); document.addEventListener('pointerdown', out, true);
  openMenu = { el, scrim, btn, key, out, onClose: o.onClose };
  wire && wire(el, () => closeMenu());
  (el.querySelector('[autofocus]') || el.querySelector('[aria-selected="true"]') || el.querySelector('input, button, a'))?.focus({ preventScroll: true });
  return el;
}
// a plain row in a menu: { label, sub, icon, on, note, more, danger, act }; more: it opens another menu; lead: markup before the label (an agent's
// avatar); end: markup after it (a state tag)
export const row = (x, i) => `<button type="button" class="pop-item cx-mi${x.sub ? ' tall' : ''}${x.danger ? ' neg' : ''}" data-i="${i}"${x.on ? ' aria-selected="true"' : ''}${x.disabled ? ' disabled' : ''}>${x.lead || ''}${x.icon ? icon(x.icon) : ''}<span class="two"><span>${esc(x.label)}</span>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span>${x.note ? `<small class="note-r">${esc(x.note)}</small>` : ''}${x.end || ''}${x.on && x.check !== false ? icon('check', 'on') : ''}${x.more ? icon('right', 'chev') : ''}</button>`;
// a menu of plain rows with headings and lines: items as A.popover takes them, plus sub lines
export function listMenu(btn, items, o = {}) {
  const html = items.map((x, i) => x === '-' ? '<div class="pop-sep"></div>' : x.head ? `<div class="cmd-group">${esc(x.head)}</div>` : row(x, i)).join('');
  return menu(btn, html, (el, close) => el.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (!b) return; const x = items[+b.dataset.i]; close(); x.run && x.run(); }), { role: 'menu', ...o });
}

// ---------- shared: a picture viewer, one of many, with left and right, download and close ----------
export function lightbox(pics, at = 0) {
  let i = at;
  const box = document.createElement('div');
  box.className = 'cx-lb'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.tabIndex = -1;
  const draw = () => {
    const p = pics[i];
    box.setAttribute('aria-label', `${p.name || 'Picture'}, ${i + 1} of ${pics.length}`);
    box.innerHTML = `<div class="cx-lb-card"><div class="cx-lb-head"><span>${esc(p.name || 'Picture')}, ${i + 1} of ${pics.length}</span><button class="icbtn" type="button" data-x aria-label="Close">${icon('x')}</button></div>
      <div class="cx-lb-pic"><img src="${esc(p.url)}" alt="${esc(p.name || 'Picture')}"></div>
      <div class="cx-lb-foot"><button class="icbtn" type="button" data-prev aria-label="The picture before"${pics.length < 2 ? ' disabled' : ''}>${icon('left')}</button><a class="btn btn-ghost" href="${esc(p.url)}" download="${esc(p.name || 'picture')}">${icon('down')}<span>Download</span></a><button class="icbtn" type="button" data-next aria-label="The next picture"${pics.length < 2 ? ' disabled' : ''}>${icon('right')}</button></div></div>`;
  };
  const end = () => { box.remove(); removeEventListener('keydown', key, true); };
  const key = e => { if (e.key === 'Escape') { e.stopPropagation(); end(); } else if (e.key === 'ArrowLeft') { i = (i - 1 + pics.length) % pics.length; draw(); } else if (e.key === 'ArrowRight') { i = (i + 1) % pics.length; draw(); } };
  box.addEventListener('click', e => {
    if (e.target === box || e.target.closest('[data-x]')) end();
    else if (e.target.closest('[data-prev]')) { i = (i - 1 + pics.length) % pics.length; draw(); }
    else if (e.target.closest('[data-next]')) { i = (i + 1) % pics.length; draw(); }
  });
  addEventListener('keydown', key, true);
  draw(); document.body.append(box); box.focus();
}

// ---------- shared: a dialog with any content (the boards' secret form, the prune choice) ----------
export function dialog(html, wire, o = {}) {
  const scrim = document.createElement('div'); scrim.className = 'scrim top';
  const box = document.createElement('div'); box.className = 'dialog cx-dialog' + (o.cls ? ' ' + o.cls : ''); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', o.label || 'Dialog');
  box.innerHTML = html;
  const end = () => { scrim.remove(); box.remove(); removeEventListener('keydown', key, true); o.onClose && o.onClose(); };
  // Esc closes what is on top: a menu or a question over this window first
  const key = e => { if (e.key !== 'Escape' || openMenu || box !== [...document.querySelectorAll('body > .dialog')].pop()) return; e.stopPropagation(); end(); };
  addEventListener('keydown', key, true);
  scrim.addEventListener('click', end);
  box.addEventListener('click', e => { if (e.target.closest('[data-no]')) end(); });
  document.body.append(scrim, box);
  wire && wire(box, end);
  (box.querySelector('[autofocus]') || box.querySelector('input, select, textarea, button'))?.focus();
  return { box, end };
}

// ---------- a file to the AI box with its progress (the engine's /files/upload-stream, as the old chat did) ----------
export function upload(agent, file, path, onProgress) {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/hapi/files/upload-stream?profile=' + encodeURIComponent(agent || 'default'));
    x.setRequestHeader('x-hui', '1'); x.withCredentials = true;
    x.upload.onprogress = e => { if (e.lengthComputable) onProgress && onProgress(e.loaded / e.total); };
    x.onload = () => { if (x.status >= 200 && x.status < 300) ok(path); else { let m = 'The AI box answered ' + x.status; try { const j = JSON.parse(x.responseText); m = j.detail || j.error || m; } catch (e) { /* plain answer */ } no(new Error(m)); } };
    x.onerror = () => no(new Error('The upload stopped. Check the connection.'));
    const fd = new FormData(); fd.append('path', path); fd.append('overwrite', 'false'); fd.append('file', file, file.name);
    x.send(fd);
  });
}
export const kindWord = name => /\.(csv|xlsx?|tsv|ods)$/i.test(name) ? 'a table' : /\.(docx?|pdf|md|txt|rtf|odt)$/i.test(name) ? 'a document' : /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(name) ? 'a picture' : /\.(mp4|mov|webm|mkv)$/i.test(name) ? 'a video' : /\.(zip|tar|gz|7z)$/i.test(name) ? 'an archive' : /\.(js|mjs|py|ts|sh|json|ya?ml|html|css)$/i.test(name) ? 'code' : 'a file';
export const baseName = p => String(p || '').split(/[\\/]/).pop();
// copy text, saying so
export async function copy(A, text, what = 'Copied') { try { await navigator.clipboard.writeText(text); A.toast(what); } catch (e) { A.toast('Could not copy. Select the text and copy it yourself.', 'neg'); } }
// a time as the boards say it: 48 s, 2 min, 1 h 5 min
export const dur = ms => { const s = Math.max(0, Math.round(ms / 1000)); if (s < 60) return s + ' s'; const m = Math.floor(s / 60); if (m < 60) return m + ' min'; return Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };
export const clockDur = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// ---------- shared: wait until a page stylesheet has really loaded (A.css answers at once when the link is still loading,
// so a quick second render could paint the list with no styles)
export async function cssReady(A, name) {
  await A.css(name);
  const l = document.querySelector(`link[data-css="${name}"]`);
  if (l && !l.sheet) await new Promise(ok => { l.addEventListener('load', ok, { once: true }); l.addEventListener('error', ok, { once: true }); setTimeout(ok, 4000); });
}
