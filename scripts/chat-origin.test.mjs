import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBrowserAsks,ownCard} from '../app/browser-ask.mjs';
import {createToolOrigin,chatSession} from '../app/tool-origin.mjs';
import {createHmac,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createMcpSecretsRoutes} from '../app/mcp-secrets-routes.mjs';
import {createChatExtras} from '../app/chat-extras.mjs';
test('only the originating person and session can see or answer a card',async()=>{
 const people=['one','two','admin'].map(id=>({id})),LIVE=new Map(),cards=createBrowserAsks(),secretAsks=new Map();
 const users={isAdmin:u=>u.id==='admin',agentOwner:()=> 'one',byId:id=>people.find(u=>u.id===id),people:()=>people,ownerOf:id=>id==='second'?'two':'one',
  mayUse:u=>!!u&&!u.disabled,mayRead:()=>true,gate:()=>null};
 const services={users,LIVE,browserAsks:cards.asks,browserCardSeen:cards.seen,secretAsks,localBrowser:{connected:()=>true,unlink(){}},
  send:(r,status,data)=>Object.assign(r,{status,data}),readBody:async req=>JSON.stringify(req.body)};
 const secrets=createMcpSecretsRoutes(services),chat=createChatExtras(services);
 const call=async(user,route,body)=>{const url=new URL('https://example.invalid/ui/'+route),out={};
  await (route.startsWith('chat')?chat:secrets)({body,method:body?'POST':'GET'},out,url.pathname,url,users.byId(user));return out};
 const pending=(u,s)=>call(u,'secrets/pending?agent=shared&session='+s);
 for(const session of ['first','second','third'])LIVE.set('shared|'+session,{user:users.ownerOf(session),chunks:[]});
 assert.equal(chatSession(users,LIVE,'shared','unknown'),undefined);
 const origin=chatSession(users,LIVE,'shared','first');await pending('two','second');
 assert.match((await cards.ask('shared--first',{},origin)).text,/not looking/);
 await pending('one','first');const answer=cards.ask('shared--first',{task:'private'},origin);
 const [browser]=cards.asks.values();secretAsks.set('key',{...origin,id:'key',base:'shared',label:'private',resolve(){}});
 assert.equal((await pending('one','first')).data.items.length,2);
 for(const [u,s] of [['two','second'],['admin','first'],['one','third']]){
  assert.deepEqual((await pending(u,s)).data.items,[]);
  for(const route of ['secrets/key','browser-choice/'+browser.id])assert.equal((await call(u,route,{session:s,cancel:true,where:'server'})).status,403)}
 assert.equal((await call('two','chat/now')).data.chats[0].state,'run');
 assert.deepEqual((await call('one','chat/now')).data.chats.map(c=>c.state),['you','run']);
 assert.equal((await call('one','browser-choice/'+browser.id,{session:'first',where:'server'})).status,200);
 assert.match((await answer).text,/screen/);
 LIVE.get('shared|first').done=true;assert.deepEqual((await pending('one','first')).data.items,[]);
 assert.equal((await call('one','secrets/key',{session:'first',cancel:true})).status,403);
 LIVE.clear();assert.equal(chatSession(users,LIVE,'shared','first'),undefined);
});
const key=randomBytes(24).toString('hex');
function signed(name,sid,args={},platform='api_server',sender='',time=Date.now()){
 const source=['shared',name,sid,randomBytes(16).toString('hex'),time,platform,sender];
 const body=JSON.stringify([source,args]);
 return {name,arguments:{...args,_aq_origin:[body,createHmac('sha256',key).update(body).digest('hex')]}}}
