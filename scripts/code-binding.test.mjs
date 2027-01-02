import {createHmac} from 'node:crypto';
import {createCodeDeviceRoutes} from '../app/code-device-routes.mjs';
const sign=s=>s.startsWith('code-bridge:')?'fixture':createHmac('sha256','fixture').update(s).digest('base64url');
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createCodeBridge} from '../app/code-bridge.mjs';

test('two people on one agent, identical calls in either order, never share a result',async t=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'code-binding-'));t.after(()=>rm(DATA,{recursive:true,force:true}));
 const jobs=[],logs=[];t.mock.method(console,'log',s=>logs.push(s));
 const b=createCodeBridge({DATA,sign,mayUse:()=>true,code:{seen:()=>Date.now(),push:(device,j)=>{
  jobs.push(j);setImmediate(()=>b.done({key:device},{id:j.id,state:'done',text:device+' result'}));return true}}});
 const bind=(user,agent='shared',sid=user)=>b.bind({sid,agent,dev:user,user,devName:user,project:'Demo',bridge:'local'+user,mode:'plan',ask:true});
 const a=bind('A'),z=bind('B'),other=bind('C','other');
 const call=async(name,args)=>{let result;await b.handle({method:'POST',url:'/mcp/code/shared/fixture',socket:{remoteAddress:'127.0.0.1'}},{},{
  send:(_res,_s,d)=>result=d.result.content[0].text,readBody:async()=>JSON.stringify({id:1,method:'tools/call',params:{name,arguments:args}})});return result};
 const read='project_read',args={path:'README.md'};
 for(const id of [a,z])b.event(id,'tool.started',{tool_name:read,args});
 assert.match(await call(read,args),/run code/i);
 for(const run of [other,'',null,'unknown'])assert.match(await call(read,{...args,run}),/run code/i);
 const echo={path:'echo-'+a,run:a};
 b.event(a,'tool.started',{tool_name:read,args:echo});
 assert.match(await call(read,echo),/run code/i);
 b.event(a,'tool.failed',{tool_name:read});
 assert.equal(jobs.length,0);
 for(const tool of b.TOOLS)assert.ok(tool.inputSchema.properties.run);
 for(const [name,input] of [[read,args],['project_ask',{question:'Which layout?'}]]){
  if(!b.TOOLS.some(t=>t.name===name))continue; // releases before questions
  for(let i=0;i<200;i++){
   const announce=()=>{for(const run of [a,z])b.event(run,'tool.started',{tool_name:name,args:{...input,run}})};
   const order=i%2?[z,a]:[a,z];if(i%4<2)announce();
   const requests=order.map(run=>call(name,{...input,run}));if(i%4>=2)setImmediate(announce);
   assert.deepEqual(await Promise.all(requests),order.map(id=>(id===a?'A':'B')+' result'));
   for(const id of [a,z])b.event(id,'tool.completed',{tool_name:name});
  }
 }
 b.unbind(z);assert.match(await call(read,{...args,run:z}),/run code/i);
 for(const first of [true,false]){
  const announce=()=>b.event(a,'tool.started',{tool_name:read,args:{...args,run:a}});
  if(first)announce();
  const outsider=call(read,args);if(!first)setImmediate(announce);
  assert.match(await outsider,/run code/i);
  assert.equal(await call(read,{...args,run:a}),'A result');
  b.event(a,'tool.completed',{tool_name:read});
 }
 assert.equal(bind('A'),null);b.unbind(a);
 const next=bind('A','shared','second');assert.notEqual(next,a);
 assert.match(await call(read,{...args,run:a}),/run code/i);
 b.unbind(next);assert.equal(bind('A'),a);
 const visible=JSON.stringify([jobs,logs,await b.recent(1000)]);
 for(const id of [a,z,other])assert.ok(!visible.includes(id));
});

