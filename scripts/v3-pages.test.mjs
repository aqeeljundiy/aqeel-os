// aqeelOS v3 (21 Dec 2026): every page the menu names has its module, each module draws with render(A, r, el), and every
// old address (MOVED) lands on a page that exists. A page missing from app/v3/pages would open as "Could not load".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3');
const app = readFileSync(path.join(root, 'app.js'), 'utf8');
const mods = [...app.matchAll(/import\('\.\/pages\/([\w-]+)\.js'\)/g)].map(m => m[1]);

test('the menu names pages', () => { assert.ok(mods.length >= 34, `only ${mods.length} page modules named`); });

test('every page module exists and exports render', () => {
  for (const m of new Set(mods)) {
    const f = path.join(root, 'pages', m + '.js');
    assert.ok(existsSync(f), `app/v3/pages/${m}.js is missing`);
    assert.match(readFileSync(f, 'utf8'), /export (async )?function render\s*\(/, `${m}.js has no render(A, r, el)`);
  }
});

test('the AI box is its own section with its seven pages', () => {
  const box = app.slice(app.indexOf("{ id: 'box'"), app.indexOf("{ id: 'system'"));
  for (const id of ['overview', 'running', 'updates', 'backups', 'maintenance', 'access', 'console']) assert.match(box, new RegExp(`id: '${id}'`), `AI box has no ${id} page`);
});

test('old addresses land on pages that exist', () => {
  const moved = JSON.parse(app.match(/const MOVED = (\{[^}]*\})/)[1].replace(/'/g, '"'));
  assert.equal(moved['system/host'], 'box/overview');
  const ids = new Set([...app.matchAll(/\{ id: '([\w-]+)', label/g)].map(m => m[1]));
  // the first two parts name the page; what follows (code/build/from) belongs to that page
  for (const [from, to] of Object.entries(moved)) for (const part of to.split('/').slice(0, 2)) assert.ok(ids.has(part), `${from} goes to ${to}, and ${part} is no page`);
});
