// Tests for live context each message and the traceback guard (app/agent-live.mjs, engine/aqeelos-live). Run: node --test scripts/agent-live.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createAgentLive,senderRole,errorSig} from '../app/agent-live.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));const ENGINE=path.join(here,'..','engine','aqeelos-live');
const POLICY={owner:{name:'Abel',telegram:['1000000001'],whatsapp:['6281200000001']},teams:[{name:'Cove',agents:['cove-support'],members:[{name:'Ari',telegram:['1000000002'],full_authority:['cove-support']}]}]};
const TB='Traceback (most recent call last):\n  File "/home/claude/workspaces/cove-support/test_chat_watchdog.py", line 10, in <module>\n    r=json.loads(x)\n  File "/usr/lib/python3.12/json/__init__.py", line 346, in loads\n    return d(s)\njson.decoder.JSONDecodeError: Expecting value: line 1 column 1 (char 0)';

async function make(){const H=await mkdtemp(path.join(tmpdir(),'al-'));await mkdir(path.join(H,'profiles','cove-support'),{recursive:true});await mkdir(path.join(H,'profiles','default--whatsapp-2'),{recursive:true});
 for(const a of ['','profiles/cove-support','profiles/default--whatsapp-2'])await writeFile(path.join(H,a,'config.yaml'),'x: 1\n');await mkdir(path.join(H,'profiles','.deleted'),{recursive:true});
 const cfg={},sets=[];let capsText=['Checked by aqeelOS from your real settings at 2026-11-07 00:00 UTC.','- Tools: lockbox, my_health'];let t=1e12;
 const L=createAgentLive({HERMES_HOME:H,DATA:path.join(H,'data'),chatInfo:async(a,pf,id)=>id==='-100gone'?{title:'',gone:true}:{title:'Continue - Support Agent'},topicName:async(a,c,t)=>t==='89'?'Questions (topic 89)':null,listAgents:async()=>['default','cove-support'],readConfig:async a=>cfg[a]||{},setKey:async(a,k,v)=>{sets.push([a,k,v]);cfg[a]={plugins:{...cfg[a]?.plugins,enabled:v}}},
  pick:(c,k)=>k.split('.').reduce((o,x)=>o?.[x],c),capabilities:async()=>capsText,policy:async()=>POLICY,engineDir:ENGINE,log:()=>{},now:()=>t});
 return {L,H,cfg,sets,setCaps:c=>{capsText=c},tick:ms=>{t+=ms}}}

test('the sender is checked against the team policy, never by display name',()=>{
 assert.equal(senderRole(POLICY,'telegram','1000000001').role,'owner');
 assert.equal(senderRole(POLICY,'whatsapp','6281200000001@s.whatsapp.net').role,'owner');
 assert.deepEqual(senderRole(POLICY,'telegram','1000000002'),{role:'member',name:'Ari',team:'Cove',full:['cove-support']});
 assert.equal(senderRole(POLICY,'telegram','999'),null);assert.equal(senderRole(POLICY,'slack','1000000001'),null);assert.equal(senderRole(POLICY,'telegram',''),null)});

test('a chat gets the capability list on its first turn and again only when it changed; customers and schedules never',async()=>{const {L,setCaps,tick}=await make();
 let r=await L.context('cove-support',{platform:'telegram',sender:'1000000001',first:true});
 assert.match(r.text,/from Abel, the owner, verified/);assert.match(r.text,/What you can do right now[\s\S]*lockbox/);
 const again=await L.context('cove-support',{platform:'telegram',sender:'1000000001',seen:r.hash});assert.doesNotMatch(again.text,/What you can do/);
 setCaps(['Checked by aqeelOS at later.','- Tools: lockbox, my_health, new_tool']);tick(61e3);
 const changed=await L.context('cove-support',{platform:'telegram',sender:'1000000001',seen:r.hash});assert.match(changed.text,/new_tool/);assert.notEqual(changed.hash,r.hash);
 const stranger=await L.context('cove-support',{platform:'telegram',sender:'42',seen:changed.hash});assert.match(stranger.text,/not verified as the owner/);
 const member=await L.context('cove-support',{platform:'telegram',sender:'1000000002',seen:changed.hash});assert.match(member.text,/Ari \(team Cove\)[\s\S]*changes to your own work/);
 assert.equal((await L.context('cove-support',{platform:'whatsapp',sender:'628111',first:true})).text,'');
 assert.equal((await L.context('cove-support',{platform:'cron',first:true})).text,'');
 for(const pf of ['cli','tool','oneshot'])assert.doesNotMatch((await L.context('cove-support',{platform:pf,sender:'uid:1001',first:true})).text,/Sender check/)});

