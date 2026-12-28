// aqeelOS v3 round 3 audit (21 Dec 2026), abilities helper: AI accounts, the model menu, efforts, the Connection and
// Skill drawers, Apps, Plugins, Skills, Code and Help. Each test reads the page source and fails if its fix is undone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pages = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3', 'pages');
const src = f => readFileSync(path.join(pages, f), 'utf8');

test('AI accounts: the signed-out banner says what really happens, not "agents use their next account"', () => {
  const s = src('models.js');
  assert.doesNotMatch(s, /Agents use their next account until/);
  assert.match(s, /const outWhy = x =>/);
  assert.match(s, /auto\.on \? pri\.map/, 'agents move only when Switch automatically is on');
  assert.match(s, /cannot answer'\) \+ ' until an admin signs it in again/);
  assert.match(s, /Switch automatically is off, so /);
  assert.match(s, /Each agent stays on the account it was given\. Add the accounts to Priority/);
});

test('model menu: a signed-out account keeps its group with a note and no working picks', () => {
  const s = src('chat-composer.js');
  assert.match(s, /A\.ui\('\/accounts'\)\.catch/);
  assert.match(s, /for \(const m of list\) m\.out = isOut\(m\.provider\)/);
  assert.match(s, /Signed out\. Sign in on AI accounts\./);
  assert.match(src('chat.css'), /\.pop\.as-sheet \.pop-item\.cx-mout \{[^}]*height: auto/);
});

test('effort: the model menu and Agents\u2019 models read the same per-model effort', () => {
  const c = src('chat-composer.js'), m = src('models-agents.js');
  assert.match(c, /c\.effortOf = cfg\?\.agent\?\.reasoning_overrides/);
  assert.match(c, /const newEffort = m => .*\|\| ovr\(m\) \|\| m\?\.defaultEffort/);   // 23 Dec 2026: this chat's own choice, then the person's, then the agent's per model
  assert.match(c, /if \(m && !m\.efforts\) return ''/, 'a model that does not think shows no choice');
  assert.match(m, /Off\. It answers without thinking first\./);
  assert.match(m, /i\.model && !thinks\(i\.model\) \? '<span>Off<\/span>'/);
});

test('drawers: a foot painted after loading shows, and the row behind stays highlighted', () => {
  const k = src('abilities-kit.js');
  assert.match(k, /new MutationObserver\(\(\) => \{ f\.hidden = !f\.innerHTML\.trim\(\); \}\)/);
  assert.match(k, /export const remark = root =>/);
  assert.match(src('logins.js'), /mark: root && \[root, 'data-open', key\]/);
  assert.match(src('skills.js'), /mark: \[el, 'data-open', s\.name\]/);
});

test('connection drawer: Shared with, Code says what it is, Disconnect only where the server can', () => {
  const s = src('logins.js');
  assert.match(s, /\['Shared with', esc\(sharedWith\)\]/);
  assert.match(s, /No computer is connected to Code yet\./);
  assert.match(s, /const canDisc = A\.isAdmin\(\) && \(ca \|\| x\.type === 'app' && x\.kind === 'mcp' && !x\.own\)/);
});

test('skill drawer: no unknown values, no dead buttons, friendly Preview heading, no repeated subline', () => {
  const s = src('skills.js');
  assert.doesNotMatch(s, /'Not given'|'Not known'/);
  assert.doesNotMatch(s, /'Up to Date'/);
  assert.doesNotMatch(s, /disabled title="Built-in skills stay/);
  assert.match(s, /h\.trim\(\) === s\.name \? friendly\(s\.name, 'skill'\)/);
  assert.match(s, /sub: same\(s\.description, friendly\(s\.name, 'skill'\)\) \? ''/);
  assert.match(s, /Count\(list\.length, 'skill'\)/, 'the count is spelled out like its siblings');
  assert.match(src('abilities.css'), /\.pl-tbl \.ab-slug, \.sk-tbl \.ab-slug \{ display: none; \}/);
});

test('apps: Connections\u2019 apps outside the catalog are named; phone cards and chips fit', () => {
  const s = src('apps.js'), css = src('abilities.css');
  assert.match(s, /Also on Connections: /);
  assert.match(s, /icon: 'plus', attrs: 'data-main aria-label="Add an app by its address"'/);
  assert.match(css, /\.ap-card p \{ min-height: 0; \}/);
  assert.match(css, /\.ab-ctl \.scope \{ min-height: 44px; \}/);
  assert.match(css, /\.pl-tbl th:nth-child\(3\), \.pl-tbl td:nth-child\(3\) \{ width: 1%; white-space: nowrap;/);
});

test('code: sibling tabs share one bar, Count Visits has its own icon, Connect Live gets a line', () => {
  const s = src('code-live.js'), css = src('code.css');
  assert.doesNotMatch(s, /A\.crumb\(tab === 'live'/);
  assert.match(s, /btn\('Count Visits', \{ icon: 'visits'/);
  assert.match(s, /banner cd-live-ban/);
  assert.match(css, /\.cd-live-ban > \.btn \{ flex: 1 1 100%; min-height: 44px;/);
  assert.match(css, /:has\(> \.cd-tabs\) :is\(p, h1, h2, small, li span\) \{ text-wrap: pretty; \}/);
});

test('help: the tickets button has a label and the composer says Message Help.', () => {
  const s = src('help.js');
  assert.match(s, /btn\('Tickets', \{ icon: 'mail'/);
  assert.match(s, /placeholder="Message Help"/);
});
