// On a slow line Code stood white for five seconds on its first opening, and Flows for longer (2 Jan 2027, a live check). The page
// says what is coming, and the files of the main pages come by themselves once the first page stands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { v3For } from '../app/v2-page.mjs';

const app = readFileSync(new URL('../app/v3/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const part = app.slice(app.indexOf('const ownPage ='), app.indexOf('function openMenu()'));
const links = n => Array.from({ length: n }, (_, i) => ({ cloneNode: () => ({ href: 'f' + i }) }));
function rig({ phone = false, connection, children = links(6) } = {}) {
  const asked = [], timers = [], page = { isConnected: true, innerHTML: '' }, cur = {};
  const X = runInNewContext(part + '\n({ readRest, sayWait, ownPage })', { cur, navigator: { connection }, phone: () => phone, preMark: () => '<mark>', esc: s => s.replace(/</g, '&lt;'),
    $: s => (s === '#landing' ? children && { content: { children } } : null), window: { requestIdleCallback: f => f() }, setTimeout: (f, ms) => timers.push([f, ms]), document: { head: { append: l => asked.push(l) } } });
  return { ...X, asked, timers, page, cur };
}

test('the files of the other pages come after the first one, four at a time, behind everything else, and once', () => {
  const x = rig(); x.readRest(); x.readRest();
  assert.deepEqual(x.asked, []); assert.equal(x.timers.length, 1); assert.ok(x.timers[0][1] >= 2000, 'not while the first page still loads');
  x.timers[0][0]();
  assert.deepEqual(x.asked.map(l => l.href), ['f0', 'f1', 'f2', 'f3']); assert.ok(x.asked.every(l => l.fetchPriority === 'low'));
  x.asked[1].onload(); assert.equal(x.asked.length, 5);
  x.asked[0].onerror(); assert.equal(x.asked.length, 6, 'one that fails does not stop the others');
  for (const l of x.asked.slice(2)) l.onload(); assert.equal(x.asked.length, 6);
});

test('a phone, a line that saves data and a very slow one read a page when it is opened', () => {
  for (const o of [{ phone: true }, { connection: { saveData: true } }, { connection: { effectiveType: 'slow-2g' } }, { connection: { effectiveType: '2g' } }]) { const x = rig(o); x.readRest(); assert.equal(x.timers.length, 0); }
  const x = rig({ connection: { effectiveType: '4g' }, children: null }); x.readRest(); x.timers[0][0](); assert.deepEqual(x.asked, []);
  assert.match(app, /draw\(\)\.then\(readRest\);\n\}/);
});

test('what comes ahead holds every file the four pages ask for on the way', async () => {
  const html = await v3For('/', 'ab0123456789'), list = html.split('<template id="landing">')[1].split('</template>')[0], all = html.split('<template id="landing">')[0] + list;
  const host = readFileSync(new URL('../app/v3/pages/flow-host.js', import.meta.url), 'utf8');
  const wants = ['pages/chat.js', 'pages/code.js', 'pages/agents.js', 'pages/flows.js', 'flow.css', ...[...host.matchAll(/import\('\.\/([\w-]+\.js)'\)/g)].map(m => 'pages/' + m[1])];
  assert.ok(wants.length > 8);
  for (const f of wants) assert.ok(all.includes('/' + f + '"'), f);
  for (const [, f] of all.matchAll(/href="\/app\/v3\/_b\/ab0123456789\/([^"]+)"/g)) assert.ok(readFileSync(new URL('../app/v3/' + f, import.meta.url)).length, f);
});

test('Chat and Code say what is coming while their page is empty, other pages keep their own way', () => {
  const open = (now, change = () => {}) => { const x = rig(); x.cur.r = { sec: { id: 'code', label: 'Code <1>' } }; x.sayWait(x.page, x.cur.r, now); const at = x.page.innerHTML; change(x); x.timers.forEach(([f]) => f()); return [at, x.page.innerHTML, x.timers[0]?.[1]]; };
  const [at, later, ms] = open();
  assert.equal(at, '', 'a quick page never shows it'); assert.equal(ms, 240);
  assert.match(later, /^<div class="pg-pre" role="status"/); assert.match(later, /Loading Code &lt;1>/);
  assert.match(open(true)[0], /Loading Code/, 'one that says it already goes on saying it');
  for (const change of [x => { x.page.firstChild = {}; }, x => { x.cur.r = {}; }, x => { x.page.isConnected = false; }]) assert.equal(open(false, change)[1], '', 'drawn, left or gone');
  const x = rig();
  assert.deepEqual([['chat', 'chat'], ['code', 'code/build'], ['code', 'code/settings'], ['agents', 'agents/profiles']].map(([id, key]) => x.ownPage({ sec: { id }, key })), [true, true, false, false]);
  assert.match(app, /if \(ownPage\(r\) && !chatHop\) sayWait\(page, r, said\);/, 'not from one chat to another');
});