test('a held script error is kept once per kind, told to the agent once, and listed in its health',async()=>{const {L,tick}=await make();
 await L.hold('cove-support',{error:TB,platform:'cron'});const r2=await L.hold('cove-support',{error:TB.replace('line 10','line 11'),platform:'cron'});assert.equal(r2.count,2);
 assert.equal(errorSig(TB),errorSig(TB.replace('line 10','line 12')));assert.notEqual(errorSig(TB),errorSig(TB.replace('JSONDecodeError','KeyError')));
 const c=await L.context('cove-support',{platform:'telegram',sender:'1000000001',first:true});assert.match(c.text,/held a script error[\s\S]*JSONDecodeError[\s\S]*2×, from cron/);
 assert.doesNotMatch((await L.context('cove-support',{platform:'telegram',sender:'1000000001',seen:c.hash})).text,/held a script error/);
 assert.match((await L.healthLines('cove-support')).join(),/2× from cron: json.decoder.JSONDecodeError/);
 // a copy's errors belong to its agent; customers never see them
 await L.hold('cove-support--wa2',{error:TB.replace('JSONDecodeError','KeyError'),platform:'whatsapp'});assert.equal((await L.heldFor('cove-support')).length,2);
 assert.equal((await L.context('cove-support',{platform:'whatsapp',sender:'628111'})).text,'');
 tick(7*3600e3);await L.hold('cove-support',{error:TB,platform:'cron'});assert.match((await L.context('cove-support',{platform:'telegram',sender:'1000000001',seen:c.hash})).text,/JSONDecodeError/)});

test('the plugin goes into every home (copies too) and is switched on once; a switched-off plugin stays off',async()=>{const {L,H,cfg,sets}=await make();cfg['default--whatsapp-2']={plugins:{disabled:['aqeelos-live']}};
 const c=await L.install();assert.deepEqual(c.sort(),['cove-support','default','default--whatsapp-2']);
 assert.equal(await readFile(path.join(H,'profiles','cove-support','plugins','aqeelos-live','__init__.py'),'utf8'),await readFile(path.join(ENGINE,'__init__.py'),'utf8'));
 assert.deepEqual(sets.map(s=>s[0]).sort(),['cove-support','default','default--whatsapp-2']);assert.deepEqual(await L.install(),[]);
 assert.ok((await readFile(path.join(H,'profiles','cove-support','plugins','aqeelos-group-context','plugin.yaml'),'utf8')).includes('aqeelos-group-context'));
 assert.deepEqual(cfg['default--whatsapp-2'].plugins.enabled,['aqeelos-group-context','aqeelos-memory','aqeelos-tabs'],'each plugin has its own off switch');assert.deepEqual([...cfg['cove-support'].plugins.enabled].sort(),['aqeelos-group-context','aqeelos-live','aqeelos-memory','aqeelos-tabs']);
 assert.equal((await L.homes()).includes('.deleted'),false);assert.ok(await L.keyOk(await L.key()));assert.equal(await L.keyOk('nope'),false)});

