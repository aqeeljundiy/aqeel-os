// "On your computers": what Code keeps on the person's own computers, at the end of the aqeelOS page it belongs to (28 Dec 2026,
// one app): its usage on Usage (code-usage.js), its skills on Skills, its scheduled prompts on Schedules. The page never waits for
// it, and it is only there when a computer has something; a computer that had something and is off says so.
// The part is one element that outlives the page's own redraws (a page draws itself again on every key in its search field), so
// the page puts it back with place() and nothing is asked twice. Handlers are on that element, never on the page's.
import { icon } from '../icons.js';
import { esc, plural, alone } from '../fmt.js';
import { btn, icbtn, tag, toggle, card, table, two, kv, seg, note, field, preCard, tryAgain, whyFailed } from '../ui.js';
import { brandLogo } from '../cues.js';
import { pic, withPic } from '../pictures.js';
import { md } from '../md.js';
import { friendly, nameWithSlug, drawerOf } from './abilities-kit.js';
import { copy, cssReady } from './chat-ui.js';
import { C, store, pcName, link, desk, silent } from './code-api.js';
import { modelName, twin, EFFORT, offSince } from './code-ui.js';
import { models, known, effortsOf, canTeam } from './code-models.js';
import { low, addBundle } from './code-lists.js';

export const AI = { claude: 'Claude', codex: 'ChatGPT', gemini: 'Gemini' };
// a model id in the words people use: claude-opus-5-6 is Opus 5.6, gpt-6-sol is GPT 6 Sol
export const modelWord = (id, provider) => {
  const s = String(id || ''); if (!s || s === 'default') return AI[provider] || 'The usual model';
  return s.replace(/^claude-/, '').replace(/-\d{8}$/, '').replace(/-(\d+)-(\d+)(?=-|$)/, ' $1.$2').replace(/-/g, ' ').replace(/(^|\s)gpt\b/i, '$1GPT').replace(/(^|\s)([a-z])/g, (m, a, c) => a + c.toUpperCase());
};

