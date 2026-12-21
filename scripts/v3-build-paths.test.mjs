// 21 Dec 2026, after round 5's first go-live: two reasons the live box still showed "kirimdev-<id>" chat titles.
// 1. Cloudflare turns the box's no-cache on .js into max-age=14400. app.js got ?v=BUILD but imports its pages by relative address,
//    so round 5's app.js ran with round 4's pages/chat.js. The build now goes in the path, so every relative import carries it.
// 2. Chat names came only from hashes of numbers still in Kirimdev's st.known (about 1 chat in 10 on the box). Every Kirimdev
//    thread's first message names the customer's number, so that is read and matched to the known name.
// Each test fails if its change is undone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { v3For } from '../app/v2-page.mjs';
import { createStaticServe } from '../app/static-serve.mjs';
import { namesFromChats, firstMessages } from '../app/kirimdev-agent.mjs';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('/v3 loads its files from a build path, so every relative import carries the build', async () => {
  const h = await v3For('/v3', 'b1c2d3e4f5a6');
  assert.ok(h.includes('src="/app/v3/_b/b1c2d3e4f5a6/app.js"'), 'app.js under the build path');
  assert.ok(h.includes('/app/v3/_b/b1c2d3e4f5a6/aqeelos.css"'), 'the stylesheet under the build path');
  assert.doesNotMatch(h, /\/app\/v3\/[\w./-]+\.js\?v=/, 'no ?v= that relative imports would drop');
});

test('the server serves a build path as the plain file, cached for good', async () => {
  assert.match(read('app/server.mjs'), /if\(p\.startsWith\('\/app\/'\)\)return serveFile\(res,p\.slice\(1\)\);/, 'every /app/ address reaches serveFile');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aq-v3b-'));
  fs.mkdirSync(path.join(d, 'app', 'v3', 'pages'), { recursive: true });
  fs.writeFileSync(path.join(d, 'app', 'v3', 'pages', 'chat.js'), 'export const x = 1;\n');
  const out = { headers: {}, req: { method: 'GET', url: '/app/v3/_b/b1c2d3e4f5a6/pages/chat.js', headers: {} } };
  out.writeHead = (c, h) => { out.status = c; out.headers = h || {}; }; out.end = () => {};
  const serve = createStaticServe({ root: d, types: { '.js': 'text/javascript' }, security: {}, legalFill: t => t, ownerContact: '', send: (r, c) => r.writeHead(c) });
  await serve(out, 'app/v3/_b/b1c2d3e4f5a6/pages/chat.js');
  assert.equal(out.status, 200);
  assert.match(out.headers['cache-control'], /immutable/);
  const plain = { ...out, req: { method: 'GET', url: '/app/v3/pages/chat.js', headers: {} } };
  plain.writeHead = (c, h) => { plain.status = c; plain.headers = h || {}; };
  await serve(plain, 'app/v3/pages/chat.js');
  assert.equal(plain.headers['cache-control'], 'no-cache', 'an address without a build is still asked again');
});

test('a Kirimdev chat is named from the number in its first message, local form included', () => {
  const T = c => 'kirimdev-' + c.repeat(64);
  const rows = [
    { title: T('a'), q: 'WHATSAPP CHAT with a customer. You are Sana for Shop. Customer WhatsApp number: 0800000001 (use it for the phone field)' },
    { title: T('b'), q: 'WHATSAPP CHAT with a customer. Customer WhatsApp number: 62800000002 (use it)' },
    { title: T('c'), q: 'no number here' },
    { title: 'local-' + 'd'.repeat(64), q: 'Customer WhatsApp number: 0800000003' },
  ];
  const known = { 'sana|62800000001': { name: 'Budi' } };
  const m = namesFromChats(rows, known, 'sana', { localPrefix: { country: '+62', local: '0' } });
  assert.deepEqual(m[T('a')], { name: 'Budi', phone: '62800000001' });
  assert.deepEqual(m[T('b')], { name: '', phone: '62800000002' });
  assert.equal(m[T('c')], undefined);
  assert.equal(Object.keys(m).length, 2, 'only Kirimdev threads with a number');
});

test('the first person message of each Kirimdev thread is read from the engine database, read only', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aq-kdb-')), 'state.db');
  const db = new DatabaseSync(f);
  db.exec("create table sessions(id text, title text); create table messages(id integer primary key, session_id text, role text, content text);");
  const t = 'kirimdev-' + 'e'.repeat(64);
  db.exec(`insert into sessions values('s1','${t}'),('s2','A chat in this app');
    insert into messages(session_id,role,content) values('s1','assistant','hi'),('s1','user','Customer WhatsApp number: 62800000004 first'),('s1','user','second'),('s2','user','x');`);
  db.close();
  const rows = await firstMessages(f);
  assert.deepEqual(rows.map(r => ({ ...r })), [{ title: t, q: 'Customer WhatsApp number: 62800000004 first' }]);
});

test('the names answer reads every thread first, then the known hashes, then the saved names', () => {
  const k = read('app/kirimdev.mjs');
  assert.match(k, /v\[agent\]=namesFromChats\(await firstMessages\(db\)\.catch\(\(\)=>\[\]\),st\.known\|\|\{\},agent,line\)/);
  assert.ok(k.indexOf('for(const [a,m] of Object.entries(firstCache.v))') < k.indexOf("for(const [rk,k] of Object.entries(st.known||{}))"));
});
