// The new version, Abilities and Models (boards "Abilities and Models", 23 Dec 2026): what needs a person stands on top with
// its repair, the setup guides use this install's own addresses, and the two addresses other pages' buttons open.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const M = await import('../app/v3/pages/models.js'), Add = await import('../app/v3/pages/models-add.js');
const L = await import('../app/v3/pages/logins.js'), K = await import('../app/v3/pages/abilities-kit.js'), N = await import('../app/v3/pages/needs.js');
const pages = ['skills', 'logins', 'apps', 'plugins', 'achievements', 'abilities-kit', 'models', 'models-add', 'models-agents'];
const hrefs = h => [...h.matchAll(/href="([^"]*)"/g)].map(m => m[1].replace(/&amp;/g, '&'));

test('an account that cannot answer is named the same way everywhere, with the right repair', () => {
  const acc = { key: 'claude:main', kind: 'claude', main: true, name: 'Claude Max 20x, a@b.example', short: 'Claude Max 20x', mail: 'a@b.example', status: 'out', ok: false };
  assert.equal(M.badTitle(acc), 'The main Claude account is signed out');
  assert.equal(M.badTitle({ ...acc, main: false }), 'Claude Max 20x is signed out');
  assert.equal(M.badTitle({ key: 'p:x', short: 'xAI', name: 'xAI', status: 'rejected' }), 'xAI is not working');
  assert.equal(M.badTitle({ key: 'p:x', short: 'xAI', name: 'xAI', status: 'credit' }), 'xAI is out of credit');
  const a = M.repairBtn(acc, true), k = M.repairBtn({ key: 'p:x"y', short: 'xAI', name: 'xAI', status: 'rejected' }, false);
  assert.match(a, /btn-dark/); assert.match(a, />Sign In Again</); assert.match(a, /data-key="claude:main"/);
  assert.doesNotMatch(k, /btn-dark/); assert.match(k, />Replace Key</); assert.match(k, /data-key="p:x&quot;y"/);
});
test('the state words: never Broken, a sign-in that ended needs a sign-in, a refused key does not work', () => {
  assert.equal(M.WORD.dead, 'Needs sign-in'); assert.equal(M.WORD.rejected, 'Not working');
  for (const p of pages) assert.doesNotMatch(src(`pages/${p}.js`), /[>'"`]Broken[<'"`]/, p);
});
test('an engine name becomes the provider as people write it', () => {
  assert.equal(Add.provName('openrouter'), 'OpenRouter');
  assert.equal(Add.provName('somebody-new'), 'Somebody-new');
  assert.equal(Add.provName(''), '');
});
test('the sign-in address of an account: the button and the page agree on it', () => {
  const A = { href: (...p) => '#/' + p.join('/'), isAdmin: () => true, can: () => true };
  assert.equal(N.accountHref(A, 'main'), '#/models/accounts/signin/main');
  const s = src('pages/models.js');
  assert.match(s, /r\.arg\[0\] === 'accounts' && r\.arg\[1\] === 'signin'/);
  assert.match(s, /byKey\[id\] \|\| byKey\['claude:' \+ id\] \|\| byKey\['p:' \+ id\]/, 'found by its id, whatever kind it is');
  assert.match(s, /addAccount\(A, \{ again: s, done: load, closed: tidy \}\)/, 'and closing the panel takes the address back');
});
test('the address that opens one connection', () => {
  const s = src('pages/logins.js');
  assert.match(s, /r\.arg\[0\] === 'open'/);
  assert.match(s, /\[y\.id, envOf\(y\), y\.caId\]\.includes\(id\)/);
});
test('approving stays with admins, and only for a login the server marked as waiting', () => {
  const s = src('pages/logins.js');
  assert.match(s, /const mayApprove = \(A, x\) => A\.isAdmin\(\) && x\.registered === false && !!x\.caId;/);
  assert.match(s, /\(mayApprove\(A, x\) \? btn\('Approve'/);
});
test('the setup guides show this install\'s own addresses, from the server\'s state', () => {
  const g = L.setupSteps.google({ redirect: 'https://os.test.example/google-oauth/callback', site: { home: 'https://os.test.example', domain: 'test.example' }, apis: [{ label: 'Gmail' }, { label: 'Drive' }] });
  for (const a of ['https://os.test.example/google-oauth/callback', 'https://os.test.example', 'test.example']) assert.ok(g.includes(a), a);
  assert.match(g, /Open Gmail and Drive, and press Enable/);
  assert.ok(hrefs(g).length >= 5 && hrefs(g).every(h => h.startsWith('https://console.cloud.google.com/')), 'each step opens Google\'s own page');
  const home = L.setupSteps.google({ redirect: 'http://localhost:1/google-oauth/callback', site: { home: 'http://localhost:1', local: true }, apis: [] });
  assert.doesNotMatch(home, /Authorised domain</, 'a computer has no domain to give');
  const s = L.setupSteps.slack({ createUrl: 'https://api.slack.com/apps?new_app=1&manifest_json=%7B%7D', manifest: '{"a":"<b>"}', redirects: ['https://os.test.example/slack-oauth/callback'] });
  assert.ok(s.includes('https://os.test.example/slack-oauth/callback')); assert.ok(!s.includes('"<b>"'), 'the settings are escaped');
  const m = L.setupSteps.microsoft({ redirect: 'https://os.test.example/ms-oauth/callback', permissions: ['Mail.Read'] });
  assert.ok(m.includes('https://os.test.example/ms-oauth/callback')); assert.match(m, /Tick this one, /);
  assert.match(L.setupSteps.microsoft({ permissions: ['A', 'B', 'C'] }), /Tick these 3, then press Add permissions: A, B and C\./);
  assert.doesNotMatch(src('pages/logins.js'), /example\.com\/(google|slack|ms|microsoft)-?oauth/, 'no address from the drawings');
});
test('secrets are typed into password fields', () => {
  assert.match(L.setupSteps.slack({}), /type="password"[^>]*name="sec"|name="sec"[^>]*type="password"/);
  assert.match(L.setupSteps.microsoft({}), /type="password"[^>]*name="sec"|name="sec"[^>]*type="password"/);
});
test('signing in to an app goes to the address the engine gives, and only to a web address', async () => {
  const run = async answer => {
    const said = [], w = { closed: false, location: { href: '' }, close() { this.closed = true; } };
    globalThis.location = { hash: '#/a' };
    const A = { act: (b, f) => f(), ui: async (p, o) => { said.push([p, o.body]); return answer; }, toast: t => said.push(t), h: async () => ({ status: 'complete' }) };
    await K.startSignIn(A, null, { agent: 'one', name: 'crm', label: 'CRM', tab: w });
    return { said, w };
  };
  const ok = await run({ authorization_url: 'https://crm.example/oauth' });
  assert.deepEqual(ok.said[0], ['/mcp/start-signin', { agent: 'one', name: 'crm' }]);
  assert.equal(ok.w.location.href, 'https://crm.example/oauth'); assert.equal(ok.w.opener, null);
  for (const bad of ['javascript:alert(1)', '', 'data:text/html,x']) { const r = await run({ authorization_url: bad }); assert.equal(r.w.location.href, '', bad); assert.equal(r.w.closed, true); }
});
test('names from the drawings\' sample data are not in the pages', () => {
  // Cover the whole family of sample names ending in the Swedish word for letter.
  for (const p of pages) assert.doesNotMatch(src(`pages/${p}.js`).replace(/^\s*\/\/.*$/gm, ''), /[A-Z][a-z]+brev|Donna|ai\.example\.com|team@elkiya/, p);
});
test('the picture people share is dark in dark mode too, under its white words', () => {
  assert.match(src('pages/abilities.css'), /\.ac-share-pic \{[^}]*background: #0b1633;[^}]*color: #fff/);
});