// ---------- one part of a page ----------
// kind: usage | skills | schedules. make: {ask(pc) -> what the computer has, has(it), html(list, P), on: {name(button, P)}, off: words,
// start: also there on this computer when it has nothing yet, wire(host, P) once, after(host, P) after each drawing}
const has = pc => 'aq3-cn-has:' + pc.id;
let now = null;
export function part(A, r, el, kind, make) {
  if (now && now.r === r && now.kind === kind) return now;   // the same page, drawn again
  now?.leave();
  const host = document.createElement('section'), K = new Map(); let drawn = '', raf = 0, off = null, placed = false;
  host.className = 'cs-part'; host.setAttribute('aria-label', 'On your computers');
  const P = now = {
    r, kind, host, at: null, open: true,
    know(pc) { let k = K.get(pc.id); if (!k) K.set(pc.id, k = { d: null, err: null, busy: false, way: null }); return k; },
    // each computer by itself, so a slow one holds up nothing
    async load(pc) {
      if (!pc) { for (const c of C.computers) if (c.on) P.load(c); return; }
      const k = P.know(pc); if (k.busy) { k.again = true; return; } k.busy = true;
      try { k.d = await make.ask(pc); k.err = null; const h = store.get(has(pc), {}) || {}, v = make.has(k.d); if (!!h[kind] !== v) store.set(has(pc), { ...h, [kind]: v }); }
      catch (e) { k.err = e; }
      k.busy = false; if (k.again) { k.again = false; return P.load(pc); } P.later();
    },
    place(at) { P.at = at; placed = true; el.append(host); P.draw(); },
    later() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; P.draw(); }); },
    draw() {
      if (!P.open) return; if (!r.alive()) return P.leave();
      if (desk() && !C.here && !silent()) return;   // in the app: this computer answers by itself, and may do more than through aqeelOS
      for (const pc of C.computers) { const k = P.know(pc), way = !pc.on ? '' : pc.here ? 'here' : 'far'; if (k.way !== way) { k.way = way; k.err = null; if (way) P.load(pc); } }
      const list = C.computers.map(pc => { const k = P.know(pc), had = !!(store.get(has(pc), {}) || {})[kind]; return { pc, d: k.d, err: k.err, had, show: k.d ? make.has(k.d) || !!(make.start && pc.here) : had }; }).filter(x => x.show);
      const html = placed && list.length ? `<h3 class="nd-t">On your computers</h3>${make.html(list, P)}` : '';
      host.hidden = !html; if (html === drawn) return; drawn = html;
      const a = document.activeElement, was = host.contains(a) ? a.id ? '#' + CSS.escape(a.id) : a.dataset.cp ? `[data-cp="${CSS.escape(a.dataset.cp)}"]${a.dataset.i === undefined ? '' : `[data-i="${CSS.escape(a.dataset.i)}"]`}` : a.dataset.pick ? `[data-pick="${CSS.escape(a.dataset.pick)}"]` : a.dataset.v ? `[data-v="${CSS.escape(a.dataset.v)}"]` : '' : '';
      host.innerHTML = html; make.after?.(host, P); if (was) host.querySelector(was)?.focus({ preventScroll: true });
    },
    leave() { if (!P.open) return; P.open = false; cancelAnimationFrame(raf); host.remove(); if (off) { off(); C.stop(); } if (now === P) now = null; },
  };
  host.addEventListener('click', e => {
    const b = e.target.closest('[data-cp]'); if (!b || b.disabled) return;
    if (b.matches('tr') && e.target.closest('button, a')) return;   // a button inside a row that opens
    if (b.dataset.cp === 'again') { for (const x of C.computers) if (P.know(x).err) P.load(x); b.disabled = true; return; }
    make.on?.[b.dataset.cp]?.(b, P);
  });
  host.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('tr[data-cp]')) e.target.click(); });
  make.wire?.(host, P);
  cssReady(A, 'code-settings').then(() => { if (!P.open) return; C.start(A); off = C.on(P.later); P.draw(); });
  return P;
}
// a computer that cannot tell now: it is off, it did not answer, or it still loads. '' when it told
export const quiet = (x, words) => {
  const line = (ic, a, b, end = '') => `<div class="r"><span class="icbox cs-ic">${icon(ic)}</span>${two(esc(a), esc(b))}${end}</div>`;
  if (!x.pc.on) return line('laptop', pcName(x.pc) + ' is off', `${offSince(x.pc)}. ${words}`);
  if (x.err?.status === 403 && !x.d) return line('laptop', `Only on ${low(x.pc)} itself`, 'Open aqeelOS there to see it');
  if (x.err && !x.d) return line('warn', `${pcName(x.pc)} did not answer`, whyFailed(x.err, 'Code on it'), tryAgain('data-cp="again"'));
  return '';
};
const quietCard = html => (html ? `<section class="card"><div class="rows">${html}</div></section>` : '');
const wait = x => (x.d || !x.pc.on || x.err ? '' : preCard('Asking ' + low(x.pc)));
const find = id => C.computers.find(c => c.id === id);
const HERE = 'Only on the computer itself';

