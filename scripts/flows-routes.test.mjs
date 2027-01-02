// Exercise every gate with made-up people. HTTP only on a local random port, the engine plugin in isolation.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createServer,request} from 'node:http';
import {createHmac} from 'node:crypto';
import {createFlowRoutes} from '../app/flows-routes.mjs';
import {createFlowStore} from '../app/flows-store.mjs';
import {createFlowRunner} from '../app/flows-run.mjs';
import {exampleStart} from '../app/flows-example.mjs';
import {createHooksRoutes} from '../app/hooks-routes.mjs';
import {createKirimdev} from '../app/kirimdev.mjs';
import {world,clock} from './fixtures/flows/fakes.mjs';
import {NIGHT} from './fixtures/flows/flows.mjs';

const id='fl_chat01',root='/ui/flows/'+id,a='donna';
const flow={v:1,name:'Reply',agent:a,id,starts:[{id:'s1',on:'hand'}],approver:{users:['named']},steps:[
 {id:'a1',do:'ask',question:'Approve?',show:'start.text',edit:true},
 {id:'a2',do:'send',app:'telegram',to:'me',text:'{a1.text}'}]};
async function tmp(t){
 const D=await mkdtemp(path.join(tmpdir(),'flow-routes-'));t.after(()=>rm(D,{recursive:true,force:true,maxRetries:3}));return D}
async function rig(t,f=flow,more={}){
 const DATA=await tmp(t),now=clock(),store=createFlowStore({DATA,now}),steps=world(DATA);
 const runner=createFlowRunner({store,steps,now}),rights=(u,x)=>u.id==='owner'?'owner':x===a?({editor:'edit',named:'chat',viewer:'chat'}[u.id]||'none'):'none';
 await store.create({flow:f,by:'owner',chat:'c1'});await store.publish(id,{by:'owner'});await store.setOn(id,true,{by:'owner'});
 const args={now,store,runner,rights,chatOf:(u,r)=>u.id==='owner'?r.chat:null,names:{agent:x=>x,app:x=>x},readBody:async r=>r.body,send:(r,status,body)=>Object.assign(r,{status,body}),
  starts:{sample:async()=>null,address:async()=>'https://app.example/hooks/flow/secret'},apps:{needs:async()=>[],list:async()=>[]},...more};
 const handle=createFlowRoutes(args);
 async function ask(who,suffix='',body,header='1'){
  const p=suffix.startsWith('/ui/')?suffix:root+suffix,url=new URL(p,'https://app.example'),res={};
  await handle({method:body===undefined?'GET':'POST',headers:{'x-hui':header},body:typeof body==='string'?body:JSON.stringify(body)},res,url.pathname,url,who?{id:who,name:who}:null);return res}
 async function start(){
  const {run}=await runner.start(id,{sid:'s1',kind:'hand',key:'test',name:'Private Person',text:'Customer words',contact:'123'});
  await runner.tick();return '/runs/'+run.id}
 return {ask,runner,store,steps,start}}
test('sign-in, request header, method, JSON, agent, chat links and restricted draft settings are checked on the server',async t=>{
 const R=await rig(t),ask=R.ask;
 assert.equal((await ask(null)).status,401);assert.equal((await ask('owner','/on',{on:false},'')).status,403);
 assert.equal((await R.store.get(id)).on,true);assert.equal((await ask('viewer','/run',{})).status,403);
 assert.equal((await ask('owner','/run')).status,404);assert.equal((await ask('owner','/draft','{')).status,400);
 assert.equal((await ask('owner','/draft','[]')).status,400);
 for(const key of ['limits','approver.users.0','limits.atOnce'])assert.equal((await ask('editor','/draft',{op:{op:'set',at:'flow',key,value:1}})).status,403);
 for(const key of ['options.length','options.30000','options.__proto__','constructor',''])assert.equal((await ask('owner','/draft',{op:{op:'set',at:'a1',key,value:1}})).status,400);
 assert.equal((await ask('owner','/draft',{op:{op:'set',at:'a1',key:'question'}})).status,400);
 assert.equal((await R.store.get(id)).draft,null);assert.equal((await ask('editor','/remove',{})).status,404);
 for(const who of ['editor','viewer'])assert.equal((await ask(who,'/rotate',{sid:'s1'})).status,403);assert.match((await ask('owner','/rotate',{sid:'s1'})).body.address,/hooks\/flow/);
 const list=async(who,q='')=>(await ask(who,'/ui/flows?chat=c1'+q)).body.flows;
 assert.equal((await list('owner'))[0].here,true);assert.equal((await list('owner'))[0].chat,'c1');
 for(const who of ['editor','viewer']){const r=(await list(who))[0];assert.deepEqual([r.agent,r.here,r.chat],[a,false,null])}
 assert.deepEqual(await list('owner','&agent=other'),[]);assert.deepEqual(await list('stranger'),[]);
 assert.equal((await ask('owner','/run',{})).status,200);await R.runner.tick();
 assert.equal((await ask('owner','/on',{on:false})).status,200);assert.equal((await ask('owner','/run',{})).status,409)});
