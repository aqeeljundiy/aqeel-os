import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mainStatus, statuses } from '../app/v3/pages/box-lib.js';

test('opening Agents after the first answer still shares the read and a forced refresh replaces it', async t => {
  const calls = [];
  const A = { me: {}, agents: ['default', 'helper'], ui: async () => ({ paused: [] }),
    h: async (path, id, o) => { calls.push([id, !!o.fresh]); return { active_sessions: calls.length }; } };
  const time = Date.now(); t.mock.method(Date, 'now', () => time);
  const first = await mainStatus(A);
  assert.equal((await statuses(A)).default, first);
  assert.deepEqual(calls, [['default', false], ['helper', false]]);
  const fresh = await statuses(A, true);
  assert.equal(await mainStatus(A), fresh.default);
  assert.deepEqual(calls.slice(2), [['default', true], ['helper', true]]);
  Date.now.mock.mockImplementation(() => time + 15001);
  assert.notEqual(await mainStatus(A), fresh.default);
  A.me = {}; await mainStatus(A); assert.equal(calls.length, 6);
});

test('a missing or failed status can be retried and an older error cannot drop a newer result', async () => {
  const values = [null, new Error('offline'), { active_sessions: 1 }];
  const A = { me: {}, h: async () => { const v = values.shift(); if (v instanceof Error) throw v; return v; } };
  assert.equal(await mainStatus(A), null);
  await assert.rejects(mainStatus(A), /offline/);
  assert.equal((await mainStatus(A)).active_sessions, 1);
  const pending = Promise.withResolvers(), next = { active_sessions: 2 };
  A.me = {}; A.h = () => pending.promise;
  const old = mainStatus(A);
  A.h = async () => next; await mainStatus(A, true);
  pending.reject(new Error('late')); await assert.rejects(old, /late/);
  A.h = () => { throw Error('duplicate read'); }; assert.equal(await mainStatus(A), next);
});
