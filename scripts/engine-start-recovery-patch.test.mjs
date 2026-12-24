// 24 Dec 2026: a restart took 13 minutes. The engine restored all 26,000 saved chats a second time at the end of its start, on
// its event loop and without a pause, and its own liveness watchdog ended it there. 2026-12-24-start-recovery-fast.patch (and
// its v0.23.3 and v0.23.6 copies) restores only the chats that pass still has work for. This runs each copy's own code.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const N='2026-12-24-start-recovery-fast.patch',COPIES=[N,'v0.23.3/'+N,'v0.23.6/'+N];
const read=n=>readFileSync(new URL('../engine/patches/'+n,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();
// the lines a file's hunks add, without the leading +
const added=(patch,file)=>{const i=patch.indexOf('diff --git a/'+file+' ');assert.ok(i>=0,file+' is in the patch');const j=patch.indexOf('\ndiff --git ',i+1);
 return patch.slice(i,j<0?undefined:j).split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n')};
const helper=p=>{const s=added(p,'gateway/session_local_recovery.py'),i=s.indexOf('def _aq_unfinished_sessions('),j=s.indexOf('\n\n\n',i);assert.ok(i>=0);return s.slice(i,j<0?undefined:j)};

for(const c of COPIES){
 test(c+': the scheduling pass asks which chats are unfinished, the first pass still restores every one',()=>{const s=added(read(c),'gateway/session_local_recovery.py');
  assert.match(s,/_aq_unfinished_sessions\(authority, sids\) if schedule else (sids|None)/);assert.match(s,/^    sids = local_receipt_ids\(authority\)$/m)});

 test(c+': only a chat with input waiting, or one that is not open, is left to restore',{skip:!python&&'needs python3'},()=>{
  const out=execFileSync(PY,['-c',`
from types import SimpleNamespace as NS
class Platform: LOCAL = 'local'
WAITING, ASKED = ['waiting', 'gone'], []
class Db:
    def _read_all(self, sql):
        ASKED.append(sql); return [{'target_session_id': s} for s in WAITING]
class Admissions:
    def pending_targets(self, *, statuses):
        ASKED.append(' '.join(sorted(statuses))); return frozenset(WAITING)
def authority_persistence(a): return NS(admissions=Admissions())
def local_adapter_map(a): return a.adapters
${helper(read(c))}
class Adapter:
    def __init__(self, authority): self.authority = authority
    def authorize_source(self, source): return source != 'foreign'
a = NS(db=Db(), sessions={'open': NS(source='s1'), 'waiting': NS(source='s2'), 'stranger': NS(source='foreign'), 'empty': NS(source=None)})
sids = ['open', 'waiting', 'closed', 'stranger', 'empty']
a.adapters = {'local': Adapter(a)}
print(sorted(_aq_unfinished_sessions(a, sids)))
a.adapters = {'local': Adapter(object())}
print(sorted(_aq_unfinished_sessions(a, sids)))
a.adapters = {}
print(sorted(_aq_unfinished_sessions(a, sids)))
print(all(w in ASKED[0] for w in ('queued', 'started', 'unknown')))
`],{encoding:'utf8'}).trim().split(/\r?\n/);
  const all="['closed', 'empty', 'open', 'stranger', 'waiting']";
  assert.deepEqual(out,["['closed', 'empty', 'stranger', 'waiting']",all,all,'True'],'without this owner\'s adapter every chat is checked again')});

 test(c+': a source is looked up by its own chat before the open chats are searched',()=>{const s=added(read(c),'gateway/session_local.py');
  assert.match(s,/live = self\.authority\.sessions\.get\(source\.chat_id\)\n        return \(\(live is not None and live\.source is source\)\n                or any\(live\.source is source for live in self\.authority\.sessions\.values\(\)\)\)/);
  assert.match(s,/if source is not original or self\._identity\(source\) != identity:\n            return False/)});}

test('a newer engine keeps closing the chats a hard stop left open: a skipped chat stays on that list',()=>{
 for(const c of COPIES.slice(1))assert.match(added(read(c),'gateway/session_local_recovery.py'),/if unfinished is not None and sid not in unfinished:\n            orphans\.append\(sid\).*\n            continue/)});