test('only named chat approver sees the question, no history, no second answer, no privilege from knowing the run id',async t=>{
 const R=await rig(t),run=await R.start();
 for(const who of ['viewer','named']){
  for(const url of [run,run+'/stop',run+'/again'])assert.equal((await R.ask(who,url,url===run?undefined:{})).status,403);
  const v=(await R.ask(who)).body;assert.deepEqual(v.last,[]);assert.equal(v.may.edit,false);assert.equal(v.may.answer,who==='named');
  assert.equal(v.asks.length,who==='named'?1:0);if(who==='viewer')assert.doesNotMatch(JSON.stringify(v),/Customer words|Private Person/);
  assert.doesNotMatch(JSON.stringify((await R.ask(who,'/card')).body),/Customer words|Private Person/)}
 const yes={step:'a1',choice:'yes',text:'Edited'};
 assert.equal((await R.ask('viewer',run+'/answer',yes)).status,403);
 assert.equal((await R.ask('named',run+'/answer',yes)).status,200);
 assert.equal((await R.ask('named',run+'/answer',yes)).status,409);await R.runner.tick();
 assert.deepEqual(R.steps.sends().map(x=>x.text),['Edited'])});
test('the card in the chat says when a reply waits, and the headline counts',async t=>{
 const R=await rig(t),state=async()=>(await R.ask('owner','/card')).body.state,head=async()=>(await R.ask('owner')).body.state.title;
 assert.equal(await state(),'on');assert.equal(await head(),'No runs today');
 const run=await R.start();await R.runner.idle();assert.equal(await state(),'waiting');assert.equal(await head(),'Waiting for your answer');assert.equal((await R.ask('owner','/ui/flows')).body.flows[0].text,'Waiting for your answer');
 assert.equal((await R.ask('owner',run+'/answer',{step:'a1',choice:'yes'})).status,200);await R.runner.idle();assert.equal(await state(),'on');assert.equal(await head(),'Ran once today');assert.match((await R.ask('owner')).body.state.text,/^It sent something\. /);
 const v=(await R.ask('owner','/draft',{op:{op:'set',at:'a1',key:'question',value:'Send it?'}})).body;assert.equal(await state(),'changed');assert.doesNotMatch(v.replay?.text||'',/\b0 of the last 0|\b0 changes/)});
test('a run on its way is not called finished, a row goes by its number, and a list says when it looks',async t=>{
 const R=await rig(t,{...flow,starts:[{id:'s1',on:'rows',every:5,app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'1',range:'Orders!A:C'},key:'Order',map:{name:'Customer'}}],
  steps:[{id:'a1',do:'wait',minutes:5},{id:'a2',do:'send',app:'telegram',to:'me',text:'New: {start.name}'}]});
 const v=async()=>(await R.ask('owner')).body;assert.match((await v()).state.text,/looks every 5 minutes, and rows already there are left alone/);
 for(const [n,name] of [['A-101','Sari'],['A-102','Sari']])await R.runner.start(id,{sid:'s1',kind:'rows',key:n,id:n,name,data:{Order:n,Customer:name}});
 await R.runner.tick();let x=await v();assert.match(x.state.text,/2 runs still under way/);assert.doesNotMatch(x.state.text,/Nothing had to go out/);
 assert.deepEqual(x.last.map(l=>l.name).sort(),['A-101, Sari','A-102, Sari'])});
