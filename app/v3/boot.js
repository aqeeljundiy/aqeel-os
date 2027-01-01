// The first visit of a browser session shows the loader (the mark's dots fill with the real progress); later page loads
// open at once. A file of its own because aqeelOS's CSP allows no inline script. app.js removes the class when it is done.
// Light or dark is set here, before the page paints, so a dark choice never flashes white (21 Dec 2026, board Top Bar).
// Both native shells set aqDesktop before the first script. Even a narrow desktop window switches instantly.
var h = document.documentElement;
if (window.aqDesktop) h.classList.add('desktop');
try {
  var t = localStorage.getItem('aq3-theme');
  if (t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches)) h.classList.add('dark');
  if (!window.aqDesktop && !sessionStorage.getItem('aq3-ld') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    h.classList.add('ld'); sessionStorage.setItem('aq3-ld', '1');
    setTimeout(function () { h.classList.remove('ld'); }, 9000);
  }
} catch (e) { /* private mode: no loader */ }
