// The new version, Agents, Memory, Files, Code and Help (approved boards, 23 Dec 2026): the words those pages count in, what a
// New agent draft may hold, and when a ticket offers Replace Key. All names here are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
globalThis.addEventListener ??= () => {}; globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };   // read as the pages load
const src = f => fs.readFileSync(new URL('../app/v3/pages/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const all = await import('../app/v3/pages/agents-all.js'), fresh = await import('../app/v3/pages/agents-new.js'), mem = await import('../app/v3/pages/memory.js');
const files = await import('../app/v3/pages/files.js'), code = { ...await import('../app/v3/pages/code.js'), ...await import('../app/v3/pages/code-live.js') }, help = await import('../app/v3/pages/help.js');

test('Everything of an agent: none, one and many read as words, and a problem is marked', () => {
  const job = (name, bad) => ({ name, enabled: true, last_status: bad ? 'error' : 'ok' });
  assert.deepEqual(all.schedulesSay([]), { t: 'None yet' });
  assert.deepEqual(all.schedulesSay([job('Morning digest')]), { t: 'Morning digest', bad: false });
  assert.deepEqual(all.schedulesSay([job('[Team] Morning digest', 1), job('Backup')]), { t: '2, and the morning digest failed', bad: true });
  assert.equal(all.schedulesSay([job('A', 1), job('B', 1), job('C')]).t, '3, and 2 failed');
  assert.equal(all.skillsSay([{}]).t, '1 is on');
  assert.equal(all.skillsSay([{}, {}, { enabled: false }]).t, '2 are on, and 1 is off');
  assert.deepEqual(all.skillsSay([{}, { broken: true }]), { t: '2, and 1 is not working', bad: true });
  assert.equal(all.memorySay(0, 0).t, 'No notes yet');
  assert.equal(all.memorySay(3, 2).t, '3 about its work, 2 about you');
  assert.equal(all.filesSay(1).t, '1 item in its workspace');
  assert.deepEqual(all.logsSay(0, true), { t: 'No errors in the last 500 lines', bad: false });
  assert.equal(all.channelsSay([{ id: 'slack', name: 'Slack', state: 'fatal' }, { id: 'telegram', name: 'Telegram' }]).t, 'Slack is not connected');
});

test('Everything of an agent: a connection counts only for the agent that has it', () => {
  const rows = [{ kind: 'app', name: 'notion', owner: 'one' }, { kind: 'app', name: 'figma', owner: 'two', users: [{ id: 'one', level: 'off' }] }, { kind: 'skill', name: 'x', owner: 'one' }];
  assert.equal(all.connectionsSay(rows, 'one').t, 'Notion');
  assert.equal(all.connectionsSay(rows, 'three').t, 'None of its own');
  assert.deepEqual(all.connectionsSay([{ kind: 'app', name: 'notion', owner: 'one', status: 'signin' }], 'one'), { t: 'Notion needs a new sign-in', bad: true });
});

test('Everything of an agent: one count that does not load says so on its own row, and the others stay', async () => {
  const el = { row: {}, querySelector(q) { const i = /data-all="(\d+)"/.exec(q)?.[1]; if (i == null) return { addEventListener() {} }; return this.row[i] ||= { small: {}, classList: { toggle(c, on) { this.on = on; } }, querySelector() { return this.small; } }; } };
  const A = { isAdmin: () => false, level: () => 'chat', can: p => p !== 'system/logs' && p !== 'models', agentName: () => 'Test Bot', href: (...p) => '#/' + p.join('/'), me: {},
    h: async p => { if (p === '/skills') throw new Error('down'); return p === '/cron/jobs' ? { jobs: [{ name: 'Backup', profile: 'test-bot' }, { name: 'Other', profile: 'else' }] } : {}; }, ui: async () => ({ rows: [], channels: [] }), g: async () => ({}) };
  const card = all.everything(A, 'test-bot', {}); card.fill(el); await new Promise(r => setTimeout(r, 20));
  const said = Object.values(el.row).map(r => r.small.textContent);
  assert.equal(said[0], 'Backup'); assert.equal(said[2], 'It did not load'); assert.equal(el.row[2].classList.on, true); assert.equal(said[3], 'None yet');
  assert.doesNotMatch(card.html, /<span>(Memory|Cost|Logs)<\/span>/, 'someone the agent is only shared with sees no notes, cost or log');
});

test('why it did not start comes from its newest log line, and only when the log says so', () => {
  assert.equal(all.startReason(['2026-01-02 08:00:00 could not start: old reason', '2026-01-03 08:00:00 could not start: The config file has an error on line 4']), 'Its settings file has an error on line 4');
  assert.equal(all.startReason(['2026-01-02 08:00:00 connection reset']), '');
  assert.equal(all.startReason(null), '');
});

const S0 = () => ({ how: 'new', from: '', name: '', title: '', desc: '', owner: 'u1', model: '', effort: '', off: new Set(), apps: new Set(), pic: '' });
test('a New agent draft never holds a photo or text that looks like a key', () => {
  const d = t => fresh.draftOf({ ...S0(), name: 'Test Bot', desc: t, photo: 'data:image/png;base64,AAAA' });
  assert.equal(d('Answers the shop mail every day').desc, 'Answers the shop mail every day');
  for (const t of ['use sk-' + 'test'.repeat(5), 'ghp_' + 'a1b2'.repeat(6), 'password: hunter2', 'API key=abc', '-----BEGIN PRIVATE KEY-----', 'x9'.repeat(16)]) assert.equal(d(t).desc, '', t);
  assert.doesNotMatch(JSON.stringify(d('Answers mail')), /base64|photo/);
});

test('a draft comes back without what is gone, and an empty one does not come back', () => {
  const now = { agents: ['a'], people: ['u1', 'u2'], models: ['p|m'], skills: ['s1'], apps: ['x1'] };
  const S = S0(); assert.equal(fresh.useDraft(S, { name: 'Test Bot', how: 'cfg', from: 'gone', owner: 'u9', model: 'p|m', effort: 'high', off: ['s1', 's9'], apps: ['x9'] }, now), true);
  assert.deepEqual([S.name, S.how, S.owner, S.model, S.effort, [...S.off], [...S.apps]], ['Test Bot', 'new', 'u1', 'p|m', 'high', ['s1'], []]);
  assert.equal(fresh.useDraft(S0(), { name: ' ', desc: '' }, now), false);
  assert.equal(fresh.useDraft(S0(), null, now), false);
  assert.match(src('agents-new.js'), /DRAFT = id => 'aq3-new-agent-' \+ id;[\s\S]*const key = DRAFT\(A\.me\.id\)/, 'each person has a draft of their own in a shared browser');
});

test('Memory, Files and Code titles: one, many and none', () => {
  assert.equal(mem.remembers(1, 0), 'About its work');
  assert.equal(mem.remembers(2, 3), '2 about its work and 3 about you');
  assert.deepEqual(files.folderSays('the workspace', '', 0), ['This folder is empty', 'In the workspace']);
  assert.deepEqual(files.folderSays('', 'reports', 1), ['1 item in reports', '']);
  assert.deepEqual(code.liveTitle([]), ['No app is on Live yet', '']);
  assert.deepEqual(code.liveTitle([{ status: 'failed' }]), ['Your app could not start', '']);
  assert.deepEqual(code.liveTitle([{ status: 'failed' }, { status: 'live' }, { status: 'live' }]), ['1 of 3 apps could not start', '2 are live']);
  assert.deepEqual(code.liveTitle([{ status: 'live' }, { status: 'building' }]), ['1 of 2 apps is live', '1 is publishing']);
  assert.equal(code.buildTitle([]), 'Code has no project on this computer yet');
  assert.equal(code.buildTitle([{ name: 'shop', chats: [{ busy: true }] }, { name: 'b' }]), '1 chat is working in shop');
});

test('Help says what happens to each ticket', () => {
  const o = { status: 'open' }, r = { status: 'resolved', resolvedAt: new Date(2026, 0, 5, 12).getTime() };
  assert.equal(help.ticketSays(o), 'Waiting for an admin');
  assert.equal(help.ticketSays(r), 'An admin resolved it on 5 Jan');
  assert.equal(help.ticketsSay([o, r]), '1 waits for an admin, and 1 is resolved');
  assert.equal(help.ticketsSay([o, o]), '2 wait for an admin');
  assert.equal(help.ticketsSay([r, r, r]), '3 are resolved');
  assert.deepEqual(help.ticketFacts({ said: 'It broke', checked: 'the log', page: 'Agents, Files', count: 3 }), ['“It broke”', 'Help checked the log', 'Sent 3 times from Agents, Files']);
  assert.deepEqual(help.ticketFacts({ checked: 'The log has no error', page: '(opened Help directly)', count: 1, later: true }), ['What Help checked: The log has no error', 'Put off until tomorrow']);
  assert.deepEqual(help.ticketFacts({}), []);
});

test('a ticket offers Replace Key only for the one refused key it names', () => {
  const k = (name, service, status = 'rejected') => ({ name, service, status, agents: ['a'] }), t = { what: 'The Weather API key has expired' };
  const w = k('WEATHER_API_KEY', 'Weather');
  assert.equal(help.ticketKey(t, [w, k('MAPS_API_KEY', 'Maps')]), w);
  assert.equal(help.ticketKey(t, [k('MAPS_API_KEY', 'Maps')]), null, 'another refused key is not a guess');
  assert.equal(help.ticketKey(t, [k('WEATHER_API_KEY', 'Weather', 'ok')]), null, 'the service accepts it');
  assert.equal(help.ticketKey(t, [w, k('WEATHER_TOKEN', 'Weather')]), null, 'two fit: nobody picks for the admin');
  assert.equal(help.ticketKey({ what: 'Cannot open the weather folder' }, [w]), null);
  assert.equal(help.ticketKey(t, undefined), null);
});

test('the new names of the access levels are words only: what is sent stays as it was', () => {
  const s = src('agents-edit.js');
  assert.match(s, /'': \['No access'/); assert.match(s, /chat: \['Can chat'/); assert.match(s, /edit: \['Can edit'/); assert.match(s, /full: \['Full control'/);
  for (const [v, l] of [['none', 'No access'], ['viewer', 'Can read'], ['editor', 'Can edit'], ['manager', 'Full control']]) assert.ok(s.includes(`['${v}', '${l}'`), `${v} is called ${l}`);
  assert.match(s, /put\(\{ user: s\.id, level: '' \}/); assert.match(s, /put\(\{ user: s\.id, level: 'chat' \}/); assert.match(s, /put\(\{ user: s\.id, level: 'edit' \}/);
  assert.match(s, /'\/agent-access', \{ body: \{ agent: id, to, level \} \}/);
});
