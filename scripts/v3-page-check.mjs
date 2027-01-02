// Every page of aqeelOS (the design at /), opened in a real browser at desk and phone width.
//   node scripts/v3-page-check.mjs                      its own copy of this app on an empty data folder, no engine (GitHub Actions, any machine with Chrome)
//   BASE=http://127.0.0.1:4402 PWFILE=/tmp/ppl/pw node scripts/v3-page-check.mjs     a copy that runs already (the nightly check, box-check.sh)
// A page fails when: its script breaks (an error nobody caught, or a page that could not be drawn because of one), it still
// shows its loader after LOAD_MAX, it is wider than the screen, it moves while it loads (layout shift above SHIFT_MAX), or a
// second visit draws in the same page element (then a press acts twice; audit, 25 Dec 2026). With BASE, where there is an
// engine, a page that says it did not load, or shows null or undefined, fails too.
// ONLY="system/health box/overview" picks pages, WIDTHS="1440 390" the widths, OUT=<folder> keeps a picture of each,
// ENGINE=1 with no BASE keeps the engine's address from the environment (a stand-in engine) and is as strict as with BASE.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const env = process.env, sleep = ms => new Promise(r => setTimeout(r, ms));
const LOAD_MAX = +(env.LOAD_MAX || 30000), QUIET = 350, SHIFT_MAX = +(env.SHIFT_MAX || 0.1);
const WIDTHS = (env.WIDTHS || '1440 390').split(/\s+/).map(Number).filter(Boolean);

// the pages, read from the app's own menu, so a new page is checked without editing this file
export function pagesOf(src) {
  const m = /const SECTIONS = (\[[\s\S]*?\n\]);/.exec(src); if (!m) throw new Error('no SECTIONS in app/v3/app.js');
  const list = Function('return ' + m[1].replace(/mod: \(\) => import\([^)]*\)/g, 'mod: 0'))();
  return [...list.flatMap(s => (s.pages ? s.pages.map(p => s.id + '/' + p.id) : [s.id])), 'help'];
}

