// 27 Dec 2026, the owner with a picture of two "Hello" and two empty answers: "What the hell is going on?" The open chat was a
// schedule's record. The engine takes messages only in chats made in this app; it refuses every other one inside the reply
// ("error", then "done"), and the page did not know that event. Now the message goes into a new chat that names the old one, an
// engine error is said, an answer with nothing in it is said too, and records without a message are not in the list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

globalThis.window ??= globalThis; globalThis.location ??= { hash: '' };
const box = new Map(); globalThis.localStorage ??= { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: k => box.delete(k) };
const src = f => readFileSync(new URL('../app/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const { takesMessages, fromLine, toItems } = await import('../app/v3/pages/chat-thread.js');
const thread = src('v3/pages/chat-thread.js'), list = src('v3/pages/chat.js');
const said = (text, f) => text + fromLine(f);

test('only chats made in this app take messages here', () => {
  for (const s of ['api_server', 'bot_room', 'kirimdev', '', undefined]) assert.equal(takesMessages(s), true, String(s));
  for (const s of ['cron', 'whatsapp', 'telegram', 'slack', 'webhook', 'cli', 'api_server_runs']) assert.equal(takesMessages(s), false, s);
});

test('the new chat names the old one at the end of the message, and shows only your words', () => {
  const m = said('Is it still Friday?', { id: 'local-ab_12', title: 'Dinner "and" [the] stock\ncount' });
  assert.ok(m.startsWith('Is it still Friday?\n\n[This carries on the chat "Dinner and the stock count" (local-ab_12).'), m);
  const items = toItems([{ role: 'user', content: m, timestamp: 1 }, { role: 'assistant', content: 'Yes.', timestamp: 2 }]);
  assert.deepEqual(items.map(x => [x.k, x.k === 'from' ? x.id + '|' + x.title : x.text]), [['from', 'local-ab_12|Dinner and the stock count'], ['u', 'Is it still Friday?'], ['a', 'Yes.']]);
  // with a file and tools picked for it
  const f = toItems([{ role: 'user', content: said('[Use these tools for this: Sheets]\n\nRead it\n[Attached file: /tmp/a.csv]', { id: 'x', title: 'Old' }), timestamp: 1 }]);
  assert.deepEqual([f[0].k, f[1].text, f[1].files, f[1].tools], ['from', 'Read it', ['/tmp/a.csv'], ['Sheets']]);
  // what a person writes themself stays
  assert.equal(toItems([{ role: 'user', content: 'What does [This carries on the chat] mean?', timestamp: 1 }])[0].text, 'What does [This carries on the chat] mean?');
});

test('the list shows your words as the title, also when the engine cut the line', () => {
  const strip = Function('return ' + /const strip = (s => [^\n]*);\n/.exec(list)[1])();
  const m = said('Is it still Friday?', { id: 's1', title: 'Old' });
  assert.equal(strip(m), 'Is it still Friday?'); assert.equal(strip(m.replace(/\s+/g, ' ').slice(0, 60)), 'Is it still Friday?');
});

test('the engine\'s refusal and its errors are read, and an empty answer is said', () => {
  const ev = /case 'error': \{([\s\S]*?)\n      \}/.exec(thread)[1];
  const run = (msg, rn, ai) => { const C = {}; Function('e', 'rn', 'ai', 'C', 'name', 'for(;;){' + ev + '}')({ message: msg }, rn, ai, C, 'Donna'); return { ...rn, closed: !!C.closed, err: ai.error?.text }; };
  const ai = () => ({ text: '', steps: [] });
  assert.deepEqual(run('permission_denied', { payload: {} }, ai()), { payload: {}, moved: true, closed: true, err: undefined });
  // the new chat refused too: said, never sent round and round
  assert.equal(run('permission_denied', { payload: { from: { id: 'x' } } }, ai()).err, 'permission_denied');
  // something of it already ran: said, never sent again
  assert.equal(run('permission_denied', { payload: {} }, { text: 'Half', steps: [] }).moved, undefined);
  assert.equal(run('The model service answered 529', { payload: {} }, ai()).err, 'The model service answered 529');
  assert.equal(run('', { payload: {} }, ai()).err, 'Donna stopped with an error');
  assert.match(thread, /if \(!ai\.error && !ai\.stopped && !rn\.following && !ai\.text\.trim\(\) && !ai\.steps\.length\) ai\.error = \{ kind: 'none'/);
  assert.match(src('chat.js'), /case 'error':case 'run\.failed'/);
});

test('records of a schedule without a message are not asked for', () => assert.match(list, /scope === 'chats' \? \{\} : \{ min_messages: 1 \}/));

test('copying a WhatsApp or Telegram chat never ends it: the engine\'s copy would, and there it would start again from nothing', () => {
  const fork = /async fork\(s\) \{([\s\S]*?)\n    \},/.exec(list)[1];
  assert.ok(fork.indexOf('if (!takesMessages(row.source)) return carryOn(') > 0 && fork.indexOf('carryOn(') < fork.indexOf('/fork`'));
});

const PY = process.env.PYTHON || 'python3', python = (() => { try { execFileSync(PY, ['--version'], { stdio: 'pipe' }); return true; } catch { return false; } })();
test('a message that names a chat, a tool or a file can still be edited', { skip: !python && 'needs python3' }, () => {
  const l = src('chat-extras.mjs').split('\n').filter(x => /^(bare|norm)=/.test(x)).join('\n').replace(/\\\\/g, '\\');
  const out = execFileSync(PY, ['-c', `import re,json,sys\n${l}\nprint(json.dumps([norm(x) for x in json.loads(sys.argv[1])]))`, JSON.stringify([said('Is it  still Friday?', { id: 's1', title: 'Old' }), '[Use these tools for this: Sheets]\n\nRead it\n[Attached file: /tmp/a.csv]', 'plain [note] text'])], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out), ['Is it still Friday?', 'Read it', 'plain [note] text']);
});
