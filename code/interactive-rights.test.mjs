import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {Workspace} from './workspace.mjs';
import {createWorkspaceAPI} from './workspace-api.mjs';
async function fixture(t){
 const root=await mkdtemp(path.join(tmpdir(),'code-rights-'));t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5}));
 const store=await new Workspace(path.join(root,'data')).init(),p=store.state.projects[0],projectId=p.id,chatId=p.chats[0].id;
 let paired=true;const checks=[],providers=[];
 const aqeelos={serve(){},autoUpdate(){},reportUsage:async()=>{},state:async()=>({paired,device:'example',user:'example'}),
  agentModel:async(agent,_,options)=>{checks.push([agent,options.fresh]);return {engine:true,engineModels:[{provider:'example',models:['bird'],efforts:{bird:['high']}}]}}};
 const handler=await createWorkspaceAPI({root,token:'fixture',env:{},platform:{},appUrl:()=> 'http://test.invalid',findExecutable:async()=>null,aqeelos,
  status:async provider=>{providers.push(provider);return {ready:false,message:'Stopped at the test provider'}}});
 async function call(route,data){
  const url='/api/workspace'+route,req=Object.assign(Readable.from(data?[JSON.stringify({projectId,chatId,...data})]:[]),{headers:{'x-local-token':'fixture'},method:data?'POST':'GET',url});let result;
  await handler(req,new EventEmitter(),new URL(url,'http://test.invalid'),(status,body)=>{assert.ok(status<400,JSON.stringify(body));result=body});return result}
 const settled=async id=>{for(let i=0;i<200;i++){const run=await call('/agent?id='+id);if(run.state==='failed')return run;await new Promise(r=>setTimeout(r,10))}assert.fail('The fake provider did not finish')};
 return {call,settled,projectId,chat:()=>call('/chat?projectId='+projectId+'&chatId='+chatId),checks,providers,root,unpair(){paired=false}}}
test('a paired helper refuses native messages, steering and unavailable choices before recording or starting them',async t=>{
 const {call,chat,providers,checks,unpair,settled}=await fixture(t),native={provider:'codex',model:'local',effort:'high',prompt:'fixture request',mode:'ask'},os={...native,provider:'aqeelos',model:'example::bird',agent:'coach'};
 for(const [route,body] of [['/agent',native],['/agent',{...native,osOnly:false}],['/team',{...native,planner:native,builder:native}],['/compare',{...native,variants:[native,native]}],['/build',native],['/chat/compact',native],['/agent/steer',native],['/agent/steer',{after:native}],['/agent/steer',{after:{...os,model:'other'}}],['/agent',{...os,effort:'low'}]])
  await assert.rejects(call(route,body),/aqeelOS Models list/,route);
 assert.deepEqual((await chat()).messages,[]);assert.deepEqual((await chat()).after,[]);assert.deepEqual(providers,[]);
 const accepted=await call('/agent',os);await settled(accepted.id);
 assert.deepEqual(providers,['aqeelos']);assert.deepEqual(checks,[['coach',true],['coach',true],['coach',true]]);
 unpair();await assert.rejects(call('/agent',native),/same account/);
 const local=await call('/project',{name:'Local',projectId:undefined,chatId:undefined});
 await settled((await call('/agent',{...native,projectId:local.id,chatId:local.chats[0].id})).id);assert.deepEqual(providers,['aqeelos','codex']);
});
test('running a saved schedule on a paired helper keeps its exact provider, model and effort',async t=>{
 const {root,projectId,call,providers}=await fixture(t);
 const s={projectId,id:'example',name:'Fixture',prompt:'Do nothing',provider:'codex',model:'original',effort:'xhigh',mode:'plan',every:'hour',time:'04:10',enabled:false};
 await call('/extensions',{schedules:[s]});const saved=async()=>JSON.parse(await readFile(path.join(root,'data','settings.json'))).schedules[0];
 assert.deepEqual(await saved(),{...s,day:1});
 const {chatId}=await call('/schedules/run',{id:s.id});
 let chat;for(let i=0;i<200;i++){chat=await call('/chat?projectId='+projectId+'&chatId='+chatId);if(!chat.runs.length)break;await new Promise(r=>setTimeout(r,10))}
 assert.equal(chat.messages[0].text,s.prompt);assert.deepEqual(providers,[s.provider]);assert.deepEqual(await saved(),{...s,day:1});
});
