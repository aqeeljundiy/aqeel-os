// Round 9 merge fixes (21 Dec 2026), each found by two lanes or the checker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const read = p => readFileSync(new URL('../app/v3/' + p, import.meta.url), 'utf8');

test('a logo inside a menu keeps its size: the menu label rule skips .chl (logos had stretched into wide bars)', () => {
  assert.match(read('aqeelos.css'), /\.pop-item > span:not\(\.two\):not\(\.av\):not\(\.chl\) \{ flex: 1;/);
});

test('Connections uses its own class names, so Chat styles that stay loaded never reach it (493 px page at 375 after a chat)', () => {
  const chatCss = readdirSync(new URL('../app/v3/pages/', import.meta.url)).filter(f => /^chat.*\.css$/.test(f)).map(f => read('pages/' + f)).join('\n');
  const chatClasses = new Set(chatCss.match(/\.cx-[a-z0-9-]+/g).map(c => c.slice(1)));
  const used = [...read('pages/logins.js').matchAll(/class="([^"$]*)/g)].flatMap(m => m[1].split(/\s+/)).filter(Boolean);
  assert.deepEqual(used.filter(c => chatClasses.has(c)), []);
  assert.match(read('pages/logins.js'), /class="cn-note"/);
});
