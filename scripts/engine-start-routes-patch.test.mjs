// 2 Jan 2027: the engine was ended by its own watchdog in the middle of its start. For each agent it looked up every saved chat, one
// read after the other on its event loop, to find the few with input waiting. 2027-01-02-start-routes-fast.patch looks up nothing
// when nothing waits and lets the loop run in between. This runs the patch's own code.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const patch=readFileSync(new URL('../engine/patches/2027-01-02-start-routes-fast.patch',import.meta.url),'utf8').replace(/\r\n/g,'\n'),FILE='gateway/run_runtime.py';
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();
const i=patch.indexOf('diff --git a/'+FILE+' '),part=patch.slice(i,patch.indexOf('\ndiff --git ',i+1)),lines=sign=>part.split('\n').filter(l=>l[0]===sign&&!l.startsWith(sign.repeat(3))).map(l=>l.slice(1)).join('\n');
const added=lines('+'),helper=added.slice(added.indexOf('async def _aq_waiting_routes('),added.indexOf('    return waiting, routed')+'    return waiting, routed'.length);

test('the start reads what is waiting and where the chats are once more, right before it binds them',()=>{assert.ok(i>=0);
 assert.match(added,/pending = waiting & store\.admissions\.pending_targets\(statuses=frozenset\(\{'queued', 'unknown'\}\)\)\n +for entry in \(runner\.session_store\.list_sessions\(\) if routed else \(\)\)\n +if id\(entry\) in routed and entry\.origin is not None/);
 assert.match(lines('-'),/for entry in runner\.session_store\.list_sessions\(\) if entry\.origin is not None/)});

test('nothing waiting: no chat is looked up; otherwise the loop gets its turn every 50 chats',{skip:!python&&'needs python3'},()=>{
 const out=execFileSync(PY,['-c',`
import asyncio
from types import SimpleNamespace as NS
${helper}
def agent():
    looked = []
    return NS(logical_owner=lambda sid: looked.append(sid) or {'s321': 'root'}.get(sid, sid), looked=looked)
def store(*waiting): return NS(admissions=NS(pending_targets=lambda *, statuses: frozenset(waiting)))
chats = [NS(session_id='s%d' % n, origin=None if n == 9 else 'telegram') for n in range(500)]
async def main():
    a = agent(); print(await _aq_waiting_routes(a, store(), chats), len(a.looked))
    turns = [0]
    async def other():
        while True:
            turns[0] += 1; await asyncio.sleep(0)
    beside = asyncio.ensure_future(other()); await asyncio.sleep(0); turns[0] = 0
    a = agent(); waiting, routed = await _aq_waiting_routes(a, store('root', 's7', 's9'), chats); beside.cancel()
    print(sorted(waiting), [e.session_id for e in routed.values()], len(a.looked), turns[0])
asyncio.run(main())
`],{encoding:'utf8'}).trim().split(/\r?\n/);
 assert.deepEqual(out,['(frozenset(), {}) 0',"['root', 's7', 's9'] ['s7', 's321'] 499 10"])});
