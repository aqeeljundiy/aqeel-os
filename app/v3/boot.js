// The first visit of a browser session shows the loader (the mark's dots fill with the real progress); later page loads
// open at once. The server pins this exact script in the page policy. app.js removes the class when it is done.
// Light or dark is set here, before the page paints, so a dark choice never flashes white (21 Dec 2026, board Top Bar).
// Both native shells set aqDesktop before the first script. Even a narrow desktop window switches instantly.
var h = document.documentElement;
if (window.aqDesktop) h.classList.add('desktop');
try {
  var t = localStorage.getItem('aq3-theme') || localStorage.getItem('hui-theme');   // picked in this browser, or the account's own (frame.js keeps it)
  if (t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches)) h.classList.add('dark');
  if (!window.aqDesktop && !sessionStorage.getItem('aq3-ld') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    h.classList.add('ld'); sessionStorage.setItem('aq3-ld', '1');
    setTimeout(function () { h.classList.remove('ld'); }, 9000);
  }
} catch (e) { /* private mode: no loader */ }

// Only a session page has this template. Start the same-origin, no-store account check alongside the files.
// The browser can match it to the first fetch in app.js. That call still decides sign-in and handles errors.
(function (links) {
  if (!links) return;
  try { if (localStorage.getItem('aq3-signing-out')) return; } catch (e) { /* storage disabled */ }
  var route = location.hash.slice(1).split('?')[0].split('/').filter(Boolean);
  try { route = route.map(decodeURIComponent); } catch (e) { /* leave an invalid escape alone */ }
  var key = route[0] || 'chat';
  if (key === 'invite' || key === 'reset') return;
  // Two independent preferences. Never save a temporary fold caused by a panel, a narrow window or Focus.
  try {
    if (localStorage.getItem('aq3-rail') === '1') h.classList.add('rail');
    if (localStorage.getItem('aq3-chats-folded') === '1') h.classList.add('chats-folded');
    var width = function (name, prop, min) {
      var w = Number(localStorage.getItem(name));
      if (w) h.style.setProperty(prop, Math.round(Math.min(420, Math.max(min, w))) + 'px');
    };
    width('aq3-side-w', '--side-user', 220);
    width('aq3-cx-list', '--chats-user', 240);
  } catch (e) { /* storage blocked: keep the CSS defaults */ }
  var code = key === 'code' && !/^(apps|live|settings)$/.test(route[1]);
  var args = route.slice(code && /^(build|code)$/.test(route[1]) ? 2 : 1);
  if (window.innerWidth > 640 && args[0] !== 'manage' && (key === 'chat' || (code && args[1] !== 'project'))) h.classList.add('has-chats');
  var me = document.createElement('link');
  me.rel = 'preload'; me.as = 'fetch'; me.crossOrigin = 'anonymous'; me.href = '/ui/me';
  document.head.append(me);
  if (key === 'agents' && route[1] && route[1] !== 'profiles') return;
  if (key === 'code' && !code) return;
  for (var link of links.content.children) {
    if (link.dataset.pages.split(' ').includes(key)) document.head.append(link.cloneNode());
  }
})(document.getElementById?.('landing'));

// Nothing in app.js can report that app.js, one of its imports or the stylesheet never came. This part uses no other
// file. A first failure loads the page once more by itself: after an update an old page asks for files that are gone.
(function () {
  if (!window.addEventListener) return;
  var box, timer, leaving, $ = function (id) { return document.getElementById(id); };
  var open = function () { var a = $('app'), s = $('signin'); return !!(a && !a.hidden) || !!(s && !s.hidden); };
  var end = function () { clearInterval(timer); window.removeEventListener('error', failed, true); if (box) box.remove(); };
  function say(title, text) {
    var dark = h.classList.contains('dark'), make = function (tag, css, words) { var e = document.createElement(tag); e.style.cssText = css; e.textContent = words || ''; return e; };
    if (box) box.remove();
    box = make('div', 'position:fixed;inset:0;z-index:200;display:grid;place-content:center;justify-items:center;gap:8px;padding:24px;text-align:center;font:14px/1.45 Inter,system-ui,sans-serif;color:' + (dark ? '#e8ecf5' : '#0b1633') + ';background:' + (dark ? '#0b1020' : '#fdfdfd'));
    box.setAttribute('role', 'alert');
    var retry = make('button', 'margin-top:8px;height:40px;padding:0 20px;border:0;border-radius:8px;font:inherit;cursor:pointer;color:#fff;background:#0158cb', 'Try Again');
    retry.type = 'button'; retry.onclick = function () { location.reload(); };
    box.append(make('strong', 'font-size:16px', title), make('span', 'max-width:320px', text), retry);
    (document.body || h).append(box);
  }
  function failed(e) {
    var t = e.target, css = t && t.rel === 'stylesheet', file = (t && (t.src || t.href)) || '';
    // Only our own files count. Cloudflare and browser extensions add scripts of their own, and the page policy blocks them.
    if (file && file.indexOf('/app/v3/') < 0) return;
    if (leaving || !(css || (t && t.type === 'module' && t.src)) || (!css && open())) return;
    clearInterval(timer);
    try {
      var last = Number(sessionStorage.getItem('aq3-again'));
      if (navigator.onLine && !(Date.now() - last < 60000)) { sessionStorage.setItem('aq3-again', Date.now()); leaving = true; location.reload(); return; }
    } catch (x) { /* storage blocked: a page that cannot count its tries does not reload by itself */ }
    say(document.title + ' did not open', navigator.onLine ? 'A part of the page did not load. Check the connection, then try again.' : 'You are offline. Connect to the internet, then try again.');
  }
  window.addEventListener('error', failed, true);
  window.aqLost = function () { failed({ target: { rel: 'stylesheet' } }); };   // app.js of a build that is gone (v3-assets.mjs)
  var from = Date.now();
  timer = setInterval(function () {
    if (open()) end();
    else if (!box && Date.now() - from > 9000) say('Still opening ' + document.title, 'The connection may be slow. This page opens by itself when it is ready.');
  }, 250);
})();
