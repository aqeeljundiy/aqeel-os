// 27 Dec 2026, the owner: "for a hello it should be fast". For every message in an app chat the engine assembled all of an agent's tools
// again (~1 s), and every chat list read 224 MB of receipts to find nothing. 2026-12-27-chat-speed.patch; this runs its own code.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const N='2026-12-27-chat-speed.patch',read=n=>readFileSync(new URL('../engine/patches/'+n,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();
const p=read(N),part=file=>{const i=p.indexOf('diff --git a/'+file+' ');assert.ok(i>=0,file+' is in the patch');const j=p.indexOf('\ndiff --git ',i+1);return p.slice(i,j<0?undefined:j)};
const added=file=>part(file).split('\n').filter(l=>l[0]==='+'&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n');
const py=(code,...a)=>execFileSync(PY,['-c',code,...a],{encoding:'utf8'}).trim().split(/\r?\n/);
// Python's own sqlite can be older than the engine's (octet_length came with 3.43)
const sqlite=python&&py("import sqlite3;print(sqlite3.sqlite_version_info>=(3,43))")[0]==='True';

test('the tool caches go off only for a chat a browser attached to',{skip:!python&&'needs python3'},()=>{
 const code=added('tools/registry.py');assert.match(code,/if browser_control_enabled\(\) and _browser_lane_registered\(get_session_env\):/);
 const fn=code.slice(code.indexOf('def _browser_lane_registered'),code.indexOf('            if browser_control_enabled()'));
 assert.deepEqual(py(`
import sys, types
from typing import Callable
_BROWSER_IDENTITY_KEYS = ('A', 'B', 'C')
class Broker:
    def lane_registered(self, **who):
        if who['session_id'] == 'broken': raise RuntimeError('no')
        return who == {'session_id': 'with', 'principal_id': 'p', 'transport_family': 't'}
sys.modules['gateway'] = types.ModuleType('gateway')
m = sys.modules['gateway.browser_control_broker'] = types.ModuleType('b'); m.get_browser_control_broker = Broker
${fn}
for s in ('with', 'without', 'broken'):
    print(_browser_lane_registered(lambda k, d: {'A': s, 'B': 'p', 'C': 't'}[k]))
`),['True','False','True'])});

test('receipts are read once, and again when they change',{skip:!sqlite&&'needs python3 with SQLite 3.43'},()=>{
 const code=added('hermes_state_local.py');const fn=code.slice(code.indexOf('_ONE_CHAT_RECEIPTS: dict'),code.indexOf('    for raw in _receipts_with_lineage'));
 assert.deepEqual(py(`
import json, os, sqlite3, tempfile
POLICY_PREFIX = 'gateway.local_policy.v1:'
${fn}
d = tempfile.mkdtemp(); c = sqlite3.connect(os.path.join(d, 's.db')); c.execute('CREATE TABLE state_meta(key TEXT PRIMARY KEY, value TEXT)')
def put(k, l): c.execute('INSERT OR REPLACE INTO state_meta VALUES(?,?)', (POLICY_PREFIX + k, l if isinstance(l, str) else json.dumps({'session_id': k, 'lineage': l}))); c.commit()
for i in range(700): put('n%d' % i, ['n%d' % i])
put('bad', '{no'); asked = []; c.set_trace_callback(asked.append)
def go():
    asked.clear(); r = sorted(json.loads(x)['session_id'] for x in _receipts_with_lineage(c)); print(r, sum('json_array_length' in q for q in asked))
go(); go(); put('n5', ['n5', 'x']); go(); go(); put('n5', ['n5']); go(); go(); c.close(); os.remove(os.path.join(d, 's.db')); os.rmdir(d)
`),['[] 2','[] 0',"['n5'] 1","['n5'] 1",'[] 1','[] 0'])});

test('deleting a chat takes the receipts that end at it, also through a later segment, and reads no others',{skip:!python&&'needs python3'},()=>{
 const code=added('hermes_state_local.py');const q=code.slice(code.indexOf('    ids = json.dumps(sorted(targets))'),code.indexOf('# aqeelos:lineage-fast'));assert.match(q,/POLICY_PREFIX, ids/);
 assert.deepEqual(py(`
import json, sqlite3
POLICY_PREFIX = 'gateway.local_policy.v1:'; seen = []
def _policy_target(raw): seen.append(raw); return json.loads(raw)['entry']['session_id'] if raw[0] == '{' else None
def go(conn, *ids):
    seen.clear(); targets = set(ids)
${q}            if _policy_target(value) in targets]
    print(sorted(k.split(':')[1] for k in gone), len(seen))
c = sqlite3.connect(':memory:'); c.execute('CREATE TABLE state_meta(key TEXT PRIMARY KEY, value TEXT)'); c.execute('CREATE TABLE sessions(id TEXT, chat_id TEXT)')
def chat(i, target, own=None): c.execute('INSERT INTO state_meta VALUES(?,?)', (POLICY_PREFIX + i, json.dumps({'entry': {'session_id': target}}))); c.execute('INSERT INTO sessions VALUES(?,?)', (i, own or i))
for i in range(50): chat('n%d' % i, 'n%d' % i)
chat('first', 'later'); c.execute("INSERT INTO sessions VALUES('later','first')"); c.execute("INSERT INTO sessions VALUES('telegram','555')"); c.execute("INSERT INTO sessions VALUES('bare',NULL)")
c.execute('INSERT INTO state_meta VALUES(?,?)', (POLICY_PREFIX + 'broken', 'no'))
go(c, 'n3'); go(c, 'n1', 'n2'); go(c, 'later'); go(c, 'first'); go(c, 'telegram', 'bare', 'unknown', 'broken')
`),["['n3'] 1","['n1', 'n2'] 2","['first'] 1","[] 1",'[] 1'])});

test('keys by their beginning: the key index answers, and the answer is the same',{skip:!python&&'needs python3'},()=>{
 const sql=/"(SELECT key, value FROM state_meta WHERE key >= \? AND key < \? AND key LIKE \? ESCAPE '\\\\')"/.exec(added('hermes_state.py'));assert.ok(sql,'the question is in the patch');
 assert.deepEqual(py(`
import sqlite3
c = sqlite3.connect(':memory:'); c.execute('CREATE TABLE state_meta(key TEXT PRIMARY KEY, value TEXT)')
c.executemany('INSERT INTO state_meta VALUES(?,1)', [(k,) for k in ('loop:1', 'loop:zz\u00e9', 'loop', 'loops', 'a_b:1', 'aXb:1', 'z')])
q = "${sql[1]}"
for p, e in (('loop:', 'loop:'), ('a_b:', 'a\\\\_b:')):
    print(len(c.execute(q, (p, p + chr(0x10ffff), e + '%')).fetchall()), c.execute('EXPLAIN QUERY PLAN ' + q, (p, p, e)).fetchone()[-1].split()[0])
`),['2 SEARCH','1 SEARCH'])});

test('newer engines do this themselves: their copies are empty and say why',()=>{for(const v of ['v0.23.3','v0.23.6']){const c=read(v+'/'+N);assert.doesNotMatch(c,/^diff --git|^@@/m);assert.match(c,/_cached_local_lineage_index/)}});
