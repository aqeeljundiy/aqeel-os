// Schedules starts with links and labels. Job counts need neither the cost report nor the delivery relay list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../app/v3/pages/schedules.js';

function visit(t, desktop = true, admin = false) {
  if (desktop) globalThis.aqDesktop = {};
  const stub = { addEventListener() {} };
  globalThis.document = { querySelector: () => stub, querySelectorAll: () => [] };
  t.after(() => { delete globalThis.aqDesktop; delete globalThis.document; });
  const css = Promise.withResolvers(), jobs = Promise.withResolvers(), costs = Promise.withResolvers(), relays = Promise.withResolvers();
  const counts = [], bars = [], calls = [], status = {}, tbody = {}, box = { ...stub };
  const nodes = { '.head [role=status]': status, tbody, '#sc': box, '#s-need': stub };
  const el = { innerHTML: '', querySelector: sel => nodes[sel] };
  const A = { me: {}, isAdmin: () => admin, mayEdit: () => false, agents: ['demo'], phone: () => false,
    css: () => css.promise, bar: html => bars.push(html), href: (...path) => '#/' + path.join('/'), agentName: a => a,
    h: path => { calls.push(path); return jobs.promise; },
    ui: path => { calls.push(path); return path === '/schedules/info' ? costs.promise : relays.promise; },
    setPageCount: (s, p, n) => counts.push(n) };
  const r = { arg: [], alive: () => true };
  const done = render(A, r, el);
  const finish = async () => { css.resolve(); costs.resolve({}); relays.resolve({}); const leave = await done; leave?.(); };
  return { A, r, jobs, counts, bars, calls, css, el, status, tbody, box, finish, done };
}

test('desktop immediately shows navigation and column labels with no stale or unbound actions', async t => {
  const v = visit(t, true, true);
  assert.match(v.el.innerHTML, /<h2>Schedules<\/h2>/);
  assert.match(v.el.innerHTML, /Total — · Paused — · Failed —/);
  assert.match(v.el.innerHTML, /schedules\/runs/);
  assert.match(v.el.innerHTML, /Next and last run/);
  assert.doesNotMatch(v.el.innerHTML, /au-sk|No schedules yet|data-sw|data-act/);
  assert.deepEqual(v.counts, []);
  assert.match(v.bars[0], /New Schedule/);
  assert.doesNotMatch(v.bars[0], /New Folder/);
  assert.deepEqual(v.calls, ['/cron/jobs', '/channels/job-relays', '/schedules/info']);
  v.jobs.resolve({ jobs: [] }); await v.finish();
  assert.match(v.el.innerHTML, /No schedules yet/);
  assert.deepEqual(v.counts, [0]);
});

test('a member sees only permitted names and counts before the slower relay and cost data', async t => {
  const v = visit(t);
  v.jobs.resolve({ jobs: [
    { id: 'one', profile: 'demo', name: '<Sample>', state: 'paused', deliver: 'local' },
    { id: 'two', profile: 'demo', name: 'Second', last_status: 'error' },
    { id: 'three', profile: 'other', name: 'Hidden', last_status: 'error' }
  ] });
  await Promise.resolve();
  assert.equal(v.status.textContent, 'Total 2 · Paused 1 · Failed 1');
  assert.deepEqual(v.counts, [1]);
  assert.match(v.tbody.innerHTML, /&lt;Sample&gt;/);
  assert.doesNotMatch(v.tbody.innerHTML, /Hidden|This app|data-sw|data-act|<Sample>/);
  await v.finish();
  assert.match(v.box.innerHTML, /data-sw/);
  assert.doesNotMatch(v.box.innerHTML, /Hidden/);
  assert.deepEqual(v.counts, [1]);
});

test('late job lists cannot update another route or sign-in', async t => {
  for (const change of [v => { v.r.alive = () => false; }, v => { v.A.me = {}; }]) {
    const v = visit(t);
    change(v);
    v.jobs.resolve([{ id: 'one', name: 'Old', profile: 'demo' }]);
    await v.finish();
    assert.deepEqual(v.counts, []);
    assert.equal(v.tbody.innerHTML, undefined);
    assert.equal(v.bars.length, 1);
  }
});

test('ordinary web visits keep the existing loading treatment', async t => {
  const v = visit(t, false);
  assert.equal(v.el.innerHTML, '');
  v.css.resolve(); await Promise.resolve();
  assert.match(v.el.innerHTML, /au-sk-row/);
  v.jobs.resolve([]); await v.finish();
  assert.match(v.el.innerHTML, /No schedules yet/);
});
