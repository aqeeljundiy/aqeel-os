import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { rowContext, channelInfo, channelContext, needsLabel, sessionTitle } from '../app/v3/pages/chat-title.js';
import { plainTitle } from '../app/v3/pages/chat-people.js';

const title = s => sessionTitle(s, plainTitle);
test('manual renames and useful summaries win over truncated instructions', () => {
  for (const text of ['T3 Code default mode instruction…', 'T3 Code interaction mode instruc…', '<t3_code_instructions>Never display']) {
    const row = { title: text };
    assert.ok(needsLabel(row));
    assert.equal(title(row), 'T3 Code chat');
    assert.equal(title({ ...row, listInfo: { title: 'Plan the garden' } }), 'Plan the garden');
    assert.equal(title({ ...row, title: 'My garden', preview: text }), 'My garden');
  }
  const manual = { source: 'telegram', title: 'My handoff', listInfo: { title: 'Automatic' }, title_source: 'user' };
  assert.equal(title(manual), 'My handoff');
  assert.equal(needsLabel(manual), false);
  assert.equal(title({ preview: '[Reader|12345678] *Hello*' }), 'Hello');
});

test('topic first and parent in the secondary line, direct names only in direct chats', () => {
  const tg = { source: 'telegram', chat_type: 'group', thread_id: '5678', title: 'An unrelated summary', origin_json: JSON.stringify({ chat_name: 'Design team', chat_topic: 'Posters' }) };
  assert.equal(title(tg), 'Posters');
  assert.equal(channelContext(tg), 'Telegram · Design team');
  assert.deepEqual(channelInfo({ ...tg, origin_json: null }, 'Design team / Brochures'), { title: 'Brochures', context: 'Telegram · Design team' });
  assert.deepEqual(channelInfo({ ...tg, origin_json: null }, 'Design team / topic 5678'), { title: 'Design team', context: 'Telegram · Topic' });
  const wa = { source: 'whatsapp', chat_type: 'group', origin: { user_name: 'One sender', chat_name: '123456789@g.us' } };
  assert.equal(title(wa), 'WhatsApp group');
  assert.equal(channelContext(wa), 'WhatsApp · Group');
  assert.equal(rowContext(wa, title(wa)), '');
  assert.equal(rowContext(wa, 'Studio'), 'WhatsApp · Group');
  assert.equal(title({ ...wa, display_name: 'Studio' }), 'Studio');
  assert.equal(title({ ...wa, chat_type: 'dm' }), 'One sender');
  assert.equal(channelContext({ ...wa, chat_type: 'dm' }), 'WhatsApp · Direct');
  assert.equal(title({ ...wa, chat_type: 'dm', origin: { user_name: 'Call +1 (212) 555-0199' } }), 'WhatsApp direct chat');
  assert.equal(title({ source: 'telegram', title: 'Do not summarize', origin_json: 'bad' }), 'Telegram chat');
});

test('authorized batches read only marked requests and saved channel context, including missing title provenance', async t => {
  const home = mkdtempSync(path.join(tmpdir(), 'chat-title-'));
  const prev = process.env.HERMES_HOME;
  process.env.HERMES_HOME = home;
  t.after(() => { rmSync(home, { recursive: true, force: true }); if (prev === undefined) delete process.env.HERMES_HOME; else process.env.HERMES_HOME = prev; });
  const { createChatExtras } = await import('../app/chat-extras.mjs');
  writeFileSync(path.join(home, 'channel_directory.json'), JSON.stringify({ platforms: {
    telegram: [{ id: '100:24', name: 'Workshop / topic 24' }, { id: '199:24', name: 'Unrelated' }],
    whatsapp: [{ id: '123456789@g.us', name: 'Sketch club' }]
  } }));
  const wrap = q => '<t3_code_instructions>T3 Code default mode instructions: private</t3_code_instructions>\n<user_request>' + q + '</user_request>';
  const sessions = [
    ['task', 'local'], ['hidden', 'local'], ['secret', 'acp'], ['cut', 'local'],
    ['tg', 'telegram', 'llm', 'group', '100', '24'], ['renamed', 'telegram', 'user', 'group', '100', '24'],
    ['wa', 'whatsapp', 'llm', 'group', '123456789@g.us']
  ].map(row => [...row, ...Array(6 - row.length).fill(null)]);
  const messages = [['task', 'user', wrap('Discarded'), 0], ['task', 'user', JSON.stringify([{ type: 'text', text: wrap('Make **paper boats**') }]), 1],
    ['task', 'assistant', 'Done', 1], ['hidden', 'user', wrap('Unrelated'), 1], ['secret', 'user', wrap('token=private'), 1], ['cut', 'user', wrap('Unfinished').slice(0, -8), 1]];
  execFileSync('python3', ['-c', `import sqlite3,sys,json
c=sqlite3.connect(sys.argv[1])
c.executescript("create table sessions(id text,source text,title_source text,chat_type text,chat_id text,thread_id text);create table messages(id integer primary key,session_id text,role text,content text,active int)")
c.executemany("insert into sessions values(?,?,?,?,?,?)",json.loads(sys.argv[2]))
c.executemany("insert into messages(session_id,role,content,active) values(?,?,?,?)",json.loads(sys.argv[3]))
c.commit()`, path.join(home,'state.db'), JSON.stringify(sessions), JSON.stringify(messages)]);
  const sids = sessions.map(([id]) => id);
  const body = { agent: 'default', sids, labels: sids };
  const router = createChatExtras({ users: { isAdmin: () => false, mayUse: () => true, mayRead: (_, a, s) => s !== 'hidden' },
    python: async () => 'python3', readBody: async () => JSON.stringify(body), send: (r, code, b) => Object.assign(r, { code, b }),
    teamGroups: { get: async () => ({ chatId: 100, topics: { orders: 24 } }) } });
  const res = {};
  const call = () => router({ method: 'POST' }, res, '/ui/chat/last', new URL('http://example.invalid/ui/chat/last'), {});
  await call();
  assert.equal(res.code, 200);
  assert.deepEqual(res.b, { last: { task: 'Done' }, labels: {
    task: { title: 'Make paper boats' }, tg: { title: 'Orders', context: 'Telegram · Workshop' },
    renamed: { manual: true, context: 'Telegram · Workshop' }, wa: { title: 'Sketch club', context: 'WhatsApp · Group' }
  } });
  assert.equal(title({ source: 'telegram', title: 'Custom name', listInfo: res.b.labels.renamed }), 'Custom name');
  body.labelsOnly = true;
  await call();
  assert.deepEqual(res.b.last, {});
  assert.equal(res.b.labels.task.title, 'Make paper boats');
});
