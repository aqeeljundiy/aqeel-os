// Small helpers the pages share: money in dollars (the engine prices runs in US dollars), asking every agent at once,
// the search box and buttons in the header bar, and chips (scopes) that pick what a list shows.
import { icon } from '../icons.js';
import { esc, ok, words, idr } from '../fmt.js';

const dollars = v => (!ok(v) ? '—' : v === 0 ? '$0' : v < 0.01 ? '< $0.01' : v < 100 ? '$' + v.toFixed(2) : '$' + Math.round(v).toLocaleString('en-US'));
// costs are priced in dollars; a person who picked Rupiah (account menu, Preferences) sees them at today's rate (/ui/fx)
export const usd = v => {
  const q = globalThis.AQ, r = q && q.currency === 'IDR' && q.fx && q.fx.IDR;
  if (!r || !ok(v)) return dollars(v);
  const x = v * r; return x === 0 ? 'Rp 0' : x < 1 ? '< Rp 1' : idr(x);
};
// "Six agents" at the start of a sentence, figures from 13 up
export const Count = (n, one, many) => `${words(n)} ${n === 1 ? one : many || one + 's'}`;
// ask every agent the same thing; an agent that fails gives null, so one broken agent never blanks the page
export const each = (agents, fn) => Promise.all(agents.map(a => fn(a).then(v => [a, v], () => [a, null]))).then(l => Object.fromEntries(l));
export const arr = (j, key) => (Array.isArray(j) ? j : j && Array.isArray(j[key]) ? j[key] : []);

// the header bar: an optional search box and buttons; returns the bar so a page can wire it
export function bar(A, { search, value = '', onSearch, buttons = '' } = {}) {
  const el = A.bar(`${search ? `<label class="search bar-search">${icon('search')}<input type="search" id="bar-q" placeholder="${esc(search)}" aria-label="${esc(search)}" value="${esc(value)}" autocomplete="off"></label>` : ''}${buttons}`);
  if (search && onSearch) el.querySelector('#bar-q').addEventListener('input', e => onSearch(e.target.value.trim().toLowerCase()));
  return el;
}
// chips and segmented buttons: calls fn(value) and marks the chosen one
export function wirePick(root, sel, fn) {
  root.querySelectorAll(sel).forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b || !g.contains(b)) return;
    g.querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-selected', x === b));
    fn(b.dataset.v, g);
  }));
}
// a switch that saves at once and goes back if the save fails
export function wireSwitch(A, root, save) {
  root.addEventListener('click', async e => {
    const sw = e.target.closest('.sw[data-sw]'); if (!sw || sw.disabled) return;
    const on = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', on); sw.disabled = true;
    const res = await A.act(null, () => save(sw, on));
    if (res === undefined) sw.setAttribute('aria-checked', !on);
    sw.disabled = false;
  });
}
export const lower = s => String(s || '').toLowerCase();
// a fact or a name with a full stop, for card titles and list labels
export const dot = s => { s = String(s || '').trim(); return !s ? '' : /[.!?]$/.test(s) ? s : s + '.'; };