test('a place to write in is never offered as a word out of the message',async t=>{
 const R=await rig(t,flow,{starts:{sample:async()=>null,known:async()=>({}),address:async()=>''}});
 await R.store.setDraft(id,{...flow,starts:[{id:'s1',on:'event',event:'message.in'}],steps:[{id:'a1',do:'send',app:'notion',tool:'create',args:{parent:{todo:'Which page?'},title:'{start.text}'}}]},{by:'owner'});
 const pick=async key=>(await R.ask('owner','/pick?at=a1&key='+key)).body;
 assert.equal((await pick('args.parent')).values,undefined);assert.ok((await pick('args.title')).values?.length)});
test('a later version cannot grant control or expose the customers of an older multi-agent run',async t=>{
 const both={...flow,steps:[...flow.steps,{id:'a3',do:'agent',agent:'other',job:'Summarize.',reads:['start.text'],gives:{x:{type:'text'}}}]};
 const R=await rig(t,both),run=await R.start();
 assert.equal((await R.ask('editor','/test',{})).status,403);
 assert.equal((await R.ask('editor','/on',{on:true})).status,403);
 assert.equal((await R.ask('editor','/remove',{})).status,404);
 await R.store.setDraft(id,flow,{by:'owner'});await R.store.publish(id,{by:'owner'});
 for(const who of ['editor','named']){
  const v=(await R.ask(who)).body;assert.equal(v.asks.length,0);assert.equal(v.last.length,0);assert.doesNotMatch(JSON.stringify(v),/Customer words/);
  assert.equal((await R.ask(who,run)).status,403);
  for(const verb of ['answer','stop','again'])assert.equal((await R.ask(who,run+'/'+verb,{choice:'yes'})).status,403)}
 assert.equal((await R.ask('owner',run+'/stop',{})).status,200);assert.equal((await R.ask('owner',run+'/answer',{step:'a8',choice:'yes'})).status,409)});
test('ask before send uses the shape operation, a reply says who answers, and warns of two only where the agent cannot wait',async t=>{
 let old=true;
 const R=await rig(t,{...NIGHT,id,steps:[{id:'a1',do:'agent',job:'Reply',reads:['start.text'],gives:{reply:{type:'text'}}},
  {id:'a2',do:'send',to:'{start.contact}',text:'{a1.reply}',app:'whatsapp'}]},{twice:()=>old});
 const risks=async()=> (await R.ask('owner')).body.risks.filter(x=>x.kind==='double');
 const note=async()=>(await R.ask('owner')).body.starts[0].note;
 assert.equal((await risks()).length,1);assert.equal(await note(),undefined);
 old=false;assert.equal((await risks()).length,0);assert.equal(await note(),'donna answers only when this flow does not');
 assert.equal((await R.ask('viewer')).body.starts[0].note,undefined);old=true;
 assert.equal((await R.ask('editor','/draft',{op:{op:'ask',at:'a2'}})).status,200);
 const {draft}=await R.store.get(id);assert.equal(draft.steps[1].do,'ask');assert.equal(draft.steps[2].text,'{'+draft.steps[1].id+'.text}');
 for(const [key,value] of [['to','me'],['app','telegram']]){
  await R.store.discard(id,{by:'owner'});await R.ask('owner','/draft',{op:{op:'set',at:'a2',key,value}});assert.equal((await risks()).length,0);old=false;assert.equal(await note(),undefined);old=true}});

