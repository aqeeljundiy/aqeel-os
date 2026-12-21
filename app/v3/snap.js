// Pages open on what you last saw (owner, 21 Dec 2026: "the loading is pretty slow ... it just stays like this and I don't
// know whether it's loading or stuck"). The box takes seconds to answer some lists, so:
// - each page's last finished look is kept on this device, per person, and shown at once while the page loads again: still
//   (inert), under a line saying when it is from, and swapped for the live page the moment that has drawn;
// - a page with nothing kept says "Loading" after 1.5 s, and after 12 s that it is slow, with Try again;
// - all of it is forgotten on sign out. Nothing here is sent anywhere: it is the page as this browser already drew it.
const P = 'aq3-keep:', MAX = 400e3, PAGES = 16, SHOW_WAIT = 1500, SLOW = 12e3, GIVE_UP = 15e3;
const who = A => String(A.me?.id ?? A.me?.username ?? A.me?.name ?? '');
const hhmm = t => new Date(t).toTimeString().slice(0, 5);

// small kept values for this person: keep(A).get(k) gives { at, v } or null
export const keep = A => ({
  get(k) { try { const s = localStorage.getItem(P + who(A) + ':' + k); return s ? JSON.parse(s) : null; } catch (e) { return null; } },
  set(k, v) { try { const s = JSON.stringify({ at: Date.now(), v }); if (s.length <= MAX) localStorage.setItem(P + who(A) + ':' + k, s); } catch (e) { /* full, or private mode */ } },
  drop(k) { try { localStorage.removeItem(P + who(A) + ':' + k); } catch (e) { /* private mode */ } },
});
export const forget = () => { try { Object.keys(localStorage).filter(k => k.startsWith(P)).forEach(k => localStorage.removeItem(k)); } catch (e) { /* private mode */ } };

// a page is drawn when it holds something and no loading bar (.sk); a failure card (Try again) is never kept
const drawn = page => page.childElementCount > 0 && !page.querySelector('.sk');
const keepable = page => drawn(page) && !page.querySelector('[data-retry]');

let live = null;   // the page being loaded now: { stop() }
export const pageLeave = () => { if (live) live.stop(); };
export function pageStart(A, key, page) {
  if (live) live.stop();
  // the chat keeps its own list (pages/chat.js) and a chat changes while you look at it: no kept copy there
  if (/^#\/?chat(\/|$)/.test(key)) return null;
  const k = keep(A), t0 = Date.now();
  let snap = null, wait = null, timers = [], obs = null, over = false;
  const say = (html, tone = '') => {
    if (!wait) { wait = document.createElement('div'); wait.className = 'page-wait'; wait.setAttribute('role', 'status'); (snap || page).before(wait); }
    wait.dataset.tone = tone; wait.innerHTML = html;
  };
  const save = () => {
    if (!keepable(page)) return;
    const css = [...document.querySelectorAll('link[data-css]')].map(l => l.dataset.css);
    k.set('page:' + key, { html: page.innerHTML, css });
    const list = (k.get('pages')?.v || []).filter(x => x !== key); list.unshift(key);
    list.slice(PAGES).forEach(x => k.drop('page:' + x)); k.set('pages', list.slice(0, PAGES));
  };
  const finish = () => {
    if (over) return; over = true;
    timers.forEach(clearTimeout); obs?.disconnect();
    snap?.remove(); snap = null; wait?.remove(); wait = null; page.classList.remove('under-snap');
    // the live page fades in over 0.2 s instead of popping in over the loading bars (owner, 21 Dec 2026)
    page.classList.remove('page-in'); void page.offsetWidth; page.classList.add('page-in'); setTimeout(() => page.classList.remove('page-in'), 300);
  };
  const kept = k.get('page:' + key);
  if (kept?.v?.html) {
    // its page stylesheets first, so the kept page never shows unstyled (they come from the browser's cache)
    (kept.v.css || []).forEach(n => A.css(n));
    snap = document.createElement('main');
    snap.className = 'page page-snap'; snap.inert = true; snap.setAttribute('aria-hidden', 'true');
    snap.innerHTML = kept.v.html;
    page.before(snap); page.classList.add('under-snap');
    say(`<span>Showing this page from ${hhmm(kept.at)}. Updating it now.</span>`);
  }
  const slow = () => say(`<span>${snap ? `Still updating after ${SLOW / 1e3} s. What you see is from ${hhmm(kept.at)}.` : `Still loading after ${SLOW / 1e3} s. The AI box is slow to answer.`}</span><button class="btn btn-sm" type="button" data-retry>Try again</button>`, 'cau');
  if (!snap) timers.push(setTimeout(() => { if (!drawn(page)) say('<span>Loading. The AI box is taking a moment.</span>'); }, SHOW_WAIT));
  timers.push(setTimeout(() => { if (!drawn(page)) slow(); }, SLOW));
  // the kept page gives way once the live one has drawn, or after 15 s whatever it shows (its own loading bars, then)
  timers.push(setTimeout(() => { if (snap) { snap.remove(); snap = null; page.classList.remove('under-snap'); } }, GIVE_UP));
  obs = new MutationObserver(() => { if (drawn(page)) finish(); });
  obs.observe(page, { childList: true, subtree: true });
  const hide = () => { if (document.visibilityState === 'hidden') save(); };
  document.addEventListener('visibilitychange', hide); addEventListener('pagehide', save);
  live = { stop() { save(); finish(); document.removeEventListener('visibilitychange', hide); removeEventListener('pagehide', save); live = null; }, t0 };
  return live;
}
