// WhatsApp down for two hours (5-6 Dec 2026): Baileys' published version list answered 404, the bridge announced its months-old
// default, WhatsApp refused every reconnect with 405, and the engine, which had adopted the running bridge, kept reporting
// WhatsApp connected, so nothing reconnected it and no alert saw it. engine/patches/2026-12-06-whatsapp-bridge-reconnect.patch:
// the bridge asks WhatsApp Web for the current version first, and a bridge that stays disconnected 5 minutes gets the same
// retryable fatal error as one that exited, so the engine's reconnect watcher restarts it. This runs the patch's own code.
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';import path from 'node:path';
const patch=readFileSync(new URL('../engine/patches/2026-12-06-whatsapp-bridge-reconnect.patch',import.meta.url),'utf8').replace(/\r\n/g,'\n');
// the lines a file's hunks add, without the leading +
const added=file=>{const i=patch.indexOf('diff --git a/'+file+' ');assert.ok(i>=0,file+' is in the patch');const j=patch.indexOf('\ndiff --git ',i+1);
 return patch.slice(i,j<0?undefined:j).split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n')};
const between=(s,a,b)=>{const i=s.indexOf(a);assert.ok(i>=0,a);const j=s.indexOf(b,i);return s.slice(i,j<0?undefined:j)};
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();

test('the bridge asks WhatsApp Web first; a list that answers 404 with its old default is never announced',async()=>{
 const src=between(added('scripts/whatsapp-bridge/bridge_helpers.js'),'export async function currentWAVersion','\n}\n')+'\n}\n';
 const {currentWAVersion}=await import('data:text/javascript,'+encodeURIComponent(src));
 const WEB=[2,3000,1057574009],OLD=[2,3000,1035194821];let listed=0;
 assert.deepEqual((await currentWAVersion(async()=>({version:WEB,isLatest:true}),async()=>{listed++;return {version:OLD,isLatest:true}})).version,WEB);assert.equal(listed,0);
 assert.deepEqual((await currentWAVersion(async()=>{throw Error('x')},async()=>({version:OLD,isLatest:true}))).version,OLD);
 await assert.rejects(currentWAVersion(async()=>{throw Error('x')},async()=>({version:OLD,isLatest:false,error:{statusCode:404}})));
 assert.match(added('scripts/whatsapp-bridge/bridge.js'),/createVersionResolver\(\(\) => currentWAVersion\(fetchLatestWaWebVersion, fetchLatestBaileysVersion\)\)/);
 assert.match(patch,/^-const getWAVersion = createVersionResolver\(fetchLatestBaileysVersion\);$/m,'the old resolver line is replaced')});

test('the poll loop checks for a stuck bridge on every pass',()=>{
 assert.match(added('plugins/platforms/whatsapp/adapter.py'),/bridge_exit = await self\._check_managed_bridge_exit\(\) or await self\._check_bridge_stuck\(\)/);
 assert.match(added('plugins/platforms/whatsapp/adapter.py'),/^import time$/m)});

test('disconnected (or no answer) for 5 minutes: a retryable fatal error once; a blip or a reconnect in time is left alone',{skip:!python&&'needs python3'},()=>{
 const a=added('plugins/platforms/whatsapp/adapter.py');
 const consts=between(a,'    _BRIDGE_STUCK_S = ','\n\n'),method=between(a,'    async def _check_bridge_stuck(self)','\n    async def _report_bridge_exit');
 const py=`import asyncio, time, logging
from typing import Optional
logger = logging.getLogger("t")
T = [1000.0]
time.monotonic = lambda: T[0]
class A:
${consts}
${method}
    name = "Whatsapp"
    def __init__(self, answers):
        self.answers, self.fatal, self.told = list(answers), None, 0
    @property
    def has_fatal_error(self): return self.fatal is not None
    async def _probe_bridge_health(self):
        x = self.answers.pop(0)
        if isinstance(x, Exception): raise x
        return x
    def _set_fatal_error(self, code, message, *, retryable): self.fatal = (code, retryable)
    async def _notify_fatal_error(self): self.told += 1
async def run(answers, steps):
    a, out = A(answers), []
    for dt in steps:
        T[0] += dt
        out.append(bool(await a._check_bridge_stuck()))
    return a, out
down, up = (True, {"status": "disconnected"}), (True, {"status": "connected"})
a, out = asyncio.run(run([down] * 6, [0, 60, 60, 60, 60, 60]))
assert out == [False, False, False, False, False, True], out
assert a.fatal == ("whatsapp_bridge_disconnected", True) and a.told == 1
a, out = asyncio.run(run([TimeoutError()] * 6, [0, 60, 60, 60, 60, 60]))
assert out[-1] and a.fatal[0] == "whatsapp_bridge_disconnected"
a, out = asyncio.run(run([down, down, up, down, down, down, down], [0, 60, 60, 60, 60, 60, 60]))
assert not any(out) and a.fatal is None, out
a, out = asyncio.run(run([down], [0, 10, 10]))
assert out == [False, False, False] and not a.answers, "asked at most once a minute"
print("ok")
`;
 const d=mkdtempSync(path.join(tmpdir(),'wa-stuck-'));writeFileSync(path.join(d,'t.py'),py);
 assert.equal(execFileSync(PY,[path.join(d,'t.py')],{encoding:'utf8'}).trim(),'ok')});
