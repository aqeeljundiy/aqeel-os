// The same marks on a sentence, an app row and a box. pictures.js registers the full app catalogue.
import { esc } from '../fmt.js';
import { icon } from '../icons.js';
import { brandLogo } from '../cues.js';
import '../pictures.js';

export const logo = (app, size = 28, name = '') => brandLogo([name || (app === 'google' ? 'Google Sheets' : ''), app], size, 'bolt');
export function mark(A, pic, size = 28) {
  if (pic?.app) return logo(pic.app, size, pic.name);
  if (pic?.agent) return A.av(pic.agent, size);
  const ic = icon(pic?.icon) || icon(pic?.icon === 'hand' ? 'check' : 'bolt');
  return size < 28 ? ic : `<span class="icbox">${ic}</span>`;
}
export const tone = t => t === 'bad' || t === 'neg' ? 'neg' : t === 'wait' || t === 'cau' ? 'cau' : t === 'ok' ? 'pos' : '';
export const badge = (text, t) => `<span class="fl-badge ${tone(t)}">${esc(text)}</span>`;

// What a line or a box says about its change. A long setting stands below it, there only the words that are different
export const changeText = c => c.diff?.length && / was /.test(c.text) ? 'Changed ' + [...new Set(c.diff.map(d => d.label.toLowerCase()))].join(', ') : { added: 'New', moved: 'Moved' }[c.kind] || c.text.split(' in “')[0];
const short = s => s.length > 80 ? s.slice(0, 78).trimEnd() + '…' : s;

export function picture(A, v) {
  const { rows, edges } = v.picture, side = new Set(edges.filter(e => e.kind === 'side').map(e => e.from));
  const rowOf = new Map(rows.flatMap((r, i) => r.map(b => [b.id, i])));
  const jumps = edges.some(e => rowOf.get(e.to) > rowOf.get(e.from) + 1);
  function box(b) {
    const ids = [b.id, ...(b.holds || [])], at = ids.map(id => v.at?.[id]).filter(Boolean);
    const apps = (v.needs || []).filter(x => b.pic.some(p => p.app === x.app)), issues = apps.filter(x => x.state !== 'connected');
    const risks = (v.risks || []).filter(x => ids.includes(x.at)), unseen = risks.some(x => x.kind === 'unseen'), gap = v.gaps?.find(g => ids.includes(g.at)), fix = ids.map(id => v.fixes?.[id]).find(Boolean);
    const change = v.changes?.find(c => ids.includes(c.at)), result = at.find(x => x.text);
    const bad = fix || at.some(x => tone(x.tone) === 'neg') || issues.some(x => x.tone === 'neg');
    const look = bad ? 'bad' : issues.length || gap ? 'need' : change ? 'changed' : at.length && at.every(x => x.off) ? 'dim' : b.quiet ? 'quiet' : '';
    const status = (issues.length ? issues : !v.flow.version && !result ? apps.length > 1 ? [{ name: '', label: apps.length === 2 ? 'Both connected' : 'All connected', tone: 'ok' }] : apps : []).map(x => badge((apps.length > 1 && x.name ? x.name.replace(/^Google /, '') + ' ' : '') + (apps.length > 1 && x.name ? x.label.toLowerCase() : x.label), x.tone));
    // beside an If stands the box that says who answers otherwise
    for (const x of risks) if (!['rest', 'order'].includes(x.kind)) status.push(badge(x.label, 'cau')); else if (b.verb !== 'If') status.push(`<span>${esc(x.label.startsWith(b.verb + ', ') ? x.label.slice(b.verb.length + 2).replace(/^./, c => c.toUpperCase()) : x.label)}</span>`);
    if (change && look === 'changed') status.push(`<span class="fl-change">${esc(changeText(change))}</span>`,
      ...(change.diff || []).slice(0, 2).map(d => `<span class="fl-diff">${d.was ? `<del><span class="sr">Was </span>${esc(short(d.was))}</del>` : ''}${d.now ? `<ins><span class="sr">Now </span>${esc(short(d.now))}</ins>` : ''}</span>`));
    if (gap) status.push(badge('Fill in', 'cau'));
    if (fix && !issues.length) status.push(badge(fix.title, 'neg'));
    if (result) status.push(`<span class="${tone(result.tone)}">${esc(result.text)}</span>`);
    return `<button type="button" class="fl-box ${look}" data-box="${esc(b.id)}" title="Show in Sentences">
      <span class="fl-verb">${b.pic.map(p => mark(A, p, 20)).join('')}<span>${esc(unseen && b.verb === 'After your yes' ? 'Send' : b.verb)}</span></span><b>${esc(b.text)}</b>
      ${status.length ? `<span class="fl-result num">${status.join('')}</span>` : ''}</button>`;
  }
  return `<div class="fl-map${jumps ? ' fl-jumps' : ''}" role="group" aria-label="Flow diagram. Choose a step to see its sentence."><svg aria-hidden="true"></svg>${rows.map(r =>
    `<div class="fl-band${r.length <= 2 && (r.length === 1 || r.some(b => side.has(b.id))) ? ' fl-side' : ''}">${r.map(box).join('')}</div>`).join('')}</div>`;
}

