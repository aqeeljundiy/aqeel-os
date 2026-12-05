// A Telegram message held while the adapter cannot dispatch is in the in-flight journal until handle_message has journaled it
// itself (engine/patches/README.md, 2026-12-05-telegram-held-inbound-journal; Elkiya 5 Dec 2026: two of the owner's messages held
// in memory were lost with the 11:27 restart). The Python test ships in the patch (the engine runs it).
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,readdirSync} from 'node:fs';
const D=new URL('../engine/patches/',import.meta.url),P=readFileSync(new URL('2026-12-05-telegram-held-inbound-journal.patch',D),'utf8').replace(/\r\n/g,'\n');
const added=P.split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).join('\n');
test('held: journaled; dropped or discarded: settled; redispatched: handed over to handle_message\'s own entry',()=>{
 assert.match(P,/\n \s+held\.append\(event\)\n\+\s+_aq_hold_note\(self, event\)\n/);
 assert.match(P,/dropping oldest[^\n]*\n\+\s+_aq_hold_done\(self, dropped\)\n/);
 assert.match(P,/\n \s+await self\.handle_message\(event\)\n\+\s+_aq_hold_done\(self, event\)/);
 assert.match(P,/held = getattr\(event, "_aq_hold_jid", None\)[^\n]*\n\+\s+if held:[^\n]*\n\+\s+event\._aq_hold_jid = None\n\+\s+_aq_inflight_done\(adapter, held\)/,
  'the base journal settles the held entry right after writing its own')});
test('layered on the in-flight journal, which sorts before it',()=>{const all=readdirSync(D).filter(f=>f.endsWith('.patch')).sort();
 assert.ok(all.indexOf('2026-11-29-inflight-inbound.patch')>-1&&all.indexOf('2026-11-29-inflight-inbound.patch')<all.indexOf('2026-12-05-telegram-held-inbound-journal.patch'));
 assert.match(P,/^\+\+\+ b\/tests\/gateway\/test_aqeelos_held_inbound_journal\.py$/m)});
