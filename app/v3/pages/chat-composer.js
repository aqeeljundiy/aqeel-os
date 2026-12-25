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
import { ring, fillRing, menu, listMenu, closeMenu, dialog, upload, kindWord, clockDur, row } from './chat-ui.js';

export const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
export const EFFORT_LABEL = { none: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' };
const EFFORT_SHOWN = ['none', 'low', 'medium', 'high', 'ultra'];
const MAX = 200 * 1048576, INLINE = 8 * 1048576;
const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
export const SLASH = [['/new', 'New chat'], ['/model', 'Change the model'], ['/reasoning', 'How hard it thinks'], ['/title', 'Rename this chat'], ['/fork', 'Copy into a new chat'], ['/compress', 'Shorten the chat so far'], ['/reload', 'Load the chat again'], ['/clear', 'Clear the screen']];

// what you chose for every new chat with an agent: kept with your other settings on the AI box, so it is the same on every device
const DEF = 'hui-chat-model:';
// what an agent's composer knows, loaded once per agent and kept while the page is open
const CACHE = {};
function agentInfo(A, agent) {
  if (CACHE[agent]) return CACHE[agent];
  const c = CACHE[agent] = { models: null, usage: null, effortDefault: null, approvals: null, ws: null, tools: null };
  c.ready = Promise.all([
    A.ui('/accounts/models', { q: { agent } }).catch(() => null),
    A.g('/api/model/options', agent).catch(() => null),
    A.h('/config', agent).catch(() => null),
    A.ui('/agent-approvals', { q: { agent } }).catch(() => null),
    A.ui('/accounts').catch(() => null),
    A.ui('/prefs').catch(() => null),
  ]).then(([acc, opt, cfg, ap, ai, pf]) => {
    try { c.def = JSON.parse(pf?.prefs?.[DEF + agent] || 'null'); } catch (e) { c.def = null; }
    const list = [];
    if (acc && Array.isArray(acc.providers) && acc.providers.some(p => (p.models || []).length)) {
      for (const p of acc.providers) for (const m of p.models || []) list.push({ provider: p.provider || p.slug, group: alone([p.name, p.account].filter(Boolean).join(' account, ') || 'Models'), id: m.id, name: m.name || m.label || m.id, efforts: m.efforts, effortIds: m.effortIds, defaultEffort: m.defaultEffort, current: !!m.current });
    } else if (opt) {
      for (const p of opt.providers || []) if (p.authenticated !== false) for (const m of p.models || []) { const id = typeof m === 'string' ? m : m.id; list.push({ provider: p.slug, group: alone((p.name || p.slug) + ' account'), id, name: (typeof m === 'object' && (m.label || m.name)) || id, efforts: m.reasoning ? EFFORT_SHOWN : null, current: (opt.current?.model || opt.model) === id }); }
    }
    // a signed-out account keeps its group in the menu with a note, never as working picks (audit round 3)
    const st = ai?.states || {}, outKey = k => (ai?.signedOut || []).some(x => x.key === k) || ['needs-signin', 'dead'].includes(st[k]);
    const isOut = pv => !ai ? false : /^claude/.test(pv) ? (ai.accounts || []).length > 0 && !(ai.accounts || []).some(a => a.signedIn && !outKey('claude:' + a.id)) : outKey('p:' + pv);
    for (const m of list) m.out = isOut(m.provider);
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

// ---------- the composer ----------
// o: { agent, name, mode: 'start'|'full', sid(), running(), conn(), readOnly, onSend(payload), onStop(),
//      asks() (does the reply wait for you), onSlash(cmd, arg), queue(), onQueue(action, i), browser(): {linked}, onBrowserOff(), placeholder }
export function composer(A, o) {
  const agent = o.agent, name = o.name;
  const info = agentInfo(A, agent);
  const el = document.createElement('div');
  el.className = 'cx-dock-in';
  const draftKey = () => 'draft:' + agent + ':' + (o.sid() || 'new');
  let atts = [], tools = store.get('aq3-tools:' + (o.sid() || 'new:' + agent), []), mode = store.get('aq3-sendmode', 'steer');
  let dict = null; // dictation: { t0, rec, stream, chunks, timer, cancel }

  if (o.readOnly) {
    el.innerHTML = `<p class="note cx-ro" data-tone="grey">${icon('lock')}<span>${esc(o.readOnly)}</span></p>`;
    return { el, update() {}, focus() {}, setText() {}, drawQueue() {}, destroy() {} };
  }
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
  ta.value = store.get(draftKey(), '') || '';
  const phone = () => A.phone();

  // ---------- the row of controls ----------
  // 23 Dec 2026 (board "The Model Menu"): a chat keeps its own model and its own effort, both sent with every message, so a
  // choice here never changes another chat. Without one it follows what you chose for every new chat, then the agent's own
  const ownKey = () => 'aq3-chatmodel:' + agent + ':' + (o.sid() || 'new');
  const own = () => store.get(ownKey(), null);
  const def = () => info.def || store.get('aq3-model:' + agent, null);
  const chosen = () => own() || def();
  const curModel = () => {
    const l = info.models || [], c = chosen();
    return l.find(m => c && m.id === c.model && m.provider === c.provider) || l.find(m => m.current) || null;
  };
  const ovr = m => { const o = m && info.effortOf?.[m.id]; return o && typeof o === 'object' ? o.effort : o || null; };
  const is = (c, m) => !!(c && m && c.model === m.id && c.provider === m.provider);
  // how hard a new chat with this model would think
  const newEffort = m => (is(info.def, m) && info.def.effort) || store.get('effort:' + agent + ':' + (m?.id || ''), null) || store.get('effort:' + agent, null) || ovr(m) || m?.defaultEffort || info.effortDefault || 'medium';
  const effort = () => { const c = own(), m = curModel(); return (c?.effort && (!m || is(c, m)) && c.effort) || newEffort(m); };
  // is what this chat uses also what your new chats start with
  const forAll = () => { const m = curModel(); return is(def(), m) && newEffort(m) === effort(); };
  const setDef = v => {
    const old = def(); info.def = v;
    if (old) store.set('effort:' + agent + ':' + old.model, null);
    store.set('aq3-model:' + agent, v && { provider: v.provider, model: v.model });
    if (v) store.set('effort:' + agent + ':' + v.model, v.effort || null);
    return A.act(null, () => A.ui('/prefs', { method: 'PUT', body: v ? { set: { [DEF + agent]: JSON.stringify(v) } } : { del: [DEF + agent] } }));
  };
  // a model or an effort picked for this chat; while "Use for every new chat" is on, the pick is for those too
  const choose = v => { const all = forAll(); store.set(ownKey(), v); if (all) setDef({ ...v, effort: v.effort || effort() }); drawRow(); };
  const setEffort = v => { const m = curModel(); if (m) choose({ provider: m.provider, model: m.id, effort: v }); else store.set('effort:' + agent, v); drawRow(); };
  const effortsOf = m => { const e = m?.efforts; return Array.isArray(e) && e.length ? e.filter(x => EFFORTS.includes(x)) : EFFORT_SHOWN; };
  // a model that cannot think first gets no word: its choice would not be sent (sendSettings)
  const effortWord = () => { const m = curModel(); if (m && !m.efforts) return ''; const e = effort(); return e === 'none' ? ', thinking off' : ', ' + (EFFORT_LABEL[e] || 'Medium').toLowerCase(); };
  const permission = () => (store.get('allowAll:' + (o.sid() || 'new:' + agent), false) ? 'all' : info.approvals === 'smart' ? 'smart' : 'ask');
  const PERM = { ask: ['lock', 'Ask me', 'Asks before anything that changes files or sends'], smart: ['sparkle', 'Smart', 'Asks only for risky commands'], all: ['bolt', 'Allow all', 'Never asks. Use it only in a test folder.'] };
  const cwd = () => store.get('cwd:' + agent, null);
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
    const text = !!ta.value.trim() || atts.some(a => a.ok);
    comp.classList.toggle('running', running);
    if (dict) {
      setRow(`<span class="cx-listen">${ring(14, 'neg')}<span>Listening. <span class="num" data-dt>0:00</span> of 5:00.</span></span><span class="grow"></span><button class="btn btn-ghost" type="button" data-c="dict-cancel">Cancel</button><button class="btn" type="button" data-c="dict-done">Done</button>`);
      return;
    }
    let left = '', right = '';
    const plus = `<button class="icbtn" type="button" data-c="plus" aria-label="Add files and more" title="Add files and more" aria-haspopup="menu" aria-expanded="false">${icon('plus')}</button>`;
    const m = curModel(), u = usageTop(), p = PERM[permission()];
    // round 3: the button says so when the model's account is signed out, as its menu does
    const mName = m ? m.name : chosen()?.model || 'Model', mNote = m?.out ? 'Signed out' : '';
    const full = mNote ? mName : mName + effortWord();
    // while it works and nothing is typed, Stop stands where Send was; typed words go in as Steer or Queue
    const send = running && !text ? `<button class="cx-send stop${o.asks?.() ? ' quiet' : ''}" type="button" data-c="stop" aria-label="Stop" title="Stop"><i></i></button>`
      : `<button class="cx-send${text ? ' dark' : ''}" type="button" data-c="send" aria-label="${running ? (mode === 'queue' ? 'Queue it' : 'Steer') : 'Send'}"${text ? '' : ' disabled'}>${icon('send')}</button>`;
    const steer = `<div class="seg cx-mode" role="tablist" aria-label="While it works">${[['steer', 'Steer'], ['queue', 'Queue']].map(([v, l]) => `<button type="button" role="tab" data-mode="${v}" aria-selected="${mode === v}">${l}</button>`).join('')}</div>`;
    if (ph) {
      left = `${plus}<button class="cx-chip${mNote ? ' has-note' : ''}" type="button" data-c="chat" aria-haspopup="menu" aria-expanded="false" aria-label="This chat: ${esc(full + (mNote ? ', signed out' : ''))}">${mNote ? icon('warn') : ''}<span>${esc(running && text ? mName : full)}</span></button>`;
      right = `${running ? '' : memPill()}${running && text ? steer : ''}${send}`;
    } else {
      const c = chosen();
      left = `${plus}${pick(mNote ? 'warn' : '@' + [m?.id || c?.model, m?.provider || c?.provider, m?.group].join('|'), full, 'model', '', mNote)}`;
      // the account limit stands in the row only when it is nearly used up; otherwise it is behind plus
      right = `${running ? '' : memPill()}${u && u.used_percent >= 80 ? `<button class="cx-pick cx-limit" type="button" data-c="limit" aria-label="${Math.round(u.used_percent)}% of the account limit used" aria-haspopup="dialog" aria-expanded="false">${fillRing(u.used_percent / 100)}<span class="num">${Math.round(u.used_percent)}%</span></button>` : ''}${pick(p[0], p[1], 'perm')}${running && text ? steer : ''}${send}`;
    }
    setRow(`<div class="cx-ctl">${left}</div><div class="cx-right">${right}</div>`);
    // under the box: a connection that dropped, else the keys while you type. Offline has its own note above the box
    const c = o.conn(), bad = c !== 'Connected' && c !== 'Offline', hint = el.querySelector('.cx-hint');
    hint.hidden = !bad && !ta.value.trim(); hint.dataset.tone = !bad ? '' : c === 'Reconnecting' ? 'blue' : 'neg';
    hint.textContent = bad ? c : 'Enter to send, Shift Enter for a new line';
    // Team view on: said to everybody who chats here, as long as nothing else is said there
    if (hint.hidden && A.teamView) { hint.hidden = false; hint.textContent = 'Admins can review chats here'; }
    if (ready) o.onRow?.();
    ta.placeholder = o.placeholder ? o.placeholder(running, mode) : running ? `Tell ${name} something while it works` : `Message ${name}`;
  };
  const drawAtts = () => {
    const b = o.browser ? o.browser() : null;
    const chips = [
      ...atts.map((a, i) => `<span class="cx-att${a.err ? ' bad' : ''}">${a.thumb ? `<img src="${esc(a.thumb)}" alt="">` : `<span class="icbox">${icon(a.err ? 'warn' : a.kind === 'image' ? 'image' : 'doc')}</span>`}<span class="two"><span>${esc(a.name)}</span>${a.err ? `<small>${esc(a.err)}</small>` : a.p != null && a.p < 1 ? `<span class="cx-bar"><i style="--f:${a.p.toFixed(3)}"></i></span>` : `<small>${esc(kindWord(a.name).replace(/^an? /, '').replace(/^./, c => c.toUpperCase()))}</small>`}</span><button class="icbtn cx-x" type="button" data-unatt="${i}" aria-label="Remove ${esc(a.name)}">${icon('x')}</button></span>`),
      ...tools.map((t, i) => `<span class="cx-tchip">${esc(t.label)}<button type="button" data-untool="${i}" aria-label="Stop using ${esc(t.label)}">${icon('x')}</button></span>`),
      ...(b && b.linked ? [`<span class="cx-tchip grey">${icon('globe')}In my browser<button type="button" data-c="browser-off" aria-label="Stop using my browser">${icon('x')}</button></span>`] : []),
    ];
    attsEl.hidden = !chips.length; attsEl.innerHTML = chips.join('');
  };
  const drawQueue = () => {
    const q = o.queue ? o.queue() : [];
    qEl.hidden = !q.length;
    qEl.innerHTML = q.map((x, i) => `<div class="cx-next">${icon('calendar')}<span>Next: ${esc(x.text.replace(/\s+/g, ' ').slice(0, 140))}</span><button class="btn btn-ghost" type="button" data-q="next" data-i="${i}">Send Next</button><button class="icbtn" type="button" data-q="drop" data-i="${i}" aria-label="Do not send it">${icon('x')}</button></div>`).join('');
  };
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(phone() ? 140 : 240, ta.scrollHeight) + 'px'; };
  const saveDraft = () => store.set(draftKey(), ta.value || null);

  // ---------- attachments ----------
  const add = files => {
    for (const f of files) {
      const kind = /^image\//.test(f.type) ? 'image' : 'file';
      const a = { name: f.name, kind, size: f.size };
      if (f.size > MAX) { a.err = 'Too big. 200 MB at most.'; atts.push(a); continue; }
      if (kind === 'image' && f.size <= INLINE) {
        a.thumb = URL.createObjectURL(f);
        a.ready = new Promise(ok => { const r = new FileReader(); r.onload = () => { a.url = r.result; a.ok = true; ok(); drawRow(); }; r.onerror = () => { a.err = 'Could not read it'; ok(); drawAtts(); }; r.readAsDataURL(f); });
      } else {
        const p = String(A.me?.home || '~').replace(/\/+$/, '') + '/uploads/' + new Date().toISOString().slice(0, 10) + '-' + Math.random().toString(36).slice(2, 8) + '-' + f.name.replace(/[^\w.\- ]+/g, '_');
        a.p = 0;
        a.ready = upload(agent, f, p, v => { a.p = v; const bar = attsEl.querySelectorAll('.cx-att')[atts.indexOf(a)]?.querySelector('.cx-bar i'); if (bar) bar.style.setProperty('--f', v.toFixed(3)); })
          .then(path => { a.path = path; a.p = 1; a.ok = true; }, e => { a.err = e.message || 'The upload stopped'; })
          .finally(() => { drawAtts(); drawRow(); });
      }
      atts.push(a);
    }
    drawAtts(); drawRow();
  };
  el.querySelectorAll('input[type=file]').forEach(i => i.addEventListener('change', () => { add([...i.files]); i.value = ''; }));
  ta.addEventListener('paste', e => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); add(fs); } });
  comp.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); comp.classList.add('drop'); } });
  comp.addEventListener('dragleave', () => comp.classList.remove('drop'));
  comp.addEventListener('drop', e => { e.preventDefault(); comp.classList.remove('drop'); add([...(e.dataTransfer?.files || [])]); });

  // ---------- sending ----------
  async function send() {
    let text = ta.value.trim();
    if (!text && !atts.some(a => a.ok || a.ready)) return;
    if (/^\/\S+/.test(text) && !atts.length) { const [cmd, ...rest] = text.split(/\s+/); if (SLASH.some(s => s[0] === cmd)) { ta.value = ''; saveDraft(); grow(); hideSlash(); o.onSlash(cmd, rest.join(' ').trim()); drawRow(); return; } }
    const pending = atts.filter(a => !a.err);
    if (pending.some(a => !a.ok)) { A.toast('Waiting for the files to finish uploading'); await Promise.all(pending.map(a => a.ready)); }
    const ok = atts.filter(a => a.ok);
    const payload = { text, images: ok.filter(a => a.url).map(a => ({ url: a.url, name: a.name })), paths: ok.filter(a => a.path).map(a => a.path), tools: tools.slice(), mode: o.running() ? mode : null };
    atts.forEach(a => a.thumb && setTimeout(() => URL.revokeObjectURL(a.thumb), 60000));
    atts = []; ta.value = ''; saveDraft(); grow(); drawAtts(); hideSlash();
    await o.onSend(payload);
    drawRow();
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
    { label: 'Add Files or Pictures', icon: 'doc', run: () => el.querySelector('[data-f=files]').click() },
    { label: 'Send a Secret', icon: 'key', run: secret },
    ...(dictates() ? [{ label: 'Dictate', icon: 'mic', run: dictate }] : []),
    // on a phone the settings are behind the chip, in "This chat."
    ...(phone() ? [] : ['-', ...setItems('plus')]),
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
    ...(m && !m.efforts ? [] : [{ label: 'How hard it thinks', icon: 'pulse', note: EFFORT_LABEL[effort()] || '', more: true, run: () => effortMenu(at('chat')) }]),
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
      m.addEventListener('change', e => { const k = e.target.dataset.k; if (!k) return; const t = sets.list.find(x => x.key === k); tools = e.target.checked ? [...tools, t] : tools.filter(x => x.key !== k); store.set('aq3-tools:' + (o.sid() || 'new:' + agent), tools); drawAtts(); });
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
    const set = v => { store.set('cwd:' + agent, v); drawRow(); if (o.sid()) A.toast(`New chats with ${name} start in ${v ? v.name : 'Home'}. This chat keeps its folder.`); };
    open();
  }
  // the first two are the agent's own setting, the third is this chat's: the menu says which is which (board "The Permission Menu")
  function permMenu(btn) {
    const cur = permission(), may = A.mayEdit(agent), base = info.approvals === 'smart' ? 'smart' : 'ask', say = t => `<p class="cx-mnote">${t}</p>`;
    const items = Object.entries(PERM).map(([k, [ic, l, s]]) => ({ label: l, sub: s, icon: ic, on: cur === k, disabled: k !== 'all' && !may && k !== base, run: async () => {
      const key = 'allowAll:' + (o.sid() || 'new:' + agent);
      if (k === 'all') { store.set(key, true); drawRow(); return; }
      store.set(key, null);
      const want = k === 'smart' ? 'smart' : 'manual';
      if (info.approvals !== want) {
        const ok = await A.act(null, () => A.ui('/agent-approvals', { method: 'PUT', body: { agent, mode: want } }));
        if (ok !== undefined) info.approvals = want;
      }
      drawRow();
    } }));
    menu(btn, `<p class="cx-mt">What ${esc(name)} may do alone</p>${say(may ? `These 2 change ${esc(name)} everywhere, in every chat, channel and schedule` : `Whoever manages ${esc(name)} chooses between these two`)}${row(items[0], 0)}${row(items[1], 1)}<div class="pop-sep"></div>${say('This one changes only this chat')}${row(items[2], 2)}`,
      (m, close) => m.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { close(); items[+b.dataset.i].run(); } }), { role: 'menu', width: 320, above: true, alignLeft: false, label: `What ${name} may do alone` });
  }
  // how hard the model thinks, for this chat
  const effPart = () => { const m = curModel(), cur = effort(); return m && !m.efforts ? '' : `<div class="cx-eff-p"><b>How hard ${esc(m ? m.name : 'the model')} thinks</b><div class="seg cx-eff" role="tablist" aria-label="How hard it thinks">${effortsOf(m).map(v => `<button type="button" role="tab" data-e="${v}" aria-selected="${v === cur}">${EFFORT_LABEL[v]}</button>`).join('')}</div><small>Harder thinking takes longer and uses more of the account limit</small></div>`; };
  const allPart = () => { const m = curModel(), on = forAll(), what = esc(m ? m.name + effortWord() : ''); return !m || m.out ? '' : `<label class="cx-tog"><span class="two"><span>Use for every new chat</span><small>${on ? `On, so ${esc(name)} starts each new chat of yours with ${what}` : `Off, so only this chat changes. Turn it on and ${esc(name)} starts each new chat of yours with ${what}.`}</small></span><button class="sw" type="button" role="switch" aria-checked="${on}" data-x="all" aria-label="Use for every new chat"><i></i></button></label>`; };
  // the model, how hard it thinks, and whether new chats start with both: one menu, a sheet on a phone
  function modelMenu(btn) {
    const draw = q => {
      const l = (info.models || []).filter(m => !q || (m.name + ' ' + m.group).toLowerCase().includes(q));
      if (!info.models) return `<p class="cx-mnote">${ring()} Loading the models</p>`;
      if (!l.length) return `<p class="cx-mnote">${q ? 'No model has that name' : 'No model is signed in on this AI box'}</p>`;
      let g = '', cur = curModel();
      return l.map(m => m.out ? (m.group !== g ? `<div class="cmd-group cx-mgh">${brandLogo([m.provider, m.group, m.id], 16)}<span>${esc((g = m.group))}</span></div><a class="pop-item cx-mout" href="#/models">${icon('warn')}<span class="two"><span>Signed out. Sign in on AI accounts.</span><small>${esc(listWords(l.filter(x => x.group === m.group).map(x => x.name)))} come back after that</small></span></a>` : '') : (m.group !== g ? `<div class="cmd-group cx-mgh">${brandLogo([m.provider, m.group, m.id], 16)}<span>${esc((g = m.group))}</span></div>` : '') + `<button type="button" class="pop-item cx-mi" data-m="${esc(m.provider + '|' + m.id)}"${is({ provider: cur?.provider, model: cur?.id }, m) ? ' aria-selected="true"' : ''}><span>${esc(m.name)}</span><small class="note-r">${esc(EFFORT_LABEL[!m.efforts ? 'none' : m === cur ? effort() : newEffort(m)] || '')}</small>${m === cur ? icon('check', 'on') : ''}</button>`).join('');
    };
    const set = () => { const e = effPart(), a = allPart(); return (e ? '<div class="pop-sep"></div>' + e : '') + (a ? '<div class="pop-sep"></div>' + a : ''); };
    menu(btn, `<p class="cx-mt">Model for this chat</p><div class="cx-msearch"><label class="search">${icon('search')}<input type="search" placeholder="Find a model" aria-label="Find a model" autofocus></label></div><div class="cx-mlist cx-models">${draw('')}</div><div class="cx-mset">${set()}</div><div class="pop-sep"></div><button type="button" class="pop-item" data-x="refresh">${icon('refresh')}<span>Refresh models</span></button><a class="pop-item" href="#/models">${icon('plus')}<span>Sign in to more accounts</span></a>`, (m, close) => {
      const find = m.querySelector('input[type=search]'), list = m.querySelector('.cx-mlist');
      const again = () => { list.innerHTML = draw(find.value.trim().toLowerCase()); m.querySelector('.cx-mset').innerHTML = set(); };
      find.addEventListener('input', () => { list.innerHTML = draw(find.value.trim().toLowerCase()); });
      m.addEventListener('click', e => {
        const ef = e.target.closest('[data-e]');
        if (ef) { setEffort(ef.dataset.e); again(); m.querySelector(`[data-e="${ef.dataset.e}"]`)?.focus(); return; }   // the model's row and the switch name the same choice
        const b = e.target.closest('[data-m]');
        if (b) { const [provider, ...id] = b.dataset.m.split('|'), all = forAll(); choose({ provider, model: id.join('|') }); close(); if (all) A.toast(`${name} starts your new chats with ${curModel()?.name || 'it'} too`); return; }
        if (e.target.closest('[data-x=all]')) {
          e.preventDefault(); const c = curModel(), v = { provider: c.provider, model: c.id, effort: effort() };
          store.set(ownKey(), v); setDef(forAll() ? null : v); again(); drawRow(); m.querySelector('[data-x=all]')?.focus(); return;
        }
        if (e.target.closest('[data-x=refresh]')) { forgetAgent(agent); const c = agentInfo(A, agent); info.models = null; again(); c.ready.then(() => { Object.assign(info, c); again(); drawRow(); }); }
        if (e.target.closest('a')) close();
      });
    }, { width: 320, above: true, label: 'Model for this chat', cls: 'cx-modelmenu' });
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
      return;
    }
    const md = e.target.closest('[data-mode]');
    if (md) { mode = md.dataset.mode; store.set('aq3-sendmode', mode); drawRow(); ta.focus(); return; }
    const u = e.target.closest('[data-unatt]'); if (u) { atts.splice(+u.dataset.unatt, 1); drawAtts(); drawRow(); return; }
    const ut = e.target.closest('[data-untool]'); if (ut) { tools.splice(+ut.dataset.untool, 1); store.set('aq3-tools:' + (o.sid() || 'new:' + agent), tools); drawAtts(); return; }
    const q = e.target.closest('[data-q]'); if (q) { o.onQueue(q.dataset.q, +q.dataset.i); drawQueue(); return; }
    if (e.target === comp || e.target.closest('.cx-ctl') === null && e.target.closest('.cx-comp') && !e.target.closest('button, a, input, textarea')) ta.focus();
  });
  ta.addEventListener('input', () => { grow(); saveDraft(); slash(); drawRow(); });
  ta.addEventListener('keydown', e => {
    if (!slashEl.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Tab')) {
      e.preventDefault(); const all = [...slashEl.querySelectorAll('[data-slash]')], i = all.findIndex(x => x.getAttribute('aria-selected') === 'true');
      const n = (i + (e.key === 'ArrowUp' ? -1 : 1) + all.length) % all.length; all.forEach((x, k) => x.setAttribute('aria-selected', k === n)); return;
    }
    if (!slashEl.hidden && e.key === 'Enter' && !/\s/.test(ta.value)) { const s = slashEl.querySelector('[aria-selected="true"]'); if (s) { e.preventDefault(); ta.value = s.dataset.slash + ' '; hideSlash(); drawRow(); return; } }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !phone()) { e.preventDefault(); send(); }
    if (e.key === 'Escape' && o.running() && !ta.value) { e.preventDefault(); o.onStop(); }
  });
  ta.addEventListener('focus', () => { document.documentElement.classList.add('typing'); el.classList.add('focus'); });
  ta.addEventListener('blur', () => { document.documentElement.classList.remove('typing'); el.classList.remove('focus'); });
  const wide = matchMedia('(max-width: 640px)'), turned = () => drawRow(); wide.addEventListener('change', turned);
  info.ready.then(() => { if (el.isConnected) drawRow(); });
  grow(); drawRow(); drawAtts(); drawQueue();
  ready = true;
  return {
    el,
    update() { drawRow(); drawAtts(); drawQueue(); },
    focus() { ta.focus(); },
    setText(t) { ta.value = t; grow(); saveDraft(); drawRow(); ta.focus(); },
    openModel() { modelMenu(at('model')); },
    openEffort() { effortMenu(at('model')); },
    setEffort,
    keepText(t) { ta.value = [t, ta.value].filter(Boolean).join('\n\n'); saveDraft(); },
    sendSettings() {
      const m = curModel(), e = effort(), body = {};
      if (m) { body.model = m.effortIds && m.effortIds[e] ? m.effortIds[e] : m.id; body.provider = m.provider; body.require_model_lock = true; }
      if (e && (!m || m.efforts)) body.model_options = { reasoning_effort: e };
      return { body, modelName: m?.name || '', effort: EFFORT_LABEL[e] || '', cwd: cwd()?.path || null, allowAll: permission() === 'all' };
    },
    moveDraft(oldKeySid) {
      // the new chat keeps the model it starts with, also when you change what new chats start with later
      const ck = 'aq3-chatmodel:' + agent + ':' + oldKeySid, cm = store.get(ck, null) || (def() && curModel() ? { provider: curModel().provider, model: curModel().id, effort: effort() } : null);
      store.set(ck, null); if (cm) store.set(ownKey(), cm);
      const v = store.get('draft:' + agent + ':' + oldKeySid, null); store.set('draft:' + agent + ':' + oldKeySid, null); if (v) store.set(draftKey(), v); const t = store.get('aq3-tools:new:' + agent, null); if (t) { store.set('aq3-tools:' + o.sid(), t); store.set('aq3-tools:new:' + agent, null); } const aa = store.get('allowAll:new:' + agent, null); if (aa) { store.set('allowAll:' + o.sid(), aa); store.set('allowAll:new:' + agent, null); }
    },
    destroy() { wide.removeEventListener('change', turned); if (dict) { dict.cancel = true; try { dict.rec.stop(); } catch (e) { /* stopped */ } } closeMenu(false); },
  };
}
export { tag };
