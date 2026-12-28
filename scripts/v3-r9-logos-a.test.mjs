// Round 9 of /v3, lane A (21 Dec 2026, boards "Apps9 aqeelOS R8 Logo Set" and "R8 Lists Logos"): the makers' and apps'
// logos where round 8 left text, on an agent's page, the new-agent model picker, Code's repository row and Models
// (fallbacks, outages, extra keys, who makes pictures, team of models). Each test fails if its change is undone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
import { brandLogo, brandOf } from '../app/v3/cues.js';

test('the names these pages pass find the right maker, and the rest get a plain grey icon', () => {
  assert.equal(brandOf('https://github.com/example/shop-site'), 'github');
  assert.equal(brandOf('claude-opus-5-5', 'anthropic'), 'claude');
  assert.equal(brandOf('openrouter'), 'openrouter');
  assert.equal(brandOf('gmail'), 'gmail');
  assert.match(brandLogo('https://github.com/example/shop-site', 16, 'link'), /class="chl br sm"[^>]*aria-label="GitHub"/);
  assert.match(brandLogo('fal', 32, 'image'), /class="chl gen"/);
  assert.match(brandLogo('', 32, 'users'), /class="chl gen"/);
  assert.equal(brandLogo('someone-new', 16, false), '');
});

// 23 Dec 2026: the approved board "Agents" moved the model line into the card "Everything of <agent>.", whose nine rows all lead
// with a line icon, so the maker's logo is no longer in it; the sign-in apps keep theirs
test('an agent\'s page: the model is a row of what it has, and each sign-in app shows its logo', () => {
  const s = src('pages/agents-edit.js');
  assert.match(s, /import \{ pic, toolPic, topicPic \} from '\.\.\/pictures\.js';/);   // 23 Dec 2026: one place decides every picture
  assert.doesNotMatch(s, /ag-model/);
  assert.match(src('pages/agents-all.js'), /\['Model', 'cpu', true,/);
  assert.match(s, /\$\{apps\.map\(x => `<div class="r">\$\{pic\(x\.name, '', 32, 'key-round'\)\}<span class="two">/);
});

test('a new agent picks its model in our own picker with logos, never a native select', () => {
  const s = src('pages/agents-new.js');
  assert.doesNotMatch(s, /<select class="input" name="model">|<optgroup/);
  assert.match(s, /<button class="input ag-mpick" type="button" data-mpick aria-haspopup="listbox">/);
  assert.match(s, /av: brandLogo\(\[id, p\.slug, p\.name\], 16, false\), on: S\.model === v/);
  assert.match(s, /A\.popover\(mp, modelItems\(\), \{ alignLeft: true, checks: true, role: 'listbox', title: 'Model'/);
  assert.match(s, /A\.css\('agents-logos'\)/);
  assert.match(src('pages/agents-logos.css'), /\.ag-mpick \{ display: flex; align-items: center;/);
  assert.match(src('pages/agents-logos.css'), /\.ag-mpick > span:not\(\.chl\) \{ flex: 1;/);
});

test('Code: the repository row shows GitHub\'s logo before its name', () => {
  const s = src('pages/code-live.js');
  assert.match(s, /<dt>Repository<\/dt><dd class="cd-lv">\$\{brandLogo\(a\.repo, 16, 'link'\)\}<span>/);
  assert.match(src('pages/code.css'), /\.cd-kv dd\.cd-lv \{ display: inline-flex; align-items: center; gap: 8px; \}/);
});

test('Models: fallbacks, outages and extra keys name each maker with its logo', () => {
  const s = src('pages/models.js');
  assert.match(s, /const chainHtml = x => x\.models\.map\(m => `<span class="md-lm">\$\{brandLogo\(m, 16, false\)\}\$\{esc\(mname\(m\)\)\}<\/span>`\)\.join\(', then '\);/);
  assert.match(s, /same \? `<span>\$\{chainHtml\(fbRows\[0\]\)\}<\/span>/);
  assert.match(s, /<b>\$\{esc\(A\.agentName\(x\.agent\)\)\}<\/b><span>\$\{chainHtml\(x\)\}<\/span>/);
  assert.match(s, /fb\.outages\.map\(o => `<span class="md-lm">\$\{brandLogo\(o\.brand, 16, false\)\}/);
  assert.match(s, /keys\.map\(\(\[p, c\]\) => `<span class="md-lm">\$\{brandLogo\(p, 16, 'key'\)\}/);
  assert.match(src('pages/models.css'), /\.md-lm > \.chl \{ vertical-align: -3px; margin-right: 4px; \}/);
});

test('Models: who makes pictures and each team of models lead with a logo', () => {
  const s = src('pages/models-agents.js');
  assert.match(s, /<div class="md-v md-inline">\$\{now \? brandLogo\(\[now\.id, now\.name\], 32, 'image'\) : ''\}/);
  assert.match(s, /label: m\.name, av: brandLogo\(\[m\.id, m\.name\], 16, 'image'\), on: m\.active/);
  assert.doesNotMatch(s, /label: m\.name, icon: 'image'/);
  assert.match(s, /`<div class="md-team">\$\{brandLogo\('', 32, 'users'\)\}<span class="two">/);
  assert.match(s, /`<span class="md-chip">\$\{brandLogo\(\[m\.model, m\.provider\], 16, false\)\}/);
  assert.match(s, /pickBtn\('id="mdAggB"', [^\n]*'@' \+ t\.aggregator\.model : ''\)/);
  // the logo in a row of the picture card never stretches (md-inline makes its other spans grow)
  assert.match(src('pages/models.css'), /\.md-v > span\.chl, \.md-inline > span\.chl \{ flex: none; padding-top: 0; \}/);
});

test('a logo inside a menu keeps its size instead of stretching into a bar', () => {
  // merge, 21 Dec 2026: the lanes' local copies moved into one shared rule in aqeelos.css, as both lanes asked
  assert.match(src('aqeelos.css'), /\.pop-item > span:not\(\.two\):not\(\.av\):not\(\.chl\) \{ flex: 1;/);
});
