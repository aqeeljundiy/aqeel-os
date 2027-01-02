import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// a stand-in page: elements that remember what was written in them, and nothing that draws
const node = () => {
  const parts = {}, set = new Set(), on = {};
  return {
    dataset: {}, style: {}, value: '', innerHTML: '', hidden: false, clientWidth: 640, clientHeight: 600, isConnected: true, on,
    classList: { add: k => set.add(k), remove: k => set.delete(k), toggle: (k, v) => (v ? set.add(k) : set.delete(k)), contains: k => set.has(k) },
    querySelector: k => (parts[k] ||= node()), querySelectorAll: () => [], contains: () => false, matches: () => false, setAttribute() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 600 }),
    addEventListener: (k, f) => { on[k] = f; }, removeEventListener() {}, focus() {}, blur() {},
  };
};
const html = node(), doc = { ...node(), documentElement: html, body: node(), visibilityState: 'visible', activeElement: null, querySelectorAll: () => doc.open || [] };
Object.assign(globalThis, { document: doc, innerWidth: 1440, innerHeight: 860, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {}, window: globalThis });
globalThis.ResizeObserver = globalThis.MutationObserver = class { observe() {} disconnect() {} };
const { panel } = await import('../app/v3/pages/code-panel.js'), { webTab } = await import('../app/v3/pages/code-web.js');
const thread = readFileSync(new URL('../app/v3/pages/code-thread.js', import.meta.url), 'utf8');

test('a page or an artifact comes to the panel only for the open chat, on a wide window, while nothing else is open', () => {
  const A = { me: { id: 'a' }, phone: () => false }, looked = [], look = panel.look; panel.look = async x => { looked.push(x.url || x.slug); };
  try {
    const at = (c, on = true) => panel.point(A, {}, { id: 'pc', on }, { id: 'shop' }, c && { id: c }, () => {}, () => null);
    const page = { kind: 'page', url: 'https://harbor.test/', chatId: 'here' }, art = { kind: 'art', slug: 'plan', chatId: 'here' };
    at('here'); assert.equal(panel.made(page), true); assert.equal(panel.made(art), true); assert.deepEqual(looked, ['https://harbor.test/', 'plan']);
    assert.equal(panel.made({ ...page, url: '' }), false);
    at('other'); assert.equal(panel.made(page), false); at(null); assert.equal(panel.made(page), false);
    at('here', false); assert.equal(panel.made(page), false); at('here');
    globalThis.innerWidth = 1000; assert.equal(panel.made(page), false); globalThis.innerWidth = 1440;
    A.phone = () => true; assert.equal(panel.made(page), false); A.phone = () => false;
    doc.open = [{ offsetWidth: 300 }]; assert.equal(panel.made(page), false); doc.open = [];
    assert.equal(looked.length, 2);
  } finally { panel.look = look; }
});

test('what stood in the run before this page looked moves nothing, a live step does', () => {
  assert.match(thread, /const now = run\.read; run\.read = true;/);
  assert.match(thread, /opened = now && panel\.made\(x\) \? null : x/);
});

const preview = async (state, pc = { id: 'pc', on: true }) => {
  const tools = node(), body = node(), calls = [], toasts = [];
  const A = { me: { id: 'a' }, toast: t => toasts.push(t), ui: async () => { throw Error('no picture'); } };
  const ctx = { A, p: { id: 'shop', name: 'Shop' }, c: { id: 'here' }, pc, phone: false, chat: {},
    api: async (route, b) => { calls.push([route.split('?')[0], b]); if (route.startsWith('/dev')) return { info: { kind: 'static' }, preview: 'http://127.0.0.1:4322/p/shop/' }; if (state.fail && b?.url) throw Error(state.fail); return { ...state }; } };
  const tab = webTab(ctx, tools, body); await new Promise(r => setTimeout(r, 30));
  return { tab, calls, toasts, say: body.querySelector('.cn-say'), line: body.querySelector('.cn-webnote'), address: tools.querySelector('input') };
};
const state = more => ({ state: 'running', tab: 't1', aiTab: 't1', url: 'https://harbor.test/view', title: 'Harbor', guard: {}, width: 640, height: 600, tabs: [{ id: 't1', url: 'https://harbor.test/view', title: 'Harbor' }], ...more });

test('Preview says that the page loads until its picture is there, and why a page did not open', async () => {
  const a = await preview(state()); try { assert.match(a.say.innerHTML, /Loading page/); assert.match(a.say.innerHTML, /harbor\.test/); assert.equal(a.address.value, 'harbor.test'); } finally { a.tab.leave(); }
  const b = await preview(state({ url: 'about:blank', loadError: 'Nothing answers at this address.', retryUrl: 'http://127.0.0.1:5173/' }));
  try { assert.match(b.say.innerHTML, /The page did not load/); assert.match(b.say.innerHTML, /Nothing answers at this address\./); assert.match(b.say.innerHTML, /data-w="retry"/); } finally { b.tab.leave(); }
  const c = await preview(state({ url: 'chrome-error://chromewebdata/', tabs: [{ id: 't1', url: 'chrome-error://chromewebdata/' }] }));
  try { assert.doesNotMatch(c.address.value, /chrome-error/); } finally { c.tab.leave(); }
});

test('a page Code opened in another tab is said in one line that stays until it is used or closed', async () => {
  const s = state({ aiTab: 't2', tabs: [{ id: 't1', url: 'https://docs.test/', title: 'Docs' }, { id: 't2', url: 'https://harbor.test/<b>', title: '<b>Harbor' }], url: 'https://docs.test/' }), a = await preview(s);
  try {
    assert.equal(a.line.hidden, false); assert.match(a.line.innerHTML, /Code opened &lt;b&gt;Harbor/); assert.match(a.line.innerHTML, /data-w="aitab"/); assert.equal(a.tab.busy(), true);
    a.tab.look('https://harbor.test/<b>'); await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(a.calls.filter(c => c[0] === '/browser/tab').map(c => c[1].id), ['t2'], 'Show goes to the tab that is there');
  } finally { a.tab.leave(); }
  const own = await preview(state()); try { assert.equal(own.line.hidden, true); assert.equal(own.tab.busy(), false); } finally { own.tab.leave(); }
});

test('in the app the page steps aside for a menu, not for the panel it stands in', async () => {
  const frames = [], box = (holds, x = 0) => ({ offsetWidth: 300, contains: () => holds, getBoundingClientRect: () => ({ left: x, top: 0, width: 300, height: 200 }) });
  globalThis.aqDesktop = { stage() {}, frame: r => frames.push(r) };
  try {
    doc.open = [box(true)];   // a panel that fills the window is a dialog and holds the page
    const a = await preview(state({ native: true }), { id: 'pc', on: true, here: true });
    try {
      assert.equal(frames.at(-1).visible, true); assert.deepEqual(frames.at(-1).overlays, []);
      doc.open = [box(true), box(false, 40)]; await new Promise(r => setTimeout(r, 450));
      assert.deepEqual(frames.at(-1).overlays, [{ x: 40, y: 0, width: 300, height: 200 }]);
    } finally { a.tab.leave(); }
  } finally { doc.open = []; delete globalThis.aqDesktop; }
});
