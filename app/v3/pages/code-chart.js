// The numbers of a chart in a small window: its kind, its table (typed, or pasted from a spreadsheet) and its colours.
// Used by the slides and by the data editor. A chart is { title, type: bar | line | pie, labels, series: [{ name, values }], colors }.
import { btn, seg } from '../ui.js';
import { esc } from '../fmt.js';
import { win, field, inp } from './code-ui.js';

export const CHART_COLORS = ['#0158cb', '#2f7bff', '#646875', '#0b0c10'];
export const chartTypes = on => seg('type', [['bar', 'Bars'], ['line', 'Line'], ['pie', 'Pie']], on || 'bar', 'Kind of chart');
export const num = v => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
export const chartText = c => ['Label', ...(c.series || []).map(x => x.name || 'Values')].join('\t') + '\n' + (c.labels || []).map((l, i) => [l, ...(c.series || []).map(x => x.values?.[i] ?? '')].join('\t')).join('\n');
export function chartFrom(text) { const rows = text.trim().split(/\r?\n/).map(r => r.split(r.includes('\t') ? /\t/ : /[,;]/).map(x => x.trim())), [head, ...body] = rows; return head?.length > 1 && body.length ? { labels: body.map(r => r[0]), series: head.slice(1).map((n, j) => ({ name: n, values: body.map(r => num(r[j + 1])) })) } : null; }

// a small picture of a chart in the colours of the app (board "data"): bars with their numbers, a line, a ring. big: with more of the labels
const short = v => (Number.isInteger(v) ? v : Math.round(v * 100) / 100).toLocaleString('en-US');
export function chartView(c, big) {
  const L = c.labels || [], S = (c.series || []).filter(s => s.values?.length); if (!L.length || !S.length) return '<p class="cn-nop">This chart has no numbers yet</p>'; const max = Math.max(...S.flatMap(s => s.values.map(v => Math.abs(+v || 0))), 0) || 1, many = S.length > 1, at = Math.max(...(S[0].values.map(v => +v || 0)));
  const tone = j => c.colors?.[j] || `var(${['--s1', '--s2', '--ink3', '--ink'][j % 4]})`, n = big ? 60 : 10, legend = l => `<ul class="ca-leg">${l.map(([name, j, v]) => `<li><i style="background:${esc(tone(j))}"></i><span>${esc(name)}</span>${v == null ? '' : `<b class="num">${v}</b>`}</li>`).join('')}</ul>`;
  if (c.type === 'pie') {
    const v = S[0].values.map(x => Math.max(0, +x || 0)), sum = v.reduce((a, b) => a + b, 0) || 1; let from = 0; const shade = i => (c.colors?.[i] || ['var(--s1)', 'var(--s2)', 'var(--ink3)', 'var(--ring2)', 'var(--ink)', 'var(--cau)', 'var(--pos)'][i % 7]);
    return `<div class="ca-pie${big ? ' big' : ''}"><svg viewBox="0 0 42 42" role="img" aria-label="${esc(c.title || 'Chart')}">${v.map((x, i) => { const p = x / sum * 100, h = `<circle cx="21" cy="21" r="15.9155" fill="none" style="stroke:${esc(shade(i))}" stroke-width="8" stroke-dasharray="${Math.max(0, p - .8)} ${100 - Math.max(0, p - .8)}" stroke-dashoffset="${25 - from}"/>`; from += p; return h; }).join('')}</svg><ul class="ca-leg">${L.slice(0, n).map((l, i) => `<li><i style="background:${esc(shade(i))}"></i><span>${esc(l)}</span><b class="num">${short(v[i] || 0)}</b><small class="num">${Math.round((v[i] || 0) / sum * 100)}%</small></li>`).join('')}</ul></div>`;
  }
  if (c.type === 'line') {
    const low = Math.min(0, ...S.flatMap(s => s.values.map(v => +v || 0))), w = Math.max(1, L.length - 1), y = v => 96 - ((+v || 0) - low) / ((max - low) || 1) * 92, some = L.length <= (big ? 12 : 6) ? L : [L[0], L[Math.floor(w / 2)], L[w]];
    return `<div class="ca-line${big ? ' big' : ''}"><div class="ca-axis num"><span>${short(max)}</span><span>${short(low)}</span></div><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="${esc(c.title || 'Chart')}"><path d="M0 4H100M0 50H100M0 96H100" style="stroke:var(--line)" vector-effect="non-scaling-stroke"/>${S.map((s, j) => `<polyline points="${s.values.map((v, i) => `${i / w * 100},${y(v)}`).join(' ')}" fill="none" style="stroke:${esc(tone(j))}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`).join('')}</svg><div class="ca-xs">${some.map(l => `<span>${esc(l)}</span>`).join('')}</div></div>${many ? legend(S.map((s, j) => [s.name || 'Values', j])) : ''}`;
  }
  return `<div class="cn-hbs cn-hs${big ? ' ca-bigb' : ''}">${L.slice(0, n).map((l, i) => (many ? `<div class="cn-hb ca-many"><span title="${esc(l)}">${esc(l)}</span><div>${S.map((s, j) => `<i style="width:${Math.max(1, Math.abs(+s.values[i] || 0) / max * 100)}%;background:${esc(tone(j))}" title="${esc(s.name)} ${esc(s.values[i])}"></i>`).join('')}</div><b class="num">${S.map(s => short(+s.values[i] || 0)).join('<br>')}</b></div>` : `<div class="cn-hb"><span title="${esc(l)}">${esc(l)}</span><i class="${(+S[0].values[i] || 0) === at ? 'k' : ''}" style="width:${Math.max(1, Math.abs(+S[0].values[i] || 0) / max * 100)}%${c.colors?.[0] ? `;background:${esc(c.colors[0])}` : ''}"></i><b class="num">${short(+S[0].values[i] || 0)}</b></div>`)).join('')}</div>${L.length > n ? `<p class="cn-dim ca-tmsg0">${L.length - n} more in the chart</p>` : ''}${many ? legend(S.map((s, j) => [s.name || 'Values', j])) : ''}`;
}

