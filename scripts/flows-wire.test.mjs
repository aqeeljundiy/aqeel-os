// Every boundary is a fake. Even the process group tests start a local stand-in with its own empty home.
import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,readFile,stat,rm,mkdir,readdir} from 'node:fs/promises';
import {execFileSync,spawn} from 'node:child_process';
import path from 'node:path';
import {createFlowWire} from '../app/flows-wire.mjs';
import {createFlowWeb} from '../app/flows-web.mjs';
import {FlowFault,checkFlow} from '../app/flows-shape.mjs';
import {GOOGLE_TOOLS} from '../app/google-tools.mjs';
import {DOWN,NIGHT} from './fixtures/flows/flows.mjs';
import {app,temp,until,called,cfg,a} from './fixtures/flows/app.mjs';

const webUrl='https://example.com/check',host='203.0.113.10';
const ctx={flow:{agent:a,starts:[],steps:[]},scope:{start:{name:'Pat',contact:'333'}},key:'run_1:a1'},dry={...ctx,dry:true};
const send=(args,tool='create_page',app='notion')=>({id:'a1',do:'send',app,tool,args});
const look=(tool,args={},app='notion')=>({do:'look',reads:[{tool,app,args,as:'found'}]});
const schema={type:'object',required:['parent'],properties:{parent:{type:'string'},title:{type:'string'},kind:{enum:['Pat']}}};
const wire=(DATA,o={})=>createFlowWire({DATA,HERMES_HOME:DATA,live:true,exists:async x=>x===a||x==='default',locked:async()=>false,config:async()=>cfg,
 schemas:async()=>[{name:'create_page',inputSchema:schema},{name:'list_pages',input_schema:schema},{name:'fetch',annotations:{readOnlyHint:false}}],
 googleTools:{TOOLS:GOOGLE_TOOLS},bridge:{call:()=>assert.fail('Unexpected call')},...o});
const fails=(reason,pattern)=>e=>e instanceof FlowFault&&e.reason===reason&&(!pattern||pattern.test(e.message));
test('try first checks cached tools, required and unknown arguments, per-agent exclusions and read-only actions before making any call',async t=>{
 const DATA=await temp(t),calls=[],asked=[],bridge={call:async(...x)=>{(x[1].op==='list'?asked:calls).push(x);return called('ok')}},w=wire(DATA,{bridge}),run=s=>w.steps.run(s,dry);
 for(const step of [send({}),look('list_pages')])await assert.rejects(run(step),fails('value',/^Notion needs to know under which page\.$/));
 await assert.rejects(run(send({parent:'p',other:'x'})),fails('value',/other/));
 await assert.rejects(run(send({parent:'p'},'missing')),fails('missing'));
 await assert.rejects(run(send({},'create','disabled')),fails('access'));
 await assert.rejects(run(send({},'create','aqeelos-notify')),fails('access'));
 await assert.rejects(run(send({},'bad','google')),fails('missing'));
 await assert.rejects(run(send({action:'invalid'},'google_sheets','google')),fails('value'));
 for(const op of [look('create_page',{parent:'p'}),look('fetch'),look('list_pages',{action:'delete'}),look('google_gmail',{action:'send'},'google')])
  await assert.rejects(run(op),fails('value'));
 for(const tools of [{exclude:['create_page']},{include:['another']}]){
  const v=wire(DATA,{config:async()=>({mcp_servers:{notion:{tools}}}),bridge});
  await assert.rejects(v.steps.run(send({parent:'p'}),dry),fails('access'))}
 await run(send({parent:'p',kind:'{start.name}'}));assert.equal(calls.length,0);
 assert.deepEqual(asked,[[a,{op:'list',server:'notion'}]],'it only asks the app whether it is there');
 await run(look('list_pages',{parent:'p'}));assert.equal(calls.length,1);assert.equal(calls[0][1].once,undefined);
 bridge._pool=new Map([[a+'|notion',{tools:['new_name']}]]);
 await assert.rejects(run(send({parent:'p'})),fails('missing'))});