test('two turns of one engine chat keep identical instructions and no code in the forwarded stream',async t=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'code-chat-'));t.after(()=>rm(DATA,{recursive:true,force:true}));
 const codeBridge=createCodeBridge({DATA,sign,workspaces:()=>DATA}),messages=[],seen=[],errors=[];
 const handle=createCodeDeviceRoutes({codeBridge,GATE:{origin:'https://engine.invalid'},NAMES:{shared:'Demo'},listAgents:async()=>['shared'],isTestAgent:async()=>false,
  users:{byId:id=>({id}),gate:()=>false,isAdmin:()=>true,ownerOf:()=> 'one'},code:{who:async()=>({user:'one',key:'fixture'})},
  agentDefaults:{codeLocked:async()=>false},accountsApi:{codeRoute:async()=>null},codeAgents:{runStart:()=>()=>{},planDrop:async()=>{}},
  codeRuns:new Map(),runOwner:new Map(),longFetch:()=>({}),liveStart:()=>({subs:[],chunks:[],size:0}),liveEnd:(_,r)=>seen.push(...r.chunks),
  readBody:async req=>JSON.stringify(req.body),send:(_,s,b)=>{if(messages.length!==3)assert.fail(s+' '+JSON.stringify(b));errors.push({s,b})}});
 t.mock.method(globalThis,'fetch',async(_,opt)=>{
  const msg=JSON.parse(opt.body);messages.push(msg.system_message);
  const run=/run="([^"]+)"/.exec(msg.system_message)[1];
  if(messages.length===3)return Response.json({error:'Failed '+run},{status:400});
  const raw='data: '+JSON.stringify({type:'tool.started',tool_name:'project_read',args:{run,path:'README.md'}})+'\n\n',i=raw.indexOf(run)+3;
  return new Response(new ReadableStream({start(c){c.enqueue(Buffer.from(raw.slice(0,i)));c.enqueue(Buffer.from(raw.slice(i)));c.close()}}))});
 for(const message of ['First','Next','Error'])await handle({method:'POST',headers:{authorization:'Bearer aqc_fixture'},body:{session:'chat',bridge:'a'.repeat(24),agent:'shared',message,instructions:'Use project tools.'}},
  {writeHead(){},write:b=>seen.push(b),end(){}},'/ui/code/engine/run');
 assert.equal(messages.length,3);assert.equal(errors.length,1);assert.equal(errors[0].s,502);assert.match(errors[0].b.error,/Failed \[private\]/);seen.push(JSON.stringify(errors));assert.equal(messages[0],messages[1]);assert.match(seen.join(''),/README.md/);
 assert.ok(!seen.join('').includes(/run="([^"]+)"/.exec(messages[0])[1]))});

import {privateStream} from '../app/code-device-routes.mjs';
test('the assembled answer and reasoning hide a run code at every split without delaying ordinary text',()=>{
 const secret='0123456789abcdefghij';
 for(let cut=1;cut<secret.length;cut++){
  const filter=privateStream(secret);
  const delta=(text,kind='assistant.delta')=>filter.event('',kind,{delta:text}).map(s=>JSON.parse(s.slice(6)).delta).join('');
  assert.equal(delta('Normal text.'),'Normal text.');
  let answer=delta('Before '+secret.slice(0,cut)),thought=delta('Note '+secret.slice(0,cut),'reasoning.delta');
  answer+=delta(secret.slice(cut)+' after');thought+=delta(secret.slice(cut),'assistant.reasoning');
  assert.equal(answer,'Before [private] after');assert.equal(thought,'Note [private]');
  assert.equal(delta('Page 01'),'Page ');assert.equal(JSON.parse(filter.flush()[0].slice(6)).delta,'01');
  assert.ok(!filter.event('','assistant.completed',{content:[{text:secret}]}).join('').includes(secret));
  const full=filter.event('','assistant.completed',{content:[{text:'Before '+secret.slice(0,cut)},{text:secret.slice(cut)+' after'}]});
  assert.equal(JSON.parse(full[0].slice(6)).content,'Before [private] after');
 }
});
