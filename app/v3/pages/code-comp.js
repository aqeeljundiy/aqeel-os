// The message box of Code (board "08 Code"): Chat's own box, with who works on it, the model and how long it thinks, and when Code asks.
// Files, a file of the project (@), saved prompts and commands (/), a secret, speaking, tools and the design system are behind the plus.
// While Code works a message goes to it at once (Steer) or waits for the end (Queue); with the computer off it waits in aqeelOS.
import { icon } from '../icons.js';
import { keyNames, esc } from '../fmt.js';
import { btn } from '../ui.js';
import { openDraft, messageRow, deliveryRows, offlineNote, ring, menu, closeMenu, cssReady, listMenu, row, clockDur, modelPanel } from './chat-ui.js';
import { C, store, pcName, link, scopeKey, blocked, canMakeCopy } from './code-api.js';
import { EFFORT, modeOf, allowAll, modelLogo, modelName, whoAv, whoName, win, field, cancel, col, inp, ib, sm, MODES } from './code-ui.js';
import { osModels, osChoice, defaultModelKey, effortsOf, startEffort } from './code-models.js';

const PIC = /^image\/(png|jpeg|webp|gif)$/, DOC = /\.(pptx|docx|xlsx|xls|pdf|txt|md|csv|tsv|json|xml|yaml|yml|toml|ini|log|html|css|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|swift|c|h|cpp|cs|php|sh|ps1|sql|vue|svelte)$/i;
const MAX_CHARS = 12000;
export const sendAndNew = (e, down) => e.key === 'Enter' ? !!(e.shiftKey && !e.altKey && (e.ctrlKey || e.metaKey)) : !!(e.detail && down != null && e.timeStamp - down >= 480);
export const fileSize = bytes => bytes > 0 ? ' · ' + (bytes < 1024 ? bytes + ' B' : bytes < 1048576 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB') : '';
export const fileProblem = (f, online) => !PIC.test(f.type) && !DOC.test(f.name || '') ? 'Unsupported format' : !f.size ? 'Empty file' : f.size > 8 * 1048576 ? '8 MB maximum' : !online ? 'Offline' : '';
export const commandsFor = (w, online) => [
  ['new', 'New chat'], ['plan', 'Plan first'], ['model', 'Choose model'], ['usage', 'Usage'], ['settings', 'Code settings'], ['help', 'Search'],
  ...(online && w.pc.on ? [['review', 'Review changes'], ['init', 'Create project instructions'], ['instructions', 'Project instructions'], ...(w.c ? [['fork', 'Fork chat'], ['goal', 'Set goal']] : []), ...(w.pc.here ? [['doctor', 'Check computer']] : [])] : []),
];
// a short match of letters in order; a hit in the file's own name counts more (the same rule as Code always had)
const fuzzy = (q, name) => { if (!q) return 1; const a = q.toLowerCase(), n = name.toLowerCase(); let i = 0, s = 0, last = -1; for (let j = 0; j < n.length && i < a.length; j++) if (n[j] === a[i]) { s += last === j - 1 ? 3 : 1; if (j > n.lastIndexOf('/')) s += 1; last = j; i++; } return i === a.length ? s - n.length * 0.01 : 0; };

// o: { w(): {pc,p,c}, running(), waits(), last(): the last answer, full(): how full the chat is, send(payload), stop(), cmd(name), bars(): [{ic, text, acts}], bar(name, i), kind(), ph() }
// A standalone lowercase skill prefix. Leave prices, shell variables and inline code alone.
export function skillPrefix(v, cursor = v.length) {
  const match = v.slice(0, cursor).match(/(?:^|\s)\$([a-z][a-z0-9-]{0,39})?$/);
  if (!match || (v[cursor] && !/\s/.test(v[cursor]))) return null;
  const query = match[1] || '';
  return { query, start: cursor - query.length - 1 };
}

export function skillMatches(skills, query, limit = 8) {
  return (skills || []).filter(k => k?.name && k.enabled !== false && !k.broken && !k.error && !k.missing && /^[\w-]{1,40}$/.test(k.name))
    .map(k => [k, fuzzy(query, k.name)]).filter(([, rank]) => rank > 0)
    .sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k]) => k);
}

export function reviewMessage(point) {
  const meta = [point.version && 'version ' + point.version, point.revision && 'revision ' + point.revision].filter(Boolean);
  return meta.length ? point.text + ' (' + meta.join(', ') + ')' : point.text;
}

export const instruction = (text, points) => [text.trim() ? text : '', points.map(reviewMessage).join('\n')].filter(Boolean).join('\n\n');

import { messageDraft, restoring } from './drafts.js';
export { messageDraft } from './drafts.js';

export function savePoint(points, point, save) {
  if (points.some(x => JSON.stringify(x) === JSON.stringify(point))) return save();
  points.push(point);
  if (save()) return true;
  points.pop(); return false;
}

export function nextChoice(view, model, effort) {
  if (!view || !model) return false;
  const sameDefault = model.isDefault && (!view.model || view.model === 'default');
  const id = sameDefault ? model.id : view.actualModel || view.engine?.model || view.model || '';
  return view.provider !== model.provider || (id !== model.id && (id.includes('::') || id !== model.id.split('::').pop())) ||
    !!(view.effort && effort && view.effort !== effort);
}

