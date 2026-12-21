// Round 6, phones (21 Dec 2026): the owner on his iPhone, "the rounded corners of my iPhone versus the gaps I have to
// give is still not neat enough". Boards "Apps9 aqeelOS R6 Phone ..." in ElkiyaCraft: parts near the screen's round
// corners float off the edges and take the screen's corner less their gap.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
// every rule for a selector inside the phone media blocks (later rules win, so the last match is what a phone sees)
const phoneRules = (css, sel) => {
  const out = [];
  for (const m of css.matchAll(/@media \(max-width: 640px\) \{([\s\S]*?)\n\}/g))
    for (const r of m[1].matchAll(/^\s*([^{}\n]+?)\s*\{([^}]*)\}/gm))
      if (r[1].split(',').map(x => x.trim()).includes(sel)) out.push(r[2]);
  return out;
};
const last = (css, sel, prop) => {
  let v;
  for (const body of phoneRules(css, sel)) { const m = body.match(new RegExp(`(?:^|;)\\s*${prop}:\\s*([^;]+)`)); if (m) v = m[1].trim(); }
  return v;
};

test('the phone tab bar is a pill off the edges, not a flat strip under the round corners', () => {
  const css = src('aqeelos.css');
  assert.equal(last(css, '.tabs', 'border-radius'), '999px');
  assert.equal(last(css, '.tabs', 'left'), '16px');
  assert.equal(last(css, '.tabs', 'right'), '16px');
  assert.equal(last(css, '.tabs', 'bottom'), 'var(--tabs-b)');
  assert.match(css, /--tabs-b: max\(8px, calc\(env\(safe-area-inset-bottom\) - 14px\)\)/);
});

test('phone sheets float 8 px off the edges with the screen corner less 8', () => {
  const css = src('aqeelos.css');
  for (const sel of ['.side.sheet', '.pop.as-sheet', '.drawer']) {
    assert.equal(last(css, sel, 'border-radius'), '24px 24px var(--r-sheet) var(--r-sheet)', sel);   // only the bottom corners face the screen's
    assert.equal(last(css, sel, 'bottom'), '8px', sel);
  }
  assert.match(css, /--r-sheet: max\(var\(--r-panel\), calc\(env\(safe-area-inset-bottom\) \+ 13px\)\)/);
});

test('the chat composer on a phone keeps a 24 px corner, so its text is not squeezed into the curve', () => {
  const css = src('pages/chat.css');
  assert.equal(last(css, '.cx-comp', 'border-radius'), 'var(--r-dock)');
  assert.equal(last(css, '.cx-dock', 'padding'), '0 12px var(--tabs-b)');
  assert.match(src('aqeelos.css'), /--r-dock: 24px;/);
});

test('every agent row is one line: a long job line ends in an ellipsis', () => {
  const css = src('pages/agents.css');
  assert.match(css, /\.rows > \.r\.ag-prow > \.two > \* \{[^}]*white-space: nowrap/);
  assert.match(css, /\.rows > \.r\.ag-prow \{ min-height: 64px; \}/);
});
