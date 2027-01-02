import test from 'node:test';
import assert from 'node:assert/strict';
import {createCodeDeviceRoutes} from '../app/code-device-routes.mjs';

test('only the person who started a Code turn can steer it, and a refusal reaches the helper',async t=>{
 const calls=[],run={active:()=>true,pre:'/p/demo',runId:'r:1',user:'one'},codeRuns=new Map([['key',run]]);let response,status=200;
 const handle=createCodeDeviceRoutes({codeRuns,GATE:{origin:'https://engine.invalid'},API_KEY:'fixture',users:{byId:id=>({id})},code:{who:async key=>({user:key.slice(4)})},
  readBody:async req=>JSON.stringify(req.body),send:(res,s,b)=>{response={s,b}}});
 t.mock.method(globalThis,'fetch',async(url,opt)=>{calls.push([url,JSON.parse(opt.body)]);return new Response('{}',{status})});
 const send=async(user,text='Correct this')=>{await handle({method:'POST',headers:{authorization:'Bearer aqc_'+user},body:{handle:'key',text}},{},'/ui/code/engine/steer');return response.s};
 assert.equal(await send('two'),403);assert.equal(await send('one',' '),400);assert.equal(calls.length,0);
 assert.equal(await send('one'),200);assert.deepEqual(calls,[['https://engine.invalid/p/demo/v1/runs/r%3A1/steer',{text:'Correct this'}]]);
 status=409;assert.equal(await send('one'),409);run.runId='';assert.equal(await send('one'),409);assert.equal(calls.length,2)});

import {createCodeBridge} from '../app/code-bridge.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
test('Plan only can ask through the bound bridge and receives the phone answer',async t=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'code-ask-'));t.after(()=>rm(DATA,{recursive:true,force:true}));
 let sent;const b=createCodeBridge({DATA,sign:()=> 'test',mayUse:()=>true,code:{seen:()=>Date.now(),push:(device,job)=>{sent=job;queueMicrotask(()=>b.done({key:device},{id:job.id,state:'done',text:'Grid'}));return true}}});
 const tool=b.TOOLS.find(t=>t.name==='project_ask');assert.deepEqual(tool.inputSchema.required,['question','run']);
 const id=b.bind({sid:'chat',agent:'demo',dev:'pc',user:'test',bridge:'run',mode:'plan'}),args={question:'Which layout?',options:[{label:'Grid'}]};
 b.event(id,'tool.started',{tool_name:'mcp_aqeelos_code_project_ask',args:{...args,run:id}});
 let result;await b.handle({method:'POST',url:'/mcp/code/demo/test',socket:{remoteAddress:'127.0.0.1'}},{},{send:(res,s,d)=>{result=d.result},readBody:async()=>JSON.stringify({id:1,method:'tools/call',params:{name:tool.name,arguments:{...args,run:id}}})});
 assert.deepEqual(sent.args,args);assert.equal(result.content[0].text,'Grid')});

test('the poll serving a phone retry must identify the helper that will receive it',async()=>{
 const job={id:'request',kind:'api',route:'/api/workspace/agent',body:{helperId:'current'}},blocked=[];let result;
 const handle=createCodeDeviceRoutes({users:{byId:id=>({id})},code:{who:async()=>({user:'one'}),work:{due:async()=>null,done:(_,r)=>blocked.push(r)},poll:async()=>job},
  readBody:async()=>'{}',send:(_,s,r)=>result=r});
 const poll=async helper=>{await handle({method:'POST',headers:{authorization:'Bearer aqc_fixture','x-code-helper':helper}},{once(){}},'/ui/code/poll');return result.job};
 assert.equal(await poll(undefined),null);assert.equal(blocked[0].json.code,'helper_changed');
 assert.equal(await poll('previous'),null);assert.equal(await poll('current'),job)});
