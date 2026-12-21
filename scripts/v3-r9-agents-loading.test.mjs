// Round 9 lane D (21 Dec 2026): the Agents page loads without jumping. The owner: "suddenly it just shows up ... bugging the
// placements". Board "Apps9 aqeelOS R9 Agents Loading": every card at once from what is known, each state fills in as its
// agent answers, no grey bars, an agent with no answer says so on its own card with Try Again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const js = src('pages/agents.js'), css = src('pages/agents.css');
const list = js.slice(js.indexOf('async function list(A, r, el)'));

test('Agents draws every card at once, with no grey bars and no wait for everyone', () => {
  assert.doesNotMatch(list, /\bsk\(|skHead\(/, 'no grey card shapes while the agents are asked');
  assert.doesNotMatch(list, /await Promise\.all\(/, 'the page no longer waits for every request before it draws');
  assert.match(list, /build\(\);\n[\s\S]*?\n {2}draw\(\);\n\n {2}\/\/ the rest of what the page shows/, 'the cards are drawn before any request has answered');
});

test('the last visit\'s descriptions and owners are kept and used at first paint', () => {
  assert.match(js, /const KEEP = 'aq3-agents-kept'/);
  assert.match(list, /const k0 = kept\(\);\n {2}let profs = k0\.profs \? \{ profiles: k0\.profs \} : null, access = k0\.access \|\| \{\}, inst = k0\.inst \|\| null/);
  assert.match(list, /localStorage\.setItem\(KEEP, JSON\.stringify\(\{ profs: arr\(profs, 'profiles'\)\.map\(p => \(\{ name: p\.name, description: p\.description, description_auto: p\.description_auto \}\)\), access,/);
});

test('each agent is asked on its own and its card fills in when it answers', () => {
  assert.match(list, /A\.h\('\/status', id, \{ fresh: true \}\)\.then\(v => v, \(\) => null\)\.then\(v => \{ clearTimeout\(timers\[id\]\); if \(!r\.alive\(\)\) return; eng\[id\] = v; refresh\(\); \}\)/);
  assert.match(list, /const st = !\(id in eng\) \? \(late\[id\] \? NOANS : ASK\) : eng\[id\] === null \? NOANS : statusOf\(/);
  // an answer patches the state slot, the ring and the heading; the page is redrawn only when something else changed
  assert.match(list, /if \(sig\(\) !== drawnSig\) draw\(\); else patch\(\);/);
  assert.match(list, /if \(av\) av\.className = av\.className\.replace\(\/\\s\*\\bst-\\S\+\/g, ''\) \+ \(ring \? ' st-' \+ ring : ''\);/);
});

test('waiting says Asking, and the headline counts problems only once everyone answered', () => {
  assert.match(js, /const ASK = \['Asking', 'ask'\], NOANS = \['Not answering', 'neg', 'It does not answer\.'\];/);
  assert.match(list, /const stHtml = x => x\.st === ASK \? '<span class="ag-ask" role="status"><span class="ag-spin" aria-hidden="true"><\/span><span>Asking<\/span><\/span>'/);
  assert.match(list, /need = waiting \? \[\] : all\.filter/);
  assert.match(list, /const sub = waiting \? 'Asking each agent how it is\. Each card fills in as its agent answers\.'/);
  assert.match(list, /<div class="ag-line\$\{waiting \? ' on' : ''\}" aria-hidden="true"><\/div>/);
});

test('an agent with no answer in 8 s says so on its own card, and Try Again asks only it again', () => {
  assert.match(js, /LATE = 8e3/);
  assert.match(list, /timers\[id\] = setTimeout\(\(\) => \{ if \(!\(id in eng\)\) \{ late\[id\] = true; refresh\(\); \} \}, LATE\);/);
  assert.match(list, /btn\('Try Again', \{ icon: 'refresh', cls: 'btn-sm ag-retry', attrs: `data-retry="\$\{esc\(x\.id\)\}"` \}\)/);
  // on a phone the 44 px button takes the chevron's place in the row
  assert.match(list, /const chev = x => x\.st === NOANS \? retry\(x, true\) : icon\('right', 'ag-chev'\);/);
  assert.match(css, /\.rows > \.r\.ag-prow \.ag-retry \{ width: 44px; height: 44px;/);
  // Try Again shows Asking at once (21 Dec: the late mark stayed, so it went straight back to Not answering)
  assert.match(list, /const again = id => \{ delete eng\[id\]; late\[id\] = false; refresh\(\); ask\(id\); \};/);
  assert.match(list, /if \(rt\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); return again\(rt\.dataset\.retry\); \}/, 'Try Again never opens the agent');
});

test('the slots and the moving line take no room, so nothing on the page moves', () => {
  assert.match(css, /\.ag-st, \.ag-rt \{ display: contents; \}/);
  assert.match(css, /\.ag-ask \{ display: inline-flex; align-items: center; gap: 6px; height: 20px;/, 'Asking is as tall as a tag');
  assert.match(css, /\.ag-line \{ position: sticky; top: 0; z-index: 3; height: 0; margin: -20px -16px 20px;/);
  assert.match(css, /@media \(max-width: 640px\) \{ \.ag-line \{ margin: -16px -16px 16px; \} \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.ag-spin \{ animation-duration: 2\.4s; \}/);
});
