import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCode } from '../app/code.mjs';
import { blocked, readRemoteChat, scopeKey, canMakeCopy, leftOutNote, detachedMessages } from '../app/v3/pages/code-api.js';
import { fileProblem, fileSize, commandsFor, skillPrefix, skillMatches } from '../app/v3/pages/code-comp.js';
import { checkOsModel } from '../code/models.mjs';

test('slow reads may preview one saved copy, but only the live answer settles the read', async () => {
  for (const status of [0, 403, 404, 503]) {
    const live = Promise.withResolvers(), preview = Promise.withResolvers();
    let reads = 0;
    const answer = readRemoteChat(live.promise, async () => ({ copy: ++reads }), preview.resolve, 1);
    assert.deepEqual(await preview.promise, { copy: 1 });
    if (status) live.reject(Object.assign(Error('Unavailable'), { status }));
    else live.resolve({ fresh: true });
    if (status === 403 || status === 404) await assert.rejects(answer, { status });
    else assert.deepEqual(await answer, status ? { copy: 1 } : { fresh: true });
    assert.equal(reads, 1);
  }
});

test('an immediate denial or missing chat never reads the saved copy', async () => {
  for (const status of [400, 401, 403, 404]) {
    let reads = 0;
    await assert.rejects(readRemoteChat(Promise.reject({ status }), async () => reads++), { status });
    assert.equal(reads, 0);
  }
  assert.equal(await readRemoteChat(Promise.reject({ status: 503 }), async () => 'offline'), 'offline');
});

test('drafts, queue and per-chat settings are scoped to account, computer, project and chat', () => {
  const keys = ['a', 'b'].flatMap(id => ['desk', 'book'].flatMap(pc => ['lib', 'lab'].flatMap(project =>
    ['new', 'old'].map(chat => scopeKey({ id }, { id: pc }, project, chat)))));
  assert.equal(new Set(keys).size, 16);
  assert.ok(blocked({ off: true }));
  assert.ok(!blocked({ on: false }));
  assert.ok(!blocked({ here: true, off: true }));
});

test('only valid files within the upload limit are accepted, with retryable offline state', () => {
  const sample = { type: 'text/plain', name: 'notes.txt', size: 8 * 1048576 };
  assert.equal(fileProblem(sample, true), '');
  assert.equal(fileProblem(sample, false), 'Offline');
  assert.equal(fileProblem({ ...sample, size: sample.size + 1 }, true), '8 MB maximum');
  assert.equal(fileProblem({ ...sample, size: 0 }, true), 'Empty file');
  assert.equal(fileProblem({ ...sample, name: 'demo.zip' }, true), 'Unsupported format');
  assert.equal(fileProblem({ ...sample, type: 'image/png', name: 'drawing.png' }, true), '');
  assert.match(fileSize(sample.size), /8\.0 MB/);
});

test('commands require the right computer, chat and connection', () => {
  const list = (here, on, online, c) => commandsFor({ pc: { here, on }, c }, online).map(x => x[0]);
  assert.ok(list(true, true, true).includes('doctor'));
  assert.ok(!list(false, true, true).includes('doctor'));
  assert.ok(!list(true, true, true).includes('fork'));
  assert.ok(list(false, true, true, {}).includes('fork'));
  for (const names of [list(true, true, false, {}), list(false, false, true, {})]) {
    assert.ok(names.includes('model'));
    for (const name of ['fork', 'doctor', 'init', 'goal', 'review', 'compact']) assert.ok(!names.includes(name));
  }
});

test('execution revalidates a fresh paired catalog, model and thinking level', async () => {
  const job = { provider: 'aqeelos', model: 'demo::kite', agent: 'alpha', effort: 'low' };
  const paired = { agentModel: async (agent, actor, options) => {
    assert.equal(agent, 'alpha'); assert.equal(actor, 'ari'); assert.deepEqual(options, { fresh: true });
    return { engine: true, engineModels: [{ provider: 'demo', models: ['kite'], efforts: { kite: ['low'] } }] };
  } };
  await checkOsModel(paired, job, 'ari');
  for (const edit of [{ provider: 'codex' }, { model: 'demo::gone' }, { effort: 'high' }]) {
    await assert.rejects(checkOsModel(paired, { ...job, ...edit }, 'ari'), /Choose|unavailable/);
  }
  await assert.rejects(checkOsModel({ agentModel: async () => null }, job, 'ari'), /unavailable/);
});

