import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {createBridge} from './bridge.mjs';
import {AgentRun} from './agent.mjs';
import {runEngine} from './engine.mjs';

async function until(fn){for(let i=0;i<300;i++){const v=await fn();if(v)return v;await sleep(10)}assert.fail('Timed out waiting for Code')}
function stream(run,engine){
 let sink;const aqeelos={engine,engineRun:async()=>new Response(new ReadableStream({start(c){sink=c}}))};
 const result=runEngine(run,{aqeelos,prompt:'Test',path:run.projectDir||process.cwd()});
 const event=(type,data={})=>sink.enqueue(new TextEncoder().encode('data: '+JSON.stringify({type,...data})+'\n\n'));
 return {result,event,end:(fields={})=>{event('run.completed',fields);sink.close()}}}

test('Stop kills a local command and its children without waiting for the engine',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'code-stop-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:5}));
 const bridge=createBridge(),run=new AgentRun({mode:'full',projectDir:dir});run.bridge=bridge.open(run);
 const calls=[],s=stream(run,(...args)=>{if(args[0]==='check')return Promise.resolve({ok:true});calls.push(args);return new Promise(()=>{})});s.event('aqeelos.code',{handle:'test'});
 const command=process.platform==='win32'?'Set-Content started yes; Start-Sleep -Milliseconds 650; Set-Content late yes':"trap '' TERM; echo yes > started; (sleep 0.65; echo yes > late) & wait";
 const job=bridge.job({run:run.bridge,tool:'project_run',args:{command}});
 await until(()=>readFile(path.join(dir,'started')).catch(()=>null));run.stop();
 assert.equal(calls[0][0],'stop');assert.equal(run.view().state,'stopping');assert.equal(bridge.active(),0);
 assert.equal((await job).state,'failed');assert.equal(run.view().state,'stopping');s.end();assert.equal((await s.result).state,'stopped');
 await sleep(700);await assert.rejects(readFile(path.join(dir,'late')),{code:'ENOENT'})});

test('Stop before the handle arrives still reaches the engine',async()=>{
 const run=new AgentRun({}),calls=[],s=stream(run,async(...args)=>calls.push(args));run.stop();s.event('aqeelos.code',{handle:'later'});
 await until(()=>calls.length);assert.deepEqual(calls[0].slice(0,2),['stop',{handle:'later'}]);s.end();assert.equal((await s.result).state,'stopped')});

test('a managed correction can be taken before its HTTP reply and is never resent',async()=>{
 const run=new AgentRun({provider:'aqeelos',bridge:'bridge'}),calls=[],ack=Promise.withResolvers();
 const s=stream(run,(...args)=>{calls.push(args);return ack.promise});s.event('aqeelos.code',{handle:'h'});await until(()=>run.engineInfo);
 assert.equal(run.view().canSteer,true);const send=run.steer('change this','one');await until(()=>calls.length);
 assert.deepEqual(calls[0].slice(0,2),['steer',{handle:'h',text:'change this'}]);assert.equal(run.view().canSteer,false);
 assert.equal(run.events[0].state,'sent');s.event('run.steered');await until(()=>run.events[0].state==='taken');ack.resolve();
 assert.equal((await send).state,'taken');assert.equal(run.view().canSteer,true);s.end({pending_steer:true});await s.result;assert.equal(run.events[0].state,'taken');assert.equal(calls.length,1)});
for(const status of [404,409,200])test('a correction goes next after '+(status===200?'pending_steer':status),async()=>{
 const run=new AgentRun({provider:'aqeelos',bridge:'bridge'}),s=stream(run,async()=>{if(status!==200)throw Object.assign(Error('refused'),{status})});
 s.event('aqeelos.code',{handle:'h'});await until(()=>run.engineInfo);const ev=await run.steer('change','two');
 assert.equal(ev.state,status===200?'sent':'next');s.end({pending_steer:true});await s.result;assert.equal(ev.state,'next');assert.equal(ev.sendId,'two')});

import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {Workspace} from './workspace.mjs';
import {createWorkspaceAPI} from './workspace-api.mjs';
async function computer(t){
 const root=await mkdtemp(path.join(tmpdir(),'code-turns-'));t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5}));
 const store=await new Workspace(path.join(root,'data')).init(),p=store.state.projects[0],dir=await store.folder(p.id),chatId=p.chats[0].id;
 const job={projectId:p.id,chatId,provider:'aqeelos',osOnly:true,mode:'ask',model:'demo::kite',effort:'low',kind:'app'},calls=[],requests=[],streams=[];let work;
 const aqeelos={serve:x=>{work=x.work},autoUpdate(){},state:async()=>({paired:true,user:'example'}),reportUsage:async()=>{},engine:async(...a)=>{calls.push(a)},
  agentModel:async()=>({engine:true,engineModels:[{provider:'demo',models:['kite'],efforts:{kite:['low']}}]}),
  engineRun:async b=>{requests.push(b);return new Response(new ReadableStream({start(c){streams.push(c)}}))}};
 const reopen=async()=>{
  const api=await createWorkspaceAPI({root,token:'test',env:{},platform:{},appUrl:()=> 'http://test.invalid',findExecutable:async()=>null,aqeelos,status:async()=>({ready:true})});
  const call=async(route,data)=>{const url='/api/workspace'+route,req=Object.assign(Readable.from(data?[JSON.stringify(data)]:[]),{headers:{'x-local-token':'test'},method:data?'POST':'GET',url});let result;
   await api(req,new EventEmitter(),new URL(url,'http://test.invalid'),(s,d)=>{if(s>=400)throw Object.assign(Error(d.error),d);result=d});return result};
  return {call,send:(prompt,sendId,opts)=>call('/agent',{...job,prompt,sendId,...opts}),chat:(params='')=>call('/chat?projectId='+p.id+'&chatId='+chatId+params),get:id=>call('/agent?id='+id)}};
 const event=(n,type,data={})=>streams[n].enqueue(new TextEncoder().encode('data: '+JSON.stringify({type,...data})+'\n\n'));
 const finish=(n,fields={})=>{event(n,'run.completed',fields);streams[n].close()};
 const host=await reopen(),start=async(opts={})=>{const {id}=await host.send('First','first',opts);await until(()=>streams.length);event(0,'aqeelos.code',{handle:'handle'});await until(async()=>(await host.get(id)).engine);return id};
 return {...host,reopen,root,dir,job,calls,requests,streams,aqeelos,event,finish,start,browser:body=>work({kind:'browser',id:'browser',verify:true,...body}),tool:(tool,args,n=0)=>work({kind:'bridge',run:requests[n].bridge,tool,args}),
  queue:(id,key)=>host.call('/agent/steer',{...job,id,after:{...job,key,sendId:key,prompt:key}}),
  steer:(id,sendId)=>host.call('/agent/steer',{...job,id,prompt:'Correct this',sendId})}}
