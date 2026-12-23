// app/v3/warm.js (owner, 23 Dec 2026: loading "is not smooth"): what a page read last time is asked for at once the next time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWarm } from '../app/v3/warm.js';

const setup = () => {
  const calls = [], kept = new Map();
  const w = createWarm((path, o = {}) => { calls.push((o.method || (o.body !== undefined ? 'POST' : 'GET')) + ' ' + path + (o.fresh ? ' fresh' : '')); return path === '/bad' ? Promise.reject(new Error('no')) : Promise.resolve({ path, n: calls.length }); }, { get: k => kept.get(k), set: (k, v) => kept.set(k, v) });
  return { w, calls, kept };
};

test('the second visit asks for everything together, and each answer is used once', async () => {
  const { w, calls, kept } = setup();
  w.start('p'); await w.api('/a'); await w.api('/b', { fresh: true }); w.done();
  assert.deepEqual(kept.get('p'), ['/a', 'fresh /b'], 'addresses only, never an answer');
  calls.length = 0;
  w.start('p'); assert.deepEqual(calls, ['GET /a', 'GET /b fresh'], 'both go out before the page asks');
  await w.api('/a'); await w.api('/b', { fresh: true }); assert.equal(calls.length, 2, 'not asked for twice');
  await w.api('/a'); assert.equal(calls.length, 3, 'a second read is a new read');
});

test('a plain read never takes an answer for a fresh one, nor the other way round', async () => {
  const { w, calls } = setup();
  w.start('p'); await w.api('/a'); w.done(); calls.length = 0;
  w.start('p'); await w.api('/a', { fresh: true });
  assert.deepEqual(calls, ['GET /a', 'GET /a fresh']);
});

test('anything that writes throws the waiting answers away', async () => {
  for (const o of [{ method: 'DELETE' }, { method: 'PUT', body: {} }, { body: { x: 1 } }]) {
    const { w, calls } = setup();
    w.start('p'); await w.api('/a'); w.done(); w.ahead('p'); await w.api('/save', o); calls.length = 0;
    await w.api('/a'); assert.deepEqual(calls, ['GET /a'], 'read again after the change');
  }
});

test('only reads are kept for next time, and a failed early read reaches the page that asks', async () => {
  const { w, kept } = setup();
  w.start('p'); await w.api('/x', { method: 'POST', body: {} }); await w.api('/raw', { raw: true }); await w.api('/t?since=1798005960123'); await w.api('/bad').catch(() => {}); w.done();
  assert.deepEqual(kept.get('p'), ['/bad']);
  w.ahead('p'); await assert.rejects(w.api('/bad'), /no/);
});

test('when a page has drawn, its unused answers go and the next page\'s stay', async () => {
  const { w, calls, kept } = setup();
  kept.set('p', ['/a']); kept.set('q', ['/b']);
  w.start('p'); w.ahead('q'); w.done(); calls.length = 0;
  await w.api('/a'); await w.api('/b');
  assert.deepEqual(calls, ['GET /a']);
});