// ---------------------------------------------------------------- skills
const FROM = { Claude: 'With Claude Code', Codex: 'With Codex', Bundle: 'Added here', Project: 'In the project' };
// every skill of a computer: its own, then each project's. A newer Code answers in one go (/skills), also to another computer
async function skillsOf(pc) {
  try { const x = await C.api(pc, '/skills'); return { skills: x.skills, disabled: x.disabled || [] }; } catch (e) { if (!pc.here || e.status !== 404) throw e; }
  const x = await C.api(pc, '/extensions?projectId='), out = x.skills.filter(s => s.source !== 'Project'), todo = [...x.projects];
  const work = async () => { for (let p; (p = todo.shift());) { const y = await C.api(pc, '/extensions?projectId=' + p.id).catch(() => null); if (y) out.push(...y.skills.filter(s => s.source === 'Project').map(s => ({ ...s, projectId: p.id, project: p.name }))); } };
  await Promise.all([work(), work(), work()]);
  return { skills: out, disabled: [...new Set(out.filter(s => !s.enabled).map(s => s.name))] };
}
const placeOf = s => s.project || 'Every project';
export function skillsPart(A, r, el) {
  const at = b => { const x = P.know(find(b.dataset.pc)); return { pc: find(b.dataset.pc), k: x, s: x.d.skills[+b.dataset.i] }; };
  const P = part(A, r, el, 'skills', {
    ask: skillsOf, has: d => d.skills.length > 0, start: true,
    html(list) {
      const q = String(P.at || '').toLowerCase();
      return list.map(x => {
        if (!x.d || !x.pc.on) return quietCard(quiet(x, 'Its skills show when it is on again.')) || wait(x);
        const l = x.d.skills.map((s, i) => ({ s, i })).filter(({ s }) => !q || (s.name + ' ' + friendly(s.name, 'skill') + ' ' + s.description + ' ' + placeOf(s)).toLowerCase().includes(q)), n = pcName(x.pc);
        const rows = l.map(({ s, i }) => ({ cls: 'click', a: `data-cp="skill" data-pc="${esc(x.pc.id)}" data-i="${i}" tabindex="0"`, c: [withPic(pic(s.name, s.description), `<span class="two sk-name"><span>${nameWithSlug(s.name, 'skill')}</span><small>${esc(alone(s.description || 'It has no description'))}</small></span>`),
          two(esc(placeOf(s)), esc(FROM[s.source] || '')), s.enabled ? tag('On', 'pos') : tag('Off', 'grey')] }));
        const add = btn('Add a Skill', { icon: 'plus', cls: 'btn-sm', attrs: `data-cp="add" data-pc="${esc(x.pc.id)}"${x.pc.here ? '' : ` disabled title="${HERE}"`}` });
        return card(esc(n), rows.length ? table([{ l: 'Skill' }, { l: 'Works in', mid: 1 }, { l: 'Status', end: 1 }], rows, { cls: 'sk-tbl' }) : `<p class="cs-none">${q ? `No skill on ${esc(low(x.pc))} matches ${esc(P.at)}` : `Code has no skills on ${esc(low(x.pc))} yet. Add one from a file.`}</p>`,
          { flush: true, right: '<span class="grow"></span>' + add, foot: rows.length ? `<span class="card-note">Code reads a skill when a request needs it, with Claude and with ChatGPT</span>` : '' });
      }).join('');
    },
    on: {
      add: b => addBundle(A, find(b.dataset.pc), b).then(x => x && P.load(find(b.dataset.pc))),
      skill: b => { const { pc, k, s } = at(b); if (s) openSkill(A, P, pc, k, s); },
    },
  });
  return P;
}
function openSkill(A, P, pc, k, s) {
  const name = friendly(s.name, 'skill'), q = `name=${encodeURIComponent(s.name)}${s.projectId ? '&projectId=' + s.projectId : ''}`, who = { name: s.name, ...(s.projectId ? { projectId: s.projectId } : {}) };
  let mode = 'preview', text = null, err = null;
  const d = drawerOf(A, { title: esc(name), sub: esc(alone(s.description || '')), label: name, body: '' }), body = d.querySelector('.drawer-body'), foot = d.querySelector('.drawer-foot');
  const folder = String(s.path || '').replace(/[\\/]SKILL\.md$/i, '');
  const prose = t => t.replace(/^---[\s\S]*?---\s*/, '').trim(), can = () => pc.here && text !== null;
  const paint = () => {
    body.innerHTML = `<div class="cs-stack"><div class="cs-swrow">${two('On for Code', 'Off keeps the skill, but Code stops reading it')}${toggle(s.enabled, `data-sw${pc.here ? '' : ` disabled title="${HERE}"`}`, 'On for Code')}</div>
      ${kv([['Works in', esc(placeOf(s))], ['Came from', esc(FROM[s.source] || s.source)], ['Computer', esc(pcName(pc))], ['Folder', `<span class="cs-path">${esc(folder)}</span>`]])}
      ${text === null && !err ? preCard('Loading the instructions') : err ? note(err.status === 404 ? 'Its instructions are in the file SKILL.md in that folder. Copy the folder to open it.' : `The instructions did not load. ${esc(whyFailed(err, 'Code on that computer'))}`, 'doc', 'grey')
        : `${can() ? seg('csk', [['preview', 'Preview'], ['edit', 'Edit']], mode, 'Show') : ''}${mode === 'edit' ? `<label class="field"><span>Instructions</span><textarea class="input cs-edit" rows="14" spellcheck="false">${esc(text)}</textarea></label>` : `<div class="md cs-md">${prose(text) ? md(prose(text)) : '<p>This skill has no instructions yet</p>'}</div>`}`}</div>`;
    foot.innerHTML = mode === 'edit' ? `<span class="grow"></span>${btn('Cancel', { attrs: 'data-x="back"' })}${btn('Save', { kind: 'dark', attrs: 'data-x="save"' })}`
      : `${can() ? btn('Delete', { icon: 'trash', attrs: 'data-x="del"' }) : ''}<span class="grow"></span>${btn('Copy the Folder', { icon: 'copy', attrs: 'data-x="copy"' })}`;
  };
  paint();
  C.api(pc, '/skill?' + q).then(x => { text = x.text; }, e => { err = e; }).then(() => { if (d.contains(body) && d.querySelector('h3').textContent === name) paint(); });
  d.onclick = async e => {
    const v = e.target.closest('[data-seg="csk"] [data-v]'); if (v) { mode = v.dataset.v; paint(); body.querySelector('textarea')?.focus(); return; }
    const sw = e.target.closest('[data-sw]');
    if (sw && !sw.disabled) {
      const on = !s.enabled, all = new Set(k.d.disabled); if (on) all.delete(s.name); else all.add(s.name);
      sw.setAttribute('aria-checked', on);
      if (await A.act(null, async () => { await C.api(pc, '/extensions', { disabledSkills: [...all] }); return true; }, on ? `Code uses ${name}` : `Code no longer uses ${name}`)) { k.d.disabled = [...all]; for (const x of k.d.skills) if (x.name === s.name) x.enabled = on; P.draw(); } else sw.setAttribute('aria-checked', !on);
      return;
    }
    const b = e.target.closest('[data-x]'); if (!b) return;
    if (b.dataset.x === 'back') { mode = 'preview'; paint(); }
    if (b.dataset.x === 'copy') copy(A, folder, 'Folder copied');
    if (b.dataset.x === 'save') { const t = body.querySelector('textarea').value; if (await A.act(b, async () => { await C.api(pc, '/skill', { ...who, text: t }); return true; }, 'Saved')) { text = t; mode = 'preview'; paint(); P.load(pc); } }
    if (b.dataset.x === 'del' && await A.confirm({ title: `Delete ${name}?`, body: s.project ? `Code stops using it in ${s.project}. Its folder goes away from the project.` : `Code, Claude Code and Codex stop using it on ${low(pc)}. Its folder goes away.`, yes: 'Delete the Skill' })
      && await A.act(b, async () => { await C.api(pc, '/skill/delete', who); return true; }, `${name} is deleted`)) { A.closeDrawer(); P.load(pc); }
  };
}

