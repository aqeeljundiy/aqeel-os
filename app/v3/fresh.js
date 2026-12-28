// A new version loads by itself in the aqeelOS app (28 Dec 2026, owner: "Yes, build it"). Closing the app's window only hides it, and
// frame.js's checks rest while a page is hidden, so on that day a PC still showed the page of 26 December, five updates behind.
// Here the page asks for the box's build (/healthz) every two minutes, hidden or not, and loads a new one only when nobody would notice:
// the window has been away for 5 minutes or untouched for 15, and nothing is typed, open, sending or answering. Until then the
// banner says it ("A new version of aqeelOS is ready"). Only in the app (window.aqDesktop): a browser tab keeps the banner alone.
export const T = { every: 120e3, away: 5 * 60e3, still: 15 * 60e3, code: 150e3, picked: 60 * 60e3 };

// s: typed, open, sending, answering (true or false), hidden, away and still (ms), code: null, or what Code said last { quiet, still, ago }
export function mayLoad(s) {
  if (s.typed || s.open || s.sending || s.answering) return false;
  if (s.code && !(s.code.quiet && s.code.ago <= T.code)) return false;   // words wait in Code's own box, or this Code is too old to say so
  return s.hidden ? s.away >= T.away : Math.min(s.still, s.code ? s.code.still : Infinity) >= T.still;
}
// the box's build has to be the same other one on two checks in a row (a go-live that is put back is gone by then), and it is loaded
// once: when the page still has the old build after that, the banner stays instead of a page that reloads all day
export function step(seen, mine, theirs, tried) {
  const other = mine && theirs && theirs !== mine ? theirs : '';
  return { seen: other, ready: !!other && other === seen, load: !!other && other === seen && tried !== other };
}

// what Code says about itself (pages/code.js); null while it is not on the screen
let code = null;
export const codeSays = m => { code = m && { quiet: m.quiet === true, still: Number(m.still) || 0, at: Date.now() }; };

// the fields a person changed and when. Words and files count until they are sent, emptied or gone from the page; a switch or a pick from a
// list never empties and often saves itself, so it counts for an hour (else a page with one picked filter would stay old for ever)
const typed = new Map();
const unsent = (t, at) => t.isConnected && (t.isContentEditable ? t.textContent.trim() : t.type === 'file' ? t.files.length
  : /^(checkbox|radio|select-one|select-multiple)$/.test(t.type) ? Date.now() - at < T.picked : String(t.value).trim());

export function startFresh({ build, sending, watching, onReady, doc = document, win = window }) {
  if (!win.aqDesktop) return;
  let seen = '', touched = Date.now(), hid = doc.hidden ? Date.now() : 0;
  for (const k of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart']) win.addEventListener(k, () => { touched = Date.now(); }, { passive: true, capture: true });
  win.addEventListener('input', e => { if (e.target?.matches?.('textarea, select, input:not([type=search]), [contenteditable]')) typed.set(e.target, Date.now()); }, true);
  doc.addEventListener('visibilitychange', () => { hid = doc.hidden ? Date.now() : 0; if (!doc.hidden) touched = Date.now(); });
  const now = () => {
    for (const [t, at] of typed) if (!unsent(t, at)) typed.delete(t);
    const shown = !doc.hidden, frame = doc.activeElement?.tagName === 'IFRAME' && !code;   // a click inside an agent's screen is not seen here
    return { typed: typed.size > 0, sending: sending() > 0, answering: !!doc.querySelector('.cx-send.stop'),
      // a menu, a window, a waiting file, a recording, the engine console
      open: doc.documentElement.classList.contains('drawer-open') || !!doc.querySelector('.pop, .dialog, .cx-att, [data-dt], .bx-con')
        || [...doc.querySelectorAll('audio, video')].some(m => !m.paused && !m.ended) || (shown && (frame || !!watching())),
      hidden: doc.hidden, away: hid ? Date.now() - hid : 0, still: Date.now() - touched, code: code && { ...code, ago: Date.now() - code.at } };
  };
  // the app asks this before it restarts for a new version of itself (code/desktop/main.cjs): the same rule as for a new page
  win.aqQuiet = () => mayLoad(now());
  const tick = async () => {
    const hz = await fetch('/healthz', { cache: 'no-store', signal: AbortSignal.timeout(10000) }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (hz?.build) {   // no answer: the box restarts, nothing is known
      let tried = ''; try { tried = win.sessionStorage.getItem('aq3-fresh') || ''; } catch (e) { /* private mode */ }
      const s = step(seen, build(), String(hz.build), tried); seen = s.seen;
      if (s.load && mayLoad(now())) { try { win.sessionStorage.setItem('aq3-fresh', s.seen); win.location.reload(); return; } catch (e) { /* no memory of it: it could reload for ever, so the banner */ } }
      if (s.ready) onReady(s.seen);
    }
    setTimeout(tick, T.every);
  };
  setTimeout(tick, T.every);
}
