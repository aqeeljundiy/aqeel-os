import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { createCodeDeviceRoutes } from '../app/code-device-routes.mjs';
import { accountHooks } from '../app/accounts.mjs';
import assert from 'node:assert/strict';
import { osCatalog } from '../code/models.mjs';
import { mentionNames } from '../code/workspace-api.mjs';
import { C } from '../app/v3/pages/code-api.js';
import { osChoice, osModels, queuedChoice } from '../app/v3/pages/code-models.js';
import { modelPanel } from '../app/v3/pages/chat-ui.js';

const fixture = {
  engine: true, restricted: true, agentDefault: { provider: 'example', model: 'kite' },
  engineModels: [{ provider: 'example', name: 'Example', group: 'Other', models: ['kite', 'bad path'], efforts: { kite: ['low', 'high'] }, defaultEfforts: { kite: 'high' } }],
};
test('the Code chat catalog has only reachable engine models and their own efforts', () => {
  for (const data of [null, { ...fixture, engine: false }, { ...fixture, engineModels: [] }]) {
    assert.deepEqual(osCatalog(data).ready, []);
    assert.deepEqual(osCatalog(data).aqeelos, []);
  }
  const cat = osCatalog(fixture);
  assert.deepEqual(cat.ready, ['aqeelos']);
  assert.deepEqual(cat.aqeelos.map(m => m.id), ['', 'example::kite']);
  assert.equal(cat.aqeelos[0].name, 'Default (Kite)');
  assert.equal(cat.aqeelos[1].defaultEffort, 'high');
  const limited = osCatalog({ ...fixture, agentDefault: { provider: 'example', model: 'private' } });
  assert.equal(limited.aqeelos[0].name, 'Default');
  assert.deepEqual(limited.aqeelos[0].efforts, []);
});
test('the in-flight list is shared only for this sign-in, computer and agent. Revocation clears stale choices', async t => {
  const me = {}, pc = { id: 'sample', on: true }, reads = [];
  let answer = osCatalog(fixture);
  t.mock.method(C, 'api', async (pc, path) => { reads.push(path); return answer; });
  const x = osModels(me, pc, 'draw');
  assert.equal(x, osModels(me, pc, 'draw', true));
  await x.busy;
  assert.deepEqual(reads, ['/api/models?agent=draw&osOnly=1']);
  assert.equal(x.list[1].group, 'Other');
  const selected = { provider: 'aqeelos', model: 'example::kite', effort: 'max' };
  assert.equal(osChoice(x.list, selected, 'ultra').effort, 'high');
  assert.equal(osChoice(x.list, selected, 'low').effort, 'low');
  assert.equal(osChoice(x.list, { ...selected, provider: 'codex' }), null);
  answer = { ready: ['codex'], codex: [{ id: 'local' }] };
  for (const y of [osModels({}, pc, 'draw'), osModels(me, pc, 'write'), osModels(me, { ...pc, id: 'other' }, 'draw')]) {
    assert.notEqual(x, y); await y.busy; assert.deepEqual(y.list, []);
  }
  assert.equal(x.list.length, 2);
  await osModels(me, pc, 'draw', true).busy;
  assert.equal(osChoice(x.list, selected), null);
  assert.deepEqual(osModels(null, pc).list, []);
});
test('an unreachable model list keeps work waiting, a restriction still revokes it', async t => {
  const me = {}, pc = { id: 'sample', on: true };
  let answer = osCatalog(fixture);
  t.mock.method(C, 'api', async () => answer);
  const x = osModels(me, pc);
  await x.busy;
  assert.ok(x.list.length);
  for (const state of [null, { ...fixture, engineModels: [] }, { ...fixture, engineModels: [], restricted: false }, fixture]) {
    answer = osCatalog(state);
    await osModels(me, pc, '', true).busy;
    assert.equal(!!x.err, !state);
    assert.equal(x.list.length, state === fixture ? 2 : 0);
  }
  answer = { managed: true, restricted: false, ready: [], aqeelos: [] }; // older helper with no outage flag
  await osModels(me, pc, '', true).busy;
  assert.ok(x.err);
});
test('while the computer is off the list it last gave this person names a model for work that waits, and a refusal or an empty list forgets it', async t => {
  const L = globalThis.localStorage, kept = {}; t.after(() => { if (L === undefined) delete globalThis.localStorage; else globalThis.localStorage = L; });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = String(v); }, removeItem: k => { delete kept[k]; } } });
  let answer = async () => osCatalog(fixture); const seen = t.mock.method(C, 'api', () => answer());
  const on = { id: 'sample', on: true }, off = { id: 'sample', on: false }, who = id => ({ id });
  await osModels(who('mia'), on, 'draw').busy;
  const mia = who('mia'), x = osModels(mia, off, 'draw');
  assert.equal(x, osModels(mia, off, 'draw'), 'one list, not a new one with every look'); assert.equal(seen.mock.callCount(), 1, 'nothing is asked of a computer that is off');
  assert.equal(osChoice(x.list, { provider: 'aqeelos', model: 'example::kite' }).m.name, x.list[1].name);
  for (const [me, pc, agent] of [[who('ben'), off, 'draw'], [who('mia'), off, 'write'], [who('mia'), { id: 'other', on: false }, 'draw'], [who('mia'), { ...off, off: true }, 'draw']]) assert.deepEqual(osModels(me, pc, agent).list, []);
  assert.deepEqual(osModels(who('mia'), on, 'draw').list, [], 'a computer that is on is asked, never guessed');
  await osModels(mia, on, 'draw').busy;
  answer = async () => { throw Object.assign(Error('no'), { status: 403 }); };
  await osModels(mia, on, 'draw', true).busy; assert.deepEqual(osModels(who('mia'), off, 'draw').list, []); assert.deepEqual(osModels(mia, off, 'draw').list, []);
});
test('shared picker opens with search, effort and refresh without account management', () => {
  const html = modelPanel('Kite', 'Low');
  assert.match(html, /type="search"[^>]*autofocus/);
  assert.match(html, /cx-mlist cx-models">Kite/);
  assert.match(html, /cx-mset">Low/);
  assert.match(html, /Refresh models/);
  assert.doesNotMatch(html, /Sign in|href=/);
});
test('project mentions preserve spaces, Unicode, quotes, and ordinary paths without matching email', () => {
  const file = 'art/Sketch "春".md';
  assert.deepEqual(mentionNames('See @src/note.js @' + JSON.stringify(file) + ' @docs/文.md @src/note.js info@example.test'), ['src/note.js', file, 'docs/文.md']);
  assert.deepEqual(mentionNames('@"invalid\\j" @"incomplete path'), []);
});

test('queued messages must still be allowed for this agent, model and effort', () => {
  const m = { provider: 'aqeelos', id: 'demo::kite', efforts: ['low'] }, ids = { artist: true };
  const item = { provider: m.provider, model: m.id, effort: 'low', agents: ['artist'], multi: 'single' };
  assert.equal(queuedChoice([m], item, ids), m);
  assert.equal(queuedChoice([], item, ids), null);
  assert.equal(queuedChoice([m], item, {}), null);
  for (const changes of [{ provider: 'codex' }, { model: 'demo::old' }, { effort: 'high' }, { multi: 'team' }]) {
    assert.equal(queuedChoice([m], { ...item, ...changes }, ids), null);
  }
});

test('signed-out providers and restricted effort variants are absent from the paired Code catalog', async t => {
  const user = { id: 'person' }, allowed = 'kite-low';
  const options = { providers: [
    { slug: 'gemini-demo', authenticated: true, models: [allowed, 'kite-high', 'denied'] },
    { slug: 'demo', authenticated: false, models: [allowed] },
  ] };
  const before = { options: accountHooks.options, allowList: accountHooks.allowList };
  t.after(() => Object.assign(accountHooks, before));
  Object.assign(accountHooks, { options: async () => options, allowList: async () => [] });
  let result;
  const handle = createCodeDeviceRoutes({
    code: { who: async () => ({ user: user.id }) }, listAgents: async () => ['default'], agentModel: async () => null,
    users: { byId: () => user, gate: () => false, allowedModels: () => [allowed], modelOk: (who, provider, id) => who === user && id === allowed },
    send: (_, status, data) => { assert.equal(status, 200); result = data; }, codeProvName: p => p.slug,
  });
  const url = new URL('https://example.test/ui/code/agent-model?agent=');
  await handle({ method: 'GET', headers: { authorization: 'Bearer aqc_example' } }, {}, url.pathname, url);
  assert.equal(result.engineModels.length, 1);
  assert.deepEqual(result.engineModels[0].models, ['kite']);
  assert.deepEqual(result.engineModels[0].effortIds, { kite: { low: allowed } });
  assert.equal(osCatalog(result).aqeelos[1].defaultEffort, 'low');
});
test('v3 Code offers no local AI account setup through settings, diagnostics or project defaults', () => {
  const pages = new URL('../app/v3/pages/', import.meta.url), read = name => readFileSync(new URL(name, pages), 'utf8');
  for (const file of readdirSync(pages).filter(n => /^code.*[.]js$/.test(n)))
    assert.doesNotMatch(read(file), /\/api\/(accounts|login)|aiAccounts|aiState|Sign in to (Claude|ChatGPT|Gemini)/i, file);
  for (const file of ['code-settings.js', 'code-project.js']) {
    assert.match(read(file), /osModels\(/);
    assert.doesNotMatch(read(file), /\bknown\(/);
  }
  const accounts = read('code-accounts.js');
  assert.match(accounts, /diagnostics[?]osOnly=1/);
  assert.match(accounts, /github\/account\/add/);
  assert.match(accounts, /function dokploy/);
});