test('a refused correction goes before After, even on a server without the route',async t=>{
 const h=await computer(t),id=await h.start();await h.queue(id,'later');h.aqeelos.engine=async()=>{throw Object.assign(Error('unknown'),{status:404})};
 const ack=await h.steer(id,'correct');assert.equal(ack.state,'next');assert.deepEqual(ack.after.map(x=>x.key),['correct','later']);
 h.finish(0);await until(()=>h.streams[1]);assert.match(h.requests[1].message,/User request: Correct this/);h.finish(1);await until(()=>h.streams[2]);h.finish(2);
 await until(async()=>!(await h.chat()).runs.length);assert.equal((await h.chat()).messages.filter(m=>m.text==='Correct this').length,1)});
for(const type of ['after','steer'])test('Stop and send waits for the engine before starting the selected '+type,async t=>{
 const h=await computer(t),id=await h.start();await h.queue(id,'later');await h[type==='after'?'queue':'steer'](id,'correct');
 h.aqeelos.engine=()=>new Promise(()=>{});assert.deepEqual(await h.call('/agent/stop',{id,then:'correct'}),{stopping:true});
 assert.equal((await h.get(id)).state,'stopping');assert.equal(h.requests.length,1);
 h.event(0,'run.cancelled');await until(()=>h.streams[1]);assert.match(h.requests[1].message,type==='after'?/User request: correct/:/User request: Correct this/);
 assert.equal((await h.get(id)).state,'stopped');h.finish(1);await until(()=>h.streams[2]);h.finish(2);await until(async()=>!(await h.chat()).runs.length)});
test('a taken correction belongs to the running turn only',async t=>{
 const h=await computer(t),id=await h.start();await h.steer(id,'correct');h.event(0,'run.steered');await until(async()=>(await h.chat()).messages.length===2);
 await assert.rejects(h.call('/agent/stop',{id,then:'correct'}),/no longer/);h.finish(0);await until(async()=>!(await h.chat()).runs.length);
 assert.equal(h.requests.length,1);assert.equal((await h.chat()).messages[1].sendId,'correct')});

const question={question:'Which layout?',options:[{label:'List',description:'One per row'},{label:'Grid'}],multi:true};
test('project_ask is available in Plan only, never in an automatic fix',async t=>{
 const h=await computer(t),id=await h.start({mode:'plan'});assert.match(h.requests[0].instructions,/project_ask/);
 const response=h.tool('project_ask',question),q=await until(async()=>(await h.get(id)).events.find(e=>e.type==='question'));
 assert.equal(q.questions[0].multi,true);assert.equal(q.expires-q.time,270000);
 await h.call('/agent/answer',{id,question:q.key,answers:{answer:['List','Grid']}});assert.match((await response).text,/List.*Grid/);
 h.finish(0);await until(async()=>!(await h.chat()).runs.length);assert.equal(h.requests.length,1);assert.deepEqual((await h.chat()).questions,[]);
 const bridge=createBridge(),fix=new AgentRun({automaticFix:true,mode:'full',projectDir:h.dir});
 assert.equal((await bridge.job({run:bridge.open(fix),tool:'project_ask',args:question})).state,'failed');assert.equal(fix.pending.size,0)});
test('a question stays open after 270 seconds and a restart, and one answer starts one turn',async t=>{
 const h=await computer(t),id=await h.start();let expire;
 const real=setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{if(ms===270000)expire=fn;return real(fn,ms,...args)});
 const ask=h.tool('project_ask',question);const card=await until(async()=>(await h.chat()).questions?.[0]);expire();
 assert.match((await ask).text,/Not answered yet/);h.finish(0);await until(async()=>!(await h.chat()).runs.length);
 const fresh=await h.reopen(),q=(await fresh.chat()).questions[0];
 assert.equal((await fresh.get(id)).pending[0].key,card.key);assert.equal(q.key,card.key);assert.equal(q.runId,id);assert.equal((await fresh.call('/list')).projects[0].chats[0].waitReason,'question');
 const reply=()=>fresh.call('/agent/answer',{id,question:q.key,answers:{answer:['Grid']}});
 const replies=await Promise.allSettled([reply(),reply()]);assert.equal(replies.filter(r=>r.value?.next).length,1);
 await until(()=>h.streams[1]);assert.match(h.requests[1].message,/Which layout\?\nAnswer: Grid/);assert.equal(h.requests.length,2);
 h.finish(1);await until(async()=>!(await fresh.chat()).runs.length);assert.deepEqual((await fresh.chat()).questions,[])});

test('an open question and approval survive the 600-event window and an incremental poll',()=>{
 const run=new AgentRun({}),a=run.ask('command','Allow?','test',()=>{},{timeout:10000}),q=run.askQuestions([question],()=>{});
 for(let i=0;i<610;i++)run.emit({type:'tool',name:'tool'});
 for(const after of [0,run.seq])assert.deepEqual(run.view(after).pending.map(e=>e.key),[a.key,q.key]);
 assert.ok(run.view().pending[0].expires);run.denyAll();assert.equal(run.view().pending.length,0)});
test('failed engine approvals preserve the same decision for a retry, with the same request id',async t=>{
 const h=await computer(t),id=await h.start(),calls=[],slow=Promise.withResolvers();
 h.aqeelos.engine=async(k,b)=>{calls.push(b);if(calls.length===1)throw Error('Disconnected');return slow.promise};
 h.event(0,'approval.request',{request_id:'one',command:'npm test'});
 const e=await until(async()=>(await h.get(id)).events.find(e=>e.type==='approval')),send=decision=>h.call('/agent/decide',{id,approval:e.key,decision});
 await assert.rejects(send('accept'),/Disconnected/);const failed=await h.get(id);
 assert.equal(failed.state,'waiting');assert.equal(failed.pending[0].status,'failed');assert.match(failed.pending[0].error,/Disconnected/);assert.equal(failed.pending[0].decision,'accept');
 await assert.rejects(send('decline'),/same decision/);const retry=send('accept');await until(()=>calls.length===2);assert.deepEqual(calls[1],{handle:'handle',request_id:'one',choice:'once'});
 assert.equal((await h.get(id)).pending[0].status,'sending');await assert.rejects(send('accept'),/sending/);
 h.event(0,'approval.responded',{request_id:'other',choice:'deny'});await sleep(20);assert.equal((await h.get(id)).pending.length,1);
 h.event(0,'approval.responded',{request_id:'one',choice:'once'});await until(async()=>!(await h.get(id)).pending.length);slow.reject(Error('Late failure'));
 assert.equal((await retry).ok,true);assert.equal((await h.get(id)).events[0].status,'approved');h.finish(0);await until(async()=>!(await h.chat()).runs.length)});

