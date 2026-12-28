// The message box of Code (board "08 Code"): Chat's own box, with who works on it, the model and how long it thinks, and when Code asks.
// Files, a file of the project (@), saved prompts and commands (/), a secret, speaking, tools and the design system are behind the plus.
// While Code works a message goes to it at once (Steer) or waits for the end (Queue); with the computer off it waits in aqeelOS.
import { icon } from '../icons.js';
import { esc, alone } from '../fmt.js';
import { btn } from '../ui.js';
import { ring, menu, closeMenu, listMenu, row, clockDur, kindWord } from './chat-ui.js';
import { C, store, pcName, chatTitle } from './code-api.js';
import { EFFORT, MODES, modeOf, allowAll, modelLogo, modelName, twin, whoAv, whoName, win, field, sel, pickOne, cancel, col, inp, ib, sm, radio } from './code-ui.js';
import { known, models, find, effortsOf, startEffort, canTeam } from './code-models.js';

const PIC = /^image\/(png|jpeg|webp|gif)$/, DOC = /\.(pptx|docx|xlsx|xls|pdf|txt|md|csv|tsv|json|xml|yaml|yml|toml|ini|log|html|css|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|swift|c|h|cpp|cs|php|sh|ps1|sql|vue|svelte)$/i;
const MAX_CHARS = 12000;
// a short match of letters in order; a hit in the file's own name counts more (the same rule as Code always had)
const fuzzy = (q, name) => { if (!q) return 1; const a = q.toLowerCase(), n = name.toLowerCase(); let i = 0, s = 0, last = -1; for (let j = 0; j < n.length && i < a.length; j++) if (n[j] === a[i]) { s += last === j - 1 ? 3 : 1; if (j > n.lastIndexOf('/')) s += 1; last = j; i++; } return i === a.length ? s - n.length * 0.01 : 0; };

