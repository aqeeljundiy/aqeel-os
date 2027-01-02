// Pages open on what you last saw, and say when they are slow (owner, 21 Dec 2026: "the loading is pretty slow ... I don't
// know whether it's loading or stuck"). app/v3/snap.js, the router in app.js, the chat list in pages/chat.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// a stand-in localStorage, so the kept values can be tried in node
const store = () => {
  const m = new Map();
  const ls = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
  return new Proxy(ls, { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: (t, k) => (m.has(k) ? { enumerable: true, configurable: true, value: m.get(k) } : Object.getOwnPropertyDescriptor(t, k)) });
};

test('kept values belong to one person, stay small, and all go on sign out', async () => {
  globalThis.localStorage = store();
  const { keep, forget } = await import('../app/v3/snap.js');
  const rina = { me: { id: 'u1' } }, budi = { me: { id: 'u2' } };
  keep(rina).set('chats:chats', { rows: [1, 2] });
  assert.deepEqual(keep(rina).get('chats:chats').v, { rows: [1, 2] });
  assert.equal(keep(budi).get('chats:chats'), null, 'another person on this browser never sees them');
  keep(rina).set('big', 'x'.repeat(500e3));
  assert.equal(keep(rina).get('big'), null, 'a page too big to keep is not kept');
  localStorage.setItem('aq3-rail', '1');
  localStorage.setItem('aq3-chats-folded', '1');
  const old = ['aq3-cn-draft:example', 'aq3-cn-queue:example', 'aq3-cn-queue:person:computer:chat'];
  for (const key of old) localStorage.setItem(key, 'unsent');
  forget();
  for (const key of old) assert.equal(localStorage.getItem(key), null, key);
  assert.equal(localStorage.getItem('aq3-chats-folded'), '1');
  assert.equal(keep(rina).get('chats:chats'), null);
  assert.equal(localStorage.getItem('aq3-rail'), '1', 'only kept pages go, not the layout settings');
  delete globalThis.localStorage;
});

