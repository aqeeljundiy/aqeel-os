// Audit triage spot checks (5 Dec 2026): the engine read kept inbound messages back with a bare pickle.loads, both the ones held
// during a restart (engine-fixes-patch.mjs) and the in-flight journal of a stopped engine (2026-11-29-inflight-inbound.patch).
// A doctored file in ~/.hermes/aqeelos-held-inbound would run any code the file names. _aq_event_loads rebuilds only the
// gateway's own dataclasses and enums and datetime values; engines that have the old text get it through UPGRADES, and the
// in-flight reader through the layered 2026-12-05-inbound-no-pickle.patch.
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync,existsSync} from 'node:fs';import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {FIXES,UPGRADES,fixFile} from './engine-fixes-patch.mjs';
const R=new URL('../engine/patches/',import.meta.url);const rd=f=>readFileSync(new URL(f,R),'utf8').replace(/\r\n/g,'\n');
const hold=FIXES.find(f=>f.tag==='aqeelos:hold-inbound-during-restart');
const helpers=hold.edits.find(e=>e.why==='the hold and replay helpers').to;
const loader=helpers.slice(helpers.indexOf('def _aq_event_loads('),helpers.indexOf('\n\n\nasync def _aq_replay_held'));
const python=(()=>{try{execFileSync('python3',['--version'],{stdio:'pipe'});return true}catch{return false}})();

test('a clean engine gets the safe loader in the held-message replay, and no pickle.loads',()=>{
 assert.match(loader,/^def _aq_event_loads\(data\):/);assert.doesNotMatch(helpers,/pickle\.loads/);
 assert.match(helpers,/event = _aq_event_loads\(base64\.b64decode\(blob\)\)\n {16}await adapter\.handle_message\(event\)/)});

test('an engine that has the old held-message text is upgraded once, to the same text a clean engine gets',()=>{
 // as on the live engine (5 Dec 2026, gateway/platforms/base.py lines 76-97)
 const old='        pass\n\n\nasync def _aq_replay_held(adapter, f):\n    adapter._aq_replaying = True\n    try:\n        work = f + ".replaying-%d" % os.getpid()\n        try:\n            os.rename(f, work)\n        except OSError:\n            return\n        import base64, pickle\n        n = 0\n        with open(work, encoding="ascii") as fh:\n            lines = fh.read().splitlines()\n        for line in lines:\n            try:\n                ts, blob = line.split(" ", 1)\n                if time.time() - int(ts) > _AQ_HELD_MAX_AGE:\n                    continue\n                event = pickle.loads(base64.b64decode(blob))\n                await adapter.handle_message(event)\n                n += 1\n';
 const r=fixFile('gateway/platforms/base.py',old);assert.ok(r.out,'upgraded');assert.doesNotMatch(r.out,/pickle\.loads|import base64, pickle/);
 assert.ok(r.out.includes(loader),'the loader is defined');assert.match(r.out,/event = _aq_event_loads\(/);
 assert.ok(helpers.includes(r.out.slice(r.out.indexOf('def _aq_event_loads'),r.out.indexOf('        n = 0\n'))),'same text as the clean-engine fix');
 assert.equal(fixFile('gateway/platforms/base.py',r.out).out,null,'a second run changes nothing');
 for(const u of UPGRADES)assert.ok(!u.to.includes(u.from),'an upgrade never re-applies: '+u.name)});

test('the layered patch takes pickle.loads out of the in-flight reader, on both engine versions',()=>{
 const layer=new URL('2026-12-05-inbound-no-pickle.patch',R);assert.ok(existsSync(layer),'the layered patch ships');
 for(const v of ['','v0.23.3/']){const p=rd(v+'2026-11-29-inflight-inbound.patch').split('\n'),h=p.findIndex(l=>/^@@ -10\d,\d+ \+10\d,\d+ @@/.test(l)),side=[];
  for(let i=h+1;i<p.length&&!p[i].startsWith('@@')&&!p[i].startsWith('diff ');i++){const c=p[i][0];if(c===' '||c==='+')side.push(p[i].slice(1));else if(c!=='-')break}
  const d=mkdtempSync(path.join(tmpdir(),'aq-nopickle-'));
  try{const f=path.join(d,'gateway','platforms','base.py');mkdirSync(path.dirname(f),{recursive:true});
   writeFileSync(f,[...Array.from({length:140},(_,i)=>'# line '+i),...side].join('\n')+'\n');assert.match(readFileSync(f,'utf8'),/pickle\.loads/);
   execFileSync('git',['init','-q',d]);execFileSync('git',['-C',d,'apply',fileURLToPath(layer)],{stdio:'pipe'});
   const out=readFileSync(f,'utf8').replace(/\r\n/g,'\n');assert.doesNotMatch(out,/pickle\.loads/,v||'main');assert.match(out,/event = _aq_event_loads\(base64\.b64decode\(blob\)\)\n {16}mid = /)}
  finally{rmSync(d,{recursive:true,force:true})}}});

test('the loader rebuilds a kept message, and runs nothing a doctored file names',{skip:!python&&'needs python3'},()=>{
 const d=mkdtempSync(path.join(tmpdir(),'aq-nopickle-py-'));
 try{const mark=path.join(d,'ran');writeFileSync(path.join(d,'t.py'),`import dataclasses, datetime, enum, os, pickle, sys, types
MARK = ${JSON.stringify(mark)}
gw = types.ModuleType("gateway.platforms.base"); sys.modules["gateway.platforms.base"] = gw
tg = types.ModuleType("telegram._message"); sys.modules["telegram._message"] = tg
for parent in ("gateway", "gateway.platforms", "telegram"):  # pickle imports the module by name to find the class
    sys.modules[parent] = types.ModuleType(parent)
class MessageType(enum.Enum):
    TEXT = "text"
@dataclasses.dataclass
class MessageEvent:
    text: str
    message_type: MessageType = MessageType.TEXT
    raw_message: object = None
    when: object = None
class Message:
    def __init__(self, n): self.n = n
for c, m in ((MessageType, gw), (MessageEvent, gw), (Message, tg)):
    c.__module__ = m.__name__; setattr(m, c.__name__, c)
${loader}

e = MessageEvent("hi", raw_message=Message(3), when=datetime.datetime(2026, 12, 5, tzinfo=datetime.timezone.utc))
e._aq_replays = 1
back = _aq_event_loads(pickle.dumps(e))
assert type(back) is MessageEvent and back.text == "hi" and back.message_type is MessageType.TEXT, back
assert back.raw_message is None and back.when == e.when and back._aq_replays == 1, vars(back)
class Evil:
    def __reduce__(self): return (os.system, ("touch " + MARK,))
for bad in (pickle.dumps(MessageEvent("x", raw_message=Evil())), pickle.dumps(Evil()),
            b"cos\\nsystem\\n(S'touch " + MARK.encode() + b"'\\ntR.",
            b"cgateway.platforms.base\\nos.system\\n(S'touch " + MARK.encode() + b"'\\ntR."):
    try:
        _aq_event_loads(bad)
    except Exception:
        pass
assert not os.path.exists(MARK), "a doctored kept message ran a command"
print("ok")
`);
  assert.equal(String(execFileSync('python3',['-I',path.join(d,'t.py')])).trim(),'ok')}
 finally{rmSync(d,{recursive:true,force:true})}});
