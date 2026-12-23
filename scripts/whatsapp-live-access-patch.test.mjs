// An allowed WhatsApp group stayed blocked through three engine restarts (22-23 Dec 2026): the engine and WhatsApp's own process
// each read the list once, at their start. engine/patches/2026-12-23-whatsapp-live-access.patch makes it live. This runs the
// patch's own code: the bridge's reader, and the adapter's look at .env (needs python3).
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';import {execFileSync} from 'node:child_process';import {tmpdir} from 'node:os';import path from 'node:path';import {pathToFileURL} from 'node:url';
const NAME='2026-12-23-whatsapp-live-access.patch',read=v=>readFileSync(new URL('../engine/patches/'+v+NAME,import.meta.url),'utf8').replace(/\r\n/g,'\n'),patch=read('');
const added=(file,patch=read(''))=>{const i=patch.indexOf('diff --git a/'+file+' ');assert.ok(i>=0,file+' is in the patch');const j=patch.indexOf('\ndiff --git ',i+1);
 return patch.slice(i,j<0?undefined:j).split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n')};
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();
const dir=mkdtempSync(path.join(tmpdir(),'wa-live-'));

test('the bridge: a changed file is used at once, a broken or missing one changes nothing',async()=>{
 writeFileSync(path.join(dir,'allowlist.mjs'),"export const parseAllowedUsers=s=>new Set(String(s||'').split(',').filter(Boolean));\n");
 writeFileSync(path.join(dir,'live.mjs'),added('scripts/whatsapp-bridge/live_access.js').replace("'./allowlist.js'","'./allowlist.mjs'"));
 const {liveAccess}=await import(pathToFileURL(path.join(dir,'live.mjs')).href),f=path.join(dir,'access.json'),read=liveAccess(f,{users:new Set(['1']),groups:new Set(['g1'])});
 assert.deepEqual([...read().groups],['g1'],'no file yet: the lists it started with');
 writeFileSync(f,JSON.stringify({allowedUsers:['1'],groupAllowedUsers:['g1','g2']}));assert.deepEqual([...read().groups],['g1','g2']);
 writeFileSync(f,'{"allowedUsers":[');assert.deepEqual([...read().groups],['g1','g2']);
 writeFileSync(f,JSON.stringify({allowedUsers:[],groupAllowedUsers:[]}));assert.equal(read().groups.size+read().users.size,0,'taken off')});

test('the bridge asks for the lists before it looks at a message, and answers what it would do',()=>{
 const b=added('scripts/whatsapp-bridge/bridge.js');assert.match(b,/liveAccess\(process\.env\.WHATSAPP_ACCESS_FILE \|\| ''/);
 assert.match(patch,/ {4}if \(type !== 'notify' && type !== 'append'\) return;\n\+ {4}refreshAccess\(\);/);
 assert.match(b,/app\.get\('\/allowed\/:id'[\s\S]*refreshAccess\(\);[\s\S]*matchesInboundWhatsAppGroup\(/)});

test('the copies for newer engines carry the same code',()=>{
 for(const v of ['v0.23.3/','v0.23.6/'])for(const f of ['plugins/platforms/whatsapp/adapter.py','scripts/whatsapp-bridge/bridge.js','scripts/whatsapp-bridge/live_access.js'])assert.equal(added(f,read(v)),added(f),v+f)});

test('the adapter: every pass of the poll loop looks, and a bridge it starts or adopts gets the lists',()=>{
 assert.match(patch,/while self\._running:\n\+ {12}self\._check_access\(\)/);
 assert.match(patch,/\n\+ {8}self\._write_access\(\)[^\n]*\n {9}self\._poll_task = /);assert.match(added('plugins/platforms/whatsapp/adapter.py'),/bridge_env\["WHATSAPP_ACCESS_FILE"\] = self\._write_access\(\)/)});

test('the adapter: a list in .env is in use after two looks, for the main agent and for another one',{skip:!python&&'needs python3'},()=>{
 const a=added('plugins/platforms/whatsapp/adapter.py'),code=a.slice(a.indexOf('    _ACCESS_ENV = '),a.indexOf('            self._check_access()'));
 const py=`import json, logging, os, pathlib, sys, time, types
logger = logging.getLogger("t")
T = [1000.0]
time.monotonic = lambda: T[0]
home = pathlib.Path(sys.argv[1])
scope = {}
def load(p):
    try: return dict(l.split("=", 1) for l in p.read_text().splitlines() if "=" in l)
    except OSError: return {}
def refresh(h): scope.clear(); scope.update(load(h / ".env"))
sys.modules["agent"] = types.ModuleType("agent")
m = sys.modules["agent.secret_scope"] = types.ModuleType("agent.secret_scope"); m.load_env_file, m.refresh_installed_secret_scope = load, refresh
u = sys.modules["utils"] = types.ModuleType("utils"); u.atomic_json_write = lambda p, d, mode=None: p.write_text(json.dumps(d))
def _wenv(k, d=""): return (scope if A.second else os.environ).get(k, d)
class A:
    second = False
${code}
    name, _dm_allowlist_source = "Whatsapp", "WHATSAPP_ALLOWED_USERS"
    def __init__(self):
        self.config = types.SimpleNamespace(extra={}); self._profile_home = home; self._session_path = home / "session"
        self._runtime_status_platform_key = "x:whatsapp" if self.second else ""
        self._allow_from, self._group_allow_from = {"1"}, {"g1"}
    def _coerce_allow_list(self, raw): return {x for x in (raw or "").split(",") if x}
    def _select_dm_allowlist(self, extra, keys, read): return read(keys[0])
    def _select_allowlist(self, extra, ck, keys, read): return next(((k, read(k)) for k in keys if read(k)), (None, None))
    def look(self, n=1):
        for _ in range(n): T[0] += self._ACCESS_EVERY_S; self._check_access()
def env(groups): (home / ".env").write_text("X=1\\nWHATSAPP_ALLOWED_USERS=1\\n" + (f"WHATSAPP_GROUP_ALLOWED_USERS={groups}\\n" if groups else ""))
def handed(): return json.loads((home / "access.json").read_text())["groupAllowedUsers"]
for A.second in (False, True):
    os.environ.pop("WHATSAPP_GROUP_ALLOWED_USERS", None); env("g1"); a = A(); a.look(2)
    env("g1,g2"); a.look(); assert a._group_allow_from == {"g1"}, "one look is not enough"
    a.look(); assert a._group_allow_from == {"g1", "g2"} and handed() == ["g1", "g2"]
    assert ("WHATSAPP_GROUP_ALLOWED_USERS" in os.environ) == (not A.second), "another agent's list never goes into the main process"
    (home / ".env").unlink(); a.look(3); assert a._group_allow_from == {"g1", "g2"}, "a missing file changes nothing"
    env(""); a.look(2); assert a._group_allow_from == set() and handed() == [], "taken off the list"
`;
 const f=path.join(dir,'t.py');writeFileSync(f,py);const h=mkdtempSync(path.join(tmpdir(),'wa-home-'));
 execFileSync(PY,[f,h],{stdio:'pipe',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot||''}})});
