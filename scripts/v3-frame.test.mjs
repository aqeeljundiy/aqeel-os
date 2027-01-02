// aqeelOS v3 frame (21 Dec 2026): the shared parts the boards ask for, costs in the chosen currency, the crumb that wrote
// the page name twice ("Agents / AgentsAgents"), and the old front end's sign-in, profile and things-stuck endpoints.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'app', 'v3');
const read = f => readFileSync(path.join(root, f), 'utf8');
const load = f => import(pathToFileURL(path.join(root, f)).href);

test('ui.js has the shared parts of the part sheets', async () => {
  const ui = await load('ui.js');
  const b = ui.banner('A new version of aqeelOS is ready.', { tone: 'blue', action: { label: 'Reload', act: 'reload' }, action2: { label: 'Later', act: 'later' } });
  assert.match(b, /data-tone="blue"/); assert.match(b, /data-close/); assert.match(b, />Reload</); assert.match(b, />Later</);
  const f = ui.field({ name: 'email', label: 'Email', err: 'Add the part after the @.' });
  assert.match(f, /aria-invalid="true"/); assert.match(f, /class="field bad"/); assert.match(f, /Add the part after the @\./);
  assert.equal((ui.codeBoxes().match(/class="input code-box"/g) || []).length, 6);
  assert.match(ui.working(20), /role="status"/);
  assert.match(ui.steps([{ say: 'Open the group.' }, { say: 'Add the bot.', done: true }]), /<li class="done">/);
});

test('costs follow the Rupiah or dollar choice', async () => {
  const { usd } = await load('pages/lib.js');
  delete globalThis.AQ;
  assert.equal(usd(3.2), '$3.20');
  globalThis.AQ = { currency: 'IDR', fx: { IDR: 16500 } };
  assert.equal(usd(3.2), 'Rp 53 rb');
  globalThis.AQ = { currency: 'USD', fx: { IDR: 16500 } };
  assert.equal(usd(3.2), '$3.20');
  delete globalThis.AQ;
});

test('the crumb writes the page name once, with the picker only under 1024 px', () => {
  const app = read('app.js'), css = read('aqeelos.css');
  // the page name is not added when it is the section's own name (Agents / Agents)
  assert.match(app, /if \(r\.page && r\.page\.label !== parts\[0\]\) parts\.push\(r\.page\.label\);/);
  // the picker hides on wide screens and the text hides under 1024 px, so one of them shows
  assert.match(css, /\.crumb-pick \{ display: none;/);
  assert.match(css, /@media \(max-width: 1023px\) \{\s*\.crumb \.pg-text \{ display: none; \}\s*\.crumb-pick \{ display: inline-flex; \}/);
});

test('the frame calls the endpoints the old front end used', () => {
  const frame = read('frame.js'), signin = read('signin.js'), app = read('app.js');
  for (const p of ['/bottlenecks', '/bottlenecks/done', '/bottlenecks/later', '/news', '/news/read', '/news/hide', '/questions/answer', '/me/email/verify', '/me/two-step', '/me/password', '/me/recovery', '/me/avatar', '/me/emoji', '/auth/logout-all', '/health/issues', '/prefs', '/fx'])
    assert.ok(frame.includes(`'${p}'`) || frame.includes(`'${p}/`) || frame.includes(`('${p}`), `frame.js does not call ${p}`);
  for (const p of ['/auth/login', '/auth/code', '/auth/forgot', '/auth/recover', '/auth/setup', '/auth/invite?code=', '/auth/accept', '/auth/reset'])
    assert.ok(signin.includes(p), `signin.js does not call ${p}`);
  assert.match(app, /#\\\/\?invite\\\//, 'invite links are not routed');
});

test('the theme is set before the first paint', () => {
  const boot = read('boot.js'), css = read('aqeelos.css');
  assert.match(boot, /localStorage\.getItem\('aq3-theme'\)/);
  assert.match(boot, /classList\.add\('dark'\)/);
  assert.match(css, /html\.dark \{[^}]*--bg:/);
});

// 3 Jan 2027, seen live: the account said light, the computer dark, and every page opened dark until the account's answer came
test('the account\'s light or dark is known before the first paint too, and a pick in this browser comes first', async () => {
  const first = (kept, dark) => { const on = new Set(['ld']); runInNewContext(read('boot.js').split('// Only a session page')[0], { window: { aqDesktop: true }, document: { documentElement: { classList: { add: c => on.add(c) } } }, localStorage: { getItem: k => kept[k] ?? null }, sessionStorage: {}, matchMedia: q => ({ matches: dark && /dark/.test(q) }), setTimeout() {} }); return on.has('dark'); };
  for (const [kept, dark, want] of [[{}, true, true], [{}, false, false], [{ 'hui-theme': 'light' }, true, false], [{ 'hui-theme': 'dark' }, false, true], [{ 'aq3-theme': 'dark', 'hui-theme': 'light' }, false, true], [{ 'aq3-theme': 'light', 'hui-theme': 'dark' }, true, false]])
    assert.equal(first(kept, dark), want, JSON.stringify([kept, dark]));
  const frame = read('frame.js'), body = frame.slice(frame.indexOf("    const look = prefs['hui-theme'];"), frame.indexOf("    if (A.currency === 'IDR') loadFx();"));
  const answer = (prefs, kept, dark) => { const store = { ...kept }; let on = null; runInNewContext(body, { prefs, paintTools() {}, matchMedia: () => ({ matches: dark }), document: { documentElement: { classList: { toggle: (c, v) => { on = v; } } } }, localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } } }); return [on, store['hui-theme'] ?? null]; };
  assert.deepEqual(answer({ 'hui-theme': 'light' }, {}, true), [false, 'light']);
  assert.deepEqual(answer({ 'hui-theme': 'dark' }, { 'aq3-theme': 'light' }, true), [null, 'dark'], 'a pick here stays');
  assert.deepEqual(answer({}, { 'hui-theme': 'dark' }, false), [false, null], 'another person signed in here has none of it');
});