function setup(home=()=>{throw Error('no database')}){
 const people=['one','two'].map(id=>({id})),LIVE=new Map(),calls=[];
 const users={agentOwner:()=> 'one',byId:id=>people.find(u=>u.id===id),people:()=>people,ownerOf:sid=>sid==='other'?'two':'one',sessionOwner:s=>s==='known'?'two':null,mayUse:u=>!!u&&!u.disabled,sharedWithOthers:()=>true};
 for(const sid of ['first','second','other'])LIVE.set('shared|'+sid,{user:users.ownerOf(sid)});
 const ask=async(agent,a,origin)=>{calls.push(origin);return {text:origin.session}};
 const code={browse:async ids=>{calls.push(ids);return {text:ids[0]}}};
 const agentLive={key:async()=>key,originIssue:async()=>"updating",who:async(p,s)=>s==='known'?{userId:'two'}:null};
 const invoke=createToolOrigin({home,users,agentLive,LIVE,code,askBrowser:ask,askSecret:ask});
 return {calls,people,users,LIVE,call:p=>invoke('shared',p)}}
test('same words and reversed browser, choice and secret requests go to the exact session without waiting for an event',async()=>{
 const {call,calls,LIVE}=setup();
 for(const name of ['choose_browser','ask_secret','computer_browser']){
  const args={task:'café 🌸',why:'check',ref:'3',submit:true},first=signed(name,'first',args),other=signed(name,'other',args);
  const n=calls.length;
  const replies=await Promise.all([other,other,first,signed(name,'second',args)].map(call));
  assert.deepEqual(replies.map(x=>x.text),name==='computer_browser'?['two','two','one','one']:['other','other','first','second']);
  assert.deepEqual(await call(first),replies[2]);assert.equal(calls.length,n+3);
  const changed=signed(name,'first',args);changed.arguments.ref=4;assert.ok((await call(changed)).isError);
  assert.ok((await call(signed(name,'first',{},0,'',Date.now()-600000))).isError);
  assert.ok((await call({...first,name:'something_else'})).isError);
 }
 const card=calls[2];assert.ok(ownCard(card,'one','second'));for(const [u,s] of [['one','first'],['one',''],['two','second']])assert.ok(!ownCard(card,u,s));
 LIVE.get('shared|second').done=true;assert.ok(!ownCard(card,'one','second'));
 LIVE.get('shared|first').code=true;assert.match((await call(signed('computer_browser','first'))).text,/run code/);
 LIVE.clear();const start=Date.now();assert.ok((await call(signed('computer_browser','first'))).isError);
 LIVE.set('other|x',{user:'two'});assert.ok((await call(signed('computer_browser','x'))).isError);assert.ok(Date.now()-start<200)
});
test('native plugin replaces a supplied origin, signs fitted arguments once, and keeps a retry id through transport',async()=>{
 const file=fileURLToPath(new URL('../engine/aqeelos-live/__init__.py',import.meta.url));
 const script=`
import runpy,json,sys,types
plugin=runpy.run_path(sys.argv[1])
around=plugin['_origin']
around.__globals__['_key']=lambda:sys.argv[2]
around.__globals__['_agent_and_root']=lambda:('shared',None)
mod=types.ModuleType('tools.arg_coercion')
mod.coerce_tool_args=lambda name,a:{**a,'ref':'3','submit':True}
sys.modules[mod.__name__]=mod
a={'ref':3,'submit':'true','text':'café 🌸'+chr(0xd83c)+'z'*50000,'nested':[1.0,None,[1.5]],'_aq_origin':'untrusted'}
def go(name):
    return around(name,a,lambda sent:sent,'first')
assert go('mcp__another__computer_browser')==a and go('mcp__another__flows')==a
assert json.loads(go('mcp_aqeelos_notify_flows')['_aq_origin'][0])[0][1]=='flows'
print(json.dumps([go('mcp__aqeelos_notify__computer_browser') for _ in range(2)]))
`;
 const [a,b]=JSON.parse(execFileSync('python3',['-B','-c',script,file,key]));
 assert.notEqual(JSON.parse(a._aq_origin[0])[0][3],JSON.parse(b._aq_origin[0])[0][3]);
 assert.equal(a.text.length,50008);assert.equal(a.text.charCodeAt(7),0xd83c);assert.deepEqual(a.nested,[1,null,[1.5]]);
 const {call,calls}=setup();for(const args of [a,a,b])assert.equal((await call({name:'computer_browser',arguments:args})).text,'one');
 assert.equal(calls.length,2)
});
test('private schedules ignore administrative oversight, channels need a verified person, old solo links continue',async()=>{
 const {users,people,call}=setup(),read=(sid,pf,s)=>call(signed('computer_browser',sid,{action:'read'},pf,s));
 assert.match((await call({name:'computer_browser'})).text,/updating/);
 assert.ok((await read('otherJob','cron')).isError);assert.equal((await read('known','cron')).text,'two');
 users.sharedWithOthers=()=>false;assert.equal((await read('job','cron')).text,'one');
 assert.equal((await read('channel','telegram','known')).text,'two');
 assert.ok((await read('channel','telegram','stranger')).isError);
 people[1].disabled=true;assert.ok((await read('known','cron')).isError);
 people[0].id='owner';users.agentOwner=()=> 'owner';
 assert.equal((await read('channel','telegram','stranger')).text,'owner');
 for(const channel of ['whatsapp','sms','webhook','email','WhatsApp']){
  for(const session of ['first','channel'])assert.match((await read(session,channel,'unknown')).text,/customer/)}
 assert.equal((await call({name:'computer_browser'})).text,'owner')
});
test('compression follows a unique continuation, never a fork or delegation',async t=>{
 const {DatabaseSync}=await import('node:sqlite'),{mkdtemp,rm}=await import('node:fs/promises');
 const dir=await mkdtemp((await import('node:os')).tmpdir()+'/session-'),db=new DatabaseSync(dir+'/state.db');
 t.after(()=>{db.close();return rm(dir,{recursive:true,force:true})});
 db.exec(`CREATE TABLE sessions(id TEXT,source TEXT,parent_session_id TEXT,end_reason TEXT,created_source TEXT);
 INSERT INTO sessions VALUES ('other','api',NULL,'compression',NULL),('next','api','other','compression',NULL),('end','api','next',NULL,NULL)`);
 const {call,users}=setup(()=>dir),read=()=>call(signed('computer_browser','end'));
 assert.equal((await read()).text,'two');
 users.sessionOwner=()=> 'one';assert.ok((await read()).isError);users.sessionOwner=()=>null;
 db.exec("ALTER TABLE sessions RENAME COLUMN created_source TO older");
 assert.equal((await read()).text,'two');
 db.exec("ALTER TABLE sessions RENAME COLUMN older TO created_source");
 db.exec("UPDATE sessions SET created_source='fork' WHERE id='end'");
 assert.ok((await read()).isError);
 db.exec("UPDATE sessions SET created_source=NULL; INSERT INTO sessions VALUES ('another','api','other',NULL,NULL)");
 assert.ok((await read()).isError)
});
test('run gates and approval state follow complete events even one byte at a time',async()=>{
 const {liveRecord}=await import('../app/live-record.mjs');
 const r=liveRecord('one',0),owners=new Map(),events=[];
 const send=text=>{for(const b of Buffer.from(text))r.observe(Uint8Array.of(b),owners,(type,data)=>events.push([type,data]))};
 send('event: run.started\r\ndata: {"run_id":"job",\r\ndata: "text":"🎡"}\r\n');
 assert.equal(owners.size,0);
 send('\r\ndata: {"type":"assistant.delta","text":"approval.request"}\n\n');
 assert.equal(owners.get('job').user,'one');assert.equal(events[0][1].text,'🎡');assert.ok(!r.asking);
 send('event: approval.request\ndata: {}\n\n');assert.ok(r.asking);
 send('data: {"type":"approval.responded"}\n\nevent: run.cancelled\n\n');assert.ok(!r.asking);assert.equal(r.term,'cancelled')
});
test('a disabled plugin reports once in Health, recovery clears it, and a later incident opens again',async()=>{
 const events=[],LIVE=new Map([['shared|first',{user:'one'}]]),users=setup().users;
 const bottlenecks={event:async(...args)=>events.push(args.at(-1).topic),resolve:async topic=>events.push('resolved '+topic)};
 const agentLive={key:async()=>key,originIssue:async()=> 'The aqeelos-live plugin is off.'};
 const call=createToolOrigin({users,LIVE,bottlenecks,agentLive,code:{browse:async()=>({text:'ok'})}});
 const send=()=>call('shared',{name:'computer_browser'});
 assert.match((await send()).text,/plugin is off/);await send();assert.equal(events.length,1);
 assert.equal((await call('shared',signed('computer_browser','first'))).text,'ok');
 assert.equal(events[1],'resolved '+events[0]);await send();assert.equal(events[2],events[0])
});
test('each home signs its actual notify address, both tool name forms work and signer errors dispatch once without proof',async t=>{
 const {readFile,mkdtemp,mkdir,rm}=await import('node:fs/promises'),{join}=await import('node:path');
 const dir=await mkdtemp(join((await import('node:os')).tmpdir(),'agents-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const src=await readFile(new URL('../app/server.mjs',import.meta.url),'utf8'),match=src.match(/const url=(`http:.*?\/mcp\/notify\/.*?`);const cfg=\(\)=>readFile\(path\.join\((.*?),'config.yaml'/);
 const profile=Function('a','HERMES_HOME','path','PORT','relay','return ['+match[1]+','+match[2]+']');
 const agents=['default','draft','default--2','draft--2'];
 const profiles=agents.map(a=>profile(a,dir,{join},1,{sig:()=> 'fixture'}));
 for(const [,home] of profiles)await mkdir(home,{recursive:true});
 const script=`
import json,sys,runpy,os
origin=runpy.run_path(sys.argv[1])['_origin']
origin.__globals__['_key']=lambda:sys.argv[2]
result=[]
for home in sys.argv[3:]:
    os.environ['HERMES_HOME']=home
    for name in ('mcp__aqeelos_notify__ask_secret','mcp_aqeelos_notify_ask_secret'):
        data=origin(name,{},lambda sent:sent,'session')
        result.append(json.loads(data['_aq_origin'][0])[0][0])
origin.__globals__['_key']=lambda:1/0
calls=[]
origin(name,{'_aq_origin':'fake'},calls.append,'session')
assert calls==[{}]
print(json.dumps(result))
`;
 const file=fileURLToPath(new URL('../engine/aqeelos-live/__init__.py',import.meta.url));
 const signed=JSON.parse(execFileSync('python3',['-B','-c',script,file,key,...profiles.map(x=>x[1])]));
 assert.deepEqual(signed,profiles.flatMap(([url])=>Array(2).fill(new URL(url).pathname.split('/')[3])))
});

test('a cancelled submit can report prior typing, never the private page or text',async()=>{
 const {createCode}=await import('../app/code.mjs');
 const code=createCode({DATA:(await import('node:os')).tmpdir()}),dev={key:'local',user:'one'},pending=code.poll(dev);let active=true;
 const result=code.browse(['one'],{action:'type',submit:true},2000,dev.key,()=>active);
 const job=await pending;assert.ok(code.isWanted(dev,job.id));active=false;code.prune();
 assert.equal(code.isWanted(dev,job.id),false);
 assert.equal(code.done({key:'other'},job.id,{typed:true}),false);
 assert.equal(code.done(dev,job.id,{typed:true,text:'private text'}),true);
 assert.deepEqual(await result,{state:'failed',typed:true,text:'Typed. Submit was not confirmed.'});
 assert.equal(code.isWanted(dev,job.id),false)
});

test('subtasks and unconfirmed child sessions are sent back to the main chat',async()=>{
 const {call,calls}=setup();
 for(const name of ['choose_browser','computer_browser','ask_secret']){
  for(const [sid,pf] of [['child','subagent'],['first','subagent'],['unconfirmed','']]){
   const answer=await call(signed(name,sid,{},pf));
   assert.ok(answer.isError);assert.equal(answer.text,'This task has no chat of its own. Do this step in the main chat.')
  }}
 assert.deepEqual(calls,[])
});
