// 27 Dec 2026, the owner: "for a hello it should be fast", "idk why its slow". Opening the app took 7 s after an update: the browser found
// its files layer by layer and the page asked for its first three reads one after the other; for minutes after each restart some 30 usage
// reports kept the engine busy; and a sent message was not drawn until the engine had made the chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { v3For, v3Modules } from '../app/v2-page.mjs';
import { createUsage } from '../app/usage.mjs';
import { createSystemRoutes } from '../app/system-routes.mjs';
import { swr, limiter } from '../app/swr.mjs';
const src = f => readFileSync(new URL('../app/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('the page names every file it needs for a chat, once, under its build address', async () => {
  const h = await v3For('/', 'b1'), pre = [...h.matchAll(/rel="modulepreload" href="\/app\/v3\/_b\/b1\/([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(pre).size, pre.length, 'no file twice');
  for (const f of pre) assert.ok(existsSync(new URL('../app/v3/' + f, import.meta.url)), f);
  // everything a named file imports at once is named too, so no file is found late
  for (const f of pre) for (const m of src('v3/' + f).matchAll(/^(?:import|export)\b[^;()]*?['"](\.[^'"]+\.js)['"]/gm)) {
    const at = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])); assert.ok(pre.includes(at), f + ' needs ' + at);
  }
  for (const f of ['app.js', 'frame.js', 'pages/chat.js', 'pages/chat-thread.js']) assert.ok(pre.includes(f), f);
  assert.deepEqual(v3Modules('a.js', f => ({ 'a.js': "import { x } from './p/b.js';\nimport './c.js';\nconst l = () => import('./late.js');", 'p/b.js': "export { y } from '../c.js';", 'c.js': "import './a.js'" }[f] || '')), ['a.js', 'p/b.js', 'c.js']);
});

test('the first three reads go out together for someone who was here before', () => {
  const start = src('v3/app.js').split('async function start()')[1];
  assert.ok(start.indexOf('ids0 = was && ahead(readIds())') < start.indexOf("me = await A.api('/ui/me')"));
  assert.doesNotMatch(start, /fetch\('\/auth\/me'/, 'one question less');
  assert.match(start, /if \(e\.status === 401\) \{ noAgent\(\);/, 'signed out still opens the sign-in page and forgets the last agent');
});

test('a sent message is drawn before the engine has made the chat, and taken back when it cannot', () => {
  const go = src('v3/pages/chat-thread.js').split('async function go(p, accepted) {')[1].split('async function readStream')[0];
  assert.match(go, /rn\.conn = 'live'; accepted\?\.\(\);/);
  assert.ok(go.indexOf('draw();') > 0 && go.indexOf('draw();') < go.indexOf("A.g('/api/sessions', agent"));
  assert.match(go, /rn\.done = true; C\.run = null; C\.items = C\.items\.filter\(it => !put\.includes\(it\)\)/);
  assert.match(go, /comp\.setText\(p\.text\); return;/);
});

test('usage reports survive a restart, and only missing ones are read, one after the other', async t => {
  let n = 0, now = 0, most = 0;
  const srv = createServer((q, r) => { n++; most = Math.max(most, ++now); setTimeout(() => { now--; r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ read: n })); }, 15); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const dir = mkdtempSync(path.join(os.tmpdir(), 'aq-use-'));
  t.after(() => { srv.closeAllConnections?.(); srv.close(); rmSync(dir, { recursive: true, force: true }); });
  const url = 'http://127.0.0.1:' + srv.address().port, make = () => createUsage(url, 't', dir, { saveMs: 10 });
  const a = make(); await a.warm(['one', 'two'], 0); assert.equal(n, 6); assert.equal(most, 1, 'one at a time');
  const saved = () => { try { return Object.keys(JSON.parse(readFileSync(path.join(dir, 'usage-reports.json'), 'utf8'))).length; } catch { return 0; } };
  for (let i = 0; i < 100 && saved() < 6; i++) await sleep(20);
  assert.equal(saved(), 6);
  const b = make(); await b.warm(['one', 'two', 'three'], 0); assert.equal(n, 9, 'only the new agent was read');
  assert.ok((await b.report('usage', 'one', 7)).read <= 6, 'answered from the copy');
  assert.match(src('server.mjs'), /usage\.warm\(\[\.\.\.await listAgents\(\)/);
});

// 27 Dec 2026: an older rule caught this address first and answered "not found", so a paused agent showed as an alarm and Stop was never offered
test('the question which agents are paused gets past the people pages, and everything about people still goes there', async () => {
  const seen = [], h = createSystemRoutes({ users: { isAdmin: () => true, api: async (u, req, res, p) => { seen.push(p); } }, send: () => {} });
  assert.notEqual(await h({ method: 'GET', headers: {} }, {}, '/ui/agents/paused', { id: 'o' }, new URLSearchParams()), true); assert.deepEqual(seen, []);
  for (const p of ['/ui/agents', '/ui/me', '/ui/people']) assert.equal(await h({ method: 'GET', headers: {} }, {}, p, { id: 'o' }, new URLSearchParams()), true);
  assert.deepEqual(seen, ['/ui/agents', '/ui/me', '/ui/people']);
});
test('an old agent status waits a moment for the new one, then shows the last one; never more than three reads at a time', async () => {
  const st = swr({ fresh: 5, cap: 40 }), run = limiter(3); let now = 0, most = 0;
  const read = (v, ms) => () => run(async () => { most = Math.max(most, ++now); await sleep(ms); now--; return v; });
  assert.equal(await st.get('a', read('off', 1)), 'off');
  assert.equal(await st.get('a', read('on', 5), { force: true, partial: () => 'off' }), 'on', 'a quick engine: the new answer');
  assert.equal(await st.get('a', read('busy', 200), { force: true, partial: () => 'on' }), 'on', 'a slow engine: the last answer'); await sleep(250); assert.equal(st.peek('a').v, 'busy');
  await Promise.all(Array.from({ length: 12 }, (_, i) => st.get('x' + i, read(i, 10)))); assert.equal(most, 3);
  assert.match(src('server.mjs'), /Date\.now\(\)-hit\.t>60e3\?\{force:true,partial:\(\)=>hit\.v\}/); assert.match(src('server.mjs'), /const read=\(\)=>engineReads\(\(\)=>fetch\(DASH\.origin\+'\/api\/status'/);
});