test('every page opens on its kept copy, and sign out forgets them', () => {
  const app = src('app.js'), snap = src('snap.js'), frame = src('frame.js');
  assert.match(app, /pageLeave\(\);/);
  assert.match(app, /pageStart\(A, location\.hash \|\| '#\/', page, def\.label, held\);\n  draw\(\)\.then\(readRest\);/);
  assert.match(app, /function signedOut\(\) { if \(A.me\) A.session.expired\(\); }/);
  assert.match(app, /forget\(explicit\); noAgent\(\);/);
  assert.match(app, /A.session.signOut\('\/auth\/logout'\)/);
  for (const entry of [app,frame]) assert.match(entry, /A.session.signOut\('\/auth\/logout-all'\)/);
  // still; round 12 (owner, 22 Dec 2026: "this loading line, I don't like it"): no line over it, the small mark by the page
  // name says when it is from; a failure card is never kept; the chat keeps its own list
  assert.match(snap, /snap\.inert = true/);
  assert.match(snap, /tick\.title = `Showing this page from \$\{hhmm\(kept\.at\)\}\. Updating it now\.`/);
  assert.match(snap, /!page\.querySelector\('\[data-retry\]'\)/);
  assert.match(snap, /\^#\\\/\?chat/);
  // a page with nothing kept shows the preloader (after 300 ms, in CSS), and offers Try Again after 12 s (round 12)
  assert.match(snap, /SLOW = 12e3, GIVE_UP = 15e3/);
  assert.match(snap, /<span class="pg-pre-t">The AI box is slow to answer<\/span><span class="pg-pre-s">Still trying after \$\{SLOW \/ 1e3\} s<\/span><button class="btn" type="button" data-retry>Try Again<\/button>/);
  const css = src('aqeelos.css');
  assert.match(css, /\.page\.under-snap \{ display: none !important; \}/);
});

// 23 Dec 2026, chats per agent: the list is one agent's, so only that one is asked (v3-chats-per-agent.test.mjs)
test('the chat list asks only the open agent, over the list kept from last time, and the last words come after it', () => {
  const js = src('pages/chat.js');
  assert.doesNotMatch(js, /Promise\.all\(\[?Promise\.all\(A\.agents\.map|A\.agents\.map\(a => A\.h\('\/sessions'/, 'no longer waits for every agent');
  assert.match(js, /const k = fromKept && kept\.get\(key\); if \(k\?\.v\?\.rows\?\.length\) \{ L\.rows = k\.v\.rows;/);
  assert.match(js, /kept\.set\(key, \{ rows: L\.rows, total: L\.total \}\)/);
  assert.match(js, /save\(\); draw\(\);\n[^\n]*\n\s*Promise\.all\(\[nowP, lastWords\(A, a, got\)\]\)/, 'the rows never wait for the last words');
  assert.match(js, /if \(document\.visibilityState === 'visible'\) loadList\(\); \}, 20000\)/, 'the 20 s refresh rests while the tab is hidden');
});

test('the top bar and the tab bar stay above the page while it changes', () => {
  const css = src('aqeelos.css');
  assert.match(css, /\.tabs \{ view-transition-name: tabbar; \}/);
  assert.match(css, /::view-transition-group\(topbar\), ::view-transition-group\(tabbar\) \{ z-index: 2;/);
  assert.match(css, /\.page-snap \{ view-transition-name: none; \}/);
  assert.match(css, /::view-transition-old\(topbar\), ::view-transition-old\(tabbar\) \{ display: none; \}/, 'no old title fading over the new one');
});

test('expiry parks unsent words only for the same account, and explicit logout clears drafts, queues, list memory and stale writers', async t=>{
 const L=globalThis.localStorage=store();globalThis.sessionStorage=store();
 t.after(()=>{delete globalThis.localStorage;delete globalThis.sessionStorage});
 const {keep,ownDrafts,forget}=await import('../app/v3/snap.js');
 const A={me:{id:'first'}},old=keep(A);
 ownDrafts('first');L.setItem('draft:agent:new','"private draft"');
 const draft='aq3-keep:code-draft:["first","computer","project","chat"]',queue=draft.replace('keep:code-draft','cn-queue'),rewind=draft.replace('code-draft','code-rewind');
 for(const k of [draft,queue,rewind,'aq3-alias:first:test','aq3-pinned:first','aq3-cn-tree:project'])L.setItem(k,'unsent');
 old.set('page:#/code/build/project/chat',{html:'old transcript'});ownDrafts('first');assert.equal(old.get('page:#/code/build/project/chat'),null);
 old.set('last','private list');sessionStorage.setItem('aq3-prompt','sensitive');
 forget(false);assert.equal(old.get('last'),null);assert.equal(L.getItem('draft:agent:new'),null);
 for(const k of [draft,queue,rewind])assert.equal(L.getItem(k),'unsent');
 assert.equal(sessionStorage.getItem('aq3-prompt'),null);
 A.me={id:'second'};ownDrafts('second');assert.equal(L.getItem('draft:agent:new'),null);
 old.set('last','late transcript');assert.equal(keep(A).get('last'),null);
 A.me={id:'first'};ownDrafts('first');assert.equal(L.getItem('draft:agent:new'),'"private draft"');
 forget(true);assert.deepEqual(Object.keys(L),[]);
});

test('a quota failure moving drafts never hands their contents or permissions to the next person', async t=>{
 const L=globalThis.localStorage=store();t.after(()=>{delete globalThis.localStorage});
 const {agentDraftStore}=await import('../app/v3/pages/chat-composer.js');
 const {ownDrafts}=await import('../app/v3/snap.js');
 const A={me:{id:'first'}},key='draft:ads:new';
 ownDrafts('first');const first=agentDraftStore(A);
 first.set(key,'private');first.set('allowAll:new:ads',true);
 const save=L.setItem;L.setItem=(k,v)=>{if(k.startsWith('aq3-drafts:'))throw Error('full');save(k,v)};
 A.me={id:'second'};ownDrafts('second');const second=agentDraftStore(A);
 assert.equal(second.get(key,''),'');assert.equal(second.get('allowAll:new:ads',false),false);
 second.set(key,'overwritten');first.set(key,'stale');
 assert.equal(L.getItem(key),'"private"');
 L.setItem=save;ownDrafts('second');assert.equal(second.get(key,''),'');
 A.me={id:'first'};ownDrafts('first');assert.equal(agentDraftStore(A).get(key,''),'private');
});
