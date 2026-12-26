// 27 Dec 2026, the owner: "for a hello it should be fast", "idk why its slow". Opening the app took 7 s after an update: the browser found
// its files layer by layer and the page asked for its first three reads one after the other; and a sent message was not drawn until the
// engine had made the chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { v3For, v3Modules } from '../app/v2-page.mjs';
const src = f => readFileSync(new URL('../app/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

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
  const go = src('v3/pages/chat-thread.js').split('async function go(p) {')[1].split('async function readStream')[0];
  assert.ok(go.indexOf('draw();') > 0 && go.indexOf('draw();') < go.indexOf("A.g('/api/sessions', agent"));
  assert.match(go, /rn\.done = true; C\.run = null; C\.items = C\.items\.filter\(it => !put\.includes\(it\)\)/);
  assert.match(go, /comp\.setText\(p\.text\); return;/);
});