test('writes go once and preserve early and unsure, complete uses the agent, model and effort, Google answers become whole lists',async t=>{
 const calls=[];let answer;
 const w=wire(await temp(t),{bridge:{call:async(...v)=>{calls.push(v);return answer}}});
 for(const early of [true,false]){
  answer={status:502,json:{ok:false,error:'no answer',unsure:!early,early}};
  assert.deepEqual(await w.call(a,{server:'notion',tool:'create_page',once:true}),answer);
  await assert.rejects(w.steps.run(send({parent:'p'}),ctx),e=>e instanceof FlowFault&&e.safe===early&&e.retry===early);
  const [agent,body]=calls.at(-1);assert.equal(body.once,true);assert.equal(agent,a);assert.equal(body.tool,'create_page')}
 assert.equal(calls.length,4);
 answer=called('hello');const complete={model:'small',think:'high',prompt:'say hello',max_out:800};
 assert.equal((await w.complete(a,complete)).text,'hello');assert.deepEqual(calls.at(-1),[a,{...complete,op:'complete'}]);
 const sheets={app:'google',tool:'google_sheets',args:{action:'read'}},mail={app:'google',tool:'google_gmail',args:{action:'search'}};
 answer=called('Quotes!A1:B3 (2 rows):\n[["Quote","Name"],["Q1","A"]]');assert.deepEqual(await w.read(a,sheets),[['Quote','Name'],['Q1','A']]);
 answer=called('Quotes (3 rows):\n[["Quote"],["Q1"]]');await assert.rejects(w.read(a,sheets),FlowFault);
 answer=called('2 messages in test@example.com (more match; narrow the search):\n- id m1 · Today · from A · Subject · unread\n  Hello\n- id m2 · Earlier · from B · Two\n  Body');
 assert.deepEqual(await w.read(a,mail),[{id:'m1',date:'Today',from:'A',subject:'Subject',unread:true,snippet:'Hello'},{id:'m2',date:'Earlier',from:'B',subject:'Two',unread:false,snippet:'Body'}]);
 answer=called('No messages match "query" in test@example.com.');assert.deepEqual(await w.read(a,mail),[]);
 answer=called('2 messages in test@example.com:\n- id m1 · Today · from A · Subject · unread\n  Hello');await assert.rejects(w.read(a,mail),FlowFault);
 answer=called('',{results:[{id:1}]});assert.deepEqual(await w.read(a,{app:'notion',tool:'list_pages',args:{}}),[{id:1}])});

test('a monitor gets the actual down status, a web try checks fixed public address and key without a POST',async t=>{
 const sent=[];let status=503;
 const web=createFlowWeb({lookup:async()=>[host],request:async x=>{sent.push(x);if(!status)throw Error('closed');return {status,body:'offline'}}});
 const w=wire(await temp(t),{web}),step=checkFlow(DOWN).flow.steps[0];
 for(status of [503,0])assert.deepEqual((await w.steps.run(step,ctx)).out.site,{ok:false,status,body:status?'offline':''});
 await w.steps.run(send({url:webUrl,json:{x:'{start.name}'}},'post','web'),dry);
 for(const args of [{url:'http://127.0.0.1'},{url:webUrl,key:'NEEDED'},{url:webUrl,body:'wrong'},{url:webUrl+'/{start.name}'},{url:webUrl,key:'{start.name}'}])
  await assert.rejects(w.steps.run(send(args,'post','web'),dry),FlowFault);
 await assert.rejects(w.steps.run(look('post',{url:webUrl},'web'),dry),FlowFault);
 assert.deepEqual(sent.map(x=>x.method),['GET','GET'])});
test('web rechecks all addresses on every hop, shields credentials, bounds input and output and never repeats a lost write',async()=>{
 const sent=[];let ips=[host],answer,lookups=0;
 const web=createFlowWeb({lookup:async()=>{lookups++;return ips},keyOf:async()=> 'private-value',request:async q=>{sent.push(q);return answer(q)}});
 const post=(args={},timeout)=>web(a,{tool:'post',arguments:{url:webUrl,...args},timeout}),get=(url,extra={})=>web(a,{tool:'get',arguments:{url,...extra}});
 for(const ip of ['127.1','[::ffff:7f00:1]','[64:ff9b::7f00:1]','[2002:7f00:1::]','[fe80::1]','[fc00::1]',...[[224,0,0,10],[198,18,1,2],[198,19,1,2],[100,64,2,2],[100,127,2,2],[192,88,99,1],[192,0,0,8],[240,0,0,1]].map(x=>x.join('.')),'0.1.2.3','169.254.169.254','0177.1','0x7f000001'])
  assert.equal((await get('http://'+ip+'/')).json.ok,false,ip);
 ips=[host,'192.168.1.3'];assert.equal((await get(webUrl)).json.ok,false);assert.equal(sent.length,0);
 ips=[host];answer=()=>{ips=['10.0.0.1'];return {status:302,headers:{location:'/next'}}};
 assert.equal((await get(webUrl)).json.ok,false);assert.equal(sent.length,1);assert.equal(lookups,3);assert.equal(sent[0].address,host);
 ips=[host];answer=()=>({status:301,headers:{location:'https://other.example/'}});assert.equal((await get(webUrl,{key:'SHOP_KEY'})).json.ok,false);assert.equal(sent.length,2);
 assert.equal((await post({key:'SHOP_KEY'})).json.unsure,true);assert.equal(sent.length,3);
 answer=()=>({status:200,body:'{"nested":["private-value"]}'});
 const reply=await post({form:{q:'a b'},key:'SHOP_KEY',headers:{cookie:'unsafe',Host:'bad',authorization:'other',accept:'text/plain','x-request-id':'a\r\nb'}});
 assert.ok(!JSON.stringify(reply).includes('private-value'));const req=sent.at(-1);
 assert.deepEqual(req.headers,{accept:'text/plain',authorization:'Bearer private-value','content-type':'application/x-www-form-urlencoded'});assert.equal(req.body,'q=a+b');
 assert.equal((await post({json:'a'.repeat(2000001)})).json.ok,false);assert.equal(sent.length,4);
 answer=()=>({status:200,body:'b'.repeat(2000001)});assert.equal((await post()).json.unsure,true);
 answer=()=>new Promise(()=>{});assert.equal((await post({},.03)).json.unsure,true);
 answer=()=>{throw Object.assign(Error('no'),{code:'ECONNREFUSED'})};assert.equal((await post()).json.early,true);
 assert.equal(sent.length,7)});

