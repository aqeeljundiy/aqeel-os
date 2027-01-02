// Real Flows, its runner, route handlers and stores. All file operations stay in memory.
// No server, DNS, external tools, agent processes or actual delivery.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import files from 'node:fs/promises';
import path from 'node:path';
import {syncBuiltinESMExports} from 'node:module';
import children,{execFileSync} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {createFlows} from '../app/flows-wire.mjs';
import {createFlowStore} from '../app/flows-store.mjs';
import {createFlowWeb} from '../app/flows-web.mjs';
import {createHooksRoutes} from '../app/hooks-routes.mjs';
import {createQuestions} from '../app/questions.mjs';
import {createGoogleTools,GOOGLE_TOOLS} from '../app/google-tools.mjs';
import {clock} from './fixtures/flows/fakes.mjs';

let seq=0;
function memoryDisk(t,{failWrite=()=>false}={}){
 const DATA=path.resolve('fake-flow-disk-'+(++seq)),data=new Map([[path.join(DATA,'agent-setup.json'),'{}']]);
 const error=code=>{throw Object.assign(Error(code),{code})};
 const read=p=>data.has(p)?data.get(p):error('ENOENT');
 const methods={
  mkdir:async()=>{},rm:async p=>data.delete(p),readFile:async p=>read(p),readdir:async dir=>[...data.keys()].filter(p=>path.dirname(p)===dir).map(p=>path.basename(p)),
  open:async(p,mode)=>{assert.equal(mode,'w');return {writeFile:async text=>{if(failWrite(p,String(text)))error('ENOSPC');data.set(p,String(text))},sync:async()=>{},close:async()=>{}}},
  link:async(a,b)=>{if(data.has(b))error('EEXIST');data.set(b,read(a))},
  unlink:async p=>{if(!data.delete(p))error('ENOENT')},rename:async(a,b)=>{data.set(b,read(a));data.delete(a)}};
 for(const [k,fn] of Object.entries(methods))t.mock.method(files,k,fn);
 t.mock.method(fs,'existsSync',p=>data.has(p));syncBuiltinESMExports();
 t.after(()=>{t.mock.restoreAll();syncBuiltinESMExports()});
 return {DATA,data}}

const agent='donna',msg=(id,text,platform='telegram',contact='1000000001')=>({id,text,platform,contact,chat:contact,name:'Pat'});
const message={id:'s1',on:'event',event:'message.in'},reply={id:'a9',do:'send',app:'reply',text:'Thanks'};
const write={id:'a1',do:'agent',job:'Write a reply.',reads:['start.text'],gives:{reply:{type:'text'}}};
const ask={id:'a2',do:'ask',question:'Send this?',show:'a1.reply',edit:true};
const yes={id:'a3',do:'send',app:'reply',text:'{a2.text}'};
const spec=(steps,extra={})=>({name:'Replies',starts:[message],steps,...extra});
const result=text=>({status:200,json:{ok:true,text}});
function app(t,{bridge=async()=>result('{"reply":"Original"}'),wireOptions={},failWrite,level=u=>u.id==='owner'?'owner':'chat'}={}){
 const {DATA,data}=memoryDisk(t,{failWrite}),now=clock(),sent=[],questions=createQuestions({DATA,now}),store=createFlowStore({DATA,now});
 const F=createFlows({DATA,HERMES_HOME:DATA,now,live:true,questions,agentName:()=> 'Donna',lockedAgent:()=>false,
  agentOps:{tools:{call:bridge}},googleTools:{TOOLS:GOOGLE_TOOLS},users:{load:async()=>{},can:()=>true,canOn:()=>true,byId:id=>({id}),mayUse:()=>true,level,readable:()=>({mine:[]}),people:()=>[]},
  connections:{list:async()=>[]},connectors:{plan:async()=>[]},channelList:async()=>[],kirimdev:{lines:async()=>({})},
  relay:{sendAs:async(a,b,platform,text,to)=>{sent.push({platform,text,to});return {ok:true}}},
  readBody:async req=>JSON.stringify(req.body),send:(res,status,body)=>Object.assign(res,{status,body}),
  wireOptions:{exists:async()=>true,config:async()=>({}),schemas:async()=>[],web:async()=>assert.fail('Unexpected web call'),
   execFile:()=>assert.fail('Unexpected script'),turn:{limit:500,long:1000},...wireOptions}});
 async function route(id,action='',body,user='owner'){
  const url=new URL('/ui/flows/'+id+action,'https://app.example'),res={};
  await F.routes({method:body?'POST':'GET',headers:{'x-hui':'1'},body},res,url.pathname,url,{id:user});
  return res}
 async function go(...args){const r=await route(...args);assert.equal(r.status,200,JSON.stringify(r.body).slice(0,180));return r.body}
 async function say(args){const r=await F.say.call(agent,args);assert.equal(r.isError,false,r.text);return JSON.parse(r.text)}
 async function on(flow,refusal){
  const r=await F.say.call(agent,{action:'draft',flow});
  if(refusal&&r.isError){assert.match(r.text,refusal);return null}
  assert.equal(r.isError,false,r.text);const id=JSON.parse(r.text).flow;
  await go(id,'/save',{});await go(id,'/on',{on:true});return id}
 async function event(data){assert.equal(await F.event(agent,{type:'message.in',data}),true);await F.tick()}
 return {F,now,sent,DATA,data,questions,store,route,go,say,on,event}}