test('the engine guard holds tracebacks back: a note in team chats, silence for schedules, own words kept',()=>{
 const run=(text,platform)=>JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,importlib.util as u
s=u.spec_from_file_location("g",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)
print(json.dumps(m.guard_reply(sys.argv[2],sys.argv[3])))`,path.join(ENGINE,'__init__.py'),text,platform],{encoding:'utf8'}));
 assert.match(run(TB,'telegram')[0],/held back from this chat/);assert.equal(run(TB,'cron')[0],'[SILENT]');
 const mixed=run('Here is the summary.\n\n```\n'+TB+'\n```\nI will retry.','slack');assert.match(mixed[0],/^Here is the summary\.\n\nI will retry\./);assert.match(mixed[1],/JSONDecodeError/);
 assert.doesNotMatch(run(TB,'whatsapp')[0],/script|health/);
 assert.match(run('Error: boom\n    at a (/x.js:1:2)\n    at b (/y.js:3:4)\n    at c (node:z:5:6)','telegram')[1],/at c/);
 assert.deepEqual(run('Normal reply. File "x", line 3 once.','telegram'),[null,''])});

test('the plugin starts long quiet direct chats fresh and stops a repeated call after 3',()=>{
 const py=code=>JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,importlib.util as u
s=u.spec_from_file_location("g",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)
${code}`,path.join(ENGINE,'__init__.py')],{encoding:'utf8'}));
 assert.deepEqual(py('print(json.dumps([m.should_roll("dm","telegram",7,200000,1),m.should_roll("dm","telegram",7,1000,4),m.should_roll("dm","telegram",2,900000,9),m.should_roll("group","telegram",9,900000,9),m.should_roll("dm","webhook",9,900000,9),m.should_roll("dm","telegram",7,1000,1)]))'),[true,true,false,false,false,false]);
 assert.deepEqual(py('c={};print(json.dumps([bool(m.repeat_block(c,"t:{}")) for _ in range(5)]+[bool(m.repeat_block(c,"t:{\\"x\\":1}"))]))'),[false,false,false,true,true,false])});

// 2 Dec 2026 (Elkiya): the owner's Finances topic ran as one chat for a month; a group he lists starts fresh like a direct chat, others never do
test('a listed group starts fresh after a quiet gap like a direct chat; an unlisted group and a customer line never do',()=>{
 const py=code=>JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,importlib.util as u
s=u.spec_from_file_location("g",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)
${code}`,path.join(ENGINE,'__init__.py')],{encoding:'utf8'}));
 assert.deepEqual(py('print(json.dumps([m.should_roll("group","telegram",7,200000,1,True),m.should_roll("group","telegram",7,1000,4,True),m.should_roll("group","telegram",2,900000,9,True),m.should_roll("group","telegram",9,900000,9,False),m.should_roll("group","webhook",9,900000,9,True)]))'),[true,true,false,false,false]);
 assert.deepEqual(py('print(json.dumps([sorted(m.roll_groups({"groups":["-1001",-1002," ",""]})),sorted(m.roll_groups({})),sorted(m.roll_groups({"groups":"-1001"})),sorted(m.roll_groups(None))]))'),[['-1001','-1002'],[],[],[]])});

test('a group chat is named as it is now, with its topic role; a group the bot left is said so',async()=>{const {L}=await make();
 const c=await L.context('cove-support',{platform:'telegram',sender:'1000000001',chat:{chat_id:'-1001',thread_id:'89',chat_type:'group',chat_name:'Longevity - Support Agents / topic 89'}});
 assert.match(c.text,/This chat now: "Continue - Support Agent", topic Questions \(topic 89\) \(earlier messages may call it "Longevity - Support Agents": that is its old name\)/);
 assert.match((await L.context('cove-support',{platform:'telegram',sender:'1000000001',chat:{chat_id:'-100gone',chat_type:'supergroup'}})).text,/no longer a member/);
 assert.doesNotMatch((await L.context('cove-support',{platform:'telegram',sender:'1000000001',chat:{chat_id:'1000000001',chat_type:'dm'}})).text,/This chat now/)});

test('an empty team list raises one Needs-you item per platform, again only after 6 hours; a filled list never (19 Nov 2026)',async()=>{
 const told=[];let pol={teams:[],fixer:{on:true}},t=1e12;
 const mk=()=>createAgentLive({HERMES_HOME:tmpdir(),DATA:tmpdir(),listAgents:async()=>[],readConfig:async()=>({}),setKey:async()=>{},pick:()=>undefined,capabilities:async()=>[],policy:async()=>pol,engineDir:ENGINE,log:()=>{},now:()=>t,teamEmpty:async pf=>{told.push(pf)}});
 const L=mk();
 await L.context('cove-support',{platform:'slack',sender:'U00000000A1'});await L.context('cove-support',{platform:'slack',sender:'U00000000A1'});
 await new Promise(r=>setTimeout(r,10));assert.deepEqual(told,['slack']);
 t+=7*3600e3;await L.context('cove-support',{platform:'slack',sender:'U00000000A1'});await new Promise(r=>setTimeout(r,10));assert.deepEqual(told,['slack','slack']);
 pol={owner:{name:'Aqeel',slack:['U00000000B2']},teams:[]};t+=7*3600e3;await mk().context('cove-support',{platform:'slack',sender:'U00000000A1'});await new Promise(r=>setTimeout(r,10));
 assert.equal(told.length,2,'an owner on the list is enough')});

// 20 Nov 2026: long tool outputs stayed in the run and were read again on every AI call (13 outputs = 196k of one run's 356k)
test('tool output diet: a long reading-tool result keeps its start and end and says where the whole of it is; short ones and instructions are left alone',()=>{
 const py=code=>JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,importlib.util as u
s=u.spec_from_file_location("g",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)
${code}`,path.join(ENGINE,'__init__.py')],{encoding:'utf8'}));
 const r=py(`long="A"*7000+"MIDDLE"+"Z"*7000
c=m.cap_text(long,8000,"/w/x/.aqeelos/tool-output/1.txt")
print(json.dumps([m.cap_text("short",8000,"f"),len(c)<9000,c.startswith("A"*5000),c.endswith("Z"*1600),"MIDDLE" in c,"/w/x/.aqeelos/tool-output/1.txt" in c,"grep -n" in c,m.cap_text(long,0,"f"),
 "skill_view" in m.CAP_TOOLS,"memory" in m.CAP_TOOLS,"terminal" in m.CAP_TOOLS,"read_file" in m.CAP_TOOLS]))`);
 assert.deepEqual(r,[null,true,true,true,false,true,true,null,false,false,true,true])});

