// One press does one thing, once (audit, 25 Dec 2026): a save changes only what was pressed, Reconnect never sends a message a second
// time, Stop All asks each engine once. The functions are taken out of the pages as they are and run with a stand-in engine.
// That every visit draws in a new page element (the other half of "a press acts twice") is checked in a browser: v3-page-check.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pagesOf } from './v3-page-check.mjs';

const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cut = (s, from, to) => { const i = s.indexOf(from), j = s.indexOf(to, i); assert.ok(i > 0 && j > i, 'not found: ' + from); return s.slice(i, j + to.length); };

test('Settings: a save reads the settings again and changes one thing, one save after the other', async () => {
  const code = cut(src('pages/settings.js'), '  let line = Promise.resolve();', '    if (ag === agent) C = c;\n  }));');
  let box = { a: 1, b: 1 }; const log = [];
  const A = { h: async (p, ag, o = {}) => { await new Promise(r => setTimeout(r, 5)); if (o.method === 'PUT') { log.push('put'); box = structuredClone(o.body.config); return {}; } log.push('get' + (o.fresh ? ' fresh' : '')); return structuredClone(box); } };
  const put = Function('A', `let agent='x', C={a:1,b:1};\n${code}\nreturn put;`)(A);
  box.b = 7; // changed in another place after this page was opened
  await Promise.all([put('x', c => { c.a = 2; }), put('x', c => { c.c = 3; })]);
  assert.deepEqual(box, { a: 2, b: 7, c: 3 }, 'nothing changed elsewhere is undone');
  assert.deepEqual(log, ['get fresh', 'put', 'get fresh', 'put'], 'never two at once');
});

test('Settings: a save that fails does not block the next one', async () => {
  const code = cut(src('pages/settings.js'), '  let line = Promise.resolve();', '    if (ag === agent) C = c;\n  }));');
  let n = 0; const A = { h: async (p, ag, o = {}) => { if (o.method === 'PUT' && !n++) throw new Error('refused'); return {}; } };
  const put = Function('A', `let agent='x', C={};\n${code}\nreturn put;`)(A);
  await assert.rejects(put('x', () => {}), /refused/); await put('x', () => {}); assert.equal(n, 2);
});

function chat({ saved, items, down = false }) {
  const code = cut(src('pages/chat-thread.js'), '  async function reconnect() {', '\n  }\n'), did = [];
  const C = { items, run: null, limit: 50 }, A = { api: async () => ({ live: false }), qs: x => x, toast: t => did.push('says ' + t.slice(0, 18)) };
  const f = Function('C', 'A', 'agent', 'sid', 'ctx', 'r', 'toItems', 'fetchMsgs', 'follow', 'load', 'go', code + '\nreturn reconnect;');
  return { did, run: f(C, A, 'a', 's', {}, { alive: () => true }, m => m, async () => { if (down) throw new Error('offline'); return { messages: saved }; }, () => did.push('follow'), () => did.push('load'), m => did.push('send ' + m.text)) };
}
const U = text => ({ k: 'u', text }), NET = { k: 'a', error: { kind: 'net' } };
test('Reconnect: a message that arrived is shown, one that did not is sent, and an unread chat sends nothing', async () => {
  const a = chat({ saved: [U('hi'), { k: 'a' }], items: [U('hi'), { ...NET }] }); await a.run(); assert.deepEqual(a.did, ['load']);
  const b = chat({ saved: [], items: [U('hi'), { ...NET }] }); await b.run(); assert.deepEqual(b.did, ['send hi']);
  // the same words twice: the first is saved, the second is not
  const c = chat({ saved: [U('go on'), { k: 'a' }], items: [U('go on'), { k: 'a' }, U('go on'), { ...NET }] }); await c.run(); assert.deepEqual(c.did, ['send go on']);
  const d = chat({ saved: [], items: [U('hi'), { ...NET }], down: true }); await d.run(); assert.deepEqual(d.did, ['says Still cannot reach']);
});

test('Stop All asks each engine once', () => {
  const s = src('pages/box-running.js'), code = cut(s, 'const engines = new Set(', ': a; }));');
  const st = { default: { gateway_shared_with: ['default', 'b'] }, b: { gateway_shared_with: ['default', 'b'] }, c: {}, d: null };
  assert.deepEqual([...Function('on', 'st', code + '\nreturn engines;')(['default', 'b', 'c', 'd'], st)], ['default', 'c', 'd']);
  assert.match(s, /\[\.\.\.engines\]\.map\(a => A\.h\('\/gateway\/stop'/);
});

test('the page check reads every page from the menu', () => {
  const l = pagesOf(src('app.js'));
  assert.ok(l.length >= 34, l.length + ' pages'); for (const p of ['chat', 'system/settings', 'box/overview', 'help']) assert.ok(l.includes(p), p);
  assert.match(fs.readFileSync(new URL('../.github/workflows/tests.yml', import.meta.url), 'utf8'), /node scripts\/v3-page-check\.mjs/);
  assert.match(fs.readFileSync(new URL('./box-check.sh', import.meta.url), 'utf8'), /BASE=http:\/\/127\.0\.0\.1:4402 PWFILE=\$D\/pw timeout 900 nice -n 5 node scripts\/v3-page-check\.mjs/);
});

// 27 Dec 2026: a page left before it was ready never got its leave(), so its timers and listeners went on until the app was closed
test('a page left before it was ready is stopped when it gets there, and the page you are on keeps its own', async () => {
  const body = cut(src('app.js'), '  const draw = async () => {', '\n  };');
  const run = (alive, leave) => { const cur = { leave: null }; return new Function('mod', 'A', 'r', 'page', 'cur', 'loader', 'failHtml', 'def', body + '; return draw();')({ render: async () => leave }, {}, { alive: () => alive }, {}, cur, { done() {} }, () => '', { label: '' }).then(() => cur); };
  const got = []; const mine = late => got.push(late);
  assert.equal((await run(true, mine)).leave, mine); assert.deepEqual(got, [], 'the page you are on runs on');
  assert.equal((await run(false, mine)).leave, null); assert.deepEqual(got, [true], 'stopped once, and told that it is late');
  assert.equal((await run(false, undefined)).leave, null);
});
test('the chat is drawn again when the window crosses the phone\'s width, and a late stop leaves the next page alone', () => {
  const chat = src('pages/chat.js');
  assert.match(chat, /turned = \(\) => \{ if \(r\.alive\(\)\) A\.redraw\(\); \}; mq\.addEventListener\('change', turned\)/);
  assert.match(chat, /return late => \{\n    mq\.removeEventListener\('change', turned\);\n.*chat && chat\.leave\(\); if \(late\) return; screenContext\(null\)/);
});