// save(chart) keeps it; it may answer a promise
export function chartWin(A, c, { title = false, save }) {
  let type = c.type || 'bar', colors = [0, 1, 2, 3].map(i => c.colors?.[i] || CHART_COLORS[i]);
  win({
    title: 'Numbers of the chart', width: 560, acts: btn('Cancel', { kind: 'ghost', attrs: 'data-no' }) + btn('Save', { kind: 'dark', attrs: 'data-ok' }),
    body: `<div class="cn-col">${title ? field('Title', inp('title', { value: c.title || '', max: 90 })) : ''}${field('Kind of chart', chartTypes(type)).replace('<label', '<div').replace('</label>', '</div>')}${field('Table', `<textarea class="input ca-table" name="table" rows="8" spellcheck="false">${esc(chartText(c))}</textarea>`, 'One line for each label, with a tab or a comma between the columns. The first line names the numbers. You can paste it from a spreadsheet.')}<div class="field"><span>Colours</span><div class="cn-sw ca-pickc">${colors.map((x, i) => `<label style="background:${x}"><input type="color" value="${x}" data-c="${i}" aria-label="Colour ${i + 1}"></label>`).join('')}</div></div></div>`,
    wire(box, end, v) {
      box.addEventListener('click', e => { const b = e.target.closest('[data-seg="type"] [data-v]'); if (b) { type = b.dataset.v; box.querySelectorAll('[data-seg="type"] [data-v]').forEach(x => x.setAttribute('aria-selected', x === b)); } });
      box.addEventListener('input', e => { const i = e.target.dataset.c; if (i != null) { colors[i] = e.target.value; e.target.parentElement.style.background = e.target.value; } });
      // a tab in the table is a tab, not the way out
      box.querySelector('textarea').addEventListener('keydown', e => { if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertText', false, '\t'); } });
      box.querySelector('[data-ok]').onclick = async e => { const t = chartFrom(v('table')); if (!t) return A.toast('Add a first line with names and at least one line of numbers', 'neg'); if (await A.act(e.currentTarget, async () => (await save({ ...c, ...(title ? { title: v('title').trim() || c.title } : {}), type, colors, ...t })) !== false)) end(); };
    },
  });
}
