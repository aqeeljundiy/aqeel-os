// 28 Dec 2026: an install can hand out the desktop app under its own name. The aqeelOS apps people already have must never be given
// that installer as their update, and an install without a build of its own answers exactly as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { createNamedApp } from '../app/named-app.mjs';
import { createInstructionsRoutes } from '../app/instructions-routes.mjs';
import { createConnectedRoutes } from '../app/connected-routes.mjs';
import { createBrand } from '../app/brand.mjs';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0 Safari/537.36', OLD_APP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) aqeelos-desktop/1.0.9 Chrome/140.0.0.0 Electron/44.5.1 Safari/537.36';
function install(app) {
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aq-named-')), dir = path.join(DATA, 'desktop', 'named');
  if (app) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify(app)); fs.writeFileSync(path.join(dir, 'windows.exe'), 'the installer'); }
  return DATA;
}
const APP = { id: 'example-os', name: 'Example OS', windows: '1.0.10' };
async function ask(DATA, url, ua) {
  const namedApp = createNamedApp({ DATA }), send = (res, c, o) => { res.status = c; res.json = o; };
  const deps = { DATA, namedApp, send, security: {}, DESKTOP_RELEASES: 'https://releases.example', localAppVersions: async () => ({}), releaseAppVersions: async () => ({ mac: '1.0.9', windows: '1.0.9' }), newerApp: (a, b) => !!a && !b, users: { isAdmin: () => false } };
  let body = ''; const res = new Writable({ write(c, e, n) { body += c; n(); } }); res.writeHead = (c, h) => { res.status = c; res.headers = h; };
  const u = new URL(url, 'https://ai.example'), req = { method: 'GET', headers: { 'user-agent': ua } }, make = u.pathname.endsWith('app-version') ? createConnectedRoutes : createInstructionsRoutes;
  const h = make(deps);
  const done = new Promise(r => res.on('finish', r)); await h(req, res, u.pathname, u, { id: 'u1' });
  if (res.status === 200 && !res.json) await done; return { status: res.status, json: res.json, headers: res.headers, body };
}

test('a browser gets the build under the install\'s own name', async () => {
  const D = install(APP), r = await ask(D, '/ui/code/download/windows', BROWSER);
  assert.equal(r.status, 200); assert.equal(r.body, 'the installer'); assert.match(r.headers['content-disposition'], /filename="Example OS Setup\.exe"/);
  assert.deepEqual((await ask(D, '/ui/code/download/windows?check=1', BROWSER)).json, { ok: true });
});

test('an aqeelOS app that updates itself still gets the aqeelOS release, never the other program', async () => {
  const D = install(APP), r = await ask(D, '/ui/code/download/windows', OLD_APP);
  assert.equal(r.status, 302); assert.equal(r.headers.location, 'https://releases.example/aqeelOS-Setup.exe');
  assert.deepEqual((await ask(D, '/ui/code/app-version', OLD_APP)).json, { mac: '1.0.9', windows: '1.0.9' });
});

test('the named app is told about its own versions only', async () => {
  const D = install(APP), ua = OLD_APP.replace('aqeelos-desktop', 'example-os');
  assert.deepEqual((await ask(D, '/ui/code/app-version?app=example-os', ua)).json, { windows: '1.0.10' });
  assert.equal((await ask(D, '/ui/code/download/windows?app=example-os', ua)).body, 'the installer');
  assert.deepEqual((await ask(D, '/ui/code/app-version?app=another-os', ua)).json, {}); assert.equal((await ask(D, '/ui/code/download/windows?app=another-os', ua)).status, 404);
  assert.deepEqual((await ask(install(), '/ui/code/app-version?app=example-os', ua)).json, {});
});

test('a system without a build of its own, and an install without any, answer as before', async () => {
  assert.equal((await ask(install(APP), '/ui/code/download/mac', BROWSER)).headers.location, 'https://releases.example/aqeelOS.dmg');
  assert.equal((await ask(install(), '/ui/code/download/windows', BROWSER)).status, 302);
});

test('app.json with a wrong name, id or version is not used', async () => {
  for (const x of [{ ...APP, id: 'aqeelos' }, { ...APP, id: '../x' }, { ...APP, name: 'a"b' }, { ...APP, name: 'x'.repeat(40) }, { ...APP, windows: 'new' }]) assert.equal(await createNamedApp({ DATA: install(x) }).info(), null, JSON.stringify(x));
});

test('the page knows its own app, and its link and words follow', async () => {
  const D = install(APP), b = createBrand({ DATA: D, ownApp: createNamedApp({ DATA: D }).page }); assert.equal(await b.page(), null); await b.setName('Example OS');
  assert.deepEqual((await b.page()).app, { id: 'example-os', os: ['windows'] });
  assert.match(read('app/v3/pages/code-api.js'), /aqDesktop\?\.port === 4331 \? 4331 : 4321/); assert.match(read('app/v3/pages/code-ui.js'), /openApp = `\$\{LINK\}:\/\/code`/); assert.match(read('app/v3/pages/code-ui.js'), /OWN_APP && !BRAND\.app\.os\.includes\(os\) \? ''/, 'no button for a system it is not made for');
  assert.match(read('app/server.mjs'), /frame-src [^;]*http:\/\/127\.0\.0\.1:4331 /, 'the page may show the second Code');
});