test('grouped replies keep identical user IDs on different channels separate',async t=>{
 const {F,now,on,sent}=app(t);
 await on(spec([{...reply,text:'You wrote {start.text}'}],{group:{waitSec:10}}));
 // Same local identifier, unrelated accounts.
 await F.turn(agent,msg('one','order A','telegram'));
 await F.turn(agent,msg('two','order B','instagram'));
 now.add(11000);await F.tick();
 assert.deepEqual(sent.map(m=>[m.platform,m.text]).sort(),[['instagram','You wrote order B'],['telegram','You wrote order A']])});

test('a rejected reply with a value that is missing leaves the agent free to answer',async t=>{
 const {F,on,sent,store}=app(t);
 const id=await on(spec([{...reply,text:'You wrote: {start.text}'}]));
 const who=await F.turn(agent,msg('one',''));await F.tick();   // a photo without words
 const [r]=await store.runs(id);
 assert.deepEqual({who,sent:sent.length},{who:'agent',sent:0},JSON.stringify({who,sent,reason:r?.why}))});

test('two matching flows send only one immediate reply',async t=>{
 const {F,on,sent}=app(t);
 await on(spec([reply],{name:'All channels'}));
 await on(spec([reply],{name:'Telegram only',starts:[{...message,platform:'telegram'}]}));
 assert.equal(await F.turn(agent,msg('one','Hello')),'flow');await F.tick();
 assert.equal(sent.length,1,JSON.stringify(sent))});

test('the agent answering now preserves tomorrow’s scheduled follow-up',async t=>{
 const {F,on,now,sent}=app(t);
 const branch={id:'a1',do:'if',test:{has:['start.text','later']},then:[{id:'a2',do:'wait',days:1},{...reply,text:'Checking back'}],
  else:[{...reply,id:'a3',text:'Open now'}]};
 await on(spec([branch]));
 assert.equal(await F.turn(agent,msg('one','Try later')),'agent');await F.tick();
 assert.deepEqual(sent,[]);now.add(86401000);await F.tick();
 assert.deepEqual(sent.map(x=>x.text),['Checking back'])});

test('a previous WhatsApp reply cannot silence a new question',async t=>{
 const {F,on,now,sent,event}=app(t);
 await on(spec([{id:'a1',do:'if',test:{has:['start.text','hours']},then:[{...reply,text:'Nine to five'}]}]));
 const first=msg('one','Hours?','whatsapp','628000000001'),second={...first,id:'two',text:'What does shipping cost?'};
 await event(first);assert.equal(await F.lineTurn(agent,first.contact,now()-5000),'flow');
 now.add(3000);await event(second);
 assert.deepEqual(sent.map(x=>x.text),['Nine to five']);
 // Same lower bound Kirimdev passes to flowTurn for the next pending message.
 assert.equal(await F.lineTurn(agent,second.contact,now()-5000),'agent')});