test('a try-out after a real customer takes an example customer with the same words, and shows every message as it would go out',async t=>{
 const made=[],f={...NIGHT,id,starts:[{id:'s0',on:'hand'},{id:'s1',on:'event',event:'message.in',platform:'whatsapp'}],steps:[
  {id:'a1',do:'send',app:'whatsapp',to:'{start.contact}',text:'Hi {start.name}, you asked: {start.text}'},
  {id:'a2',do:'send',app:'google',tool:'google_sheets',args:{action:'append',spreadsheet:'sheet1',range:'Leads!A:B',values:[['{start.name}','{start.text}']]}},
  {id:'a4',do:'send',app:'notion',tool:'create_page',args:{parent:'p1',title:'{start.name}',body:'{start.text}'}},
  {id:'a3',do:'send',app:'telegram',to:'me',text:'New: {start.name}'}]};
 const R=await rig(t,f,{starts:{sample:async()=>null,example:async(x,sid)=>{made.push(sid);return {input:exampleStart(x,x.starts.find(s=>s.id===(sid||'s0')),0),note:'x'}}}});
 let v=(await R.ask('owner','/test',{})).body;assert.deepEqual(made,[undefined]);
 await R.runner.start(id,{sid:'s1',kind:'event',key:'m1',id:'m1',name:'Ayu',text:'Is it 180 cm?',contact:'+628111',at:1,data:{}});await R.runner.idle();const before=R.steps.sends().length;assert.ok(before);
 v=(await R.ask('owner','/test',{})).body;assert.equal(made[1],'s1');assert.equal(R.steps.sends().length,before);
 assert.deepEqual(v.trial.sends.map(x=>[x.app,x.to,x.text]),[['whatsapp','Example Customer','Hi Example Customer, you asked: Is it 180 cm?'],['google','','Example Customer · Is it 180 cm?'],['notion','','Example Customer\nIs it 180 cm?'],['telegram','you','New: Example Customer']]);
 assert.match(v.state.text,/^Nothing was sent\. It used an example customer with the last message/);assert.doesNotMatch(JSON.stringify(v.trial),/Ayu|628111/);
 assert.equal((await R.ask('owner')).body.trial,undefined);
 // one that stops early says why and shows an empty list
 await R.ask('owner','/draft',{op:{op:'set',at:'a1',key:'text',value:'{start.text}'}});
 const stop={...f,steps:[{id:'a1',do:'if',test:{has:['start.text',['price']]},then:[{id:'a2',do:'send',app:'telegram',to:'me',text:'x'}],else:[{id:'a3',do:'stop',why:'Nobody asked for a price.'}]}]};await R.store.setDraft(id,stop,{by:'owner'});
 v=(await R.ask('owner','/test',{})).body;assert.deepEqual(v.trial.sends,[]);assert.match(v.state.text,/^It has nothing to do here: Nobody asked for a price\. Nothing was sent/)});

const readRaw=async(req,max)=>{let n=0;const list=[];for await(const chunk of req){if((n+=chunk.length)>max)throw Error('large');list.push(chunk)}return Buffer.concat(list)};
test('public webhook never gives away why it was ignored, even when streamed, and only a bounded POST enters the handler',async t=>{
 const seen=[],secret='x'.repeat(43),url='/hooks/flow/'+id+'/s1/';
 const handle=createHooksRoutes({readRaw,flows:{hook:async(f,s,k,o)=>{seen.push([f,s,k,o.raw.toString()]);if(o.raw.toString()==='fail')throw Error(k);return {status:k===secret?200:404}}},
  send:(res,status,b)=>{res.writeHead(status);res.end(JSON.stringify(b))}});
 const srv=createServer((req,res)=>handle(req,res,req.url));await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>{srv.closeAllConnections();srv.close()});
 const post=(k,body,method='POST',stream=false)=>new Promise((resolve,reject)=>{
  const req=request({host:'127.0.0.1',port:srv.address().port,path:url+k,method,headers:stream?{}:{'content-length':Buffer.byteLength(body)}},res=>{
   let text='';res.on('data',d=>text+=d);res.on('end',()=>resolve([res.statusCode,text]))});
  req.on('error',reject);if(stream)req.write(body);req.end(stream?null:body)});
 const want=[200,'{"ok":true}'];for(const args of [[secret,'valid'],['bad','wrong'],['y'.repeat(43),'wrong'],[secret,'fail'],[secret,'','GET'],[secret,'x'.repeat(1000001)],[secret,'x'.repeat(1000001),'POST',true]])
  assert.deepEqual(await post(...args),want);
 assert.deepEqual(seen.map(x=>x[3]),['valid','wrong','fail']);assert.deepEqual(seen[0].slice(0,3),[id,'s1',secret])});
