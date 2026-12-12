// 12 Dec 2026: five engine fixes of 2-8 Dec did not fit P&P's engine (v0.23.3), so it ran without them on every deploy.
// Each now has a v0.23.3 copy carrying the same aqeelos marker as its original (engine/patches/README.md, "v0.23.3 copies").
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../engine/patches/'+f,import.meta.url),'utf8');
const PORTS={'2026-12-02-route-person-waiting':'final=final','2026-12-05-reconnect-off-loop':'aqeelos:reconnect-off-loop',
 '2026-12-05-telegram-held-inbound-journal':'aqeelos:held-inbound-journal','2026-12-06-watchdog-lock-owner':'aqeelos:watchdog-lock-owner',
 '2026-12-08-watch-intervals':'aqeelos:watch-intervals'};
test('every 2-8 Dec engine fix has a v0.23.3 copy with its change in it',()=>{
 for(const [n,mark] of Object.entries(PORTS)){const t=read('v0.23.3/'+n+'.patch');assert.match(t,/^diff --git a\//m,n+' is a patch');
  assert.ok(t.split('\n').some(l=>l.startsWith('+')&&!l.startsWith('+++')&&l.includes(mark)),n+' adds '+mark);
  assert.ok(read(n+'.patch').includes(mark),n+': the original has the same marker')}});
test('the v0.23.3 reconnect copy moves the adapter build and the config load off the loop',()=>{const t=read('v0.23.3/2026-12-05-reconnect-off-loop.patch');
 assert.match(t,/^\+\s+return await self\._run_in_executor_with_context\(self\._create_adapter, platform, config\)$/m);
 assert.match(t,/^\+\s+profile_config = \(await self\._run_in_executor_with_context\(load_gateway_config\)\)\.platforms\.get\(platform\)$/m)});
test('the v0.23.3 watchdog copy never formats frame locals',()=>{const t=read('v0.23.3/2026-12-06-watchdog-lock-owner.patch');
 assert.match(t,/traceback\.format_stack\(frames\[owner\]\)/);assert.doesNotMatch(t,/f_locals/)});