export function codeComposer(A, o) {
  const el = document.createElement('div'); el.className = 'cx-dock-in';
  el.innerHTML = `<div class="cx-comp cn-comp"><div class="cn-bars2"></div><div class="cn-chips" hidden></div><div class="cx-slash" hidden></div><div class="cx-inrow"><textarea rows="1" spellcheck="true"></textarea></div><div class="cx-crow"></div></div><p class="cx-hint" role="status" hidden></p><input type="file" multiple hidden>`;
  const comp = el.firstElementChild, ta = el.querySelector('textarea'), crow = el.querySelector('.cx-crow'), chips = el.querySelector('.cn-chips'), barsEl = el.querySelector('.cn-bars2'), slashEl = el.querySelector('.cx-slash'), file = el.querySelector('input[type=file]'), hint = el.querySelector('.cx-hint');
  const W = () => o.w(), session = A.me, scoped = id => scopeKey(session, W().pc, W().p.id, id), key = () => scoped(W().c?.id);
  const active = () => session && A.me === session && (!A.session || A.session.current(session.id)) && !blocked(W().pc) && !o.locked?.();
  const reachable = () => active() && W().pc.on && (W().pc.here || navigator.onLine);
  let atts = [], points = [], dict = null, how = 'steer', shown = '', chipsShown = '', barsShown = '', hits = [], at = 0, fileIndex = null, lookup = 0, prompts = null, promptRead = null, hist = -1, draft = '', busy = 0, from = null, side = { ctl: '', chips: '' };

  // ---------- what this chat uses: its own choice, else what its last answer used, else the project's, else the last one on this device
  const useKey = () => 'aq3-cn-use:' + key();
  let selection = store.get(useKey(), {}) || {}, chosenAgents;
  const own = () => selection;
  const setOwn = v => { if (o.running()) how = 'queue'; store.set(useKey(), selection = { ...own(), ...v }); draw(); o.activity?.(); };
  const agents = () => { const a = chosenAgents ?? store.get('aq3-cn-agents:' + scoped(''), null); const l = Array.isArray(a) ? a : [W().p.settings?.agent || store.get('aq3-cn-new-agent:' + (session.id || session.username), '')].filter(Boolean); chosenAgents = l; return l.filter(x => A.ids[x]).slice(0, 6); };
  let loading;
  const catalog = (refresh = false) => {
    const x = osModels(active() ? session : null, W().pc, agents()[0] || '', refresh);
    if (x.busy && x.busy !== loading) {
      loading = x.busy;
      loading.then(() => { if (active() && el.isConnected && catalog() === x) { draw(); o.activity?.(); } });
    }
    return x;
  };
  const list = () => catalog().list;
  const preference = () => defaultModelKey(session, W().pc, agents()[0] || '');
  const defaults = new Map();
  // what this chat asks for, the nearest wish first
  const wishes = () => {
    if (!defaults.has(preference())) defaults.set(preference(), store.get(preference(), null));
    const s = W().p.settings || {}, last = o.last(), [model, effort] = String(s.model || '').split('|'), mine = own();
    return { mine, all: [mine.model != null ? mine : null, last?.provider && !last.compare && !last.team ? { ...last, model: last.model === 'default' ? '' : last.model } : null, s.provider ? { provider: s.provider, model, effort } : null, defaults.get(preference())] };
  };
  const choice = (l = list(), { mine, all } = wishes()) => {
    for (const c of all) {
      if (c?.provider !== 'aqeelos') continue;
      const x = osChoice(l, c); if (x) return x;
      if (c.model != null && mine.model === c.model && mine.provider === c.provider) return { m: null, effort: '', stale: true };
    }
    const m = l.find(x => x.isDefault) || l[0];
    return m ? osChoice(l, { provider: m.provider, model: m.id }) : { m: null, effort: '' };
  };
  // Another tab's preference must not change what this box sends.
  let permission = modeOf(own().mode || W().p.settings?.mode || store.get('aq3-cn-new-mode:' + (session.id || session.username), 'ask')).id;
  const mode = () => (timing() === 'steer' && o.steerMode()) || permission;
  // The destination is part of the draft. Never move it over another draft.
  const place = document.createElement('div'); place.className = 'cr-place'; place.hidden = true; comp.append(place);
  let git, reading, locationShown;
  function readPlace() {
    if (reading || !reachable()) return;
    const { pc, p } = W();
    reading = C.api(pc, '/git?projectId=' + encodeURIComponent(p.id)).catch(() => ({ error: true })).then(g => {
      reading = null;
      if (!active() || !el.isConnected || W().p.id !== p.id) return;
      git = g; draw();
    });
  }
  function drawPlace() {
    const { p, c } = W(), isCopy = !!p.worktreeOf, label = isCopy ? 'A separate copy' : 'This folder';
    place.hidden = !!dict || !!c && !isCopy || !isCopy && !git?.git && !(p.git && git?.error);
    if (place.hidden) return;
    const busyHere = !c && (git?.working || p.chats?.some(x => x.busy));
    const path = isCopy ? (git?.path || p.path || '') : '';
    const h = (c ? icon('layers') + esc(label) : pick(icon('folder'), label, 'place')) +
      '<span class="cr-branch">' + esc(git?.branch ? 'Branch · ' + git.branch : git?.error ? 'Retry' : '') + '</span>' +
      (path ? '<span class="cr-path">' + esc(path) + '</span>' : '') +
      (busyHere ? `<span class="cr-busy">${esc(copyHint())}</span>` : '');
    if (locationShown !== h) { place.innerHTML = h; locationShown = h; }
  }
  function openPlace(id) {
    if (busy || !active() || !el.isConnected || id === W().p.id) return;
    const dst = scopeKey(session, W().pc, id), target = messageDraft(dst), other = target.read();
    if (ta.value || atts.length || points.length) {
      if (other.text || other.attachments.length || other.points.length) return A.toast('There is a draft there. Finish it before moving this message.', 'neg');
      if (!target.write(ta.value, atts, points)) return A.toast('Could not save this draft in the other folder.', 'neg');
      saved.remove(saved.key());
    }
    const { m, effort } = choice();
    if (m) store.set('aq3-cn-use:' + dst, { provider: m.provider, model: m.id, effort, mode: mode() });
    store.set('aq3-cn-agents:' + dst, agents()); A.go(link(A, id, 'new'));
  }
  const readyCopies = () => {
    const { pc, p } = W();
    return (pc.projects || []).filter(w => w.id !== p.id && !w.archived && w.worktreeOf === (p.worktreeOf || p.id) && !w.chats?.some(c => c.busy));
  };
  const copyHint = () => readyCopies().length ? 'Folder busy. Choose a ready copy.' : W().pc.here || canMakeCopy(W().pc, git) ? 'Another chat is working in this folder.' : 'Folder busy. Make a copy on ' + pcName(W().pc) + '.';
  function placeMenu(b, copyOnly = false) {
    if (busy || !active() || (W().c && !copyOnly)) return;
    if (atts.some(a => !a.id)) return A.toast('Finish attaching files before switching folders.');
    if (git?.error && !readyCopies().length) return readPlace();
    const { pc, p } = W(), root = p.worktreeOf || p.id;
    const copies = readyCopies();
    const sub = !git?.head ? 'Make a first commit' : !canMakeCopy(pc, git) ? 'Update Code on your computer' : '';
    listMenu(b, [
      ...(!copyOnly ? [{ label: 'This folder', icon: 'folder', on: p.id === root, sub: p.id === root ? git?.branch : pc.projects.find(w => w.id === root)?.name, run: () => openPlace(root) }] : []),
      ...(git?.git ? [{ label: 'A separate copy', icon: 'layers', sub: sub || 'From ' + git.branch + ' · ' + git.head.slice(0, 10), disabled: !!sub,
        run: async () => { const { copyWin } = await import('./code-git.js'); if (active() && el.isConnected) copyWin({ A, pc, p }, git, openPlace); } }] : []),
      ...copies.map(w => ({ label: w.name, icon: 'layers', sub: w.path, on: w.id === p.id, run: () => openPlace(w.id) })),
    ], { above: true, width: 294, label: 'Where to work' });
  }
  // ---------- drawing ----------
  const pick = (lead, label, c, cls = '', al = '', more = '') => `<button class="cx-pick${cls}" type="button" data-c="${c}" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(al || label + more)}">${lead}<span>${esc(label)}${more ? `<i>${esc(more)}</i>` : ''}</span>${icon('down', 'chev')}</button>`;
  const effWord = (m, e) => (effortsOf(m).length ? e ? ', ' + (EFFORT[e] || e).toLowerCase() : '' : '');
  const canSteer = () => !atts.length && (!o.managed() || o.canSteer());
  const timing = () => !o.running() ? null : canSteer() ? how : 'queue';
  const draw = () => {
    if (!active()) { el.hidden = true; return; } el.hidden = false;
    const focused = el.contains(document.activeElement) && document.activeElement;
    const n = instruction(ta.value, points).length, long = n > MAX_CHARS - 1000;
    const run = o.running(), stopping = o.stopping(), managed = run && o.managed(), text = !!ta.value.trim() || atts.some(a => a.id) || points.length;
    // the strips over the box: what waits, the goal, a full chat, no internet
    const bars = deliveryRows(ta, o.bars(), o.visible), bh = offlineNote() + bars.map((b, i) => b.status != null ? messageRow(b, i) : `<div class="cn-top2">${b.ic === 'ring' ? ring(16) : icon(b.ic)}<span>${esc(b.text)}</span>${(b.acts || []).map(([n, l, disabled]) => (n === 'x' ? ib('x', l, '', `data-bar="${i}:x"`) : sm(l, { kind: 'ghost', attrs: `data-bar="${i}:${n}"${disabled ? ' disabled' : ''}` }))).join('')}</div>`).join('');
    renderedBars = bars;
    if (bh !== barsShown) barsEl.innerHTML = barsShown = bh;
    const other = drafts.length ? sm(drafts.some(x => x.old) ? 'Draft from before update' : 'Other drafts (' + drafts.length + ')', { kind: 'ghost', attrs: 'data-c="drafts"' }) : '';
    const ch = other + [...points.map((p, i) => `<span class="cn-chip">${icon('pick')}<span>${esc(p.label)}</span>${ib('x', 'Remove', '', `data-unpoint="${i}"`)}</span>`), ...atts.map((a, i) => `<span class="cn-chip${a.err ? ' bad' : ''}">${a.url ? `<img class="cn-upload-thumb" src="${a.url}" alt="">` : a.id || a.err ? icon(a.err ? 'warn' : a.pic ? 'image' : 'doc') : ring(14)}<span>${esc(a.name + fileSize(a.size))}${a.err ? ', ' + esc(a.err) : ''}</span>${a.err && a.retry ? sm('Retry', { attrs: `data-retry="${i}"` }) : ''}${ib('x', 'Remove', '', `data-unatt="${i}"`)}</span>`)].join('');
    side.chips = ch; if (ch !== chipsShown) { chips.innerHTML = chipsShown = ch; chips.hidden = !ch; }
    let h;
    if (dict) h = `<span class="cx-listen">${ring(14, 'neg')}<span>Listening. <span class="num" data-dt>0:00</span> of 5:00.</span></span><span class="grow"></span>${btn('Cancel', { kind: 'ghost', attrs: 'data-c="dict-no"' })}${btn('Done', { attrs: 'data-c="dict-ok"' })}`;
    else {
      const { m, effort, stale } = choice(), md = modeOf(mode()), ag = agents();
      const who = pick(whoAv(A, ag[0], 20), whoName(A, ag[0]) + (ag.length > 1 ? ' +' + (ag.length - 1) : ''), 'who', '', ag.length ? 'Agents, ' + ag.map(id => whoName(A, id)).join(', ') : 'Agent, Code only');
      const label = (run && nextChoice(o.current(), m, effort) ? 'Next · ' : '') + modelName(m?.name), why = m ? effWord(m, effort) : '';
      const mod = pick(m ? modelLogo(m, 16) : catalog().busy ? ring(14) : icon('cpu'), m ? (A.phone() && label.length > 24 ? label.slice(0, 6) + '…' + label.slice(-10) : label) : catalog().busy ? 'Loading models' : stale ? 'Choose model' : 'No model', 'model', '', m ? 'Model, ' + label + why : 'Choose model', why);
      const send = run && !text ? `<button class="cx-send stop${o.waits() ? ' quiet' : ''}" type="button" data-c="stop" aria-label="${stopping ? 'Stopping' : 'Stop'}" title="Stop, or press Esc"${stopping ? ' disabled' : ''}><i></i></button>` : `<button class="cx-send${text ? ' dark' : ''}" type="button" data-c="send" aria-label="${run ? (timing() === 'queue' ? 'Send after this run' : 'Tell Code now') : 'Send'}"${text && n <= MAX_CHARS ? '' : ' disabled'}>${icon('send')}</button>`;
      const steer = run && text && canSteer() ? `<div class="seg cx-mode" role="tablist" aria-label="While it works">${[['steer', 'Now'], ['queue', 'After']].map(([v, l]) => `<button type="button" role="tab" data-how="${v}" aria-selected="${how === v}">${l}</button>`).join('')}</div>` : '';
      side.ctl = `<button class="icbtn" type="button" data-c="plus" aria-label="Add files and more" title="Add files and more" aria-haspopup="menu" aria-expanded="false">${icon('plus')}</button>${who}${mod}`;
      h = `<div class="cx-ctl">${side.ctl}</div><div class="cx-right">${pick(icon(md.icon), md.label, 'perm', md.id === 'full' ? ' cn-full1' : '', 'Permissions, ' + md.label)}${steer}${send}</div>`;
    }
    drawPlace(); comp.classList.toggle('cn-listening', !!dict);
    if (h !== shown) { shown = h; crow.innerHTML = h; if (run) o.onRow?.(); }
    if (focused && !focused.isConnected && document.activeElement === document.body) {
      const key = ['c', 'bar', 'how', 'unatt', 'unpoint', 'retry'].find(k => k in focused.dataset);
      const next = key && [...el.querySelectorAll('button:enabled')].find(b => b.dataset[key] === focused.dataset[key]);
      (next || ta).focus({ preventScroll: true });
    }
    ta.placeholder = o.ph(); ta.setAttribute('aria-label', 'Message Code');
    const waits = managed && text && !canSteer();
    hint.style.display = waits || long ? 'block' : '';
    if (n > MAX_CHARS) {
      hint.hidden = false; hint.dataset.tone = 'neg'; hint.textContent = 'Too long. Keep it to 12,000 characters. Remove ' + (n - MAX_CHARS).toLocaleString('en') + '.'; return;
    }
    if (waits) { hint.hidden = false; hint.textContent = 'Sends after this turn.' + (long ? ` · ${n} / ${MAX_CHARS}` : ''); hint.dataset.tone = ''; return; }
    hint.hidden = !long && (!ta.value.trim() || store.get('aq3-enter:' + session.id) || A.phone() || matchMedia('(pointer:coarse)').matches); hint.dataset.tone = '';
    hint.textContent = long ? `${n.toLocaleString('en')} of ${MAX_CHARS.toLocaleString('en')} characters` : store.get('aq3-cn-sendkey', 'enter') === 'ctrl' ? keyNames('Ctrl Enter to send, Enter for a new line') : 'Enter to send, Shift Enter for a new line';
  };
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(A.phone() ? 140 : 240, ta.scrollHeight) + 'px'; };
  const saved = openDraft(messageDraft(key(), W().c ? undefined : o.outgoing.group)); let warned = false, drafts = saved.others(), renderedBars = [], target = {};
  function otherDrafts(b) {
    if (warned || busy || dict || atts.some(a => a.file)) return A.toast('Finish this draft first.');
    listMenu(b, drafts.map(x => ({ label: x.old ? 'Before update' : 'Other draft',
      sub: (x.value.text || x.value.points?.[0]?.label || x.value.attachments?.[0]?.name || String(x.value)).slice(0, 80),
      run() {
        if (!active() || !el.isConnected || busy || warned || !saved.select(x.key)) return A.toast('Could not open this draft.', 'neg');
        atts.forEach(dispose); restore(); draw(); grow(); checkUploads(); ta.focus();
      },
    })), { label: 'Other drafts', above: true });
  }
  function restore() {
    const recovered = saved.read(); target = { historyId: recovered.historyId, helperId: recovered.helperId }; ta.value = recovered.text; atts = recovered.attachments.map(a => a.id ? a : restoring({ ...a, err: `Attach ${a.name} again.` }, done => {
      if (active() && el.isConnected && atts.includes(done)) { saveDraft(); draw(); }
    })); points = recovered.points; drafts = saved.others();
  }
  function storage(e) {
    if (active() && e.key?.startsWith('aq3-keep:code-draft:')) { drafts = saved.others(); draw(); }
  }
  const saveDraft = () => {
    if (!active()) return false;
    if (!ta.value && !atts.length && !points.length) target = {};
    else {
      const now = o.destination();
      target.historyId ||= now.historyId; target.helperId ||= now.helperId;
    }
    const ok = saved.write(ta.value, atts, points, target);
    if (!ok && !warned) A.toast('Draft storage unavailable. Copy your message before leaving.', 'neg');
    warned = !ok; return ok;
  };
  const setText = (t, sel0) => { ta.value = t; saveDraft(); draw(); grow(); ta.focus(); const p = sel0 ?? t.length; ta.setSelectionRange(p, p); };

  // ---------- files ----------
  const dispose = a => { if (a.url) URL.revokeObjectURL(a.url); delete a.url; };
  const upload = a => {
    const f = a.file, pc = W().pc;
    a.err = fileProblem(f, reachable());
    if (a.err) { a.retry = a.err === 'Offline'; saveDraft(); draw(); return; }
    a.pending = crypto.randomUUID();
    a.ready = (async () => {
      try {
        const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => no(Error('Could not read file')); r.readAsDataURL(f); });
        if (!active() || (!a.submitted && !atts.includes(a)) || pc.id !== W().pc.id) return;
        const x = await C.api(pc, '/upload', { name: a.name, type: a.pic ? f.type : '', data });
        if (!x.id) throw Error('Upload failed');
        a.id = x.id; a.file = null;
      } catch (e) { a.err = e.message || 'Upload failed'; a.retry = true; }
      if (active() && el.isConnected && atts.includes(a)) { saveDraft(); draw(); }
    })();
    saved.track(a, active); saveDraft(); draw();
  };
  const add = files => {
    if (!active()) return;
    for (const f of files) {
      if (atts.length >= 6) { A.toast('6 files at most in one message', 'neg'); break; }
      const a = { name: f.name || 'picture.png', pic: PIC.test(f.type), file: f, size: f.size };
      if (a.pic && !fileProblem(f, true)) a.url = URL.createObjectURL(f);
      atts.push(a); upload(a);
    }
  };
  file.addEventListener('change', () => { add([...file.files]); file.value = ''; });
  ta.addEventListener('paste', e => {
    const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); add(fs); return; }
    // a very long paste (a log, a file) becomes a file of its own
    const t = e.clipboardData?.getData('text/plain') || '', n = t.split(/\r?\n/).length;
    if (n > 80 || t.length > 6000) { e.preventDefault(); add([new File([t], `pasted-${n}-lines.txt`, { type: 'text/plain' })]); A.toast(`The long text is added as a file, ${n} lines`); }
  });
  comp.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); comp.classList.add('drop'); } });
  comp.addEventListener('dragleave', () => comp.classList.remove('drop'));
  comp.addEventListener('drop', e => { e.preventDefault(); comp.classList.remove('drop'); add([...(e.dataTransfer?.files || [])]); });

  // ---------- "/" commands and "@" files ----------
  const loadPrompts = () => {
    if (!reachable()) return;
    if (!promptRead) promptRead = C.api(W().pc, '/prompts?projectId=' + encodeURIComponent(W().p.id))
      .then(data => { prompts = data; }).catch(() => { prompts = promptRead = null; });
    return promptRead;
  };
  // The OS engine uses its primary agent's skills. Desktop CLI skills are not part of this catalog.
  let skillsFor = null;
  const loadSkills = agent => {
    if (!agent || !reachable() || !A.h) return null;
    if (skillsFor?.agent !== agent || Date.now() - skillsFor.at > 30000) {
      skillsFor = { agent, at: Date.now(), read: A.h('/skills', agent).then(x => {
        const list = Array.isArray(x) ? x : x?.skills;
        return Array.isArray(list) ? list.map(k => typeof k === 'string' ? { name: k } : k) : null;
      }).catch(() => { if (skillsFor?.agent === agent) skillsFor = null; return null; }) };
    }
    return skillsFor.read;
  };
  const COMMANDS = () => commandsFor(W(), navigator.onLine).map(([name, text]) => ({ name, text, run: () => { setText(''); name === 'model' ? modelMenu(crow.querySelector('[data-c="model"]')) : name === 'plan' ? setMode('plan') : o.cmd(name); } }));
  const hide = () => { lookup++; slashEl.hidden = true; slashEl.innerHTML = ''; hits = []; };
  const showHits = (head, l) => {
    hits = l; at = Math.min(at, l.length - 1); if (!l.length) return hide();
    slashEl.hidden = false; slashEl.innerHTML = `<div class="cmd-group">${head}</div>${l.map((x, i) => `<button type="button" class="pop-item" data-hit="${i}"${i === at ? ' aria-selected="true"' : ''}><span>${esc(x.text)}</span><code>${esc(x.right)}</code></button>`).join('')}`;
    slashEl.querySelector('[aria-selected]')?.scrollIntoView({ block: 'nearest' });
  };
  const look = async () => {
    const turn = ++lookup, v = ta.value, cursor = ta.selectionStart, s = v.match(/^\/([\w-]*)$/);
    const skill = skillPrefix(v, cursor);
    if (s || skill) {
      if (!prompts) {
        hits = []; slashEl.hidden = false; slashEl.innerHTML = '<div class="cmd-group">Loading…</div>';
      }
      const agent = agents()[0];
      const [skills] = await Promise.all([loadSkills(agent), s ? loadPrompts() : null]);
      if (agent !== agents()[0] || turn !== lookup || ta.value !== v || cursor !== ta.selectionStart || !active() || !el.isConnected) return;
      if (skill) {
        const matches = reachable() ? skillMatches(skills, skill.query) : [];
        if (!matches.length) {
          hits = []; slashEl.hidden = false;
          const message = !reachable() ? 'Connect to find skills' : !agent ? 'Choose an agent to use skills' : !skills ? 'Skills unavailable' : skill.query ? 'No matching skills' : 'No skills enabled';
          slashEl.innerHTML = '<div class="cmd-group" role="status">' + message + '</div>'; return;
        }
        return showHits('Skills', matches.map(k => ({ text: k.description?.slice(0, 90) || k.name, right: '$' + k.name, run: () => {
          if (agent !== agents()[0] || !active() || !reachable() || ta.value !== v || ta.selectionStart !== cursor) return;
          const prefix = v.slice(0, skill.start) + (skill.start ? 'use' : 'Use') + ' the ' + k.name + ' skill';
          const next = v.slice(cursor), value = prefix + (next ? '' : ': ');
          setText(value + next, value.length);
        } })));
      }
      const base = COMMANDS(), taken = new Set(base.map(b => b.name));
      const all = [...base, ...skillMatches(skills, s[1], 30).map(k => ({ name: k.name, text: (k.description || 'A skill').slice(0, 90), run: () => setText(`Use the ${k.name} skill: `) })), ...(prompts?.prompts || []).filter(k => !taken.has(k.name)).map(k => ({ name: k.name, text: (k.description || 'A saved prompt').slice(0, 90), run: () => usePrompt(k.text) }))];
      return showHits('Type / for a command, a skill or a saved prompt', all.map(x => [x, fuzzy(s[1], x.name)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([x]) => ({ ...x, right: '/' + x.name })));
    }
    const m = v.slice(0, cursor).match(/(?:^|\s)@(?:"([^"\r\n]*)|([^\s"]*))$/u), { p, pc } = W(); if (!m || !reachable()) return hide();
    const query = m[1] ?? m[2], start = cursor - m[0].length + m[0].indexOf('@');
    // One request per project even when more letters arrive before the first answer.
    const id = JSON.stringify([pc.id, p.id]);
    if (fileIndex?.id !== id || Date.now() - fileIndex.at > 30000) {
      hits = []; slashEl.hidden = false; slashEl.innerHTML = '<div class="cmd-group">Finding project files…</div>';
      fileIndex = { id, at: Date.now(), read: C.api(pc, '/files?projectId=' + encodeURIComponent(p.id)).then(x => x.files).catch(() => null) };
    }
    const names = await fileIndex.read;
    if (turn !== lookup || v !== ta.value || cursor !== ta.selectionStart || !el.isConnected || session !== A.me || W().p.id !== p.id || W().pc.id !== pc.id) return;
    if (!names) { fileIndex = null; hide(); return; }
    showHits('Project files', names.map(f => [f, fuzzy(query, f)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([f]) => ({ text: f.split('/').pop(), right: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '', run: () => {
      if (ta.value !== v || cursor !== ta.selectionStart) return;
      const path = /^[\w./-]+$/.test(f) ? f : JSON.stringify(f), before = v.slice(0, start) + '@' + path + ' ';
      setText(before + v.slice(cursor), before.length);
    } })));
  };
  const openSuggestions = prefix => {
    if (!active() || !el.isConnected || busy || dict || !['@', '$', '/'].includes(prefix)) return false;
    if (prefix !== '/' && !reachable()) { A.toast('Connect to the computer first.'); return false; }
    if (prefix === '/' && ta.value.trim()) { A.toast('Start a command in an empty draft.'); return false; }
    if (prefix === '$' && !agents()[0]) {
      if (!A.agents.some(a => A.ids[a.id || a])) { A.toast('No agents available for skills.'); return false; }
      whoMenu(at0(compact() ? 'plus' : 'who'), () => openSuggestions('$')); return false;
    }
    const cursor = ta.selectionStart, before = ta.value.slice(0, cursor), after = ta.value.slice(cursor);
    const left = prefix === '/' ? prefix : before + (before && !/\s$/.test(before) ? ' ' : '') + prefix;
    setText(prefix === '/' ? left : left + (after && !/^\s/.test(after) ? ' ' : '') + after, left.length);
    at = 0; look(); return true;
  };
  const usePrompt = t => { const i = t.indexOf('$ARGUMENTS'); setText(t.replace('$ARGUMENTS', ''), i < 0 ? undefined : i); };
  slashEl.addEventListener('mousedown', e => e.preventDefault());
  slashEl.addEventListener('click', e => { const b = e.target.closest('[data-hit]'); if (b) { const x = hits[+b.dataset.hit]; hide(); x.run(); } });

  // ---------- sending ----------
  // withAll: a text from the column beside an editor, with the files that were added there
  async function send(textNow, extra = {}, withAll = false, enter = false, andNew = false) {
    if (!active()) return; const text = textNow ?? ta.value, mine = textNow == null, all = mine || withAll;
    if (!text.trim() && !(mine && (atts.length || points.length))) return;
    if (instruction(text, all ? points : []).length > MAX_CHARS) return A.toast(`${MAX_CHARS.toLocaleString('en')} characters at most. Put the long part in a file.`, 'neg');
    if (W().pc.requiredProtocol > (W().pc.protocol || 0)) return A.toast('Code updates itself on this computer within half an hour. Then you can go on.');
    if (!navigator.onLine && !o.offlineReady()) return A.toast('Connect the project computer before sending. Your draft is here.');
    const x = catalog(), wish = wishes(), found = () => extra.provider ? osChoice(x.list, extra) : choice(x.list, wish), pick = found();
    const noModel = () => x.unpaired ? 'Connect or update the desktop app.' : x.err ? 'Could not load the models. Try again.' : 'Choose an available model or refresh the list.';
    // Sent before the models were here: the message goes now and takes its model when they are.
    const early = !pick?.m && !!x.busy && !x.list.length;
    if (!pick?.m && !early) return A.toast(noModel(), 'neg');
    const requested = mode(), files = all ? atts.slice() : [], pack = () => files.map(({ id, name, size }) => ({ id, name, size }));
    const location = !W().c && git?.copyVersion === 1 && git.head ? { head: git.head, branch: git.branch } : undefined;
    const p = { ...o.destination(), ...(mine && target), location, text: instruction(text, all ? points : []) || 'Look at the file I added.',
      attachments: pack(), agents: agents(), mode: requested, how: timing(), ...extra, provider: pick?.m?.provider, model: pick?.m?.id, effort: pick?.effort, multi: 'single', ...(early && { early }) };
    if (p.how === 'steer') {
      p.expectedRun ??= o.current()?.sendId || o.current()?.id;
      p.runMode = o.steerMode() || requested;
    }
    if (!o.outgoing.stage(p, mine ? saved : null)) return A.toast('Could not save this message. Your draft is still here.', 'neg');
    if (enter) store.set('aq3-enter:' + session.id, true);
    busy++;
    if (all) {
      files.forEach(a => { a.submitted = true; });
      atts = []; points = []; how = 'steer';
      if (mine) { hide(); ta.value = ''; target = {}; saved.received(saved.key()); grow(); }
      else saveDraft();
    }
    draw();
    try {
      return await o.send(p, async () => {
        await Promise.all(files.map(a => a.ready));
        if (all) p.attachments = pack();
        const missing = files.find(a => !a.id || a.err);
        if (missing) throw Error(`Attach ${missing.name} again.`);
        if (x.busy) await x.busy;
        if (early) {
          delete p.early; const now = found(); if (!now?.m) throw Error(noModel());
          Object.assign(p, { provider: now.m.provider, model: now.m.id, effort: now.effort });
        }
        if (!x.list.some(m => m.provider === p.provider && m.id === p.model)) throw Error('Model unavailable. Refresh or switch agents.');
        return andNew; // Only this press, never a retry or a delivery from another tab.
      });
    } finally {
      files.forEach(dispose); busy--; draw();
      if (mine && !A.phone() && el.isConnected && (document.activeElement === document.body || el.contains(document.activeElement))) ta.focus();
    }
  }

  // ---------- the menus ----------
  const up = { above: true };
  async function setMode(id) { if (id === mode()) return; if (id === 'full' && !await allowAll(A, pcName(W().pc).replace(/^This/, 'this'))) return; if (id === 'plan') store.set('aq3-cn-before:' + key(), mode()); if (!active() || !el.isConnected) return; permission = modeOf(id).id; setOwn({ mode: permission }); }
  const permMenu = b => listMenu(b, [{ head: 'Permissions' }, ...MODES.map(m => ({ label: m.label, sub: m.sub, icon: m.icon, on: m.id === mode(), run: () => setMode(m.id) }))], { width: 300, ...up, alignLeft: false, label: 'Permissions', cls: 'cn-choice-menu' });
  const setAgents = l => { if (o.running()) how = 'queue'; hide(); skillsFor = null; store.set('aq3-cn-agents:' + scoped(''), chosenAgents = l); draw(); o.activity?.(); };
  function whoMenu(b, after) {
    const ids = A.agents.map(a => a.id || a).filter(id => A.ids[id]);
    menu(b, '', (m, close) => {
      const paint = () => {
        const on = agents();
        m.innerHTML = `<div class="cmd-group">Agent</div>${row({ label: 'Code only', lead: whoAv(A, '', 24), on: !on.length }, 'code')}<div class="cn-wholist">${ids.map(id => row({ label: A.agentName(id), sub: on.includes(id) && on.length > 1 ? (on[0] === id ? 'Leads the work' : 'Helps') : '', lead: A.av(id, 24), on: on.includes(id) }, id)).join('')}</div>${ids.length ? `<p class="cx-mnote">${on.length > 1 ? `${on.length} of 6 agents selected` : 'The first agent leads. Choose up to 6.'}</p>` : ''}`;
      };
      paint();
      m.addEventListener('click', e => {
        const x = e.target.closest('[data-i]'); if (!x) return; const id = x.dataset.i;
        if (id === 'code') { setAgents([]); close(); return; }
        const on = agents(), next = on.includes(id) ? on.filter(a => a !== id) : on.length >= 6 ? on : [...on, id];
        if (on.length >= 6 && !on.includes(id)) return A.toast('6 agents at most', 'neg');
        setAgents(next); if (after && next.length) { close(); after(); return; } paint(); m.querySelector(`[data-i="${CSS.escape(id)}"]`)?.focus();
      });
    }, { width: 300, ...up, label: 'Agent', cls: 'cn-choice-menu' });
  }
  function modelMenu(b) {
    if (!b) return;
    let future = false; const previous = store.get(preference(), null);
    const x = catalog(), current = () => active() && el.isConnected && catalog() === x;
    menu(b, modelPanel('', ''), (panel, close) => {
      const search = panel.querySelector('input'), rows = panel.querySelector('.cx-mlist'), settings = panel.querySelector('.cx-mset'), refresh = panel.querySelector('[data-x=refresh]');
      const paint = () => {
        if (!panel.isConnected) return;
        if (!current()) return close();
        const q = search.value.trim().toLowerCase(), { m: cur, effort } = choice(), levels = effortsOf(cur);
        let group = '';
        rows.innerHTML = x.list.map(m => {
          if (q && !(m.name + ' ' + m.group + ' ' + m.id).toLowerCase().includes(q)) return '';
          const head = m.group === group ? '' : `<div class="cmd-group cx-mgh">${modelLogo(m, 16)}<span>${esc(m.group)}</span></div>`;
          group = m.group;
          const on = m === cur, e = on ? effort : startEffort(m);
          return head + `<button type="button" class="pop-item cx-mi" data-m="${esc(m.id)}"${on ? ' aria-selected="true"' : ''}><span>${esc(m.isDefault ? m.name : m.name.split(' · ')[0])}</span><small class="note-r">${esc(EFFORT[e] || '')}</small>${on ? icon('check', 'on') : ''}</button>`;
        }).join('') || `<p class="cx-mnote">${x.busy ? ring() + ' Loading models' : !W().pc.on ? 'Computer offline' : x.err ? 'Could not load models. Try refreshing.' : x.unpaired ? 'Connect or update the desktop app.' : q ? 'No matches' : 'No models available. Refresh or switch agents.'}</p>`;
        settings.innerHTML = levels.length < 2 ? '' : `<div class="pop-sep"></div><div class="cx-eff-p"><b>Thinking time</b><div class="seg cx-eff" role="tablist" aria-label="Thinking time">${levels.map(e => `<button type="button" role="tab" data-e="${esc(e)}" aria-selected="${e === effort}">${esc(EFFORT[e] || e)}</button>`).join('')}</div><small>Longer thinking uses more of your plan.</small></div>`;
        const running = el.querySelector('.cn-limit')?.dataset.running;
        settings.insertAdjacentHTML('afterbegin', `<p class="cx-mnote" data-running-limit${running ? '' : ' hidden'}>${esc(running || '')}</p>`);
        if (cur) settings.insertAdjacentHTML('beforeend', `<div class="pop-sep"></div><button type="button" class="pop-item cn-swr" role="switch" aria-checked="${future}" data-default><span class="two"><span>Use for new chats</span><small>${future ? 'This agent on this device' : 'This chat only'}</small></span><span class="sw" aria-hidden="true" aria-checked="${future}"><i></i></span></button>`);
        refresh.disabled = !!x.busy || !W().pc.on;
      };
      const load = () => { paint(); x.busy?.then(() => { if (current()) draw(); paint(); }); };
      search.addEventListener('input', paint);
      panel.addEventListener('click', e => {
        if (!current()) return close();
        if (e.target.closest('[data-x=refresh]')) { catalog(true); load(); return; }
        if (e.target.closest('[data-default]')) {
          const { m, effort } = choice(); if (!m) return;
          future = !future;
          store.set(preference(), future ? { provider: m.provider, model: m.id, effort } : previous);
          paint(); settings.querySelector('[data-default]')?.focus(); return;
        }
        const ef = e.target.closest('[data-e]'), row = e.target.closest('[data-m]');
        if (ef) {
          const { m } = choice(); if (!effortsOf(m).includes(ef.dataset.e)) return;
          if (future) store.set(preference(), { provider: m.provider, model: m.id, effort: ef.dataset.e }); setOwn({ provider: m.provider, model: m.id, effort: ef.dataset.e }); paint();
          settings.querySelector('[aria-selected=true]')?.focus(); return;
        }
        if (row) {
          const c = osChoice(x.list, { provider: 'aqeelos', model: row.dataset.m });
          if (c) { if (future) store.set(preference(), { provider: c.m.provider, model: c.m.id, effort: c.effort }); setOwn({ provider: c.m.provider, model: c.m.id, effort: c.effort }); close(); ta.focus(); }
        }
      });
      load();
    }, { width: 320, ...up, label: 'Model for this chat', cls: 'cx-modelmenu cn-choice-menu' });
  }
  const away = () => !W().pc.here;
  // in the column beside an editor the parts that write in this box are left out
  const compact = () => !crow.querySelector('[data-c=who]')?.offsetWidth;
  const plusMenu = b => listMenu(b, from ? [
    { label: 'Files and photos', icon: 'image', disabled: !reachable(), run: () => file.click() },
    { label: 'Tools', icon: 'sparkle', more: true, sub: away() ? 'Desktop app only' : '', disabled: away() || !reachable(), run: () => toolsMenu(at0('plus')) },
  ] : [
    ...(compact() ? [
      { label: 'Agent', icon: 'users', note: whoName(A, agents()[0]), more: true, run: () => whoMenu(at0('plus')) },
    ] : []),
    { label: 'Files and photos', icon: 'image', disabled: !reachable(), run: () => file.click() },
    { label: 'Project file', icon: 'doc', note: '@', disabled: !reachable(), run: () => openSuggestions('@') },
    { label: 'Agent skill', icon: 'sparkle', note: '$', disabled: !reachable(), run: () => openSuggestions('$') },
    { label: 'Saved prompt', icon: 'chat', note: '/', run: () => openSuggestions('/') },
    { label: 'Secret', icon: 'key', sub: away() ? 'Desktop app only' : '', disabled: away() || !reachable(), run: secret },
    ...(navigator.mediaDevices?.getUserMedia && window.MediaRecorder ? [{ label: 'Dictate', icon: 'mic', run: speak }] : []), '-',
    { label: 'Tools', icon: 'sparkle', more: true, sub: away() ? 'Desktop app only' : '', disabled: away() || !reachable(), run: () => toolsMenu(at0('plus')) },
    { label: 'Design system', icon: 'layers', more: true, disabled: !reachable(), run: () => dsMenu(at0('plus')) },
  ], { width: 280, ...up, label: 'Add files and more', cls: 'cn-choice-menu' });
  const at0 = c => (from?.isConnected ? from : crow.querySelector(`[data-c="${c}"]`));
  const save = body => A.act(null, async () => { const s = W().p.settings || {}; await C.api(W().pc, '/project/update', { projectId: W().p.id, settings: { ...s, ...body } }); await C.refresh(); return true; });
  // the tool servers this project may use (the computer's own list, Settings); none picked means every one that is on
  async function toolsMenu(b) {
    const s = await A.act(null, () => C.api(W().pc, '/settings')); if (!s) return; const l = (s.mcpServers || []).filter(m => m.enabled !== false);
    let only = Array.isArray(W().p.settings?.tools) ? W().p.settings.tools : null;
    menu(b, '', m => {
      const paint = () => { m.innerHTML = `<div class="cmd-group">Tools for this project</div>${l.map((t, i) => row({ label: t.service || t.name, sub: t.account || '', icon: 'bolt', on: !only || only.includes(t.name) }, i)).join('') || '<p class="cx-mnote">No tools are connected yet</p>'}<div class="pop-sep"></div><a class="pop-item" href="${A.href('code', 'settings')}">${icon('plus')}<span>Connect More</span></a>`; };
      paint(); m.addEventListener('click', async e => { if (e.target.closest('a')) return closeMenu(); const x = e.target.closest('[data-i]'); if (!x) return; const n = l[+x.dataset.i].name, now = only || l.map(t => t.name); const next = now.includes(n) ? now.filter(k => k !== n) : [...now, n]; if (await save({ tools: next.length === l.length ? null : next })) { only = next.length === l.length ? null : next; paint(); } });
    }, { width: 280, ...up, label: 'Tools for this project' });
  }
  async function dsMenu(b) {
    const x = await A.act(null, () => C.api(W().pc, '/design-systems')); if (!x) return; const on = W().p.settings?.designSystem || 'standard';
    listMenu(b, [{ head: 'Design system for this project' }, ...x.designSystems.map(d => ({ label: d.name, on: d.id === on, lead: d.colors ? `<span class="cn-swat">${Object.values(d.colors).filter(c => /^#/.test(c)).slice(0, 3).map(c => `<i style="background:${esc(c)}"></i>`).join('')}</span>` : '', run: () => save({ designSystem: d.id }) })), '-', { label: 'Change or Add One', icon: 'pen', run: () => A.go(A.href('code', 'settings')) }], { width: 280, ...up, label: 'Design system' });
  }
  // a secret goes from this window to the computer and nowhere else; Code reads it as a variable and never shows it
  function secret() {
    win({ title: 'Add a secret', text: 'Save on this computer. Only the name goes in your draft.', body: col(field('Name', inp('name', { ph: 'MAIL_KEY', max: 60, focus: true })) + field('Value', inp('value', { type: 'password' }))), acts: cancel + btn('Save secret', { kind: 'dark', attrs: 'data-go' }),
      wire(box, end, v) { box.querySelector('[data-go]').onclick = async e => { const name = v('name').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, ''); if (!/^[A-Z]/.test(name)) return A.toast('Give it a name that starts with a letter', 'neg'); if (!v('value')) return A.toast('Paste the value first', 'neg');
        const r = await A.act(e.currentTarget, () => C.api(W().pc, '/secret', { name, value: v('value') })); if (!r) return; box.querySelector('[name=value]').value = ''; end(); setText((ta.value ? ta.value.replace(/\s*$/, ' ') : '') + `(use the secret ${name}) `); A.toast(`${name} is saved on ${pcName(W().pc).replace(/^This/, 'this')}`); }; } });
  }
  // speaking: recorded here, written out on the AI box, 5 minutes at most (the same as in Chat, in English and Indonesian)
  async function speak() {
    if (dict) return; let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) { return A.toast(e.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it in the settings of the browser.' : 'No microphone found', 'neg'); }
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported?.(t)) || '', rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined), parts = [];
    rec.ondataavailable = e => { if (e.data?.size) parts.push(e.data); };
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop()); clearInterval(dict.timer); const no = dict.no; dict = null; draw(); if (no) return;
      const blob = new Blob(parts, { type: rec.mimeType || 'audio/webm' }); if (blob.size < 1500) return A.toast('It heard nothing. Try again.', 'neg'); A.toast('Writing out what you said');
      try { const data_url = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(blob); }); const t = String((await A.h('/audio/transcribe', 'default', { body: { data_url, mime_type: blob.type.split(';')[0] } }))?.transcript || '').trim(); if (!t) return A.toast('It caught no words. Try again closer to the microphone.', 'neg'); setText((ta.value ? ta.value.replace(/\s*$/, ' ') : '') + t); }
      catch (e) { A.toast('Could not write it out: ' + (e.message || 'the AI box did not answer'), 'neg'); }
    };
    dict = { rec, no: false }; rec.start(1000); const t0 = Date.now();
    dict.timer = setInterval(() => { const d = crow.querySelector('[data-dt]'); if (d) d.textContent = clockDur(Date.now() - t0); if (Date.now() - t0 > 3e5) rec.stop(); }, 500); draw();
  }

  // ---------- clicks and keys ----------
  // Let the click send once, on release. Scrolling or cancelling the touch sends nothing.
  let touch;
  crow.addEventListener('pointerdown', e => { touch = e.pointerType === 'touch' && e.target.closest('[data-c=send]') ? e.timeStamp : null; });
  crow.addEventListener('pointercancel', () => { touch = null; });
  crow.addEventListener('contextmenu', e => { if (touch != null && e.target.closest('[data-c=send]')) e.preventDefault(); });
  const press = e => {
    const b = e.target.closest('[data-c]'); if (b) { const c = b.dataset.c; from = el.contains(b) ? null : b;
      if (c === 'drafts') otherDrafts(b); else if (c === 'send') { send(undefined, {}, false, false, sendAndNew(e, touch)); touch = null; } else if (c === 'stop') o.stop(); else if (c === 'plus') plusMenu(b); else if (c === 'who') whoMenu(b); else if (c === 'model') modelMenu(b); else if (c === 'perm') permMenu(b); else if (c === 'place') placeMenu(b);
      else if (c === 'dict-ok') dict?.rec.stop(); else if (c === 'dict-no' && dict) { dict.no = true; dict.rec.stop(); } return; }
    const h = e.target.closest('[data-how]'); if (h) { how = h.dataset.how; draw(); ta.focus(); return; }
    const retry = e.target.closest('[data-retry]'); if (retry) { upload(atts[+retry.dataset.retry]); return; }
    const u = e.target.closest('[data-unatt]'); if (u) { const [a] = atts.splice(+u.dataset.unatt, 1); dispose(a); saveDraft(); draw(); return; }
    const p = e.target.closest('[data-unpoint]'); if (p) { points.splice(+p.dataset.unpoint, 1); saveDraft(); draw(); return; }
    const br = e.target.closest('[data-bar]'); if (br) { const [i, n] = br.dataset.bar.split(':'); renderedBars[+i]?.run(n, br); return; }
    if (el.contains(e.target) && e.target.closest('.cx-inrow')) ta.focus();
  };
  el.addEventListener('click', press);
  ta.addEventListener('input', () => { hist = -1; at = 0; saveDraft(); draw(); grow(); look(); o.typed?.(ta.value); });
  ta.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== ta) hide(); }, 150));
  ta.addEventListener('keydown', e => {
    if (!e.isComposing && e.key === 'Tab' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const controls = [...document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')];
      const prev = controls.slice(0, controls.indexOf(ta)).findLast(b => b.tabIndex >= 0 && !b.matches(':disabled,[inert] *') && b.checkVisibility({ visibilityProperty: true }));
      if (prev) { prev.focus(); if (document.activeElement === prev) e.preventDefault(); }
    }
    if (e.isComposing || (e.key === 'Tab' && e.shiftKey)) return;
    if (e.key === 'Escape' && !slashEl.hidden) { e.preventDefault(); e.stopPropagation(); hide(); return; }
    if (hits.length) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; look(); return; } if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const x = hits[at]; hide(); x.run(); return; } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(); return; } }
    if (e.key === 'Enter') { const mod = e.ctrlKey || e.metaKey; if (mod || (store.get('aq3-cn-sendkey', 'enter') !== 'ctrl' && !e.shiftKey && !e.altKey && !matchMedia('(pointer:coarse)').matches)) { e.preventDefault(); if (!e.repeat) send(undefined, {}, false, true, sendAndNew(e)); } return; }
    if (e.key === 'Escape' && o.running()) { e.preventDefault(); o.stop(); return; }
    // the arrow up in an empty box brings back what you sent before
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; const l = o.sent?.() || []; if (!l.length) return;
    if (e.key === 'ArrowUp' && !ta.selectionStart && !ta.selectionEnd && (hist >= 0 || !ta.value.trim())) { e.preventDefault(); if (hist < 0) draft = ta.value; hist = Math.min(hist + 1, l.length - 1); ta.value = l[l.length - 1 - hist]; ta.setSelectionRange(0, 0); saveDraft(); draw(); grow(); }
    else if (e.key === 'ArrowDown' && hist >= 0 && ta.selectionStart === ta.value.length) { e.preventDefault(); hist--; ta.value = hist < 0 ? draft : l[l.length - 1 - hist]; ta.setSelectionRange(ta.value.length, ta.value.length); saveDraft(); draw(); grow(); }
  });

  function checkUploads() {
    if (!reachable()) return;
    for (const a of atts) {
      if (!a.id || a.url || a.checking || a.file) continue;
      a.pic = /\.(png|jpg|webp|gif)$/i.test(a.id); a.checking = true;
      a.ready = (async () => {
        try {
          if (a.pic) {
            const url = await C.blob(W().pc, '/upload?id=' + encodeURIComponent(a.id));
            if (!active() || !el.isConnected || !atts.includes(a)) return URL.revokeObjectURL(url);
            a.url = url;
          } else {
            const x = await C.api(W().pc, '/upload?check=1&id=' + encodeURIComponent(a.id));
            if (!x.available) throw Error('Unavailable');
          }
          a.err = '';
        } catch (e) { a.err = e.status === 404 ? 'Missing · attach again' : 'Could not verify · attach again'; }
        finally { a.checking = false; if (active() && el.isConnected && atts.includes(a)) draw(); }
      })();
    }
  }
  const unwatch = saved.onReceipt(() => {
    if (warned || !active() || !el.isConnected) return;
    atts.forEach(dispose); restore(); draw(); grow();
  });
  restore(); addEventListener('storage', storage);
  if (!W().c || W().p.worktreeOf) { cssReady(A, 'code-review'); readPlace(); addEventListener('online', readPlace); }
  draw(); checkUploads(); addEventListener('online', checkUploads);
  return { el, draw, focus: () => ta.focus(), text: () => ta.value, setText, send, add, setMode, openModel: () => modelMenu(at0('model')), mode, before: () => store.get('aq3-cn-before:' + key(), 'ask'), choice, list, agents, models: () => list(),
    openSuggestions, copyHint, readPlace, canCopy: () => !!(readyCopies().length || canMakeCopy(W().pc, git)),
    modelError: () => catalog().err, reloadModels: () => catalog(true).busy,
    refreshDrafts() { drafts = saved.others(); draw(); },
    copies: b => placeMenu(b, true),
    occupied: () => !!(ta.value || atts.length || points.length || busy || dict),
    editOutgoing(p) {
      if (!active() || dict || warned || !saved.write(p.text, p.attachments || [], [], o.destination(), null)) return false;
      atts.forEach(dispose); restore(); draw(); grow(); checkUploads(); ta.focus(); return true;
    },
    moveDraft(id) {
      const copy = messageDraft(scoped(id));
      if (copy.key() || !copy.write(ta.value, atts, points, o.destination())) return false;
      saved.remove(saved.key()); return true;
    },
    reviewed() { target = o.destination(); if (this.occupied()) saveDraft(); ta.focus(); },
    recover(message) {
      if (!active() || this.occupied()) return false;
      atts = (message.attachments || []).map(a => ({ ...a, pic: /\.(png|jpg|gif|webp)$/i.test(a.id), ...(!a.id ? { err: 'Attach again' } : {}) }));
      target = o.destination(); setText(message.prompt); checkUploads(); return !warned;
    },
    insertDraft(text, mode) {
      if (!active() || !el.isConnected || !text || busy || dict || ta.value || atts.length || points.length) {
        A.toast('Finish your current draft first.'); return false;
      }
      if (mode === 'plan' || mode === 'ask') setMode(mode);
      setText(text); return true;
    },
    // something pointed at on a page or in a file goes along with the next message
    point: p => {
      if (!active() || !el.isConnected) return false;
      if (!savePoint(points, p, saveDraft)) return false;
      draw(); return true;
    },
    // the chat got its id with the first message: what was chosen for "a new chat" becomes its own
    became(id, andNew) {
      if (!active()) return;
      if (!saved.moveGroup(scoped(id), o.destination())) return A.toast('Your next draft is still in New chat.');
      if (!el.isConnected) return;
      store.set('aq3-cn-use:' + scoped(id), own()); store.set(useKey(), null); o.started(id, andNew);
    },
    // the same buttons and files in the column beside an editor (askSide in code-full.js)
    side, press, tell: t => send(t, {}, true),
    grow, destroy: () => { unwatch(); removeEventListener('storage', storage); removeEventListener('online', readPlace); removeEventListener('online', checkUploads); atts.forEach(dispose); if (dict) { dict.no = true; dict.rec.stop(); } } };
}
