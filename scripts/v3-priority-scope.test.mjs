// The model on a priority entry and an agent's preference are different settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupEntries, normalise, entryId } from '../app/account-pools.mjs';
import { priorityBody, joinGroup, accountSummary, sources } from '../app/v3/pages/models.js';
import { whyFailed } from '../app/v3/ui.js';

const one = { key: 'claude:one', model: 'model-a' }, two = { key: 'claude:two', model: 'model-a' };
const other = { key: 'p:other', model: '' }, different = { ...two, model: 'model-b' };
test('Joining the last separate priority entry clears the saved exception even in ordered mode', () => {
  const list = groupEntries([one, other, two], [entryId(two)], { modes: { claude: 'order' } });
  const snapshot = structuredClone(list), joined = joinGroup(list, 2);
  assert.deepEqual(list, snapshot, 'cancel leaves the current priority unchanged');
  assert.equal(joined[0].mode, 'order');
  const body = priorityBody(joined);
  assert.deepEqual(body, { priority: [one, two, other], solo: [] });
  assert.deepEqual(normalise(body.priority, body.solo), body);
});
test('Joining changes only the selected provider, account and model', () => {
  const list = groupEntries([two, other, one, different], [two, other, different].map(entryId));
  assert.equal(joinGroup(list, 1), null);
  assert.equal(joinGroup(list, 2), null);
  assert.equal(joinGroup(list, 10), null);
  const joined = priorityBody(joinGroup(list, 0));
  assert.deepEqual(joined, { priority: [other, one, two, different], solo: [entryId(other), entryId(different)] });
  assert.deepEqual(normalise(joined.priority, joined.solo), joined);
});
test('Status summary follows account states even when the last sign-in succeeded', () => {
  const accounts = [{id:'one',signedIn:true},{id:'two',signedIn:true}];
  const summary = (a, b) => accountSummary(sources({accounts,states:{'claude:one':a,'claude:two':b}}));
  assert.match(summary('checking', 'checking'), /Checking/);
  assert.match(summary('limit','limit'), /limits/);
  assert.match(summary('connected','limit'), /1 of 2/);
  assert.match(summary('needs-signin','checking'), /0 of 2/);
  assert.match(summary('connected','connected'), /2 AI accounts work/);
});
test('Common fetch and connection errors do not render raw network diagnostics', () => {
  for (const message of ['Failed to fetch','NetworkError when attempting to fetch resource.','Load failed','connect ECONNREFUSED localhost','read ECONNRESET'])
    assert.equal(whyFailed(new Error(message)), 'The server did not answer.');
  assert.equal(whyFailed('Bad gateway'), 'The server answered with an error.');
  assert.equal(whyFailed('Sign in again'), 'Sign in again.');
});
