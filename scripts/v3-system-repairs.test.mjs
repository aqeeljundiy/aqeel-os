// The repairs of Things stuck, the bell and Health in the new version (25 Dec 2026): every button the server can ask for is there, so
// nobody is sent to the old design for one. Names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../app/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const R = await import('../app/v3/pages/repairs.js');
const frame = read('v3/frame.js');

test('Every repair the server can name has its case, and nothing points at the old design', () => {
  const asked = new Set([...read('need-action.mjs').matchAll(/\bdo:'([a-z-]+)'/g)].map(m => m[1]));
  assert.ok(asked.size >= 8, 'the server names its repairs in need-action.mjs');
  const body = frame.slice(frame.indexOf('function needAct('), frame.indexOf('\n}', frame.indexOf('function needAct(')));
  for (const d of asked) assert.ok(body.includes(`case '${d}'`), `the repair "${d}" has no button in the new version`);
  assert.doesNotMatch(frame, /classic aqeelOS|not in the new front end/);
});
test('A schedule that wakes the AI for nothing: what a button can change, what the agent is asked', () => {
  const say = j => R.designActs(j).map(a => a[1]);
  assert.deepEqual(say({ mechanical: true }), ['apply', 'keep']);
  assert.equal(R.designActs({ mechanical: true, label: 'Run It as a Script' })[0][0], 'Run It as a Script');
  assert.deepEqual(say({ how: 'slim' }), ['slim', 'keep']);
  assert.deepEqual(say({ how: 'check' }), ['check', 'keep']);
  assert.deepEqual(say({ how: 'check', events: ['mail'] }), ['check', 'event', 'keep']);
  assert.equal(R.designActs({ how: 'check', checked: true })[0][0], 'Ask for a Sharper Check');
  assert.match(frame, /post\('\/design-guard\/decide', \{ agent: x\.agent, job: j\.job, choice \}\)/);
});
test('Several schedules in one item: each has its own line with its own buttons', () => {
  assert.match(frame, /x\.jobs\.length > 1 \? \{ job: [^\n]*, id: j\.job \}/);
  assert.match(frame, /g\.className = 'st-job'/);
});
test('A repair in steps: an alternative belongs to its step, the first open step leads, the others keep their buttons', () => {
  const ran = [], acts = R.needActs([{ do: 'done', label: 'Signed in', step: 1, say: 'Sign in' }, { do: 'google', label: 'Give Access', step: 2, say: 'Give access to Sheets' }, { do: 'unlist-account', label: 'Take It Out', step: 2, alt: true }, { do: 'recheck', label: 'Check Again', step: 3, say: 'Check it' }], a => ran.push(a.do));
  assert.deepEqual(acts.map(a => a[2]), [false, true, false, false]);
  const s = R.stepsOf(acts);
  assert.equal(s.many, true); assert.deepEqual(s.list.map(x => [x.n, x.say, x.done, x.acts.length]), [[1, 'Sign in', true, 0], [2, 'Give access to Sheets', false, 2], [3, 'Check it', false, 1]]);
  assert.equal(s.now.n, 2); s.list[2].acts[0][1](); assert.deepEqual(ran, ['recheck']);
  assert.deepEqual([R.stepsOf([]).many, R.stepsOf([['Open', () => {}, true]]).list.length], [false, 0]);
});
test('Your own words as the answer: a bare number also goes along as a number', () => {
  assert.deepEqual(R.otherAnswer(' Wednesday '), { choice: 'other', text: 'Wednesday' });
  assert.deepEqual(R.otherAnswer('30'), { choice: 'other', text: '30', value: 30 });
  assert.match(frame, /post\('\/conflicts\/decide', \{ cid: x\.cid, \.\.\.otherAnswer\(v\) \}\)/);
});
test('A place with an old address opens where it is now', () => {
  assert.equal(R.placeHref({ to: '/models/models' }), '#/models');
  assert.equal(R.placeHref({ to: '/abilities/connections', tab: ['tab', 'Apps'] }), '#/abilities/mcp');
  assert.equal(R.placeHref({ to: '/abilities/connections' }), '#/abilities/logins');
  assert.equal(R.placeHref({ to: '#/system/teams' }), '#/system/teams');
  assert.equal(R.placeHref({}), '#/system/health');
});
test('Why, where it was asked and how often stand under an item, and nothing when the server kept nothing', () => {
  assert.deepEqual(R.whyLines({}), []);
  assert.deepEqual(R.whyLines({ purpose: 'to fill in the weekly numbers.', count: 3, from: { ask: 'Fill the sheet', who: 'Kim', source: 'whatsapp' } }, '10:42'), ['Why: fill in the weekly numbers', 'Asked for “Fill the sheet”, Kim, WhatsApp, 10:42', 'Reported 3 times']);
});
test('Two instructions that disagree: both stand there in full, each with the letter of its button', () => {
  assert.match(frame, /\(x\.sides \|\| \[\]\)\.map\(\(d, i\) => \['Keep ' \+ letter\(i\)/);
  assert.match(frame, /<i>\$\{letter\(i\)\}<\/i><span>\$\{esc\(alone\(d\.text \|\| d\.label\)\)\}/);
});
test('Words for the agent go into the chat where it was asked, as a draft: they are never sent by themselves', () => {
  assert.match(frame, /Please try again\.', x\.from\?\.chat\)/);
  const f = frame.split('\n').find(l => l.startsWith('const F_prompt_ = '));
  assert.match(f, /`draft:\$\{agent \|\| 'default'\}:\$\{sid\}`, JSON\.stringify\(text\)/); assert.doesNotMatch(f, /\/chat\/send|\/v1\/chat|method: 'POST'/);
});
