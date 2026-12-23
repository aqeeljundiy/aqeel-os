// Every front end file must parse. box-maintenance.js declared `hooks` twice, so the page never opened and nothing said so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = new URL('../app/v3/', import.meta.url);
const classic = ['boot.js']; // loaded without type="module"
const files = [...readdirSync(root), ...readdirSync(new URL('pages/', root)).map(f => 'pages/' + f)].filter(f => f.endsWith('.js'));

test('every v3 file parses', () => {
  assert.ok(files.length > 50, 'found the front end files');
  const dir = mkdtempSync(join(tmpdir(), 'v3-parse-')), bad = [];
  try {
    for (const f of files) {
      // node only reports a doubled name when the file is checked as a module, so check a copy that is named as one
      const copy = join(dir, f.replace('/', '-').replace(/\.js$/, classic.includes(f) ? '.cjs' : '.mjs'));
      writeFileSync(copy, readFileSync(new URL(f, root)));
      const r = spawnSync(process.execPath, ['--check', copy], { encoding: 'utf8' });
      if (r.status !== 0) bad.push(f + ': ' + (r.stderr.split('\n').find(l => /Error/.test(l)) || r.stderr));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.deepEqual(bad, []);
});