// 20 Nov 2026: usage on every provider, and what each request was made of
test('usage ledger: the parts of a request, real usage kept, an estimate when the provider reports none',()=>{
 const py=code=>JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,importlib.util as u
s=u.spec_from_file_location("g",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)
${code}`,path.join(ENGINE,'__init__.py')],{encoding:'utf8'}));
 const r=py(`msgs=[{"role":"user","content":"a"*400},{"role":"assistant","content":"b"*200,"tool_calls":[]},{"role":"tool","content":"c"*800},{"role":"user","content":"d"*100}]
an=m.anatomy("s"*1000,msgs,{"tools":[{"name":"x","description":"y"*300}]})
real=m.ledger_line(agent="a",session_id="s1",platform="cron",task_id="t",model="claude",provider="p",usage={"input_tokens":100,"cache_read_tokens":900,"output_tokens":50},assistant_chars=0,tool_calls=0,duration=1.5,pre={"an":an,"approx":0,"n":3},acct="")
est=m.ledger_line(agent="a",session_id="s1",platform="cron",task_id="t",model="gemini",provider="antigravity-subscription",usage=None,assistant_chars=400,tool_calls=1,duration=2,pre={"an":an,"approx":700,"n":3},acct="g000001")
print(json.dumps([an,real,est]))`);
 const [an,real,est]=r;
 assert.equal(an.sys,1000);assert.ok(an.tools>300);assert.equal(an.toolres,800);assert.equal(an.last,100);assert.ok(an.hist>=600);
 assert.deepEqual([real.in,real.cr,real.out,real.est,real.ms],[100,900,50,false,1500]);assert.ok(Math.abs(Object.values(real.an).reduce((a,b)=>a+b,0)-1000)<=5,'the parts add up to what was read');
 assert.deepEqual([est.in,est.out,est.est,est.acct],[700,140,true,'g000001'])});

// usage audit 3 Dec 2026: a fully cached call (input_tokens 0) took prompt_tokens, which already holds the cache, so the cache counted twice
test('usage ledger: input is the uncached part only, also on a fully cached call',()=>{
 const r=JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,importlib.util as u
s=u.spec_from_file_location("g",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)
L=lambda us:m.ledger_line(agent="a",session_id="s",platform="cron",task_id="t",model="claude-opus-5-5",provider="p",usage=us,assistant_chars=0,tool_calls=0,duration=1,pre=None,acct="")
a=L({"input_tokens":0,"prompt_tokens":5100,"cache_read_tokens":5000,"cache_write_tokens":100,"output_tokens":20})
b=L({"prompt_tokens":5300,"cache_read_tokens":5000,"cache_write_tokens":100,"output_tokens":20})
print(json.dumps([[a["in"],a["cr"],a["cw"],a["out"],a["est"]],[b["in"],b["cr"],b["cw"]]]))`,path.join(ENGINE,'__init__.py')],{encoding:'utf8'}));
 assert.deepEqual(r,[[0,5000,100,20,false],[200,5000,100]])});

