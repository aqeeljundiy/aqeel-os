// The chat owns the conversation. A flow tool can return a sketch, or the sketch itself.
import { esc, alone } from '../fmt.js';
import { icon } from '../icons.js';
import { putRight } from './flow-host.js';

const sketch = r => r?.sketch || r || {};
export function flowCard(toolResult, A) {
  const f = sketch(toolResult); if (!f.flow) return '';
  A.css('../flow');
  const apps = f.needs || [], n = apps.filter(x => x.state !== 'connected').length, s = f.state;
  const one = n === 1 && apps.find(x => x.state !== 'connected');
  const label = one?.name && one.label ? `${one.name}: ${one.label.toLowerCase()}` : n ? `${n < apps.length ? `${n} of ${apps.length}` : n} apps need you` : s?.title || ({ draft: 'Not on yet', live: 'On', on: 'On', changed: 'On, changes not saved yet', off: 'Off', tried: 'Tested, not on yet', waiting: 'Waiting for your answer', broken: 'Stopped, needs a fix', fell: 'On, one run needs you' })[s] || s || '';
  const tone = apps.some(x => x.tone === 'neg') || s?.tone === 'bad' || s === 'broken' || s === 'fell' ? 'neg' : n || s === 'waiting' ? 'cau' : label === 'On' ? 'pos' : '';
  // one app that is signed out is put right from here; more than one, or a question, is in the flow itself
  const mend = one && ['connect', 'signin'].includes(one.button?.act) ? `<button type="button" class="btn fl-mend" data-fl-mend="${esc(one.app)}" data-act="${esc(one.button.act)}">${esc(one.button.label)}</button>` : '';
  return `<button type="button" class="fl-card" data-flow="${esc(f.flow)}"><span class="icbox">${icon('bolt')}</span><span>${esc(f.name || 'Flow')}<small class="${tone}">${esc(label)}</small></span>${icon('right')}</button>${mend}`;
}

export function flowAsk(toolResult, A) {
  const f = sketch(toolResult); if (!f.ask?.length || f.may?.edit === false) return '';
  A.css('../flow');
  return f.ask.map(q => {
    const opts = (q.options || []).map(o => {
      const label = esc(o.label ?? o.value ?? o);
      return `<button type="button" class="btn" data-fl-say="${label}">${label}</button>`;
    }).join('');
    return `<div class="cx-ask fl-q" role="group" aria-label="${esc(q.question)}"><p class="cx-ask-t">${esc(q.question)}</p>
      ${q.note || !opts ? `<p class="cx-ask-s">${esc(alone(q.note || 'Type your answer in the chat'))}</p>` : ''}
      ${opts ? `<div class="cx-ask-a">${opts}</div>` : ''}</div>`;
  }).join('');
}

// One listener survives new messages and repaints. The parent can pass open(id) or listen for flow-open.
const wired = new WeakMap();
export function wire(el, A, { say, open }) {
  wired.get(el)?.();
  async function click(e) {
    const b = e.target.closest('.fl-card[data-flow],.fl-q [data-fl-say],[data-fl-mend]'); if (!b || !el.contains(b)) return;
    if (b.dataset.flMend) return putRight(A, b.dataset.flMend, b.dataset.act, b.previousElementSibling?.dataset.flow);
    if (b.dataset.flow) {
      if (open) open(b.dataset.flow);
      else b.dispatchEvent(new CustomEvent('flow-open', { bubbles: true, detail: { flow: b.dataset.flow } }));
      return;
    }
    const group = b.closest('.fl-q'), buttons = group.querySelectorAll('button');
    if (b.disabled) return;
    buttons.forEach(x => x.disabled = true);
    try {
      if (await say(b.dataset.flSay) !== false) { b.setAttribute('aria-pressed', 'true'); return; }
    } catch (err) { A.toast(err.message || 'Could not add your answer', 'neg'); }
    buttons.forEach(x => x.disabled = false);
  }
  el.addEventListener('click', click);
  const leave = () => el.removeEventListener('click', click);
  wired.set(el, leave); return leave;
}