test('scripts use the existing per-agent user, lock and timeout, only stdin carries values, no fallback on a failed remote execution',async t=>{
 const DATA=await temp(t),calls=[],input=[];
 const execFile=(bin,args,opts,cb)=>{calls.push({bin,args,opts});return {stdin:{on(){},end:s=>{input.push(s);cb(null,'{"ok":true}','')}}}};
 const w=wire(DATA,{execFile,WORK:DATA});
 const spec={run:'python3 -I flows/job.py',timeoutSec:30,dry:true,input:'{"x":"$(false)"}'};
 await w.script(a,spec);assert.equal(calls[0].bin,'ssh');assert.equal(calls[0].args.at(-2),'ag-donna@127.0.0.1');
 assert.match(calls[0].args.at(-1),/AQEELOS_FLOW_TRY=1 flock -w 300 -E 75 \.aqeelos-event-hooks\.lock timeout -k 5 30 python3 -I flows\/job.py$/);
 assert.equal(calls[0].opts.timeout,390000);assert.doesNotMatch(JSON.stringify(calls),/false/);assert.deepEqual(input,[spec.input]);
 for(const run of ['python3 ../other.py','a.py; echo bad','bash -c true','python3 -I','/root/x'])await assert.rejects(w.script(a,{...spec,run}),FlowFault);
 for(const config of [async()=>({}),async()=>({terminal:{ssh_user:'ag-someone'}})])await assert.rejects(wire(DATA,{config,execFile}).script(a,spec),fails('access'));
 assert.equal(calls.length,1);
 const local=wire(DATA,{WORK:DATA,config:async()=>({}),execFile});
 await local.script('default',{...spec,dry:false});assert.equal(calls.at(-1).bin,'bash');assert.doesNotMatch(calls.at(-1).args.at(-1),/FLOW_TRY/);
 let n=0;
 const liar=wire(DATA,{config:async()=>({terminal:{ssh_user:'ag-default'}}),execFile:(bin,args,opts,cb)=>({stdin:{on(){},end(){n++;cb({code:1},'','this agent has no own user')}}})});
 assert.equal((await liar.script('default',spec)).ok,false);assert.equal(n,1)});
test('the owner is resolved per agent without a first-recipient fallback, and uncertain delivery never moves to another channel',async t=>{
 const calls=[],DATA=await temp(t);let ids=['22'],unsure=false;
 const w=wire(DATA,{users:{agentOwner:()=> 'member'},policy:async()=>({owner:{telegram:'11'},teams:[{members:[{app:'member',telegram:ids}]}]}),
  relay:{sendAs:async(...q)=>{calls.push(q);if(unsure)throw Object.assign(Error('lost'),{unsure:true});return {ok:true}}},
  kirimdev:{lines:async()=>({[a]:{}}),_state:async()=>({recent:{'donna|444':15}}),reply:async(...q)=>{calls.push(q);if(unsure)throw Error('lost');return [{id:'m4'}]}}});
 const msg={platform:'telegram',text:'Hello',key:'r1',to:'me'};
 assert.equal((await w.channel(a,msg)).id,'r1');assert.deepEqual(calls[0],[a,a,'telegram','Hello','22',{by:'agent',quiet:true}]);
 ids=[];await assert.rejects(w.channel(a,msg),fails('access'));ids=['44','55'];await assert.rejects(w.channel(a,msg),fails('access'));
 const wa={...msg,platform:'whatsapp',to:'+444'};assert.equal((await w.channel(a,wa)).id,'m4');assert.equal(await w.lastFrom(a,'whatsapp','+444'),15);
 assert.deepEqual(calls[1],[a,'+444','Hello']);unsure=true;
 for(const platform of ['whatsapp','telegram'])await assert.rejects(w.steps.run({do:'send',app:platform,to:'+444',text:'Test'},ctx),e=>e instanceof FlowFault&&!e.safe&&!e.retry);
 assert.equal(calls.length,4);
 await w.remember(a,{platform:'telegram',contact:'333'});assert.ok(await w.lastFrom(a,'telegram','333'));assert.equal(await w.lastFrom(a,'telegram','334'),undefined);
 assert.ok(!(await readFile(path.join(DATA,'flows','contacts.json'),'utf8')).includes('"333"'))});

const job={prompt:'Only the facts',model:'myprovider::small',think:'high',tools:['web','notion'],maxTokens:9000,timeoutSec:5};
test('no send, launch, completion, web call, read or probe outside live or while paused, and no crossing to a copy',async t=>{
 const DATA=await temp(t),calls=[];
 for(const o of [{live:false},{paused:()=>true},{exists:async()=>false}]){
  const w=wire(DATA,{...o,bridge:{call:async()=>calls.push('call')},web:async()=>calls.push('web'),execFile:()=>calls.push('script'),relay:{sendAs:()=>calls.push('relay')},rq:{slot:()=>calls.push('job')}});
  for(const act of [()=>w.call(a,{server:'web'}),()=>w.complete(a,{}),()=>w.script(a,{}),()=>w.channel(a,{platform:'telegram'}),()=>w.work(a,job),()=>w.steps.run(look('list_pages'),dry)])
   await assert.rejects(act(),FlowFault);
  assert.equal(await w.steps.probe(send({action:'append',range:'A:B',spreadsheet:'sheet',values:[[1]]},'google_sheets','google'),ctx),'unknown')}
 for(const id of ['donna--copy','../donna','',null])await assert.rejects(wire(DATA,{exists:async()=>true}).call(id,{server:'notion'}),fails('access'));
 assert.equal(calls.length,0)});

