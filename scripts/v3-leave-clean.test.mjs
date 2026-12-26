// Leaving a page and turning the screen (27 Dec 2026, found on the live app): what a page started must end with it, also when you left
// before it was ready, and the chat follows the window's width. The functions are taken out of the pages as they are.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cut = (s, from, to) => { const i = s.indexOf(from), j = s.indexOf(to, i); assert.ok(i > 0 && j > i, 'not found: ' + from); return s.slice(i, j + to.length); };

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