import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
async function failSave(h,action,during){
 const original=fs.writeFile,entered=Promise.withResolvers(),resume=Promise.withResolvers();
 fs.writeFile=async(file,...args)=>{if(file!==path.join(h.root,'data','workspace.json.tmp'))return original(file,...args);
  entered.resolve();await resume.promise;throw Object.assign(Error('No space left'),{code:'ENOSPC'})};syncBuiltinESMExports();
 try{const request=action();await entered.promise;try{await during()}finally{resume.resolve();await assert.rejects(request,/No space/)}}
 finally{fs.writeFile=original;syncBuiltinESMExports()}}
test('a failed enqueue or cancellation never changes the visible or saved queue',async t=>{
 const h=await computer(t),id=await h.start();
 await failSave(h,()=>h.queue(id,'bad'),async()=>assert.deepEqual((await h.chat()).after,[]));assert.deepEqual((await h.chat()).after,[]);
 await h.queue(id,'good');await failSave(h,()=>h.call('/agent/steer',{...h.job,id,cancelAfter:'good'}),async()=>assert.equal((await h.chat()).after[0].key,'good'));
 h.finish(0);await until(()=>h.streams[1]);assert.match(h.requests[1].message,/User request: good/);h.finish(1);await until(async()=>!(await h.chat()).runs.length);
 assert.equal(h.streams.length,2);assert.equal((await h.chat()).messages.some(m=>m.text==='bad'),false)});

test('two clients get the same run for one send, including after reopening',async t=>{
 const h=await computer(t),reply=await Promise.all([h.send('Once','same'),h.send('Once','same')]);
 assert.equal(reply[0].id,reply[1].id);assert.equal(reply[0].turnId,reply[1].turnId);assert.equal(reply.filter(x=>x.repeated).length,1);
 await until(()=>h.streams.length);h.finish(0);await until(async()=>!(await h.chat()).runs.length);
 const fresh=await h.reopen(),retry=await fresh.send('Once','same');assert.equal(retry.repeated,true);assert.equal(retry.id,reply[0].id);
 assert.equal((await fresh.chat()).messages.filter(m=>m.role==='user').length,1);assert.equal(h.requests.length,1)});
test('a competing send gets busy with no trace in the chat or the next prompt',async t=>{
 const h=await computer(t),r=await Promise.allSettled([h.send('One','one'),h.send('Two','two')]);
 const busy=r.find(x=>x.reason);assert.equal(busy.reason.code,'busy');assert.equal((await h.chat()).messages.length,1);
 const refused=r[0].reason?'One':'Two';await until(()=>h.streams.length);h.finish(0);await until(async()=>!(await h.chat()).runs.length);
 await h.send('Continue','three');await until(()=>h.streams[1]);assert.equal(h.requests[1].message.includes(refused),false);
 h.finish(1);await until(async()=>!(await h.chat()).runs.length)});
test('an admission that could not save reserves nothing and leaves no history',async t=>{
 const h=await computer(t);await failSave(h,()=>h.send('Not sent','one'),async()=>assert.deepEqual((await h.chat()).messages,[]));
 assert.equal(h.requests.length,0);assert.equal((await h.chat()).messages.length,0);await h.send('Try again','one');
 await until(()=>h.streams.length);assert.doesNotMatch(h.requests[0].message,/Not sent/);h.finish(0);await until(async()=>!(await h.chat()).runs.length)});
test('restart after acceptance shows the interruption without starting a second run',async t=>{
 const h=await computer(t),id=await h.start();const fresh=await h.reopen(),retry=await fresh.send('First','first');
 assert.equal(retry.repeated,true);assert.equal(retry.id,id);assert.equal(retry.state,'stopped');assert.match((await fresh.chat()).messages.at(-1).text,/interrupted/);
 assert.equal(h.requests.length,1)});
test('a queued turn can be found by sendId even after dispatch and a restart',async t=>{
 const h=await computer(t),id=await h.start();await h.queue(id,'later');h.finish(0);await until(()=>h.streams[1]);
 const fresh=await h.reopen(),again=await fresh.send('later','later');assert.equal(again.repeated,true);assert.equal(again.state,'stopped');
 const c=await fresh.chat();assert.equal(c.messages.filter(m=>m.sendId==='later').length,1);assert.equal(c.after.length,0);assert.equal(h.streams.length,2)});

test('one id covers queued retries, cancellation, dispatch and an ordinary retry',async t=>{
 const h=await computer(t),id=await h.start(),queue=sendId=>h.call('/agent/steer',{...h.job,id,after:{...h.job,sendId,prompt:'Follow up'}});
 const [a,b]=await Promise.all([queue('later'),queue('later')]);assert.equal([a,b].filter(x=>x.repeated).length,1);assert.equal(a.after[0].key,'later');
 await h.call('/agent/steer',{...h.job,id,cancelAfter:'later'});assert.equal((await queue('later')).repeated,true);assert.equal((await h.chat()).after.length,0);
 await queue('next');h.finish(0);await until(()=>h.streams[1]);assert.equal((await queue('next')).repeated,true);
 const replay=await h.send('Follow up','next');assert.equal(replay.repeated,true);assert.equal(replay.id,(await h.chat()).runs[0].id);
 h.finish(1);await until(async()=>!(await h.chat()).runs.length);assert.equal(h.streams.length,2)});
test('two requests for a new phone chat with the same sendId make one chat even across restart',async t=>{
 const h=await computer(t),body={projectId:h.job.projectId,sendId:'phone'};
 const [a,b]=await Promise.all([h.call('/chat',body),h.call('/chat',body)]);assert.equal(a.id,b.id);
 const fresh=await h.reopen();assert.equal((await fresh.call('/chat',body)).id,a.id);
 assert.equal((await fresh.call('/list')).projects[0].chats.length,2)});

test('editing a paused After item keeps its id, position and settings and is refused once started',async t=>{
 const h=await computer(t),id=await h.start();await h.queue(id,'edit');await h.call('/agent/stop',{id});h.finish(0);await until(async()=>(await h.get(id)).state==='stopped');assert.equal((await h.chat()).afterPaused,'Stopped');
 const edit=()=>h.call('/agent/steer',{...h.job,editAfter:'edit',prompt:'Changed'}),r=await edit();
 assert.equal(r.afterPaused,'Stopped');assert.equal(r.after[0].prompt,'Changed');assert.equal(r.after[0].effort,h.job.effort);
 await h.call('/agent/steer',{...h.job,resume:'edit'});await until(()=>h.streams[1]);assert.match(h.requests[1].message,/User request: Changed/);
 await assert.rejects(edit(),/no longer queued/);h.finish(1);await until(async()=>!(await h.chat()).runs.length)});

