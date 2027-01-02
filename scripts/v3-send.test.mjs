import test from 'node:test';
import assert from 'node:assert/strict';
import { verifySend } from '../app/v3/session.js';
import { answerValues } from '../app/v3/pages/code-thread.js';

test('writing another answer replaces a single choice, also on a late answer', () => {
  assert.deepEqual(answerValues(['Today'], ' Next month '), [' Next month ']);
  assert.deepEqual(answerValues(['Today'], '  '), ['Today']);
  assert.deepEqual(answerValues(['Today'], 'Tomorrow', true), ['Today', 'Tomorrow']);
});
test('a refused sign-in check keeps the draft and tells its owner how to retry', async () => {
  const messages = [], me = { id: 'alice' };
  const A = { me, toast: s => messages.push(s), session: { current: id => id === me.id, verify: async () => false } };
  assert.equal(await verifySend(A, me), false);
  assert.deepEqual(messages, ['Could not check your sign-in. Your text is still here. Try again.']);
  A.session.verify = async () => true;
  assert.equal(await verifySend(A, me), true);
  A.session.verify = async () => { A.me = { id: 'bob' }; return true; };
  assert.equal(await verifySend(A, me), false);
});

import { takeEnter } from '../app/v3/ui.js';
test('search and Help consume Enter before the editor can receive a line break', () => {
  for (const [composing, keyCode] of [[false, 13], [true, 13], [false, 229]]) {
    let consumed = false;
    const run = takeEnter({ key: 'Enter', isComposing: composing, keyCode, preventDefault() { consumed = true; } });
    assert.equal(run, !composing && keyCode === 13);
    assert.equal(consumed, run);
  }
});

test('an Agent draft survives a refused stream and clears on acceptance before the reply finishes', async () => {
  const { acceptedMessage } = await import('../app/v3/pages/chat-thread.js');
  assert.equal(await acceptedMessage(async () => {}), false);
  await assert.rejects(acceptedMessage(async () => { throw Error('offline'); }), /offline/);
  const headers = Promise.withResolvers(), reply = Promise.withResolvers();
  const ack = acceptedMessage(async accepted => { await headers.promise; accepted(); await reply.promise; });
  assert.equal(await Promise.race([ack, Promise.resolve('waiting')]), 'waiting');
  headers.resolve();
  assert.equal(await ack, true);
  reply.resolve();
});

test('cards with an explicit empty session reach running chats only, even when this person has other chats open', async () => {
  const { cardForChat } = await import('../app/v3/pages/chat-thread.js');
  for (const kind of ['browser', 'secret']) {
    for (const sid of ['first', 'second']) {
      assert.equal(cardForChat({ kind, session: '' }, sid, true), true);
      assert.equal(cardForChat({ kind, session: '' }, sid, false), false);
      assert.equal(cardForChat({ kind }, sid, true), false);
      assert.equal(cardForChat({ kind, session: 'first' }, sid, true), sid === 'first');
      assert.equal(cardForChat({ kind, session: 'first' }, sid, false), sid === 'first');
    }
  }
});
