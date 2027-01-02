// The chat's pictures, names, take back and memory fill (app/chat-extras.mjs, 21 Dec 2026), against a real state.db
// made here and a stand-in for the engine's SessionDB (its rewind is the engine's own; this checks what we send it).
import {liveRecord} from '../app/live-record.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {people, marks, isGroup, noNotes, picQuery, plainTitle, replyOf} from '../app/v3/pages/chat-people.js';

const PY = ['python3', 'python'].find(p => { try { execFileSync(p, ['-c', 'import sqlite3'], {stdio: 'ignore'}); return true; } catch { return false; } });
const H = fs.mkdtempSync(path.join(os.tmpdir(), 'chatx-')), WS = path.join(H, 'ws'), REWOUND = path.join(WS, 'rewound.json');
process.env.HERMES_HOME = H;   // the engine home the app reads; set before the module loads
const {createChatExtras, oneLine, liveStep, waitingFor} = await import('../app/chat-extras.mjs');
fs.mkdirSync(path.join(H, 'cache', 'images'), {recursive: true}); fs.mkdirSync(WS);
fs.writeFileSync(path.join(H, 'cache', 'images', 'img_4db4b6686514d.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
fs.writeFileSync(path.join(H, 'secret.txt'), 'no');
// the engine's second copies (since December 2026): a folder per picture, named after its content; the first one's copy is cleared
const NAT = path.join(H, 'cache', 'documents', 'native-inputs'), HA = 'a'.repeat(64), HB = 'b'.repeat(64), HC = 'c'.repeat(64);
fs.mkdirSync(path.join(NAT, HB), {recursive: true}); fs.writeFileSync(path.join(NAT, HB, 'upload_40b1rfjm.jpg'), Buffer.from([0xff, 0xd8]));
fs.mkdirSync(path.join(NAT, HC)); fs.writeFileSync(path.join(NAT, HC, 'img_c0ffee99.jpg'), Buffer.from([0xff]));
// the engine's store, as far as these routes read it
if (PY) execFileSync(PY, ['-c', `import sqlite3,sys
c=sqlite3.connect(sys.argv[1])
c.executescript("create table sessions(id text,source text);create table messages(id integer primary key,session_id text,role text,content text,tool_calls text,active int)")
c.executemany("insert into sessions values(?,?)",[('g1','telegram'),('a1','api_server'),('l1','api_server')])
c.executemany("insert into messages(session_id,role,content,tool_calls,active) values(?,?,?,?,?)",[
 ('g1','user',"hi\\n\\n[Image attached at: /home/claude/.hermes/cache/documents/native-inputs/${HA}/img_4db4b6686514d.jpg]\\n[screenshot]\\n[Image attached at: /x/cache/documents/native-inputs/${HB}/upload_40b1rfjm.jpg]\\n[screenshot]",None,1),
 ('g1','user',"[rina|1000000001]\\n[quoted|1000000002]\\n[image 'file_1593.jpg' saved at: /home/claude/.hermes/cache/images/img_4db4b6686514d.jpg]",None,1),
 ('a1','assistant','First answer.',None,0),('a1','user','x'*4000,None,1),('l1','user','Hi',None,1),('l1','assistant','Old words.',None,1),('l1','assistant','# Leads\\n\\nMarket A **lost** 18.\\n\\n| a | b |\\n|---|---|',None,1),('l1','assistant','',None,1),('l1','user','Thanks',None,1),('a1','assistant','',"y"*400,1),('a1','tool','z'*3600,None,1),('a1','user','gone'*1000,None,0)])
c.commit()`, path.join(H, 'state.db')]);
// a stand-in hermes_state: the turns a chat has, and what rewind was asked for
fs.writeFileSync(path.join(WS, 'hermes_state.py'), `import json,os
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'rewound.json')
class O: rewound_count=3; turns_undone=1
class SessionDB:
  def __init__(self,p): pass
  # the app's own messages come back as the engine's internal kind, which its last-turn undo skips (live, 21 Dec)
  def get_messages_as_conversation(self,sid,include_row_ids=False): return [{'role':'user','content':'Make the weekly report.','display_kind':'internal_notification','_row_id':11},{'role':'assistant','content':'Which week?','_row_id':12},{'role':'user','content':[{'type':'text','text':'This  week,\\nplease.'}],'display_kind':'internal_notification','_row_id':13},{'role':'session_meta','_row_id':14}]
  def get_active_message_ids(self,sid): return [11,12,13,14]
  def rewind_to_message(self,sid,row,expected_active_ids=None):
    open(OUT,'w').write(json.dumps([sid,row,expected_active_ids])); return {'rewound_count':2}
`);

const users = {gate: u => u.admin ? null : {status:403}, isAdmin: u => u.admin, mayUse: (u,a) => u.admin || a === 'default', mayRead: (u,a,s) => u.admin || a === 'default' && s !== 'g1', ownerOf: () => 'o'};
const sse = (...l) => l.map(e => Buffer.from('data: ' + JSON.stringify(e) + '\n\n'));
const LIVE_NOW = new Map(), SECRETS = new Map(), BROWSERS = new Map();   // the same three maps server.mjs hands over
const call = async (u, method, p, body) => {
  const out = {};
  const routes = createChatExtras({LIVE: LIVE_NOW, secretAsks: SECRETS, browserAsks: BROWSERS, engineDir: WS, users, python: async () => PY, readConfig: async () => ({c: {compression: {threshold_tokens: 4000}}}), pick: (c, k) => c.c.compression.threshold_tokens,
    dashApi: async () => ({approved: [{user_id: 1000000001, user_name: 'Rina Sari'}, {user_id: 1, user_name: ''}, {user_id: 1000000002, user_name: 'Unrelated'}]}),
    send: (res, status, b, headers) => Object.assign(out, {status, body: b, headers}), readBody: async () => JSON.stringify(body || {}), log: () => {}});
  const url = new URL('http://x' + p);
  const handled = await routes({method}, {}, url.pathname, url, u);
  return {handled, ...out};
};
const admin = {admin: true, id: 'o'}, member = {admin: false, id: 'm'};
const skip = !PY && 'no Python with sqlite3 here';

test('a channel picture is served from the agent\'s own image folder, and only one named in that chat', {skip}, async () => {
  const ok = await call(admin, 'GET', '/ui/chat/pic?agent=default&sid=g1&name=img_4db4b6686514d.jpg');
  assert.equal(ok.status, 200); assert.equal(ok.headers['content-type'], 'image/jpeg'); assert.equal(ok.body.length, 4);
  assert.equal((await call(admin, 'GET', '/ui/chat/pic?agent=default&sid=a1&name=img_4db4b6686514d.jpg')).status, 404);   // not in that chat
  for (const name of ['../secret.txt', 'secret.txt', 'img_4db4b6686514d.jpg/..', 'img_zz.jpg'])
    assert.equal((await call(admin, 'GET', '/ui/chat/pic?agent=default&sid=g1&name=' + encodeURIComponent(name))).status, 400, name);
  assert.equal((await call(member, 'GET', '/ui/chat/pic?agent=default&sid=g1&name=img_4db4b6686514d.jpg')).status, 403);  // not their chat
});

test('a picture the engine names by its second copy: that copy, else the first one; never a folder or a file the chat does not name', {skip}, async () => {
  const pic = (dir, name, sid = 'g1', u = admin) => call(u, 'GET', `/ui/chat/pic?agent=default&sid=${sid}&name=${encodeURIComponent(name)}&dir=${encodeURIComponent(dir)}`);
  const second = await pic(HB, 'upload_40b1rfjm.jpg'); assert.equal(second.status, 200); assert.equal(second.body.length, 2);
  const first = await pic(HA, 'img_4db4b6686514d.jpg'); assert.equal(first.status, 200); assert.equal(first.body.length, 4, 'the first copy, the second is gone');
  assert.equal((await pic(HC, 'img_c0ffee99.jpg')).status, 404, 'on the box, but not named in this chat');
  assert.equal((await pic(HB, 'img_4db4b6686514d.jpg')).status, 404, 'the right name in another folder');
  assert.equal((await pic(HB, 'upload_40b1rfjmXjpg')).status, 400); assert.equal((await pic(HB, 'upload-40b1rfjm.jpg')).status, 404, 'no wildcards in the name');
  for (const d of ['..', '../images', 'b'.repeat(63), HB + '/..']) assert.equal((await pic(d, 'upload_40b1rfjm.jpg')).status, 400, d);
  assert.equal((await call(admin, 'GET', '/ui/chat/pic?agent=default&sid=g1&name=upload_40b1rfjm.jpg')).status, 400, 'only the engine\'s own names without a folder');
  assert.equal((await pic(HB, 'upload_40b1rfjm.jpg', 'g1', member)).status, 403);
});

test('group senders get the names Pairing has; a person without one is left out', async () => {
  const r = await call(admin, 'GET', '/ui/chat/people?agent=default');
  assert.deepEqual(r.body, {names: {'1000000001': 'Rina Sari', '1000000002': 'Unrelated'}});
});

test('names come only from a readable channel chat, and typed web markers cannot query the directory', {skip}, async () => {
  const read = (who, sid='') => call(who, 'GET', '/ui/chat/people?agent=default&sid=' + sid);
  assert.deepEqual((await read(member)).body.names, {});
  assert.deepEqual((await read(member,'g1')).body.names, {});
  assert.deepEqual((await read(member,'a1')).body.names, {});
  assert.deepEqual((await read(admin,'g1')).body.names, {'1000000001':'Rina Sari'});
});

test('the memory fill counts only what the agent still sees, against the agent\'s shortening size', {skip}, async () => {
  const r = await call(admin, 'GET', '/ui/chat/fill?agent=default&sid=a1');
  assert.deepEqual(r.body, {tokens: 2000, tools: 1000, limit: 4000});   // 8000 chars of active rows; the dropped 4000 not counted
});

test('taking a message back runs the engine\'s rewind only for this app\'s chats and only for the turn picked', {skip}, async () => {
  const run = (u, b) => call(u, 'POST', '/ui/chat/rewind', b);
  assert.equal((await run(admin, {agent: 'default', sid: 'g1', turns: 1, text: 'x'})).status, 400);          // a channel's chat
  assert.equal((await run(admin, {agent: 'default', sid: 'a1', turns: 1, text: 'Something else'})).status, 409); // the chat changed
  assert.ok(!fs.existsSync(REWOUND));
  const ok = await run(admin, {agent: 'default', sid: 'a1', turns: 1, text: 'This week, please.'});
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(JSON.parse(fs.readFileSync(REWOUND, 'utf8')), ['a1', 13, [11, 12, 13, 14]]);   // by its row, with the rows it saw
  assert.equal((await run(admin, {agent: 'default', sid: 'a1', turns: 9, text: 'x'})).status, 409);           // no such turn
  assert.equal((await run(admin, {agent: '../x', sid: 'a1', turns: 1, text: 'x'})).status, 400);
});

test('a group chat turn becomes people, pictures and the chat app\'s marks', () => {
  const t = "[rina|1000000001]\n*Order Form*\n1x Kit ~Rp500.000~ Rp400.000\n\n[rina|1000000001]\n[image 'f.jpg' saved at: /home/claude/.hermes/cache/images/img_4db4b6.jpg]\n\n[budi|1000000002]\n@donna is it in?";
  const p = people(t);
  assert.deepEqual(p.map(x => [x.user, x.id, x.pics.length]), [['rina', '1000000001', 0], ['rina', '1000000001', 1], ['budi', '1000000002', 0]]);
  assert.equal(p[1].pics[0].path, '/home/claude/.hermes/cache/images/img_4db4b6.jpg');
  assert.ok(isGroup(t)); assert.ok(!isGroup('hello [a|b] there'));
  assert.equal(marks('*Total* and 2 * 3, ~Rp500~ _hi_ snake_case <b>'), '<b>Total</b> and 2 * 3, <s>Rp500</s> <i>hi</i> snake_case &lt;b&gt;');
  // a one-to-one channel chat: no sender lines, the picture still comes out of the text
  assert.deepEqual(people("look\n[image 'a.jpg' saved at: /x/img_ab12cd.jpg]").map(x => [x.user, x.text, x.pics.length]), [['', 'look', 1]]);
});

test('what the engine writes since December 2026 is a picture, not text; aqeelOS\'s notes for the agent are not the person\'s words', () => {
  const at = '/home/claude/.hermes/profiles/sesa/cache/documents/native-inputs/' + HA + '/img_5b8014fe0979.jpg';
  const [p] = people(`Look at this.\n\n[Image attached at: ${at}]\n[screenshot]`);
  assert.deepEqual([p.text, p.pics], ['Look at this.', [{name: 'img_5b8014fe0979.jpg', path: at}]]);
  assert.equal(picQuery(at), 'name=img_5b8014fe0979.jpg&dir=' + HA);
  assert.equal(picQuery('/x/cache/images/img_4db4b6.jpg'), 'name=img_4db4b6.jpg'); assert.equal(picQuery('/etc/passwd'), ''); assert.equal(picQuery('/x/cache/images/notes.png'), '');
  assert.deepEqual(people(`[image received]\n\n[Image attached at: ${at}]\n[screenshot detail=low]`).map(x => [x.text, x.pics.length]), [['', 1]]);
  assert.equal(people('press [screenshot] please')[0].text, 'press [screenshot] please', 'without a picture it is the person\'s own word');
  assert.deepEqual(people('[Image attached: https://example.com/a.png?x=1]')[0].pics, [{name: 'Picture', path: ''}], 'a web address is never loaded');
  const noted = `Order 12\n\n[Image attached at: ${at}]\n[screenshot]\n[aqeelOS] Sender check: this message is from Rina (team Ops), verified by their telegram account.\n\n[aqeelOS] What you can do right now (this replaces any older list in this chat):\n- A\n- B\n\nAnd one more line`;
  assert.deepEqual(people(noNotes(noted)).map(x => [x.text, x.pics.length]), [['Order 12\n\nAnd one more line', 1]]);
  assert.equal(noNotes('[aqeelOS] is the name of our app'), '[aqeelOS] is the name of our app');
  // the old design hides the same notes, with its own copy of the words
  const heads = f => /\\\[aqeelOS\\\] \(\?:([^)]*)\)/.exec(fs.readFileSync(new URL('../app/' + f, import.meta.url), 'utf8'))[1];
  assert.equal(heads('chat.js'), heads('v3/pages/chat-people.js'));
  for (const m of fs.readFileSync(new URL('../app/agent-live.mjs', import.meta.url), 'utf8').matchAll(/'\[aqeelOS\] ([A-Z][\w ]+)/g)) assert.ok(heads('chat.js').split('|').some(h => m[1].startsWith(h)), 'a note people would see in chats: ' + m[1]);
  assert.deepEqual(replyOf('[Replying to: "Kit is\n\nready"]\n\nThanks'), {quote: 'Kit is ready', text: 'Thanks'});
  assert.deepEqual(replyOf('[Replying to your previous message: "Yes"]\n\nOk'), {quote: 'Yes', text: 'Ok'}); assert.equal(replyOf('Thanks').quote, '');
  assert.equal(plainTitle(`Look [Image attached at: ${at.slice(0, 40)}`), 'Look'); assert.equal(plainTitle('[Replying to: "Kit is ready"] Thanks'), 'Thanks'); assert.equal(plainTitle('[Replying to: "Kit is rea'), 'Kit is rea');
  assert.equal(plainTitle('Order 12 [aqeelOS] Sender check: this sender'), 'Order 12');
});

test('the chat list gets each chat\'s last words, only for chats the person may open', {skip}, async () => {
  const last = (u, b) => call(u, 'POST', '/ui/chat/last', b);
  assert.deepEqual((await last(admin, {agent: 'default', sids: ['l1', 'a1', 'g1', 'none', '../x']})).body, {last: {l1: 'Market A lost 18.'}});   // the newest words; a taken-back answer never
  assert.deepEqual((await last(member, {agent: 'default', sids: ['l1', 'g1']})).body, {last: {l1: 'Market A lost 18.'}});
  assert.equal((await last(member, {agent: 'other', sids: ['l1']})).status, 403);
  assert.equal(oneLine('# Only a title'), 'Only a title'); assert.equal(oneLine('<think>secret plan'), ''); assert.equal(oneLine('Done.\n\n> [!WARNING]\n> The budget is low.'), 'Done. The budget is low.');
});

test('a chat that waits for a yes says what it wants to run, only to the person whose chat it is, and no longer once answered', async () => {
  const ask = {type: 'approval.request', command: 'rm -rf /tmp/old', reason: 'It clears the old files.', choices: ['once', 'deny'], request_id: 'r1'};
  LIVE_NOW.set('default|w1', {user: 'm', t: 1, asking: true, runId: 'run-1', chunks: sse({type: 'run.started', run_id: 'run-1'}, ask)});
  const mine = (await call(member, 'GET', '/ui/chat/now')).body.chats[0];
  assert.deepEqual([mine.run, mine.req], ['run-1', {title: '', command: 'rm -rf /tmp/old', description: 'It clears the old files.', choices: ['once', 'deny'], request_id: 'r1'}]);
  assert.deepEqual((await call(admin, 'GET', '/ui/chat/now')).body.chats, []);   // an admin does not see another person's command here
  assert.equal(waitingFor(sse(ask, {type: 'approval.responded', choice: 'once'})), null);
  assert.equal(waitingFor(sse(ask, {type: 'approval.responded'}, {...ask, request_id: 'r2'})).request_id, 'r2');
  assert.equal(waitingFor([Buffer.from('data: {"type":"approval.request", broken\n\n')]), null);
  LIVE_NOW.set('default|w1', {user: 'm', t: 1, runId: 'run-1', chunks: sse(ask)});
  assert.equal((await call(member, 'GET', '/ui/chat/now')).body.chats[0].req, undefined);   // it went on
  LIVE_NOW.clear();
});

test('what works right now: your own chats, at which step, and whether they wait for you', async () => {
  const todos = i => ({todos: ['Read', 'Check the sheet', 'Write'].map((content, k) => ({content, status: k < i ? 'completed' : k === i ? 'in_progress' : 'pending'}))});
  const chunks = sse({type: 'tool.started', tool_name: 'todo', args: todos(0)}, {type: 'tool.completed', tool_name: 'todo', result: JSON.stringify(todos(1))}, {type: 'tool.started', tool_name: 'terminal', args: {}});
  assert.deepEqual(liveStep(chunks), {now: 'Check the sheet', step: 2, total: 3, tool: 'terminal'});
  for (const [k, r] of [['default|c1', {user: 'm', t: 5, chunks}], ['default|c2', {user: 'o', t: 6, chunks: [], asking: true}], ['default|c3', {user: 'm', t: 7, chunks: [], done: true}]]) LIVE_NOW.set(k, r);
  assert.deepEqual((await call(member, 'GET', '/ui/chat/now')).body.chats.map(x => [x.sid, x.state, x.step]), [['c1', 'run', 2]]);   // not another person's, not an ended one
  assert.deepEqual((await call(admin, 'GET', '/ui/chat/now')).body.chats.map(x => [x.sid, x.state, x.ask]), [['c2', 'you', 'approve']]);
  SECRETS.set('s1', {user:'m',session:'c1',base: 'default', label: 'The bot token'});
  assert.deepEqual((await call(member, 'GET', '/ui/chat/now')).body.chats.map(x => [x.state, x.ask, x.label]), [['you', 'secret', 'The bot token']]);
  SECRETS.clear(); BROWSERS.set('b1', {user:'m',session:'c1',base: 'default', task: 'Post the ad'});
  const br = (await call(member, 'GET', '/ui/chat/now')).body.chats[0];
  assert.deepEqual([br.state, br.ask, br.label], ['you', 'browser', 'Post the ad']);
  LIVE_NOW.clear(); BROWSERS.clear();
});

test('the Code feed owns Code requests, and a wait counts from the request, only in a chat the person may open', async () => {
  const r = {user: 'm', asking: true, t: 10, askedAt: 50, chunks: []};
  LIVE_NOW.set('default|a1', r); LIVE_NOW.set('default|c1', {...r, code: true}); LIVE_NOW.set('default|g1', r);
  try { assert.deepEqual((await call(member, 'GET', '/ui/chat/now')).body.chats.map(x => [x.sid, x.since]), [['a1', 50]]); } finally { LIVE_NOW.clear(); }
});

test('a wait starts when the yes is asked for, and a second question starts its own', t => {
  t.mock.timers.enable({apis: ['Date'], now: 1000}); const r = liveRecord('m', 1);
  assert.deepEqual([r.t, r.asking, r.askedAt], [1000, false, 0]);
  t.mock.timers.setTime(5000); r.asking = true; t.mock.timers.setTime(9000); r.asking = true; assert.deepEqual([r.asking, r.askedAt], [true, 5000]);
  r.asking = false; assert.equal(r.askedAt, 0); r.asking = true; assert.equal(r.askedAt, 9000);
});