// o: { w(): {pc,p,c}, running(), waits(), last(): the last answer, full(): how full the chat is, send(payload), stop(), cmd(name), bars(): [{ic, text, acts}], bar(name, i), kind(), ph() }
export function codeComposer(A, o) {
  const el = document.createElement('div'); el.className = 'cx-dock-in';
  el.innerHTML = `<div class="cx-comp cn-comp"><div class="cn-bars2"></div><div class="cn-chips" hidden></div><div class="cx-slash" hidden></div><div class="cx-inrow"><textarea rows="1" spellcheck="true"></textarea></div><div class="cx-crow"></div></div><p class="cx-hint" hidden></p><input type="file" multiple hidden>`;
  const comp = el.firstElementChild, ta = el.querySelector('textarea'), crow = el.querySelector('.cx-crow'), chips = el.querySelector('.cn-chips'), barsEl = el.querySelector('.cn-bars2'), slashEl = el.querySelector('.cx-slash'), file = el.querySelector('input[type=file]'), hint = el.querySelector('.cx-hint');
  const W = () => o.w(), key = () => W().c?.id || 'new:' + W().p.id;
  let atts = [], points = [], dict = null, how = store.get('aq3-sendmode', 'steer'), shown = '', chipsShown = '', barsShown = '', hits = [], at = 0, names = null, namesFor = '', prompts = null, promptsFor = '', hist = -1, draft = '', busy = false, from = null, side = { ctl: '', chips: '' };

  // ---------- what this chat uses: its own choice, else what its last answer used, else the project's, else the last one on this device
  const useKey = () => 'aq3-cn-use:' + key();
  const own = () => store.get(useKey(), {}) || {};
  const setOwn = v => { store.set(useKey(), { ...own(), ...v }); draw(); };
  const agents = () => { const a = store.get('aq3-cn-agents:' + W().p.id, null); const l = Array.isArray(a) ? a : [W().p.settings?.agent || store.get('aq3-cn-new-agent', '')].filter(Boolean); return l.filter(x => A.ids[x]).slice(0, 6); };
  // a computer that is off and was never read on this device: the model the last answer used, else its usual one
  const list = () => { const l = known(W().pc, agents()[0] || ''); if (l.length || W().pc.on) return l; const x = o.last(), p = x?.provider && !x.compare && !x.team ? x.provider : 'aqeelos', id = p === x?.provider && x.model !== 'default' ? x.model || '' : ''; return [{ provider: p, harness: p, id, name: id.split('::').pop() || 'Its usual model', efforts: [], defaultEffort: '', isDefault: true, off: '' }]; };
  const choice = () => {
    const l = list(), s = W().p.settings || {}, last = o.last();
    for (const c of [own().model != null ? own() : null, last?.provider && !last.compare && !last.team ? { provider: last.provider, model: last.model === 'default' ? '' : last.model || '', effort: last.effort } : null, s.provider ? { provider: s.provider, model: String(s.model || '').split('|')[0], effort: String(s.model || '').split('|')[1] } : null, store.get('aq3-cn-last', null)]) { const m = find(l, c); if (m && !m.off) return { m, effort: effortsOf(m).includes(c.effort ?? '\0') ? c.effort : store.get('aq3-cn-effort:' + m.provider + ':' + m.id, startEffort(m)) }; }
    const m = l.find(x => x.isDefault && !x.off) || l.find(x => !x.off) || null; return { m, effort: m ? store.get('aq3-cn-effort:' + m.provider + ':' + m.id, startEffort(m)) : '' };
  };
  const mode = () => own().mode || W().p.settings?.mode || store.get('aq3-cn-new-mode', 'ask');
  const multi = () => own().multi || 'single';
  const other = (skip = []) => { const l = canTeam(list()), used = new Set(skip.map(m => m.provider)); return l.find(m => !used.has(m.provider)) || l.find(m => !skip.includes(m)) || null; };
  // the models of a comparison or a team: the picked ones that still exist, else a sensible start
  const crew = () => { const l = canTeam(list()), c = choice().m, first = c && c.provider !== 'aqeelos' ? c : l[0]; const saved = (own().crew || []).map(x => find(l, x)).filter(Boolean); return saved.length >= 2 ? saved : first ? [first, other([first])].filter(Boolean) : []; };
  const asked = m => ({ provider: m.provider, model: m.id, effort: store.get('aq3-cn-effort:' + m.provider + ':' + m.id, startEffort(m)) });

  // ---------- drawing ----------
  const pick = (lead, label, c, cls = '', al = '', more = '') => `<button class="cx-pick${cls}" type="button" data-c="${c}" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(al || label + more)}">${lead}<span>${esc(label)}${more ? `<i>${esc(more)}</i>` : ''}</span>${icon('down', 'chev')}</button>`;
  const effWord = (m, e) => (effortsOf(m).length ? e ? ', ' + (EFFORT[e] || e).toLowerCase() : '' : '');
  const draw = () => {
    if (!el.isConnected && !busy) { /* drawn before it is on the page */ }
    const run = o.running(), text = !!ta.value.trim() || atts.some(a => a.id) || points.length, w = W();
    // the strips over the box: what waits, the goal, a full chat, no internet
    const bars = o.bars(), bh = bars.map((b, i) => `<div class="cn-top2">${b.ic === 'ring' ? ring(16) : icon(b.ic)}<span>${esc(b.text)}</span>${(b.acts || []).map(([n, l]) => (n === 'x' ? ib('x', l, '', `data-bar="${i}:x"`) : sm(l, { kind: 'ghost', attrs: `data-bar="${i}:${n}"` }))).join('')}</div>`).join('');
    if (bh !== barsShown) barsEl.innerHTML = barsShown = bh;
    const ch = [...points.map((p, i) => `<span class="cn-chip">${icon('pick')}<span>${esc(p.label)}</span>${ib('x', 'Remove', '', `data-unpoint="${i}"`)}</span>`), ...atts.map((a, i) => `<span class="cn-chip${a.err ? ' bad' : ''}">${a.id || a.err ? icon(a.err ? 'warn' : a.pic ? 'image' : a.secret ? 'key' : 'doc') : ring(14)}<span>${esc(a.name)}${a.err ? ', ' + esc(a.err) : ''}</span>${ib('x', 'Remove', '', `data-unatt="${i}"`)}</span>`)].join('');
    side.chips = ch; if (ch !== chipsShown) { chips.innerHTML = chipsShown = ch; chips.hidden = !ch; }
    let h;
    if (dict) h = `<span class="cx-listen">${ring(14, 'neg')}<span>Listening. <span class="num" data-dt>0:00</span> of 5:00.</span></span><span class="grow"></span>${btn('Cancel', { kind: 'ghost', attrs: 'data-c="dict-no"' })}${btn('Done', { attrs: 'data-c="dict-ok"' })}`;
    else {
      const { m, effort } = choice(), md = modeOf(mode()), ag = agents(), mu = multi(), cr = mu === 'single' ? [] : crew();
      const who = mu === 'compare' ? pick(icon('layers'), `${cr.length} models`, 'who') : mu === 'team' ? pick(icon('users'), 'A team', 'who') : ag.length > 1 ? pick(whoAv(A, ag[0], 20), `${whoName(A, ag[0])} and ${ag.length - 1} more`, 'who') : pick(whoAv(A, ag[0], 20), whoName(A, ag[0]), 'who');
      const mod = mu === 'single' ? pick(m ? modelLogo(m, 16) : models(w.pc, ag[0] || '').busy ? ring(14) : icon('cpu'), m ? modelName(m.name) : w.pc.on && !models(w.pc, ag[0] || '').cat ? 'Loading models' : 'No model', 'model', '', '', m && !A.phone() ? effWord(m, effort) : '') : pick(icon('cpu'), cr.map(x => modelName(x.name)).join(' and ') || 'Pick models', 'crew');
      const send = run && !text ? `<button class="cx-send stop${o.waits() ? ' quiet' : ''}" type="button" data-c="stop" aria-label="Stop" title="Stop, or press Esc"><i></i></button>` : `<button class="cx-send${text ? ' dark' : ''}" type="button" data-c="send" aria-label="${run ? (how === 'queue' ? 'Send it after this' : 'Tell Code now') : 'Send'}"${text && !busy ? '' : ' disabled'}>${icon('send')}</button>`;
      const steer = run && text ? `<div class="seg cx-mode" role="tablist" aria-label="While it works">${[['steer', 'Now'], ['queue', 'After']].map(([v, l]) => `<button type="button" role="tab" data-how="${v}" aria-selected="${how === v}">${l}</button>`).join('')}</div>` : '';
      side.ctl = `<button class="icbtn" type="button" data-c="plus" aria-label="Add files and more" title="Add files and more" aria-haspopup="menu" aria-expanded="false">${icon('plus')}</button>${who}${mod}`;
      h = `<div class="cx-ctl">${side.ctl}</div><div class="cx-right">${pick(icon(md.icon), md.label, 'perm', md.id === 'full' ? ' cn-full1' : '', 'When Code asks: ' + md.label)}${steer}${send}</div>`;
    }
    if (h !== shown) { shown = h; crow.innerHTML = h; }
    ta.placeholder = o.ph(); ta.setAttribute('aria-label', 'Message Code');
    const n = ta.value.length, long = n > MAX_CHARS - 1000;
    hint.hidden = !long && (!ta.value.trim() || A.phone()); hint.dataset.tone = n > MAX_CHARS ? 'neg' : '';
    hint.textContent = long ? `${n.toLocaleString('en')} of ${MAX_CHARS.toLocaleString('en')} characters` : store.get('aq3-cn-sendkey', 'enter') === 'ctrl' ? 'Ctrl Enter to send, Enter for a new line' : 'Enter to send, Shift Enter for a new line';
  };
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(A.phone() ? 140 : 240, ta.scrollHeight) + 'px'; };
  const dkey = () => 'aq3-cn-draft:' + key();
  const saveDraft = () => store.set(dkey(), ta.value || null);
  const setText = (t, sel0) => { ta.value = t; saveDraft(); grow(); draw(); ta.focus(); const p = sel0 ?? t.length; ta.setSelectionRange(p, p); };

  // ---------- files ----------
  const add = async files => {
    for (const f of files) {
      const pic = PIC.test(f.type);
      if (atts.length >= 6) { A.toast('6 files at most in one message', 'neg'); break; }
      const a = { name: f.name || 'picture.png', pic }; atts.push(a);
      if (!pic && !DOC.test(f.name || '')) { a.err = 'Code cannot read this kind of file'; continue; }
      if (f.size > 8 * 1048576) { a.err = '8 MB at most'; continue; }
      if (!W().pc.on) { a.err = 'The computer is off'; continue; }
      a.ready = (async () => {
        try {
          const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => no(Error('It could not be read')); r.readAsDataURL(f); });
          a.id = (await C.api(W().pc, '/upload', { name: a.name, type: pic ? f.type : '', data })).id;
        } catch (e) { a.err = e.message; }
        draw();
      })();
    }
    draw();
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
  const loadPrompts = async () => { const id = W().p.id; if (promptsFor === id || !W().pc.on) return; promptsFor = id; try { prompts = await C.api(W().pc, '/prompts?projectId=' + id); } catch (e) { prompts = null; promptsFor = ''; } };
  const COMMANDS = () => [
    ['new', 'Start a new chat'], ['plan', 'Write a plan first'], ['review', 'Look for mistakes in the changes'], ['compact', 'Make this chat shorter'], ['fork', 'Copy this chat into a new one'], ['goal', 'Set a goal for this chat'], ['init', 'Write down how this project works'],
    ['instructions', 'Open what Code knows about this project'], ['model', 'Pick the model'], ['usage', 'See what was used'], ['settings', 'Open the settings of Code'], ['doctor', 'Check that everything works'], ['help', 'Search everything'],
  ].map(([name, text]) => ({ name, text, run: () => { setText(''); name === 'model' ? modelMenu(crow.querySelector('[data-c="model"],[data-c="crew"]')) : name === 'plan' ? setMode('plan') : o.cmd(name); } }));
  const hide = () => { slashEl.hidden = true; slashEl.innerHTML = ''; hits = []; };
  const showHits = (head, l) => {
    hits = l; at = Math.min(at, l.length - 1); if (!l.length) return hide();
    slashEl.hidden = false; slashEl.innerHTML = `<div class="cmd-group">${head}</div>${l.map((x, i) => `<button type="button" class="pop-item" data-hit="${i}"${i === at ? ' aria-selected="true"' : ''}><span>${esc(x.text)}</span><code>${esc(x.right)}</code></button>`).join('')}`;
    slashEl.querySelector('[aria-selected]')?.scrollIntoView({ block: 'nearest' });
  };
  const look = async () => {
    const v = ta.value, s = v.match(/^\/([\w-]*)$/);
    if (s) {
      await loadPrompts(); if (ta.value !== v) return;
      const base = COMMANDS(), taken = new Set(base.map(b => b.name));
      const all = [...base, ...(prompts?.skills || []).filter(k => /^[\w-]{1,40}$/.test(k.name)).map(k => ({ name: k.name, text: (k.description || 'A skill').slice(0, 90), run: () => setText(`Use the ${k.name} skill: `) })), ...(prompts?.prompts || []).filter(k => !taken.has(k.name)).map(k => ({ name: k.name, text: (k.description || 'A saved prompt').slice(0, 90), run: () => usePrompt(k.text) }))];
      return showHits('Type / for a command, a skill or a saved prompt', all.map(x => [x, fuzzy(s[1], x.name)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([x]) => ({ ...x, right: '/' + x.name })));
    }
    const m = v.slice(0, ta.selectionStart).match(/(?:^|\s)@([\w./-]*)$/); if (!m || !W().pc.on) return hide();
    if (namesFor !== W().p.id) { namesFor = W().p.id; try { names = (await C.api(W().pc, '/files?projectId=' + namesFor)).files; } catch (e) { names = []; namesFor = ''; } if (ta.value !== v) return; }
    showHits('A file of this project', (names || []).map(f => [f, fuzzy(m[1], f)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([f]) => ({ text: f.split('/').pop(), right: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '', run: () => { const c = ta.selectionStart, b = ta.value.slice(0, c).replace(/@([\w./-]*)$/, '@' + f + ' '); setText(b + ta.value.slice(c), b.length); } })));
  };
  const usePrompt = t => { const i = t.indexOf('$ARGUMENTS'); setText(t.replace('$ARGUMENTS', ''), i < 0 ? undefined : i); };
  slashEl.addEventListener('mousedown', e => e.preventDefault());
  slashEl.addEventListener('click', e => { const b = e.target.closest('[data-hit]'); if (b) { const x = hits[+b.dataset.hit]; hide(); x.run(); } });

  // ---------- sending ----------
  // withAll: a text from the column beside an editor, with the files that were added there
  async function send(textNow, extra = {}, withAll = false) {
    if (busy) return; const text = (textNow ?? ta.value).trim(), w = W(), run = o.running(), mine = textNow == null, all = mine || withAll;
    if (!text && !(mine && (atts.length || points.length))) return;
    if (text.length > MAX_CHARS) return A.toast(`${MAX_CHARS.toLocaleString('en')} characters at most. Put the long part in a file.`, 'neg');
    busy = true; draw();
    try {
      if (all) { await Promise.all(atts.map(a => a.ready)); if (atts.some(a => a.err)) { A.toast('Take the file that did not work out first', 'neg'); return; } }
      const files = all ? atts.filter(a => a.id).map(a => ({ id: a.id, name: a.name })) : [], point = all ? points.map(p => p.text).join('\n') : '';
      const { m, effort } = choice(), mu = multi(), cr = crew();
      if (!m && w.pc.on && !run) { A.toast('No model is signed in for Code on this computer', 'neg'); return; }
      const wasDraft = ta.value;
      if (mine) { ta.value = ''; saveDraft(); grow(); hide(); }
      const ok = await o.send({ text: [text, point].filter(Boolean).join('\n\n') || 'Look at the file I added.', attachments: files, provider: m?.provider, model: m?.id || '', effort: effort || '', agents: agents(), mode: mode(), how: run ? (files.length ? 'queue' : how) : null, multi: mu, crew: cr.map(asked), images: own().images || '', ...extra });
      if (ok === false) { if (mine && !ta.value) { ta.value = wasDraft; saveDraft(); grow(); } return; }
      if (all) { atts = []; points = []; } if (m) store.set('aq3-cn-last', { provider: m.provider, model: m.id });
    } finally { busy = false; draw(); if (mine && !A.phone()) ta.focus(); }
  }

  // ---------- the menus ----------
  const up = { above: true };
  async function setMode(id) { if (id === mode()) return; if (id === 'full' && !await allowAll(A, pcName(W().pc).replace(/^This/, 'this'))) return; if (id === 'plan') store.set('aq3-cn-before:' + key(), mode()); setOwn({ mode: id }); }
  const permMenu = b => listMenu(b, [{ head: 'When Code asks' }, ...MODES.map(m => ({ label: m.label, sub: m.sub, icon: m.icon, on: m.id === mode(), run: () => setMode(m.id) }))], { width: 300, ...up, alignLeft: false, label: 'When Code asks' });
  const setAgents = l => { store.set('aq3-cn-agents:' + W().p.id, l); setOwn({ multi: 'single' }); models(W().pc, l[0] || ''); };
  function whoMenu(b) {
    const ids = A.agents.map(a => a.id || a).filter(id => A.ids[id]), team = canTeam(list()).length > 1, why = 'Needs 2 signed-in models on this computer';
    menu(b, '', (m, close) => {
      const paint = () => {
        const on = agents(), mu = multi();
        m.innerHTML = `<div class="cmd-group">Who works</div>${row({ label: 'Code on its own', sub: 'One model does everything', lead: whoAv(A, '', 24), on: mu === 'single' && !on.length }, 'code')}<div class="cn-wholist">${ids.map(id => row({ label: A.agentName(id), sub: on.includes(id) && on.length > 1 ? (on[0] === id ? 'Leads the work' : 'Helps') : '', lead: A.av(id, 24), on: mu === 'single' && on.includes(id) }, id)).join('')}</div>${ids.length ? `<p class="cx-mnote">${on.length > 1 ? `${on.length} of 6 agents work together` : 'Up to 6 agents work together'}</p>` : ''}<div class="pop-sep"></div>${row({ label: 'A team of models', sub: team ? 'One plans, one builds, one draws' : why, icon: 'users', more: true, on: mu === 'team', disabled: !team }, ':team')}${row({ label: 'Compare models', sub: team ? 'Up to 3 build the same thing' : why, icon: 'layers', more: true, on: mu === 'compare', disabled: !team }, ':compare')}`;
      };
      paint();
      m.addEventListener('click', e => {
        const x = e.target.closest('[data-i]'); if (!x) return; const id = x.dataset.i;
        if (id === 'code') { setAgents([]); close(); return; }
        if (id[0] === ':') { close(); crewWin(id.slice(1)); return; }
        const on = agents(), next = on.includes(id) ? on.filter(a => a !== id) : on.length >= 6 ? on : [...on, id];
        if (on.length >= 6 && !on.includes(id)) return A.toast('6 agents at most', 'neg');
        setAgents(next); paint(); m.querySelector(`[data-i="${CSS.escape(id)}"]`)?.focus();
      });
    }, { width: 300, ...up, label: 'Who works' });
  }
  // a comparison or a team: which models take part, and for a team who draws the pictures
  function crewWin(kind) {
    const l = canTeam(list()), items = l.map(m => ({ label: modelName(m.name), lead: modelLogo(m, 20), value: m.provider + '|' + m.id })), val = m => (m ? m.provider + '|' + m.id : ''), by = v => l.find(m => val(m) === v);
    let c = crew().slice(0, kind === 'team' ? 2 : 3).map(val), img = own().images || '';
    const words = v => (by(v) ? modelName(by(v).name) : 'Nobody'), pic = v => (by(v) ? modelLogo(by(v), 16) : icon('cpu'));
    win({ title: kind === 'team' ? 'A team of models' : 'Compare models', text: kind === 'team' ? 'The first one plans and checks the work, the second one builds it' : 'Each one builds the same thing in a copy of the project. You keep the one you like.', body: '<div data-b></div>', width: 480,
      acts: cancel + btn(kind === 'team' ? 'Use This Team' : 'Compare Them', { kind: 'dark', attrs: 'data-go' }),
      wire(box, end) {
        const b = box.querySelector('[data-b]');
        const paint = () => { b.innerHTML = col(kind === 'team' ? field('Plans and checks', sel('0', words(c[0]), pic(c[0]))) + field('Builds', sel('1', words(c[1]), pic(c[1]))) + field('Draws the pictures', sel('img', img ? A.agentName(img) : 'Nobody', 'image')) : field('First', sel('0', words(c[0]), pic(c[0]))) + field('Second', sel('1', words(c[1]), pic(c[1]))) + field('Third', sel('2', c[2] ? words(c[2]) : 'Nobody', c[2] ? pic(c[2]) : 'cpu'))); };
        paint();
        b.addEventListener('click', e => { const s = e.target.closest('[data-sel]'); if (!s) return; const n = s.dataset.sel;
          if (n === 'img') return pickOne(s, [{ label: 'Nobody', value: '' }, ...A.agents.map(a => a.id || a).filter(id => A.ids[id]).map(id => ({ label: A.agentName(id), lead: A.av(id, 20), value: id }))], img, v => { img = v; paint(); });
          pickOne(s, [...(n === '2' ? [{ label: 'Nobody', value: '' }] : []), ...items], c[+n] || '', v => { c[+n] = v; paint(); }); });
        box.querySelector('[data-go]').onclick = () => {
          const use = c.filter(Boolean).map(by); if (new Set(use).size < use.length || use.length < 2) return A.toast('Pick models that are not the same', 'neg');
          setOwn({ multi: kind, crew: use.map(m => ({ provider: m.provider, model: m.id })), images: kind === 'team' ? img : '' }); end();
        };
      } });
  }
  function modelMenu(b) {
    if (!b) return; if (multi() !== 'single') return crewWin(multi());
    let q = '', all = false, set = null;
    menu(b, '', (m, close) => {
      const paint = keepFocus => {
        const l = list(), { m: now, effort } = choice(), cur = now && l.find(k => k.provider === now.provider && k.id === now.id), x = models(W().pc, agents()[0] || ''), efs = effortsOf(cur);
        const top = l.filter(k => !k.off), hit = q ? l.filter(k => modelName(k.name).toLowerCase().includes(q)) : all ? l : [...new Set([cur, ...top.slice(0, 5)])].filter(Boolean).slice(0, 5), more = !all && !q && l.length > hit.length;
        m.innerHTML = `${all ? `<div class="cx-msearch"><label class="search">${icon('search')}<input type="search" placeholder="Find a model" aria-label="Find a model" value="${esc(q)}" autofocus></label></div>` : '<div class="cmd-group">Model</div>'}<div class="cx-mlist${all ? ' cx-models' : ''}">${hit.map(k => row({ label: modelName(k.name), sub: k.off ? alone(k.off) : twin(k, l), lead: modelLogo(k, 20), on: k === cur, disabled: !!k.off }, l.indexOf(k))).join('') || `<p class="cx-mnote">${q ? 'No model has that name' : x.busy || (W().pc.on && !x.cat) ? ring(14) + ' Loading the models' : x.err ? esc(x.err.message) : 'No model is signed in on this computer'}</p>`}</div>${more ? row({ label: 'More Models', icon: 'search' }, 'more') : ''}${efs.length > 1 ? `<div class="pop-sep"></div><div class="cmd-group">How long it thinks</div>${efs.length <= 5 ? `<div class="cn-segw"><div class="seg" role="tablist" aria-label="How long it thinks">${efs.map(e => `<button type="button" role="tab" data-e="${e}" aria-selected="${e === effort}">${e ? EFFORT[e] || e : 'Auto'}</button>`).join('')}</div></div>` : `<div class="cn-effs">${efs.map(e => `<button type="button" class="cn-eff" data-e="${e}" aria-pressed="${e === effort}">${e ? EFFORT[e] || e : 'Auto'}</button>`).join('')}</div>`}` : ''}${set ? `<div class="pop-sep"></div><button type="button" class="pop-item cn-swr" data-fast role="switch" aria-checked="${!!set.fastMode}">${icon('bolt')}<span class="two"><span>Faster answers</span><small>They cost more</small></span><span class="sw" aria-hidden="true" aria-checked="${!!set.fastMode}"><i></i></span></button>` : ''}`;
        if (keepFocus) { const f = m.querySelector('input'); if (f) { f.focus(); f.setSelectionRange(q.length, q.length); } }
      };
      paint(); const x = models(W().pc, agents()[0] || ''); x.busy?.then(() => m.isConnected && paint());
      if (W().pc.here) C.api(W().pc, '/settings').then(s => { set = s; if (m.isConnected) paint(); }).catch(() => {});
      m.addEventListener('input', e => { if (e.target.matches('input')) { q = e.target.value.trim().toLowerCase(); paint(true); } });
      m.addEventListener('click', async e => {
        const ef = e.target.closest('[data-e]'), it = e.target.closest('[data-i]');
        if (ef) { const { m: c } = choice(); store.set('aq3-cn-effort:' + c.provider + ':' + c.id, ef.dataset.e); setOwn({ provider: c.provider, model: c.id, effort: ef.dataset.e }); paint(); return; }
        if (e.target.closest('[data-fast]')) { const v = !set.fastMode; if (await A.act(null, () => C.api(W().pc, '/settings', { fastMode: v }))) { set.fastMode = v; if (m.isConnected) paint(); } return; }
        if (!it) return; if (it.dataset.i === 'more') { all = true; paint(true); return; }
        const c = list()[+it.dataset.i]; if (!c || c.off) return; setOwn({ provider: c.provider, model: c.id, effort: store.get('aq3-cn-effort:' + c.provider + ':' + c.id, startEffort(c)) }); close();
      });
    }, { width: 300, ...up, label: 'The model', cls: 'cn-modelmenu' });
  }
  const away = () => !W().pc.here;
  // in the column beside an editor the parts that write in this box are left out
  const plusMenu = b => listMenu(b, from ? [
    { label: 'Files or Pictures', icon: 'image', disabled: !W().pc.on, run: () => file.click() },
    { label: 'Tools', icon: 'sparkle', more: true, sub: away() ? 'Only on the computer itself' : '', disabled: away(), run: () => toolsMenu(at0('plus')) },
  ] : [
    { label: 'Files or Pictures', icon: 'image', disabled: !W().pc.on, run: () => file.click() },
    { label: 'A File From the Project', icon: 'doc', note: '@', disabled: !W().pc.on, run: () => { const c = ta.selectionStart, v = ta.value, sp = c && !/\s$/.test(v.slice(0, c)) ? ' @' : '@'; setText(v.slice(0, c) + sp + v.slice(c), c + sp.length); look(); } },
    { label: 'A Saved Prompt', icon: 'chat', note: '/', run: () => { if (ta.value.trim()) return A.toast('Empty the box first, a saved prompt starts a message', 'neg'); setText('/'); look(); } },
    { label: 'A Secret', icon: 'key', sub: away() ? 'Only on the computer itself' : '', disabled: away(), run: secret },
    ...(navigator.mediaDevices?.getUserMedia && window.MediaRecorder ? [{ label: 'Speak', icon: 'mic', run: speak }] : []), '-',
    { label: 'Tools', icon: 'sparkle', more: true, sub: away() ? 'Only on the computer itself' : '', disabled: away(), run: () => toolsMenu(at0('plus')) },
    { label: 'Design System', icon: 'layers', more: true, disabled: !W().pc.on, run: () => dsMenu(at0('plus')) },
  ], { width: 280, ...up, label: 'Add files and more' });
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
    win({ title: 'Add a secret', text: 'Code can use it, but never shows it in a chat', body: col(field('Name', inp('name', { ph: 'MAIL_KEY', max: 60, focus: true })) + field('Value', inp('value', { type: 'password' }))), acts: cancel + btn('Save the Secret', { kind: 'dark', attrs: 'data-go' }),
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
  const press = e => {
    const b = e.target.closest('[data-c]'); if (b) { const c = b.dataset.c; from = el.contains(b) ? null : b;
      if (c === 'send') send(); else if (c === 'stop') { b.disabled = true; o.stop(); } else if (c === 'plus') plusMenu(b); else if (c === 'who') whoMenu(b); else if (c === 'model') modelMenu(b); else if (c === 'crew') crewWin(multi()); else if (c === 'perm') permMenu(b);
      else if (c === 'dict-ok') dict?.rec.stop(); else if (c === 'dict-no' && dict) { dict.no = true; dict.rec.stop(); } return; }
    const h = e.target.closest('[data-how]'); if (h) { how = h.dataset.how; store.set('aq3-sendmode', how); draw(); ta.focus(); return; }
    const u = e.target.closest('[data-unatt]'); if (u) { atts.splice(+u.dataset.unatt, 1); draw(); return; }
    const p = e.target.closest('[data-unpoint]'); if (p) { points.splice(+p.dataset.unpoint, 1); draw(); return; }
    const br = e.target.closest('[data-bar]'); if (br) { const [i, n] = br.dataset.bar.split(':'); o.bars()[+i]?.run(n, br); return; }
    if (el.contains(e.target) && e.target.closest('.cx-inrow')) ta.focus();
  };
  el.addEventListener('click', press);
  ta.addEventListener('input', () => { hist = -1; at = 0; saveDraft(); grow(); draw(); look(); o.typed?.(ta.value); });
  ta.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== ta) hide(); }, 150));
  ta.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (hits.length) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; look(); return; } if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const x = hits[at]; hide(); x.run(); return; } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(); return; } }
    if (e.key === 'Enter') { const mod = e.ctrlKey || e.metaKey; if (mod || (store.get('aq3-cn-sendkey', 'enter') !== 'ctrl' && !e.shiftKey && !e.altKey && !matchMedia('(pointer:coarse)').matches)) { e.preventDefault(); send(); } return; }
    if (e.key === 'Tab' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); const l = ['ask', 'auto', 'plan'], i = l.indexOf(mode()); setMode(l[(i + 1) % l.length]); return; }
    if (e.key === 'Escape' && o.running()) { e.preventDefault(); o.stop(); return; }
    // the arrow up in an empty box brings back what you sent before
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; const l = o.sent?.() || []; if (!l.length) return;
    if (e.key === 'ArrowUp' && !ta.selectionStart && !ta.selectionEnd && (hist >= 0 || !ta.value.trim())) { e.preventDefault(); if (hist < 0) draft = ta.value; hist = Math.min(hist + 1, l.length - 1); ta.value = l[l.length - 1 - hist]; ta.setSelectionRange(0, 0); grow(); draw(); }
    else if (e.key === 'ArrowDown' && hist >= 0 && ta.selectionStart === ta.value.length) { e.preventDefault(); hist--; ta.value = hist < 0 ? draft : l[l.length - 1 - hist]; ta.setSelectionRange(ta.value.length, ta.value.length); grow(); draw(); }
  });

  ta.value = store.get(dkey(), '') || ''; draw(); models(W().pc, agents()[0] || '').busy?.then(draw);
  return { el, draw, focus: () => ta.focus(), text: () => ta.value, setText, send, add, setMode, openModel: () => modelMenu(at0('model') || at0('crew')), mode, before: () => store.get('aq3-cn-before:' + key(), 'ask'), choice, list, crew, multi, agents, models: () => list(),
    // something pointed at on a page or in a file goes along with the next message
    point: p => { points.push(p); draw(); ta.focus(); },
    // the chat got its id with the first message: what was chosen for "a new chat" becomes its own
    became: id => { const from = 'aq3-cn-use:new:' + W().p.id, v = store.get(from, null); if (v) store.set('aq3-cn-use:' + id, v); store.set(from, null); store.set('aq3-cn-draft:new:' + W().p.id, null); },
    // the same buttons and files in the column beside an editor (askSide in code-full.js)
    side, press, tell: t => send(t, {}, true),
    grow, destroy: () => { if (dict) { dict.no = true; dict.rec.stop(); } } };
}
