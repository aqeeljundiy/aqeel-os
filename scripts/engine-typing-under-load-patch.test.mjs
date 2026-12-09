// Elkiya, 9 Dec 2026: the owner's Telegram group showed no typing bubble through a whole 3-minute reply from Donna. The engine
// cut each typing ping off after 1.5 s, and the gateway's event loop was answering its heartbeat up to 5 s late at p95, so no ping
// landed. 2026-12-09-typing-under-load.patch (and its v0.23.3 copy, which also fits v0.23.6) gives a ping 5 s beside the next
// tick, keeps at most 3 open and drops open ones on pause or stop. This runs each patch's own _keep_typing.
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();
const read=f=>readFileSync(new URL('../engine/patches/'+f,import.meta.url),'utf8').replace(/\r\n/g,'\n');
// the new _keep_typing: the after side of the base.py hunk, from its def to the end of its finally block
function keepTyping(patch){
 const i=patch.indexOf('diff --git a/gateway/platforms/base.py ');assert.ok(i>=0,'base.py is in the patch');
 const j=patch.indexOf('\ndiff --git ',i+1),after=patch.slice(i,j).split('\n').filter(l=>/^[ +]/.test(l)&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n');
 const a=after.indexOf('    async def _keep_typing('),b=after.indexOf('\n',after.indexOf('getattr(self, "_status_text", {}).pop(str(chat_id), None)',a));
 assert.ok(a>=0&&b>a,'the whole _keep_typing is in the hunk');
 return after.slice(a,b).split('\n').map(l=>l.replace(/^    /,'')).join('\n')}

const run=fn=>execFileSync(PY,['-c',`import asyncio, logging
logger = logging.getLogger("typing")
def typing_pause_key(chat_id, metadata):
    return chat_id, (metadata or {}).get("thread_id")
${fn}
class Adapter:
    name = "t"
    def __init__(self, send):
        self._typing_paused, self._status_text, self.send_typing = set(), {}, send
    async def _stop_typing_quietly(self, chat_id, metadata=None):
        pass
    _keep_typing = _keep_typing
async def loop_for(adapter, chat, interval, seconds, between=None):
    stop = asyncio.Event()
    task = asyncio.create_task(adapter._keep_typing(chat, interval=interval, stop_event=stop))
    await asyncio.sleep(seconds)
    if between: await between()
    stop.set()
    await asyncio.wait_for(task, 1.0)
    await asyncio.sleep(0.05)
async def main():
    landed = []
    async def slow(chat_id, metadata=None):
        await asyncio.sleep(1.8)  # past the old 1.5 s cut-off
        landed.append(chat_id)
    await loop_for(Adapter(slow), "a", 2.0, 2.2)
    assert landed == ["a"], landed
    started, cancelled = [], []
    async def hang(chat_id, metadata=None):
        started.append(chat_id)
        try:
            await asyncio.sleep(60)
        except asyncio.CancelledError:
            cancelled.append(chat_id)
            raise
    await loop_for(Adapter(hang), "b", 0.05, 0.5)
    assert len(started) == 3 and len(cancelled) == 3, (started, cancelled)
    started.clear(); cancelled.clear()
    paused = Adapter(hang)
    async def pause():
        paused._typing_paused.add("c")
        await asyncio.sleep(0.4)
        assert cancelled == ["c"], cancelled
    await loop_for(paused, "c", 2.0, 0.1, pause)
asyncio.run(main())
print("ok")`],{encoding:'utf8'}).trim();

for(const f of ['2026-12-09-typing-under-load.patch','v0.23.3/2026-12-09-typing-under-load.patch'])
 test(f+': a slow ping lands, at most 3 stay open, pause and stop drop them',{skip:!python&&'needs python3'},()=>{
  const fn=keepTyping(read(f));assert.doesNotMatch(fn,/_send_typing_timeout/,'the 1.5 s cut-off is gone');assert.equal(run(fn),'ok')});

test('both copies carry the engine test that fails on the old loop',()=>{
 for(const f of ['2026-12-09-typing-under-load.patch','v0.23.3/2026-12-09-typing-under-load.patch'])
  assert.match(read(f),/\+\+\+ b\/tests\/gateway\/test_aqeelos_typing_under_load\.py\n[\s\S]*test_a_ping_slower_than_the_old_cut_off_still_lands/)});
