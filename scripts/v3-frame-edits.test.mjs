import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileCheck, fileEdit, newFile, readAgain } from '../app/v3/pages/code-edit.js';

test('the editor owns its original revision, including when a later read sees a different file', async () => {
  let disk = { content: 'one', revision: 'first' }, writes = [];
  const api = async (route, b) => {
    if (!b) return disk;
    writes.push(b); if (disk.revision !== b.expected) throw Error('Changed');
    disk = { content: b.content, revision: 'second' }; return { saved: true };
  };
  const edit = fileEdit(api, 'demo', 'note.md', disk);
  disk = { content: 'external', revision: 'other' }; await api('/file');
  await assert.rejects(edit.save('mine'), /Changed/);
  assert.equal(disk.content, 'external'); assert.equal(writes[0].expected, 'first');
  const latest = fileEdit(api, 'demo', 'note.md', disk);
  await latest.save('two'); await latest.save('three'); assert.equal(writes[2].expected, 'second');
  disk = { content: 'remote', revision: 'third' };
  await assert.rejects(latest.save('four'), /changed/); assert.equal(writes.length, 3);
});
test('new files and uploads only create, and an old helper cannot accept a blind overwrite', async () => {
  let result = { safety: 1, revision: null }; const writes = [];
  const api = async (route, b) => b ? writes.push([route, b.expected]) : result;
  await newFile(api, 'demo', 'doc.md', { content: '' }); await newFile(api, 'demo', 'image.png', { data: 'YQ==' });
  result = { safety: 1, revision: 'taken' }; await assert.rejects(newFile(api, 'demo', 'doc.md', { content: '' }), /exists/);
  result = { content: 'same' }; await assert.rejects(fileCheck(api, 'demo', 'doc.md'), /Update Code/);
  await assert.rejects(fileEdit(api, 'demo', 'doc.md', result).save('other'), /Update Code/);
  assert.deepEqual(writes, [['/file', null], ['/asset', null]]);
});

test('a conflict stays in the editor until the person explicitly accepts the copy they read', async t => {
  const disk = { content: 'New version', revision: 'new' };
  let note, button, accepted, yes = false;
  const A = { act: (b, f) => f(), confirm: async o => { assert.equal(o.list[0][1], disk.content); return yes; } };
  const field = { value: 'My draft', isConnected: true, closest: () => ({ querySelector: () => ({ before(el) { note = el; } }) }), focus() {} };
  globalThis.document = { createElement: () => ({ setAttribute() {}, append(text, b) { button = b; } }) };
  t.after(() => { delete globalThis.document; });
  const retry = readAgain(A, field, async () => disk, 'project', 'a.md', x => { accepted = x; });
  assert.throws(() => retry(Error('Offline')), /Offline/); assert.equal(note.hidden, true);
  assert.equal(retry(Error('File changed. Read the file again.')), false); assert.equal(note.hidden, false);
  await button.onclick(); assert.equal(field.value, 'My draft'); assert.equal(accepted, undefined);
  yes = true; await button.onclick(); assert.equal(field.value, disk.content); assert.equal(accepted, disk); assert.equal(note.hidden, true);
});

test('project instructions and memory use their dialog title as the name of the editor', () => {
  const source = readFileSync(new URL('../app/v3/pages/code-project.js', import.meta.url), 'utf8');
  assert.match(source, /field\.setAttribute\('aria-label', o\.title\)/);
});