test('a full engine hold queue cannot yield both an agent and a flow reply',async t=>{
 const {F,sent,on}=app(t);await on(spec([reply]));
 // Exercise the actual pre-dispatch and its non-held notification, captured instead of posted.
 const plugin=fileURLToPath(new URL('../engine/aqeelos-live/__init__.py',import.meta.url));
 const py=`import asyncio, json, runpy, sys, threading, time
from types import SimpleNamespace as Obj
live=runpy.run_path(sys.argv[1])['_dispatch'].__globals__
posts=[]
ready=threading.Event()
def post(path, body, timeout):
    posts.append(body)
    ready.set()
    return {}
live.update(_flow_waits=lambda c,mark='':mark!='!', _can_skip=lambda:True, _flow_held=threading.BoundedSemaphore(0),
    _home=lambda:'fake', _post=post,
    watch_start=lambda:None, _note_gateway=lambda *a:None, _note_tag=lambda *a:None)
async def go():
    event=Obj(source=Obj(platform='telegram',user_id='1000000001',chat_id='1000000001'),text='Hi',message_id='one')
    gateway=Obj(_delivery_adapter_for=lambda s:Obj(handle_message=lambda e:None))
    decision=live['_dispatch'](event=event,gateway=gateway)
    ready.wait(0.5)
    print(json.dumps(dict(agent=(decision or {}).get('action')!='skip',posts=posts)))
asyncio.run(go())`;
 const engine=JSON.parse(execFileSync('python3',['-I','-B','-c',py,plugin],{encoding:'utf8',timeout:3000}));
 const handle=createHooksRoutes({flows:F,agentLive:{keyOk:async k=>k==='fake',homes:async()=>[agent]},
  readBody:async req=>JSON.stringify(req.body),send:(r,status,body)=>Object.assign(r,{status,body})});
 for(const post of engine.posts){
  const res={},url=new URL('https://app.example/agent-live/flow');
  await handle({method:'POST',socket:{remoteAddress:'127.0.0.1'},headers:{},body:{agent,key:'fake',...post}},res,url.pathname,url);
  assert.equal(res.status,200)}
 await F.tick();assert.equal(Number(engine.agent)+sent.length,1,JSON.stringify({agent:engine.agent,sent}))});

test('an editable approval inside a branch still protects the send after it',async t=>{
 const {F,on,store,go,sent}=app(t);
 const branch={id:'a4',do:'if',test:{has:['start.text','discount']},then:[ask]};
 const id=await on(spec([write,branch,{...reply,text:'{a1.reply}'}]),/a9|a1\.reply|edit|approval/i);
 if(!id)return; // Rejecting the unsafe draft also protects the edit.
 await F.turn(agent,msg('one','Discount?'));await F.tick();
 const [r]=await store.openRuns();assert.equal(r.ask.text,'Original');
 await go(id,'/runs/'+r.id+'/answer',{step:ask.id,choice:'yes',text:'Edited'});await F.tick();
 assert.deepEqual(sent.map(x=>x.text),['Edited'])});

test('a stale Save cannot publish text changed by the agent since the panel opened',async t=>{
 const {F,on,go,say,route,sent}=app(t),id=await on(spec([reply]));
 const set=text=>({op:'set',at:reply.id,key:'text',value:text});
 const panel=await go(id,'/draft',{op:set('Owner review')});
 await say({action:'change',id,ops:[set('Unreviewed replacement')]});
 // Same payload as flow-tab.js. The flow is already on.
 const saved=await route(id,'/save',{base:panel.flow.version,mark:panel.flow.mark});
 await F.turn(agent,msg('one','Hi'));await F.tick();
 assert.deepEqual([saved.status,sent.map(x=>x.text)],[409,['Thanks']])});

