// Words in the app (owner, 23 Dec 2026: "there's a lot of periods here ... but this is an app, right?"): a full stop only when something
// is explained in two sentences or more. alone() in app/v3/fmt.js holds the rule; the second test keeps two sentences from running together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { alone, sentence, words, wordsLow } from '../app/v3/fmt.js';
const dir = new URL('../app/v3/', import.meta.url);

test('one sentence has no full stop, two or more keep theirs', () => {
  assert.equal(alone('Nothing needs you.'), 'Nothing needs you'); assert.equal(alone('Nothing needs you'), 'Nothing needs you');
  assert.equal(alone('The key has expired. Replace it'), 'The key has expired. Replace it.');
  assert.equal(alone('The key has expired. Replace it.'), 'The key has expired. Replace it.');
  assert.equal(alone('Which one?'), 'Which one?'); assert.equal(alone('Opus 5.5 is on'), 'Opus 5.5 is on'); assert.equal(alone(''), ''); assert.equal(alone(null), '');
  assert.equal(sentence('It works'), 'It works.'); assert.equal(sentence('It works.'), 'It works.');
  assert.equal(words(3), '3'); assert.equal(wordsLow(0), 'no');
});

test('a sentence that another one is added to ends with a full stop', () => {
  const bad = [/[a-z0-9)’'}]\$\{[^{}`]*\? ?[`'"] [A-Z][a-z]+ [a-z]/, /[a-z0-9]' \+ \(?[^'+]{0,60}\? ['`] [A-Z][a-z]+ [a-z]/, /\$\{alone\([^{}]*\)\} (?:\$\{|[A-Z])/, /alone\([\w.]+\) \+ ' '/];
  // what stands before this one always ends with a full stop: both of its answers do
  const fine = [/'Its log says why\.'\}\$\{c === 'key'/];
  const out = [];
  for (const f of [...readdirSync(dir), ...readdirSync(new URL('pages/', dir)).map(x => 'pages/' + x)].filter(x => x.endsWith('.js')))
    readFileSync(new URL(f, dir), 'utf8').split('\n').forEach((l, i) => { if (!l.trimStart().startsWith('//')) for (const re of bad) { const m = re.exec(l); if (m && !fine.some(x => x.test(l))) out.push(`${f}:${i + 1} ${l.slice(Math.max(0, m.index - 40), m.index + 60)}`); } });
  assert.deepEqual(out, []);
});