// Measure the actual rows, including wrapped titles, font changes and panel resizes. Draw all strokes
// in one opacity group. Shared stems have one centre and keep the same colour through every join.
export function drawEdges(map, edges) {
  const svg = map.querySelector('svg'), nodes = [...map.querySelectorAll('[data-box]')];
  function draw() {
    const R = map.getBoundingClientRect(); if (!R.width) return;
    const boxes = new Map(nodes.map(node => {
      const b = node.getBoundingClientRect(), row = node.parentElement;
      return [node.dataset.box, { row, l: b.left - R.left, r: b.right - R.left, t: b.top - R.top, b: b.bottom - R.top,
        x: b.left - R.left + b.width / 2, y: b.top - R.top + b.height / 2 }];
    }));
    let paths = '', labels = '';
    function label(x, y, text) {
      if (text) labels += `<span class="fl-edge" style="left:${x}px;top:${y}px">${esc(text)}</span>`;
    }
    for (const e of edges) {
      const a = boxes.get(e.from), z = boxes.get(e.to); if (!a || !z) continue;
      if (e.kind === 'side') {
        const x = z.l - 4;
        paths += `M${a.r} ${a.y}H${x}m-4 -4l4 4 -4 4`;
        label((a.r + x) / 2, a.y, e.label); continue;
      }
      const end = z.t - 4, m = a.row.getBoundingClientRect().bottom - R.top + 20;
      const d = z.x - a.x, q = Math.min(7, Math.abs(d) / 2), g = Math.sign(d);
      paths += `M${a.x} ${a.b}`;
      if (a.row.nextElementSibling !== z.row) {
        // A branch rejoining after several rows runs in the outside margin.
        const right = R.width - 9;
        paths += `V${m}H${right}V${end - 16}H${z.x}`;
      } else if (d) {
        paths += `V${m - q}Q${a.x} ${m} ${a.x + g*q} ${m}H${z.x - g*q}Q${z.x} ${m} ${z.x} ${m + q}`;
      }
      paths += `V${end}m-4 -4l4 4 4 -4`;
      label(a.x, m, e.label);
    }
    svg.setAttribute('viewBox', `0 0 ${R.width} ${R.height}`);
    svg.innerHTML = `<path d="${paths}"/>`;
    map.querySelectorAll('.fl-edge').forEach(x => x.remove());
    map.insertAdjacentHTML('beforeend', labels);
  }
  const watch = new ResizeObserver(draw); watch.observe(map); nodes.forEach(n => watch.observe(n));
  draw(); return () => watch.disconnect();
}