test('a lock or a failed lock check forbids scripts, unsafe work and web keys even in a try, before any outside call',async t=>{
 const DATA=await temp(t),calls=[];
 for(const locked of [async()=>true,async()=>{throw Error('bad status')},async()=>undefined]){
  const w=wire(DATA,{locked,web:async()=>calls.push('web'),execFile:()=>calls.push('process'),rq:{slot:async()=>calls.push('slot')}});
  for(const c of [ctx,dry]){
   for(const s of [{do:'script',run:'flows/a.py'},send({url:webUrl,key:'SHOP_KEY'},'post','web'),look('get',{url:webUrl,key:'SHOP_KEY'},'web')])
    await assert.rejects(w.steps.run(s,c),fails('access',/locked to safe tools/))}
  for(const tool of ['terminal','file','computer_use','code_execution'])
   await assert.rejects(w.work(a,{...job,tools:['web',tool]}),fails('access',/locked to safe tools/));
  await assert.rejects(w.call(a,{server:'web',tool:'get',arguments:{url:webUrl,key:'SHOP_KEY'}}),fails('access'))}
 assert.deepEqual(calls,[])});
test('a work step cannot add a default, unknown, disabled, private or injected toolset, or bypass a queue that is full',async t=>{
 const DATA=await temp(t),calls=[];
 const w=wire(DATA,{config:async()=>({...cfg,agent:{disabled_toolsets:['file']}}),rq:{slot:async(...args)=>{calls.push(args);return {skipped:true}}}});
 for(const tool of ['file','all','default','mcp','not-mine','disabled','aqeelos-notify','web,terminal','*','--ignore-rules','-t','web\nfile'])
  await assert.rejects(w.work(a,{...job,tools:[tool]}),FlowFault);
 assert.equal(calls.length,0);await assert.rejects(w.work(a,job),fails('busy'));assert.equal(calls.length,1);
 const changed=wire(DATA,{locked:async()=>calls.length>1,rq:{slot:async()=>{calls.push([]);return {}}}});
 await assert.rejects(changed.work(a,{...job,tools:['terminal']}),fails('access'));assert.equal(calls.length,2)});

// The timeout stand-in records its arguments and execs the fake CLI. No real CLI, model, tools or user profile.
async function cli(t){
 const home=await temp(t),bin=path.join(home,'run'),timeoutBin=path.join(home,'limit'),HERMES_HOME=path.join(home,'state');
 await mkdir(path.join(HERMES_HOME,'profiles',a),{recursive:true});
 await writeFile(timeoutBin,'#!/bin/sh\nprintf "%s %s\\n" "$2" "$3" > limit-args\nshift 3\nexec "$@"\n',{mode:0o700});
 await writeFile(bin,'#!/usr/bin/python3 -I\n'+String.raw`import json,os,sqlite3,subprocess,sys,time
from pathlib import Path
args=sys.argv[1:]
file=Path(args[args.index("--query-file")+1])
text=file.read_text()
usage=12500 if 'expensive' in text else 30
db=sqlite3.connect('state/profiles/donna/state.db')
db.executescript("create table sessions(id,model,source,started_at,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,estimated_cost_usd); create table messages(session_id,role,content);")
db.execute("insert into sessions values(1,'small','tool',?,?,2,3,4,0)",(time.time(),usage))
db.execute("insert into messages values(1,'user',?)",(text,))
db.execute("insert into sessions values(2,'other','tool',?,900000,0,0,0,0)",(time.time()+1,))
db.execute("insert into messages values(2,'user','another run')")
bg=None
if 'sleep' in text:
    bg=subprocess.Popen([sys.executable,'-c','import time; time.sleep(12)'])
Path('received').write_text(json.dumps(dict(pid=os.getpid(),bg=bg and bg.pid,args=args,text=text,mode=file.stat().st_mode&511,home=os.environ['HOME'])))
db.commit()
if bg: time.sleep(12)
print('{"answer":"OK"}')
`,{mode:0o700});
 const args={home,bin,timeoutBin,HERMES_HOME,checkMs:90},queue=[];
 const w=wire(home,{...args,rq:{slot:async kind=>{queue.push(kind);return {}}}});
 const received=()=>readFile(path.join(home,'received'),'utf8').then(JSON.parse);
 return {home,args,w,queue,received}}
