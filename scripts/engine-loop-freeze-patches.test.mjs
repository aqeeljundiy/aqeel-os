// The engine froze twice on 6 Dec 2026 (04:31 and 06:35 UTC) and lost a Telegram DM the owner sent at 13:33 WIB. Three engine
// patches: the liveness dump names the thread holding a lock (the holder of hermes_cli.config's lock was past faulthandler's
// 100-thread cut), the change watcher stops working while nobody is connected (the gateway's biggest CPU user), and a text
// chunk is on disk from the moment it enters the batch window (the DM sat in that window when the loop froze). This runs the
// patches' own code.
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const read=n=>readFileSync(new URL('../engine/patches/'+n,import.meta.url),'utf8').replace(/\r\n/g,'\n');
// the lines a file's hunks add, without the leading +
const added=(patch,file)=>{const i=patch.indexOf('diff --git a/'+file+' ');assert.ok(i>=0,file+' is in the patch');const j=patch.indexOf('\ndiff --git ',i+1);
 return patch.slice(i,j<0?undefined:j).split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n')};
const between=(s,a,b)=>{const i=s.indexOf(a);assert.ok(i>=0,a);const j=s.indexOf(b,i+a.length);return s.slice(i,j<0?undefined:j)};
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();
const run=py=>execFileSync(PY,['-c',py],{encoding:'utf8'});

const owner=read('2026-12-06-watchdog-lock-owner.patch'),idle=read('2026-12-06-change-watcher-idle.patch'),batch=read('2026-12-06-inflight-batch.patch'),stopSettles=read('2026-12-06-text-burst-stop-settles.patch'),redeliver=read('2026-12-06-send-path-recovered-redeliver.patch');

test('the liveness dump lists held locks after the event loop thread',()=>{
 assert.match(added(owner,'gateway/shutdown_watchdog.py'),/^        lines\.extend\(_aq_lock_owners\(names\) or \["  \(none\)"\]\)$/m)});

test('a held lock is named with its holder and the holder\'s stack; a holder that is gone means the lock leaked',{skip:!python&&'needs python3'},()=>{
 const fn=between(added(owner,'gateway/shutdown_watchdog.py'),'def _aq_lock_owners(','\n\n\n');
 const out=run(`import sys, threading, types
${fn}
held, leaked, free = (types.ModuleType(n) for n in ("aq_held", "aq_leaked", "aq_free"))
for m in (held, leaked, free):
    m._CONFIG_LOCK = threading.RLock()
    sys.modules[m.__name__] = m
entered, release = threading.Event(), threading.Event()
def aq_holding(lock):
    with lock:
        entered.set()
        release.wait(10)
t = threading.Thread(target=aq_holding, args=(held._CONFIG_LOCK,), name="aq-holder"); t.start(); entered.wait(5)
g = threading.Thread(target=leaked._CONFIG_LOCK.acquire, name="aq-gone"); g.start(); g.join()
lines = _aq_lock_owners({x.ident: x.name for x in threading.enumerate()})
release.set(); t.join()
print("\\n".join(lines))
print("HOLDER", t.ident, "GONE", g.ident)`);
 const [,h,gn]=out.match(/HOLDER (\d+) GONE (\d+)/);
 assert.match(out,new RegExp(`aq_held\\._CONFIG_LOCK held by thread ${h} \\[aq-holder\\] count=1`));
 assert.match(out,/in aq_holding/);
 assert.match(out,new RegExp(`aq_leaked\\._CONFIG_LOCK held by thread ${gn} \\[no live thread: the lock leaked\\]`));
 assert.doesNotMatch(out,/aq_free/)});

test('the change watcher skips its pass while no client is connected',()=>{
 assert.match(added(idle,'tui_gateway/change_watcher.py'),/^            if not _aq_watch_has_listener\(\):\n                continue$/m)});

test('a listener is a connected client or the stdio TUI',{skip:!python&&'needs python3'},()=>{
 const fn=between(added(idle,'tui_gateway/change_watcher.py'),'def _aq_watch_has_listener(','\n\n');
 const out=run(`import threading
_live_transports, _live_transports_lock, _stdio_is_rpc_channel = set(), threading.Lock(), False
${fn}
r = [_aq_watch_has_listener()]
_live_transports.add(object()); r.append(_aq_watch_has_listener())
_live_transports.clear(); _stdio_is_rpc_channel = True; r.append(_aq_watch_has_listener())
print(r)`);
 assert.equal(out.trim(),'[False, True, True]')});

test('a chunk is journaled when it enters the batch window and settled when the batch is handled',()=>{
 const b=added(batch,'gateway/platforms/base.py');
 assert.match(b,/^        _aq_batch_note\(self, existing, event\)$/m);
 assert.match(batch,/^ {9}existing\._last_chunk_len = len\(event\.text or ""\)  # type: ignore\[attr-defined\]\n\+        _aq_batch_note\(self, existing, event\)$/m,'right after the chunk joins its batch');
 assert.match(batch,/^ {9}_aq_jid = _aq_inflight_note\(self, event\)\n\+        _aq_batch_settle\(self, event\)/m,'settled only after the merged message is journaled')});

test('the batch keeps its chunks\' journal ids and settles each once',{skip:!python&&'needs python3'},()=>{
 const b=added(batch,'gateway/platforms/base.py'),note=between(b,'def _aq_batch_note(','\n\n\n'),last='        _aq_inflight_done(adapter, jid)',settle=between(b,'def _aq_batch_settle(',last)+last+'\n';
 const out=run(`ids, done = iter(["j1", "j2"]), []
def _aq_inflight_note(adapter, event): return next(ids)
def _aq_inflight_done(adapter, jid): done.append(jid)
${note}

${settle}
class E: pass
pending, second = E(), E()
_aq_batch_note(None, pending, pending)
_aq_batch_note(None, pending, second)
_aq_batch_settle(None, pending)
_aq_batch_settle(None, pending)
print(done, hasattr(second, "_aq_batch_jids"))`);
 assert.equal(out.trim(),"['j1', 'j2'] False")});

test('a /stop that drops held bubbles settles their journal entries',()=>{
 assert.match(stopSettles,/^-    pending\.pop\(session_key, None\)\n\+    dropped = pending\.pop\(session_key, None\)\n\+    if dropped is not None:.*\n\+        from gateway\.platforms\.base import _aq_batch_settle\n\+        _aq_batch_settle\(adapter, dropped\)$/m)});

test('a reply Telegram refused while degraded is replayed once the path recovers, never while it is still degraded',()=>{
 assert.match(added(redeliver,'plugins/platforms/telegram/adapter.py'),/^        if self\._send_path_degraded:.*\n            from gateway\.platforms\.base import _aq_redeliver_after_recovery\n            _aq_redeliver_after_recovery\(self\)$/m);
 assert.match(added(redeliver,'gateway/run_startup.py'),/^        if getattr\(live, "send_path_degraded", False\) is True:.*\n            return 0$/m);
 assert.match(redeliver,/^-                if live is not delivery_adapter and callable\(redeliver\):\n\+                if \(live is not delivery_adapter or live\.send_path_degraded is not True\) and callable\(redeliver\):/m)});
