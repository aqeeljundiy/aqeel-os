// 28 Dec 2026, 14:49 WIB: a message in a Telegram group came in while Elkiya's engine was stopping and was lost. The safety net
// (aqeelos:hold-inbound-during-restart) could not write it down: a message's source carries a live link to its adapter
// (_transport_adapter_ref, a weakref) and pickle refuses one. The in-flight journal's _aq_event_blob already leaves it out;
// 2026-12-28-held-live-links.patch makes the safety net use it. This runs the patch's own lines.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,readdirSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const D=new URL('../engine/patches/',import.meta.url),N='2026-12-28-held-live-links.patch',J='2026-11-29-inflight-inbound.patch';
const read=n=>readFileSync(new URL(n,D),'utf8').replace(/\r\n/g,'\n'),P=read(N);
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();
const hunk=sign=>P.split('\n').filter(l=>/^[ +-]/.test(l)&&!/^(---|\+\+\+) /.test(l)&&(l[0]===' '||l[0]===sign)).map(l=>l.slice(1)).join('\n');

test('after the journal whose helper it uses, on every engine version',()=>{const all=readdirSync(D).filter(f=>f.endsWith('.patch')).sort();
 assert.ok(all.indexOf(J)>-1&&all.indexOf(J)<all.indexOf(N));
 for(const f of [J,'v0.23.3/'+J])assert.match(read(f),/^\+def _aq_event_blob\(event\):$/m,f);
 assert.match(hunk('+'),/blob = _aq_event_blob\(event\)/);assert.doesNotMatch(hunk('+'),/pickle\.dumps/)});

for(const f of [J,'v0.23.3/'+J])test(f+': a message with its live link is written down; the old lines could not',{skip:!python&&'needs python3'},()=>{
 const j=read(f).split('\n').filter(l=>l.startsWith('+')).map(l=>l.slice(1)).join('\n'),i=j.indexOf('def _aq_event_blob(event):');
 const helper=j.slice(i,j.indexOf('\n\n\n',i)),body=s=>'def hold(adapter, event):\n    try:\n'+hunk(s)+'\n        return True\n    except TypeError:\n        return False\n';
 const run=s=>execFileSync(PY,['-c',`
import base64, dataclasses, os, pickle, sys, tempfile, time, types, weakref
@dataclasses.dataclass
class Source: chat_id: str = "-1"
@dataclasses.dataclass
class Event: text: str; source: Source; raw_message: object = None
T = tempfile.mkdtemp(); F = os.path.join(T, "held", "x")
_aq_held_file = lambda adapter: F
${helper}
${body(s)}
class Adapter: pass
a = Adapter(); e = Event("halo", Source(), raw_message=lambda: 1); e.source._transport_adapter_ref = weakref.ref(a)
ok = hold(a, e); got = pickle.loads(base64.b64decode(open(F).read().split(" ", 1)[1])) if ok else None
print(ok, got and got.text, got and got.source.chat_id, e.source._transport_adapter_ref() is a)
`],{encoding:'utf8'}).trim();
 assert.equal(run('-'),'False None None True');assert.equal(run('+'),'True halo -1 True')});