test('a turn with too many refused calls stops using tools and answers (21 Nov 2026, Threads looped 75 min)',()=>{
 const py=code=>JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,importlib.util as u
s=u.spec_from_file_location("g",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)
${code}`,path.join(ENGINE,'__init__.py')],{encoding:'utf8'}));
 const r=py(`ref='{"error": "tool_call to \\'x\\' is missing required argument(s): action. The tool was NOT invoked."}'
out=[m.is_refusal(ref),m.is_refusal('{"output":"ok"}'),m.is_refusal({"error":"[aqeelOS loop guard] stop"})]
for i in range(6): m._post_tool(tool_name="tool_call",result=ref,session_id="s",turn_id="t")
b=m._pre_tool(tool_name="terminal",args={"command":"ls"},session_id="s",turn_id="t")
o=m._pre_tool(tool_name="terminal",args={"command":"ls"},session_id="s",turn_id="t2")
print(json.dumps(out+[bool(b and "turn stop" in b["message"]),o is None,m.turn_stop(5) is None]))`);
 assert.deepEqual(r,[true,false,true,true,true,true])});
test('gateway loop watch: waiting threads are skipped, busy stacks counted, and the 5-minute line says how late the loop answered (2 Dec 2026, Kirimdev "Gateway did not answer")',()=>{
 const py=code=>JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,importlib.util as u,types
s=u.spec_from_file_location("g",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)
F=lambda f,n,l,b=None: types.SimpleNamespace(f_code=types.SimpleNamespace(co_filename="/x/"+f,co_name=n),f_lineno=l,f_back=b)
${code}`,path.join(ENGINE,'__init__.py')],{encoding:'utf8'}));
 const r=py(`busy=F("json/encoder.py","iterencode",200,F("gateway/run.py","_send_status",88))
idle=F("selectors.py","select",468,F("asyncio/base_events.py","_run_once",1900))
counts={}
n=[m.loop_sample({1:busy,2:idle},{1:"MainThread",2:"Thread-12"},counts) for _ in range(3)]
s=m.loop_summary([0.001]*18+[2.5,3.0],counts,3,sum(n),1000.0,waiting=4.0)
print(json.dumps([n,list(counts.items()),s["heartbeat"],s["busyThreadsAvg"],s["top"][0][1]]))`);
 assert.deepEqual(r[0],[1,1,1]);
 assert.deepEqual(r[1],[['MainThread | encoder.py:iterencode:200 < run.py:_send_status',3]]);
 assert.deepEqual(r[2],{n:20,p50Ms:1,p95Ms:3000,maxMs:4000,stalls:3});
 assert.equal(r[3],1);assert.equal(r[4],3)});

