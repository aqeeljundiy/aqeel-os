import test from 'node:test';
import assert from 'node:assert/strict';
import { landing } from '../app/v3/pages/code.js';
import { conversationSwitch } from '../app/v3/pages/chat-ui.js';

const pc = (id, ...projects) => ({ id, projects, on: true });
const project = (id, ...chats) => ({ id, chats });
const waiting = (id, at) => ({ id, at, busy: 'waiting' });
test('Code prefers the most recent approval across authorized computers, respecting an explicit project', () => {
  const home = pc('local', project('first', { id: 'old' }), project('second', waiting('review', 1)));
  const other = pc('other', project('third', waiting('approve', 2)));
  const last = { project: 'first', chat: 'old' };
  const pick = p => landing([home, other], home, last, p);
  assert.equal(pick().c.id, 'approve');
  assert.equal(pick('first').c.id, 'old');
  assert.equal(pick('second').c.id, 'review');
  other.off = true;
  assert.equal(pick().c.id, 'review');
  other.off = false; other.denied = true;
  assert.equal(pick().c.id, 'review');
  other.denied = false; other.on = false;
  assert.equal(pick().c.id, 'review');
  home.projects[1].archived = true;
  assert.equal(pick().c.id, 'old');
});
test('an unavailable, archived or temporary last chat never silently selects another conversation', () => {
  const device = pc('local', project('first', { id: 'recent', at: 100 }, { id: 'old', at: 1 }));
  const pick = chat => landing([device], device, { project: 'first', chat });
  assert.equal(pick('old').c.id, 'old');
  assert.equal(pick('gone').c, null);
  device.projects[0].chats[1].temporary = true;
  assert.equal(pick('old').c, null);
  device.projects[0].chats[1] = { ...waiting('old', 9), archived: true };
  assert.equal(pick('old').c, null);
  device.off = true;
  assert.equal(pick('old'), null);
});
test('returning from Code preserves the read-only history or the private draft route', () => {
  const A = { me: {}, href: (...x) => '#/' + x.join('/'), can: () => true };
  for (const arg of [['sample','thread','history'], ['sample','new','private','thread']]) {
    conversationSwitch(A, { key: 'chat', arg });
    assert.ok(conversationSwitch(A, { key: 'code/build', arg: [] }).includes('#/chat/' + arg.join('/')));
  }
});

import { chatActivity, waitingChats } from '../app/v3/pages/chat-bell.js';
import { searcher } from '../app/v3/pages/chat-search.js';
const href = (...route) => '#/' + route.join('/');
test('a late activity response cannot badge a different person or reuse the previous title', async () => {
  const writes = [], chats = [{ state: 'you', agent: 'main', sid: 'same' }, { state: 'run' }];
  const A = { me: {}, agentName: String, href, ui: async () => ({ chats }), setCount: (...a) => writes.push(a), setWorking: (...a) => writes.push(a) };
  const stale = chatActivity(A);
  A.me = {};
  assert.equal(await stale, null);
  assert.deepEqual(writes, []);
  for (const title of ['First title', 'Next title']) {
    A.me = {};
    A.h = async () => ({ sessions: [{ id: 'same', title }] });
    assert.equal((await waitingChats(A))[0].chat, title);
    assert.deepEqual(writes.splice(0), [['chat', 1, true], ['chat', true]]);
  }
});
test('Search uses the displayed name, preserves grouped history and skips inaccessible computers', async () => {
  const A = { me: {}, agents: ['main'], agentName: String, href, av: String, h: async () => ({}),
    can: k => k === 'chat' || k === 'code/build',
    chatRows: () => [{ agent: 'main', id: 'first', routeCount: 2, displayTitle: 'Launch plan' }],
    ui: async path => path === '/chat/conversations' ? { hits: [{ id:'first', routeCount:2 }] }
      : path === '/code/work' ? { computers: [{ ...pc('other', { name: 'Launch hidden' }), off: true }, pc('here', { id: 'project', name: 'Launch tools' })] } : {hits:[]} };
  const results = await Promise.all(searcher(A).find('launch'));
  assert.deepEqual(results.find(x => x.g === 'Chats').hits.map(x => x.href), ['#/chat/main/first/history']);
  assert.deepEqual(results.find(x => x.g === 'Code').hits.map(x => x.label), ['Launch tools']);
});

import { sidebarLayout } from '../app/v3/nav.js';
import { listGroups, listFolds } from '../app/v3/pages/chat-ui.js';

test('the menu gives way first, followed by the preferred widths and then Chats', () => {
  for (const menu of [256, 56]) for (const chats of [288, 0]) {
    assert.deepEqual(sidebarLayout(1440, menu, chats), { menu, chats, panel: 0 });
    assert.deepEqual(sidebarLayout(1280, menu, chats), { menu, chats, panel: 0 });
  }
  assert.deepEqual(sidebarLayout(1440, 256, 288, 480), { menu: 56, chats: 288, panel: 480 });
  assert.deepEqual(sidebarLayout(1280, 256, 288, 480), { menu: 56, chats: 240, panel: 420 });
  assert.deepEqual(sidebarLayout(1024, 256, 288, 480), { menu: 56, chats: 0, panel: 420 });
  assert.deepEqual(sidebarLayout(768, 256, 288), { menu: 56, chats: 240, panel: 0 });
  assert.deepEqual(sidebarLayout(768, 256, 0), { menu: 56, chats: 0, panel: 0 });
});
test('folded groups show counts and state, stay scoped, and never hide Needs you', () => {
  const prior = globalThis.localStorage, data = new Map();
  globalThis.localStorage = { getItem: k => data.get(k), setItem: (k,v) => data.set(k,v) };
  try {
    const prefs = (id = 1, agent = 'main') => listFolds({id}, 'chat', agent);
    assert.equal(prefs().closed('Older'), true);
    prefs().set('Working',true); prefs().set('Needs you',true);
    assert.equal(prefs(2).closed('Working'), false);
    assert.equal(prefs(1,'other').closed('Working'), false);
    const text = listGroups(['Working','Working','Needs you'], prefs => prefs, prefs(), x => '[' + x + ']', () => true, () => true);
    assert.match(text, /aria-expanded="false".*Working.*Unread.*>2</);
    assert.doesNotMatch(text, /\[Working\]|data-group="Needs you"/);
    assert.match(text, /\[Needs you\]/);
  } finally { if (prior === undefined) delete globalThis.localStorage; else globalThis.localStorage = prior; }
});