function chromeBin() {
  if (env.CHROME) return env.CHROME;
  for (const c of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) { const r = spawnSync('which', [c], { encoding: 'utf8' }); if (r.status === 0 && r.stdout.trim()) return r.stdout.trim(); }
  for (const h of new Set([homedir(), env.HOME].filter(Boolean))) {
    const t = path.join(h, '.hermes', 'tools'); let l = []; try { l = readdirSync(t).filter(d => d.startsWith('chrom')); } catch { /* no engine here */ }
    for (const d of l) for (const s of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome']) if (existsSync(path.join(t, d, s))) return path.join(t, d, s);
  }
  return ['/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync) || null;
}
const freePort = () => new Promise((ok, no) => { const s = createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

// one browser at one width through every page
async function walk(bin, base, cookie, W, pages, strict, tmp) {
  const H = W < 700 ? 844 : 900, cport = await freePort(), out = [], times = {};
  const chrome = spawn(bin, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--remote-debugging-port=' + cport, '--user-data-dir=' + path.join(tmp, 'chrome-' + W), `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
  try {
    let tgt; for (let i = 0; i < 120 && !tgt; i++) { await sleep(250); try { tgt = (await (await fetch(`http://127.0.0.1:${cport}/json`)).json()).find(t => t.type === 'page'); } catch { /* starting */ } }
    if (!tgt) throw new Error('Chrome did not start');
    const ws = new WebSocket(tgt.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0, at = 'opening', broke = []; const wait = new Map();
    const text = d => String(d?.description || d?.value || '').split('\n').slice(0, 2).join(' ').slice(0, 220);
    ws.onmessage = m => {
      const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); return; }
      if (d.method === 'Runtime.exceptionThrown') broke.push([at, text(d.params.exceptionDetails.exception) || d.params.exceptionDetails.text]);
      // the app writes a page's own error to the console before it draws "did not load": a mistake in the code, not an engine that is away
      if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') { const t = text(d.params.args[0]); if (/^(Type|Reference|Syntax|Range)Error/.test(t)) broke.push([at, t]); }
      if (d.method === 'Inspector.targetCrashed') broke.push([at, 'the browser tab crashed']);
    };
    const cdp = (method, params = {}) => new Promise((r, j) => { const i = ++id, t = setTimeout(() => { wait.delete(i); j(new Error(method + ' took over 30 s')); }, 30000); wait.set(i, x => { clearTimeout(t); r(x); }); ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async js => { const r = await cdp('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };
    await cdp('Network.enable'); await cdp('Runtime.enable'); await cdp('Inspector.enable'); await cdp('Page.enable');
    const eq = cookie.indexOf('='); await cdp('Network.setCookie', { name: cookie.slice(0, eq), value: cookie.slice(eq + 1), url: base });
    await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: W < 700 });
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.__shift=[];new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput){const n=[...(e.sources||[])].map(s=>s.node).filter(n=>n&&n.nodeType===1)[0];window.__shift.push([e.value,n?(n.id?'#'+n.id:n.tagName.toLowerCase()+'.'+String(n.className?.baseVal??n.className??'').trim().split(/\\s+/)[0]):''])}}).observe({type:'layout-shift',buffered:true})` });
    // Behind Cloudflare the page also holds a script of theirs, which the page policy blocks. It must open all the same.
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `new MutationObserver((_,o)=>{if(!document.body)return;o.disconnect();const s=document.createElement('script');s.type='module';s.src='https://static.example.com/beacon.js';document.body.append(s)}).observe(document,{childList:true,subtree:true})` });
    await cdp('Page.navigate', { url: base + '/#/' + pages[0] });
    let up = false; for (let i = 0; i < 160 && !up; i++) { await sleep(150); up = await ev(`!!document.querySelector('#app:not([hidden]) #page')?.childElementCount`); }
    if (!up) throw new Error('the app did not open: ' + await ev(`(document.body?.innerText || '').slice(0, 200)`));
    await sleep(300); const cover = await ev(`document.querySelector('body>[role=alert]')?.textContent||''`); if (cover) throw new Error('the open app is covered: ' + cover);
    // still loading: the page is empty, or a loader (ui.js preCard, sk) stands in it
    const busy = `(()=>{const p=document.querySelector('#page');if(!p||!p.childElementCount)return 'an empty page';if(document.querySelector('.ldr')?.getClientRects().length)return 'the opening screen';if(document.querySelector('.page-hold'))return 'the page before it';const l=p.querySelector('[data-loading],.sk');return l?(l.closest('[data-loading]')?.innerText.trim()||'a loader'):''})()`;
    for (const pg of pages) {
      at = pg; await ev(`window.__was=document.querySelector('#page');window.__shift.length=0;location.hash=${JSON.stringify('#/' + pg)};1`);
      const t0 = Date.now(); let q = 0, why = 'an empty page', moved = false;
      while (Date.now() - t0 < LOAD_MAX) {
        await sleep(60); why = await ev(busy) || ''; moved ||= pg === pages[0] || await ev(`document.querySelector('#page')!==window.__was`);
        if (why || !moved) q = 0; else if (!q) q = Date.now(); else if (Date.now() - q >= QUIET) break;
      }
      times[pg] = Date.now() - t0 - QUIET;
      const say = t => out.push(`${pg} at ${W}: ${t}`);
      if (why) say(`still loading after ${LOAD_MAX / 1000} s ("${why.slice(0, 80)}")`);
      if (!moved) say('drew in the page element of the last visit, so a press would act twice');
      const v = await ev(`(()=>{const d=document.documentElement,p=document.querySelector('#page');const c=p.cloneNode(true);c.querySelectorAll('pre,code,textarea,.log,.sy-log .sy-lm:not(.ok),[data-user-content]').forEach(e=>e.remove());
        const wide=d.scrollWidth-innerWidth;let who='';if(wide>1)for(const e of document.querySelectorAll('#app *')){const r=e.getBoundingClientRect();if(r.right>innerWidth+1&&r.width&&getComputedStyle(e).position!=='fixed'){let x=e.parentElement,cut=false;for(;x&&x!==document.body;x=x.parentElement)if(getComputedStyle(x).overflowX!=='visible'){cut=true;break}if(!cut){who=e.tagName.toLowerCase()+'.'+String(e.className).split(' ')[0];break}}}
        const t=c.textContent||'';return {wide,who,shift:window.__shift.reduce((a,x)=>a+x[0],0),by:[...new Set(window.__shift.filter(x=>x[0]>.01).map(x=>x[1]))].slice(0,3).join(', '),
        nul:(/(?<![\\/\\w.-])null\\b|\\bundefined\\b|\\bNaN\\b|\\[object Object\\]/.exec(t)||{index:-1}).index<0?'':t.slice(Math.max(0,/(?<![\\/\\w.-])null\\b|\\bundefined\\b|\\bNaN\\b|\\[object Object\\]/.exec(t).index-40)).slice(0,90),
        fail:[...p.querySelectorAll('b,h2,h3')].map(e=>e.textContent.trim()).filter(x=>/did not load$/i.test(x))[0]||''}})()`) || {};
      if (v.wide > 1) say(`${v.wide} px wider than the screen (${v.who || 'unknown part'})`);
      if (v.shift > SHIFT_MAX) say(`moves while it loads (${v.shift.toFixed(2)}: ${v.by})`);
      if (v.nul) say(`shows "${v.nul.replace(/\s+/g, ' ').trim()}"`);
      if (strict && v.fail) say(v.fail);
      for (const [where, t] of broke.splice(0)) out.push(`${where} at ${W}: ${t}`);
      if (env.OUT) { mkdirSync(env.OUT, { recursive: true }); const s = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(path.join(env.OUT, `${W}_${pg.replace(/\//g, '_')}.png`), Buffer.from(s.result.data, 'base64')); }
    }
    ws.close();
  } finally { chrome.kill('SIGKILL'); }
  return { out, times };
}

async function attempt(bin) {
  const tmp = mkdtempSync(path.join(env.TMPDIR || tmpdir(), 'aq-pages-')); let server = null, log = '';
  try {
    let base = env.BASE, pw;
    if (base) pw = readFileSync(env.PWFILE, 'utf8').trim();
    else {
      const home = path.join(tmp, 'home'), data = path.join(tmp, 'data'), port = await freePort(); mkdirSync(home); mkdirSync(data);
      pw = randomBytes(9).toString('base64url'); base = 'http://127.0.0.1:' + port;
      const e = { ...env, HOME: home, USERPROFILE: home, UI_DATA_DIR: env.ENGINE && env.UI_DATA_DIR || data, UI_PORT: String(port), UI_HOST: '127.0.0.1', UI_INSECURE_COOKIE: '1', AQEELOS_LIVE: '0' };
      const hash = spawnSync(process.execPath, [path.join(ROOT, 'app', 'server.mjs'), 'hash', pw], { encoding: 'utf8', env: e }).stdout.trim();
      server = spawn(process.execPath, [path.join(ROOT, 'app', 'server.mjs')], { env: { ...e, UI_PASSWORD_HASH: hash }, cwd: home, stdio: ['ignore', 'pipe', 'pipe'] });
      for (const s of [server.stdout, server.stderr]) s.on('data', d => { log += d; });
      let up = false; for (let i = 0; i < 60 && !up; i++) { await sleep(500); up = await fetch(base + '/healthz').then(r => r.ok, () => false); }
      if (!up) throw new Error('the app did not start:\n' + log.slice(-800));
    }
    const login = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '', password: pw }) });
    if (!login.ok) throw new Error('sign-in answered ' + login.status);
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    const all = pagesOf(readFileSync(path.join(ROOT, 'app/v3/app.js'), 'utf8')), only = (env.ONLY || '').split(/\s+/).filter(Boolean), pages = only.length ? only : all;
    const strict = !!(env.BASE || env.ENGINE), go = w => walk(bin, base, cookie, w, pages, strict, tmp);
    // on the box one width after the other (the agents work beside it), elsewhere both at once
    const res = []; if (env.BASE) for (const w of WIDTHS) res.push(await go(w)); else res.push(...await Promise.all(WIDTHS.map(go)));
    const out = res.flatMap(r => r.out), slow = res.flatMap((r, i) => Object.entries(r.times).map(([p, t]) => [p + ' at ' + WIDTHS[i], t])).sort((a, b) => b[1] - a[1]);
    if (!out.length) { console.log(`✓ page check: ${pages.length} pages at ${WIDTHS.join(' and ')} px, slowest ${slow.slice(0, 3).map(([p, t]) => `${p} ${(t / 1000).toFixed(1)} s`).join(', ')}`); return 0; }
    console.log(`✗ page check: ${out.length} problem${out.length > 1 ? 's' : ''} on ${pages.length} pages`); for (const l of out) console.log('  ' + l);
  } catch (e) { console.log('✗ page check could not run: ' + (e?.message || e)); }
  finally { server?.kill('SIGKILL'); await sleep(300); try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the temp folder goes with the machine */ } }
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bin = chromeBin();
  if (!bin) { console.log('page check: skipped (no Chrome on this machine; set CHROME=<path>)'); process.exit(env.CI || env.BASE ? 1 : 0); }
  // like the box's other checks: a miss gets one more try before it counts (a slow runner, a browser that did not start)
  let code = await attempt(bin); if (code && !env.ONCE) { console.log('· trying once more'); code = await attempt(bin); }
  process.exit(code);
}
