// Pages open on what you last saw (owner, 21 Dec 2026: "the loading is pretty slow ... it just stays like this and I don't
// know whether it's loading or stuck"). The box takes seconds to answer some lists, so:
// - each page's last finished look is kept on this device, per person, and shown at once while the page loads again: still
//   (inert), under a line saying when it is from, and swapped for the live page the moment that has drawn;
// - a page with nothing kept says "Loading" after 1.5 s, and after 12 s that it is slow, with Try again;
// - all of it is forgotten on sign out. Nothing here is sent anywhere: it is the page as this browser already drew it.
import { preMark, preCard } from './ui.js';
import { esc } from './fmt.js';
const P = 'aq3-keep:', MAX = 400e3, PAGES = 16, SLOW = 12e3, GIVE_UP = 15e3;
const who = A => String(A.me?.id ?? A.me?.username ?? A.me?.name ?? '');
const hhmm = t => new Date(t).toTimeString().slice(0, 5);

// small kept values for this person: keep(A).get(k) gives { at, v } or null
export function keep(A) {
  const viewer = A.me, id = who(A), prefix = P + id + ':';
  const current = () => id && viewer === A.me && (!A.session || A.session.current(id));
  return {
    get(k) { try { const s = current() && localStorage.getItem(prefix + k); return s ? JSON.parse(s) : null; } catch { return null; } },
    set(k, v) { try { if (!current()) return; const s = JSON.stringify({ at: Date.now(), v }); if (s.length <= MAX) localStorage.setItem(prefix + k, s); } catch { /* full, or private mode */ } },
    drop(k) { try { if (current()) localStorage.removeItem(prefix + k); } catch { /* private mode */ } },
  };
}
// What a person typed and set for their chats on this browser is theirs: when somebody else signs in it is put aside, and it is back
// when they return. The words themselves have no name in their key, so aq3-draft-of says whose they are.
const OWN = /^(draft:|aq3-tools:|aq3-chatmodel:|allowAll:|cwd:|aq3-prompt$)/;
const park = (L, id) => {
  if (!id) return;
  const entries = Object.keys(L).filter(k => OWN.test(k)).map(k => [k, L.getItem(k)]);
  if (entries.length) L.setItem('aq3-drafts:' + id, JSON.stringify(Object.fromEntries(entries)));
  for (const [k] of entries) L.removeItem(k);
  L.removeItem('aq3-draft-of');
};
const oldPage = k => k.startsWith(P) && /:page:#\/?(code|chat)(\/|$)/.test(k);
// 2 Jan 2027. The released Code page kept prompts by chat and file edits in the tab.
// Before rebinding the account, park them for explicit recovery. Unattributed text stays unclaimed.
function parkCode(L, owner) {
  function move(source, from, kind) {
    for (const k of Object.keys(source)) {
      if (!k.startsWith(from) || k.startsWith(from + '[')) continue;
      const value = source.getItem(k), key = [owner, '', 'upgrade', k.slice(from.length)], prefix = P + 'code-' + kind + ':';
      let to = prefix + JSON.stringify(key);
      if (L.getItem(to) != null && L.getItem(to) !== value) to = prefix + JSON.stringify([...key, crypto.randomUUID()]);
      L.setItem(to, value);
      if (L.getItem(to) === value && source.getItem(k) === value) source.removeItem(k);
    }
  }
  move(L, 'aq3-cn-draft:', 'draft');
  if (typeof sessionStorage !== 'undefined') move(sessionStorage, 'aq3-cn-d:', 'editor');
}
function sweep(owner, all) {
  if (owner && localStorage.getItem('aq3-pictures'))
    import('./pages/pictures.js').then(m => m.clearPictures(owner, all)).catch(() => {});
}
export const ownDrafts = id => { try {
  sweep(id, false);
  const L = localStorage, K = 'aq3-draft-of', was = L.getItem(K);
  parkCode(L, was);
  for (const k of Object.keys(L)) if (oldPage(k)) L.removeItem(k);
  if (!id || was === id) return;
  park(L, was);
  for (const [k, v] of Object.entries(JSON.parse(L.getItem('aq3-drafts:' + id) || '{}'))) if (OWN.test(k)) L.setItem(k, v);
  L.removeItem('aq3-drafts:' + id); L.setItem(K, id);
} catch (e) { /* private mode */ } };
// The same scope covers the confirmation, deletion and the picture store. A prefix
// includes the JSON delimiter so two similar account names never share a draft.
const scoped = /^(?:aq3-keep:code-(?:draft|editor|queue|rewind|agent|edit|waiting|after|answer|commit)|aq3-cn-(?:d|draft|queue|editor|rewind|uploads)):(?=\[)/;
function draftsOf(id, active, username) {
  const prefix = '[' + JSON.stringify(id) + ',';
  return k => {
    if (scoped.test(k)) return k.replace(scoped, '').startsWith(prefix);
    if (k.startsWith('aq3-drafts:')) return k === 'aq3-drafts:' + id;
    if (k.startsWith('aq3-new-agent-')) return k === 'aq3-new-agent-' + id;
    if (k.startsWith('aq3-sched-draft-')) return k === 'aq3-sched-draft-' + (username || '');
    if (OWN.test(k) || k === 'aq3-draft-of') return id === active;
  };
}
export function unsent(owner, username) {
  let count = 0;
  try {
    const mine = draftsOf(owner, localStorage.getItem('aq3-draft-of'), username);
    for (const k of Object.keys(localStorage)) {
      if (!mine(k) || (OWN.test(k) && !k.startsWith('draft:')) || k === 'aq3-draft-of' || k.startsWith('aq3-cn-uploads:')) continue;
      let value;
      try { value = JSON.parse(localStorage.getItem(k)); } catch { value = localStorage.getItem(k); }
      if (Array.isArray(value)) count += value.length;
      else if (value) count++;
    }
  } catch { /* storage disabled */ }
  return count;
}
export const forget = (viewer = true) => {
  const personal = /^(aq3-(agents-kept$|alias:|pinned:|seen:|folds:|fresh$|cn-(d:|draft:|queue:|editor:|rewind:|uploads:|tree:|use:|agents:|before:|new-|model|check-tools:|has:|art:|docseen|heard$|pc$))|aq-drafts$)/;
  try {
    const active = localStorage.getItem('aq3-draft-of'), owner = viewer?.id ?? active;
    // Another tab may already be signed in as somebody else.
    const explicit = !!viewer && !!owner && owner === active;
    const mine = draftsOf(owner, active, viewer?.username);
    if (explicit) sweep(owner, true);
    for (const k of Object.keys(localStorage)) {
      const draft = mine(k);
      if (draft === false) continue;
      if (draft ? explicit : k === 'aq3-code-pair' || k.startsWith(P) || (viewer && personal.test(k))) localStorage.removeItem(k);
    }
    const current = localStorage.getItem('aq3-account');
    if (!viewer && (!current || current === active)) park(localStorage, active);
    for (const k of Object.keys(sessionStorage)) {
      if (scoped.test(k) ? explicit && mine(k) : (explicit || !k.startsWith('aq3-cn-d:')) && (k.startsWith(P) || personal.test(k) || OWN.test(k) || k === 'aq3-counts')) sessionStorage.removeItem(k);
    }
  } catch { /* private mode */ }
};

// a page is drawn when it holds something and no loading bar (.sk); a failure card (Try again) is never kept
const drawn = page => page.childElementCount > 0 && !page.querySelector('.sk');
const keepable = page => drawn(page) && !page.querySelector('[data-retry]');

let live = null;   // the page being loaded now: { stop() }

// words a reader can see: everything but the loaders' own sentences
const words = el => { let t = el.textContent; el.querySelectorAll('[data-loading]').forEach(x => { t = t.replace(x.textContent, ''); }); return t.replace(/\s+/g, ''); };
export const hasWords = el => words(el).length > 0;
// a card still loading (its empty bars) that shows nothing but its title gets the small mark under the title
export function waitCards(root) {
  if (globalThis.aqDesktop || !root.querySelector('.sk')) return;
  root.querySelectorAll('.card').forEach(c => {
    const head = c.querySelector(':scope > .card-head');
    const body = words(c).length - (head ? words(head).length : 0);
    const bars = [...c.querySelectorAll('.sk')].some(x => !x.closest('.pre-card'));
    const own = c.querySelector(':scope > .pre-card.pc-auto');
    // its data came in: the small mark goes (else its hidden marker would keep the page "loading")
    if (own) { if (body > 0 || !bars) { own.remove(); c.classList.remove('card-wait'); } return; }
    if (!bars || body > 0 || c.querySelector('.pre-card')) return;
    const note = c.querySelector('.sk-note[data-loading]')?.textContent.trim();
    c.classList.add('card-wait');
    c.insertAdjacentHTML('beforeend', preCard(note || 'Loading').replace('class="pre-card"', 'class="pre-card pc-auto"'));
    if (head) c.lastElementChild.style.top = head.offsetHeight + 'px';
  });
}
export const pageLeave = () => { if (live) live.stop(); };
// round 13: a still copy of the page you leave, kept on screen where it was until the next page is ready
export function holdPage(page) {
  if (!page.childElementCount) return null;
  const main = page.parentElement, r = page.getBoundingClientRect();
  const hold = document.createElement('div');
  hold.className = 'page page-hold'; hold.inert = true; hold.setAttribute('aria-hidden', 'true');
  hold.innerHTML = page.innerHTML;
  hold.style.background = getComputedStyle(main).backgroundColor;   // solid, so its faint words never mix with the next page's
  hold.style.left = (r.left - main.getBoundingClientRect().left) + 'px'; hold.style.width = r.width + 'px';
  hold.dataset.y = r.top;   // its place on screen, kept after the window scrolls to the top
  main.append(hold);
  return hold;
}
// one story from click to ready (owner, 23 Dec 2026: "it doesnt seem naturally and intutively i know its loading", "its not
// smooth"): faint is loading, full strength is ready. The old page goes faint at the click; the next one comes in once.
const HOLD = 240; // the longest the old page holds
const calm = () => globalThis.aqDesktop || matchMedia('(prefers-reduced-motion: reduce)').matches;
// a page comes in from the top down, block by block. Only the blocks there now move: one drawn later is never faded again
export function rise(page, y = 8) {
  if (calm() || !page.animate) return;
  const kids = [...page.children].flatMap(k => (k.matches('.stack') ? [...k.children] : [k])).slice(0, 8);
  kids.forEach((k, i) => k.animate([{ opacity: 0, transform: y ? `translateY(${y}px)` : 'none' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: i * 30, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' }));
}
const cardWaits = c => !!c.querySelector('.pre-card');
// every card on the page still waits: the page has its titles only, so one mark stands for all of it
export const allWait = page => { const cs = [...page.querySelectorAll('.card')].filter(c => !c.parentElement.closest('.card')); return cs.length > 0 && cs.every(cardWaits); };
export function pageStart(A, key, page, label = 'this page', hold = null) {
  if (live) live.stop();
  document.querySelectorAll('.page-hold').forEach(h => { if (h !== hold) h.remove(); });
  if (hold) hold.style.top = (+hold.dataset.y - page.parentElement.getBoundingClientRect().top) + 'px';
  // the old page, faint by now, makes way in one step: two pages are never seen through each other
  const letGo = () => {
    if (!hold) return; hold.remove(); hold = null;
    if (snap) rise(snap, 0); else if (!pre) comeIn();
  };
  const comeIn = () => { if (came) return; came = true; rise(page); };
  // the chat keeps its own list (pages/chat.js) and a chat changes while you look at it: no kept copy there
  if (/^#\/?chat(\/|$)/.test(key) || /^#\/?code(\/|$)/.test(key)) { hold?.remove(); return null; }
  const k = keep(A), t0 = Date.now();
  let snap = null, pre = null, timers = [], obs = null, over = false, late = false, came = false, waits = [];
  const tick = document.querySelector('#bar-pre');
  // round 12 (board "Apps9 aqeelOS R12 Preloader"): no line over the page. A page with nothing to show has the mark in its
  // middle (it fades in after 300 ms, so a fast page never shows it); a kept page has a small mark by its name.
  const showPre = () => {
    if (!pre) { pre = document.createElement('div'); pre.className = 'pg-pre'; pre.setAttribute('role', 'status'); page.before(pre); }
    pre.innerHTML = `<div class="pg-pre-in">${preMark(56)}${late
      ? `<span class="pg-pre-t">The AI box is slow to answer</span><span class="pg-pre-s">Still trying after ${SLOW / 1e3} s</span><button class="btn" type="button" data-retry>Try Again</button>`
      : `<span class="pg-pre-t">Loading ${esc(label)}</span>`}</div>`;
    page.classList.add('pg-wait');
  };
  const hidePre = () => { pre?.remove(); pre = null; page.classList.remove('pg-wait'); };
  // what the page shows while it loads: the whole page waits until it has words of its own; then each card that only has
  // its title gets the small mark in its body
  const look = () => {
    if (over) return;
    // Desktop destinations stay visible and interactive while individual sections fill in.
    if (globalThis.aqDesktop) { page.setAttribute('aria-busy', 'true'); return; }
    waitCards(page);
    if (snap) return;
    if (!hasWords(page) || allWait(page)) { showPre(); return; }
    const was = !!pre; hidePre(); if (was && !hold) comeIn();
    fill();
  };
  // a card whose answer came after the page did: its content fades in where its mark was
  const fill = () => {
    const cs = [...page.querySelectorAll('.card')], now = cs.map(cardWaits);
    if (came && !calm() && now.length === waits.length) cs.forEach((c, i) => { if (waits[i] && !now[i]) [...c.children].filter(x => !x.matches('.card-head')).forEach(x => x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' })); });
    waits = now;
  };
  const save = () => {
    // A desktop click goes straight to the live controls. Avoid serializing a whole inactive page on every hop.
    if (globalThis.aqDesktop || !keepable(page)) return;
    const css = [...document.querySelectorAll('link[data-css]')].map(l => l.dataset.css);
    k.set('page:' + key, { html: page.innerHTML, css });
    const list = (k.get('pages')?.v || []).filter(x => x !== key); list.unshift(key);
    list.slice(PAGES).forEach(x => k.drop('page:' + x)); k.set('pages', list.slice(0, PAGES));
  };
  const finish = () => {
    if (over) return; over = true;
    timers.forEach(clearTimeout); obs?.disconnect(); page.removeAttribute('aria-busy');
    const fromSnap = !!snap, fromPre = !!pre;
    snap?.remove(); snap = null; hidePre(); page.classList.remove('under-snap'); A.warm?.done();
    if (tick) { tick.hidden = true; tick.innerHTML = ''; tick.removeAttribute('title'); }
    if (hold) { letGo(); return; }
    // its kept copy was faint: the live page goes on from there to full strength
    if (fromSnap) { came = true; if (!calm()) page.animate([{ opacity: .5 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' }); return; }
    if (fromPre) comeIn(); else fill();
  };
  A.warm?.start(key);
  const kept = !globalThis.aqDesktop && k.get('page:' + key);
  if (kept?.v?.html) {
    // its page stylesheets first, so the kept page never shows unstyled (they come from the browser's cache)
    (kept.v.css || []).forEach(n => A.css(n));
    snap = document.createElement('main');
    snap.className = 'page page-snap'; snap.inert = true; snap.setAttribute('aria-hidden', 'true');
    snap.innerHTML = kept.v.html;
    page.before(snap); page.classList.add('under-snap');
    letGo();   // the kept copy is ready at once: it takes over from the old page in the crossfade
    if (tick) { tick.innerHTML = preMark(16) + '<span class="bar-pre-t">Updating</span>'; tick.title = `Showing this page from ${hhmm(kept.at)}. Updating it now.`; tick.setAttribute('aria-label', tick.title); tick.hidden = false; }
  }
  look();
  if (hold) timers.push(setTimeout(letGo, HOLD));
  timers.push(setTimeout(() => {
    if (drawn(page)) return;
    late = true;
    if (globalThis.aqDesktop && tick) {
      tick.hidden = false;
      tick.innerHTML = '<span class="bar-pre-t">Still waiting</span><button class="btn" type="button" data-retry>Try Again</button>';
    } else if (snap && tick) { tick.title = `Still updating after ${SLOW / 1e3} s. What you see is from ${hhmm(kept.at)}.`; tick.setAttribute('aria-label', tick.title); }
    else if (pre) showPre();
  }, SLOW));
  // the kept page gives way once the live one has drawn, or after 15 s whatever it shows (then the mark says it is slow)
  timers.push(setTimeout(() => { if (snap) { snap.remove(); snap = null; page.classList.remove('under-snap'); late = true; if (tick) tick.hidden = true; look(); } }, GIVE_UP));
  obs = new MutationObserver(() => { waitCards(page); if (drawn(page)) finish(); else look(); });
  obs.observe(page, { childList: true, subtree: true });
  const hide = () => { if (document.visibilityState === 'hidden') save(); };
  document.addEventListener('visibilitychange', hide); addEventListener('pagehide', save);
  live = { stop() { save(); finish(); document.removeEventListener('visibilitychange', hide); removeEventListener('pagehide', save); live = null; }, t0 };
  return live;
}
