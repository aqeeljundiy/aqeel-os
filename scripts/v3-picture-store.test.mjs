import test from 'node:test';
import assert from 'node:assert/strict';
import { keptPictures, inlinePictures, savePicture } from '../app/v3/pages/pictures.js';

test('picture collection follows a draft into a waiting row, without crossing accounts', async t => {
  const storage = globalThis.localStorage = Object.create(null);
  t.after(() => { delete globalThis.localStorage; });
  Object.defineProperty(storage, 'getItem', { value: key => storage[key] });
  const key = (kind, owner = 'a') => 'aq3-keep:code-' + kind + ':' + JSON.stringify([owner, '', 'agent', 'new', 'revision']);
  storage[key('agent')] = JSON.stringify({ files: [{ picture: 'cart' }] });
  storage[key('edit')] = JSON.stringify({ files: [{ picture: 'logo' }] });
  storage[key('agent', 'aa')] = JSON.stringify({ files: [{ picture: 'private' }] });
  storage[key('queue')] = 'bad data';
  assert.deepEqual(keptPictures('a'), new Set(['cart', 'logo']));
  delete storage[key('agent')];
  storage[key('waiting')] = JSON.stringify({ images: [{ picture: 'cart' }] });
  assert.deepEqual(keptPictures('a'), new Set(['cart', 'logo']));
  delete storage[key('waiting')];
  assert.deepEqual(keptPictures('a'), new Set(['logo']));
  assert.deepEqual(keptPictures('aa'), new Set(['private']));
  const legacy = [{ name: 'cart.png', url: 'data:image/png;base64,AA==' }];
  assert.deepEqual(await inlinePictures('a', legacy), legacy);
});

test('an unavailable database rejects keeping the named file instead of returning an empty picture', async t => {
  globalThis.localStorage = { setItem() {} };
  t.after(() => { delete globalThis.localStorage; });
  await assert.rejects(savePicture('a', 'cart', new Blob(['picture']), () => true), /indexedDB/);
  await assert.rejects(inlinePictures('a', [{ name: 'cart.png', picture: 'cart' }]), /indexedDB/);
});