test('search opens a window at the absolute match, even before the last 2000 messages',async t=>{
 const h=await computer(t),store=await new Workspace(path.join(h.root,'data')).init(),c=store.chat(h.job.projectId,h.job.chatId);
 c.messages=Array.from({length:2400},(_,i)=>({role:'user',text:i===32?'saffron':'Example '+i,time:i}));await store.persist();
 const fresh=await h.reopen(),hit=(await fresh.call('/chat/search',{q:'saffron'})).hits[0];assert.equal(hit.i,32);
 const first=await fresh.chat('&around='+hit.i+'&max=40');assert.equal(first.from,12);assert.equal(first.to,52);assert.equal(first.total,2400);
 assert.equal(first.messages[20].text,'saffron');assert.equal(first.messages[20].i,32);assert.equal((await fresh.chat('&around=0')).from,0);
 assert.equal((await fresh.chat()).from,2000);await assert.rejects(fresh.chat('&around=2400'),/no longer/)});

test('a reply keeps every version in order, including two writes to the same file',async t=>{
 const h=await computer(t),id=await h.start({mode:'auto'});
 for(const [name,content] of [['first.txt','one'],['second.txt','two'],['first.txt','final']])assert.equal((await h.tool('project_write',{path:name,content})).state,'done');
 const ids=(await h.get(id)).versionIds;assert.equal(ids.length,3);h.finish(0);await until(async()=>!(await h.chat()).runs.length);
 const fresh=await h.reopen(),c=await fresh.chat(),reply=c.messages.at(-1);assert.deepEqual(reply.versionIds,ids);assert.equal(reply.versionId,ids.at(-1));assert.deepEqual(new Set(c.versions),new Set(ids));
 const files=await Promise.all(ids.map(async key=>(await fresh.call('/changes?projectId='+h.job.projectId+'&versionId='+key+'&recorded=1')).files[0]));
 assert.deepEqual(files.map(f=>[f.path,f.before,f.after]),[['first.txt',null,'one'],['second.txt',null,'two'],['first.txt','one','final']])});

test('whole-file writes require the revision this run saw, exact edits keep other changes',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'code-revision-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const bridge=createBridge(),open=()=>bridge.open(new AgentRun({mode:'auto',projectDir:dir})),run=open(),other=open(),file=path.join(dir,'a.txt');
 const call=(tool,args={},id=run)=>bridge.job({run:id,tool:'project_'+tool,args:{path:'a.txt',...args}});
 const refused=async()=>{const r=await call('write',{path:'./a.txt',content:'stale'});assert.equal(r.state,'failed');assert.match(r.text,/read it again/)};
 assert.equal((await call('read')).state,'failed');await fs.writeFile(file,'hello');await refused();
 assert.match((await call('read')).text,/hello/);
 assert.equal((await call('write',{content:'unread'},other)).state,'failed');
 assert.match((await call('read',{},other)).text,/hello/);assert.equal((await call('write',{content:'hello world'},other)).state,'done');
 await refused();assert.equal(await readFile(file,'utf8'),'hello world');
 assert.equal((await call('edit',{old_text:'hello',new_text:'goodbye'})).state,'done');assert.equal(await readFile(file,'utf8'),'goodbye world');
 await refused();assert.match((await call('read')).text,/goodbye world/);
 assert.equal((await call('write',{content:'one'})).state,'done');assert.equal((await call('write',{content:'two'})).state,'done');
 await fs.writeFile(file,'outside');await refused();assert.equal(await readFile(file,'utf8'),'outside');
 await call('read');assert.equal((await call('write',{content:'fresh'})).state,'done');
 await fs.unlink(file);await refused();await assert.rejects(readFile(file),{code:'ENOENT'})});

test('an older page cannot approve a partial preview, even after a second tab reviews it',async t=>{
 const h=await computer(t),id=await h.start(),content='x'.repeat(98000)+'last word',file=path.join(h.dir,'review.txt');
 assert.equal((await h.chat()).reviewVersion,1);
 const request=async(name='review.txt')=>{const job=h.tool('project_write',{path:name,content}),e=await until(async()=>(await h.get(id)).pending[0]);
  assert.equal(e.more,true);assert.doesNotMatch(e.detail,/last word/);
  const review=offset=>h.call('/agent?id='+id+'&review='+e.key+'&offset='+offset);
  const decide=(reviewToken,decision='accept')=>h.call('/agent/decide',{id,approval:e.key,decision,reviewToken});return {job,review,decide}};
 const a=await request();await assert.rejects(a.decide(),/Reload Code in your browser/);
 assert.equal((await a.review(96000)).reviewToken,undefined);const first=await a.review(0),middle=await a.review(first.next);
 assert.equal(first.reviewToken,undefined);assert.equal(middle.reviewToken,undefined);const last=await a.review(middle.next);
 assert.equal(last.next,null);assert.ok(last.reviewToken);assert.match(last.text,/last word/);
 await assert.rejects(a.decide(),/Reload/);await assert.rejects(a.decide('wrong'),/Reload/);assert.equal(JSON.stringify(await h.get(id)).includes(last.reviewToken),false);
 await assert.rejects(readFile(file),{code:'ENOENT'});await a.decide(last.reviewToken);assert.equal((await a.job).state,'done');assert.equal(await readFile(file,'utf8'),content);
 const b=await request('second.txt');await assert.rejects(b.decide(last.reviewToken),/Reload/);await b.decide(undefined,'decline');
 assert.equal((await b.job).state,'failed');await assert.rejects(readFile(path.join(h.dir,'second.txt')),{code:'ENOENT'});h.finish(0);await until(async()=>!(await h.chat()).runs.length)});

