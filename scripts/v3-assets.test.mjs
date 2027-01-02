// A page already open across a deploy must never fetch today's module under yesterday's address.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import { computeBuildHash } from '../app/static-serve.mjs';
import { createWebAssets } from '../app/v3-assets.mjs';
import { v3For } from '../app/v2-page.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'aq-assets-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, 'app'), v3 = join(app, 'v3');
  function install(version, legacy = false) {
    mkdirSync(join(v3, 'pages'), { recursive: true });
    if (!legacy) writeFileSync(join(app, 'v3-assets.mjs'), '// new');
    writeFileSync(join(v3, 'pages', 'lazy.js'), version.repeat(1500));
    writeFileSync(join(v3, 'aqeelos.css'), "src:url('/app/v3/inter.woff2')");
    writeFileSync(join(v3, 'inter.woff2'), 'font');
    for (const name of ['index.html', 'data.json', 'hidden.mjs', '.hidden.js']) writeFileSync(join(v3, name), 'private');
  }
  const start = () => createWebAssets({ root, types: { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' },
    security: { 'x-content-type-options': 'nosniff' }, send(res, status, body, headers) { res.writeHead(status, headers); res.end(body); } });
  const switchTo = version => {
    const prev = join(root, '.prev');
    rmSync(prev, { recursive: true, force: true }); mkdirSync(prev);
    renameSync(app, join(prev, 'app')); install(version);
  };
  return { root, v3, install, start, switchTo };
}
async function request(server, name, headers = {}, method = 'GET') {
  const res = { req: { method, headers, url: '/app/v3/' + name }, writeHead(status, h) { this.status = status; this.headers = h; }, end(data) { this.data = data; } };
  await server.serveFile(res, 'app/v3/' + name);
  return res;
}
test('the outgoing server is pinned across the swap, a new server knows the previous files and rejects stale names', async t => {
  const { install, start, switchTo } = fixture(t);
  install('a'); const a = start(), old = '_b/' + a.BUILD + '/pages/lazy.js';
  assert.equal(a.BUILD, start().BUILD);
  switchTo('b'); const b = start(), now = '_b/' + b.BUILD + '/pages/lazy.js';
  assert.notEqual(a.BUILD, b.BUILD);
  for (const server of [a, b]) assert.equal((await request(server, old)).data.toString(), 'a'.repeat(1500));
  assert.equal((await request(b, now)).data.toString(), 'b'.repeat(1500));
  switchTo('c'); const c = start();
  for (const name of [old, '_b/notarelease/pages/lazy.js']) {
    const r = await request(c, name);
    assert.equal(r.status, 410); assert.equal(r.headers['cache-control'], 'no-store');
  }
  for (const name of ['index.html', 'data.json', '.hidden.js', 'hidden.mjs', 'pages/../hidden.mjs', 'missing.js']) {
    const r = await request(c, '_b/' + c.BUILD + '/' + name);
    assert.equal(r.status, 404); assert.equal(r.headers['cache-control'], 'no-store');
  }
  assert.equal((await request(c, 'pages/lazy.js')).headers['cache-control'], 'no-cache');
});
test('an old tab from before this change keeps the original stamped path', async t => {
  const { root, install, start, switchTo } = fixture(t);
  install('v', true); const old = computeBuildHash(root);
  switchTo('w'); const app = start();
  assert.equal((await request(app, '_b/' + old + '/pages/lazy.js')).data.toString(), 'v'.repeat(1500));
});
test('the font, stylesheet and modules share a build, compressed variants and conditional GETs retain their headers', async t => {
  const { install, start, v3 } = fixture(t);
  install('z'); const a = start(), pref = '_b/' + a.BUILD + '/';
  assert.ok((await v3For('/', a.BUILD)).includes('href="/app/v3/' + pref + 'inter.woff2"'));
  assert.match((await request(a, pref + 'aqeelos.css')).data.toString(), /url\('\.\/inter\.woff2'\)/);
  writeFileSync(join(v3, 'inter.woff2'), 'other');
  assert.notEqual(start().BUILD, a.BUILD);
  assert.equal((await request(a, pref + 'inter.woff2')).data.toString(), 'font');
  for (const [enc, decode] of [['br', brotliDecompressSync], ['gzip', gunzipSync]]) {
    const path = pref + 'pages/lazy.js', headers = { 'accept-encoding': enc };
    const [r, concurrent] = await Promise.all([request(a, path, headers), request(a, path, headers)]);
    assert.equal(concurrent.data, r.data, 'one compressed buffer for both requests');
    assert.equal(decode(r.data).toString(), 'z'.repeat(1500));
    assert.equal(r.headers['content-encoding'], enc); assert.equal(r.headers.vary, 'Accept-Encoding');
    assert.equal(r.headers['cache-control'], 'public, max-age=31536000, immutable');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal((await request(a, path, headers, 'HEAD')).data, undefined);
    assert.equal((await request(a, path, { ...headers, 'if-none-match': r.headers.etag })).status, 304);
  }
});
test('a page left from a build that is gone gets a start file that reloads it, never code of another build', async t => {
  const { install, start, v3 } = fixture(t);
  install('q'); writeFileSync(join(v3, 'app.js'), 'today'); const a = start();
  const r = await request(a, '_b/0123456789ab/app.js');
  assert.equal(r.status, 200); assert.equal(r.headers['cache-control'], 'no-store'); assert.equal(r.headers['content-type'], 'text/javascript');
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.match(r.data.toString(), /location\.reload\(\)/); assert.doesNotMatch(r.data.toString(), /today/);
  assert.equal((await request(a, '_b/0123456789ab/app.js', {}, 'HEAD')).data, undefined);
  assert.equal((await request(a, '_b/' + a.BUILD + '/app.js')).data.toString(), 'today');
  for (const name of ['0123456789ab/frame.js', '0123456789ab/aqeelos.css', '0123456789ab/pages/app.js', 'x/app.js']) assert.equal((await request(a, '_b/' + name)).status, 410, name);
});