test('replaying a yes without a step cannot approve a different question',async t=>{
 const {F,on,store,route,sent}=app(t);
 const id=await on(spec([{id:'a1',do:'ask',question:'Review this lead?'},{id:'a2',do:'ask',question:'Send an offer?'},reply]));
 await F.turn(agent,msg('one','Hi'));await F.tick();
 const [r]=await store.openRuns(),path='/runs/'+r.id+'/answer',body={choice:'yes'};
 const first=await route(id,path,body);await F.tick();
 if([400,409].includes(first.status)){assert.equal((await store.getRun(id,r.id)).ask.step,'a1');return}
 assert.equal(first.status,200);
 assert.equal((await store.getRun(id,r.id)).ask.step,'a2');
 const replay=await route(id,path,body);await F.tick();
 assert.deepEqual([[400,409].includes(replay.status),sent.length],[true,0],JSON.stringify({status:replay.status,sent}))});

test('testing a changed website cannot send the saved key to an unapproved origin',async t=>{
 const requests=[],web=createFlowWeb({lookup:async()=>['203.0.113.34'],keyOf:async()=> 'fake-test-value',
  request:async q=>{requests.push([new URL(q.url).origin,!!q.headers.authorization]);return {status:200,body:'{}'}}});
 const {say,on,F}=app(t,{wireOptions:{web}});
 const read={id:'a1',do:'look',reads:[{app:'web',tool:'get',args:{url:'https://shop.example/status',key:'SHOP_KEY'},as:'site'}]};
 const id=await on(spec([read,reply]));
 await say({action:'test',id});assert.deepEqual(requests,[['https://shop.example',true]]);
 await say({action:'change',id,ops:[{op:'set',at:'a1',key:'reads.0.args.url',value:'https://new.example/status'}]});
 await F.say.call(agent,{action:'test',id});
 assert.deepEqual(requests.filter(([,auth])=>auth),[['https://shop.example',true]])});

test('a script error keeps the customer’s words out of shared questions',async t=>{
 const config=async()=>({terminal:{ssh_user:'ag-donna'}});
 const execFile=(bin,args,opts,done)=>({stdin:{on(){},end(input){done({code:1},'','Bad input: '+JSON.parse(input).message)}}});
 const {on,event,questions}=app(t,{wireOptions:{config,execFile}});
 const script={id:'a1',do:'script',run:'python3 flows/check.py',with:{message:'{start.text}'},gives:{valid:{type:'yesno'}}};
 await on(spec([script,reply]));await event(msg('one','Private order note'));
 const notices=await questions.open(()=>true,false);assert.equal(notices.length,1);
 assert.doesNotMatch(notices[0].title,/Private order note/)});

test('a Gmail send cannot silently substitute a stored draft for the reviewed message',async t=>{
 let google;const calls=[];
 const bridge=async(a,b)=>{
  if(b.op==='complete')return result('{"reply":"Original"}');
  const r=await google.call(a,b.tool,b.arguments);return {status:200,json:{ok:!r.isError,...r}}};
 const {F,on,store,go,event,DATA,data,now}=app(t,{bridge});
 data.set(path.join(DATA,'google_token.json'),JSON.stringify({account:'shop@example.com',token:'fake',expiry:'2030-01-01'}));
 google=createGoogleTools({HERMES_HOME:DATA,homeOf:()=>DATA,now,fetchImpl:async(url,req)=>{
  calls.push([new URL(url).pathname,JSON.parse(req.body)]);return {ok:true,status:200,json:async()=>({id:'receipt'})}}});
 const mail={id:'a3',do:'send',app:'google',tool:'google_gmail',
  args:{action:'send',to:'pat@example.com',subject:'Order',body:'{a2.text}',draft_id:'older-draft'}};
 const id=await on(spec([write,ask,mail]),/gmail|draft_id|a3/i);
 if(!id)return;
 await event(msg('one','Order?'));
 const [r]=await store.openRuns();assert.equal(r.ask.text,'Original');
 await go(id,'/runs/'+r.id+'/answer',{step:'a2',choice:'yes',text:'Edited'});await F.tick();
 assert.deepEqual(calls.filter(([path])=>path.endsWith('/drafts/send')),[])});