test('the engine message receiver requires loopback, POST, key and a known profile, and returns the actual start result',async()=>{
 const seen=[],handle=createHooksRoutes({readBody:async r=>JSON.stringify(r.b),send:(r,status,body)=>Object.assign(r,{status,body}),agentLive:{keyOk:async k=>k==='ok',homes:async()=>[a]},
  flows:{hear:async(ag,data)=>{seen.push([ag,data]);return data.id==='taken'}}});
 async function ask(b={},remoteAddress='127.0.0.1',method='POST'){
  const r={};await handle({socket:{remoteAddress},b:{key:'ok',agent:a,...b},method},r,'/agent-live/flow');return r}
 for(const args of [[{},'203.0.113.4'],[{},'::1','GET'],[{key:'bad'}],[{agent:'other'}],[{agent:'../donna'}]])assert.ok([403,404].includes((await ask(...args)).status));
 assert.equal(seen.length,0);for(const id of ['taken','dropped'])assert.deepEqual((await ask({data:{id}},'::1')).body,{taken:id==='taken'});
 assert.equal(seen.length,2)});

test('gateway never awaits flow IO or blocks the normal answer, tells only what a flow of this agent hears, and logs only a generic failure',async t=>{
 const root=await tmp(t),script=String.raw`import sys,importlib.util as u,types,json,pathlib
s=u.spec_from_file_location("live",sys.argv[1]); m=u.module_from_spec(s);s.loader.exec_module(m)
N=types.SimpleNamespace
root=pathlib.Path(sys.argv[2]); agent="one"; sent=[]; jobs=[]; logs=[]; away=False
(root/"aqeelos-flows.json").write_text(json.dumps({"~one":["telegram"],"~three":["*"]}))
m._agent_and_root=lambda:(agent,root)
m.watch_start=lambda:None
m.time=N(monotonic=lambda:100,sleep=lambda s:None)
m.logger=N(debug=lambda *a:None,warning=lambda *a:logs.append(a),error=lambda *a:logs.append(a))
class Thread:
    def __init__(self,target,args=(),daemon=None):
        assert daemon
        self.fn=lambda:target(*args)
    def start(self):jobs.append(self.fn)
    def is_alive(self):return False
m.threading=N(Thread=Thread)
def post(path,b,timeout):
    if path=="/context":return dict(text="usual")
    assert path=="/flow"
    if away:
        e=OSError("private words");e.code=500
        raise e
    sent.append(b["data"])
m._post=post
def incoming(mid,p="telegram",bot=False):
    e=N(source=N(platform=N(value=p),user_id=12,chat_id=34,user_name="Pat",is_bot=bot),message_id=mid,text="private words")
    assert m._dispatch(e) is None
assert m._context("s","telegram","12")==dict(context="usual")
incoming(1);assert not sent and len(jobs)==1;jobs.pop()()
incoming(2,"whatsapp");incoming(3,bot=True);incoming(None);incoming(4,"cron");assert not jobs
agent="two";incoming(5);assert not jobs
agent="three";incoming(6,"whatsapp");jobs.pop()()
assert [x["id"] for x in sent]==["1","6"]
assert sent[0]==dict(platform="telegram",contact="12",chat="34",name="Pat",text="private words",id="1",kind="text")
away=True;incoming(7);jobs.pop()();assert not m._flow_notes
assert len(logs)==1 and "private" not in str(logs)
print("ok")`;
 assert.equal(execFileSync('python3',['-IB','-c',script,'engine/aqeelos-live/__init__.py',root],{encoding:'utf8',timeout:5000}).trim(),'ok')});