// ---------------------------------------------------------------- schedules
const EVERY = [['hour', 'Every hour'], ['day', 'Every day'], ['weekday', 'Every weekday'], ['week', 'Every week']], DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAY = [['plan', 'It reads and writes a plan, and changes nothing'], ['auto', 'It may change files in the project']];
const often = s => (s.every === 'hour' ? ['Every hour', `at ${Number(String(s.time).slice(3)) || 0} minutes past`] : [s.every === 'week' ? 'Every ' + DAYS[s.day] : EVERY.find(x => x[0] === s.every)?.[1] || '', 'at ' + s.time]);
const bare = ({ next, lastRun, lastChat, lastError, ...s }) => s;   // what the computer adds when it answers is not sent back
// day(v, cap): the page's own words for a time, so its two lists read the same; menu: the page's own menu
export function schedulesPart(A, r, el, { day }) {
  const at = b => { const pc = find(b.dataset.pc), k = P.know(pc); return { pc, k, s: k.d?.schedules.find(x => x.id === b.dataset.i) }; };
  // the whole list goes back at once, so it is read again right before
  const change = (pc, b, fn, words) => A.act(b, async () => { const x = await C.api(pc, '/extensions?projectId='); await C.api(pc, '/extensions', { schedules: fn(x.schedules.map(bare)) }); await P.load(pc); return true; }, words);
  const run = async (pc, s) => { const x = await A.act(null, () => C.api(pc, '/schedules/run', { id: s.id }), `${s.name} started. It works in a new chat.`); if (x) { C.refresh(true); A.go(link(A, x.projectId, x.chatId)); } };
  const del = async (pc, s) => { if (await A.confirm({ title: `Delete ${s.name}?`, body: 'It stops running. The chats it made stay.' })) { if (await change(pc, null, l => l.filter(x => x.id !== s.id), 'Deleted')) A.closeDrawer(); } };
  const P = part(A, r, el, 'schedules', {
    ask: pc => C.api(pc, pc.here ? '/extensions?projectId=' : '/schedules').then(x => ({ schedules: x.schedules, projects: x.projects })), has: d => d.schedules.length > 0, start: true,
    html(list) {
      return list.map(x => {
        const { pc, d } = x; if (!d || !pc.on) return quietCard(quiet(x, 'Its schedules wait. One it missed runs once when it is on again.')) || wait(x);
        const id = esc(pc.id), no = pc.here ? '' : ` disabled title="${HERE}"`;
        const row = s => {
          const [w1, w2] = often(s), bad = !!s.lastError, next = s.enabled === false ? 'Paused' : s.next ? day(s.next, true) : 'No next run', last = bad ? 'The last run failed' : s.lastRun ? 'Ran ' + day(s.lastRun) : 'Not run yet', a = `data-pc="${id}" data-i="${esc(s.id)}"`, p = d.projects.find(y => y.id === s.projectId);
          return `<tr class="au-sr"${pc.here ? ` data-cp="edit" ${a} tabindex="0"` : ''}><td class="c-sw">${toggle(s.enabled !== false, `data-cp="sw" ${a}${no}`, 'Runs on its timetable: ' + s.name)}</td>
            <td class="c-name"><span class="two"><span class="au-nm">${esc(alone(s.name))}${bad ? ' ' + tag('Failed', 'neg') : ''}</span><small>${esc(alone(String(s.prompt).split('\n')[0]))}</small><small class="au-ph${bad ? ' neg' : ''}">${esc(s.enabled === false ? 'Paused' : bad ? last : 'Next ' + day(s.next))}</small></span></td>
            <td class="c-when">${two(esc(w1), esc(w2))}</td><td class="c-to">${two(esc(p?.name || 'A project that is gone'), s.mode === 'auto' ? 'It may change files' : 'It writes a plan')}</td>
            <td class="c-next"><span class="two"><span>${esc(next)}</span><small${bad ? ' class="neg"' : ''}>${esc(last)}</small></span></td>
            <td class="c-model"><span class="au-logo">${brandLogo(s.model || s.provider, 16, false) || brandLogo(s.provider, 16, false)}<span>${esc(modelWord(s.model, s.provider))}</span></span></td>
            <td class="c-more">${icbtn('more', 'More for ' + s.name, { attrs: `data-cp="more" ${a} aria-haspopup="menu"` })}</td></tr>`;
        };
        const full = d.schedules.length >= 20, none = !d.projects.length;
        const add = btn('New Schedule', { icon: 'plus', cls: 'btn-sm', attrs: `data-cp="new" data-pc="${id}"${no || (full || none ? ` disabled title="${full ? 'A computer has room for 20 schedules' : 'Make a project first'}"` : '')}` });
        return `<div class="card au-st-card"><div class="card-head"><h3>${esc(pcName(pc))}</h3><span class="grow"></span>${add}</div>${d.schedules.length
          ? `<div class="tbl-wrap"><table class="tbl au-st"><thead><tr><th class="c-sw" aria-label="On"></th><th class="c-name">Schedule</th><th class="c-when">When</th><th class="c-to">Works in</th><th class="c-next">Next and last run</th><th class="c-model">Model</th><th class="c-more" aria-label="More"></th></tr></thead><tbody>${d.schedules.map(row).join('')}</tbody></table></div>
            <div class="card-foot"><span>They run while aqeelOS is open on ${esc(low(pc))}. One it missed runs once when it is open again.</span></div>`
          : `<p class="cs-none">Code can work through a request by itself at a set time, in a new chat of a project on ${esc(low(pc))}</p>`}</div>`;
      }).join('');
    },
    on: {
      new: b => edit(find(b.dataset.pc), null), edit: b => { const { pc, s } = at(b); if (s) edit(pc, s); },
      async sw(b) { const { pc, s } = at(b), on = s.enabled === false; b.setAttribute('aria-checked', on); if (!await change(pc, null, l => l.map(x => (x.id === s.id ? { ...x, enabled: on } : x)), on ? `${s.name} runs again` : `${s.name} is paused`)) b.setAttribute('aria-checked', !on); },
      more(b) {
        const { pc, s } = at(b); if (!s) return;
        A.popover(b, [...(pc.here ? [{ label: 'Run Now', icon: 'play', run: () => run(pc, s) }] : []), ...(s.lastChat ? [{ label: 'Open the Last Run', icon: 'chat', run: () => A.go(link(A, s.projectId, s.lastChat)) }] : []),
          ...(pc.here ? [{ label: 'Edit', icon: 'note', run: () => edit(pc, s) }, '-', { label: 'Delete', icon: 'trash', danger: true, run: () => del(pc, s) }] : s.lastChat ? [] : [{ label: HERE, disabled: true }])]);
      },
    },
  });
  // ---------- a schedule: new, or changed ----------
  function edit(pc, s) {
    const d0 = P.know(pc).d, v = { name: '', prompt: '', projectId: d0.projects[0]?.id, every: 'day', time: '09:00', day: 1, provider: 'claude', model: '', effort: '', mode: 'plan', enabled: true, ...(s ? bare(s) : {}) };
    const opt = (l, on) => l.map(([x, t]) => `<option value="${esc(x)}"${String(x) === String(on) ? ' selected' : ''}>${esc(t)}</option>`).join('');
    const sel = (name, label, l, on, o = {}) => `<label class="field"${o.hidden ? ' hidden' : ''} data-f="${name}"><span>${esc(label)}</span><select class="input" name="${name}">${opt(l, on)}</select></label>`;
    // only the computer's own Claude Code, Codex and Gemini: a schedule runs with nobody signed in to aqeelOS
    const list = () => { const l = canTeam(known(pc, '')); return l.length ? l : Object.keys(AI).map(p => ({ provider: p, id: '', name: AI[p], efforts: [] })); };
    const kOf = m => m.provider + '|' + (m.model ?? m.id), cur = () => list().find(m => kOf(m) === kOf(v));
    const opts = () => [...(cur() ? [] : [[kOf(v), modelWord(v.model, v.provider)]]), ...list().map((m, i, l) => [kOf(m), [modelName(m.name), twin(m, l)].filter(Boolean).join(', ')])];
    let own = !!s;   // the person chose the model, now or before
    const first = () => { if (own || cur()?.id) return; const m = list().find(x => x.isDefault) || list()[0]; v.provider = m.provider; v.model = m.id; }; first();
    const efforts = () => effortsOf(cur()).map(e => [e, e ? EFFORT[e] || e : 'It decides']);
    const d = drawerOf(A, { title: s ? esc(alone(s.name)) : 'New schedule', sub: `On ${esc(low(pc))}, in a new chat each time`,
      body: `<form class="cs-stack" novalidate>${s?.lastError ? note(`The last run failed. ${esc(s.lastError)}`, 'warn', 'neg') : ''}
        ${field({ name: 'name', label: 'Name', value: v.name, placeholder: 'Check the packages', attrs: 'maxlength="60" required' })}
        ${field({ name: 'prompt', label: 'What Code does each time', type: 'textarea', rows: 5, value: v.prompt, placeholder: 'Look for packages with a newer version and write a list of what changes', attrs: 'required' })}
        ${sel('projectId', 'Project', d0.projects.map(p => [p.id, p.name]), v.projectId)}
        ${sel('every', 'How often', EVERY, v.every)}${sel('day', 'Day', DAYS.map((x, i) => [i, x]), v.day, { hidden: v.every !== 'week' })}
        <div data-t="time"${v.every === 'hour' ? ' hidden' : ''}>${field({ name: 'time', label: 'Time', type: 'time', value: v.time, attrs: 'required' })}</div>
        <div data-t="minute"${v.every === 'hour' ? '' : ' hidden'}>${field({ name: 'minute', label: 'Minutes past the hour', type: 'number', value: String(Number(v.time.slice(3))), attrs: 'min="0" max="59" inputmode="numeric"' })}</div>
        ${sel('ai', 'Model', opts(), kOf(v))}<div data-t="effort">${efforts().length ? sel('effort', 'How long it thinks', efforts(), v.effort) : ''}</div>
        ${sel('mode', 'What it may do', MAY, v.mode)}
        <p class="cs-hint">It runs while aqeelOS is open on ${esc(low(pc))}. A run it missed happens once when aqeelOS is open again. It never gets more freedom than you choose here.</p></form>`,
      foot: `${s ? btn('Run Now', { icon: 'play', attrs: 'data-x="run"' }) : ''}<span class="grow"></span>${btn('Cancel', { attrs: 'data-close' })}${btn(s ? 'Save' : 'Make the Schedule', { kind: 'dark', attrs: 'data-x="save"' })}` });
    const f = d.querySelector('form'), box = n => f.querySelector(`[data-t="${n}"]`); if (!s) f.elements.name.focus();
    // the list of models may come after the drawer opened
    models(pc, '').busy?.then(() => { if (!f.isConnected) return; const e = f.elements.ai; first(); if (e.options.length !== opts().length || e.value !== kOf(v)) { e.innerHTML = opt(opts(), kOf(v)); e.value = kOf(v); box('effort').innerHTML = efforts().length ? sel('effort', 'How long it thinks', efforts(), v.effort) : ''; } });
    d.onchange = e => {
      if (e.target.name === 'every') { const x = e.target.value; f.querySelector('[data-f="day"]').hidden = x !== 'week'; box('time').hidden = x === 'hour'; box('minute').hidden = x !== 'hour'; }
      if (e.target.name === 'ai') { own = true; const [p, ...m] = e.target.value.split('|'); v.provider = p; v.model = m.join('|'); v.effort = ''; box('effort').innerHTML = efforts().length ? sel('effort', 'How long it thinks', efforts(), '') : ''; }
    };
    d.oninput = e => { const l = e.target.closest('.field.bad'); if (l) { l.classList.remove('bad'); l.querySelector('.field-msg').textContent = ''; } };
    const wrong = (n, words) => { const x = f.elements[n], l = x.closest('.field'); l.classList.add('bad'); l.querySelector('.field-msg').textContent = words; x.focus(); };
    const save = async b => {
      const g = n => f.elements[n]?.value ?? '', name = g('name').trim(), prompt = g('prompt').trim(), min = Math.trunc(Number(g('minute')));
      if (!name) return wrong('name', 'Give it a name'); if (!prompt) return wrong('prompt', 'Write what Code does each time');
      if (g('every') === 'hour' ? !(min >= 0 && min <= 59) : !/^\d\d:\d\d/.test(g('time'))) return wrong(g('every') === 'hour' ? 'minute' : 'time', g('every') === 'hour' ? 'Use a number from 0 to 59' : 'Choose a time');
      const next = { ...v, name, prompt, projectId: g('projectId'), every: g('every'), day: Number(g('day')), time: g('every') === 'hour' ? '00:' + String(min).padStart(2, '0') : g('time').slice(0, 5), effort: g('effort'), mode: g('mode') };
      if (await change(pc, b, l => (s ? l.map(x => (x.id === s.id ? next : x)) : [...l, next]), s ? 'Saved' : `${name} runs ${often(next).join(' ').replace(/^E/, 'e')}`)) A.closeDrawer();
    };
    f.onsubmit = e => { e.preventDefault(); d.querySelector('[data-x="save"]').click(); };
    d.onclick = e => { const b = e.target.closest('[data-x]'); if (b?.dataset.x === 'save') save(b); if (b?.dataset.x === 'run') run(pc, s); };
  }
  return P;
}
