// The page a plugin adds, in the new version (25 Dec 2026): the engine's two global names stay, every call of a plugin goes through
// aqeelOS for one agent, and nothing is fetched before such a page is opened. All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const read = f => fs.readFileSync(new URL('../app/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const P = await import('../app/v3/pages/plugin-page.js'), s = read('v3/pages/plugin-page.js'), old = read('plugin-host.js');

test('A plugin\'s calls: its own backend, its files and the engine, each for the chosen agent', () => {
  assert.equal(P.mapUrl('/api/plugins/kanban/boards', 'two'), '/ui/plugin-api/kanban/boards?agent=two');
  assert.equal(P.mapUrl('/api/plugins/kanban/tasks?open=1', 'two'), '/ui/plugin-api/kanban/tasks?open=1&agent=two');
  assert.equal(P.mapUrl('/dashboard-plugins/notes/dist/logo.svg', 'two'), '/ui/plugin-files/notes/dist/logo.svg?agent=two');
  assert.equal(P.mapUrl('/api/status', 'a b'), '/hapi/status?profile=a%20b');
  assert.equal(P.mapUrl('/api/status?profile=x', 'two'), '/hapi/status?profile=x');
  assert.equal(P.mapUrl('https://example.com/x', 'two'), 'https://example.com/x');
  assert.equal(P.fileUrl('notes', 'dist/a b.js', 'two'), '/ui/plugin-files/notes/dist/a%20b.js?agent=two');
});
test('The parts a plugin may use are all there, as in the old design', () => {
  const list = t => t.match(/const base ?= ?\{([^}]*)\}/)[1].split(',').map(x => x.trim()).filter(Boolean).sort();
  assert.deepEqual(list(s), list(old));
  for (const k of ['sdkVersion', 'React', 'hooks', 'api', 'fetchJSON', 'authedFetch', 'buildWsUrl', 'buildWsAuthParam', 'components', 'utils', 'useI18n', 'useToast', 'useConfirmDelete', 'timeAgo', 'isoTimeAgo']) assert.ok(new RegExp('\\b' + k + '\\b').test(s), k);
  assert.match(s, /window\.__HERMES_PLUGINS__ = \{/); assert.match(s, /H\.SDK = window\.__HERMES_PLUGIN_SDK__ = \{ sdkVersion: '1\.1\.0'/);
});
test('Which plugins belong in a menu: with a page, not hidden; aqeelOS\'s own page is named', () => {
  const A = { href: (...p) => '#/' + p.join('/') };
  const l = P.pluginPages(A, [{ name: 'notes', label: 'Notes', description: 'Keeps notes.', entry: 'dist/i.js', tab: {} }, { name: 'kanban', label: 'Board', entry: 'x', tab: {} }, { name: 'a', entry: 'x', tab: { hidden: true } }, { name: 'b', entry: 'x', tab: {}, user_hidden: true }, { name: 'c', tab: {} }, { name: 'd', entry: 'x' }]);
  assert.deepEqual(l.map(x => [x.label, x.two, x.href, x.own]), [['Notes', 'Keeps notes', '#/abilities/plugins/page/notes', false], ['Board', '', '#/abilities/plugins/page/kanban', true]]);
  assert.deepEqual(P.pluginPages(A, null), []);
});
test('React and a plugin\'s script are fetched only on its page, and its page is taken down when it is left', () => {
  assert.doesNotMatch(s, /^react\(\)|^sdk\(\)/m); assert.ok(s.indexOf('await react()') > s.indexOf('export async function pluginPage'));
  assert.match(s, /return \(\) => \{ root\?\.unmount\(\); root = null; \};/);
  for (const f of ['v3/app.js', 'v3/boot.js', 'v3/frame.js']) assert.doesNotMatch(read(f), /react-host/, f);
  assert.equal(P.cn('a', null, ['b', { c: true, d: false }]), 'a b c');
});
