// A reconnect builds its adapter and loads the gateway config off the engine's event loop (engine/patches/README.md,
// 2026-12-05-reconnect-off-loop): on 5 Dec 2026 Telegram's reconnects held the loop in load_gateway_config, every other
// adapter's deadline expired, and Telegram was down for 5 hours. The Python test ships in the patch (the engine runs it).
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const P=readFileSync(new URL('../engine/patches/2026-12-05-reconnect-off-loop.patch',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const added=P.split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')),removed=P.split('\n').filter(l=>l.startsWith('-')&&!l.startsWith('---'));
test('both reconnect paths build the adapter in the executor; the config load too',()=>{
 assert.match(P,/^diff --git a\/gateway\/run_adapters\.py b\/gateway\/run_adapters\.py$/m);
 assert.equal(added.filter(l=>/await self\._run_in_executor_with_context\(self\._create_adapter, platform, (platform|profile)_config\)/.test(l)).length,2);
 assert.ok(added.some(l=>l.includes('(await self._run_in_executor_with_context(load_gateway_config)).platforms.get(platform)')));
 assert.equal(removed.filter(l=>/= self\._create_adapter\(platform/.test(l)).length,2,'the on-loop calls are gone');
 assert.ok(removed.some(l=>l.includes('profile_config = load_gateway_config().platforms.get(platform)')));
 assert.match(P,/aqeelos:reconnect-off-loop/)});
test('the engine test ships with it',()=>{assert.match(P,/^\+\+\+ b\/tests\/gateway\/test_aqeelos_reconnect_off_loop\.py$/m);assert.match(P,/def test_\w+/)});
