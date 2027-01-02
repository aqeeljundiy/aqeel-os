// System › Logs (board "Apps9 aqeelOS System Logs"): one agent's engine logs, Agent, Channels or Errors, filtered by level
// and part, live every 5 seconds; while you read higher up it waits and counts the new lines. Beside it every agent with
// its errors in the last lines, to switch to. #/system/logs/<agent>/errors opens that agent's errors.
// New version 23 Dec 2026: the heading counts the errors, a search filters the lines already loaded, and lines stand in order of time.
// Data (old front end pages.js PAGES.logs): /hapi/logs?file=agent|gateway|errors&lines&level&component&profile.
import { icon } from '../icons.js';
import { esc, n0, sentence, alone, plural } from '../fmt.js';
import { head, scopes, toggle, icbtn, btn, skHead, sk, skLines, failBox, setHead } from '../ui.js';
import { each } from './lib.js';
import { box, rows, pick, agentPick, wireMenus, logLine, LV, copy } from './system-lib.js';

// friendly words on screen, the raw line kept for Copy (21 Dec audit round 3: "Chat 4f2a" and "(400)" in the log):
// a chat's short id says nothing to a person, and an error's web code is already said in words next to it
const friendly = l => String(l).replace(/\bChat [0-9a-f]{4,12}\b/g, 'A chat').replace(/\bchat [0-9a-f]{4,12}\b/g, 'a chat').replace(/ \((?:[1-5]\d\d)\)(?=[.,:;]|$)/g, '');
const FILES = [['agent', 'Agent'], ['gateway', 'Channels'], ['errors', 'Errors']];
const LEVELS = [['ALL', 'Every level'], ['DEBUG', 'Debug and up'], ['INFO', 'Info and up'], ['WARNING', 'Warnings and errors'], ['ERROR', 'Errors only']];
const PARTS = [['all', 'Every part'], ['gateway', 'Gateway'], ['agent', 'Agent'], ['tools', 'Tools'], ['cli', 'Command line'], ['cron', 'Schedules']];
const LINES = [100, 200, 500, 1000];

// "2 errors in Donna’s log" n: errors in the lines read, null when they were not read; all: how many lines that were
export const logsTitle = (name, n, all) => (n == null ? `${name}’s log` : `${n ? `${n0(n)}${n >= all ? ' or more' : ''} ${n === 1 ? 'error' : 'errors'}` : 'No errors'} in ${name}’s log`);
// the engine sends each line with its line break at the end, which no longer read as a log line (seen with real logs, 24 Dec 2026)
export const whole = l => (l || []).map(x => String(x).trimEnd());
// the engine's file of errors holds its warnings too: only what failed is counted as an error
export const failures = l => l.filter(x => /^(ERROR|CRITICAL|FATAL)$/.test(LV.exec(x)?.[3] || '')).length;
// lines in order of time, newest last; a line without a time (the rest of an error) stays under the line it belongs to
export function byTime(lines) {
  const at = l => { const m = LV.exec(l); return m ? `${m[1] || ''} ${m[2]}` : null; }, parts = [];
  if (lines.some(l => at(l)?.startsWith(' '))) return lines; // a clock without its date says nothing about which day came first
  for (const l of lines) { const t = at(l); if (t == null && parts.length) parts[parts.length - 1].l.push(l); else parts.push({ t: t || '', l: [l] }); }
  return parts.map((p, i) => [p, i]).sort((a, b) => (a[0].t < b[0].t ? -1 : a[0].t > b[0].t ? 1 : a[1] - b[1])).flatMap(([p]) => p.l);
}

