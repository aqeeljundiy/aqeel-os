import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as thread from '../app/v3/pages/code-thread.js';

const src = name => readFileSync(new URL('../app/v3/pages/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const comp = src('code-comp.js'), chat = src('code-thread.js');

test('Code keeps one Stop when Send takes its place, even while a decision waits', () => {
  for (const waiting of [true, false]) {
    assert.equal(thread.runHeading(false, waiting, 1, 'Writing', true).stop, '');
    const { stop } = thread.runHeading(false, waiting, 1, 'Writing', false);
    assert.match(stop, /data-a="stop"/);
    assert.doesNotMatch(stop, /disabled/);
    assert.match(thread.runHeading(true, waiting, 1, '', false).stop, /disabled/);
  }
  assert.match(chat, /comp\.el\.querySelector\('\[data-c=stop\]'\)/);
  assert.match(chat, /if \(a === 'stop'\) return stop\(\)/);
  assert.match(comp, /crow\.innerHTML = h;[^}]*onRow/);
});

test('one paste, history, and a restored correction are measured after Now and After take width', () => {
  const input = comp.split("ta.addEventListener('input',")[1].split('\n')[0];
  assert.match(input, /draw\(\); grow\(\)/);
  assert.doesNotMatch(comp, /grow\(\); draw\(\)/);
  assert.match(comp, /restore\(\); draw\(\); grow\(\)/);
});

test('a waiting run has a single prompt, no activity spinner or repeated request', () => {
  for (const status of ['Approve','Answer','1/3 · Edit']) {
    const h = thread.runHeading(false, true, 1, status, false);
    assert.equal(h.label, 'Needs you'); assert.equal(h.detail, '');
    assert.doesNotMatch(h.indicator, /ring|spin/);
    assert.equal(thread.runHeading(true, true, 1, status, true).label, 'Stopping');
  }
  assert.equal(thread.runHeading(false, false, 1, 'Writing', true).detail, 'Writing');
  assert.equal(thread.runHeading(false, false, 2, 'Working', true).label, '2 at work');
});

test('only a held touch or a modified Enter asks for the next chat, after a confirmed send', async () => {
  const { sendAndNew } = await import('../app/v3/pages/code-comp.js');
  for (const mod of ['ctrlKey', 'metaKey']) {
    const e = { key:'Enter', [mod]:true };
    assert.equal(sendAndNew(e), false); assert.equal(sendAndNew({ ...e, shiftKey:true }), true);
    assert.equal(sendAndNew({ ...e, shiftKey:true, altKey:true }), false);
  }
  assert.equal(sendAndNew({ key:'Enter', shiftKey:true }), false);
  const tap = { detail:1, timeStamp:890 };
  assert.equal(sendAndNew(tap, 800), false); assert.equal(sendAndNew(tap, 200), true);
  assert.equal(sendAndNew(tap), false);
  assert.match(comp, /pointerType === 'touch'/); assert.match(comp, /pointercancel/);
  assert.match(chat, /ok === true && andNew && !fresh && authorized\(\)/);
  assert.match(chat, /comp\.became\(accepted, andNew\)/);
  assert.match(src('code.js'), /goNew\(A, link\(A, w\.p\.id, 'new'\)\)/);
});

test('Code that starts a moment after the page is found at the next look, not after twelve seconds', async () => {
  const { linkAgain } = await import('../app/v3/pages/code-api.js');
  const at = Array.from({ length: 12 }, (_, i) => (i + 1) * 3000 + 20).filter(linkAgain).map(t => Math.round(t / 1000));
  assert.deepEqual(at, [3, 12, 24, 36]);
});

test('the visible three-second tick checks remote requests even during the short list cache', () => {
  const api = src('code-api.js');
  assert.match(api, /refresh\(document.visibilityState === 'visible' .*?\); }, 3000\)/);
  assert.match(api, /AHEAD && \(now \|\| Date\.now\(\) - t\.at/);
});