test('output and asset replacements check the bytes read, output deletion checks the whole list',async t=>{
 const h=await computer(t),{projectId}=h.job,slug='sample',base='outputs/'+slug+'/',dir=path.join(h.dir,base),file=path.join(dir,'data.csv');
 await fs.mkdir(dir,{recursive:true});await fs.writeFile(file,'original');
 const read=()=>h.call('/file?projectId='+projectId+'&path='+base+'data.csv'),preview=()=>h.call('/files?projectId='+projectId+'&output='+slug);
 const data=Buffer.from('new').toString('base64'),edit=expected=>h.call('/output/data',{projectId,slug,path:base+'data.csv',data,expected});
 const asset=expected=>h.call('/asset',{projectId,path:base+'file.png',data,expected}),del=token=>h.call('/output/delete',{projectId,slug,token});
 const r=await read();assert.ok(r.revision);assert.equal(r.content,'original');await assert.rejects(edit(),/Read/);
 await fs.writeFile(file,'outside');await assert.rejects(edit(r.revision),/changed/);assert.equal((await read()).content,'outside');
 await edit((await read()).revision);assert.equal((await read()).content,'new');const one=await preview();assert.deepEqual(one.paths,[base+'data.csv']);
 await asset(null);await assert.rejects(asset(),/Read/);await assert.rejects(asset(null),/changed/);await assert.rejects(del(),/Reload/);await assert.rejects(del(one.token),/changed/);
 const two=await preview();assert.equal(two.paths.length,2);await fs.writeFile(file,'other');await assert.rejects(del(two.token),/changed/);assert.equal((await read()).content,'other');
 assert.equal((await del((await preview()).token)).deleted,2);await assert.rejects(readFile(file),{code:'ENOENT'})});

test('requests from the old page say which side to update before acting',async t=>{
 const h=await computer(t),{projectId,chatId}=h.job,original=path.join(h.dir,'note.txt');await fs.writeFile(original,'outside');
 for(const [route,body] of [['/file',{path:'note.txt',content:'old'}],['/file/delete',{path:'note.txt'}],['/file/move',{from:'note.txt',to:'new.txt'}],
  ['/restore',{versionId:'v'}],['/chat/rewind',{chatId,index:0,code:true}],['/git/run',{action:'commit',message:'old'}],['/git/run',{action:'push'}],
  ['/git/pr/create',{title:'old'}],['/git/pr/merge',{}],['/git/worktree',{branch:'copy'}],['/git/worktree/remove',{force:true}],['/project/update',{settings:{autofix:true}}]]){
  await assert.rejects(h.call(route,{projectId,...body}),/Code in your browser/)}
 assert.equal(await readFile(original,'utf8'),'outside');
 assert.equal((await h.call('/file',{projectId,path:'new.txt',content:'new'})).saved,true)});

test('a definite pending_steer releases the next message before a late HTTP reply',async t=>{
 const h=await computer(t),id=await h.start(),ack=Promise.withResolvers();let count=0;
 h.aqeelos.engine=()=>{count++;return ack.promise};const a=h.steer(id,'slow'),b=h.steer(id,'slow');
 const answers=Promise.allSettled([a,b]);await until(()=>count);h.finish(0,{pending_steer:true});
 try{await until(()=>h.streams[1]);assert.equal(count,1);assert.equal((await answers).filter(r=>r.value?.state==='next').length,2);
  assert.equal((await answers).filter(r=>r.value?.repeated).length,1)}
 finally{ack.resolve()}
 h.finish(1);await until(async()=>!(await h.chat()).runs.length);assert.equal((await h.chat()).messages.filter(m=>m.sendId==='slow').length,1)});
test('restart with an unacknowledged correction keeps it paused and recognizes a retry',async t=>{
 const h=await computer(t),id=await h.start();await h.steer(id,'fix');const fresh=await h.reopen(),view=await fresh.get(id);
 assert.equal(view.state,'stopped');assert.match(view.queue.afterPaused,/Check/);
 const again=await fresh.call('/agent/steer',{id,sendId:'fix',prompt:'Correct this'});
 assert.equal(again.repeated,true);assert.equal(again.state,'next');assert.equal(again.after.length,1);assert.equal(h.requests.length,1)});
test('losing the engine during Stop does not claim success or start the next command',async t=>{
 const h=await computer(t),id=await h.start();await h.queue(id,'then');await h.call('/agent/stop',{id,then:'then'});h.streams[0].close();
 await until(async()=>!(await h.chat()).runs.length);const view=await h.get(id);assert.equal(view.state,'failed');assert.match(view.error,/confirm/);
 assert.equal(h.requests.length,1);assert.equal(view.queue.after[0].key,'then');assert.ok(view.queue.afterPaused)});

test('answering a saved question does not resume older work paused by a restart',async t=>{
 const h=await computer(t),id=await h.start();await h.queue(id,'earlier');
 void h.tool('project_ask',question);const card=await until(async()=>(await h.chat()).questions[0]),fresh=await h.reopen();
 const pause=(await fresh.chat()).afterPaused;assert.ok(pause);
 await fresh.call('/agent/answer',{id,question:card.key,answers:{answer:['List']}});
 await until(()=>h.streams[1]);assert.match(h.requests[1].message,/Answer: List/);
 assert.equal((await fresh.chat()).afterPaused,pause);h.finish(1);
 await until(async()=>!(await fresh.chat()).runs.length);const chat=await fresh.chat();
 assert.equal(chat.after[0].key,'earlier');assert.equal(chat.afterPaused,pause);assert.equal(h.requests.length,2)});

test('an approval reply without a choice keeps the decision the person actually sent',async t=>{
 const h=await computer(t),id=await h.start(),ack=Promise.withResolvers();h.aqeelos.engine=()=>ack.promise;
 h.event(0,'approval.request',{request_id:'one',command:'npm test'});const e=await until(async()=>(await h.get(id)).pending[0]);
 const answer=h.call('/agent/decide',{id,approval:e.key,decision:'decline'}).catch(e=>e);
 await until(async()=>(await h.get(id)).pending[0]?.status==='sending');h.event(0,'approval.responded',{request_id:'one'});
 assert.equal((await answer).ok,true);ack.resolve();assert.equal((await h.get(id)).events.find(x=>x.key===e.key).status,'denied');
 h.finish(0);await until(async()=>!(await h.chat()).runs.length)});

test('After, the run and its chat stay with the pairing, including after reopening',async t=>{
 const h=await computer(t),id=await h.start();await h.queue(id,'private');
 const state=h.aqeelos.state;h.aqeelos.state=async()=>({paired:true,user:'other'});
 for(const edit of [{editAfter:'private',prompt:'Replacement'},{cancelAfter:'private'}])
  await assert.rejects(h.call('/agent/steer',{...h.job,...edit}),/same account/);
 await assert.rejects(h.chat(),/same account/);await assert.rejects(h.get(id),/same account/);
 assert.deepEqual((await h.call('/list')).projects,[]);
 h.aqeelos.state=state;h.finish(0);await until(()=>h.streams[1]);assert.match(h.requests[1].message,/private/);
 h.finish(1);await until(async()=>!(await h.chat()).runs.length);
 h.aqeelos.state=async()=>({paired:true,user:'other'});const fresh=await h.reopen();
 await assert.rejects(fresh.get(id),/same account/);await assert.rejects(fresh.send('Another','first'),/same account/)});
