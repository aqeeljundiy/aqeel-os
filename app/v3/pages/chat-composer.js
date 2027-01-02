// The composer (the new version, boards "05 Before and After", 23 Dec 2026): the message box with plus, one picker for the
// model and how hard it thinks, and the permission. Files, a secret, dictation, tools, the folder and the account limit are
// behind plus; on a phone the picker is a chip that opens "This chat." with every setting. While a reply runs it turns
// into Steer or Queue; it keeps a draft per chat; "/" opens the slash commands.
// Server calls (old front end chat.js and voice.js): /ui/accounts/models (models by account, efforts per model),
// /gapi /api/model/options (fallback models and the limit windows), /hapi /config (the agent's default effort),
// /hapi /chat/workspaces (working folders), /hapi /mcp/servers and /tools/toolsets (tools), /ui/agent-approvals
// (Smart or Ask me), /ui/secrets/give (a secret you send), /hapi /audio/transcribe (dictation), uploads to
// /hapi /files/upload-stream.
import { icon } from '../icons.js';
import { brandLogo } from '../cues.js';
import { esc, listWords, alone } from '../fmt.js';
import { meter, tag } from '../ui.js';
import { openDraft, messageRow, deliveryRows, offlineNote, ring, fillRing, menu, listMenu, closeMenu, dialog, upload, kindWord, clockDur, row, modelPanel, modelName } from './chat-ui.js';