function dead(pid){try{process.kill(pid,0);return false}catch(e){return e.code==='ESRCH'}}
const posix={skip:process.platform==='win32'&&'production work runs are POSIX process groups'};
test('fresh work uses a private query file, restricted tools, queue, model, effort, bounded turns and only this run’s actual tokens',posix,async t=>{
 const {home,w,queue,received}=await cli(t);
 const r=await w.work(a,{...job,timeoutSec:1000}),got=await received();
 assert.deepEqual(queue,['schedule']);assert.equal(got.home,home);assert.equal(got.mode,0o600);
 assert.deepEqual(got.args,['-p',a,'chat','--query-file',got.args[4],'-Q','--source','tool','--max-turns','5','-t','web,notion','-m','small','--provider','myprovider','--reasoning','high']);
 assert.equal((await readFile(path.join(home,'limit-args'),'utf8')).trim(),'5 900');
 assert.match(got.text,/^ISSUE flow-[a-f0-9]{28}\nOnly the facts$/);assert.equal(r.usage.total_tokens,39);
 assert.deepEqual(JSON.parse(r.text),{answer:'OK'});await assert.rejects(stat(got.args[4]),{code:'ENOENT'})});
for(const why of ['limit','timeout'])test('work stops the whole group at the '+why+' and returns actual usage',posix,async t=>{
 const {w,received}=await cli(t);
 const expensive=why==='limit',b={...job,prompt:expensive?'expensive sleep':'sleep',timeoutSec:expensive?5:2};
 await assert.rejects(w.work(a,b),e=>e instanceof FlowFault&&e.reason===why&&e.tokens===(expensive?12509:39)&&!e.safe);
 const got=await received();assert.ok(got.bg);await until(()=>dead(got.pid)&&dead(got.bg));await assert.rejects(stat(got.args[4]),{code:'ENOENT'})});
test('if the app disappears, its supervisor sees EOF and takes the fake CLI and child down',posix,async t=>{
 const {home,args,received}=await cli(t);
 const cfg={...args,DATA:home,live:true};
 const code="import {createFlowWire} from './app/flows-wire.mjs';const w=createFlowWire({..."+JSON.stringify(cfg)+",config:async()=>({}),exists:async()=>true,rq:{slot:async()=>({})}});await w.work('donna',"+JSON.stringify({...job,prompt:'sleep',tools:['web'],timeoutSec:10})+");";
 const app=spawn(process.execPath,['--input-type=module','-e',code],{stdio:'ignore'});t.after(()=>{if(app.exitCode===null&&!app.killed)app.kill()});
 const got=await until(()=>received().catch(()=>null));app.kill('SIGKILL');await until(()=>dead(got.pid)&&dead(got.bg));await assert.rejects(stat(got.args[4]),{code:'ENOENT'})});

const msg={platform:'telegram',id:'11',contact:'22',chat:'33',name:'Pat',text:'Hello customer'};
const reply={name:'Reply',starts:[{on:'event',event:'message.in',platform:'telegram',chat:'33'}],
 steps:[{id:'a1',do:'ask',question:'Check first?',show:'start.text',edit:true},{id:'a2',do:'send',app:'telegram',to:'{start.contact}',text:'{a1.text}'}]};
test('with no flows there is no work on disk, an inactive copy cannot start, try, post or send even with a saved flow',async t=>{
 const R=await app(t);await R.F.resume();await R.F.tick();await R.F.event(a,{type:'message.in',data:msg});assert.deepEqual(await readdir(R.DATA),[]);
 assert.deepEqual(R.logs,[]);
 const S=await app(t,false),id=await S.on(reply);
 await S.F.resume();await S.F.tick();assert.deepEqual(S.F.channels(a),[]);
 assert.equal(await S.F.message(a,msg),false);assert.equal(await S.F.event(a,{type:'message.in',data:msg}),false);
 assert.equal((await S.http(id,'/test',{})).status,403);
 assert.equal((await S.F.say.call(a,{action:'test',id})).isError,true);assert.equal(S.sent.length,0);
 assert.deepEqual(await S.store.openRuns(),[]);assert.equal((await S.open()).length,0)});
test('message → immediate question → restart → edited reply, one question in Needs you and no customer text in it',async t=>{
 const R=await app(t),id=await R.on(reply);
 assert.deepEqual(R.F.channels(a),['telegram']);assert.deepEqual(R.F.channels('someone'),[]);
 assert.deepEqual((await R.go(null,'?chat=c1')).flows.map(f=>[f.agent,f.chat,f.here]),[[a,'c1',true]]);
 assert.equal((await R.go(id)).flow.chat,'c1');
 for(const data of [{...msg,chat:'12'},{...msg,platform:'whatsapp'},{...msg,id:''}])assert.equal(await R.F.message(a,data),false);
 await writeFile(path.join(R.DATA,'ESTOP'),'');assert.equal(await R.F.message(a,msg),false);assert.deepEqual(R.F.channels(a),[]);await rm(path.join(R.DATA,'ESTOP'));
 // told without waiting for the answer: an engine that cannot hold a message. The agent answers then, never both, and the panel says so
 assert.equal(await R.F.message(a,{...msg,id:'10'}),true);await until(async()=>(await R.store.runs(id)).length);assert.equal((await R.open()).length,0);
 assert.deepEqual((await R.go(id)).risks.find(x=>x.kind==='double'),{at:'s1',kind:'double',label:'Donna still answers here',text:'Donna still answers here, so this flow does not write back yet. It starts to after the next update of the engine'});
 assert.equal(await R.F.turn(a,msg),'flow');assert.equal(await R.F.message(a,msg),false);
 const q=await until(async()=>(await R.open())[0]);assert.ok(q.options[0].go.endsWith('/'+id));assert.doesNotMatch(JSON.stringify(q),/Hello customer|Pat/);
 assert.equal(R.sent.length,0);await R.boot();assert.equal((await R.open()).length,1);
 const v=await R.go(id);assert.equal(v.asks.length,1);assert.equal(v.asks[0].text,msg.text);
 assert.deepEqual(v.risks,[]);assert.equal(v.starts[0].note,'Donna answers only when this flow does not');
 const answer='/runs/'+v.asks[0].run+'/answer';
 await R.go(id,answer,{step:'a1',choice:'yes',text:'Edited'});await until(()=>R.sent.length);
 assert.deepEqual(R.sent[0].slice(0,5),[a,a,'telegram','Edited','22']);assert.equal((await R.open()).length,0);
 assert.equal((await R.http(id,answer,{choice:'yes'})).status,400,'which question is always said');assert.equal((await R.http(id,answer,{step:'a1',choice:'yes'})).status,409);await R.F.tick();
 await R.go(id,'/on',{on:false});assert.deepEqual(R.F.channels(a),[]);assert.equal(await R.F.message(a,{...msg,id:'12'}),false);
 assert.equal(R.sent.length,1);assert.deepEqual(R.logs,[])});
