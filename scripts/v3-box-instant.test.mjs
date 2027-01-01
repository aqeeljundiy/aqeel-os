import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../app/v3/pages/box-overview.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture(t, desktop = true) {
  globalThis.aqDesktop = desktop; globalThis.location = { hostname: 'localhost' };
  t.after(() => { delete globalThis.aqDesktop; delete globalThis.location; });
  const fields = {}, pending = new Map(), frames = [];
  const read = path => { const task = Promise.withResolvers(); pending.set(path, task); return task.promise; };
  const el = {
    set innerHTML(html) { frames.push(html); }, addEventListener() {},
    querySelector(sel) {
      const key = sel.match(/"([^"]+)"/)[1];
      assert.ok(frames.at(-1).includes('data-overview="' + key + '"'));
      return { set innerHTML(value) { fields[key] = value; } };
    }
  };
  let active = true;
  const A = { me: {}, agents: ['default'], isAdmin: () => true, phone: () => false, agentName: a => a, href: (...args) => args.join('/'),
    css: async () => {}, bar() {}, h: read, ui: read };
  const done = render(A, { alive: () => active }, el);
  const finish = () => { for (const p of pending.values()) p.resolve({}); return done; };
  return { fields, frames, pending, finish, leave: () => { active = false; } };
}

test('desktop overview opens with links, labels and unknown figures, then updates without waiting for unrelated reads', async t => {
  const { fields, frames, pending, finish } = fixture(t);
  for (const word of ['Agents running', 'Updates', 'Backups', 'Maintenance', 'Access', 'Console', 'CPU', 'RAM', 'Disk', 'Up for', 'RAM per agent', 'About this box', '—']) assert.ok(frames[0].includes(word), word);
  assert.match(frames[0], /Checking agents and schedules/);
  assert.match(frames[0], /class="grid2"[^>]*aria-busy="true"/);
  assert.doesNotMatch(frames[0], /data-loading|All fine|No backup yet|No key can|room to spare|0 of|not reachable|bx-restart/i);
  pending.get('/system/stats').resolve({ cpu_percent: 32, uptime_seconds: 86400 });
  await tick(); assert.match(fields.stats, /32% used/); assert.match(fields.stats, /1 day/);
  assert.equal(fields.updates, undefined); assert.equal(fields.running, undefined);
  pending.get('/box').resolve({ memory: { used: 2 ** 30, limit: 2 ** 32 } });
  pending.get('/ssh-keys').resolve({ keys: [{ key: 'private-test-key' }] });
  await tick(); assert.match(fields.stats, /1 of 4 GB/); assert.match(fields.access, /key can sign in/);
  await finish(); assert.equal(frames.length, 1); assert.doesNotMatch(JSON.stringify(fields), /private-test-key/);
});

test('navigation cancels late refreshes and a failed read does not echo server details', async t => {
  const { pending, fields, finish, leave } = fixture(t);
  pending.get('/box').reject(Error('private-test-error')); pending.get('/system/stats').reject(Error('private-test-error'));
  await tick(); assert.match(fields.title, /did not load/); assert.doesNotMatch(JSON.stringify(fields), /private-test-error/);
  leave(); const before = { ...fields }; await finish(); assert.deepEqual(fields, before);
});

test('ordinary web visits keep the loading screen and settled overview', async t => {
  const { pending, frames, finish } = fixture(t, false);
  await tick(); assert.match(frames[0], /data-loading/);
  pending.get('/system/stats').resolve({ cpu_percent: 19 });
  await finish(); assert.equal(frames.length, 2); assert.match(frames[1], /19% used/); assert.doesNotMatch(frames[1], /data-overview/);
});

test('the desktop status row stays above the links and a missing job list is not a zero count', async t => {
  const { fields, frames, pending, finish } = fixture(t);
  assert.ok(frames[0].indexOf('Scheduled jobs') < frames[0].indexOf('Agents running'));
  pending.get('/status').resolve({ gateway_running: true });
  await finish();
  assert.match(fields.needs, /Schedules are unavailable/);
  assert.doesNotMatch(fields.needs, /0 enabled/);
});

test('one agent has a singular offline state, not an empty count', async t => {
  const { downTitle } = await import('../app/v3/pages/box-needs.js');
  assert.deepEqual(downTitle({ agents: ['default'] }, 1, 0), ['The agent is down']);
  const { fields, pending, finish } = fixture(t);
  pending.get('/status').resolve({ gateway_running: false });
  await finish(); assert.equal(fields.running, 'Engine not running');
});