export const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
export const EFFORT_LABEL = { none: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' };
const EFFORT_SHOWN = ['none', 'low', 'medium', 'high', 'ultra'];
const MAX = 200 * 1048576, INLINE = 8 * 1048576;
import { agentDraftStore, draftCopies, restoring } from './drafts.js';
import { aboutLine } from './flow-host.js';
export { agentDraftStore } from './drafts.js';
export const SLASH = [['/new', 'New chat'], ['/model', 'Change the model'], ['/reasoning', 'How hard it thinks'], ['/title', 'Rename this chat'], ['/fork', 'Copy into a new chat'], ['/compress', 'Shorten the chat so far'], ['/reload', 'Load the chat again'], ['/clear', 'Clear the screen']];

// what you chose for every new chat with an agent: kept with your other settings on the AI box, so it is the same on every device
const DEF = 'hui-chat-model:';
// what an agent's composer knows, loaded once per agent and kept while the page is open
const CACHE = Object.create(null);
export function allowedModel(models, choice) {
  const m = choice ? models?.find(x => x.id === choice.model && x.provider === choice.provider) : models?.find(x => x.current);
  return m && !m.out ? m : null;
}
export function supportedEffort(m, value) {
  const allowed = m?.efforts?.filter?.(v => EFFORTS.includes(v));
  if (!allowed?.length || allowed.includes(value)) return value;
  return allowed.includes(m.defaultEffort) ? m.defaultEffort : allowed[0];
}
export const messageMode = (running, mode, attachments, tools) => !running ? null : attachments.length || tools.length ? 'queue' : mode;
function agentInfo(A, agent) {
  if (CACHE[agent] && CACHE[agent].viewer === A.me) return CACHE[agent];
  const c = CACHE[agent] = { viewer: A.me, models: null, usage: null, effortDefault: null, approvals: null, ws: null, tools: null };
  c.ready = Promise.all([
    A.ui('/accounts/models', { q: { agent } }).catch(e => [404, 501].includes(e.status) ? null : { providers: [] }),
    A.g('/api/model/options', agent).catch(() => null),
    A.h('/config', agent).catch(() => null),
    A.ui('/agent-approvals', { q: { agent } }).catch(() => null),
    A.ui('/accounts').catch(() => null),
    A.ui('/prefs').catch(() => null),
  ]).then(([acc, opt, cfg, ap, ai, pf]) => {
    try { c.def = JSON.parse(pf?.prefs?.[DEF + agent] || 'null'); } catch (e) { c.def = null; }
    const list = [];
    if (Array.isArray(acc?.providers)) {
      for (const p of acc.providers) if (p.authenticated !== false) for (const m of p.models || []) list.push({ provider: p.provider || p.slug, group: alone([p.name, p.account].filter(Boolean).join(' account, ') || 'Models'), id: m.id, name: m.name || m.label || m.id, efforts: m.efforts, effortIds: m.effortIds, defaultEffort: m.defaultEffort, current: !!m.current || ((opt?.current?.model || opt?.model) === m.id && (opt?.current?.provider || opt?.provider) === (p.provider || p.slug)) });
    } else if (opt) {
      for (const p of opt.providers || []) if (p.authenticated !== false) for (const m of p.models || []) { const id = typeof m === 'string' ? m : m.id; list.push({ provider: p.slug, group: alone((p.name || p.slug) + ' account'), id, name: (typeof m === 'object' && (m.label || m.name)) || id, efforts: m.reasoning ? EFFORT_SHOWN : null, current: (opt.current?.model || opt.model) === id }); }
    }
    // a signed-out account keeps its group in the menu with a note, never as working picks (audit round 3)
    const st = ai?.states || {}, outKey = k => (ai?.signedOut || []).some(x => x.key === k) || ['needs-signin', 'dead'].includes(st[k]);
    const isOut = pv => !ai ? false : /^claude/.test(pv) ? (ai.accounts || []).length > 0 && !(ai.accounts || []).some(a => a.signedIn && !outKey('claude:' + a.id)) : outKey('p:' + pv);
    for (const m of list) m.out = isOut(m.provider);
    for (const m of list) m.name = modelName(m.name.split('/').pop());
    c.models = list;
    const prov = opt && (opt.providers || []).find(p => (p.usage?.windows || []).length && (p.slug === (opt.current?.provider || opt.provider) || true));
    c.usage = prov ? { label: prov.name || prov.slug, windows: prov.usage.windows } : null;
    c.effortDefault = cfg?.agent?.reasoning_effort || cfg?.reasoning_effort || null;
    c.effortOf = cfg?.agent?.reasoning_overrides || {}; // the per-model effort Agents' models sets: the same source
    c.approvals = ap?.mode || null;
  });
  return c;
}
export const forgetAgent = agent => { delete CACHE[agent]; };

export function timingRow(mode, attachments, tools) {
  if (messageMode(true, 'steer', attachments, tools) === 'queue') return '<small class="muted">After</small>';
  return `<div class="seg cx-mode" role="tablist" aria-label="While it works">${[['steer', 'Now'], ['queue', 'After']].map(([v, l]) => `<button type="button" role="tab" data-mode="${v}" aria-selected="${mode === v}">${l}</button>`).join('')}</div>`;
}

// ---------- the composer ----------
// o: { agent, name, mode: 'start'|'full', sid(), running(), conn(), readOnly, onSend(payload), onStop(),
//      asks() (does the reply wait for you), onSlash(cmd, arg), queue(), onQueue(action, i), browser(): {linked}, onBrowserOff(), placeholder }
export function composer(A, o) {
  const agent = o.agent, name = o.name;
  const viewer = A.me, store = agentDraftStore(A);
  const el = document.createElement('div');
  el.className = 'cx-dock-in';
  const slot = o.draftSlot || 'new';
  const toolSlot = () => o.sid() || slot + ':' + agent;
  const draftKey = () => 'draft:' + agent + ':' + (o.sid() || slot);
  let atts = [], tools = store.get('aq3-tools:' + toolSlot(), []), mode = store.get('aq3-sendmode', 'steer');
  let dict = null; // dictation: { t0, rec, stream, chunks, timer, cancel }

  if (o.readOnly) {
    el.innerHTML = `<p class="note cx-ro" data-tone="grey">${icon('lock')}<span>${esc(o.readOnly)}</span></p>`;
    return { el, update() {}, focus() {}, setText() {}, drawQueue() {}, destroy() {} };
  }
  const info = agentInfo(A, agent);
  el.innerHTML = `<div class="cx-comp" data-mode="${o.mode}">
      <div class="cx-qchips" hidden></div>
      <div class="cx-atts" hidden></div>
      <div class="cx-slash" hidden></div>
      <div class="cx-inrow">
        <textarea rows="1" aria-label="Message ${esc(name)}" spellcheck="true"></textarea>
      </div>
      <div class="cx-crow"></div>
    </div>
    <p class="cx-hint" hidden></p>
    <input type="file" multiple hidden data-f="files">`;
  const comp = el.querySelector('.cx-comp'), ta = el.querySelector('textarea'), crow = el.querySelector('.cx-crow');
  const attsEl = el.querySelector('.cx-atts'), qEl = el.querySelector('.cx-qchips'), slashEl = el.querySelector('.cx-slash');
  const scope = () => JSON.stringify([viewer.id, '', agent, o.sid() || slot]);
  const messages = () => draftCopies(scope(), null, 'agent', draftKey(), store, o.sid() ? undefined : o.outgoing.group);
  let saved = openDraft(messages()), editing, aside, warned = false, others = saved.others();
  const replacement = draftCopies(scope(), null, 'edit', null, store);
  const pack = files => files.map(({ name, kind, url, picture, path, size, pending }) => ({ name, kind, url, picture, path, size, pending }));
  const unpack = files => (files || []).map(a => {
    const file = restoring({ ...a, thumb: a.url, ...(a.url || a.picture || a.path ? { ok: true } : { err: `Attach ${a.name} again.` }) }, done => {
      if (active() && el.isConnected && atts.includes(done)) { done.thumb ||= done.url; saveDraft(); drawAtts(); drawRow(); }
    });
    if (/^data:image\/[^;,]+;base64,/.test(file.url)) {
      const current = () => active() && el.isConnected && atts.includes(file);
      file.ready = import('./pictures.js').then(m => m.migratePicture(viewer.id, file, current, () => (editing ? replacement : saved).key(), store))
        .then(() => { if (current() && file.picture) { if (warned) saveDraft(); drawAtts(); } }, () => {}); // the inline copy is still safe
    }
    if (file.picture && !file.thumb) import('./pictures.js').then(m => m.picture(viewer.id, file)).then(blob => {
      if (active() && atts.includes(file)) { file.thumb = URL.createObjectURL(blob); drawAtts(); }
    }, () => { if (active() && atts.includes(file)) { file.err = `Attach ${file.name} again.`; drawAtts(); } });
    return file;
  });
  const restoreDraft = () => { const x = saved.read(); ta.value = x?.text ?? x ?? ''; atts = unpack(x?.files); };
  restoreDraft();
  const drafts = document.createElement('button');
  drafts.type = 'button'; drafts.className = 'btn btn-sm btn-ghost'; drafts.dataset.c = 'drafts';
  comp.prepend(drafts);
  const updateCopies = () => {
    others = saved.others(); drafts.hidden = !!editing || !others.length;
    drafts.textContent = 'Other drafts (' + others.length + ')';
  };
  const changed = e => { if (e.key?.startsWith('aq3-keep:code-agent:')) updateCopies(); };
  addEventListener('storage', changed); updateCopies();
  drafts.onclick = () => {
    if (warned || atts.length || dict) return A.toast('Finish this draft first.');
    listMenu(drafts, others.map(x => ({ label: 'Other draft', sub: (x.value.text ?? x.value).slice(0, 100), run: () => {
      if (active() && saved.select(x.key)) { restoreDraft(); updateCopies(); grow(); drawAtts(); drawRow(); ta.focus(); }
    } })), { above: true, label: 'Other drafts' });
  };
  const phone = () => A.phone();

  // ---------- the row of controls ----------
  // 23 Dec 2026 (board "The Model Menu"): a chat keeps its own model and its own effort, both sent with every message, so a
  // choice here never changes another chat. Without one it follows what you chose for every new chat, then the agent's own
  const ownKey = () => 'aq3-chatmodel:' + agent + ':' + (o.sid() || slot);
  let selection = store.get(ownKey(), null), allow = store.get('allowAll:' + toolSlot(), false), folder = store.get('cwd:' + agent, null);
  const own = () => selection;
  const def = () => info.def;
  const chosen = () => own() || (!o.sid() && def()) || null;
  const curModel = () => {
    const l = info.models || [], c = chosen();
    return (c ? l.find(m => m.id === c.model && m.provider === c.provider) : l.find(m => m.current)) || null;
  };
  const ovr = m => { const o = m && info.effortOf?.[m.id]; return o && typeof o === 'object' ? o.effort : o || null; };
  const is = (c, m) => !!(c && m && c.model === m.id && c.provider === m.provider);
  // how hard a new chat with this model would think
  const newEffort = m => supportedEffort(m, (!o.sid() && is(info.def, m) && info.def.effort) || ovr(m) || m?.defaultEffort || info.effortDefault || 'medium');
  const effort = () => { const c = own(), m = curModel(); return supportedEffort(m, (c?.effort && (!m || is(c, m)) && c.effort) || newEffort(m)); };
  const setDef = async v => {
    await A.ui('/prefs', { method: 'PUT', body: v ? { set: { [DEF + agent]: JSON.stringify(v) } } : { del: [DEF + agent] } });
    if (A.me === viewer) info.def = v;
  };
  const choose = v => { store.set(ownKey(), selection = v); drawRow(); drawQueue(); };
  const setEffort = v => { const m = curModel(); if (m && !m.out) choose({ provider: m.provider, model: m.id, effort: v }); };
  const effortsOf = m => { const e = m?.efforts; return Array.isArray(e) && e.length ? e.filter(x => EFFORTS.includes(x)) : EFFORT_SHOWN; };
  // a model that cannot think first gets no word: its choice would not be sent (sendSettings)
  const effortWord = () => { const m = curModel(); if (m && !m.efforts) return ''; const e = effort(); return e === 'none' ? ', thinking off' : ', ' + (EFFORT_LABEL[e] || 'Medium').toLowerCase(); };
  const permission = () => (allow ? 'all' : info.approvals === 'smart' ? 'smart' : 'ask');
  const PERM = { ask: ['lock', 'Ask me', 'Ask before file changes or sending'], smart: ['sparkle', 'Smart', 'Ask only for risky commands'], all: ['bolt', 'Allow all', 'No prompts. Use only in a test folder.'] };
  const cwd = () => folder;
  const usageTop = () => { const w = (info.usage?.windows || []).filter(x => x.used_percent != null); if (!w.length) return null; return w.find(x => /week/i.test(x.label || x.scope || '')) || w.reduce((a, b) => (b.used_percent > a.used_percent ? b : a)); };
  // round 4: a note after the name ("signed out") is its own part, so it is never the part that gets cut off
  // ic: an icon name, or '@' and a model for its maker's logo (round 8: "whether I'm using the Claude or GPT")
  const pick = (ic, label, c, cls = '', note = '') => `<button class="cx-pick${cls}${note ? ' has-note' : ''}" type="button" data-c="${c}" aria-haspopup="dialog" aria-expanded="false"${note ? ` aria-label="${esc(label + ', ' + note)}"` : ''}>${String(ic).startsWith('@') ? brandLogo(ic.slice(1).split('|'), 16) : icon(ic)}<span>${esc(label)}</span>${note ? `<em class="cx-note">${esc(note)}</em>` : ''}${icon('down', 'chev')}</button>`;
  // drawn again only when something in it changed: a reply repaints many times a second, and a button swapped under a
  // finger loses the tap
  let shownRow = '';
  const setRow = h => { if (h !== shownRow) { shownRow = h; crow.innerHTML = h; } };
  const dictates = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
  let ready = false;   // the page can follow the row once it has this composer
  const drawRow = () => {
    const running = o.running(), ph = phone();
    const text = !!ta.value.trim() || atts.some(a => a.ok || a.alone);
    comp.classList.toggle('running', running); comp.classList.toggle('recording', !!dict);
    if (dict) {
      setRow(`<span class="cx-listen">${ring(14, 'neg')}<span>Listening. <span class="num" data-dt>0:00</span> of 5:00.</span></span><span class="grow"></span><button class="btn btn-ghost" type="button" data-c="dict-cancel">Cancel</button><button class="btn" type="button" data-c="dict-done">Done</button>`);
      return;
    }
    let left = '', right = '';
    const plus = `<button class="icbtn" type="button" data-c="plus" aria-label="Add files and more" title="Add files and more" aria-haspopup="menu" aria-expanded="false">${icon('plus')}</button>`;
    const m = curModel(), u = usageTop(), p = PERM[permission()];
    // round 3: the button says so when the model's account is signed out, as its menu does
    const mName = m ? m.name : chosen()?.model ? modelName(chosen().model.split('/').pop()) : 'Model', mNote = m?.out ? 'Signed out' : '';
    const full = mNote ? mName : mName + effortWord();
    // while it works and nothing is typed, Stop stands where Send was; typed words go in as Now or After
    const send = running && !text ? `<button class="cx-send stop${o.asks?.() ? ' quiet' : ''}" type="button" data-c="stop" aria-label="Stop" title="Stop"><i></i></button>`
      : `<button class="cx-send${text ? ' dark' : ''}" type="button" data-c="send" aria-label="${running ? (messageMode(running, mode, atts, tools) === 'queue' ? 'Send after' : 'Send now') : 'Send'}"${text ? '' : ' disabled'}>${icon('send')}</button>`;
    const steer = running && text ? timingRow(mode, atts, tools) : '';
    if (ph) {
      left = plus + `<div class="cx-settings${permission() === 'all' ? ' all' : ''}">${pick(mNote ? 'warn' : 'cpu', mName, 'model', '', mNote)}${steer}${pick(p[0], p[1], 'perm')}</div>`;
      right = send;
    } else {
      const c = chosen();
      left = `${plus}${pick(mNote ? 'warn' : '@' + [m?.id || c?.model, m?.provider || c?.provider, m?.group].join('|'), full, 'model', '', mNote)}`;
      // the account limit stands in the row only when it is nearly used up; otherwise it is behind plus
      right = `${running ? '' : memPill()}${u && u.used_percent >= 80 ? `<button class="cx-pick cx-limit" type="button" data-c="limit" aria-label="${Math.round(u.used_percent)}% of the account limit used" aria-haspopup="dialog" aria-expanded="false">${fillRing(u.used_percent / 100)}<span class="num">${Math.round(u.used_percent)}%</span></button>` : ''}${pick(p[0], p[1], 'perm')}${steer}${send}`;
    }
    setRow(`<div class="cx-ctl">${left}</div><div class="cx-right">${right}</div>`);
    // under the box: a connection that dropped, else the keys while you type. Offline has its own note above the box
    const c = o.conn(), bad = c !== 'Connected' && c !== 'Offline', hint = el.querySelector('.cx-hint');
    hint.hidden = !bad && (!ta.value.trim() || store.get('aq3-enter:' + viewer.id) || matchMedia('(pointer:coarse)').matches); hint.dataset.tone = !bad ? '' : c === 'Reconnecting' ? 'blue' : 'neg';
    hint.textContent = bad ? c : 'Enter to send, Shift Enter for a new line';
    // Team view on: said to everybody who chats here, as long as nothing else is said there
    if (hint.hidden && A.teamView) { hint.hidden = false; hint.textContent = 'Admins can review chats here'; }
    if (ready) o.onRow?.();
    ta.placeholder = o.placeholder ? o.placeholder(running, mode) : running ? `Tell ${name} something while it works` : `Message ${name}`;
  };
  // the flow you talk about: what the chip shows when you press Send is what goes. A word into a running job can not name one,
  // so the chip only stands there when that job is already about it
  const aboutNow = (files = atts) => o.about?.(messageMode(o.running(), mode, files, tools) === 'steer');
  let attsHtml;
  const drawAtts = () => {
    const b = o.browser ? o.browser() : null, f = aboutNow();
    const chips = [
      ...(f ? [`<span class="cx-tchip">${icon('bolt')}${esc(f.name || 'This flow')}<button type="button" data-c="about-off" aria-label="Talk about something else" title="Talk about something else">${icon('x')}</button></span>`] : []),
      ...atts.map((a, i) => `<span class="cx-att${a.err ? ' bad' : ''}">${a.thumb ? `<img src="${esc(a.thumb)}" alt="">` : `<span class="icbox">${icon(a.err ? 'warn' : a.kind === 'image' ? 'image' : 'doc')}</span>`}<span class="two"><span>${esc(a.name)}</span>${a.err ? `<small>${esc(a.err)}</small>${a.file && a.size <= MAX ? `<button type="button" data-retry-file="${i}">Retry</button>` : ''}` : a.p != null && a.p < 1 ? `<span class="cx-bar"><i style="--f:${a.p.toFixed(3)}"></i></span>` : `<small>${esc(kindWord(a.name).replace(/^an? /, '').replace(/^./, c => c.toUpperCase()))}</small>`}</span><button class="icbtn cx-x" type="button" data-unatt="${i}" aria-label="Remove ${esc(a.name)}">${icon('x')}</button></span>`),
      ...tools.map((t, i) => `<span class="cx-tchip">${esc(t.label)}<button type="button" data-untool="${i}" aria-label="Stop using ${esc(t.label)}">${icon('x')}</button></span>`),
      ...(b && b.linked ? [`<span class="cx-tchip grey">${icon('globe')}In my browser<button type="button" data-c="browser-off" aria-label="Stop using my browser">${icon('x')}</button></span>`] : []),
    ];
    // drawn with every piece of an answer: a chip that did not change stays, or its x is replaced under the finger that presses it
    const h = chips.join(''); if (attsHtml === h) return;
    attsEl.hidden = !h; attsEl.innerHTML = attsHtml = h;
  };
  const queuedRow = x => {
    const steer = x.mode === 'steer' && o.canCorrect(x, permission() === 'all');
    return o.outgoing.row(x, { running: !steer && o.running(), held: o.held?.(x),
      target: steer && 'For the running job', model: x.s?.modelName && !is(x.s.choice, curModel()) && modelName(x.s.modelName) });
  };
  const drawQueue = () => {
    const rows = deliveryRows(ta, (o.queue?.() || []).map(queuedRow), o.visible);
    const h = offlineNote() + rows.map(row => messageRow(row)).join('');
    if (queueHtml === h) return;
    const focused = qEl.contains(document.activeElement) && document.activeElement;
    qEl.hidden = !h; qEl.innerHTML = queueHtml = h;
    if (focused) (qEl.querySelector(`[data-item="${CSS.escape(focused.closest('[data-item]').dataset.item)}"] [data-q="${focused.dataset.q}"]`) || ta).focus({ preventScroll: true });
  };
  let queueHtml;
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(phone() ? 140 : 240, ta.scrollHeight) + 'px'; };
  const active = () => viewer === A.me && (!A.session || A.session.current(viewer.id));
  const saveDraft = () => {
    if (!active()) return;
    const value = { text: ta.value, files: pack(atts) };
    const ok = editing ? replacement.write({ ...editing, ...value }) : saved.write(atts.length ? value : ta.value || null);
    if (!ok && !warned) A.toast('Could not save this draft. Copy it before leaving.', 'neg');
    warned = !ok; return ok;
  };
  function finishEdit() {
    if (!editing) return;
    replacement.write(null); editing = null;
    ta.value = aside.text; atts = aside.files; aside = null;
    updateCopies(); grow(); drawAtts(); drawRow(); ta.focus();
  }

  // ---------- attachments ----------
  function uploadFile(a, f) {
    const p = String(A.me?.home || '~').replace(/\/+$/, '') + '/uploads/' + new Date().toISOString().slice(0, 10) + '-' + Math.random().toString(36).slice(2, 8) + '-' + f.name.replace(/[^\w.\- ]+/g, '_');
    a.p = 0;
    a.ready = upload(agent, f, p, v => { a.p = v; const bar = attsEl.querySelectorAll('.cx-att')[atts.indexOf(a)]?.querySelector('.cx-bar i'); if (bar) bar.style.setProperty('--f', v.toFixed(3)); })
      .then(path => { a.path = path; a.p = 1; a.ok = true; }, e => { a.err = e.message || 'The upload stopped'; })
      .finally(() => { drawAtts(); drawRow(); });
  }
  const add = files => {
    for (const f of files) {
      const kind = /^image\//.test(f.type) ? 'image' : 'file';
      const a = { name: f.name, kind, size: f.size, file: f };
      if (f.size > MAX) { a.err = 'Too big. 200 MB at most.'; atts.push(a); continue; }
      if (kind === 'image' && f.size <= INLINE) {
        a.thumb = URL.createObjectURL(f);
        a.picture = crypto.randomUUID();
        a.ready = import('./pictures.js').then(m => m.savePicture(viewer.id, a.picture, f, active)).then(() => {
          a.ok = true; drawRow();
        }, () => {
          delete a.picture; a.alone = true;
          a.err = `Could not keep ${a.name}. Remove it or send it alone.`;
          drawAtts(); drawRow(); if (atts.includes(a)) A.toast(a.err);
        });
      } else {
        uploadFile(a, f);
      }
      atts.push(a);
      (editing ? replacement : saved).track(a, active);
      a.ready.then(() => { if (el.isConnected && atts.includes(a)) saveDraft(); });
    }
    saveDraft(); drawAtts(); drawRow();
  };
  el.querySelectorAll('input[type=file]').forEach(i => i.addEventListener('change', () => { add([...i.files]); i.value = ''; }));
  ta.addEventListener('paste', e => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); add(fs); } });
  comp.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); comp.classList.add('drop'); } });
  comp.addEventListener('dragleave', () => comp.classList.remove('drop'));
  comp.addEventListener('drop', e => { e.preventDefault(); comp.classList.remove('drop'); add([...(e.dataTransfer?.files || [])]); });

  // ---------- sending ----------
  function sendSettings() {
    const m = curModel(), e = effort(), body = {};
    if (m) { body.model = m.effortIds && m.effortIds[e] ? m.effortIds[e] : m.id; body.provider = m.provider; body.require_model_lock = true; }
    if (e && (!m || m.efforts)) body.model_options = { reasoning_effort: e };
    return { body, choice: m && { provider: m.provider, model: m.id }, modelName: m?.name || '', effort: EFFORT_LABEL[e] || '', cwd: cwd()?.path || null, allowAll: permission() === 'all' };
  }
  // A message sent before the models were here takes its model when they are. Everything else stays as it was at the press.
  const settle = s => { if (!s.choice) { const { body, choice, modelName, effort } = sendSettings(); Object.assign(s, { body, choice, modelName, effort }); } return s.choice; };
  let parked = false;
  async function send(enter = false) {
    if (!active()) return;
    const text = ta.value, files = atts.slice(), edit = editing;
    if (files.some(a => a.url && a.ready)) {
      await Promise.all(files.map(a => a.ready));
      if (!active() || !el.isConnected || edit !== editing || ta.value !== text || atts.length !== files.length || files.some((a, i) => a !== atts[i])) return;
    }
    const missing = files.find(a => a.err && !a.alone);
    if (missing) return A.toast(missing.err);
    if (!text.trim() && !files.some(a => a.ok || a.ready)) return;
    if (!edit && /^\/\S+/.test(text.trim()) && !files.length) { const [cmd, ...rest] = text.trim().split(/\s+/); if (SLASH.some(s => s[0] === cmd)) { ta.value = ''; saveDraft(); grow(); hideSlash(); o.onSlash(cmd, rest.join(' ').trim()); drawRow(); return; } }
    const s = sendSettings();
    if (!s.choice && info.models) { A.toast('Choose an available model or refresh the list.', 'neg'); modelMenu(at('model')); return; }
    const alone = files.find(a => a.alone);
    if (alone) {
      if (text.trim() || files.length !== 1) return A.toast(alone.err);
      delete alone.err; delete alone.alone; uploadFile(alone, alone.file);
    }
    const payload = { text, files: pack(files), tools: tools.slice(), mode: messageMode(o.running(), mode, files, tools), s, edit, ...(!s.choice && { early: true }) }, flow = !(/^\/\S+/.test(text) && SLASH.some(s => s[0] === text.trim().split(/\s+/)[0])) && aboutNow(files);
    // a correction goes into a job that knows its flow; the line goes along for when that job ended first
    if (flow) payload.mode === 'steer' ? payload.about = aboutLine(flow) : payload.tools.push({ label: aboutLine(flow) });
    if (payload.mode === 'steer') Object.assign(payload, o.destination());
    if (!o.outgoing.stage(payload, edit ? replacement : saved)) return A.toast('Could not save the message. Your draft is still here.', 'neg');
    if (enter) store.set('aq3-enter:' + viewer.id, true);
    if (edit) { finishEdit(); parked = !!ta.value || !!atts.length; }
    else { parked = false; ta.value = ''; atts = []; saved.received(saved.key()); grow(); hideSlash(); }
    drawAtts(); drawRow(); drawQueue(); ta.focus();
    return o.onSend(payload, async () => {
      // the model of this moment, before the files are up: one chosen meanwhile is for the next message
      await info.ready; if (settle(s)) { delete payload.early; drawQueue(); }
      await Promise.all(files.map(a => a.ready));
      payload.files = pack(files);
      const failed = files.find(a => a.alone);
      if (failed) throw Error(failed.err);
      files.forEach(a => a.thumb && URL.revokeObjectURL(a.thumb));
      delete payload.early;
      return settle(s) && allowedModel(info.models, s.choice);
    });
  }

  // ---------- slash commands ----------
  const hideSlash = () => { slashEl.hidden = true; slashEl.innerHTML = ''; };
  const slash = () => {
    const v = ta.value;
    if (!/^\/\S*$/.test(v)) { hideSlash(); return; }
    const l = SLASH.filter(s => s[0].startsWith(v));
    if (!l.length) { hideSlash(); return; }
    slashEl.hidden = false;
    slashEl.innerHTML = `<div class="cmd-group">Type / for a command</div>${l.map(([c, t], i) => `<button type="button" class="pop-item" data-slash="${c}"${i === 0 ? ' aria-selected="true"' : ''}><span>${esc(t)}</span><code>${c}</code></button>`).join('')}`;
  };
  slashEl.addEventListener('mousedown', e => e.preventDefault());
  slashEl.addEventListener('click', e => { const b = e.target.closest('[data-slash]'); if (!b) return; ta.value = b.dataset.slash + ' '; hideSlash(); ta.focus(); drawRow(); });

  // ---------- the menus ----------
  const plusItems = () => [
    { label: 'Add Files or Pictures', compact: 'Add files', icon: 'doc', run: () => el.querySelector('[data-f=files]').click() },
    { label: 'Send a Secret', compact: 'Send a secret', icon: 'key', run: secret },
    ...(dictates() ? [{ label: 'Dictate', icon: 'mic', run: dictate }] : []),
    // on a phone the settings are behind the chip, in "This chat."
    ...(phone() ? ['-', ...chatItems(), ...(memPill() ? [{ label: 'Memory', icon: 'cpu', run: () => memMenu(at('plus')) }] : [])] : ['-', ...setItems('plus')]),
  ];
  // the button a menu hangs on, looked up when it opens: the row may have been drawn again since
  const at = c => crow.querySelector(`[data-c=${c}]`) || crow.querySelector('[data-c=chat]') || crow.querySelector('[data-c=plus]');
  const setItems = c => { const u = usageTop(); return [
    { label: 'Tools', icon: 'bolt', note: tools.length ? `${tools.length} picked` : 'All on', more: true, run: () => toolsMenu(at(c)) },
    { label: 'Folder', icon: 'folder', note: cwd()?.name || 'Home', more: true, run: () => folderMenu(at(c)) },
    ...(u ? [{ label: 'Account limit', icon: 'cpu', note: `${Math.round(u.used_percent)}% used`, more: true, run: () => limitMenu(at(c)) }] : []),
  ]; };
  const chatItems = () => { const m = curModel(), p = PERM[permission()], [tl, fo, li] = setItems('chat'); return [
    { head: 'This chat' },
    { label: 'Model', icon: m?.out ? 'warn' : 'sparkle', note: (m?.name || 'None') + (m?.out ? ', signed out' : ''), more: true, run: () => modelMenu(at('chat')) },
    ...(m && !m.efforts ? [] : [{ label: 'How hard it thinks', compact: 'Effort', icon: 'pulse', note: EFFORT_LABEL[effort()] || '', more: true, run: () => effortMenu(at('chat')) }]),
    { label: 'Permission', icon: p[0], note: p[1], more: true, run: () => permMenu(at('chat')) },
    fo, tl, ...(li ? [li] : []),
  ]; };
  async function toolsMenu(btn) {
    let sets = info.tools;
    if (!sets) {
      const [ts, mcp] = await Promise.all([A.h('/tools/toolsets', agent).catch(e => e), A.h('/mcp/servers', agent).catch(e => e)]);
      const no = x => x instanceof Error;
      if (no(ts) && no(mcp) && (ts.status === 403 || mcp.status === 403)) sets = { closed: true, list: [] };
      else sets = { list: [...(no(ts) ? [] : (Array.isArray(ts) ? ts : ts.toolsets || []).filter(t => t.enabled !== false).map(t => ({ key: t.name, label: t.label || alone(String(t.name).replace(/[_-]+/g, ' ')).replace(/\.$/, '') }))), ...(no(mcp) ? [] : (Array.isArray(mcp) ? mcp : mcp.servers || []).filter(Boolean).map(s => ({ key: 'mcp:' + (s.name || s.id), label: (s.label || s.name || s.id) + ' (MCP)' })))] };
      if (!no(ts) || !no(mcp)) info.tools = sets;
    }
    if (!btn.isConnected) btn = at('plus');   // the row was drawn again while the tools loaded
    const draw = q => sets.closed ? `<p class="cx-mnote">${esc(name)}'s tools are chosen by whoever manages it</p>` : !sets.list.length ? `<p class="cx-mnote">No tools to pick on this AI box</p>`
      : sets.list.filter(t => !q || t.label.toLowerCase().includes(q)).map(t => `<label class="pop-item cx-chk"><input type="checkbox" data-k="${esc(t.key)}"${tools.some(x => x.key === t.key) ? ' checked' : ''}><span>${esc(t.label)}</span></label>`).join('') || `<p class="cx-mnote">No tool has that name</p>`;
    menu(btn, `<div class="cx-msearch"><label class="search">${icon('search')}<input type="search" placeholder="Find a tool" aria-label="Find a tool" autofocus></label></div><div class="cx-mlist">${draw('')}</div>`, m => {
      m.querySelector('input[type=search]').addEventListener('input', e => { m.querySelector('.cx-mlist').innerHTML = draw(e.target.value.trim().toLowerCase()); });
      m.addEventListener('change', e => { const k = e.target.dataset.k; if (!k) return; const t = sets.list.find(x => x.key === k); tools = e.target.checked ? [...tools, t] : tools.filter(x => x.key !== k); store.set('aq3-tools:' + toolSlot(), tools); drawAtts(); });
    }, { width: 260, above: true, label: 'Tools for this chat' });
  }
  async function folderMenu(btn) {
    let ws = info.ws;
    const load = async scan => { ws = info.ws = await A.h('/chat/workspaces', agent, { q: scan ? { scan: 1 } : {} }).catch(e => ({ error: e })); };
    if (!ws) await load(false);
    const open = () => {
      if (!btn.isConnected) btn = at('plus');
      const cur = cwd()?.path || null;
      const items = [{ head: `Where ${name} works` }];
      if (ws.error) items.push({ label: 'Could not read the folders', sub: ws.error.message, icon: 'warn', disabled: true });
      else {
        items.push({ label: 'Home', icon: 'folder', on: !cur || cur === ws.home, run: () => set(null) });
        for (const p of (ws.projects || []).filter(x => !x.archived)) { const path = p.primary_path || (p.folders || [])[0]; if (path) items.push({ label: p.name || path.split('/').pop(), icon: 'folder', on: cur === path, run: () => set({ name: p.name || path.split('/').pop(), path }) }); }
        for (const r of ws.repos || []) { const path = r.path || r; const nm = r.name || String(path).split('/').pop(); if (!items.some(x => x.label === nm)) items.push({ label: nm, icon: 'folder', on: cur === path, run: () => set({ name: nm, path }) }); }
      }
      items.push({ label: 'Other path', icon: 'folder', run: async () => { const v = await A.prompt({ title: 'Work in another folder', label: 'Folder on the AI box', value: cur || ws.home || '' }); if (v) set({ name: v.replace(/\/+$/, '').split('/').pop() || v, path: v }); } }, '-', { label: 'Rescan', icon: 'refresh', run: async () => { await load(true); open(); } });
      listMenu(btn, items, { width: 260, above: true, label: 'Working folder' });
    };
    const set = v => { store.set('cwd:' + agent, folder = v); drawRow(); if (o.sid()) A.toast(`New chats with ${name} start in ${v ? v.name : 'Home'}. This chat keeps its folder.`); };
    open();
  }
  // the first two are the agent's own setting, the third is this chat's: the menu says which is which (board "The Permission Menu")
  function permMenu(btn) {
    const cur = permission(), may = A.mayEdit(agent), base = info.approvals === 'smart' ? 'smart' : 'ask', say = t => `<p class="cx-mnote">${t}</p>`;
    const items = Object.entries(PERM).map(([k, [ic, l, s]]) => ({ label: l, sub: s, icon: ic, on: cur === k, disabled: k !== 'all' && !may && k !== base, run: async () => {
      const key = 'allowAll:' + toolSlot();
      allow = k === 'all';
      if (allow) { store.set(key, true); drawRow(); drawQueue(); return; }
      store.set(key, null);
      const want = k === 'smart' ? 'smart' : 'manual';
      if (info.approvals !== want) {
        const ok = await A.act(null, () => A.ui('/agent-approvals', { method: 'PUT', body: { agent, mode: want } }));
        if (ok !== undefined) info.approvals = want;
      }
      drawRow(); drawQueue();
    } }));
    menu(btn, `<p class="cx-mt">Permissions</p>${say(may ? `All chats, channels and schedules for ${esc(name)}` : `Managed by the agent’s owner`)}${row(items[0], 0)}${row(items[1], 1)}<div class="pop-sep"></div>${say('This chat only')}${row(items[2], 2)}`,
      (m, close) => m.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { close(); items[+b.dataset.i].run(); } }), { role: 'menu', width: 320, above: true, alignLeft: false, label: `Permissions for ${name}` });
  }
  // how hard the model thinks, for this chat
  const effPart = (m = curModel(), cur = effort()) => { return m && !m.efforts ? '' : `<div class="cx-eff-p"><b>Thinking time</b><div class="seg cx-eff" role="tablist" aria-label="How hard it thinks">${effortsOf(m).map(v => `<button type="button" role="tab" data-e="${v}" aria-selected="${v === cur}">${EFFORT_LABEL[v]}</button>`).join('')}</div><small>Longer thinking uses more of your plan.</small></div>`; };
  // A trial selection belongs to the open sheet. Only Apply stores it.
  function modelMenu(btn) {
    let selected = curModel(), level = effort(), future = false;
    const setEffort = value => { level = value; };
    const set = () => {
      if (!selected || selected.out) return '<p class="cx-mnote">Choose an available model.</p>';
      return `<div class="pop-sep"></div>${effPart(selected, level)}
        <fieldset class="cx-apply"><legend>For ${esc(name)}</legend>
          <label><input type="radio" name="chat-scope" value="this" ${future ? '' : 'checked'}>This chat only</label>
          <label><input type="radio" name="chat-scope" value="future" title="Use for every new chat with ${esc(name)}" ${future ? 'checked' : ''}>This and my future chats</label>
          ${def() ? '<button type="button" class="lnk" data-x="clear">Restore agent default for new chats</button>' : ''}
        </fieldset>
        <div class="cx-apply-actions">
          ${A.isAdmin?.() ? `<a class="pop-item" href="${esc(A.href('models', 'agents', agent))}">Agent default ${icon('right')}</a>` : ''}
          <button type="button" class="btn btn-dark cx-use" data-x="apply">Apply</button>
        </div>`;
    };
    const draw = q => {
      const l = (info.models || []).filter(m => !q || (m.name + ' ' + m.group).toLowerCase().includes(q));
      if (!info.models) return `<p class="cx-mnote">${ring()} Loading the models</p>`;
      if (!l.length) return `<p class="cx-mnote">${q ? 'No model has that name' : 'No model is signed in on this AI box'}</p>`;
      let g = '', cur = selected;
      return l.map(m => m.out ? (m.group !== g ? `<div class="cmd-group cx-mgh">${brandLogo([m.provider, m.group, m.id], 16)}<span>${esc((g = m.group))}</span></div><span class="pop-item cx-mout">${icon('warn')}<span class="two"><span>${A.isAdmin?.() ? 'Signed out. Sign in on AI accounts.' : 'Signed out. Contact your admin.'}</span><small>${esc(listWords(l.filter(x => x.group === m.group).map(x => x.name)))} are unavailable</small></span></span>` : '') : (m.group !== g ? `<div class="cmd-group cx-mgh">${brandLogo([m.provider, m.group, m.id], 16)}<span>${esc((g = m.group))}</span></div>` : '') + `<button type="button" class="pop-item cx-mi" data-m="${esc(m.provider + '|' + m.id)}"${is({ provider: cur?.provider, model: cur?.id }, m) ? ' aria-selected="true"' : ''}><span>${esc(m.name)}</span><small class="note-r">${esc(EFFORT_LABEL[!m.efforts ? 'none' : m === cur ? level : newEffort(m)] || '')}</small>${m === cur ? icon('check', 'on') : ''}</button>`).join('');
    };
    menu(btn, modelPanel(draw(''), set()), (m, close) => {
      const find = m.querySelector('input[type=search]'), list = m.querySelector('.cx-mlist');
      const again = () => { list.innerHTML = draw(find.value.trim().toLowerCase()); m.querySelector('.cx-mset').innerHTML = set(); };
      find.addEventListener('input', () => { list.innerHTML = draw(find.value.trim().toLowerCase()); });
      if (!info.models) info.ready.then(() => { if (m.isConnected) { selected = curModel(); level = effort(); again(); } });
      m.addEventListener('change', e => {
        if (!e.target.matches('[name=chat-scope]')) return;
        future = e.target.value === 'future';
      });
      let saving = false;
      m.addEventListener('click', async e => {
        if (saving || A.me !== viewer) return;
        const ef = e.target.closest('[data-e]');
        if (ef) { setEffort(ef.dataset.e); again(); m.querySelector(`[data-e="${ef.dataset.e}"]`)?.focus(); return; }   // the model's row and the switch name the same choice
        const b = e.target.closest('[data-m]');
        if (b) {
          const [provider, ...id] = b.dataset.m.split('|');
          selected = allowedModel(info.models, { provider, model: id.join('|') });
          level = newEffort(selected); again();
          list.querySelector('[aria-selected=true]')?.focus({ preventScroll: true }); return;
        }
        const x = e.target.closest('[data-x]')?.dataset.x;
        if (x === 'apply' || x === 'clear') {
          if (!selected || selected.out) return;
          const choice = { provider: selected.provider, model: selected.id, effort: level };
          saving = true;
          try {
            if (future || x === 'clear') await setDef(x === 'clear' ? null : choice);
            if (viewer !== A.me || !el.isConnected) return;
            if (x === 'apply') choose(choice);
            else drawRow();
            if (m.isConnected) close();
          } catch { A.toast('Could not save your model setting. Try again.', 'neg'); }
          finally { saving = false; }
          return;
        }
        if (x === 'refresh') {
          forgetAgent(agent); const fresh = agentInfo(A, agent);
          selected = null; info.models = null; info.ready = fresh.ready.then(() => { if (viewer === A.me) Object.assign(info, fresh); });
          again(); await info.ready;
          if (viewer !== A.me || !el.isConnected) return;
          selected = curModel(); level = effort(); again(); drawRow();
        }
        if (e.target.closest('a')) close();
      });
    }, { width: 380, above: true, label: 'Model for this chat', cls: 'cx-modelmenu' });
  }
  function effortMenu(btn) {
    menu(btn, effPart() || '<p class="cx-mnote">This model does not think before it answers</p>', (el2, close) => el2.addEventListener('click', e => { const b = e.target.closest('[data-e]'); if (!b) return; setEffort(b.dataset.e); close(); }), { width: 360, above: true, label: 'How hard it thinks' });
  }
  function limitMenu(btn) {
    const u = info.usage, top = usageTop(); if (!u || !top) return;
    const resets = top.resets_at ? new Date(typeof top.resets_at === 'number' ? top.resets_at * (top.resets_at < 1e12 ? 1000 : 1) : top.resets_at) : null;
    menu(btn, `<div class="cx-mcard"><div class="cx-limit-top">${fillRing(top.used_percent / 100, 32)}<span class="two"><span>${Math.round(top.used_percent)}% of ${esc(/week/i.test(top.label || '') ? 'this week' : String(top.label || 'the limit').toLowerCase())} used</span><small>${esc(alone([u.label + ' account', resets && isFinite(resets) ? 'Resets ' + resets.toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' }) : ''].filter(Boolean).join('. ')))}</small></span></div>
      ${(u.windows || []).filter(w => w.used_percent != null).map(w => meter(esc(alone(/^\d/.test(w.label || '') ? 'This ' + w.label : w.label || 'Limit').replace(/\.$/, '')), Math.round(w.used_percent) + '%', '', w.used_percent / 100)).join('')}<p class="cx-mnote">Near 90% aqeelOS moves new chats to the next account in Models</p></div>`, null, { width: 340, above: true, label: 'The account limit' });
  }
  // how much of the agent's memory this chat fills (board "R6 Thread Edit And Memory"): the server sums the chat the
  // agent still sees, about 4 characters a token, against the size where the engine shortens it. Out of the way under
  // 50%, amber from 80%. Its own word on the pill, so it is never read as the account limit beside it.
  const memPct = () => { const f = o.fill && o.fill(); return f && f.limit ? Math.min(100, Math.round(f.tokens / f.limit * 100)) : null; };
  const memPill = () => { const v = memPct(); if (v == null || v < 50) return ''; return `<button class="cx-pick cx-mem${v >= 80 ? ' hot' : ''}" type="button" data-c="mem" aria-label="This chat fills about ${v}% of ${esc(name)}'s memory" aria-haspopup="dialog" aria-expanded="false">${fillRing(v / 100)}<span>Memory</span><span class="num">${v}%</span></button>`; };
  function memMenu(btn) {
    const f = o.fill && o.fill(), v = memPct(); if (v == null) return;
    const tp = Math.min(100, Math.round(f.tools / f.limit * 100)), mp = Math.max(0, v - tp);
    menu(btn, `<div class="cx-mcard"><div class="cx-limit-top">${fillRing(v / 100, 32)}<span class="two"><span>This chat fills about ${v}% of ${esc(name)}'s memory</span><small>An estimate from the chat's length</small></span></div>
      ${meter('Messages', mp + '%', '', mp / 100)}${meter('Tool results', tp + '%', '', tp / 100)}
      <p class="cx-mnote">When it is full, ${esc(name)} sums up the oldest messages and keeps only the summary. Shorten it now, or start a new chat.</p>
      <div class="cx-mem-acts"><button class="btn btn-sm" type="button" data-m="short">Shorten it now</button><button class="btn btn-sm btn-ghost" type="button" data-m="new">New chat</button></div></div>`,
    (el, close) => el.addEventListener('click', e => { const m = e.target.closest('[data-m]'); if (!m) return; close(); if (m.dataset.m === 'short') o.onSlash && o.onSlash('/compress', ''); else o.onSlash && o.onSlash('/new', ''); }),
    { width: 340, above: true, label: 'How full the chat is' });
  }
  // a secret you send yourself (board "Send a secret"): what it is, its name in capitals, the value hidden
  function secret() {
    const kinds = ['API key', 'Password', 'Token', 'Other'];
    dialog(`<h3>Send a secret</h3><p>It goes to the AI box's key store for ${esc(name)}. The chat only shows its name.</p>
      <div class="form"><label class="field"><span>What is it</span><select class="input" name="kind">${kinds.map(k => `<option>${k}</option>`).join('')}</select></label>
      <label class="field"><span>Name</span><input class="input" name="name" autocomplete="off" spellcheck="false" placeholder="SLACK_BOT_TOKEN" autofocus><small class="card-note" data-hint>Capital letters and underscores. Agents ask for it by this name.</small></label>
      <label class="field"><span>Value</span><span class="cx-pw"><input class="input" name="value" type="password" autocomplete="off" spellcheck="false" placeholder="Paste it here"><button class="icbtn" type="button" data-eye aria-label="Show the value" aria-pressed="false">${icon('eye')}</button></span><small class="card-note" data-eyehint hidden>Hidden again in 30 s</small></label></div>
      <p class="signin-err" role="alert"></p>
      <div class="dialog-acts"><button class="btn btn-ghost" type="button" data-no>Cancel</button><button class="btn btn-dark" type="button" data-go>${icon('lock')}<span>Send Securely</span></button></div>`, (box, end) => {
      const nm = box.querySelector('[name=name]'), val = box.querySelector('[name=value]'), hint = box.querySelector('[data-hint]'), err = box.querySelector('.signin-err');
      let eyeT = 0;
      box.querySelector('[data-eye]').addEventListener('click', e => { const b = e.currentTarget, on = val.type === 'password'; val.type = on ? 'text' : 'password'; b.setAttribute('aria-pressed', on); box.querySelector('[data-eyehint]').hidden = !on; clearTimeout(eyeT); if (on) eyeT = setTimeout(() => { val.type = 'password'; b.setAttribute('aria-pressed', 'false'); box.querySelector('[data-eyehint]').hidden = true; }, 30000); });
      const okName = () => /^[A-Z][A-Z0-9_]{1,63}$/.test(nm.value.trim());
      nm.addEventListener('input', () => { const bad = nm.value && !okName(); nm.classList.toggle('bad', !!bad); hint.classList.toggle('neg', !!bad); hint.textContent = bad ? 'Use capital letters and underscores, for example SLACK_TOKEN' : 'Capital letters and underscores. Agents ask for it by this name.'; });
      box.querySelector('[data-go]').addEventListener('click', async e => {
        err.textContent = '';
        if (!okName()) { nm.dispatchEvent(new Event('input')); nm.classList.add('bad'); nm.focus(); return; }
        if (!val.value) { err.textContent = 'Paste the value first'; val.focus(); return; }
        const r = await A.act(e.currentTarget, () => A.ui('/secrets/give', { body: { agent, label: box.querySelector('[name=kind]').value + ' ' + nm.value.trim(), name: nm.value.trim(), value: val.value } }));
        if (!r) return;
        val.value = ''; end();
        A.toast('Sent securely. Stored as ' + (r.name || nm.value.trim()) + '.');
        if (r.message) o.onTell && o.onTell(r.message);
      });
    }, { label: 'Send a secret' });
  }
  // dictation: recorded here, written out on the AI box (voice.js); at most 5 minutes
  async function dictate() {
    if (dict) return;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { A.toast(e.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it in the browser’s site settings.' : 'No microphone found', 'neg'); return; }
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined), chunks = [];
    rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    dict = { t0: Date.now(), rec, stream, chunks, cancel: false };
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop()); clearInterval(dict.timer);
      const was = dict; dict = null; drawRow();
      if (was.cancel) return;
      const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
      if (blob.size < 1500) { A.toast('It heard nothing. Try again.', 'neg'); return; }
      A.toast('Writing out what you said');
      try {
        const data_url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
        const r = await A.h('/audio/transcribe', 'default', { body: { data_url, mime_type: blob.type.split(';')[0] } });
        const t = String(r?.transcript || '').trim();
        if (!t) { A.toast('It caught no words. Try again closer to the microphone.', 'neg'); return; }
        ta.value = (ta.value ? ta.value.replace(/\s*$/, ' ') : '') + t; saveDraft(); grow(); drawRow(); ta.focus();
      } catch (e) { A.toast('Could not write it out: ' + (e.message || 'the AI box did not answer'), 'neg'); }
    };
    rec.start(1000);
    dict.timer = setInterval(() => { const d = crow.querySelector('[data-dt]'); if (d && dict) d.textContent = clockDur(Date.now() - dict.t0); if (dict && Date.now() - dict.t0 > 5 * 60e3) rec.stop(); }, 500);
    drawRow();
  }

  // ---------- clicks and keys ----------
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-c]');
    if (b) {
      const c = b.dataset.c;
      if (c === 'send') send();
      else if (c === 'stop') { b.disabled = true; o.onStop(); }
      else if (c === 'plus') listMenu(b, plusItems(), { width: 264, above: true, label: 'Add files and more' });
      else if (c === 'chat') listMenu(b, chatItems(), { width: 300, above: true, label: 'This chat' });
      else if (c === 'dict-cancel') { if (dict) { dict.cancel = true; dict.rec.stop(); } }
      else if (c === 'dict-done') { if (dict) dict.rec.stop(); }
      else if (c === 'perm') permMenu(b);
      else if (c === 'model') modelMenu(b);
      else if (c === 'limit') limitMenu(b);
      else if (c === 'mem') memMenu(b);
      else if (c === 'browser-off') o.onBrowserOff && o.onBrowserOff();
      else if (c === 'about-off') o.onAboutOff?.();
      return;
    }
    const md = e.target.closest('button[data-mode]');
    if (md) { mode = md.dataset.mode; store.set('aq3-sendmode', mode); drawAtts(); drawRow(); ta.focus(); return; }
    const retry = e.target.closest('[data-retry-file]');
    if (retry) { const [a] = atts.splice(+retry.dataset.retryFile, 1); if (a.thumb) URL.revokeObjectURL(a.thumb); add([a.file]); return; }
    const u = e.target.closest('[data-unatt]'); if (u) { const [file] = atts.splice(+u.dataset.unatt, 1); if (file.thumb) URL.revokeObjectURL(file.thumb); saveDraft(); drawAtts(); drawRow(); ta.focus(); return; }
    const ut = e.target.closest('[data-untool]'); if (ut) { tools.splice(+ut.dataset.untool, 1); store.set('aq3-tools:' + toolSlot(), tools); drawAtts(); ta.focus(); return; }
    const detail = e.target.closest('[data-detail]');
    if (detail) {
      const p = o.queue().find(x => x.sendId === detail.closest('[data-item]').dataset.item);
      if (p) dialog(`<h3>Message</h3><div class="cx-outgoing-text">${esc(queuedRow(p).full)}</div><div class="dialog-acts"><button type="button" class="btn" data-no>Close</button></div>`, null, { label: 'Message', onClose: () => (detail.isConnected ? detail : ta).focus() });
      return;
    }
    const q = e.target.closest('[data-q]'); if (q) { o.onQueue(q.dataset.q, q.closest('[data-item]').dataset.item); drawQueue(); ta.focus(); return; }
    if (e.target === comp || e.target.closest('.cx-ctl') === null && e.target.closest('.cx-comp') && !e.target.closest('button, a, input, textarea')) ta.focus();
  });
  const retire = () => {
    if (!active() || warned) return;
    if (editing) { aside = { text: '', files: [] }; return; }
    ta.value = ''; atts = []; grow(); drawAtts(); drawRow();
  };
  let unwatchDraft = saved.onReceipt(retire);
  ta.addEventListener('pointerdown', () => { parked = false; });
  ta.addEventListener('input', () => { parked = false; grow(); saveDraft(); slash(); drawRow(); });
  ta.addEventListener('keydown', e => {
    if (parked && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); return; }
    if (/^(Arrow|Home|End|Page)/.test(e.key)) parked = false;
    if (!slashEl.hidden && e.key === 'Escape') { e.preventDefault(); hideSlash(); return; }
    if (!slashEl.hidden && ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Tab'].includes(e.key)) {
      e.preventDefault(); const all = [...slashEl.querySelectorAll('[data-slash]')], i = all.findIndex(x => x.getAttribute('aria-selected') === 'true');
      const n = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowUp' ? -1 : 1) + all.length) % all.length; all.forEach((x, k) => x.setAttribute('aria-selected', k === n)); return;
    }
    if (!slashEl.hidden && e.key === 'Enter' && !/\s/.test(ta.value)) { const s = slashEl.querySelector('[aria-selected="true"]'); if (s) { e.preventDefault(); ta.value = s.dataset.slash + ' '; hideSlash(); drawRow(); return; } }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (!phone() || e.ctrlKey || e.metaKey)) { e.preventDefault(); send(true); }
    if (e.key === 'Escape' && o.running() && !ta.value) { e.preventDefault(); o.onStop(); }
  });
  ta.addEventListener('focus', () => { document.documentElement.classList.add('typing'); el.classList.add('focus'); });
  ta.addEventListener('blur', () => { document.documentElement.classList.remove('typing'); el.classList.remove('focus'); });
  const wide = matchMedia('(max-width: 640px)'), turned = () => drawRow(); wide.addEventListener('change', turned);
  const viewport = window.visualViewport;
  const fit = () => comp.classList.toggle('typing', viewport?.scale === 1 && viewport.height < innerHeight - 80);
  viewport?.addEventListener('resize', fit); fit();
  info.ready.then(() => { if (el.isConnected) drawRow(); });
  drawRow(); drawAtts(); drawQueue();
  if (ta.value) requestAnimationFrame(grow); // The dock has no width until it is mounted.
  ready = true;
  return {
    el, drawQueue,
    update() { drawRow(); drawAtts(); drawQueue(); },
    focus() { ta.focus(); },
    edited: () => replacement.read(),
    orphan(edit) {
      if (!active() || warned) return false;
      const previous = saved.key(), { text, files } = edit;
      if (!text && !files?.length) return false;
      if (!saved.write({ text, files }, null)) { A.toast('Could not move your edit. Free up space and reopen the chat.'); return false; }
      if (editing) { ta.value = aside.text; atts = aside.files; editing = aside = null; }
      if (previous) saved.select(previous); else restoreDraft();
      replacement.received(replacement.key()); updateCopies(); grow(); drawAtts(); drawRow(); return true;
    },
    beginEdit(original, turn, text, files) {
      if (editing) return false;
      aside = { text: ta.value, files: atts }; atts = unpack(files);
      editing = { original, turn }; ta.value = text; saveDraft(); updateCopies(); grow(); drawAtts(); drawRow(); ta.focus(); return true;
    },
    cancelEdit() { finishEdit(); return true; },
    setText(t) { ta.value = t; grow(); saveDraft(); drawRow(); ta.focus(); },
    openModel() { modelMenu(at('model')); },
    openEffort() { effortMenu(at('model')); },
    setEffort,
    canRefocus() { return el.isConnected && !ta.value && !atts.length; },
    async revalidate(settings) {
      if (A.me !== viewer) return false;
      forgetAgent(agent);
      const fresh = agentInfo(A, agent); await fresh.ready;
      if (A.me !== viewer) return false;
      Object.assign(info, fresh);
      const selected = settings?.choice || chosen();
      const ok = !!allowedModel(info.models, selected) && (!settings || !!settle(settings));
      if (!ok) A.toast('The queued model is unavailable. Your message is still in the queue.');
      return ok;
    },
    editOutgoing(p) {
      if (editing || dict || warned || !active()) return false;
      const files = p.files || [...(p.images || []), ...(p.paths || []).map(path => ({ path, name: path.split('/').pop() }))];
      if (!saved.write(files.length ? { text: p.text, files } : p.text, null)) return false;
      restoreDraft(); grow(); drawAtts(); drawRow(); updateCopies(); ta.focus(); return true;
    },
    sendSettings,
    moveDraft() {
      if (!active()) return;
      const oldKeySid = slot;
      // the new chat keeps the model it starts with, also when you change what new chats start with later
      const ck = 'aq3-chatmodel:' + agent + ':' + oldKeySid, initial = allowedModel(info.models, def());
      const cm = selection || (initial ? { provider: initial.provider, model: initial.id, effort: def()?.effort || effort() } : null);
      store.set(ck, null); if (cm) store.set(ownKey(), selection = cm);
      unwatchDraft();
      if (!saved.moveGroup(scope())) A.toast('Your draft is still in New chat.');
      saved = messages(); unwatchDraft = saved.onReceipt(retire); updateCopies();
      for (const k of ['aq3-tools:', 'allowAll:']) {
        const key = k + slot + ':' + agent, value = k === 'allowAll:' ? allow : tools;
        if (value) { store.set(k + o.sid(), value); store.set(key, null); }
      }
    },
    destroy() { unwatchDraft(); viewport?.removeEventListener('resize', fit); removeEventListener('storage', changed); atts.concat(aside?.files || []).forEach(a => a.thumb && URL.revokeObjectURL(a.thumb)); atts = []; wide.removeEventListener('change', turned); if (dict) { dict.cancel = true; try { dict.rec.stop(); } catch (e) { /* stopped */ } } closeMenu(false); },
  };
}
export { tag };