test('uncertain stays uncertain across restart until a person checks, then only an explicit Send Now retries',async t=>{
 for(const choice of ['Already Sent','Send Now']){
  let sends=0;
  const R=await app(t,true,{relay:{sendAs:async()=>++sends===1?{unsure:true}:{ok:true}}});
  const id=await R.on({...reply,steps:[{id:'a1',do:'send',app:'telegram',to:'{start.contact}',text:'Thanks'}]});
  assert.equal(await R.F.turn(a,msg),'flow');await until(async()=>(await R.open()).length);await R.boot();assert.equal(sends,1);
  const v=await R.go(id),ask=v.asks[0];assert.deepEqual(ask.options,['Already Sent','Send Now']);assert.equal((await R.open()).length,1);
  const url='/runs/'+ask.run+'/answer';
  assert.equal((await R.http(id,url,{step:'other',choice})).status,400);assert.equal(sends,1);
  await R.go(id,url,{step:ask.step,choice});await until(async()=>(await R.store.getRun(id,ask.run)).state==='done');
  await R.F.tick();assert.equal(sends,choice==='Send Now'?2:1);assert.equal((await R.open()).length,0)}});
test('a lost connection opens just one cause, even after restart, and removing the flow clears it',async t=>{
 let answer={status:401,json:{ok:false,error:'Sign in again'}};const lost=answer;
 const R=await app(t,true,{agentOps:{tools:{call:async()=>answer}}}),f={...reply,steps:[send({action:'write',range:'A1',spreadsheet:'sheet',values:[['hi']]},'google_sheets','google')]};
 // signed out already: it says so when somebody turns it on, and the first customer is not the one who finds out
 const early=await R.draft(f);await R.go(early,'/save',{});const no=await R.http(early,'/on',{on:true});
 assert.equal(no.status,400);assert.match(no.body.error,/^Google Sheets signed out\. Sign in again/);await R.go(early,'/remove',{});
 answer=called('1 tab:\n- Sheet1 · sheetId 0');f.steps[0].args.spreadsheet='other';const id=await R.on(f);answer=lost;
 await R.F.message(a,msg);await until(async()=>(await R.open()).length);
 await R.F.message(a,{...msg,id:'12'});await R.F.tick();await R.boot();assert.equal((await R.open()).length,1);
 await R.go(id,'/remove',{});assert.equal((await R.open()).length,0);assert.deepEqual(R.F.channels(a),[]);await R.F.tick()});
test('a draft creates an address for an unconnected app, saves only a web key name and resolves it for the correct agent',async t=>{
 const reads=[],sent=[],web=createFlowWeb({lookup:async()=>[host],keyOf:async(...args)=>{reads.push(args);return 'fake-value'},request:async req=>{sent.push(req);return {status:200,body:'{"id":"1"}'}}});
 const R=await app(t,true,{wireOptions:{exists:async()=>true,web}});
 await writeFile(path.join(R.DATA,'agent-setup.json'),'{}');
 const f={name:'Call',starts:[{on:'webhook',app:'unknown'}],steps:[send({url:webUrl,json:{text:'{start.text}'},key:'SHOP_KEY'},'post','web')]};
 const id=await R.draft(f,'hidden'),hookFile=path.join(R.DATA,'flows','hooks.json'),hooks=JSON.parse(await readFile(hookFile,'utf8'));
 const token=hooks[id+'/s1'].token,view=await R.go(id);
 assert.equal(view.flow.chat,null);assert.equal(view.needs.find(x=>x.state==='waiting').button.address,'https://app.example/hooks/flow/'+id+'/s1/'+token);
 assert.equal((await R.go(id,'/card')).flow,id);
 await R.go(id,'/save',{});await R.go(id,'/on',{on:true});
 const raw=Buffer.from('{"id":"one","text":"Welcome"}');
 const rotated=await R.go(id,'/rotate',{sid:'s1'}),secret=rotated.address.split('/').at(-1);
 await R.F.hook(id,'s1',token,{raw});assert.equal(sent.length,0);
 await R.F.hook(id,'s1',secret,{raw});await until(()=>sent.length);await R.F.tick();
 assert.deepEqual(reads,[[a,'SHOP_KEY']]);assert.equal(sent[0].headers.authorization,'Bearer fake-value');
 const saved=await readFile(path.join(R.DATA,'flows','flows.json'),'utf8');assert.doesNotMatch(saved,new RegExp('fake-value|'+token+'|'+secret));
 assert.deepEqual(R.logs,[])});
