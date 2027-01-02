// The data editor (board "data"): the table behind a dashboard on the left, one of its charts on the right, and the page itself.
// A dashboard is outputs/<slug>/index.html with its table in a .csv (or a list in a .json) and its charts in charts.json. Every change
// saves itself; a chart whose numbers come from the table follows it.
import { esc, plural } from '../fmt.js';
import { icon } from '../icons.js';
import { btn, seg } from '../ui.js';
import { listMenu, menu } from './chat-ui.js';
import { mid, ib, sel } from './code-ui.js';
import { toolbar, drop, tb } from './code-art-open.js';
import { grid, asNumber, value, order, colName, isTotal } from './code-table.js';
import { chartTypes, chartView, chartWin } from './code-chart.js';
import { stage, pageUrl } from './code-stage.js';
import { parseCsv, toCsv, chartPng, pickFiles, base64 } from './code-art-kit.js';

const V = '<i class="v"></i>', small = () => innerWidth <= 1100;

export async function dataView(E) {
  const { K, F, ctx } = E, A = ctx.A, base = `outputs/${E.o.slug}/`, see = { filter: '', sort: null, group: null };
  let sheets = [], charts = [], cur = 0, at = 0, view = '', page = null, stale = false, undo = [], redo = [], links = [], pointing = '', gone = false;
  const S = () => sheets[cur], C = () => charts[at], title = () => `${E.o.title} (${E.o.path})`, busy = () => A.toast('Code is writing. Wait until it is done.');

  F.body.innerHTML = '<div class="cn-sheet ca-sheet ca-lock"></div><div class="ca-charts" hidden tabindex="0"></div><div class="ca-pagev" hidden></div>';
  const [host, big, pageBox] = F.body.children, col = E.side({ ph: 'Change this chart', title: 'Ask Code', top: '<div class="ca-look ca-chs"></div>', wrap: t => (part && t.startsWith(part.head) ? partSays(title(), t) : view === 'page' || !C() ? `In ${title()}: ${t}` : `In ${title()}, the chart "${C().title || 'Chart ' + (at + 1)}" (number ${at + 1} in ${base}charts.json): ${t}`) }), look = col.querySelector('.ca-look');
  // a part of the page you pointed at: a few words of it stand in the box, Code gets the element itself
  let part = null; const partOf = m => { part = { ...m, head: `“${String(m.text || m.selector || 'This part').trim().replace(/\s+/g, ' ').slice(0, 48)}”: ` }; return part.head; };
  const partSays = (where, t) => `In ${where}, this element: \`${part.selector || ''}\`${part.text ? ` (text: "${String(part.text).slice(0, 80)}")` : ''}\n\`\`\`html\n${String(part.html || '').slice(0, 1500)}\n\`\`\`\n${t.slice(part.head.length)}`;
  const saved = () => { if (view === 'page') page?.reload(); else stale = true; }, chartsS = E.saver(base + 'charts.json', () => JSON.stringify(charts, null, 2), 400, saved);

  // ---------- the files ----------
  const textOf = s => { if (s.kind === 'csv') return toCsv(s.rows, s.sep); const [h, ...r] = s.rows, l = r.map(x => Object.fromEntries(h.map((k, i) => [k, asNumber(x[i]) ?? x[i]]))); return JSON.stringify(s.wrap ? { ...s.whole, [s.wrap]: l } : l, null, 2) + '\n'; };
  async function read(path) {
    const source = await K.source(path), text = source.content; if (/\.csv$/i.test(path)) { const rows = parseCsv(text); return rows.length ? { path, source, kind: 'csv', rows: level(rows), sep: rows.sep } : null; }
    const j = JSON.parse(text), l = Array.isArray(j) ? j : Object.values(j).find(v => Array.isArray(v) && v.length && typeof v[0] === 'object'); if (!Array.isArray(l) || !l.length || !l.every(x => x && typeof x === 'object' && !Array.isArray(x))) return null;
    const head = [...new Set(l.flatMap(x => Object.keys(x)))].filter(k => l.every(x => x[k] == null || typeof x[k] !== 'object')); return head.length ? { path, source, kind: 'json', rows: [head, ...l.map(x => head.map(k => String(x[k] ?? '')))], wrap: Array.isArray(j) ? null : Object.keys(j).find(k => j[k] === l), whole: j } : null;
  }
  const level = rows => { const w = Math.max(...rows.map(r => r.length)); return rows.map((r, i) => Array.from({ length: w }, (_, c) => r[c] ?? (i ? '' : 'Column ' + (c + 1)))); };
  async function load() {
    const files = (await K.files()).filter(p => p.startsWith(base) && /\.(csv|json)$/i.test(p) && !/(output|charts)\.json$/i.test(p)), got = (await Promise.all(files.map(p => read(p).catch(() => null)))).filter(Boolean), was = S()?.path;
    const { value: l, source } = await K.meta(base + 'charts.json', []);
    if (gone || G.typing || [...sheets.map(x => x.saver), chartsS].some(s => s.dirty)) return;
    sheets = got.map(s => { const old = sheets.find(x => x.path === s.path); s.saver = old?.saver || E.saver(s.path, () => textOf(sheets.find(x => x.path === s.path)), 700, saved); return s; }); for (const s of sheets) s.saver.known(textOf(s), s.source); cur = Math.max(0, sheets.findIndex(s => s.path === was));
    charts = (Array.isArray(l) ? l : []).filter(c => c && typeof c === 'object'); chartsS.known(JSON.stringify(charts, null, 2), source); at = Math.min(at, Math.max(0, charts.length - 1)); link();
  }
  // which charts take their numbers from the table: their labels and values stand in it, column for column
  function link() {
    links = charts.map(c => { for (const s of sheets) { const R = s.rows, B = R.slice(1).filter(r => !isTotal(r)), n = (c.labels || []).length; if (!n || B.length !== n) continue; const is = (j, l) => l.length === n && l.every((v, i) => { const x = value(B[i][j], R); return typeof v === 'number' || asNumber(v) != null && asNumber(x) != null ? asNumber(x) === asNumber(v) : String(x) === String(v); }), a = R[0].findIndex((_, j) => is(j, c.labels)); if (a < 0) continue; const v = (c.series || []).map(x => R[0].findIndex((_, j) => j !== a && is(j, x.values || []))); if (v.length && v.every(j => j >= 0)) return { path: s.path, a, v }; } return null; });
  }
  function follow() { let hit = false; charts.forEach((c, i) => { const l = links[i], s = l && sheets.find(x => x.path === l.path); if (!s) return; const R = s.rows, b = R.slice(1).filter(r => !isTotal(r)), labels = b.map(r => String(value(r[l.a], R))), series = c.series.map((x, j) => ({ ...x, values: b.map(r => asNumber(value(r[l.v[j]], R)) || 0) })); if (JSON.stringify([labels, series]) !== JSON.stringify([c.labels, c.series])) { charts[i] = { ...c, labels, series }; hit = true; } }); if (hit) chartsS.touch(); }

  // ---------- every change is one step back for undo; it holds the tables and the charts as they were ----------
  const snap = () => ({ i: cur, r: sheets.map(s => JSON.stringify(s.rows)), c: JSON.stringify(charts), l: JSON.stringify(links) });
  function change(fn, what = 'table') { if (E.running) return busy(); const was = snap(); fn(); undo.push(was); if (undo.length > 40) undo.shift(); redo = []; if (what === 'table') { S().saver.touch(); follow(); } else { chartsS.touch(); link(); } can(); side(); if (view === 'chart') bigs(); }
  const can = () => E.head({ can: { undo: undo.length > 0, redo: redo.length > 0 } });
  function back(a, b) { if (E.running) return busy(); const x = a.pop(); if (!x) return; b.push(snap()); x.r.forEach((t, i) => { if (JSON.stringify(sheets[i].rows) !== t) { sheets[i].rows = JSON.parse(t); sheets[i].saver.touch(); } }); if (JSON.stringify(charts) !== x.c) { charts = JSON.parse(x.c); chartsS.touch(); } links = JSON.parse(x.l); cur = x.i; paint(); }

  // ---------- the table ----------
  const G = grid(host, { rows: () => S().rows, see, locked: () => E.running, busy, change, ungroup: () => { see.group = null; table(); bar(); },
    row(b, r) { const R = S().rows; listMenu(b, [{ label: 'Add a Row Above', icon: 'up', run: () => addRow(r) }, { label: 'Add a Row Below', icon: 'down', run: () => addRow(r + 1) }, { label: 'Make a Copy', icon: 'copy', run: () => { change(() => R.splice(r + 1, 0, [...R[r]])); table(); } }, '-', { label: 'Delete', icon: 'trash', danger: true, run: () => delRow(r) }], { width: 208, label: 'Row ' + r }); },
    col(b, c) { colMenu(b, c); },
    cell(t, r, c) { const has = !!S().rows[r]; listMenu(t, [{ label: 'Edit', icon: 'pen', note: 'Enter', run: () => G.edit() }, { label: 'Empty It', icon: 'x', note: 'Del', disabled: !has, run: () => { change(() => { S().rows[r][c] = ''; }); table(); } }, '-', { label: 'Add a Row Above', icon: 'up', disabled: !has, run: () => addRow(r) }, { label: 'Add a Row Below', icon: 'down', disabled: !has, run: () => addRow(r + 1) }, { label: 'Delete the Row', icon: 'trash', danger: true, disabled: !has, run: () => delRow(r) }], { width: 220, label: 'Cell' }); } });
  const table = () => { if (S()) G.draw(); };
  function addRow(i) { const R = S().rows; change(() => R.splice(i, 0, R[0].map(() => ''))); if (i >= R.length - 1) { see.sort = null; see.filter = ''; } table(); bar(); G.pick(i, 0); G.focus(); }
  function delRow(r) { change(() => S().rows.splice(r, 1)); table(); A.toast('Row deleted', '', { label: 'Undo', run: () => back(undo, redo) }); }
  function colMenu(b, c) {
    const R = S().rows, by = dir => () => { see.sort = { c, dir }; table(); };
    listMenu(b, [{ head: `Column ${colName(c)}` }, { label: 'Rename', icon: 'pen', run: async () => { const v = String(await A.prompt({ title: 'Rename this column', label: 'Name', value: R[0][c] }) || '').trim(); if (v && v !== R[0][c]) { change(() => { S().rows[0][c] = v; }); table(); } } }, '-',
      { label: 'Small to Large', icon: 'up', on: see.sort?.c === c && see.sort.dir > 0, run: by(1) }, { label: 'Large to Small', icon: 'down', on: see.sort?.c === c && see.sort.dir < 0, run: by(-1) },
      ...(see.sort ? [{ label: 'Order of the File', icon: 'list', run: () => { see.sort = null; table(); } }, { label: 'Keep This Order', icon: 'save', sub: 'Changes the file', run: () => { const l = order(R, see.sort.c, see.sort.dir); change(() => { const S1 = S(), n = l.map(i => R[i]); S1.rows = [R[0], ...n]; }); see.sort = null; table(); } }] : []), '-',
      { label: 'Group by This', icon: 'layers', run: () => { see.group = c; table(); bar(); } }, { label: 'Add a Total', icon: 'chart', sub: 'In a new row under the table', run: () => { const n = R.length; change(() => R.push(R[0].map((_, j) => (j === c ? `=SUM(${colName(c)}2:${colName(c)}${n})` : j === 0 ? 'Total' : '')))); table(); G.pick(n, c); } },
      { label: 'Add a Column After', icon: 'right', run: () => addCol(c + 1) }, '-', { label: 'Delete', icon: 'trash', danger: true, disabled: R[0].length < 2, run: () => { change(() => { for (const r of S().rows) r.splice(c, 1); }); see.sort = see.group = null; table(); bar(); A.toast('Column deleted', '', { label: 'Undo', run: () => back(undo, redo) }); } }], { width: 240, label: 'Column ' + R[0][c] });
  }
  function addCol(i) { const R = S().rows; change(() => R.forEach((r, k) => r.splice(i, 0, k ? '' : 'Column ' + (R[0].length + 1)))); table(); G.pick(1, i); G.focus(); }
  async function replace() {
    const [f] = await pickFiles('.csv,.xlsx,.xls,text/csv'); if (!f) return; const sheet = S(), path = sheet?.path || base + 'data.csv'; if (!await flush() || gone || sheet !== S()) return;
    const had = links.map(l => (l?.path === path && S()?.path === path ? { a: S().rows[0][l.a], v: l.v.map(x => S().rows[0][x]) } : null));
    if (!await A.act(null, async () => K.api('/output/data', { projectId: K.pid, slug: E.o.slug, path, expected: await (sheet?.saver || K.edit(path, { revision: null })).expected(), name: f.name, data: await base64(f) })) || gone) return;
    see.sort = see.group = null; see.filter = ''; await load(); undo = []; redo = [];
    // charts of this table go on with the columns of the same names. One whose column is gone keeps its numbers, and that is said
    const head = (sheets.find(x => x.path === path)?.rows[0] || []).map(x => String(x).trim().toLowerCase()), col1 = n => head.indexOf(String(n).trim().toLowerCase()); let lost = 0;
    had.forEach((h, i) => { if (!h || !charts[i]) return; const l = { path, a: col1(h.a), v: h.v.map(col1) }; if (l.a < 0 || l.v.some(x => x < 0)) lost++; else links[i] = l; }); follow();
    const chat = ctx.chat && !E.running, say = t => E.say(`In ${title()}, the numbers in ${path} were replaced. ${t}`);
    if (lost) A.toast(`The numbers are now those of ${f.name}. ${lost === 1 ? '1 chart still shows' : lost + ' charts still show'} the old ones, because a column has another name now.`, '', chat ? { label: 'Ask Code to Fix It', run: () => say('Make the charts and the texts of the page follow them.') } : undefined);
    else A.toast(`The numbers are now those of ${f.name}`, '', chat && had.some(Boolean) ? { label: 'Check the Texts Too', run: () => say('Check every text and chart note against them and correct what is not true any more. Keep how it looks.') } : undefined);
    saved(); E.count(); if (view === 'page' || view === 'chart') paint(); else show(view);
  }

  // ---------- the charts ----------
  function side() {
    const c = C(); col.classList.toggle('ca-nochart', !c); const t = col.querySelector('.cn-sh b'); t.textContent = c ? c.title || 'Chart ' + (at + 1) : 'Ask Code'; let m = col.querySelector('.cn-sh [data-s]'); if (c && !m) t.insertAdjacentHTML('afterend', ib('more', 'More', '', 'data-s="more" aria-haspopup="menu" aria-expanded="false"')); else if (!c) m?.remove();
    const h = !c ? `<section class="cn-insp"><h4>No charts yet</h4><p class="cn-p1">${sheets.length ? 'Ask Code for a chart of these numbers and it shows here' : 'Ask Code for a table and a chart and they show here'}</p><div class="cn-row0">${btn('Ask for a Chart', { attrs: 'data-s="ask"' })}</div></section>` : `<section class="cn-insp">${chartView(c)}${c.note ? `<p class="cn-p1">${esc(c.note)}</p>` : ''}</section><section class="cn-insp"><h4>Kind of chart</h4>${chartTypes(c.type)}</section><section class="cn-insp"><h4>Shows</h4>${sel('chart', c.title || 'Chart ' + (at + 1))}</section>`;
    if (look.h !== h) look.innerHTML = look.h = h;
  }
  const edit1 = i => { const c = charts[i]; if (!c) return; at = i; side(); if (E.running) return busy(); chartWin(A, c, { title: true, save: n => { change(() => { charts[i] = n; }, 'charts'); paint(); } }); };
  const chartMenu = b => { const i = at, c = C(); listMenu(b, [{ label: 'Change the Numbers', icon: 'pen', run: () => edit1(i) }, { label: 'Download as a Picture', icon: 'download', note: '.png', run: () => chartPng(c, K.ds()) || A.toast('This chart has no numbers yet', 'neg') }, ...(links[i] ? [{ label: 'Its Table', icon: 'list', sub: links[i].path.split('/').pop(), run: () => { cur = sheets.findIndex(s => s.path === links[i].path); see.sort = see.group = null; see.filter = ''; show(small() ? 'table' : 'both'); } }] : []), { label: 'See It on the Page', icon: 'globe', run: () => show('page') }], { width: 240, alignLeft: false, label: 'Chart' }); };
  const kind = v => { if (C().type !== v) { change(() => { charts[at] = { ...C(), type: v }; }, 'charts'); paint(); } };
  col.addEventListener('click', e => {
    const s = e.target.closest('[data-s]'), k = e.target.closest('[data-seg="type"] [data-v]'), l = e.target.closest('[data-sel="chart"]');
    if (k) return kind(k.dataset.v); if (l) return listMenu(l, charts.map((c, i) => ({ label: c.title || 'Chart ' + (i + 1), icon: 'chart', on: i === at, run: () => { at = i; side(); if (view === 'chart') bigs(); } })), { label: 'Which chart' });
    if (s?.dataset.s === 'more') return chartMenu(s); if (s?.dataset.s === 'ask') E.write('Make a chart of ');
  });
  function bigs() { big.innerHTML = charts.length ? charts.map((c, i) => `<article class="ca-chart${i === at ? ' on' : ''}" data-i="${i}" tabindex="0" role="button" aria-label="${esc(c.title || 'Chart ' + (i + 1))}"><header><h3>${esc(c.title || 'Chart ' + (i + 1))}</h3>${ib('pen', 'Change the numbers', '', 'data-edit')}</header>${chartView(c, true)}${c.note ? `<p class="cn-dim">${esc(c.note)}</p>` : ''}</article>`).join('') : mid('chart', 'No charts yet', 'Ask Code for a chart of these numbers and it shows here', btn('Ask for a Chart', { attrs: 'data-ask' })); }
  big.addEventListener('click', e => { if (e.target.closest('[data-ask]')) return E.write('Make a chart of '); const c = e.target.closest('[data-i]'); if (!c) return; at = +c.dataset.i; big.querySelectorAll('[data-i]').forEach(x => x.classList.toggle('on', x === c)); side(); if (e.target.closest('[data-edit]')) edit1(at); });
  big.addEventListener('dblclick', e => { const c = e.target.closest('[data-i]'); if (c) edit1(+c.dataset.i); }); big.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.i) edit1(+e.target.dataset.i); });

  // ---------- the page itself; a chart on it opens its numbers ----------
  function open() {
    if (page) { if (stale) { stale = false; page.reload(); } return; } stale = false;
    page = stage(E, pageBox, { live: () => bar(), first: () => (pointing ? [{ cba: pointing === 'chart' ? 'chart-pick' : 'pick', on: true }] : []), on(m) {
      if (m.cba === 'zoomed' || m.cba === 'frames') return bar(); if (m.cba === 'chart-pick') { if (!m.count) { pointing = ''; bar(); if (charts.length) listMenu(F.tools.querySelector('[data-k="charts"]'), charts.map((c, i) => ({ label: c.title || 'Chart ' + (i + 1), icon: 'chart', run: () => edit1(i) })), { label: 'Charts' }); else A.toast('This page has no charts of its own'); } else A.toast('Press a chart to change it. Esc stops.'); return; }
      if (m.cba === 'chart-picked') { pointing = ''; bar(); return edit1(+m.i); } if (m.cba === 'pick-cancel') { pointing = ''; return bar(); } if (m.cba === 'tool' && m.name === 'h') return press('hand');
      if (m.cba === 'picked') { pointing = ''; bar(); E.write(partOf(m)); }
    } });
  }
  let hand = false;

  function show(v) { view = v; const t = v === 'table' || v === 'both'; host.hidden = !t; big.hidden = v !== 'chart'; pageBox.hidden = v !== 'page'; if (small()) E.showSide(false); else E.showSide(v !== 'table'); paint(); }
  function paint() {
    if (gone) return; if (view === 'page') open(); if (view === 'chart') bigs(); side(); can(); bar();
    if (view === 'table' || view === 'both') { if (S()) G.draw(); else { host.innerHTML = mid('list', 'No table yet', 'This page keeps its numbers inside itself. Ask Code to put them in a table, or bring a file.', btn('Ask for a Table', { attrs: 'data-t="ask"' }) + btn('Bring a File', { kind: 'ghost', attrs: 'data-t="file"' })); } }
  }
  host.addEventListener('click', e => { const t = e.target.closest('[data-t]')?.dataset.t; if (t === 'ask') { ctx.chat ? E.say(`In ${title()}: keep the numbers of this page in ${base}data.csv, with the names of the columns in the first line, and let the page draw from it. Keep how it looks.`) : A.toast('Open a chat of this project first, then ask there', 'neg'); } if (t === 'file') replace(); });
  function bar() {
    if (gone) return; const no = E.running || !S(), t = view === 'table' || view === 'both', s = S(), g = see.group != null, name = p => p.split('/').pop().replace(/\.\w+$/, '');
    const views = seg('view', [['table', 'Table'], ['chart', 'Chart'], ...(small() ? [] : [['both', 'Both']]), ['page', 'Page']], view, 'What to show');
    toolbar(E, `${views}${V}${t ? `${sheets.length > 1 ? drop('sheet', esc(name(s.path)), { icon: 'list', title: 'Which table' }) : ''}${btn('Row', { kind: 'ghost', icon: 'plus', attrs: 'data-k="row"' + (no || g ? ' disabled' : '') })}${btn('Column', { kind: 'ghost', icon: 'plus', attrs: 'data-k="col"' + (no || g ? ' disabled' : '') })}${drop('filter', see.filter ? `Filter: ${esc(see.filter)}` : 'Filter', { icon: 'filter', disabled: !s, cls: see.filter ? 'ca-set' : '' })}${drop('group', g ? `Group by ${esc(s.rows[0][see.group])}` : 'Group by', { disabled: !s, cls: g ? 'ca-set' : '' })}<span class="grow"></span>${btn('Replace With a File', { kind: 'ghost', attrs: 'data-k="file"' + (E.running ? ' disabled' : '') })}`
      : view === 'page' ? `${btn('Change a Chart', { kind: 'ghost', icon: 'chart', cls: pointing === 'chart' ? 'cn-on' : '', attrs: `data-k="charts" aria-pressed="${pointing === 'chart'}"` + (page?.live && !E.running ? '' : ' disabled') })}${tb('pick', 'Point at something to change it', 'pick', pointing === 'pick', !page?.live)}${page?.live && page.zoom !== 1 ? tb('expand', 'Move the page by hand', 'hand', hand) : ''}<span class="grow"></span>${tb('external', 'Open it in the browser', 'out', undefined, !ctx.pc?.here)}${drop('zoom', Math.round((page?.zoom || 1) * 100) + '%', { disabled: !page?.live, title: 'Zoom' })}` : `${btn('Change the Numbers', { kind: 'ghost', icon: 'pen', attrs: 'data-k="nums"' + (C() && !E.running ? '' : ' disabled') })}<span class="grow"></span>${btn('Replace With a File', { kind: 'ghost', attrs: 'data-k="file"' + (E.running ? ' disabled' : '') })}`}${E.sideB(charts.length ? 'The chart and Ask Code' : 'Ask Code', charts.length ? 'chart' : 'chat')}`, press);
  }
  F.tools.addEventListener('click', e => { const b = e.target.closest('[data-seg="view"] [data-v]'); if (b && b.dataset.v !== view) show(b.dataset.v); });
  function press(k, b) {
    if (k === 'row') { see.filter = ''; see.sort = null; return addRow(S().rows.length); } if (k === 'col') return addCol(S().rows[0].length); if (k === 'file') return replace(); if (k === 'nums') return edit1(at);
    if (k === 'sheet') return listMenu(b, sheets.map((s, i) => ({ label: s.path.split('/').pop(), sub: plural(s.rows.length - 1, 'row'), icon: 'list', on: i === cur, run: () => { cur = i; see.sort = see.group = null; see.filter = ''; paint(); } })), { label: 'Tables' });
    if (k === 'filter') return menu(b, `<div class="ca-szr ca-filt"><input class="input" placeholder="Words in a row" aria-label="Show only the rows with these words" value="${esc(see.filter)}">${btn('Clear', { kind: 'ghost', attrs: 'data-x' })}</div>`, (el, close) => { const i = el.querySelector('input'); setTimeout(() => { i.focus(); i.select(); }); i.oninput = () => { see.filter = i.value; see.group = null; G.draw(); }; i.onkeydown = e => { if (e.key === 'Enter') close(); }; el.querySelector('[data-x]').onclick = () => { see.filter = ''; G.draw(); close(); }; el.addEventListener('focusout', () => setTimeout(() => { if (!el.isConnected) bar(); }, 60)); i.addEventListener('change', bar); }, { width: 288, label: 'Filter' });
    if (k === 'group') return listMenu(b, [{ label: 'Every Row', icon: 'list', on: see.group == null, run: () => { see.group = null; table(); bar(); } }, '-', ...S().rows[0].map((h, c) => ({ label: h || colName(c), icon: 'layers', on: c === see.group, run: () => { see.group = c; see.filter = ''; table(); bar(); } }))], { label: 'Group by' });
    if (k === 'charts') { pointing = pointing === 'chart' ? '' : 'chart'; page.post({ cba: 'chart-pick', on: pointing === 'chart' }); return bar(); } if (k === 'pick') { pointing = pointing === 'pick' ? '' : 'pick'; page.post({ cba: 'pick', on: pointing === 'pick' }); if (pointing) A.toast('Press a part of the page. Esc stops.'); return bar(); }
    if (k === 'hand') { hand = !hand; page.post({ cba: 'hand', on: hand }); return bar(); } if (k === 'out') return page ? page.outside() : 0; if (k === 'zoom') return page.zoomMenu(b);
  }
  const flush = async () => { let ok = true; for (const s of [...sheets.map(x => x.saver), chartsS]) if (await s.flush() === false) ok = false; return ok; };
  const wide = () => { const s = small(); if (s && view === 'both') show('table'); else bar(); }; addEventListener('resize', wide);

  await load(); if (gone) return; show(sheets.length ? (small() || !charts.length ? 'table' : 'both') : charts.length ? 'chart' : 'page'); if (sheets.length) G.focus();
  return {
    flush, undo: () => back(undo, redo), redo: () => back(redo, undo), busy(on) { side(); bar(); if (page) page.post({ cba: 'busy', on }); },
    async reread() { if (G.typing || [...sheets.map(s => s.saver), chartsS].some(s => s.dirty)) return; const was = JSON.stringify([sheets.map(s => textOf(s)), charts]); await load(); if (gone) return; const now = JSON.stringify([sheets.map(s => textOf(s)), charts]); if (now !== was) { undo = []; redo = []; } if (now !== was || !E.running) { if (view === 'page') page?.reload(); else stale = true; } if (now !== was) paint(); },
    restyle: side, frames: () => page?.frames || [], more: () => (ctx.pc?.here ? [{ label: 'Open in the Browser', icon: 'external', run: () => window.open(pageUrl(K, E.o.path), '_blank', 'noopener') }] : []),
    leave() { gone = true; removeEventListener('resize', wide); page?.leave(); },
  };
}
