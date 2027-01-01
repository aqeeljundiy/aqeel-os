// Real Health render with independently delayed network reads. Track the destination and each card separately.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
globalThis.localStorage = { getItem: () => 'USD', setItem() {} };
globalThis.document = { querySelectorAll: () => [] };
const { render } = await import('../app/v3/pages/health.js');

function visit({ tab, admin = true, desktop = true, wait = {}, data = {} } = {}) {
  globalThis.aqDesktop = desktop;
  const updates = new Map(), reads = [], visits = [], routes = [], writes = [];
  let alive = true, click;
  const el = {
    set innerHTML(html) { writes.push(html); },
    querySelector(selector) { return { set outerHTML(html) { updates.set(selector, html); visits.push(selector); } }; },
    addEventListener(event, fn) { if (event === 'click') click = fn; },
  };
  const answers = {
    '/health/agents': { agents: [{ agent: 'default', name: 'Ada', ok: true, problems: [] }] },
    '/health/issues': { items: [], fixer: { on: true, cap: { used: 2, cap: 8 } } },
    '/status': { gateway_running: true, version: '4.1', uptime_seconds: 3600 },
    '/usage/ledger': { total: { usd: 5 } }, '/system/stats': { memory: { used: 2 ** 30, total: 4 * 2 ** 30 } },
    ...data,
  };
  const read = async p => { reads.push(p); if (wait[p]) await wait[p].promise; return answers[p] || {}; };
  const A = { me: {}, agents: ['default'], agentName: () => 'Ada', av: () => '<i></i>', crumb() {},
    href: (...parts) => '#/' + parts.join('/'), isAdmin: () => admin, phone: () => false, go: route => routes.push(route),
    bar: () => ({ querySelector: () => ({ addEventListener() {} }) }), css: () => wait.style?.promise,
    h: read, ui: read, fail: part => 'Could not load ' + part, can: () => true };
  const done = render(A, { arg: tab ? [tab] : [], alive: () => alive }, el);
  return { reads, visits, writes, updates, done, routes, leave() { alive = false; },
    history() { click({ target: { closest: selector => selector.includes('h-tab') ? { dataset: { v: 'history' } } : null } }); } };
}

test('desktop Health paints real sections immediately and fills cards independently with one main status read', async () => {
  const slow = Promise.withResolvers(), style = Promise.withResolvers(), ledger = Promise.withResolvers();
  const v = visit({ wait: { style, '/health/agents': slow, '/usage/ledger': ledger, '/health/resume': ledger } });
  const first = v.writes[0];
  for (const label of ['System health', 'History', 'Efficiency', 'Your agents', 'Ada', 'The gateway', 'The fixer', 'Cost this week', 'RAM and disk']) assert.ok(first.includes(label), label);
  assert.match(first, /class="tbl sy-agtbl".*<th>State<\/th>/);
  assert.match(first, /What each agent uses/);
  assert.match(first, /class="sy-steps"/);
  assert.doesNotMatch(first, /class="sk|0 of|Your agents work|cost nothing|data-(?:fixer|retry|go|nfix|ccdone)/);
  v.history(); assert.deepEqual(v.routes, ['#/system/health/history']);
  await tick();
  assert.equal(v.reads.filter(p => p === '/status').length, 1);
  assert.match(v.updates.get('#h-parts'), /Version v4.1/);
  assert.match(v.updates.get('#h-server'), /1 of 4 GB/);
  assert.match(v.updates.get('#h-fixer'), /2 of 8/);
  assert.ok(!v.updates.has('#h-cost') && !v.updates.has('#h-agents'));
  assert.ok(!v.reads.includes('/health/memory'));
  slow.resolve(); await tick();
  assert.match(v.updates.get('#h-agents'), /1 of 1 working/);
  assert.ok(v.reads.includes('/health/memory'));
  ledger.resolve(); style.resolve(); await v.done;
  assert.match(v.updates.get('#h-cost'), /\$5\.00/);
  assert.equal(v.writes.length, 1, 'a slow card never replaces the page');
});

test('leaving while Health loads prevents stale actions, updates and secondary requests', async () => {
  const slow = Promise.withResolvers();
  const v = visit({ wait: { '/health/issues': slow } });
  await tick(); v.leave(); const seen = v.visits.slice(); slow.resolve(); await v.done; await tick();
  v.history(); assert.deepEqual(v.routes, []);
  assert.deepEqual(v.visits, seen);
  assert.ok(!v.reads.includes('/health/graph'));
  assert.equal(v.writes.length, 1);
});

test('failed checks never claim a healthy system, free usage, or an inactive fixer', async () => {
  const missing = Promise.withResolvers();
  const v = visit({ wait: { '/health/issues': missing }, data: { '/usage/ledger': {} } });
  missing.reject(Error('unavailable')); await v.done;
  assert.match(v.updates.get('#h-summary'), /Some checks did not load/);
  assert.match(v.updates.get('#h-fixer'), /Unavailable/);
  assert.match(v.updates.get('#h-cost'), /did not load/);
  assert.doesNotMatch([...v.updates.values()].join(''), /cost nothing|fixer is off|Your agents work/);
});

test('desktop history, efficiency and member views request only their own data', async () => {
  for (const [config, path, label] of [[{ tab: 'history' }, '/health/issues', 'Fixed and proven'],
    [{ tab: 'efficiency' }, '/health/efficiency', 'By agent'], [{ admin: false }, '/health/mine', 'Your agents']]) {
    const v = visit(config);
    assert.ok(v.writes[0].includes(label)); assert.doesNotMatch(v.writes[0], /class="sk/);
    await v.done; assert.deepEqual(v.reads, [path]);
  }
});

test('ordinary browser visits retain the existing loader and populated cards', async () => {
  const v = visit({ desktop: false }); await v.done;
  assert.match(v.writes[0], /Checking every agent/);
  assert.match(v.writes.at(-1), /Your agents work/);
  assert.match(v.writes.at(-1), /Version v4.1/);
});

test('missing engine and budget details do not invent a stopped gateway or a zero limit', async () => {
  const v = visit({ data: { '/status': {}, '/health/issues': { items: [], fixer: { on: true } } } });
  await v.done;
  assert.match(v.updates.get('#h-parts'), /Unavailable/);
  assert.doesNotMatch(v.updates.get('#h-parts'), /Stopped/);
  assert.doesNotMatch(v.updates.get('#h-fixer'), /0 of 0/);
});
