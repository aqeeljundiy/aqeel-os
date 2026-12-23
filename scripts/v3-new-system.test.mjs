// The System pages of the new version (approved 23 Dec 2026): what the headlines count and say, which key and which problem a
// row means, what Settings says about a group, and that the pages still send only what they did before. All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const store = {}; globalThis.localStorage ??= { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
const src = f => fs.readFileSync(new URL('../app/v3/pages/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const load = f => import('../app/v3/pages/' + f + '.js');
const [H, P, Act, L, K, S, Lib] = await Promise.all(['health', 'people', 'activity', 'logs', 'keys', 'settings', 'system-lib'].map(load));
const NAMES = { default: 'Ada', two: 'Grace', three: 'Linus' };
const A = { agents: Object.keys(NAMES), agentName: id => NAMES[id] || id, can: () => true, isAdmin: () => true, href: (...p) => '#/' + p.join('/') };

test('Health: the headline counts what needs you, and the line under it how many agents have a problem', () => {
  const signedOut = { kind: 'account', title: 'Main account: needs sign-in', account: { key: 'claude:main' } };
  assert.deepEqual(H.healthTitle({}), ['Your agents work', 'Nothing needs you']);
  assert.deepEqual(H.healthTitle({ need: 1 }), ['1 thing needs you', 'Your agents work']);
  assert.deepEqual(H.healthTitle({ bad: 2, need: 3 }), ['3 things need you', '2 agents have a problem']);
  assert.deepEqual(H.healthTitle({ self: [signedOut], bad: 1 }), ['1 thing needs you', '1 agent has a problem']);
  assert.deepEqual(H.healthTitle({ self: [signedOut, signedOut] }), ['2 things need you', 'Your agents work']);
});
test('People: one or many links that expired, and who has not joined', () => {
  assert.deepEqual(P.peopleTitle({ on: 1 }), ['1 person uses aqeelOS', '']);
  assert.deepEqual(P.peopleTitle({ on: 3, expired: ['Kim'], waiting: ['Kim'] }), ['3 people use aqeelOS', '1 link to join has expired']);
  assert.deepEqual(P.peopleTitle({ on: 3, waiting: ['Kim', 'Lee', 'Max'] }), ['3 people use aqeelOS', '3 people have not joined yet']);
});
test('People: a limit stays in tokens, and its price is this person\'s own average or not said', () => {
  const say = v => '$' + v.toFixed(2);
  assert.match(P.tokenNote('Kim', { tokens: 1e6, usd: 2 }, 3e6, say), /this limit is about \$6\.00 a day\./);
  assert.match(P.tokenNote('Kim', { tokens: 0, usd: 0 }, 3e6, say), /no AI calls this week, so there is no price/);
  assert.match(src('people.js'), /limit: [^\n]*tokens/);
});
test('Activity: what went wrong is counted, comes first, and a channel\'s failure gets that channel\'s repair', () => {
  assert.deepEqual(Act.activityTitle([]), ['Nothing happened by itself this week', '']);
  const l = [{ title: 'Ada ran Morning note.' }, { title: 'The backup failed.' }];
  assert.deepEqual(Act.activityTitle(l), ['2 things done by itself this week', '1 went wrong']);
  assert.deepEqual(Act.problemsFirst(l).map(x => x.title), ['The backup failed.', 'Ada ran Morning note.']);
  const agents = [{ agent: 'two', problems: [{ kind: 'channel', title: 'Telegram dropped', channel: { id: 'telegram' } }] }];
  assert.ok(Act.channelNeed(A, { title: 'Telegram kept dropping on Grace.' }, agents));
  assert.equal(Act.channelNeed(A, { title: 'Telegram kept dropping on Ada.' }, agents), null, 'another agent\'s channel is not this one');
});
test('Logs: the count is over the lines shown, and lines stand in order of time with their own tail', () => {
  assert.equal(L.logsTitle('Ada', 0, 200), 'No errors in Ada’s log');
  assert.equal(L.logsTitle('Ada', 1, 200), '1 error in Ada’s log');
  assert.equal(L.logsTitle('Ada', 200, 200), '200 or more errors in Ada’s log');
  const a = '2030-01-02 09:00:00,1 ERROR x: late', b = '2030-01-01 09:00:00,1 INFO x: early';
  assert.deepEqual(L.byTime([a, '  more of late', b]), [b, a, '  more of late']);
  assert.match(src('logs.js'), /r\.arg/, 'the address says whose errors open');
});
test('Logs: only a gateway without an engine behind it says the engine is down; the error is escaped', () => {
  assert.match(L.engineDown(A, Object.assign(new Error('Bad gateway'), { status: 502 })), /engine is not running.*Bad gateway\. Start it again/);
  assert.match(L.engineDown(A, new Error('')), /engine is not running.*It did not answer\./, 'no answer at all');
  const e = L.engineDown(A, Object.assign(new Error('<b>odd</b>'), { status: 500 }));
  assert.match(e, /The log did not load<.*Try Again/s); assert.doesNotMatch(e, /not running|<b>odd/);
});

const key = (o = {}) => ({ id: 'ACME_API_KEY@1', name: 'ACME_API_KEY', status: 'rejected', detail: 'Acme said the key has expired', agents: ['default'], last4: 'ab12', ...o });
test('Keys: the headline counts the keys that do not work, else the ones that are set; what is not set stands under it', () => {
  assert.deepEqual(K.keysTitle({ agent: 'Ada', all: 5, unset: 2, bad: [key()] }), ['1 key has expired', '2 keys are not set']);
  assert.deepEqual(K.keysTitle({ agent: 'Ada', all: 5, unset: 0, bad: [key({ detail: 'Acme refused it' })] }), ['1 key is not working', '']);
  assert.deepEqual(K.keysTitle({ agent: 'Ada', all: 5, unset: 1, bad: [key(), key({ detail: 'Acme refused it' })] }), ['2 keys are not working', '1 key is not set']);
  assert.deepEqual(K.keysTitle({ agent: 'Ada', all: 9, unset: 3, bad: [] }), ['6 keys set for Ada', '3 more keys are not set']);
  assert.deepEqual(K.keysTitle({ agent: 'Ada', all: 1, unset: 1, bad: [] }), ['No key is set for Ada', '1 key is not set']);
});
test('Keys: who holds it, and what stopped only when a schedule\'s own words mean this key', () => {
  assert.equal(K.holdSay(A, ['default', 'two', 'three', 'gone']), 'All 3 agents have this key');
  assert.equal(K.holdSay(A, ['two']), 'Only Grace has this key');
  assert.equal(K.holdSay(A, ['default', 'two']), 'Ada and Grace have this key');
  const x = key(), job = o => ({ name: '[Reports] Weekly note', profile: 'default', last_status: 'error', last_error: 'The Acme key had expired.', last_run_at: Date.now() / 1000, ...o });
  assert.match(K.stoppedBy(x, [job()], [x]), /^the weekly note stopped /i);
  assert.equal(K.stoppedBy(x, [job({ last_error: 'It took too long' })], [x]), '', 'another reason is not blamed on the key');
  assert.equal(K.stoppedBy(x, [job({ profile: 'two' })], [x]), '', 'an agent without this key did not stop because of it');
  assert.equal(K.stoppedBy(x, [job(), job(), job()], [x]), '3 schedules stopped');
});
test('Keys: a value is never on the page, only its last four, and Show asks the engine for one key and hides it again', () => {
  const s = src('keys.js');
  assert.match(s, /A\.h\('\/env\/reveal', agent, \{ method: 'POST', body: \{ key: k \} \}\)/);
  assert.match(s, /3e4|30000|30e3/, 'it hides after 30 seconds');
  assert.match(s, /esc\(ends\(v, id\)\)/);
});

test('Settings: a group says its values, and what has no sentence is left out', () => {
  assert.equal(S.groupLine([['agent.max_turns', 1], ['agent.reply_language', 'Automatic'], ['agent.verbose', true]]), '1 tool step, automatic language');
  assert.equal(S.groupLine([['tools.web.enabled', false], ['tools.terminal.enabled', true]]), 'Reads no web pages, runs commands');
  assert.equal(S.groupLine([['made.up', 4]]), '');
  assert.deepEqual(S.defaultsTitle('Ada', 0), ['Every setting is the default', 'Ada’s settings']);
  assert.deepEqual(S.defaultsTitle('Ada', 1), ['1 setting is not the default', 'Ada’s settings']);
});
test('Settings: the search counts the agent\'s settings and the whole install\'s', () => {
  assert.deepEqual(S.matchTitle('memory', 'Ada', 4, 0), ['4 settings match “memory”', 'In Ada’s settings']);
  assert.deepEqual(S.matchTitle('summary', 'Ada', 0, 1), ['1 setting matches “summary”', 'In the settings of the whole install']);
  assert.deepEqual(S.matchTitle('time', 'Ada', 1, 1), ['2 settings match “time”', '1 for Ada and 1 for the whole install']);
  assert.deepEqual(S.matchTitle('zz', 'Ada', 0, 0), ['No setting matches “zz”', '']);
  assert.match(src('settings.js'), /PAGES\.filter\(p => A\.can\(p\[0\]\)/, 'a page the person may not open is not offered');
});
test('Settings: a cloud fixer account works only when it is connected and its test did not fail', () => {
  const on = { signedIn: true, state: 'ok', testOk: true }, out = { signedIn: false, state: 'none' }, half = { signedIn: true, state: 'none' };
  assert.deepEqual([on, { ...on, testOk: false }, { ...on, state: 'limit' }, half, out].map(S.cfState), ['works', 'bad', 'limit', 'connect', 'signin']);
  assert.equal(S.cloudTitle([on, out]), '1 of 2 cloud fixer accounts works');
  assert.equal(S.cloudTitle([on, on, out]), '2 of 3 cloud fixer accounts work');
  assert.equal(S.cloudTitle([out], true), 'Its account does not work yet');
  assert.equal(S.cloudTitle([]), 'The cloud fixer has no account yet');
});
test('money: US dollars means dollars, also for a person whose account shows Rupiah', () => {
  globalThis.AQ = { currency: 'IDR', fx: { IDR: 16500 } };
  try { Lib.setCur('USD'); assert.equal(Lib.money(3.2), '$3.20'); Lib.setCur('IDR'); assert.match(Lib.money(3.2), /^Rp /); } finally { delete globalThis.AQ; }
  assert.equal(Lib.changesSay(1), '1 change is not saved');
  assert.equal(Lib.changesSay(2), '2 changes are not saved');
});

test('an agent that could not start says why, with the same filtered words on Health, its own page and the AI box', async () => {
  const N = await import('../app/v3/pages/needs.js'), B = await import('../app/v3/pages/box-needs.js'), G = await import('../app/v3/pages/agents-all.js');
  assert.equal(B.startReason, N.startReason); assert.equal(G.startReason, N.startReason, 'one version, so no page repeats a path or a key from a log');
  const A = { isAdmin: () => true, can: () => true, href: (...p) => '#/' + p.join('/'), agentName: i => i, me: {} }, eng = { gateway_state: 'startup_failed' };
  const say = why => N.agentNeed(A, 'x', { eng, why }).say;
  assert.equal(say('Its settings file has a mistake on line 4.'), 'Its settings file has a mistake on line 4. It cannot start, so nobody can chat with it.');
  assert.match(say(undefined), /Its log says why\.$/);
});
