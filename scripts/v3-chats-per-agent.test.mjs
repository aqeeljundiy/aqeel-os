// Chats per agent (boards "aqeelOS | Next Version", section Chat, approved 23 Dec 2026). The owner: "it literally shows all of the
// agent like an inbox. I don't really like that. I want to separate it per agent, since every user will have like a different
// dedicated agent". This takes the place of the shared list with an agent filter (round 9) and of the "All agents" row in the
// picker (22 Dec): the list is always one agent's, and every agent's chats stand on one page, Manage chats.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../app/v3/' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const chat = read('pages/chat.js'), manage = read('pages/chat-manage.js'), frame = read('frame.js'), app = read('app.js'), css = read('pages/chat.css');
// a pure helper taken out of a page that needs the browser
const take = (src, from, to, deps = {}) => { const i = src.indexOf(from), j = src.indexOf(to, i); assert.ok(i >= 0 && j > i, from); return new Function(...Object.keys(deps), src.slice(i, j).replace(/^export /gm, '') + `\nreturn { listOf, listsOf };`)(...Object.values(deps)); };

test('each agent has its own list, also for the kind that is shown', () => {
  const S = { by: {}, scope: 'chats' }, { listOf, listsOf } = take(chat, 'const listOf = ', '\nconst strip', { S });
  const a = listOf('ada'); a.rows = [{ id: '1' }];
  assert.equal(listOf('ada'), a, 'the same list again'); assert.equal(listOf('grace').rows, null, 'another agent never gets it');
  assert.notEqual(listOf('ada', 'runs'), a); assert.equal(listsOf('ada').length, 2); assert.equal(listsOf('grace').length, 1);
});