// 8 Dec 2026: every profile home loads its own copy of the plugin, so the gateway ran 3 watchers sampling every 0.2s (~12% of its CPU)
test('gateway loop watch: two copies of the plugin in one process start one watcher and share the loops',()=>{
 const r=JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,threading,importlib.util as u
def load(n):
  s=u.spec_from_file_location(n,sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m);return m
a,b=load("g1"),load("g2")
runs=[]
a._watch_run=lambda: runs.append("a");b._watch_run=lambda: runs.append("b")
a.watch_start();b.watch_start()
[t.join(1) for t in threading.enumerate() if t.name=="aqeelos-loop-watch"]
print(json.dumps([runs,a._loops is b._loops,a.LOOP_SAMPLE>=1.0]))`,path.join(ENGINE,'__init__.py')],{encoding:'utf8'}));
 assert.deepEqual(r,[['a'],true,true])});

// 1 Dec 2026: refusing alone did not end the turn when Gemini kept calling tools for over an hour (277+ API calls).
// After ABORT_AFTER (10) more refused calls past REFUSE_MAX (6), the plugin aborts the turn with a short plain message.
test('a turn that keeps calling tools past turn_stop aborts itself, interrupts on unpatched engines, and tells the person to ask again',()=>{
 const py=code=>JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,types,importlib.util as u
s=u.spec_from_file_location("g",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)
${code}`,path.join(ENGINE,'__init__.py')],{encoding:'utf8'}));
 const r=py(`m._report=lambda *a,**k:None
ref='{"error": "[aqeelOS turn stop] refused"}'
before=m.turn_abort(m.ABORT_MAX-1)
at=m.turn_abort(m.ABORT_MAX)
for i in range(m.ABORT_MAX-1): m._post_tool(tool_name="terminal",result=ref,session_id="s1",turn_id="t1")
still_stop=m._pre_tool(tool_name="terminal",args={"command":"ls"},session_id="s1",turn_id="t1")
# unpatched engine fallback: _dispatch captured gateway._running_agents, so crossing ABORT_MAX interrupts the agent once
stopped=[]
class FakeAgent:
    session_id="s1"
    def hard_interrupt(self,msg): stopped.append(msg)
class FakeGW:
    _running_agents={"agent:main:telegram:group:-1001234567890:1": FakeAgent()}
    def _session_key_for_source(self,src): return "agent:main:telegram:group:-1001234567890:1"
m._dispatch(event=types.SimpleNamespace(source=types.SimpleNamespace(platform=types.SimpleNamespace(value="telegram"),chat_id="-1001234567890",chat_type="group")),gateway=FakeGW())
m._post_tool(tool_name="terminal",result=ref,session_id="s1",turn_id="t1")
popped1=m.pop_turn_abort("s1","t1")
popped2=m.pop_turn_abort("s1","t1")
b=m._pre_tool(tool_name="terminal",args={"command":"ls"},session_id="s1",turn_id="t1")
other=m._pre_tool(tool_name="terminal",args={"command":"ls"},session_id="s1",turn_id="t2")
# when the engine patch is active (_AQ_PLUGIN_TURN_HALT=True), the plugin does not double-interrupt via gateway
stopped2=[]
class FakeAgent2:
    session_id="s2"
    def hard_interrupt(self,msg): stopped2.append(msg)
FakeGW._running_agents["agent:main:telegram:dm:1000000001"]=FakeAgent2()
sys.modules["agent.tool_executor"]=types.SimpleNamespace(_AQ_PLUGIN_TURN_HALT=True)
for i in range(m.ABORT_MAX): m._post_tool(tool_name="terminal",result=ref,session_id="s2",turn_id="t9")
print(json.dumps([
    before is None,
    bool(at and "ask me again" in at.lower()),
    bool(still_stop and still_stop["message"].startswith("[aqeelOS turn stop]")),
    stopped==["Stop requested"],
    bool(popped1 and "ask me again" in popped1.lower()),
    popped2 is None,
    bool(b and b["message"].startswith(m.ABORT_PREFIX) and "ask me again" in b["message"].lower()),
    other is None,
    stopped2==[],
    bool(m.pop_turn_abort("s2","t9")),
]))`);
 assert.deepEqual(r,[true,true,true,true,true,true,true,true,true,true])});
