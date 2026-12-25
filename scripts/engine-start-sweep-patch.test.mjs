// 25 Dec 2026: a restart ended in the middle of its start and every agent was offline for 11 minutes. The engine searched all
// saved chats of an agent for unused API pictures on its event loop, and its own liveness watchdog ended it there.
// 2026-12-25-start-sweep-off-loop.patch (and its v0.23.3 copy) runs that search on a thread, as upstream does from v0.23.6 on.
// This runs each copy's own code.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const N='2026-12-25-start-sweep-off-loop.patch',COPIES=[N,'v0.23.3/'+N],TURN='gateway/session_api_turn.py',WORK='gateway/session_runtime_workers.py';
const read=n=>readFileSync(new URL('../engine/patches/'+n,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();
const part=(patch,file)=>{const i=patch.indexOf('diff --git a/'+file+' ');assert.ok(i>=0,file+' is in the patch');const j=patch.indexOf('\ndiff --git ',i+1);return patch.slice(i,j<0?undefined:j)};
// the lines a file's hunks add (+) or take out (-), without that sign
const lines=(patch,file,sign)=>part(patch,file).split('\n').filter(l=>l[0]===sign&&!l.startsWith(sign.repeat(3))).map(l=>l.slice(1)).join('\n');
const block=(s,from,to)=>{const i=s.indexOf(from),j=s.indexOf(to,i+1);assert.ok(i>=0,from);return s.slice(i,j<0?undefined:j)};

for(const c of COPIES){const p=read(c),turn=lines(p,TURN,'+'),work=lines(p,WORK,'+');
 test(c+': the start no longer searches the chats itself; the search starts after the waiting turns are picked up',()=>{
  assert.match(lines(p,TURN,'-'),/^    collect_unheld_api_images\((authority\.db|store)\)$/m);
  assert.doesNotMatch(turn,/^ +collect_unheld_api_images\(/m,'never called directly');
  assert.match(turn,/_schedule\(ref\)[\s\S]*\n    finally:\n(        #.*\n)+        _collect_unheld_api_images_off_loop\((authority\.db|store), authority\)/)});

 test(c+': an agent taken out of service waits for its search',()=>assert.match(work,/^                and not owner_threads\(authority\)\):$/m));

 test(c+': the caller is not held up, one search per store, in the agent\'s own scope',{skip:!python&&'needs python3'},()=>{
  const out=execFileSync(PY,['-c',`
import contextvars, sys, threading, time, types
HOME = contextvars.ContextVar('home', default='launch')
SEEN, GO = [], threading.Event()
def collect_unheld_api_images(store):
    GO.wait(10); SEEN.append(HOME.get())
def module(name, **kw):
    m = types.ModuleType(name); m.__dict__.update(kw); sys.modules[name] = m
${block(work,'def track_owner_thread(','                and not mutation_tasks')}
module('gateway'); module('gateway.session_ingress_media', collect_unheld_api_images=collect_unheld_api_images)
module('gateway.session_runtime_workers', track_owner_thread=track_owner_thread, untrack_owner_thread=untrack_owner_thread)
${block(turn,'_STARTUP_SWEEPS: dict',' exc_info=True)')} exc_info=True)
class Store:
    scope = types.SimpleNamespace(profile_dir='a')
agent, leaving = types.SimpleNamespace(profile_id='a'), types.SimpleNamespace(profile_id='a', retiring=True)
t = time.monotonic(); token = HOME.set('agent')
_collect_unheld_api_images_off_loop(Store(), agent); HOME.reset(token)
_collect_unheld_api_images_off_loop(Store(), agent)
print(time.monotonic() - t < 2, SEEN, len(owner_threads(agent)), all(x.daemon for x in owner_threads(agent)))
_STARTUP_SWEEPS_BEFORE = dict(_STARTUP_SWEEPS); _STARTUP_SWEEPS.clear()
_collect_unheld_api_images_off_loop(Store(), leaving); print(_STARTUP_SWEEPS, len(owner_threads(leaving)))
threads = owner_threads(agent); GO.set(); [x.join(10) for x in threads]
print(SEEN, len(owner_threads(agent)))
`],{encoding:'utf8'}).trim().split(/\r?\n/);
  assert.deepEqual(out,['True [] 1 True','{} 0',"['agent'] 0"])})}

test('v0.23.6 does this itself: its copy is empty and says why',()=>{const p=read('v0.23.6/'+N);assert.doesNotMatch(p,/^diff --git|^@@/m);assert.match(p,/_collect_unheld_api_images_off_loop/)});
