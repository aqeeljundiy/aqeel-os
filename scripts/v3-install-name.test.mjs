// 28 Dec 2026: an install with its own name and logo (System › Branding) shows them in the new design too; it only did in the
// classic one. An install without them gets the page exactly as before. Each test fails if its change is undone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { v3For, brandPage } from '../app/v2-page.mjs';
import { createBrand, drawnMark } from '../app/brand.mjs';
import { renamed } from '../app/v3/brand.js';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const DOTS = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="2" cy="3" r="1.5" fill="#111"/><circle cx="7" cy="3" r="2" fill="#111"/></svg>';
const fresh = () => createBrand({ DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'aq-brand-')) });

test('an install without its own name or logo gets the same page as before', async () => {
  const b = fresh(); assert.equal(await b.page(), null);
  const h = await v3For('/', 'b1'); assert.equal(brandPage('/', h, await b.page()), h);
});

test('an install with its own name and logo gets both in the page before it paints', async () => {
  const b = fresh(); await b.setName('Example OS'); await b.setLogo(Buffer.from(DOTS), 'image/svg+xml'); await b.setColours({ colour: '#101010', accent: '#80b070' });
  const h = brandPage('/', await v3For('/', 'b1'), await b.page()); assert.equal(brandPage('/old', 'aqeelOS', await b.page()), 'aqeelOS', 'the classic page reads its own');
  assert.match(h, /<title>Example OS<\/title>/); assert.match(h, /class="brand-n">Example OS</); assert.ok(!h.includes('aqeelOS'), 'the old name is nowhere in the page');
  assert.ok(h.includes('/app/v3/_b/b1/aqeelos.css"'), 'the files keep their names');
  const m = JSON.parse(/<meta name="aq-brand" content="([^"]*)">/.exec(h)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  assert.deepEqual(m.mark, { vb: '0 0 10 10', path: '', dots: [[2, 3, 1.5], [7, 3, 2]] }); assert.equal(m.colour, '#101010'); assert.equal(m.accent, '#80b070');
});

test('only plain circles and paths are drawn by the page; any other logo stays a picture', () => {
  assert.equal(drawnMark(DOTS.replace('</svg>', '<rect width="4" height="4"/></svg>')), null);
  assert.equal(drawnMark(DOTS.replace('r="2"', 'r="2" onload="x()"')), null);
  assert.equal(drawnMark(DOTS.replace('</svg>', '<path d="M0 0&quot;><b>"/></svg>')), null);
  assert.equal(drawnMark(DOTS.replace('<circle cx="2"', '<g transform="scale(2)"><circle cx="2"')), null);
  assert.equal(drawnMark(DOTS.replace('</svg>', '<path d="M0 0 L5 5 Z"/></svg>')).path, 'M0 0 L5 5 Z');
});

test('the name changes in the app\'s words, and real things keep theirs', () => {
  assert.equal(renamed('Search aqeelOS', 'Example OS'), 'Search Example OS');
  for (const s of ['Open aqeelOS Code from the Start menu', 'Open the aqeelOS app', 'aqeelOS Backups', 'Install the aqeelOS helper']) assert.equal(renamed(s, 'Example OS'), s);
  assert.equal(renamed('a aqeelOS b', '$& x'), 'a $& x b');
});

test('what people, agents and logs say is on the list that is never reworded', () => {
  const raw = /const RAW = '([^']+)'/.exec(read('app/v3/brand.js'))[1].split(',');
  for (const c of ['.md', '.cx-u', '.cx-think', '.cx-step', '.cx-rows', '.sy-log', '.ag-pv', 'textarea', 'pre']) assert.ok(raw.includes(c), c);
});

test('every place that shows the mark takes the install\'s own, the loader between pages too', () => {
  for (const f of fs.readdirSync(new URL('../app/v3/', import.meta.url), { recursive: true }).filter(x => /\.js$/.test(x) && !/^icons\.js$/.test(x))) assert.doesNotMatch(read('app/v3/' + f.replace(/\\/g, '/')), /\bMARK\.(chevron|dots)/, f);
});

test('the server hands the name to the page, and the frame uses it', () => {
  assert.match(read('app/server.mjs'), /brandPage\(p,html,await brand\.page\(\)/);
  assert.match(read('app/v3/app.js'), /startBrand\(\);/); assert.match(read('app/v3/app.js'), /' · ' \+ NAME/); assert.match(read('app/v3/signin.js'), /esc\(NAME\)/);
});