test('only the open agent is asked for its chats, never all of them', () => {
  const load = chat.slice(chat.indexOf('const loadList = '), chat.indexOf('const tick = '));
  assert.equal((load.match(/A\.h\('\/sessions'/g) || []).length, 1); assert.match(load, /A\.h\('\/sessions', a, /);
  assert.doesNotMatch(load, /A\.agents\.map/);
  assert.match(load, /key = `chats:\$\{a\}:\$\{scope\}`/, 'what this browser kept is per agent too');
  assert.match(load, /mine = \(\) => r\.alive\(\) && agent === a && S\.scope === scope/, 'a late answer of another agent draws nothing');
  assert.match(load, /if \(L\.ask !== ask\) return;/, 'an older answer never replaces a newer one');
});

test('it never says "no chats" before the box has answered, and what failed keeps the old list', () => {
  const draw = chat.slice(chat.indexOf('const drawList = '), chat.indexOf('const kept = keep(A)'));
  assert.ok(draw.indexOf('markIn(rowsEl') < draw.indexOf('No chats yet'), 'the mark comes first'); assert.match(draw, /if \(!L\.rows\) \{ markIn\(/);
  assert.match(draw, /did not answer\. These chats may be out of date\./);
  assert.doesNotMatch(chat + css, /cx-sk-row|preCard\('Loading chats/, 'no grey rows and no second way of loading');
});

test('a person starts in their own agent; the address or the picker changes it for this visit', () => {
  const agents = ['default', 'ads', 'shop'], pick = (me, agent) => { const A = { me, agents, agent }; const f = name => frame.match(new RegExp(`const ${name} = (.*);\\n`))[1]; return new Function('A', `const F_homeAgent = ${f('F_homeAgent')}; const F_curAgent = ${f('F_curAgent')}; return [F_homeAgent(), F_curAgent()];`)(A); };
  assert.deepEqual(pick({ agent: 'ads' }, ''), ['ads', 'ads']);
  assert.deepEqual(pick({ agent: 'ads' }, 'shop'), ['ads', 'shop'], 'the one they talk to now');
  assert.deepEqual(pick({ agent: 'gone' }, 'gone'), ['default', 'default'], 'an agent that is not theirs any more is never opened');
  assert.deepEqual(pick({}, ''), ['default', 'default']);
  assert.match(chat, /let agent = a0 && A\.agents\.includes\(a0\) \? a0 : A\.curAgent\(\);/);
  assert.match(chat, /if \(S\.of !== A\.me\?\.id\) \{ S\.of = A\.me\?\.id; S\.by = \{\};/, 'another person on this browser never sees the last one\'s list');
  const session = readFileSync(new URL('../app/v3/session.js',import.meta.url),'utf8');
  assert.match(app, /hide: hideSession/);
  assert.match(app, /function hideSession\(explicit\) {[^]*?A\.me = null; A\.setAgent\?\.\(''\)/);
  for (const action of ['expired','signOut','resume']) assert.match(session.split('function '+action+'(')[1].split('\n  }')[0], /lock\((true|false)\)/);
  assert.match(session, /function lock\(explicit\) {[^]*?hide\(explicit\)/);
});

test('the switcher: your agent first, then the others with their pictures; one agent has no switcher', () => {
  assert.match(chat, /A\.agents\.length < 2 \? `<span class="cx-ag">/);
  assert.match(chat, /'<div class="cmd-group">Your agent<\/div>' \+ one\(home\)/); assert.match(chat, /<div class="cmd-group">Other agents<\/div>/);
  assert.match(chat, /on: a === agent, lead: A\.av\(a, ph \? 32 : 28\)/, 'a picture, never a first letter');
  assert.match(chat, /placeholder="Find an agent"/);
  assert.match(chat, /waits\(a\) \? \{ tag: 'Needs you', tone: 'cau' \} : tags\[a\]/, 'a chat that waits with another agent is said in the switcher');
  assert.match(chat, /if \(!sid\) A\.carryDraft\(agent, a\);[^\n]*\n\s*A\.setAgent\(a\);/, 'what you typed goes along to the agent you pick');
  assert.match(frame, /A\.carryDraft\(id, a\); A\.setAgent\(a\); A\.toast\('Now talking to '/, 'also from the account menu');
  assert.match(css, /\.cx-ag > span:not\(\.av\) \{[^}]*text-overflow: ellipsis/, 'a long name is cut with dots');
});

test('every agent\'s chats stay in one place, for admins, and Manage chats of one agent asks only that one', () => {
  assert.match(chat, /A\.isAdmin\(\) \? row\(\{ label: "Every agent's chats", icon: 'archive' \}, 'every'\) : ''/);
  assert.match(chat, /if \(x\.dataset\.i === 'manage'\) A\.go\('#\/agents'\); else if \(x\.dataset\.i === 'every'\) A\.go\('#\/chat\/manage'\)/);
  assert.match(chat.slice(chat.indexOf('const filterMenu'), chat.indexOf('const rowFor')), /label: 'Manage chats'.*A\.go\(A\.href\('chat', 'manage', agent\)\)/);
  assert.doesNotMatch(chat, /class="cx-lf"/);
  assert.match(manage, /S\.total = Math\.max\(data\.total, rows\.length\)/);
});

test('what a chat row says: the app it came from as a logo, whose chat it is, else the last words', () => {
  assert.match(chat, /const WEB = \['web', 'api_server', 'bot_room'\];/);
  assert.match(chat, /WEB\.includes\(s\.source \|\| 'web'\) && !s\.external\) return ''/);
  assert.doesNotMatch(chat, /class="cx-r2 cx-source"/);
  assert.match(chat, /role="img" aria-label="\$\{esc\(nm\)\}" title="\$\{esc\(nm\)\}"/, 'the logo has the app\'s name for a screen reader');
  assert.match(chat, /s\.person \? `\$\{s\.person\}'s chat` : s\.said/);
  assert.match(chat, /s\.message_count \? plural\(s\.message_count, 'message'\) : 'No messages yet'/, 'never "no messages" for a chat that has some');
});

test('the tab highlight does not throw when the frame has no More tab', () => {
  assert.match(app, /const more = \$\('#more'\); if \(more\) \{/);
  // Code is a half of the Chat tab on a phone, so it lights Chat and not More
  assert.match(app, /const key = r\.sec\.id === 'code' && !\$\('\.tab\[data-k="code"\]'\) \? 'chat' : r\.sec\.id;/);
});

test('a running reply can always be stopped: in the box, and in the bar above it once something is typed', () => {
  const t = read('pages/chat-thread.js'), c = read('pages/chat-composer.js');
  assert.match(c, /const send = running && !text \? `<button class="cx-send stop/);
  assert.match(c, /if \(ready\) o\.onRow\?\.\(\);/); assert.match(t, /onRow: \(\) => \{ if \(running\(\)\) drawRun\(\); \}/);
  // whatever hides it in the box (words, a file, a question that waits), the bar has it
  assert.match(t, /const needStop = \(\) => running\(\) && !comp\.el\.querySelector\('\[data-c="stop"\]'\);/);
  assert.match(t, /needStop\(\) && st\.state !== 'lost' \? btn\('Stop', \{ cls: 'btn-sm', icon: 'stop', attrs: 'data-rb="stop"' \}\)/);
  assert.match(t, /if \(asks\(\)\) return needStop\(\) \? \{ state: 'you'/);
  assert.match(t, /else if \(a === 'stop'\) \{ b\.disabled = true; stop\(\); \}/);
});

test('Manage chats: what is ticked for one agent can never be deleted from another\'s list', () => {
  assert.match(manage, /if \(to !== M\.agent \|\| M\.of !== A\.me\?\.id\) \{ M\.picked\.clear\(\);/, 'another agent or another person starts with nothing ticked');
  assert.match(manage, /for \(const k of M\.picked\) if \(!here\.has\(k\)\) M\.picked\.delete\(k\);/, 'and only a chat on the list can stay ticked');
  assert.equal((manage.match(/if \((?:!r\.alive\(\) \|\| )?n !== asked\) return;/g) || []).length, 2, 'a late answer about another agent draws nothing');
});

test('what one person typed is put aside when another signs in on the same browser, and is back when they return', async () => {
  const L = new Map(), ls = { getItem: k => L.get(k) ?? null, setItem: (k, v) => { L.set(k, String(v)); ls[k] = 1; }, removeItem: k => { L.delete(k); delete ls[k]; } };
  for (const k of ['getItem', 'setItem', 'removeItem']) Object.defineProperty(ls, k, { enumerable: false });
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'); Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
  const { ownDrafts } = await import('../app/v3/snap.js');
  ls.setItem('draft:ads:new', '"from before"'); ownDrafts('ana'); assert.equal(L.get('draft:ads:new'), '"from before"', 'the first person here keeps what is there');
  ls.setItem('allowAll:new:ads', 'true'); ownDrafts('ben'); assert.equal(L.get('draft:ads:new'), undefined); assert.equal(L.get('allowAll:new:ads'), undefined, 'nor what they allowed');
  ls.setItem('draft:ads:new', '"by Ben"'); ownDrafts('ana'); assert.equal(L.get('draft:ads:new'), '"from before"'); ownDrafts('ben'); assert.equal(L.get('draft:ads:new'), '"by Ben"');
  if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage;
});

test('the loading line starts at the divider and stays in the chat, never over the chat list (owner, 23 Dec 2026)', () => {
  const css = readFileSync(new URL('../app/v3/pages/chat.css', import.meta.url), 'utf8');
  const rule = /\.cx-host:has\(\.cx-tin\.wait\)::before \{([^}]*)\}/.exec(css)?.[1] || '';
  assert.match(rule, /left: 0; right: 0;/, 'as wide as the chat'); assert.doesNotMatch(rule, /transform|width: \d/);
  assert.match(css, /@keyframes cx-line \{ from \{ background-position: -43% 0; \} to \{ background-position: 143% 0; \} \}/, 'only the colour in it moves');
});
