// The server can't see #/code. Run the actual head script, then check its hints against the JS engine's import
// graph (independent of the server's scanner). In particular a new indirect dependency must not add a round trip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { brandPage, pageSecurity, v3For, visitorPage } from '../app/v2-page.mjs';
const build = 'ab0123456789', root = new URL('../app/v3/', import.meta.url);
const src = f => readFileSync(new URL(f, root), 'utf8');
const head = await v3For('/', build), form = await visitorPage('/', build);
const boot = html => html.match(/<script>([\s\S]+?)<\/script>/)[1];
function start(html, hash, extra = {}) {
  const picked = [], children = [];
  for (const [, attrs, path, pages] of html.matchAll(/<link (rel="(?:modulepreload|preload)"[^>]*?) href="([^"]+)"(?: data-pages="([^"]+)")?>/g)) {
    const item = { href: path, rel: attrs.includes('modulepreload') ? 'modulepreload' : 'preload', as: attrs.match(/as="(\w+)"/)?.[1] };
    if (pages) children.push({ dataset: { pages }, cloneNode: () => item }); else picked.push(item);
  }
  const document = { documentElement: extra.root || { classList: { add() {} } }, head: { append: x => picked.push(x) },
    createElement: () => ({}), getElementById: id => html.includes('<template id="' + id + '">') ? { content: { children } } : null };
  runInNewContext(boot(html), { window: { innerWidth: extra.width || 1440 }, document, location: { hash }, localStorage: extra.storage });
  return picked;
}
const graph = JSON.parse(execFileSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', '-e', `
  const { SourceTextModule } = require('node:vm'), root = new URL(process.argv[1]), out = {};
  function walk(file, seen) {
    if (seen.has(file)) return;
    seen.add(file);
    const url = new URL(file, root), mod = new SourceTextModule(require('node:fs').readFileSync(url, 'utf8'));
    for (const ref of mod.dependencySpecifiers) walk(new URL(ref, url).href.slice(root.href.length), seen);
  }
  // The frame calls scrMod() on the first paint of the Watch button. Read its real target independently.
  const frame = require('node:fs').readFileSync(new URL('frame.js', root), 'utf8');
  const watch = /const scrMod = .*?import\\(['"]\\.\\/([^'"]+)['"]/.exec(frame)[1];
  for (const page of ['chat', 'agents', 'code', 'signin']) {
    const files = new Set();
    for (const entry of page === 'signin' ? ['app.js', 'signin.js'] : ['app.js', 'frame.js', watch, 'pages/' + page + '.js']) walk(entry, files);
    out[page] = [...files];
  }
  console.log(JSON.stringify(out));
`, root.href], { encoding: 'utf8' }));

test('only the first page and shared modules start, including indirect imports and all render styles', () => {
  const routes = { '': 'chat', '#/chat/default/new': 'chat', '#/code/code': 'code', '#/code/build/example/new': 'code', '#/agents/profiles': 'agents', '#/agents': 'agents' };
  for (const [hash, page] of Object.entries(routes)) {
    const links = start(head, hash), prefix = '/app/v3/_b/' + build + '/';
    const js = links.filter(l => l.rel === 'modulepreload').map(l => l.href);
    assert.deepEqual(js.sort(), graph[page].map(f => prefix + f).sort(), hash);
    const styles = links.filter(l => l.as === 'style').map(l => l.href);
    const names = [...src('pages/' + page + '.js').matchAll(/(?:\.css\(|cssReady\(\w+,)\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
    assert.ok(names.length, page);
    assert.deepEqual(styles.sort(), Array.from(new Set(names), s => prefix + 'pages/' + s + '.css').sort(), hash);
    assert.deepEqual(links.filter(l => l.as === 'fetch').map(l => l.href), ['/ui/me']);
  }
  assert.doesNotMatch(head, /href="[^"]+\/signin.js"/);
  for (const hash of ['#/code/live', '#/code/settings', '#/agents/files', '#/reset/example', '#/invite/example'])
    assert.ok(!start(head, hash).some(l => l.as === 'style'), hash);
});

test('visitor hints stay public, the exact boot script survives custom branding, classic CSP is unchanged', () => {
  const policy = { 'content-security-policy': "default-src 'self'; script-src 'self'; base-uri 'none'" };
  assert.equal(pageSecurity(policy, '/old'), policy);
  for (const html of [form, head]) {
    const branded = brandPage('/', html, { name: 'Example </script>" & Co', mark: { path: 'M0 0' } });
    const hash = createHash('sha256').update(boot(branded)).digest('base64');
    assert.equal(pageSecurity(policy, '/')['content-security-policy'], policy['content-security-policy'].replace("script-src 'self'", "script-src 'self' 'sha256-" + hash + "'"));
    assert.ok(branded.indexOf('<script>') < branded.indexOf('rel="stylesheet"'));
  }
  assert.ok(!form.includes('<template'));
  for (const hash of ['#/code/build', '#/chat', '#/agents/profiles']) {
    const links = start(form, hash);
    assert.ok(!links.some(l => l.as === 'fetch' || l.as === 'style'));
    assert.deepEqual(links.filter(l => l.rel === 'modulepreload').map(l => l.href).sort(), graph.signin.map(f => '/app/v3/_b/' + build + '/' + f).sort());
  }
  for (const hash of ['#/reset/example', '#/invite/example']) assert.ok(!start(head, hash).some(l => l.as === 'fetch'));
});

test('both folds and widths are independent on reload, before CSS and the app module', () => {
  function reload(saved, hash = '#/chat', width = 1440) {
    const classes = [], style = {};
    const root = { classList: { add: key => classes.push(key) }, style: { setProperty(k, v) { style[k] = v; } } };
    start(head, hash, { root, width, storage: { getItem: k => saved[k] || null } });
    return { classes, style };
  }
  for (const menu of ['', '1']) for (const chats of ['', '1']) {
    const saved = { 'aq3-rail': menu, 'aq3-chats-folded': chats, 'aq3-side-w': '265', 'aq3-cx-list': '324' };
    const expected = { classes: [menu && 'rail', chats && 'chats-folded', 'has-chats'].filter(Boolean), style: { '--side-user': '265px', '--chats-user': '324px' } };
    for (const hash of ['', '#/chat/default/new', '#/code/code', '#/code/build/example/new']) {
      assert.deepEqual(reload(saved, hash, 1440), expected);
      assert.deepEqual(reload(saved, hash, 1280), expected);
    }
  }
  for (const hash of ['#/chat/manage', '#/code/build/manage', '#/code/build/example/project', '#/code/apps', '#/code/settings', '#/code/live', '#/agents/profiles'])
    assert.deepEqual(reload({}, hash).classes, [], hash);
  assert.deepEqual(reload({}, '#/chat', 640).classes, []);
  assert.deepEqual(reload({}, '#/chat', 641).classes, ['has-chats']);
  assert.deepEqual(reload({ 'aq3-side-w': '90', 'aq3-cx-list': '120' }).style, { '--side-user': '220px', '--chats-user': '240px' });
  assert.deepEqual(reload({ 'aq3-side-w': '500', 'aq3-cx-list': '500' }).style, { '--side-user': '420px', '--chats-user': '420px' });
  assert.deepEqual(reload({ 'aq3-side-w': '20px', 'aq3-cx-list': 'unset' }).style, {});
});

// Without the modules nothing else can speak. Runs the real head script against a page whose files never come.
function opening({ online = true, title = 'aqeelOS', store = new Map() } = {}) {
  const on = {}, body = [], page = { app: { hidden: true }, signin: { hidden: true } }, out = { reloads: 0, body, page, store };
  const element = tag => ({ tag, style: {}, kids: [], append(...k) { this.kids.push(...k); }, setAttribute(k, v) { this[k] = v; }, remove() { body.splice(body.indexOf(this), 1); } });
  const location = { hash: '', reload() { out.reloads++; } };
  const window = { innerWidth: 1440, addEventListener: (k, f) => { on[k] = f; }, removeEventListener: k => { delete on[k]; } };
  let tick, now = 1e6;
  runInNewContext(boot(head), { window, location, navigator: { onLine: online }, Date: { now: () => now }, setTimeout() {}, clearInterval() { tick = null; }, setInterval: f => { tick = f; return 1; },
    matchMedia: () => ({ matches: false }), localStorage: { getItem: () => null }, sessionStorage: store && { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    document: { title, body: { append: x => body.push(x) }, head: { append() {} }, documentElement: { classList: { add() {}, remove() {}, contains: () => false }, style: { setProperty() {} } }, createElement: element, getElementById: id => page[id] || null } });
  return Object.assign(out, { on, window, lose: target => on.error?.({ target }), wait: ms => { now += ms; tick?.(); }, words: () => body.flatMap(b => b.kids.map(k => k.textContent)).join(' | ') });
}
const script = { type: 'module', src: '/app/v3/app.js' }, sheet = { rel: 'stylesheet' };

test('a start file that does not come reloads the page once, then says so with a way to try again', () => {
  for (const lost of [script, sheet]) {
    const a = opening(); a.lose({ tagName: 'IMG' }); a.lose({ rel: 'modulepreload' });
    assert.equal(a.reloads, 0, 'a picture or a hint is no failed start');
    a.lose(lost); a.lose(lost);
    assert.equal(a.reloads, 1); assert.equal(a.words(), '');
    const b = opening({ store: a.store, title: 'Northwind' }); b.lose(lost);
    assert.equal(b.reloads, 0, 'never a loop');
    assert.match(b.words(), /^Northwind did not open \| .+ \| Try Again$/); assert.equal(b.body[0].role, 'alert');
    b.body[0].kids.at(-1).onclick(); assert.equal(b.reloads, 1);
  }
  const off = opening({ online: false }); off.lose(script);
  assert.equal(off.reloads, 0); assert.match(off.words(), /You are offline/);
  const blocked = opening({ store: null }); blocked.lose(script);
  assert.equal(blocked.reloads, 0, 'a page that cannot count its tries leaves the reload to the person'); assert.match(blocked.words(), /did not open/);
});

test('a file that somebody else added to the page is no failed start', () => {
  const foreign = [{ type: 'module', src: 'https://static.example.com/beacon.min.js/v1' }, { rel: 'stylesheet', href: 'chrome-extension://example/extra.css' }];
  for (const store of [new Map(), new Map([['aq3-again', 1e6]])]) for (const file of foreign) {
    const a = opening({ store }); a.lose(file); a.lose(file);
    assert.equal(a.reloads, 0); assert.equal(a.words(), '');
    a.wait(9500); assert.match(a.words(), /^Still opening aqeelOS/, 'the slow start is still watched');
    a.page.app.hidden = false; a.wait(250); assert.equal(a.words(), '');
  }
  // Our own files still count, by their full address too: that is how a browser gives it.
  for (const own of [{ type: 'module', src: 'https://os.example.com/app/v3/_b/0123456789ab/app.js' }, { rel: 'stylesheet', href: 'https://os.example.com/app/v3/_b/0123456789ab/pages/chat.css' }]) {
    const a = opening(); a.lose(own); assert.equal(a.reloads, 1);
  }
});

test('a slow start says it is still opening and gets out of the way by itself', () => {
  for (const part of ['app', 'signin']) {
    const a = opening(); a.wait(8000); assert.equal(a.words(), '');
    a.wait(1500); assert.match(a.words(), /^Still opening aqeelOS/); a.wait(5000); assert.equal(a.body.length, 1);
    a.page[part].hidden = false; a.wait(250);
    assert.equal(a.body.length, 0); assert.equal(a.on.error, undefined, 'a file that fails later belongs to the page that asked for it');
  }
});

test('a pending sign-out opens only the cover and never the slow startup dialog',()=>{
 const a=opening();a.page.signin.hidden=false;a.wait(10000);assert.equal(a.words(),'');
 const links=start(head,'#/code/build',{storage:{getItem:k=>k==='aq3-signing-out'?'one:1':null}});
 assert.ok(!links.some(l=>l.href==='/ui/me'));
});