test('schedule subscriptions add just the watched job without disturbing the existing list',async t=>{
 const R=await app(t),id=await R.on({...NIGHT,starts:[{on:'event',event:'schedule.finished',after:'reports'}],steps:[{id:'a1',do:'send',app:'telegram',to:'me',text:'Done'}]});
 assert.deepEqual(await R.F.watched({donna:['other']}),{donna:['other','reports']});
 assert.equal(await R.F.event(a,{type:'schedule.finished',data:{job:'wrong'}}),false);
 assert.equal(await R.F.event(a,{type:'schedule.finished',data:{job:'reports'}}),true);await until(()=>R.sent.length);await R.F.tick();
 await R.go(id,'/on',{on:false});assert.deepEqual(await R.F.watched({}),{})});
test('a stalled sheet read cannot hold back a different flow’s clock or start a second read', {timeout:5000},async t=>{
 const reading=Promise.withResolvers(),release=Promise.withResolvers();
 let calls=0,running=false,time=Date.parse('2027-01-02T10:54:55Z');   // the columns are looked at while it is written and the list when it is turned on, the clock reads on its own
 const R=await app(t,true,{now:()=>time,agentOps:{tools:{call:async()=>{if(!running)return called('No values in A:B.');calls++;reading.resolve();await release.promise;return called('No values in A:B.')}}}});
 const f={name:'Reminder',steps:[{id:'a1',do:'send',app:'telegram',to:'me',text:'Done'}]};
 await R.on({...f,starts:[{on:'rows',app:'google',tool:'google_sheets',args:{action:'read',range:'A:B',spreadsheet:'sheet'},key:'id',every:5}]});
 const scheduled=await R.on({...f,starts:[{on:'time',at:['11:00']}]});
 await until(()=>stat(path.join(R.DATA,'flows','starts')).catch(()=>null));
 time+=5*60000;running=true;const first=R.F.tick();await reading.promise;
 try{
  await until(async()=>stat(path.join(R.DATA,'flows','starts',scheduled+'-s1.json')).catch(()=>null));
  time+=5000;await R.F.tick();await until(()=>R.sent.length);assert.equal(calls,1);assert.equal(R.sent.length,1)}
 finally{release.resolve();await first;await R.F.tick()}});
test('a broken row source shows its fix on the start and one question through restart, both gone after recovery',async t=>{
 let answer={status:401,json:{ok:false,error:'Sign in again'}},time=Date.parse('2027-01-02T10:00:00Z');
 const R=await app(t,true,{now:()=>time,agentOps:{tools:{call:async()=>answer}}});
 const id=await R.on({name:'List',starts:[{on:'rows',app:'google',tool:'google_sheets',args:{action:'read',range:'A:B',spreadsheet:'sheet'},key:'id',every:5}],
  steps:[{id:'a1',do:'send',app:'telegram',to:'me',text:'Done'}]});
 await R.F.tick();await R.boot();const v=await R.go(id);
 assert.equal(v.state.tone,'bad');assert.equal(v.fixes.s1.button.act,'signin');assert.equal((await R.open()).length,1);
 time+=5*60000;answer=called('No values in A:B.');await R.F.tick();
 assert.equal((await R.open()).length,0);assert.equal((await R.go(id)).fixes.s1,undefined)});
test('signed in again: a waiting run and a start go on within a minute, not at their next try, and only on the change',async t=>{
 let time=Date.parse('2027-01-02T10:00:00Z'),signed=false,answer=()=>called('ok'),listed=0;const calls=[];
 const R=await app(t,true,{now:()=>time,agentOps:{tools:{call:async(_,x)=>{const act=x.args?.action??x.arguments?.action;calls.push(act);return answer(act)}}},
  connections:{list:async()=>{listed++;return {rows:[{kind:'google',id:'google',status:signed?'connected':'signin',users:[{id:a,level:'owner',signed}]}]}}}});
 const sheet={spreadsheet:'sheet',range:'A1'},steps=[{id:'a1',do:'send',app:'google',tool:'google_sheets',args:{...sheet,action:'write',values:[['hi']]}}];
 const late=(s,step={id:'a1',do:'send',app:'telegram',to:'me',text:'Done'})=>({name:'L',starts:[s],steps:[step]});
 await R.F.tick();assert.equal(listed,0,'nothing waits: nobody asks which apps are connected');
 const id=await R.on({...reply,steps});
 answer=()=>({status:401,json:{ok:false,error:'Sign in again'}});   // the list is read the moment its flow is turned on
 const rows=await R.on(late({on:'rows',app:'google',tool:'google_sheets',args:{...sheet,action:'read'},key:'id',every:5}));
 await R.F.message(a,msg);await until(async()=>(await R.store.get(id)).trouble);
 await R.F.tick();await until(async()=>(await R.open()).length===2);
 const before=calls.length;
 for(let i=0;i<3;i++){time+=31000;await R.F.tick()}
 assert.equal(calls.length,before,'still signed out: nothing is tried early');
 signed=true;answer=act=>called(act==='read'?'No values in A:B.':'Wrote 1 cells in A1.');time+=31000;await R.F.tick();await R.F.tick();
 await until(async()=>!(await R.store.openRuns()).length);await until(async()=>!(await R.open()).length);
 assert.equal(calls.length,before+2);assert.equal((await R.store.get(id)).trouble,null);assert.equal((await R.go(rows)).fixes.s1,undefined)});