test('gateway loop watch: a thread blocked in a C call (its Python caller innermost) counts only when it used CPU; the line says which threads used it (3 Dec 2026)',()=>{
 const py=code=>JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,importlib.util as u,types
s=u.spec_from_file_location("g",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)
F=lambda f,n,l,b=None: types.SimpleNamespace(f_code=types.SimpleNamespace(co_filename="/x/"+f,co_name=n),f_lineno=l,f_back=b)
${code}`,path.join(ENGINE,'__init__.py')],{encoding:'utf8'}));
 const r=py(`pump=F("mcp_tool_config.py","_pump",84)
work=F("json/encoder.py","iterencode",200)
c1,c2={},{}
a=m.loop_sample({1:pump,2:work},{1:"mcp-stderr",2:"MainThread"},c1,active={2})
b=m.loop_sample({1:pump,2:work},{1:"mcp-stderr",2:"MainThread"},c2)
s=m.loop_summary([0.001],c1,1,a,1000.0,cpu={"MainThread":250,"mcp-stderr":0})
print(json.dumps([a,list(c1),b,s["cpuSec"][0],"cpuSec" in m.loop_summary([],{},0,0,1.0)]))`);
 assert.deepEqual(r,[1,['MainThread | encoder.py:iterencode:200'],2,['MainThread',2.5],false])});
test('gateway loop watch: an idle thread\'s stack is never walked, and the watch looks once a second, not 5 times (5 Dec 2026, the watch was the gateway\'s biggest Python user at peak)',()=>{
 const py=code=>JSON.parse(execFileSync('python3',['-I','-c',`import sys,json,importlib.util as u,types
s=u.spec_from_file_location("g",sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)
F=lambda f,n,l,b=None: types.SimpleNamespace(f_code=types.SimpleNamespace(co_filename="/x/"+f,co_name=n),f_lineno=l,f_back=b)
${code}`,path.join(ENGINE,'__init__.py')],{encoding:'utf8'}));
 const r=py(`walked=[]
class Idle:
    @property
    def f_code(self): walked.append(1); return types.SimpleNamespace(co_filename="/x/run.py",co_name="work")
    f_lineno=1
    f_back=None
work=F("json/encoder.py","iterencode",200)
c={}
frames={i:Idle() for i in range(1,151)}
frames[200]=work
n=m.loop_sample(frames,{200:"MainThread"},c,active={200})
print(json.dumps([n,list(c),len(walked),m.LOOP_SAMPLE>=1.0]))`);
 assert.deepEqual(r,[1,['MainThread | encoder.py:iterencode:200'],0,true])});
test('a reload has a short grace period and persistent failures name the remedy',async()=>{
 const {L,H,cfg,tick}=await make();cfg.default={};
 const started=performance.now();await L.install();console.log('Three temporary homes installed in',Math.ceil(performance.now()-started),'ms');
 assert.equal(await L.originIssue('default'),'updating');tick(60001);
 assert.match(await L.originIssue('default'),/reload/);
 cfg.default.plugins.disabled=['aqeelos-live'];assert.match(await L.originIssue('default'),/plugin is off/);
 cfg.default.model={openai_runtime:'codex_app_server'};assert.match(await L.originIssue('default'),/Auto/);
 cfg.default={};await (await import('node:fs/promises')).unlink(path.join(H,'secrets','agent-live.key'));
 assert.match(await L.originIssue('default'),/key is missing/)
});
test('a channel sender needs one explicit aqeelOS account in the saved team settings',async()=>{
 const {cleanPerson}=await import('../app/team-settings.mjs');
 const member=cleanPerson({name:'Same',telegram:['123456'],app:['person-a']}),policy={teams:[{name:'Demo',members:[member]}]};
 assert.equal(senderRole(policy,'telegram','123456').userId,'person-a');
 policy.teams[0].members.push({...member,app:['person-b']});
 assert.equal(senderRole(policy,'telegram','123456').userId,undefined);
 policy.teams[0].members=[{...member,app:[]}];assert.equal(senderRole(policy,'telegram','123456').userId,undefined)
});
