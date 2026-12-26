// The Memory page shows the notes at once (27 Dec 2026): it waited for the engine's plugin list, 10 s, before it showed anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../app/v3/pages/memory.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise(r => setTimeout(r, 5));

// the page's own code, with the parts it draws from replaced by plain ones that say their name
function load() {
  const names = 'icon esc ago bytes alone plural sentence head tag btn icbtn card empty sk skHead skLines stateCard tryAgain arr Count pic topicPic agentHome readText writeText splitNotes joinNotes byteLen showingBtn pickedAgent rememberAgent'.split(' ');
  const body = src.replace(/^import .*$/gm, '').replace(/^export /gm, '') + '\nreturn { render };';
  const say = n => (...a) => n + '(' + a.filter(x => typeof x === 'string').join('|') + ')';
  const f = Object.fromEntries(names.map(n => [n, say(n)]));
  Object.assign(f, { esc: String, arr: (o, k) => o?.[k] || [], splitNotes: t => (t ? t.split('\n') : []), pickedAgent: () => 'one', agentHome: (A, id) => '/' + id, readText: async (A, id, p) => (p.endsWith('MEMORY.md') ? 'note of ' + id : ''), rememberAgent() {} });
  return new Function(...names, body)(...names.map(n => f[n]));
}
function setup() {
  const asked = [], open = {};
  const late = { innerHTML: '' };
  const el = { innerHTML: '', querySelector: s => (s === '.ag-mlate' ? late : null), querySelectorAll: () => [] };
  let alive = true, pop = null;
  const A = { css: async () => {}, agents: [{ name: 'one' }, { name: 'two' }].map(x => x.name), isAdmin: () => true, agentName: a => a, agentTitle: () => '', av: () => '', bar() {}, popover: (t, l) => { pop = l; },
    h: (p, id) => { asked.push(p + ' ' + id); if (p === '/files') return Promise.resolve({ entries: [] }); return new Promise(r => { open[p + ' ' + id] = r; }); } };
  return { A, el, late, asked, open, r: { alive: () => alive }, leave: () => { alive = false; }, pick: i => { el.onclick({ target: { closest: s => (s === '#ag-show' ? {} : null) } }); pop[i].run(); } };
}

test('the notes are there before the memory providers and the plugin list answer, and those are asked one after the other', async () => {
  const s = setup(); await load().render(s.A, s.r, s.el); await tick();
  assert.match(s.el.innerHTML, /note of one/); assert.match(s.el.innerHTML, /ag-mlate">card\(Memory provider\|skLines/, 'the lower part says it is coming');
  assert.deepEqual(s.asked, ['/files one', '/memory one']);
  s.open['/memory one']({ providers: [{ name: 'honcho', status: 'ready' }], active: '' }); await tick();
  assert.match(s.late.innerHTML, /Honcho/); assert.doesNotMatch(s.late.innerHTML, /Long chats/); assert.equal(s.asked.at(-1), '/dashboard/plugins/hub one');
  const above = s.el.innerHTML;
  s.open['/dashboard/plugins/hub one']({ providers: { context_options: [{ name: 'compressor' }], context_engine: 'compressor' } }); await tick();
  assert.match(s.late.innerHTML, /Long chats/); assert.equal(s.el.innerHTML, above, 'the notes above are not drawn again, so a note being written stays');
});
test('an answer for the agent shown before is dropped, and after you left nothing more is asked', async () => {
  const s = setup(); await load().render(s.A, s.r, s.el); await tick();
  s.pick(2); await tick(); assert.match(s.el.innerHTML, /note of two/);
  s.open['/memory one']({ providers: [{ name: 'old', status: 'ready' }] }); await tick();
  assert.equal(s.late.innerHTML, ''); assert.ok(!s.asked.includes('/dashboard/plugins/hub one'));
  s.leave(); s.open['/memory two']({ providers: [] }); await tick(); assert.ok(!s.asked.includes('/dashboard/plugins/hub two'));
});
