// Elkiya, 8 Dec 2026: the gateway's change watcher re-hashed the whole sessions table every 0.5 s while replies streamed and
// walked every skills folder every 2 s, inside the one gateway that serves all agents. 2026-12-08-watch-intervals.patch
// checks sessions every 2 s (its broadcast floor) and skills every 10 s.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const patch=readFileSync(new URL('../engine/patches/2026-12-08-watch-intervals.patch',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const lines=c=>patch.split('\n').filter(l=>l.startsWith(c)&&!l.startsWith(c+c+c)).map(l=>l.slice(1).trim());

test('the change watcher checks sessions every 2 s and skills every 10 s, and changes nothing else',()=>{
 assert.match(patch,/^diff --git a\/tui_gateway\/change_watcher\.py b\/tui_gateway\/change_watcher\.py$/m);
 assert.deepEqual(lines('-'),['"sessions.changed": (0.5, _sessions_sig, dict),','"skills.changed": (2.0, _skills_sig, dict),']);
 const added=lines('+').filter(l=>!l.startsWith('#'));
 assert.deepEqual(added,['"sessions.changed": (2.0, _sessions_sig, dict),','"skills.changed": (10.0, _skills_sig, dict),']);
 assert.ok(lines('+').filter(l=>l.startsWith('#')).every(l=>l.includes('aqeelos:watch-intervals')||!l.includes('aqeelos:')))});
