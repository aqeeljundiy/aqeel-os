// Round 11 (owner, 22 Dec 2026: "Why is the margin and padding for both pages different? I think I'm seeing this across the
// whole UI system", and on the two search boxes: "I like the one on agents better"). Boards "Apps9 aqeelOS R11 One Look".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = read('aqeelos.css');

test('leaving Chat keeps its layout, top bar and title until the next page clears it', () => {
  const app = read('app.js'), chat = read('pages/chat.js');
  assert.match(chat, /if \(!A\._chatHop\) A\._afterClear = \(\) => html\.classList\.remove\('cx-on', 'cx-thread'\);/);
  assert.doesNotMatch(chat, /if \(!A\._chatHop\) html\.classList\.remove/, 'the layout is dropped before the next page is ready again');
  const swap = app.slice(app.indexOf('const swapNow = () => {'), app.indexOf('const def = r.page || r.sec;'));
  assert.match(swap, /classList\.toggle\('full'/);
  assert.match(swap, /if \(!chatHop\) \{ A\.bar\(''\); A\.crumb\(\); \}/);
  assert.match(swap, /const undo = A\._afterClear; A\._afterClear = null; if \(undo\) undo\(\);/);
  const head = app.slice(app.indexOf('async function render() {'), app.indexOf('const swapNow = () => {'));
  assert.doesNotMatch(head, /A\.bar\(''\)|classList\.toggle\('full'/, 'the old page loses its bar or layout before it is cleared');
  assert.match(app, /page\.innerHTML = ''; if \(onClear\) onClear\(\); \};/);
  assert.match(app, /else \{ page\.innerHTML = ''; swapNow\(\); \}\n  scrollTo\(0, 0\);/);
});

test('swapPage runs the clear step once, at the moment the old page goes', async () => {
  const app = read('app.js');
  const src = app.slice(app.indexOf('const SWAP_WAIT'), app.indexOf('// ---------- render the current page'));
  let n = 0; const page = { innerHTML: 'old' };
  const ctx = { document: { documentElement: { dataset: {} }, visibilityState: 'visible', addEventListener() {}, removeEventListener() {},
    startViewTransition: cb => { const done = Promise.resolve().then(cb); return { ready: Promise.resolve(), finished: done, updateCallbackDone: done, skipTransition() {} }; } },
    setTimeout, clearTimeout, Promise };
  vm.runInNewContext(src + '\nthis.swapPage = swapPage;', ctx);
  await ctx.swapPage(page, '', () => true, () => { n++; assert.equal(page.innerHTML, '', 'the clear step runs after the old page is gone'); });
  assert.equal(n, 1);
});

test('one search box: the bordered Agents look, 36 high on a computer and 44 on a phone, Chat included', () => {
  assert.match(css, /\.search \{ display: flex; align-items: center; gap: 8px; flex: 1 1 220px; max-width: 320px; height: 36px;/);
  assert.match(css, /\.btn, \.vw, \.flt, \.search \{ height: 44px; \}/);
  const chat = read('pages/chat.css');
  assert.match(chat, /\.cx-lt \.search \{ max-width: none; flex: 1; min-width: 0; \}/);
  assert.doesNotMatch(chat, /\.cx-lt \.search \{[^}]*(background|box-shadow: none)/, 'the chat search has its own look again');
});

test('two button sizes with dark words: regular 32 and small 28 with 12 px words and 12 px of room', () => {
  assert.match(css, /\.btn \{[^}]*height: 32px; padding: 0 12px;[^}]*font-size: 13px; color: var\(--ink\);/);
  assert.match(css, /\.btn-sm \{ height: 28px; padding: 0 12px; font-size: 12px; gap: 6px; \}/);
  assert.match(css, /\.card-head \.btn \{ height: 28px; padding: 0 12px; font-size: 12px; gap: 6px; \}\n@media \(max-width: 640px\) \{ \.card-head \.btn \{ height: 44px; font-size: 13px; \} \}/);
  for (const f of ['abilities.css', 'agents.css', 'automations.css', 'chat.css', 'help.css', 'models.css']) {
    const s = read('pages/' + f);
    for (const m of s.matchAll(/^[^@\n]*\.btn-sm[^{\n]*\{[^}]*height: 28px[^}]*\}/gm)) assert.match(m[0], /padding: 0 12px/, f + ': ' + m[0]);
  }
});

test('inputs and pickers 36 high; icon buttons 32 and square on a computer, 44 on a phone', () => {
  assert.match(read('pages/agents.css'), /\.ag-sort \.input \{ height: 36px; width: auto; font-size: 14px; \}/);
  assert.match(read('pages/system.css'), /\.sy-fixgrid \.input \{ height: 36px; \}/);
  assert.match(read('pages/automations.css'), /\.au-kb-nav \{ width: 32px; height: 32px; border-radius: var\(--r-btn\);/);
  assert.match(read('pages/agents.css'), /\.ag-ftbl td:last-child \.icbtn, \.ag-tile-t \.icbtn \{ margin: -2px -8px -2px 0; \}/);
  assert.match(read('pages/abilities.css'), /@media \(max-width: 640px\) \{ \.pl-tbl td:last-child \.icbtn \{ width: 44px; height: 44px; \} \}/);
});

test('on a phone every table head is 44 high', () => {
  const phone = css.slice(css.indexOf('/* phones: every control a thumb can hit'), css.indexOf('/* phones: every control a thumb can hit') + 700);
  assert.match(phone, /  \.tbl th \{ height: 44px; \}/);
});

test('on a phone a folder row keeps its name: only the fold button spans the row, its "⋯" stays 44 square', () => {
  const phone = css.slice(css.indexOf('/* round 10 (21 Dec 2026, checker lane E)'));
  assert.match(phone, /\.tbl tr\.grp button \{ height: 44px; width: 100%; \}\n[^\n]*\n[^\n]*\n  \.tbl tr\.grp \.icbtn \{ width: 44px; flex: none; \}/);
});