test('a failed save of the agent handoff cannot cause a later duplicate',async t=>{
 let full=true,blocked=0;
 const failWrite=(p,text)=>{if(full&&p.includes('/open/')&&text.includes('"turn":"agent"')){blocked++;return true}};
 const {F,on,sent}=app(t,{failWrite,wireOptions:{turn:{limit:0}}});
 const read={id:'a1',do:'look',reads:[{app:'google',tool:'google_sheets',as:'sheet',args:{action:'read',spreadsheet:'orders',range:'A:B'}}]};
 await on(spec([read,reply]));
 const who=await F.turn(agent,msg('one','Hi'));full=false;
 await F.tick();assert.ok(blocked>0);assert.equal(Number(who==='agent')+sent.length,1,JSON.stringify({who,sent}))});

test('a rename during a scheduled sheet read does not lose today’s ready rows',async t=>{
 const entered=Promise.withResolvers(),release=Promise.withResolvers();
 let calls=0;
 const bridge=async()=>{if(++calls===1){entered.resolve();await release.promise}
  return result('Orders (2 rows):\n[["ID","State"],["order-a","Ready"]]')};
 const {on,F,now,say,go,sent}=app(t,{bridge});
 const rows={id:'s1',on:'rows',app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'orders',range:'A:B'},
  key:'ID',at:['02:00'],where:{eq:['start.data.State','Ready']}};
 const id=await on(spec([{id:'a1',do:'send',app:'slack',to:'#sales',text:'{start.id}'}],{tz:'UTC',starts:[rows]}));
 const due=F.tick();await entered.promise;
 await say({action:'change',id,ops:[{op:'set',at:'flow',key:'name',value:'Ready orders'}]});
 await go(id,'/save',{base:1});release.resolve();await due;
 for(let i=0;i<10;i++){now.add(60000);await F.tick()}
 assert.deepEqual(sent.map(x=>x.text),['order-a'])});

test('Test Without Sending does not launch a worker with live write tools',async t=>{
 const launches=[];
 const wireOptions={rq:{slot:async()=>({})},usage:async()=>({output:12}),config:async()=>({mcp_servers:{notion:{tools:{include:['create_page']}}}})};
 const {say,F}=app(t,{wireOptions});
 // Capture what the supervisor would receive. No CLI or other process runs.
 t.mock.method(children,'spawn',(bin,args)=>{
  launches.push(args[args.indexOf('-t')+1]);
  const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough()});
  queueMicrotask(()=>{child.stdout.end('{"saved":true}');child.emit('close',0)});
  return child});
 syncBuiltinESMExports();
 const work={id:'a1',do:'agent',mode:'work',tools:['notion'],job:'Create the order page.',reads:['start.text'],gives:{saved:{type:'yesno'}}};
 const {flow:id}=await say({action:'draft',flow:spec([work])});
 const trial=JSON.parse((await F.say.call(agent,{action:'test',id})).text);
 assert.deepEqual(launches,[],JSON.stringify({launches,run:trial.run,note:trial.note}))});


test('a changed text is the text everywhere behind the question: in another send, in a list and in a check',async t=>{
 const {F,on,store,go,sent}=app(t);
 const id=await on(spec([write,ask,{id:'a3',do:'if',test:{has:['a1.reply','free']},then:[{id:'a4',do:'send',app:'slack',to:'#team',text:'Look: {a1.reply}'}]},{...reply,text:'{a1.reply}'}]));
 await F.turn(agent,msg('one','Hi'));const [r]=await store.openRuns();
 await go(id,'/runs/'+r.id+'/answer',{step:ask.id,choice:'yes',text:'It is free'});await F.tick();
 assert.deepEqual(sent.map(x=>[x.platform,x.text]),[['slack','Look: It is free'],['telegram','It is free']]);
 assert.equal((await store.runs(id))[0].steps.a1.out.reply,'Original','what the agent wrote first stays in the history')});

