// aqeelOS v3 round 2 audit (21 Dec 2026), helper 3: Abilities, Channels, Models, Code and Help. Each test reads the
// page source and fails if its fix is undone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const pages = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3', 'pages');
const src = f => readFileSync(path.join(pages, f), 'utf8');

test('plugins at 375: the name column gives way and the row menu is a 44 px tap', () => {
  const css = src('abilities.css');
  assert.match(css, /@container tbl \(max-width: 560px\) \{[^}]*\.pl-tbl td:has\(> \.with-pic\) \{ min-width: 0; \}/);
  assert.match(css, /\.pl-tbl td:last-child \.icbtn \{ width: 44px; height: 44px; \}/);
});

test('channels: the channel shows whenever the Channel column is hidden, at any width', () => {
  assert.match(src('channels.css'), /@container tbl \(max-width: 720px\) \{\s*\.ch-list \.ch-ph \{ display: inline; \}/);
});

// round 5 (owner, 21 Dec 2026: "it only shows 6 with Add channel on the right"): every kind the engine has, Web chat among them
test('channels: every kind to add, Web chat among them', () => {
  const js = src('channels.js');
  assert.match(js, /\.filter\(p => !\['api_server', 'webhook'\]\.includes\(p\.id\)\)\.map\(p => \(\{ id: p\.id/);
  assert.match(js, /\{ id: 'web', name: 'Web chat', href: A\.href\('chat'\)/);
});

test('connections: no zero chip, the address picks Logins, skills and plugins read On like their own pages', () => {
  const js = src('logins.js');
  assert.match(js, /TYPES\.filter\(\(\[k\]\) => k === 'all' \|\| cnt\(k\)\)/);
  assert.match(js, /S\.t = URL_T\[r\.arg\[0\]\] \|\| 'account';/);
  assert.match(js, /r\.type === 'skill' \|\| r\.type === 'plugin' \? tag\('On', 'pos'\)/);
  assert.match(js, /sharedWord\(A, x\.users/);
});

test('skills: who can use comes from Connections, in its words; no zero chip', () => {
  const js = src('skills.js');
  assert.match(js, /A\.ui\('\/connections'\)/);
  assert.match(js, /sharedWord\(A, x\.users/);
  assert.doesNotMatch(js, /'All agents'/);
  assert.match(js, /\.filter\(x => x\[0\] === 'all' \|\| x\[2\]\), S\.scope\)/);
});

test('friendly names: google-ads-reports reads "Google Ads reports", the slug small and second', async () => {
  const kit = await import(pathToFileURL(path.join(pages, 'abilities-kit.js')).href);
  assert.equal(kit.friendly('google-ads-reports'), 'Google Ads reports');
  assert.equal(kit.friendly('aqeelos-sheets-sync'), 'aqeelOS sheets sync');
  assert.equal(kit.friendly('hermes-plugin-pii-guard'), 'PII guard');
  assert.match(kit.nameWithSlug('cost-guard'), /^Cost guard <small class="ab-slug">cost-guard<\/small>$/);
  assert.match(src('skills.js'), /nameWithSlug\(s\.name, 'skill'\)/);
  assert.match(src('plugins.js'), /nameWithSlug\(p\.name, 'plugin'\)/);
});

test('achievements: no Recently unlocked, one date format, 44 px chips, Tier and Kind together', () => {
  const js = src('achievements.js'), css = src('abilities.css');
  assert.doesNotMatch(js, /Recently unlocked/);
  assert.doesNotMatch(js, /when\(a\.unlocked_at\)/);
  assert.match(js, /<span class="ac-filt">/);
  assert.match(css, /\.ac-tools \.scope \{ height: 44px;/);
});

test('models: the modes say what the accounts that exist do; a signed-out account is said so', () => {
  const js = src('models-agents.js');
  assert.doesNotMatch(js, /'Gemini, then ChatGPT/);
  assert.doesNotMatch(js, /'Follows Priority, Claude first/);
  assert.match(js, /modeHelp\(src, main\)\[k\]/);
  assert.match(js, /on && !on\.ok \?/);
  assert.match(src('models.js'), /a\.email \? ', ' \+ a\.email/);
  assert.match(src('models.js'), /\['either', 'Either one'\]/);
});

test('help: no dead greyed control and no engine words', () => {
  const js = src('help.js');
  assert.doesNotMatch(js, /type="button" disabled aria-haspopup/);
  assert.doesNotMatch(js, /The engine sets|cannot be changed here yet|has no setting for it yet/);
});

test('code: one tab set at every width, no lone All apps link, the cards side by side', () => {
  const js = src('code.js');
  assert.doesNotMatch(js, /cd-sw|sideFoot/);
  // 23 Dec 2026: the approved boards "Agents" put the heading above the tab row on every Code tab, so top() draws both, in that order
  assert.match(js, /const top = \(tabs, [^)]*\) =>[^\n]*head\([^\n]*tabs/);
  assert.match(js, /top\(tabs, 'Code opens in the aqeelOS app'/);
  assert.match(js, /el\.innerHTML = top\(tabs, 'Code on this computer'\) \+ `<div class="cd-build">/);
  assert.match(src('code.css'), /\.cd-pair \{ display: grid;[^}]*align-items: stretch;/);
});