export async function render(A, r, el) {
  await A.css('system');
  const o = JSON.parse(sessionStorage.getItem('aq3-logs') || 'null') || { file: 'agent', level: 'ALL', component: 'all', lines: 500, live: true };
  const asked = [].concat(r.arg || [])[0];   // #/system/logs/<agent>[/errors], from Open the Log anywhere
  o.agent = A.agents.includes(asked) ? asked : A.agents.includes(o.agent) ? o.agent : A.agents[0] || 'default';
  if (A.agents.includes(asked)) o.file = 'errors';
  const keep = () => sessionStorage.setItem('aq3-logs', JSON.stringify(o));
  let lines = [], held = 0, errs = {}, timer, q = '';
  // the agent, Live and Load Again are the page's own controls: a row under the heading (the phone top bar rule)
  A.bar('');
  const barH = () => `<div class="sy-toolrow"><label class="search sy-search">${icon('search')}<input type="search" id="lg-q" placeholder="Find in the log" aria-label="Find in the log" value="${esc(q)}" autocomplete="off"></label>${agentPick(A, o.agent)}<label class="sy-live">${toggle(o.live, 'id="lg-live"', 'Live')}<span>Live</span></label><span class="grow"></span>${icbtn('refresh', 'Load the latest lines', { attrs: 'id="lg-re"' })}</div>`;
  el.addEventListener('input', e => { if (e.target.id === 'lg-q') { q = e.target.value.trim(); paint(); } });
  el.addEventListener('click', e => {
    const lv = e.target.closest('#lg-live'); if (lv) { o.live = !o.live; lv.setAttribute('aria-checked', o.live); keep(); if (o.live) { held = 0; load(); } return; }
    if (e.target.closest('#lg-re')) load(true);
  });
  el.innerHTML = skHead() + `<div class="sy-split"><div class="stack"><section class="card"><div class="card-body">${sk(100, 320)}</div></section></div><div class="stack"><section class="card"><div class="card-head"><h3>All agents at once</h3></div><div class="card-body">${sk(60)}${sk(50)}${sk(55)}</div></section></div></div>`;

  const filterFields = [
    ['level', 'Level', LEVELS], ['component', 'Source', PARTS], ['lines', 'History', LINES.map(v => [v, n0(v) + ' lines'])],
  ];
  function filters() {
    const choices = { ...o };
    const fields = () => filterFields.map(([key, label, items]) => `<div class="field"><span>${label}</span>${pick(key, items.find(([v]) => choices[key] === v)[1], { attrs: 'aria-label="' + label + '"' })}</div>`).join('');
    const dr = A.drawer({ title: 'Filters', body: `<div class="stack" data-fields>${fields()}</div>`,
      foot: '<button class="btn" data-reset>Reset</button><button class="btn btn-dark" data-apply>Apply</button>' });
    wireMenus(A, dr, (key, b) => filterFields.find(([k]) => k === key)?.[2].map(([v, l]) => ({ label: l, on: choices[key] === v, run: () => { choices[key] = v; b.querySelector('span').textContent = l; } })));
    dr.querySelector('[data-reset]').onclick = () => {
      Object.assign(choices, { level: 'ALL', component: 'all', lines: 500 });
      dr.querySelector('[data-fields]').innerHTML = fields();
    };
    dr.querySelector('[data-apply]').onclick = () => {
      for (const [k] of filterFields) o[k] = choices[k];
      keep(); A.closeDrawer(); lines = []; held = 0; draw(); load(true); counts();
    };
  }
  const draw = () => {
    const nErr = errs[o.agent];
    el.innerHTML = head(esc(logsTitle(A.agentName(o.agent), nErr, o.lines)), 'The newest line is at the bottom', 'What the engine wrote while it worked: chats, tools, schedules and channels. The newest line is at the bottom.')
      + barH() + `<div class="sy-split"><div class="stack">
        <div class="sy-tabsrow sy-logfilters" style="margin:0">${scopes('lg-file', FILES.map(([v, l]) => [v, l, v === 'errors' && nErr ? nErr : null]), o.file)}
          <button type="button" id="lg-filters" class="btn">${icon('filter')}Filters${o.level !== 'ALL' || o.component !== 'all' || o.lines !== 500 ? ' on' : ''}</button>
          <span class="grow"></span>${pick('level', LEVELS.find(x => x[0] === o.level)[1])}${pick('part', PARTS.find(x => x[0] === o.component)[1])}${pick('lines', `${n0(o.lines)} lines`)}</div>
        <div id="lg-box"><section class="card"><div class="card-body">${skLines(6)}</div></section></div></div>
        <div class="stack" id="lg-side"></div></div>`;
    side(); A.crumb();
  };
  const side = () => {
    const s = el.querySelector('#lg-side'); if (!s) return;
    s.innerHTML = box('All agents at once', rows(A.agents.map(a => ({ tag: 'button', a: `type="button" data-ag="${esc(a)}" aria-current="${a === o.agent}"`, lead: A.av(a, 24), main: esc(A.agentName(a)), sub: errs[a] === null ? 'Its log did not load' : errs[a] === undefined ? 'Not read yet' : errs[a] ? `${plural(errs[a], 'error')} in the last ${n0(o.lines)} lines` : `No errors in the last ${n0(o.lines)} lines`, right: errs[a] ? `<span class="tag" data-tone="neg">${errs[a]}</span>` : '' })), { cls: 'sy-agentlist' }), { flush: true });
  };
  const title = () => { setHead(el, lines.err ? `${A.agentName(o.agent)}’s log did not load` : logsTitle(A.agentName(o.agent), errs[o.agent], o.lines)); };
  // the search looks through the lines already here; it asks the engine for nothing
  const shown = () => (q ? lines.filter(l => friendly(l).toLowerCase().includes(q.toLowerCase())) : lines), text = lines => lines.map(l => logLine(friendly(l))).join('');
  const paint = () => {
    title();
    const b = el.querySelector('#lg-box'); if (!b) return;
    if (lines.err) { b.innerHTML = engineDown(A, lines.err); return; }
    const see = shown(), filtered = o.level !== 'ALL' || o.component !== 'all';
    const head_ = `<div class="sy-loghead"><span>${o.live ? (held ? 'Live is paused while you read' : 'Live') : 'Not live'}${!lines.length ? '' : '. '}${!lines.length ? '' : q ? `${n0(see.length)} of ${n0(lines.length)} lines hold “${esc(q)}”.` : `${n0(lines.length)} of ${n0(o.lines)} lines shown.`}</span><span class="grow"></span>${held ? `<button class="btn" type="button" id="lg-new">${n0(held)} new ${held === 1 ? 'line' : 'lines'}. Jump to Newest</button>` : ''}${icbtn('copy', 'Copy the lines', { attrs: 'id="lg-copy"' })}</div>`;
    const body = see.length ? text(see) : `<div class="sy-ll one"><span class="sy-lm ok">${lines.length ? `None of the ${n0(lines.length)} lines hold “${esc(q)}”` : o.file === 'errors' && !filtered ? `${esc(A.agentName(o.agent))} wrote no errors. Nothing failed in the last ${n0(o.lines)} lines.` : filtered ? 'Nothing matches these filters yet' : 'Nothing is written to this log yet'}</span></div>`;
    const pre = b.querySelector('.sy-log'), atEnd = !pre || pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40, top = pre?.scrollTop;
    b.innerHTML = `<div class="sy-log" tabindex="0" aria-label="Log lines">${head_}${body}</div>`;
    const np = b.querySelector('.sy-log'); np.scrollTop = atEnd ? np.scrollHeight : top;
    np.addEventListener('scroll', () => { if (held && np.scrollHeight - np.scrollTop - np.clientHeight < 40) { held = 0; load(); } }, { passive: true });
  };
  let request = 0, readCounts = 0;
  const load = async (force) => {
    const seq = ++request;
    const pre = el.querySelector('#lg-box .sy-log');
    const reading = pre && pre.scrollHeight - pre.scrollTop - pre.clientHeight >= 40;
    try {
      const d = await A.h('/logs', o.agent, { q: { file: o.file, lines: o.lines, level: o.level === 'ALL' ? '' : o.level, component: o.component === 'all' ? '' : o.component } });
      if (!r.alive() || seq !== request) return;
      const nl = byTime(whole(d.lines));
      if (!force && reading && o.live && lines.length && !lines.err) { const n = Math.max(0, nl.length - lines.length) || (nl[nl.length - 1] !== lines[lines.length - 1] ? 1 : 0); if (n) { held += n; paint(); } return; }
      lines = nl; held = 0;
      if (o.file === 'errors' && o.level === 'ALL' && o.component === 'all') { errs[o.agent] = failures(nl); side(); }
    } catch (e) { if (!r.alive() || seq !== request) return; lines = []; lines.err = e; }
    paint();
  };
  const counts = async () => {
    // one count everywhere: the errors in the same number of lines the picker shows
    const seq = ++readCounts;
    const res = await each(A.agents, a => A.h('/logs', a, { q: { file: 'errors', lines: o.lines } }));
    if (!r.alive() || seq !== readCounts) return;
    for (const [a, v] of Object.entries(res)) errs[a] = v ? failures(whole(v.lines)) : null;
    side(); title(); const sc = el.querySelector('[data-scope="lg-file"] [data-v="errors"]'); if (sc) { const c = sc.querySelector('.cnt'); if (!errs[o.agent]) c?.remove(); else if (c) c.textContent = errs[o.agent]; else sc.insertAdjacentHTML('beforeend', `<span class="cnt">${errs[o.agent]}</span>`); }
  };
  el.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('#lg-filters')) return filters();
    const f = t.closest('[data-scope="lg-file"] [data-v]'); if (f) { o.file = f.dataset.v; keep(); t.closest('.scopes').querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-selected', x === f)); lines = []; return load(true); }
    const ag = t.closest('[data-ag]'); if (ag) { o.agent = ag.dataset.ag; keep(); lines = []; draw(); return load(true); }
    if (t.closest('#lg-new')) { held = 0; return load(true).then(() => { const p = el.querySelector('#lg-box .sy-log'); if (p) p.scrollTop = p.scrollHeight; }); }
    if (t.closest('#lg-copy')) return copyLines(shown());
  });
  wireMenus(A, el, (n, b) => {
    const set = (k, v, l) => () => { o[k] = v; keep(); b.querySelector('span').textContent = l; load(true); };
    if (n === 'level') return LEVELS.map(([v, l]) => ({ label: l, on: v === o.level, run: set('level', v, l) }));
    if (n === 'part') return PARTS.map(([v, l]) => ({ label: l, on: v === o.component, run: set('component', v, l) }));
    if (n === 'agent') return A.agents.map(a => ({ label: A.agentName(a), on: a === o.agent, run: () => { o.agent = a; keep(); lines = []; draw(); load(true); } }));
    if (n === 'lines') return LINES.map(v => ({ label: `${n0(v)} lines`, on: v === o.lines, run: () => { set('lines', v, `${n0(v)} lines`)(); counts(); } }));
  });
  const copyLines = lines => copy(A, lines.join('\n'), `${n0(lines.length)} ${lines.length === 1 ? 'line' : 'lines'} copied`);
  draw(); await load(true); counts();
  timer = setInterval(() => { if (o.live && document.visibilityState === 'visible' && r.alive()) load(); }, 5000);
  return () => clearInterval(timer);
}

export function engineDown(A, e) {
  // only no answer at all, or a gateway that cannot reach the engine, says it is down; any other error is said as it is (23 Dec 2026)
  if (e.status && ![502, 503, 504].includes(e.status)) return failBox('log', e);
  return `<section class="card"><div class="empty"><span class="icbox" data-tone="cau">${icon('server')}</span><b>The engine is not running, so there are no logs to read</b><small>${esc(sentence(e.message || 'It did not answer'))} Start it again from the AI box, then come back.</small><a class="btn" href="${A.href('box', 'overview')}">Open the AI Box</a></div></section>`;
}