test('a pairing change during model selection cannot send the first person’s prompt',async t=>{
 const h=await computer(t),model=h.aqeelos.agentModel,state=h.aqeelos.state;
 h.aqeelos.agentModel=async()=>{h.aqeelos.state=async()=>({paired:true,user:'other'});return model()};
 await assert.rejects(h.send('Private document','user'),/same account/);
 assert.equal(h.requests.length,0);await assert.rejects(h.chat(),/same account/);h.aqeelos.state=state;assert.equal((await h.chat()).messages.length,0)});
test('a pairing change before a question never gives the new account an answer card',async t=>{
 const h=await computer(t),id=await h.start(),state=h.aqeelos.state;
 h.aqeelos.state=async()=>({paired:true,user:'other'});
 const job=h.tool('project_ask',question);
 await assert.rejects(h.chat(),/same account/);await assert.rejects(h.get(id),/same account/);
 h.aqeelos.state=state;h.finish(0);await job;await until(async()=>!(await h.chat()).runs.length)});

for(const what of ['move','delete'])test('no new phone turn after the completed chat is removed by '+what,async t=>{
 const h=await computer(t),id=await h.start();h.finish(0);await until(async()=>!(await h.chat()).runs.length);
 const target=what==='move'?(await h.call('/project',{name:'Other',place:path.join(h.root,'Other')})).id:null;
 await h.call('/chat/'+what,{...h.job,toProjectId:target});
 const fresh=await h.reopen(),again=await fresh.call('/chat',{projectId:h.job.projectId,sendId:'first'});
 const replay=await fresh.send('First','first',{chatId:again.id});
 assert.equal(replay.id,id);assert.equal(replay.repeated,true);assert.equal(replay.chatId,h.job.chatId);
 assert.equal(h.requests.length,1);assert.equal((await fresh.call('/list')).projects.find(p=>p.id===h.job.projectId).chats.length,1)});

for(const change of ['archive-chat','archive-project','move','rewind'])test('an old question cannot start in a changed chat: '+change,async t=>{
 const h=await computer(t),id=await h.start(),ask=h.tool('project_ask',question);
 const q=await until(async()=>(await h.chat()).questions[0]);
 h.finish(0);await ask;await until(async()=>!(await h.chat()).runs.length);
 const f=await h.reopen();
 if(change.startsWith('archive'))await f.call('/'+change.split('-')[1]+'/update',{...h.job,archived:true});
 if(change==='move'){const p=await f.call('/project',{name:'Other',place:path.join(h.root,'Other')});await f.call('/chat/move',{...h.job,toProjectId:p.id})}
 if(change==='rewind'){const body={...h.job,index:0},p=await f.call('/chat/rewind',{...body,preview:true});await f.call('/chat/rewind',{...body,token:p.token,paths:[],conversation:true})}
 const reply=()=>f.call('/agent/answer',{id,question:q.key,answers:{answer:['List']}});
 await assert.rejects(reply,/archived|changed|moved/i);await assert.rejects(reply,/archived|changed|moved/i);
 assert.equal(h.requests.length,1);
 if(change.startsWith('archive')){
  await f.call('/'+change.split('-')[1]+'/update',{...h.job,archived:false});
  await reply();await until(()=>h.streams[1]);h.finish(1);await until(async()=>!(await f.chat()).runs.length)}
});
test('a direct or phone send paused at the catalogue cannot run after a rewind',async t=>{
 const h=await computer(t);await h.start();h.finish(0);await until(async()=>!(await h.chat()).runs.length);
 const prior=await h.chat(),model=h.aqeelos.agentModel;
 h.aqeelos.agentModel=async()=>{
  const b={...h.job,index:0},p=await h.call('/chat/rewind',{...b,preview:true});
  await h.call('/chat/rewind',{...b,token:p.token,paths:[],conversation:true});return model()};
 await assert.rejects(h.send('before rewind','next'),/changed/);
 const fresh=await h.chat();assert.notEqual(fresh.historyId,prior.historyId);
 h.aqeelos.agentModel=model;await assert.rejects(h.send('stale retry','next',{historyId:prior.historyId}),/changed/);
 assert.deepEqual(fresh.messages,[]);assert.equal(h.requests.length,1)});

test('a crash after accepting an answer keeps the exact answer for an explicit resend',async t=>{
 const h=await computer(t),id=await h.start(),ask=h.tool('project_ask',question);
 const q=await until(async()=>(await h.chat()).questions[0]);
 const answers={answer:['  Grid with a footer  ']};
 await h.call('/agent/answer',{id,question:q.key,answers});
 const saved=await readFile(path.join(h.root,'data','workspace.json'),'utf8');
 const fresh=await h.reopen();assert.match(saved,/Grid with a footer/);
 assert.deepEqual((await fresh.chat()).questions[0].savedAnswers,answers);
 assert.equal((await ask).text,answers.answer[0]);assert.equal(h.requests.length,1);
 h.finish(0);await until(async()=>!(await h.chat()).runs.length);
 assert.equal((await h.chat()).questions.length,0)});

test('a masked prompt loads exactly before editing, hidden decisions require the exact review',async t=>{
 const h=await computer(t),id=await h.start(),secret='sk-ant-EXAMPLE'+'0'.repeat(24);
 const prompt='  Refactor const token = readCookie(req); '+secret+'  ';
 const text=item=>h.call('/agent/text?'+new URLSearchParams({projectId:h.job.projectId,chatId:h.job.chatId,item}));
 await h.call('/agent/steer',{...h.job,id,after:{...h.job,key:'after',prompt}});
 const row=(await h.chat()).after[0];assert.equal(row.hidden,true);assert.ok(!row.prompt.includes(secret));assert.match(row.prompt,/readCookie/);
 const edit=prompt=>h.call('/agent/steer',{...h.job,editAfter:'after',prompt});
 await assert.rejects(edit(row.prompt+' next'),/hidden/);
 const exact=await text('after');assert.equal(exact.text,prompt);await edit(exact.text+' next');
 const change=h.tool('project_write',{path:'sample.js',content:secret});
 const card=await until(async()=>(await h.get(id)).pending[0]);
 assert.equal(card.hidden,true);assert.ok(!card.detail.includes(secret));
 const decide=reviewToken=>h.call('/agent/decide',{id,approval:card.key,decision:'accept',reviewToken});
 await assert.rejects(decide(),/review|hidden/);
 const show=await text(id+':'+card.key);assert.ok(show.text.includes(secret));assert.ok(show.event.detail.includes(secret));
 assert.ok(show.reviewToken);await decide(show.reviewToken);assert.equal((await change).state,'done');
 const ask=h.tool('project_ask',{question:'Keep '+secret+'?'}),q=await until(async()=>(await h.chat()).questions[0]);
 assert.ok(q.hidden);assert.ok(!JSON.stringify(q).includes(secret));assert.ok((await text(id+':'+q.key)).event.questions[0].question.includes(secret));
 await h.call('/agent/answer',{id,question:q.key,answers:{answer:['List']}});await ask;
 const owner=h.aqeelos.state;h.aqeelos.state=async()=>({paired:true,user:'other'});await assert.rejects(text('after'),/same account/);h.aqeelos.state=owner;
 h.finish(0);await until(()=>h.streams[1]);assert.ok(h.requests[1].message.includes(prompt+' next'));h.finish(1);await until(async()=>!(await h.chat()).runs.length)});

