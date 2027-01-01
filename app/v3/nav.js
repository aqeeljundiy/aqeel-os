// A steady menu (owner, 23 Dec 2026: "the highlight and the hover flicker sometimes changing between labels"). Three things
// made it flicker: every click and every new count built all rows again, so the hover dropped out; the highlight slid through
// the rows between; and the section that was open closed at once, so the rows jumped and the pointer stood on another label.
// Now rows stay and only what changed in them is written, the row pressed is lit itself, and nothing above the pointer moves
// while it is in the menu: a section left behind folds once the pointer has gone.
const still = () => globalThis.aqDesktop || matchMedia('(prefers-reduced-motion: reduce)').matches;
const SLIDE = { duration: 180, easing: 'cubic-bezier(.2, .8, .2, 1)' };
const key = n => n.dataset?.k || '';

function write(a, b) {
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  if (b.dataset.pages) patch(a, b); else if (a.innerHTML !== b.innerHTML) a.innerHTML = b.innerHTML;
}
function patch(box, next, slide = false) {
  const old = new Map([...box.children].filter(n => !n.dataset.going).map(n => [key(n), n])), want = [...next.children];
  let at = box.firstElementChild;
  for (const n of want) {
    const have = old.get(key(n)); old.delete(key(n));
    if (have) { write(have, n); while (at?.dataset.going) at = at.nextElementSibling; if (have === at) at = at.nextElementSibling; else box.insertBefore(have, at); continue; }
    box.insertBefore(n, at);
    if (slide && n.dataset.pages && !still()) n.animate([{ height: '0px', opacity: 0 }, { height: n.offsetHeight + 'px', opacity: 1 }], SLIDE);
  }
  for (const n of old.values()) {
    if (!slide || !n.dataset.pages || still() || !n.offsetHeight) { n.remove(); continue; }
    n.dataset.going = '1'; n.inert = true;
    n.animate([{ height: n.offsetHeight + 'px', opacity: 1 }, { height: '0px', opacity: 0 }], { ...SLIDE, fill: 'forwards' }).finished.catch(() => {}).then(() => n.remove());
  }
}

// draw(open): the menu's html with these sections open. The page's own section is open until you fold it: pressing it folds and
// unfolds it (toggle), so no press is without an answer (owner, 23 Dec 2026: "I keep pressing on it with nothing happening")
export function steadyNav(nav, draw) {
  const stay = new Set(); let now = '', shut = false, t = 0, first = true;
  const inside = () => nav.matches(':hover') && matchMedia('(hover: hover)').matches;
  const paint = () => { const box = document.createElement('div'); box.innerHTML = draw(id => (id === now ? !shut : stay.has(id))); patch(nav, box, !first); first = false; };
  const hold = () => { clearTimeout(t); t = 0; };
  nav.addEventListener('pointerenter', hold);
  nav.addEventListener('pointerleave', () => { hold(); if (!stay.size) return; const fold = () => { t = 0; stay.clear(); paint(); }; if (globalThis.aqDesktop) fold(); else t = setTimeout(fold, 250); });
  const go = id => { if (id !== now) { if (now && !shut && inside()) stay.add(now); now = id; shut = false; stay.delete(id); } if (!inside() && !t) stay.clear(); paint(); };
  return Object.assign(go, { toggle: () => { shut = !shut; paint(); } });
}

// Keep the label, icon, keyboard focus and pointer target alive as each background check finishes.
export function refreshBadges(nav, tabs, key, count, entries, more) {
  const update = (el, cls, value) => {
    const old = el.querySelector('.' + cls);
    if (!value?.n) { old?.remove(); return; }
    const badge = old || document.createElement('span');
    badge.className = cls + (cls === 'count' && value.hot ? ' hot' : '');
    if (badge.textContent !== String(value.n)) badge.textContent = value.n;
    if (!old) el.insertBefore(badge, el.querySelector('.nav-chev'));
  };
  for (const a of nav.querySelectorAll('a[data-k]')) if (a.dataset.k === key) {
    update(a, 'count', count);
    if (!key.includes('/')) { if (count) a.dataset.count = count.n; else delete a.dataset.count; }
  }
  for (const a of tabs.querySelectorAll('.tab')) update(a, 'tab-n', a.id === 'more' ? { n: more } : entries.find(t => t.k === a.dataset.k)?.n);
}