test('Kirimdev tells only the flow listener once per real message from a signed webhook or the poller, without waiting for it', {timeout:5000},async t=>{
 const DATA=await tmp(t),phone='620000001',secret='test-signature',at=Date.parse('2027-01-02T00:00:00Z'),seen=[],other=[],logs=[];
 let now=at;
 await writeFile(path.join(DATA,'kirimdev.json'),JSON.stringify({lines:{[a]:{phoneNumberId:'111',mode:'live',delivery:'poll'}}}));
 await writeFile(path.join(DATA,'kirimdev-secrets.json'),JSON.stringify({[a]:{id:'x',secrets:[secret]}}));
 const when=new Date(at+1000).toISOString();
 const k=createKirimdev({DATA,WORK:DATA,now:()=>now,log:x=>logs.push(x),apiKey:async()=> 'test',setTimer:()=>1,clearTimer:()=>{},
  onEvent:(agent,ev)=>other.push(ev.type),onMessage:async(agent,ev)=>{
   seen.push([agent,ev]);if(seen.length===1)return new Promise(()=>{});throw Error('a private error')},
  fetchImpl:async url=>({ok:true,json:async()=>({data:url.includes('/conversations?')?[{id:'c1',contact:{phone_number:phone,name:'Pat'},last_message_at:when}]:
   [{id:'poll-1',direction:'inbound',created_at:when,content:'Second',type:'text'}]})})});
 await k.poll();
 async function post(id,text='First',type='text',ts=at){
  const raw=Buffer.from(JSON.stringify({entry:[{changes:[{value:{metadata:{phone_number_id:'111'},contacts:[{wa_id:phone,profile:{name:'Pat'}}],
   messages:[{from:phone,timestamp:String(ts/1000),type,text:{body:text},id}]}}]}],kirim:{conversation_id:'c1'}}));
  const sign=createHmac('sha256',secret).update(String(now/1000)+'.').update(raw).digest('hex');
  assert.equal((await k.receive(a,{'x-kirim-signature':'t='+now/1000+',v1='+sign,'x-kirim-event':'message.received'},raw)).status,200)}
 await post('in1');await post('in1');await post('in2','Like','reaction');await post('wamid.aqtest-fake');
 now+=2000;await k.poll();await post('echo','Second','text',at+1000);
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(seen.map(([agent,ev])=>[agent,ev.type,ev.data]),['in1','poll-1'].map((id,i)=>[a,'message.in',{id,platform:'whatsapp',chat:'c1',contact:phone,name:'Pat',text:i?'Second':'First',kind:'text'}]));
 assert.ok(other.length>0&&other.every(x=>x==='whatsapp.received'));assert.ok(logs.some(x=>x.includes('flows')));assert.ok(!logs.join('').includes('a private error'))});

test('the real non-live dispatcher protects the panel, serves a chat card, hides webhook errors and refuses to run',async t=>{
 const {startApp}=await import('./lib/app-rig.mjs');
 const rig=await startApp({agents:[a],seed:async({data})=>{
  const store=createFlowStore({DATA:data,now:Date.now});
  await store.create({flow,by:'Test',chat:'conversation1'});await store.publish(id,{by:'Test'});await store.setOn(id,true,{by:'Test'})}});
 t.after(rig.stop);const cookie=rig.owner;
 assert.equal((await rig.http('GET',root)).status,401);
 const list=await rig.http('GET','/ui/flows?chat=conversation1',{cookie});
 assert.equal(list.status,200);assert.deepEqual(list.json.flows.map(r=>[r.id,r.agent,r.chat,r.here]),[[id,a,'conversation1',true]]);
 assert.equal((await rig.http('GET',root+'/card',{cookie})).json.flow,id);
 assert.equal((await rig.http('POST',root+'/on',{cookie,headers:{'x-hui':'0'},body:{on:false}})).status,403);
 for(const act of ['/test','/run'])assert.equal((await rig.http('POST',root+act,{cookie,body:{}})).status,403);
 const token='test'.repeat(10)+'xyz';
 const ack=await rig.http('POST','/hooks/flow/'+id+'/s1/'+token,{body:{id:'1'}});
 assert.equal(ack.status,200);assert.deepEqual(ack.json,{ok:true});assert.ok(!rig.log().includes(token))});