test('only the same helper version may retry a send automatically',async t=>{
 const h=await computer(t),live=await h.chat();
 await assert.rejects(h.send('Do it','first',{helperId:'other-version'}),e=>e.code==='helper_changed');
 assert.equal(h.requests.length,0);assert.equal((await h.chat()).messages.length,0);
 const r=await h.send('Do it','first',{helperId:live.helperId});assert.ok(live.helperId);assert.equal(r.helperId,live.helperId);
 await until(()=>h.streams.length);h.finish(0);await until(async()=>!(await h.chat()).runs.length);
 const next=await h.reopen();assert.equal((await next.chat()).helperId,live.helperId);
 assert.equal((await next.send('Do it','first',{helperId:live.helperId})).repeated,true);assert.equal(h.requests.length,1)});

test('a catalogue outage retries the same waiting message and a disabled model stays stopped',async t=>{
 const h=await computer(t),model=h.aqeelos.agentModel;
 h.aqeelos.agentModel=async()=>null;
 await assert.rejects(h.send('Retry once','offline'),e=>e.code==='catalog_offline'&&/reach|connect/i.test(e.message));
 assert.deepEqual((await h.chat()).messages,[]);
 h.aqeelos.agentModel=async()=>({engine:true,engineModels:[]});
 await assert.rejects(h.send('Retry once','offline'),/unavailable/);
 h.aqeelos.agentModel=model;const id=await h.start();await h.queue(id,'waiting');h.aqeelos.agentModel=async()=>null;
 let retry;const real=setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{if(ms===30000)retry=fn;return real(fn,ms,...args)});
 h.finish(0);await until(()=>retry);assert.equal(h.requests.length,1);
 h.aqeelos.agentModel=model;retry();await until(()=>h.streams[1]);h.finish(1);
 await until(async()=>!(await h.chat()).runs.length);assert.equal(h.requests.length,2);assert.equal((await h.chat()).after.length,0)});

test('a new project belongs to the creating pairing even before the first chat',async t=>{
 const h=await computer(t),place=path.join(h.root,'new');
 const p=await h.call('/project',{name:'Only here',place});
 h.aqeelos.state=async()=>({paired:true,user:'other'});
 assert.ok(!(await h.call('/list')).projects.some(x=>x.id===p.id));
 await assert.rejects(h.call('/project/open',{path:place}),/Reconnect/);
 const reloaded=await h.reopen();
 assert.ok(!(await reloaded.call('/list')).projects.some(x=>x.id===p.id))});
test('a new chat comes with its first send checks, and stop or refusal qualify the next prompt',async t=>{
 const h=await computer(t),created=await h.call('/chat',{projectId:h.job.projectId,sendId:'create'});
 assert.ok(created.helperId&&created.historyId);assert.equal(created.sendVersion,1);
 const target={chatId:created.id,helperId:created.helperId,historyId:created.historyId},send=(prompt,id)=>h.send(prompt,id,target);
 const first=await send('Do first','create');await until(()=>h.streams[0]);h.event(0,'run.cancelled');h.streams[0].close();
 await until(async()=>(await h.get(first.id)).state==='stopped');
 const chat=await h.call('/chat?projectId='+h.job.projectId+'&chatId='+created.id);
 assert.equal(chat.messages.at(-1).state,'stopped');assert.equal(chat.messages.at(-1).role,'assistant');assert.equal(chat.messages.at(-1).text,'Stopped.');
 const next=await send('Do second','second');await until(()=>h.streams[1]);assert.match(h.requests[1].message,/\(stopped before it was done\) Do first/);
 h.event(1,'run.failed',{error:'quota'});h.streams[1].close();await until(async()=>(await h.get(next.id)).state==='failed');
 await send('Other','third');await until(()=>h.streams[2]);assert.match(h.requests[2].message,/\(refused\) Do second/);h.finish(2)});

test('Stop and send closes only the superseded question and the next message can run',async t=>{
 const h=await computer(t),id=await h.start(),answer=h.tool('project_ask',question);
 const q=await until(async()=>(await h.chat()).questions?.[0]);
 await h.queue(id,'instead');await h.call('/agent/stop',{id,then:'instead'});await answer;
 h.event(0,'run.cancelled');await until(()=>h.streams[1]);
 assert.deepEqual((await h.chat()).questions,[]);
 await assert.rejects(h.call('/agent/answer',{id,question:q.key,answers:{answer:['Old']}}),/closed/);
 const next=(await h.chat()).runs.find(r=>r.id!==id);await h.queue(next.id,'later');
 h.finish(1);await until(()=>h.streams[2]);h.finish(2);await until(async()=>!(await h.chat()).runs.length);
 assert.equal(h.requests.length,3);
});