test('the flow that goes first answers, the other one does the rest of its work, also through a restart',async t=>{
 const {F,on,store,sent}=app(t),team=(id,text)=>({id,do:'send',app:'slack',to:'#team',text});
 await on(spec([reply,team('a8','first')],{name:'Fast'}));
 const slow=await on(spec([{id:'a1',do:'wait',minutes:1},team('a7','later'),{...reply,text:'Follow up'}],{name:'Follow up'}));
 const asks=await on(spec([write,ask,yes,team('a8','second')],{name:'Asks'}));
 assert.equal(await F.turn(agent,msg('one','Hi')),'flow');await F.tick();
 assert.deepEqual(sent.filter(x=>x.platform==='telegram').map(x=>x.text),['Thanks']);
 assert.equal((await store.openRuns()).some(r=>r.state==='asked'),false,'nobody is asked about a second answer');
 const [late]=(await store.runs(asks)).concat(await store.openRuns()).filter(r=>r.flow===asks);assert.match(late.why,/Another flow answered/);
 assert.ok((await store.openRuns()).some(r=>r.flow===slow),'a follow-up after a wait is its own message')});

test('some of a customer’s messages are answered: only the others are left for the agent',async t=>{
 const {F,on,now,event}=app(t);await on(spec([{id:'a1',do:'if',test:{has:['start.text','hours']},then:[{...reply,text:'Nine to five'}]}]));
 const ask=(...ids)=>F.lineTurn(agent,'628000000001',now()-5000,false,ids);
 for(const [id,text] of [['m1','Hours?'],['m2','And shipping?'],['m3','Hours on Sunday?']])await event(msg(id,text,'whatsapp','628000000001'));
 assert.deepEqual([await ask('m1'),await ask('m2'),await ask('m1','m2','m3'),await ask('m1','m3'),await ask('m1','unknown')],['flow','agent',['m2'],'flow',['unknown']])});

test('a saved key is named before a flow is turned on or saved, and a test never takes it somewhere new',async t=>{
 const web=createFlowWeb({lookup:async()=>['203.0.113.34'],keyOf:async()=>'fake-test-value',request:async()=>({status:200,body:'{}'})});
 const {say,go,on}=app(t,{wireOptions:{web}}),read={id:'a1',do:'look',reads:[{app:'web',tool:'get',args:{url:'https://shop.example/status',key:'SHOP_KEY'},as:'site'}]};
 const {flow:id}=await say({action:'draft',flow:spec([read,reply])});
 const seen=await go(id);assert.deepEqual(seen.risks.map(x=>[x.kind,x.text]),[['key','The saved key SHOP_KEY goes to shop.example']]);
 const t1=await go(id,'/test',{});assert.match(JSON.stringify(t1.fixes),/does not take the saved key SHOP_KEY to shop\.example before the flow is saved/);
 await go(id,'/save',{mark:seen.flow.mark});assert.deepEqual((await go(id)).risks,[]);assert.equal((await go(id,'/test',{})).trial.sends.length,1);
 const {flow:sheet}=await say({action:'draft',flow:spec([{id:'a1',do:'send',app:'slack',to:'#sales',text:'{start.id}'}],{starts:[{id:'s1',on:'rows',app:'web',tool:'get',args:{url:'https://new.example/rows',key:'SHOP_KEY'},key:'ID'}]})});
 assert.match(JSON.stringify(await go(sheet,'/test',{})),/the saved key has not been used at this address yet/)});

test('a script runs in a test only when it knows about tests, and what is left out is said',async t=>{
 const cmds=[],config=async()=>({terminal:{ssh_user:'ag-donna'}}),knows={v:false};
 const execFile=(bin,args,opts,done)=>({stdin:{on(){},end(){cmds.push(args.at(-1));if(knows.v)done(null,'{"total":7}','');else done({code:88},'','')}}});
 const {say,go}=app(t,{wireOptions:{config,execFile}});
 const {flow:id}=await say({action:'draft',flow:spec([{id:'a1',do:'script',run:'python3 flows/check.py',with:{},gives:{total:{type:'number',min:0,max:10}}},{...reply,text:'Total {a1.total}'}])});
 const out=await go(id,'/test',{});assert.match(cmds[0],/grep -qs AQEELOS_FLOW_TRY -- 'flows\/check\.py' \|\| exit 88; AQEELOS_FLOW_TRY=1 /);
 assert.deepEqual([out.trial.sends[0].text,out.at.a1.text],['Total 5','Left out of the test']);assert.match(out.state.text,/left out, with example values/);
 knows.v=true;assert.equal((await go(id,'/test',{})).trial.sends[0].text,'Total 7')});
