// Round 4 list, the live box (21 Dec 2026): what the other session found on ai.elkiya.com with real data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { alone } from '../app/v3/fmt.js';

const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
// a page's own pure helper, taken out of its file (the pages import the browser frame)
const fn = (file, name, deps = {}) => {
  const s = src(file), i = s.indexOf(`export function ${name}(`);
  assert.ok(i >= 0, name + ' is in ' + file);
  const j = s.indexOf('\n}\n', i) + 2;   // the function ends at the first closing brace at the start of a line
  return new Function(...Object.keys(deps), s.slice(i + 7, j) + `\nreturn ${name};`)(...Object.values(deps));
};

test('Pc ziomu: a setup step that failed in the engine is said in plain words', () => {
  const setupWords = fn('pages/agents.js', 'setupWords');
  const raw = 'plugin enabled: hermes_cli.plugins_admission.AdmissionRefused: Plugin configuration changed since this selection was read; retry.';
  const out = setupWords([raw]);
  assert.doesNotMatch(out, /hermes_cli|AdmissionRefused|retry\./);
  assert.match(out, /Press Finish Setup to try again\.$/);
  assert.match(setupWords(['x: hermes_cli.foo.BarError: boom']), /^A setup step failed inside the engine\./);
  assert.equal(setupWords([]), 'A step did not finish. Press Finish Setup to try again.');
});

test('Health Needs you: no file paths and no raw JSON', () => {
  const plainLine = fn('pages/health.js', 'plainLine', { dot: t => /[.!?…]$/.test(t) ? t : t + '.', alone });
  assert.equal(plainLine('1 unclean exit(s) since the last check (~/.hermes/logs/gateway-exit-diag.log).'), '1 unclean exits since the last check');
  assert.equal(plainLine('fast page switching found problems (twice): js: "{\\"out\\":[\\"✗ #/automations\\"]}"'), 'fast page switching found problems (twice)');
  assert.ok(plainLine('word '.repeat(80)).length <= 182);
  assert.equal(plainLine(''), '');
});

// 23 Dec 2026: the new version ("Build it", boards "05 Before and After") says "Three of six agents need you." and each problem
// is counted once, on the page that fixes it, so this no longer forbids "need you" here
test('Agents says how many need you by the shared rule, and names every agent that is not online', () => {
  const ag = src('pages/agents.js');
  assert.match(ag, /`\$\{words\(need\.length\)\} of \$\{wordsLow\(n\)\} agents \$\{need\.length === 1 \? 'needs' : 'need'\} you`/);
  assert.match(ag, /need = waiting \? \[\] : all\.filter\(x => x\.need\)/, 'the headline counts exactly the cards that show a reason');
  assert.match(ag, /const off = all\.filter\(x => x\.st\[1\] !== 'pos'/, 'an agent that is stopping or starting is named, not "Every agent is online."');
  assert.match(src('pages/health.js'), /A_\.filter\(a => a\.agent && \(!A\.agents\?\.length \|\| A\.agents\.includes\(a\.agent\)\)\)/, 'Health leaves out agents Agents does not show (the live test agent)');
});

test('Chat says the agent\'s real state, not "is ready." while it stopped', () => {
  const t = src('pages/chat-thread.js');
  // 23 Dec 2026: the chat reads the engine's state itself (down), says it in the title and holds what you send
  assert.match(t, /const e = A\._eng\?\.\[agent\]; if \(e\) return e\.run && !e\.busy \? null : e; const st = A\.agentSt\?\.\(agent\); return st && st\[0\] === 'Stopped'/);
  assert.match(t, /if \(!online\(\) \|\| down\(\)\) \{ p\.net = true; return 'wait'; \}/);
  assert.match(t, /box\.line\(deliver, p => [^\n]+online\(\) && !down\(\)/);
  assert.match(src('pages/drafts.js'), /update\(p, ok === 'wait' \? 'waiting' : 'failed'/);
  assert.match(src('frame.js'), /agentSt: agentState \}\);/);
});

test('the new-version banner waits for the same new build on two checks in a row', () => {
  const f = src('frame.js');
  assert.match(f, /const steady = other && seenBuild === other; seenBuild = other;/);
  assert.match(f, /if \(steady\) out\.push\(\{ key: 'build-'/);
});

test('Models Priority: the state column fits its tag so names get the room', () => {
  assert.match(src('pages/models.css'), /\.md-row \{ display: grid; grid-template-columns: 16px 16px minmax\(0, 1fr\) auto 112px auto 32px;/);
});

test('round 4 audit: composer note, account menu, counts, peek, Maintenance, Connections, Health tile', () => {
  const comp = src('pages/chat-composer.js'), css = src('pages/chat.css');
  assert.match(comp, /mNote = m\?\.out \? 'Signed out' : ''/, 'the signed-out note is its own tag');
  assert.match(css, /\.cx-note \{ flex: none;/, 'the note never shrinks');
  // 23 Dec 2026, the approved boards: one picker names the model and how hard it thinks, so neither can disappear alone
  assert.match(comp, /const full = mNote \? mName : mName \+ effortWord\(\);/, 'how hard it thinks stands with the model at every width');
  assert.doesNotMatch(css, /data-c=effort/);
  assert.match(src('frame.js'), /\{ label: 'Health', icon: 'pulse', note: A\._healthN \? `\$\{words\(A\._healthN\)\} \$\{A\._healthN === 1 \? 'needs' : 'need'\} you` : ''/);   // 23 Dec 2026: the number in words, as on the board
  assert.match(src('app.js'), /sessionStorage\.getItem\('aq3-counts'\)/, 'menu counts paint on the first paint');
  assert.match(src('frame.js'), /poll\('board', checkBoard, 300000, 400\);/);
  assert.match(css, /\.cx-peek-l \.cx-md table \{ display: block; max-width: 100%; overflow-x: auto; \}/);
  const mt = src('pages/box-maintenance.js');
  // 23 Dec 2026, the approved boards: what failed stands first and leads the heading, the late clock follows (order tested in v3-new-box.test.mjs)
  assert.match(mt, /maintTitle\(/);
  assert.match(src('pages/box-needs.js'), /scheduler_heartbeat_age_s > 200\)/, 'the late clock is on Maintenance');
  const lg = src('pages/logins.js');
  const refused = new Function(lg.match(/export const refused = (r => [^\n]+);/)[1].replace(/^/, 'return ') )();
  assert.equal(refused({ why: 'Rejected by Google.' }), true);
  assert.equal(refused({ what: 'A key or token, kept hidden on the AI box' }), false);
  assert.match(lg, /x\.kind === 'code' \? 'Each person, on their own computer' : sharedWord/);
  // 23 Dec 2026, the approved new version: what needs you is a list on top and is counted in the headline, in place of the figure
  assert.match(src('pages/health.js'), /healthTitle\(\{ self, bad: bad\.length, need: need\.length \}\)/);
});