for(const stop of [true,false])test('a stalled project check ends without writing on '+(stop?'Stop':'its own deadline'),async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'check-stop-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const bridge=createBridge(),run=new AgentRun({mode:'full',projectDir:dir});run.bridge=bridge.open(run);
 const pending=Promise.withResolvers();let signal;
 const s=stream(run,(what,body,act,owner,abort)=>{if(what==='check'){signal=abort;return pending.promise}return new Promise(()=>{})});
 s.event('aqeelos.code',{handle:'test'});
 const job=bridge.job({id:'action',run:run.bridge,tool:'project_write',args:{path:'after.txt',content:'too late'}});
 await until(()=>signal);
 const start=Date.now();if(stop)run.stop();
 const result=await job;assert.ok(Date.now()-start<(stop?1000:6000));assert.equal(signal.aborted,true);
 assert.equal(result.state,'failed');assert.equal(result.text,stop?'Stopped.':'Could not check access. Try again.');
 pending.resolve({ok:true});s.end();await s.result;await bridge.close(run.bridge);
 await assert.rejects(readFile(path.join(dir,'after.txt')),{code:'ENOENT'})
});
test('a phone or desktop can recover a started send by id across restart without a second launch',async t=>{
 const h=await computer(t),query='/sent?projectId='+h.job.projectId+'&id=first';
 assert.deepEqual(await h.call(query),{state:'unknown',running:false});
 await h.start();const sent=await h.call(query);
 assert.ok(sent.turnId);assert.deepEqual(sent,{state:'started',running:true,chatId:h.job.chatId,turnId:sent.turnId});
 assert.deepEqual(await h.call(query+'&chatId=different'),{state:'unknown',running:false});
 h.finish(0);await until(async()=>!(await h.chat()).runs.length);
 const fresh=await h.reopen();assert.deepEqual(await fresh.call(query+'&chatId='+h.job.chatId),{...sent,running:false});
 assert.equal((await fresh.send('Again','first')).turnId,sent.turnId);assert.equal(h.requests.length,1)
});
import {SideBrowser} from './browser.mjs';
// Keep the local route and queue real. Substitute only the browser transport.
function browserFixture(t,h,seen){
 t.mock.method(globalThis,'fetch',async(url,opts)=>Response.json(await h.call(new URL(url).pathname.slice('/api/workspace'.length),JSON.parse(opts.body))));
 const proto=SideBrowser.prototype;
 t.mock.method(proto,'aiTab',async()=>{});
 for(const [method,action] of Object.entries({start:'start',text:'text',clickRef:'click',navigate:'open',key:'key',history:'back',type:'type',focusRef:'focus'})){
  t.mock.method(proto,method,async function(){
   if(!['start','text'].includes(action))await this.beforeInput();
   seen.push(action);return {text:'ok'}})}
}
test('browser reads have no confirmation, typing and submit each have one, and a stopped job cannot press Enter',async t=>{
 const h=await computer(t),seen=[];
 browserFixture(t,h,seen);
 let wanted=true;
 h.aqeelos.engine=async(what,{job})=>{assert.equal(what,'check');assert.equal(job,'browser');seen.push('check');
  if(!wanted)throw Object.assign(Error('Stopped.'),{status:409});wanted=false};
 assert.equal((await h.browser({action:'read'})).state,'complete');assert.deepEqual(seen,['start','text']);seen.length=0;
 const result=await h.browser({action:'type',ref:'4',text:'draft',submit:true});
 assert.deepEqual(seen,['start','check','focus','type','check']);assert.match(result.text,/Typed\. Submit was not confirmed/);
 for(const action of ['open','click','press','back']){
  seen.length=0;assert.equal((await h.browser({action,ref:'4'})).state,'failed');assert.deepEqual(seen,['start','check'])}
});
// 2 Jan 2027: aqeelOS's models were told to call a tool they do not have, and never where the project's own pages are
test('a model of aqeelOS opens the project\'s pages by their path, and what it makes stands in the chat with no tool for it',async t=>{
 const h=await computer(t),id=await h.start({kind:undefined,mode:'full'}),seen=[],{instructions,bridge}=h.requests[0],home='http://127.0.0.1:4322/preview/'+h.job.projectId+'/';
 assert.doesNotMatch(instructions,/show_output|next_steps|app tool|browser_open/);assert.match(instructions,/computer_browser/);assert.ok(instructions.includes(home));
 browserFixture(t,h,seen);t.mock.method(SideBrowser.prototype,'navigate',async u=>{seen.push(u);return {title:'Page',url:u}});
 for(const [url,at] of [['outputs/menu/index.html',home+'outputs/menu/index.html'],['/about.html',home+'about.html'],['outputs/menu/index.md',home+'outputs/menu/index.md'],['localhost:5173/','localhost:5173/'],['127.0.0.1:5173','127.0.0.1:5173'],['example.com/a.html','example.com/a.html'],['https://example.com','https://example.com']]){
  seen.length=0;assert.equal((await h.browser({action:'open',url,bridge})).state,'complete');assert.equal(seen.at(-1),at)}
 seen.length=0;await h.browser({action:'open',url:'about.html',chatId:'chat:1'});assert.equal(seen.at(-1),'about.html','outside a project an address stays as it is');
 const write=(name,content)=>h.tool('project_write',{path:name,content}),made=async()=>(await h.get(id)).events.filter(e=>e.type==='output').map(e=>[e.slug,e.title,e.kind]);
 await write('src/outputs/no/index.html','x');assert.deepEqual(await made(),[]);
 await write('outputs/menu/index.html','<h1>Menu</h1>');assert.deepEqual(await made(),[['menu','menu','design']]);
 await write('outputs/menu/output.json','{"kind":"doc","title":"Menu brief","entry":"index.html"}');assert.deepEqual(await made(),[['menu','Menu brief','doc']]);
 assert.equal((await h.tool('project_run',{command:'mkdir -p outputs/sales && echo Sales > outputs/sales/index.md'})).state,'done');
 assert.deepEqual((await made()).map(x=>x[0]),['menu','sales']);
 h.finish(0,{output:'Made.'});await until(async()=>!(await h.chat()).runs.length);assert.deepEqual((await h.chat()).messages.at(-1).outputs,['menu','sales'])
});
test('cancelling a first phone message before admission removes only the untouched provisional chat',async t=>{
 const h=await computer(t),{projectId}=h.job,sendId='cancelled';
 const first=await h.call('/chat',{projectId,sendId});
 h.aqeelos.work=async()=>({started:false});
 await assert.rejects(h.send('Draft',sendId,{chatId:first.id,waitingId:sendId}),/no longer waiting/);
 const projects=(await (await h.reopen()).call('/list')).projects;
 assert.deepEqual(projects.find(p=>p.id===projectId).chats.map(c=>c.id),[h.job.chatId]);assert.equal(h.requests.length,0)
});

test('a delayed browser Yes cannot cross Stop, a new pairing, or a remote refusal on recheck',async t=>{
 for(const cause of ['stop','pair','remote']){
  const h=await computer(t),id=await h.start(),asked=Promise.withResolvers(),resume=Promise.withResolvers(),actions=[];
  browserFixture(t,h,actions);
  let count=0;
  h.aqeelos.engine=async what=>{if(what!=='check')return;
   if(++count>1)throw Object.assign(Error('Access changed.'),{status:403});
   asked.resolve();await resume.promise};
  const result=h.browser({action:'click',ref:3,bridge:h.requests[0].bridge});
  await asked.promise;
  if(cause==='stop')await h.call('/agent/stop',{id});
  if(cause==='pair')h.aqeelos.pairing=()=> 'another';
  if(cause==='remote')await sleep(330);
  resume.resolve();assert.equal((await result).state,'failed');
  assert.deepEqual(actions,['start']);assert.equal(count,cause==='remote'?2:1);
  t.mock.restoreAll();delete h.aqeelos.pairing;h.finish(0);await until(async()=>['stopped','complete'].includes((await h.get(id)).state))
 }
});