test('connected a moment ago, signed out now: the app list and the step say the same, and a quick sign-in is noticed',async t=>{
 let time=Date.parse('2027-01-02T10:00:00Z'),signed=true,lost=false,listed=0;
 const R=await app(t,true,{now:()=>time,agentOps:{tools:{call:async()=>lost?{status:401,json:{ok:false,error:'Sign in again'}}:called('Wrote 1 cells in A1.')}},
  connections:{list:async()=>{listed++;return {rows:[{kind:'google',id:'google',status:signed?'connected':'signin',users:[{id:a,level:'owner',signed}]}]}}}});
 const id=await R.on({...reply,steps:[send({action:'write',range:'A1',spreadsheet:'sheet',values:[['hi']]},'google_sheets','google')]}),state=async()=>(await R.go(id)).needs.find(x=>x.app==='google');
 assert.equal((await state()).state,'connected');const before=(await R.go(id)).needText;lost=true;await R.F.message(a,msg);await until(async()=>(await R.store.get(id)).trouble);
 const n=await state();assert.equal(n.state,'signin');assert.equal(n.button.act,'signin');assert.notEqual((await R.go(id)).needText,before);
 signed=false;time+=31000;await R.F.tick();signed=true;lost=false;time+=31000;await R.F.tick();await R.F.tick();
 await until(async()=>!(await R.store.get(id)).trouble);assert.equal((await state()).state,'connected')});
test('the app answers again but does not confirm the write: the sign-in question ends, the one about that message stays',async t=>{
 let time=Date.parse('2027-01-02T10:00:00Z'),answer=called('ok');
 const R=await app(t,true,{now:()=>time,agentOps:{tools:{call:async()=>answer}}});
 const id=await R.on({...reply,steps:[send({action:'write',range:'A1',spreadsheet:'sheet',values:[['hi']]},'google_sheets','google')]});
 answer={status:401,json:{ok:false,error:'Sign in again'}};
 await R.F.message(a,msg);await until(async()=>(await R.open()).length);assert.equal((await R.store.get(id)).trouble.reason,'signin');
 answer=called('Something else.');time+=6*60000;await R.F.tick();
 await until(async()=>!(await R.store.get(id)).trouble);await until(async()=>(await R.open()).length===1);
 assert.match((await R.open())[0].question,/Check whether the message arrived/)});
test('a step an app cannot do is not drafted, saved or turned on, by an agent or by clicking',async t=>{
 const R=await app(t),note=args=>({name:'File mail',starts:[{id:'s1',on:'hand'}],steps:[{id:'a1',do:'send',app:'google',tool:'google_gmail',args}]});
 const no=await R.F.say.call(a,{action:'draft',flow:note({action:'label',id:'{start.id}'})},{chat:'c1',by:'Donna'});
 assert.equal(no.isError,true);assert.match(no.text,/google_gmail cannot \\"label\\". Its actions: search, read, draft, send/);assert.equal((await R.store.list()).length,0);
 const id=await R.draft(note({action:'draft',to:'team@example.com',subject:'x',body:'x'}));
 const click=await R.http(id,'/draft',{op:{op:'set',at:'a1',key:'args.action',value:'archive'}});
 assert.equal(click.status,400);assert.match(JSON.stringify(click.body),/Gmail cannot do what this step asks\. Ask Donna in the chat to fix it\./);
 await R.go(id,'/save',{});await R.go(id,'/on',{on:true});
 // one that was saved before this check existed (or whose app changed) is stopped at Turn On
 const old=await R.store.create({flow:{...note({action:'label'}),agent:a},chat:'c1',by:'Me'});await R.store.publish(old.id,{by:'Me',base:old.version});
 const on=await R.http(old.id,'/on',{on:true});assert.equal(on.status,400,JSON.stringify(on.body).slice(0,200))});

test('Flows stand before start-up pauses: a timer that fires in that pause stopped the whole app on a slow start',async()=>{
 const s=await readFile(new URL('../app/server.mjs',import.meta.url),'utf8'),made=s.indexOf('const flows=createFlows('),pause=s.indexOf('const LOCAL_KEY=await localKey(');
 assert.ok(made>0&&pause>0,'the two lines are still called this');assert.ok(made<pause,'flows.tick() runs every 5 s from the moment that line is read: nothing may wait before flows exist')});
