// A finished reply the live adapter refuses before sending goes out through the standalone sender, and an adapter swap does not
// cancel a reply on its way (engine/patches/README.md, 2026-12-05-reply-standalone-fallback; Elkiya 5 Dec 2026, 06:45 and 07:02).
// The Python test ships in the patch (the engine runs it).
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const P=readFileSync(new URL('../engine/patches/2026-12-05-reply-standalone-fallback.patch',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const added=P.split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n');
test('only refusals before sending fall back, with the adapter\'s own bot, and the ledger sees the fallback\'s result',()=>{
 assert.match(added,/_AQ_STANDALONE_ERRORS = frozenset\(\{"send_path_degraded", "not connected"\}\)/);
 assert.match(added,/sender = getattr\(entry, "standalone_sender_fn", None\)/);
 assert.match(added,/await sender\(pconfig, source\.chat_id, text, thread_id=getattr\(source, "thread_id", None\)\)/);
 assert.match(added,/if not getattr\(pconfig, "token", None\):\n\s+return result/);
 assert.match(P,/\+\s+result = await _aq_standalone_fallback\(delivery_adapter, event, text_content, result\)[^\n]*\n \s+stop_reply_clock/,'before the ledger finalizes')});
test('the final send is shielded from the turn task\'s cancellation',()=>{
 assert.match(added,/final = asyncio\.ensure_future\(self\.send_final_ledgered\(/);assert.match(added,/await asyncio\.shield\(final\)/);
 assert.match(added,/_AQ_FINAL_SENDS\.add\(final\)/,'kept from garbage collection')});
test('the engine test ships with it',()=>{assert.match(P,/^\+\+\+ b\/tests\/gateway\/test_aqeelos_reply_standalone_fallback\.py$/m)});