test('saved copies and remote queue are bound to a shared computer and current chat', async t => {
  const root = await mkdtemp(join(tmpdir(), 'code-recovery-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  const code = createCode({ DATA: root, SRC: root, ROOT: root, PUBLIC_URL: 'https://example.test' });
  const device = await code.who(await code.pair('ari', 'Studio')), [{ id }] = await code.devices('ari');
  const projects = [{ id: 'p1', name: 'Library', chats: [{ id: 'c1', mark: 'one' }] }, { id: 'p2', name: 'Lab', chats: [] }];
  const w = code.work;
  await w.sync(device, { projects });
  assert.ok((await w.chat('ari', id, 'c1')).missing);
  await w.chats(device, { chats: [{ id: 'c1', project: 'p1', mark: 'one', messages: [{ role: 'user', text: 'Check titles' }] }] });
  assert.ok((await w.chat('ari', id, 'c1')).syncedAt > 0);
  const message = { projectId: 'p1', chatId: 'c1', prompt: 'Check titles' };
  for (const edit of [{ projectId: 'p2' }, { provider: 'codex' }, { attachments: [{ id: 'file' }] }]) {
    await assert.rejects(w.wait('ari', id, { ...message, ...edit }), /not found|aqeelOS model|files/);
  }
  assert.ok((await w.wait('ari', id, message)).osOnly);
  await w.sync(device, { off: true });
  await assert.rejects(w.wait('ari', id, message), /turned off/);
  await assert.rejects(w.chat('ari', id, 'c1'), /access is off/);
  const [off] = (await w.overview('ari')).computers;
  assert.ok(off.off && !off.on && !off.projects.length);
  const paused = detachedMessages(off);
  assert.equal(paused.length, 1);
  assert.deepEqual(paused, off.waiting);
  assert.equal(paused[0].prompt, message.prompt);
  assert.equal(paused[0].error, 'Not sent. Phone access is off');
  assert.equal(paused[0].paused, true);
  assert.equal(await w.due(device), null);
  assert.deepEqual(await w.cancel('ari', id, paused[0].id), { ok: true });
  const [pc] = (await w.overview('ari')).computers;
  assert.ok(pc.off && !pc.on && !pc.projects.length && !pc.waiting.length);
});

test('skill completion requires a distinct token and leaves prices and shell variables alone', () => {
  for (const text of ['Pay $20', 'Pay $0.15', 'USD$5', '$HOME', 'cd $PWD', '${PROJECT}', '$PATH/bin', '$project_name', 'abc$def', 'cost $ 10']) {
    assert.equal(skillPrefix(text), null, text);
  }
  assert.equal(skillPrefix('$HOME', 1), null);
  assert.deepEqual(skillPrefix('$'), { start: 0, query: '' });
  assert.deepEqual(skillPrefix('Now $copy here', 9), { start: 4, query: 'copy' });
  const skills = [{ name: 'copywriter' }, { name: 'copy', enabled: false }, { name: 'copy-broken', broken: true }, { name: 'copy-key', missing: true }, { name: 'invalid path' }];
  assert.deepEqual(skillMatches(skills, 'copy'), [skills[0]]);
  assert.deepEqual(skillMatches(skills, 'archive'), []);
  for (const empty of [[], undefined]) assert.deepEqual(skillMatches(empty, ''), []);
});

import {localAccess} from '../app/v3/pages/code-api.js';
test('desktop access requires exactly this account and device, and removal overrides a remembered pair',()=>{
 const hello={paired:true,device:'desk',user:'Shared name'},saved=['one','desk'],list={computers:[{id:'desk'}]};
 assert.equal(localAccess('one',hello,null,null),false);
 assert.equal(localAccess('one',hello,null,saved),true);
 assert.equal(localAccess('two',hello,null,saved),false);
 assert.equal(localAccess('two',hello,{computers:[{id:'other',name:'Shared name'}]},saved),false);
 assert.equal(localAccess('one',hello,{computers:[]},saved),false);
 assert.equal(localAccess('one',hello,list,null),true);
 assert.equal(localAccess('one',{...hello,paired:false},list,saved),false);
});

test('only this account’s paused messages survive an access change in the list', () => {
  const one = { projectId: 'p', chatId: 'c' }, two = { projectId: 'p', chatId: 'other', paused: true };
  const pc = { projects: [{ id: 'p', chats: [{ id: 'c' }] }], waiting: [one, two] };
  assert.deepEqual(detachedMessages(pc), [two]);
  assert.deepEqual(detachedMessages({ ...pc, projects: [] }), [one, two]);
  for (const k of ['off','denied']) assert.deepEqual(detachedMessages({ ...pc, projects: [], [k]: true }), [two]);
});

test('a separate copy on a phone requires a connected, authorized helper offering both versions', () => {
  const git = { head: 'a', copyVersion: 1 }, upgraded = { ...git, phoneCopyVersion: 1 };
  assert.ok(canMakeCopy({ here: true }, git));
  assert.ok(!canMakeCopy({ on: true }, git));
  assert.ok(canMakeCopy({ on: true }, upgraded));
  for (const pc of [{ on: false }, { on: true, denied: true }, { on: true, off: true }]) assert.ok(!canMakeCopy(pc, upgraded));
  for (const f of ['head', 'copyVersion', 'phoneCopyVersion']) assert.ok(!canMakeCopy({ on: true }, { ...upgraded, [f]: null }));
});

test('ZIP headers and publish responses use the same list of omitted paths', () => {
  const data = { links: ['link'], ignored: ['dir/cache one'], private: ['.env'] };
  const note = 'Left out · links (link) · ignored (dir/cache one) · private (.env)';
  assert.equal(leftOutNote(data), note);
  assert.equal(leftOutNote(encodeURIComponent(JSON.stringify(data))), note);
  for (const value of [{ links: [] }, undefined, '%xx']) assert.equal(leftOutNote(value), '');
});
