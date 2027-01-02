import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm,realpath,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Workspace} from './workspace.mjs';
import {createBridge} from './bridge.mjs';
import {AgentRun} from './agent.mjs';

async function project(t){
 const root=await realpath(await mkdtemp(path.join(tmpdir(),'code-safety-')));t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5}));
 const store=await new Workspace(path.join(root,'data')).init(),p=store.state.projects[0],a=p.chats[0],b=await store.createChat(p.id),dir=await store.folder(p.id);
 const put=async(name,bytes)=>{await mkdir(path.dirname(path.join(dir,name)),{recursive:true});await writeFile(path.join(dir,name),bytes)};
 return {root,store,p,id:p.id,a,b,dir,put,read:name=>readFile(path.join(dir,name))}}
test('project inventory and recorder include ordinary source, workflows and file 401, without leaking private paths',async t=>{
 const {store,id,dir,put,a,read}=await project(t);
 for(let i=0;i<401;i++)await put('many/f'+i+'.js','fixture');
 const files=['src/api.py','src/app.go','src/main.rs','go.mod','.github/workflows/check.yml','zed.js','Makefile'];
 const hidden=['.env','.git/config','credentials.json','key.pem','production.credentials.json','local.env.json','config.secret.yaml','prod-private-key.json','node_modules/test.js','dist/out.js','scratch/notes.py','src/local.js','src/value.secret','vendor/lib.rs','__pycache__/a.py'];
 await put('.gitignore','scratch/\n*.secret\nvendor/\n');await put('src/.gitignore','local.js\n');
 for(const n of hidden)await put(n,'private fixture');
 const before=await store.snapshot(id),bridge=createBridge(store),run=new AgentRun({projectId:id,chatId:a.id,projectDir:dir,mode:'auto'}),key=bridge.open(run);
 for(const n of files)assert.equal((await bridge.job({run:key,tool:'project_write',args:{path:n,content:'source'}})).state,'done',n);
 const names=await store.listFiles(id);
 for(const n of files)assert.ok(names.includes(n),n);
 for(const n of hidden)assert.ok(!names.includes(n),n);
 assert.doesNotMatch(await store.context(id),/private fixture/);
 for(const n of hidden)assert.equal((await bridge.job({run:key,tool:'project_read',args:{path:n}})).state,'failed',n);
 for(const tool of ['project_list','project_search'])assert.doesNotMatch((await bridge.job({run:key,tool,args:{pattern:'private fixture',depth:4}})).text,/private fixture|credentials.json|node_modules/);
 const v=await store.record(id,before,'Captured');assert.deepEqual(v.files,[...files].sort());
 await store.restore(id,v.id);for(const n of files)await assert.rejects(read(n),{code:'ENOENT'});bridge.close(key)
});
test('binary and large changes survive delete, move, overwrite, restore and restart byte for byte',async t=>{
 const {root,store:w,id,put,read}=await project(t),png=Buffer.from([137,80,78,71,13,10,26,10,0,255,254]),big=Buffer.from('123456\r\n'.repeat(120000));
 for(const [n,bytes] of [['logo.png',png],['long.md',big],['odd.txt',png]]){
  await put(n,bytes);const v=await w.deleteFile(id,n);assert.ok(v?.id,n);assert.ok((await w.changes(id,v.id)).files[0].skipped);
  await w.restore(id,v.id);assert.deepEqual(await read(n),bytes);
  const moved=await w.moveFile(id,n,'dir/'+n);assert.deepEqual(await read('dir/'+n),bytes);await w.restore(id,moved.id);assert.deepEqual(await read(n),bytes);
 }
 await w.writeAsset(id,'logo.png',Buffer.from('new'));const restored=await new Workspace(path.join(root,'data')).init();await restored.revertFile(id,restored.project(id).versions[0].id,'logo.png');assert.deepEqual(await read('logo.png'),png);
 const before=await restored.snapshot(id);await put('logo.png','replaced');const v=await restored.record(id,before,'External');await restored.restore(id,v.id);assert.deepEqual(await read('logo.png'),png);
});
test('refuse uncovered changes before touching any file, and never merge a manual save into autosave',async t=>{
 const {store:w,id,put,read,p}=await project(t);
 await put('huge.txt',Buffer.alloc(16*1024*1024+1));await put('first.txt','safe');
 await assert.rejects(w.deleteFile(id,'huge.txt'),/16 MiB/);await assert.rejects(w.apply(id,[{path:'first.txt',content:'lost'},{path:'huge.txt',content:''}],'Too large'),/16 MiB/);
 assert.equal(String(await read('first.txt')),'safe');await w.apply(id,[{path:'first.txt',content:'1'}],'Edit first.txt');
 await put('first.txt','hand');const v=await w.apply(id,[{path:'first.txt',content:'2'}],'Edit first.txt');await w.restore(id,v.id);assert.equal(String(await read('first.txt')),'hand');
 p.versions[0].bytes=512*1024*1024;await assert.rejects(w.deleteFile(id,'first.txt'),/512 MiB/);assert.equal(String(await read('first.txt')),'hand');
});

import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {createWorkspaceAPI} from './workspace-api.mjs';
async function helper(root,options={}){
 const handler=await createWorkspaceAPI({root,token:'fixture',env:{},platform:{},appUrl:()=> 'http://test.invalid',findExecutable:async()=>null,...options});
 return async (route,data)=>{
  const url='/api/workspace'+route,req=Object.assign(Readable.from(data?[JSON.stringify(data)]:[]),{headers:{'x-local-token':'fixture'},method:data?'POST':'GET',url});let result;
  await handler(req,new EventEmitter(),new URL(url,'http://test.invalid'),(status,body)=>{assert.ok(status<400,JSON.stringify(body));result=body});return result}}
async function interleave(t){
 const {root,store,id,dir,a,b,put,read}=await project(t),bridge=createBridge(store),attachments=[{id:'sample.png',name:'sample.png'}];
 const edit=async(c,turn,files)=>{
  c.messages.push({role:'user',text:turn,turnId:turn,time:1,attachments});
  const run=new AgentRun({projectId:id,chatId:c.id,turnId:turn,projectDir:dir,mode:'auto'}),key=bridge.open(run);
  for(const [name,content] of Object.entries(files)){
   await bridge.job({run:key,tool:'project_read',args:{path:name}});
   assert.equal((await bridge.job({run:key,tool:'project_write',args:{path:name,content}})).state,'done')}
  c.messages.push({role:'assistant',text:'Done',files:Object.keys(files),time:1});bridge.close(key);await store.persist()};
 await put('same.txt','base');await put('mine.txt','original');
 await edit(a,'first',{'mine.txt':'A1','same.txt':'A1','hand.txt':'A1','mixed.txt':'A1'});
 await edit(b,'second',{'other.txt':'B','same.txt':'B','mixed.txt':'B'});await put('hand.txt','manual');
 await edit(a,'third',{'mine.txt':'A2','mixed.txt':'A2'});
 const call=await helper(root),back=body=>call('/chat/rewind',{projectId:id,chatId:a.id,index:0,...body});
 return {call,back,root,read,put,id,b,a,attachments}}
test('rewind selects this chat and turn only, names manual and overlapping writes and keeps attachments',async t=>{
 const {back,root,read,id,b,a,attachments}=await interleave(t);
 const plan=await back({preview:true});assert.deepEqual(plan.files.map(f=>f.path).sort(),['hand.txt','mine.txt','mixed.txt','same.txt']);
 assert.deepEqual(plan.files.filter(f=>f.conflict).map(f=>f.path).sort(),['hand.txt','mixed.txt','same.txt']);
 await assert.rejects(back({code:true,conversation:true}),/preview|update/i);
 const done=await back({token:plan.token,conversation:true,paths:['mine.txt']});assert.deepEqual(done.attachments,attachments);assert.equal(done.prompt,'first');
 for(const [f,want] of Object.entries({'mine.txt':'original','other.txt':'B','same.txt':'B','hand.txt':'manual','mixed.txt':'A2'}))assert.equal(String(await read(f)),want);
 const w=await new Workspace(path.join(root,'data')).init();assert.equal(w.chat(id,a.id).messages.length,0);assert.equal(w.chat(id,b.id).messages.length,2);
 await w.restore(id,done.versionId);assert.equal(String(await read('mine.txt')),'A2')});
test('a preview is bound to disk, chat and selection. A stale or forged one touches nothing',async t=>{
 const {back,read,put}=await interleave(t);const plan=await back({preview:true});
 await assert.rejects(back({paths:['other.txt'],token:plan.token}),/preview/i);
 await put('same.txt','later');await assert.rejects(back({paths:['mine.txt','same.txt'],token:plan.token}),/changed/i);
 assert.equal(String(await read('mine.txt')),'A2');assert.equal(String(await read('same.txt')),'later');
 const again=await back({preview:true});await back({paths:['same.txt'],token:again.token});assert.equal(String(await read('same.txt')),'base');
 await assert.rejects(back({paths:['same.txt'],token:again.token}),/changed/i)});
test('old chats can go back in conversation only and legacy JSON versions remain readable',async t=>{
 const {root,id,store,p,a,put,read}=await project(t);await put('note.txt','now');
 a.messages.push({role:'user',text:'old',time:0},{role:'assistant',files:['note.txt'],versionId:'legacy',time:1});
 p.versions.push({id:'legacy',files:['note.txt'],time:1,label:'Historical'});await store.persist();
 const dir=path.join(root,'data','versions','legacy');await mkdir(dir,{recursive:true});await writeFile(path.join(dir,'note.txt.json'),JSON.stringify({path:'note.txt',previous:'then'}));
 const call=await helper(root),body={projectId:id,chatId:a.id,index:0};
 const plan=await call('/chat/rewind',{...body,preview:true});assert.deepEqual(plan.files,[]);assert.ok(plan.unlinked);
 await call('/chat/rewind',{...body,conversation:true,paths:[],token:plan.token});assert.equal(String(await read('note.txt')),'now');
 const check=await call('/changes?projectId='+id+'&versionId=legacy&preview=1');assert.equal(check.files[0].path,'note.txt');
 await call('/restore',{projectId:id,versionId:'legacy',token:check.token,paths:['note.txt']});assert.equal(String(await read('note.txt')),'then')});

async function waiting(run){for(let i=0;i<100&&!run.pending.size;i++)await new Promise(r=>setTimeout(r,5));assert.equal(run.pending.size,1);return [...run.pending.values()][0].event}
test('both writes and edits show changes and refuse stale approvals, including a newly created target',async t=>{
 const {store,id,a,dir,put,read}=await project(t),bridge=createBridge(store),run=new AgentRun({projectId:id,chatId:a.id,projectDir:dir,mode:'ask'}),key=bridge.open(run);
 for(const [tool,name] of [['project_edit','edit.md'],['project_write','write.md'],['project_write','new.md']]){
  if(name!=='new.md')await put(name,'before');
  if(name==='write.md')assert.equal((await bridge.job({run:key,tool:'project_read',args:{path:name}})).state,'done');
  const job=bridge.job({run:key,tool,args:{path:name,content:'after',old_text:'before',new_text:'after'}}),ev=await waiting(run);
  await put(name,'independent');run.decide(ev.key,'accept');const answer=await job;
  assert.equal(String(await read(name)),'independent');assert.equal(answer.state,'failed');assert.match(answer.text,/read the file again/i);
  assert.match(ev.detail,/\+ after/);if(name!=='new.md')assert.match(ev.detail,/- before/);assert.throws(()=>run.decide(ev.key,'accept'),/no longer pending/)}
 bridge.close(key)});
test('approve once, decline and expiry are distinct. Long approval text can be read only while pending',async t=>{
 const {store,id,a,dir,read}=await project(t),bridge=createBridge(store),run=new AgentRun({projectId:id,chatId:a.id,projectDir:dir,mode:'ask'}),key=bridge.open(run);
 const send=(name,content)=>bridge.job({run:key,tool:'project_write',args:{path:name,content}});
 const text='Line\n'.repeat(12000)+'final word',first=send('first.txt',text),ev=await waiting(run);
 assert.ok(ev.detail.length<3000);assert.ok(ev.more);assert.match(run.review(ev.key,48000).text,/final word/);
 assert.throws(()=>run.decide(ev.key,'acceptForSession'),/once/i);run.decide(ev.key,'accept');assert.equal((await first).state,'done');
 assert.throws(()=>run.review(ev.key,0),/no longer pending/);
 const second=send('second.txt','two'),ev2=await waiting(run);run.decide(ev2.key,'decline');assert.match((await second).text,/declined/);
 const third=send('third.txt','three'),ev3=await waiting(run);run.expire(ev3.key);assert.match((await third).text,/timed out/i);assert.equal(ev3.status,'expired');
 await assert.rejects(read('second.txt'),{code:'ENOENT'});await assert.rejects(read('third.txt'),{code:'ENOENT'});bridge.close(key)});

async function until(test){for(let i=0;i<200;i++){const x=await test();if(x)return x;await new Promise(r=>setTimeout(r,10))}assert.fail('Timed out waiting for the local helper')}
async function managed(t){
 const {root,id,a,b,read}=await project(t),requests=[],streams=[],models=[];let dispatch;
 const aqeelos={serve:x=>{dispatch=x.work},autoUpdate(){},state:async()=>({paired:true,user:'fixture'}),engine:async()=>{},reportUsage:async()=>{},
  agentModel:async(agent,act,options)=>{assert.ok(options.fresh);models.push(agent);return {engine:true,engineModels:[{provider:'demo',models:['kite'],efforts:{kite:['low']}}]}},
  engineRun:async body=>{requests.push(body);return new Response(new ReadableStream({start(controller){streams.push(controller)}}))}};
 const call=await helper(root,{aqeelos,status:async()=>({ready:true})}),job={projectId:id,chatId:a.id,provider:'aqeelos',osOnly:true,mode:'ask',model:'demo::kite',effort:'low',kind:'app'};
 const chat=()=>call('/chat?projectId='+id+'&chatId='+a.id),send=prompt=>call('/agent',{...job,prompt});
 const finish=i=>{streams[i].enqueue(new TextEncoder().encode('data: {"type":"run.completed"}\n\n'));streams[i].close()};
 const first=await send('first task');await until(async()=>{const r=await call('/agent?id='+first.id);assert.notEqual(r.state,'failed',r.error||'engine start');return streams.length});
 const queue=(n='item-1')=>call('/agent/steer',{...job,id:first.id,after:{key:n,prompt:'second task',model:job.model,provider:job.provider,mode:'ask',effort:job.effort}});
 return {root,id,a,b,chat,send,requests,streams,call,first,finish,queue,models,dispatch,read}}
test('paired helper runs After exactly once with no client observing completion and rechecks the signed-in model',async t=>{
 const {queue,requests,streams,finish,chat,models,call,dispatch,id,a,read}=await managed(t);
 await Promise.all([queue(),queue()]);assert.equal((await chat()).after.length,1);
 finish(0);await until(()=>streams.length===2);assert.equal(requests.length,2);assert.match(requests[1].message,/second task/);assert.equal(requests[1].model,'kite');assert.ok(models.length>=2);
 const edit=dispatch({kind:'bridge',run:requests[1].bridge,tool:'project_write',args:{path:'menu.py',content:'demo'}});
 const run=await until(async()=>{const r=(await chat()).runs[0];return r?.state==='waiting'&&r});
 const e=(await call('/agent?id='+run.id)).events.find(e=>e.type==='approval');await call('/agent/decide',{id:run.id,approval:e.key,decision:'accept'});assert.equal((await edit).state,'done');
 finish(1);await until(async()=>!(await chat()).runs.length);assert.equal(String(await read('menu.py')),'demo');
 const c=await chat();assert.equal(c.messages.filter(x=>x.text==='second task').length,1);assert.equal(c.after.length,0);
 const plan=await call('/chat/rewind',{projectId:id,chatId:a.id,index:c.messages.findIndex(m=>m.text==='second task'),preview:true});assert.equal(plan.files[0].path,'menu.py');
 assert.equal(requests.length,2)});
test('Stop pauses After, even across a restart. Two windows cannot both resume it',async t=>{
 const {call,first,queue,finish,streams,chat,requests,id,a,root}=await managed(t);await queue();await call('/agent/stop',{id:first.id});finish(0);await until(async()=>!(await chat()).runs.length);
 const c=await chat();assert.ok(c.afterPaused);assert.equal(c.after.length,1);assert.equal(requests.length,1);
 const copy=await new Workspace(path.join(root,'data')).init();assert.equal(copy.chat(id,a.id).after[0].prompt,'second task');
 const resume=()=>call('/agent/steer',{projectId:id,chatId:a.id,resume:'item-1'});await Promise.allSettled([resume(),resume()]);
 await until(()=>streams.length===2);finish(1);await until(async()=>!(await chat()).runs.length);assert.equal(requests.length,2);assert.equal((await chat()).after.length,0)});

test('a managed write keeps an existing output in its original format',async t=>{
 const {store,id,dir,a,put,read}=await project(t),bridge=createBridge(store);
 const run=bridge.open(new AgentRun({projectId:id,chatId:a.id,projectDir:dir,mode:'auto'})),name='outputs/report/output.json';
 await put(name,'{"kind":"doc"}');
 assert.equal((await bridge.job({run,tool:'project_read',args:{path:name}})).state,'done');
 const write=kind=>bridge.job({run,tool:'project_write',args:{path:name,content:JSON.stringify({kind,title:'A title'})}});
 assert.equal((await write('deck')).state,'failed');assert.deepEqual(JSON.parse(await read(name)),{kind:'doc'});
 assert.equal((await write('doc')).state,'done');bridge.close(run)
});

test('one preview restores only the artifact across mixed versions, with undo and stale checks',async t=>{
 const {root,store,id,a,b,read,put}=await project(t),name='outputs/book/index.md',image='outputs/book/cover.png',other='outputs/books/index.md',bytes=Buffer.from([0,128,255]);
 const first=await store.change(id,[{path:name,content:'first'},{path:image,content:bytes}],'Book',{chatId:a.id,turnId:'first'});
 await store.change(id,[{path:name,content:'next'},{path:other,content:'other'},{path:image,content:null}],'Mixed',{chatId:a.id,turnId:'next'});
 await store.change(id,[{path:name,content:'third'},{path:'outputs/book/new.txt',content:'new'}],'Third',{chatId:b.id,turnId:'third'});
 const call=await helper(root),preview=()=>call('/changes?projectId='+id+'&versionId='+first.id+'&preview=1&artifact=book'),apply=(p,paths=p.files.map(f=>f.path))=>call('/restore',{projectId:id,versionId:first.id,artifact:'book',paths,token:p.token});
 const plan=await preview();assert.equal(plan.artifact,'book');assert.equal(plan.files.find(f=>f.path===name).before,'first');assert.ok(plan.files.find(f=>f.path===name).conflict);
 assert.ok(!plan.files.some(f=>f.path===other));await assert.rejects(apply(plan,[other]),/preview/);
 await put(name,'manual');await assert.rejects(apply(plan),/changed/);assert.equal(String(await read(name)),'manual');
 const next=await preview();assert.ok(next.files.find(f=>f.path===name).conflict);
 const done=await apply(next);assert.equal(String(await read(name)),'first');assert.deepEqual(await read(image),bytes);assert.equal(String(await read(other)),'other');
 await assert.rejects(read('outputs/book/new.txt'),{code:'ENOENT'});
 const proof=await call('/changes?projectId='+id+'&versionId='+done.versionId+'&preview=1');
 await call('/restore',{projectId:id,versionId:done.versionId,paths:proof.files.map(f=>f.path),token:proof.token});
 assert.equal(String(await read(name)),'manual');assert.equal(String(await read('outputs/book/new.txt')),'new');await assert.rejects(read(image),{code:'ENOENT'})
});

test('two rewinds in this chat follow an unbroken chain, including a write undone after a hand edit',async t=>{
 const {root,store,id,a,b,put,read}=await project(t),names=['own','hand','other','command'];
 for(const name of names)await put(name,'base');
 async function write(turn){a.messages.push({role:'user',text:turn,turnId:turn});await store.change(id,names.map(path=>({path,content:turn})),turn,{chatId:a.id,turnId:turn})}
 await write('one');await put('hand','hand');
 await store.change(id,[{path:'other',content:'other'}],'Other',{chatId:b.id,turnId:'other'});
 await store.change(id,[{path:'command',content:'command'}],'Run command');
 await write('two');
 const call=await helper(root),go=(index,args)=>call('/chat/rewind',{projectId:id,chatId:a.id,index,...args});
 const first=await go(1,{preview:true});await go(1,{token:first.token,paths:names,conversation:true});
 const second=await go(0,{preview:true});assert.deepEqual(second.files.filter(x=>!x.conflict).map(x=>x.path),['own']);
 await go(0,{token:second.token,paths:['own'],conversation:true});assert.equal(String(await read('own')),'base');
 for(const name of names.slice(1))assert.equal(String(await read(name)),name)
});

import {createMulti} from './multi.mjs';
test('Keep saves one recoverable batch for binary replacement and deletion and refuses a changed source',async t=>{
 const {root,store,id,a,put,read}=await project(t),before=Buffer.from([0,23]),after=Buffer.from([0,42]);
 await put('image.png',before);await put('old.png',before);
 const multi=createMulti({root,store,startAgent:({cwd})=>({id:'draft',state:'complete',finished:Promise.all([writeFile(path.join(cwd,'image.png'),after),rm(path.join(cwd,'old.png'))])})});
 const body={projectId:id,chatId:a.id,prompt:'Test',variants:[{provider:'codex'}]},run=await multi.compare(body);
 for(let i=0;i<100&&!a.messages.length;i++)await new Promise(r=>setTimeout(r,5));
 const keep=()=>multi.keep({...body,compareId:run.id,key:'a',force:true});
 await put('image.png','hand');await assert.rejects(keep,/image.png/);assert.deepEqual(await read('old.png'),before);
 await put('image.png',before);const result=await keep();assert.ok(result.versionId);assert.deepEqual(await read('image.png'),after);
 await assert.rejects(read('old.png'),{code:'ENOENT'});await store.restore(id,result.versionId);assert.deepEqual(await read('old.png'),before);assert.deepEqual(await read('image.png'),before)
});

test('an uncovered asset never blocks a command or branch switch and recording failure keeps the real output',async t=>{
 const {root,dir,store,id,put,read,p}=await project(t),bridge=createBridge(store),run=new AgentRun({projectId:id,projectDir:dir,mode:'full'}),key=bridge.open(run);
 const job=command=>bridge.job({run:key,tool:'project_run',args:{command}});
 const {execFileSync}=await import('node:child_process'),git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8'});
 git('init','-q','-b','main');git('-c','user.name=Example','-c','user.email=dev@example.com','commit','-qm','start','--allow-empty');git('branch','next');
 await put('movie.mp4',Buffer.alloc(17*1024*1024));await put('x.txt','start');
 const call=await helper(root,{findExecutable:async n=>n==='git'?'git':null,env:{PATH:process.env.PATH}});
 const switched=await call('/git/run',{projectId:id,action:'switch',branch:'next'});assert.equal(git('branch','--show-current').trim(),'next');assert.ok(!switched.warning);
 const r=await job('printf done >> x.txt; cp movie.mp4 output.mp4; printf success');
 assert.equal(r.state,'done');assert.match(r.text,/success\n\(exit code 0\).*output.mp4 not covered by undo/s);assert.doesNotMatch(r.text,/movie/);
 assert.equal(String(await read('x.txt')),'startdone');assert.deepEqual(p.versions[0].files,['x.txt']);
 assert.equal(String(await store.previousBytes(p.versions[0],'x.txt')),'start');
 t.mock.method(store,'record',async()=>{throw Error('No change made.')});
 const failure=await job('printf ran; exit 7');assert.match(failure.text,/ran\n\(exit code 7\).*undo copy/s);assert.doesNotMatch(failure.text,/No change made/);
 assert.equal(run.events.at(-1).exitCode,7);assert.match(run.events.at(-1).output,/undo copy/);
 t.mock.method(store,'snapshot',async()=>{throw Error('unavailable')});
 assert.match((await job('printf launched')).text,/launched.*exit code 0.*undo copy/s);bridge.close(key)
});
test('command snapshots reuse unchanged bytes and report only changed files beyond the batch',async t=>{
 const {store,id,put}=await project(t),chunk=Buffer.alloc(14*1024*1024);
 for(const name of ['a','b','c','d','e','f'])await put(name,chunk);
 const a=await store.snapshot(id),b=await store.snapshot(id);assert.strictEqual(a.a,b.a);assert.equal(a.e,undefined);
 await put('e',chunk.fill(1));const skipped=[];await store.record(id,b,'command',skipped);assert.deepEqual(skipped,['e'])
});

test('only the confirmed oldest versions free space and leave current files alone',async t=>{
 const {root,id,store,p,read}=await project(t);
 const v=await store.apply(id,[{path:'a.txt',content:'first'}],'first');v.time=1;
 await store.apply(id,[{path:'a.txt',content:'second'}],'second');v.bytes=512*1024*1024;await store.persist();
 const preview=store.versionList(id).versions[0].storage;
 assert.equal(preview.count,1);assert.equal(preview.through,1);assert.ok(preview.used>=preview.limit);
 await assert.rejects(store.removeOldest(id,'wrong'),/Versions changed/);assert.equal(p.versions.length,2);
 const call=await helper(root),plan=(await call('/versions?projectId='+id)).versions[0].storage;
 assert.deepEqual(await call('/restore',{projectId:id,removeOldest:plan.token}),{removed:1});
 const w=await new Workspace(path.join(root,'data')).init();assert.equal(w.project(id).versions.length,1);
 await assert.rejects(readFile(path.join(root,'data','versions',v.id)),{code:'ENOENT'});
 assert.equal(String(await read('a.txt')),'second');await w.deleteFile(id,'a.txt')
});

import fs from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import {revision} from './workspace.mjs';
for(const remove of [false,true])test((remove?'delete':'replace')+' keeps the editor save at the backup link and reports a conflict',async t=>{
 const {store,id,dir,p,put,read}=await project(t),target=path.join(dir,'note.txt');
 await put('note.txt','base');const link=fs.link;
 t.mock.method(fs,'link',async(src,dst)=>{if(src===target)await put('note.txt','editor');return link(src,dst)});
 syncBuiltinESMExports();
 try{
  await assert.rejects(store.change(id,[{path:'note.txt',expected:revision('base'),content:remove?null:'generated'}],'edit'),/changed.*Versions/);
  assert.equal(String(await read('note.txt')),'editor');assert.equal(String(await store.previousBytes(p.versions[0],'note.txt')),'editor');
  assert.equal(String(await store.previousBytes(p.versions[1],'note.txt')),'base');assert.ok(p.versions[1].incomplete)
 }finally{t.mock.restoreAll();syncBuiltinESMExports()}
});
test('a new file arriving during publication wins the path',async t=>{
 const {store,id,dir,put,read}=await project(t),target=path.join(dir,'note.txt');
 await put('note.txt','base');const link=fs.link;
 t.mock.method(fs,'link',async(src,dst)=>{await link(src,dst);if(src===target){await put('arriving','second save');await fs.rename(path.join(dir,'arriving'),target)}});
 syncBuiltinESMExports();
 try{
  await assert.rejects(store.apply(id,[{path:'note.txt',content:'from Code'}],'edit',{expected:revision('base')}),/changed/);
  assert.equal(String(await read('note.txt')),'second save')
 }finally{t.mock.restoreAll();syncBuiltinESMExports()}
});

test('interactive save, move and delete need a read revision for existing files',async t=>{
 const {root,id,store,put,read}=await project(t);await put('a.txt','manual');
 const call=await helper(root),file={projectId:id,path:'a.txt'};
 await assert.rejects(call('/file',{...file,content:'old'}),/Read a.txt/);
 await assert.rejects(call('/file/delete',file),/Read a.txt/);
 await assert.rejects(call('/file/move',{projectId:id,from:'a.txt',to:'other.txt'}),/Read a.txt/);
 await assert.rejects(store.change(id,[{path:'a.txt',content:null}],'Delete',{requireExpected:true}),/Read a.txt/);
 await assert.rejects(call('/file',{...file,expected:null,content:'new'}),/changed/);assert.equal(String(await read('a.txt')),'manual');
 await call('/file',{...file,expected:revision('manual'),content:'checked'});assert.equal(String(await read('a.txt')),'checked')
});

test('move, delete, undo and Keep retain executable bits and reject changed permissions',async t=>{
 const {root,id,store,a,dir,put}=await project(t),name='run.sh',mode=async n=>(await fs.stat(path.join(dir,n))).mode&0o777;
 await put(name,'run');await fs.chmod(path.join(dir,name),0o755);
 const v=await store.moveFile(id,name,'moved.sh');assert.equal(await mode('moved.sh'),0o755);
 await store.restore(id,v.id);assert.equal(await mode(name),0o755);
 const deleted=await store.deleteFile(id,name);await store.revertFile(id,deleted.id,name);assert.equal(await mode(name),0o755);
 const multi=createMulti({root,store,startAgent:({cwd})=>({id:'draft',state:'complete',finished:Promise.all([
  fs.chmod(path.join(cwd,name),0o644),writeFile(path.join(cwd,'new.sh'),'new',{mode:0o755}).then(()=>fs.chmod(path.join(cwd,'new.sh'),0o755))])})});
 const data={projectId:id,chatId:a.id,prompt:'test',variants:[{provider:'codex'}]},job=await multi.compare(data);
 for(let i=0;i<100&&!a.messages.length;i++)await new Promise(r=>setTimeout(r,5));
 const keep=()=>multi.keep({...data,compareId:job.id,key:'a'});
 await fs.chmod(path.join(dir,name),0o700);await assert.rejects(keep(),/changed/);await fs.chmod(path.join(dir,name),0o755);
 const kept=await keep();assert.equal(await mode(name),0o644);assert.equal(await mode('new.sh'),0o755);
 const version=store.project(id).versions.find(v=>v.id===kept.versionId),plan=await store.planRestore(id,[version],version.id);
 assert.ok(plan.rows.has(name));await fs.chmod(path.join(dir,name),0o600);
 await assert.rejects(store.applyPlan(id,plan,{paths:[name],token:plan.token},'Undo',()=>{}),/changed/);
 await store.restore(id,kept.versionId);assert.equal(await mode(name),0o755)
});

test('workspace metadata and old backups become private without chmod on an opened project',async t=>{
 const {store,root}=await project(t),projectDir=path.join(root,'outside'),data=store.root;
 await mkdir(projectDir);await fs.chmod(projectDir,0o755);const p=await store.addFolder(projectDir);
 const regular=path.join(projectDir,'regular.txt');await writeFile(regular,'old');await fs.chmod(regular,0o644);
 const v=await store.apply(p.id,[{path:'regular.txt',content:'new'}],'test');
 const dir=path.join(data,'versions',v.id),paths=[data,store.statePath,path.join(data,'backups'),path.join(data,'versions'),dir,path.join(dir,'0.bin')];
 for(const n of paths)await fs.chmod(n,(await fs.stat(n)).isDirectory()?0o755:0o644);
 const w=await new Workspace(data).init();await w.persist();
 for(const n of [...paths,...(await fs.readdir(path.join(data,'backups'))).map(x=>path.join(data,'backups',x))]){
  const s=await fs.stat(n);assert.equal(s.mode&0o777,s.isDirectory()?0o700:0o600)}
 assert.equal((await fs.stat(projectDir)).mode&0o777,0o755);assert.equal((await fs.stat(regular)).mode&0o777,0o644)
});

test('answer review can read its last result even after a later manual edit',async t=>{
 const {root,id,a,store,put}=await project(t);await put('note.txt','before');
 const v=await store.apply(id,[{path:'note.txt',content:'result'}],'one',{chatId:a.id,turnId:'turn',expected:revision('before')});
 await put('note.txt','later');const call=await helper(root),url='/changes?projectId='+id+'&versionId='+v.id;
 assert.equal((await call(url)).files[0].after,'later');assert.equal((await call(url+'&recorded=1')).files[0].after,'result');
 const copy=path.join(root,'data','versions',v.id,'0.after');assert.equal((await fs.stat(copy)).mode&0o777,0o600);
 await writeFile(copy,'bad');await assert.rejects(call(url+'&recorded=1'),/damaged/)
});

test('a command changing only permissions is reviewable before and after another edit',async t=>{
 const {id,store,dir,put}=await project(t);await put('run','text');const file=path.join(dir,'run');
 await fs.chmod(file,0o644);const done=await store.beginUndo(id);await fs.chmod(file,0o755);
 const {version}=await done('Make executable');await fs.chmod(file,0o600);
 const mode=async recorded=>{const [f]=(await store.changes(id,version.id,{recorded})).files;return [f.beforeMode,f.afterMode]};
 assert.deepEqual(await mode(true),[0o644,0o755]);assert.deepEqual(await mode(false),[0o644,0o600])
});

test('uploads with a revision can create a file but cannot replace a newer asset',async t=>{
 const {id,store,read}=await project(t),file='pic.png',save=expected=>store.writeAsset(id,file,Buffer.from('old upload'),expected);
 await store.writeAsset(id,file,Buffer.from('new editor'),null);
 await assert.rejects(save(null),/changed/);await assert.rejects(save(undefined),/Read pic.png/);await assert.rejects(save(revision('previous')),/changed/);
 assert.equal(String(await read(file)),'new editor');
 await save(revision('new editor'));assert.equal(String(await read(file)),'old upload')
});

test('loss of link support between consecutive saves never removes the last edit',async t=>{
 const {store,id,put,read,p}=await project(t);await put('note.txt','original');
 const save=(from,content)=>store.apply(id,[{path:'note.txt',content}],'Edit note.txt',{expected:revision(from)});
 await save('original','first');
 const unsupported=async()=>{throw Object.assign(Error('unsupported'),{code:'ENOTSUP'})};
 t.mock.method(fs,'link',unsupported);t.mock.method(fs,'copyFile',unsupported);syncBuiltinESMExports();
 try{
  await assert.rejects(save('first','lost'));assert.equal(String(await read('note.txt')),'first');assert.ok(p.versions[0].incomplete);
  assert.equal(await store.previous(p.versions[0].id,'note.txt'),'first');assert.equal(p.versions[1].entries[0].after,revision('first'));
  fs.copyFile.mock.restore();syncBuiltinESMExports();await save('first','second');assert.equal(String(await read('note.txt')),'second')
 }finally{t.mock.restoreAll();syncBuiltinESMExports()}
});
test('a save through the open previous inode survives in Versions, including just before unlink',async t=>{
 const {store,id,put,read,p,dir}=await project(t);await put('note.txt','original');
 const handle=await fs.open(path.join(dir,'note.txt'),'r+'),unlink=fs.unlink;
 t.mock.method(fs,'unlink',async target=>{if(target.endsWith('-previous'))await writeFile(target,'before unlink');return unlink(target)});syncBuiltinESMExports();
 try{
  await assert.rejects(store.apply(id,[{path:'note.txt',content:'new'}],'Edit note.txt'),/changed.*Versions/);
  await handle.truncate(0);await handle.writeFile('late save');await handle.sync()
 }finally{await handle.close();t.mock.restoreAll();syncBuiltinESMExports()}
 await new Promise(r=>setTimeout(r,1250));assert.equal(String(await read('note.txt')),'new');
 const copies=await Promise.all(p.versions.map(v=>store.previous(v.id,'note.txt')));
 for(const text of ['original','before unlink','late save'])assert.ok(copies.includes(text),text)
});
test('startup repairs interrupted publication and leaves unjournaled names alone',async t=>{
 const {store,id,put,read,dir}=await project(t),target=path.join(dir,'note.txt');
 await put('note.txt','original');await put('.code-unrelated','leave');
 const code=`import fs from 'node:fs/promises';import {syncBuiltinESMExports} from 'node:module';
 import {Workspace} from ${JSON.stringify(new URL('./workspace.mjs',import.meta.url).href)};
 const [,root,id,target]=process.argv,s=await new Workspace(root).init(),link=fs.link;
 fs.link=async(a,b)=>{await link(a,b);if(a===target||b===target)process.exit(32)};syncBuiltinESMExports();
 await s.apply(id,[{path:'note.txt',content:'new'}],'Edit note.txt')`;
 const {execFileSync}=await import('node:child_process');
 assert.throws(()=>execFileSync(process.execPath,['--input-type=module','-e',code,store.root,id,target]),e=>e.status===32);
 assert.ok(['original','new'].includes(String(await read('note.txt'))));
 const opened=await new Workspace(store.root).init();
 assert.ok(['original','new'].includes(await opened.read(id,'note.txt')));assert.equal(String(await read('.code-unrelated')),'leave');
 assert.deepEqual((await fs.readdir(dir)).sort(),['.code-unrelated','note.txt'])
});
test('a directory replaced during a save cannot redirect cleanup or hide the project path',async t=>{
 const {store,id,put,dir,root}=await project(t),name='src/a.txt',src=path.join(dir,'src'),target=path.join(dir,name),other=path.join(root,'other');
 await put(name,'original');await mkdir(other);await writeFile(path.join(other,'a.txt'),'other');
 const link=fs.link,rename=fs.rename;
 const swap=async()=>{await rename(src,path.join(dir,'moved'));await symlink(other,src,'dir')};
 t.mock.method(fs,'link',async(a,b)=>{await link(a,b);if(a===target)await swap()});
 t.mock.method(fs,'rename',async(a,b)=>{await rename(a,b);if(a===target)await swap()});syncBuiltinESMExports();
 try{await assert.rejects(store.apply(id,[{path:name,content:'new'}],'Edit '+name),e=>/src\/a.txt.*Versions/.test(e.message)&&!/beside/.test(e.message))}
 finally{t.mock.restoreAll();syncBuiltinESMExports()}
 assert.equal(await readFile(path.join(other,'a.txt'),'utf8'),'other');assert.deepEqual(await fs.readdir(other),['a.txt'])
});
test('a crash immediately after atomic rename leaves a complete readable file on restart',async t=>{
 const {store,id,put,read,dir}=await project(t),target=path.join(dir,'note.txt');
 await put('note.txt','original');
 const code=`import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
 import {Workspace} from ${JSON.stringify(new URL('./workspace.mjs',import.meta.url).href)};
 const [,root,id,target]=process.argv,s=await new Workspace(root).init(),rename=fs.renameSync;
 fs.renameSync=(a,b)=>{rename(a,b);if(b===target)process.exit(31)};syncBuiltinESMExports();
 await s.apply(id,[{path:'note.txt',content:'new'}],'Edit note.txt')`;
 const {execFileSync}=await import('node:child_process');
 assert.throws(()=>execFileSync(process.execPath,['--input-type=module','-e',code,store.root,id,target]),e=>e.status===31);
 assert.equal(String(await read('note.txt')),'new');
 const opened=await new Workspace(store.root).init();assert.equal(await opened.read(id,'note.txt'),'new');assert.deepEqual(await fs.readdir(dir),['note.txt']);
 assert.equal(await opened.previous(opened.project(id).versions[0].id,'note.txt'),'original')
});
test('startup reconciles interrupted version cleanup and charges only surviving recovery data',async t=>{
 const {store,id,p,put}=await project(t),versions=path.join(store.root,'versions');
 await put('a.txt','initial');
 for(const content of ['first','second','third'])await store.apply(id,[{path:'a.txt',content}],'Save '+content);
 const oldest=p.versions.at(-1).id,newest=p.versions[0],used=newest.bytes;
 const remove=fs.rm;t.mock.method(fs,'rm',async(file,...args)=>{if(file.startsWith(versions))throw Error('interrupted');return remove(file,...args)});syncBuiltinESMExports();
 try{await assert.rejects(store.removeOldest(id,store.versionList(id).versions[0].storage.token),/interrupted/)}
 finally{t.mock.restoreAll();syncBuiltinESMExports()}
 await rm(path.join(versions,newest.id,'0.bin'));const reopened=await new Workspace(store.root).init();
 await assert.rejects(fs.stat(path.join(versions,oldest)),/ENOENT/);
 assert.equal((await fs.readdir(versions)).length,reopened.project(id).versions.length);
 assert.ok(reopened.project(id).versions[0].incomplete);assert.ok(reopened.project(id).versions[0].bytes<used);
 await assert.rejects(reopened.previous(newest.id,'a.txt'),/a\.txt.*missing/)
});
test('unlisted backup data is kept and accounted outside the selectable versions',async t=>{
 const {store,id}=await project(t),{randomUUID}=await import('node:crypto'),dir=path.join(store.root,'versions',randomUUID());
 await mkdir(dir,{recursive:true});await writeFile(path.join(dir,'0.bin'),'saved');
 const w=await new Workspace(store.root).init();assert.equal(w.versionList(id).orphanedBytes,4101);
 const aside=path.join(store.root,'orphaned');assert.equal(await readFile(path.join(aside,(await fs.readdir(aside))[0],'0.bin'),'utf8'),'saved')
});
test('one file changing during snapshots never takes undo from successful commands',async t=>{
 const {store,id,put,p,dir}=await project(t);await put('tasks.txt','start');await put('watch.txt','start');await put('.gitignore','ignored.txt\n');
 const inventory=store.listFiles.bind(store);let serial=0;
 t.mock.method(store,'listFiles',async(...args)=>{
  const names=await inventory(...args);await put('watch.txt','new save '+(++serial));await put('ignored.txt','log '+serial);return names});
 const warnings=[];
 for(let i=0;i<10;i++){
  const done=await store.beginUndo(id);await fs.appendFile(path.join(dir,'tasks.txt'),'task\n');const {version,warning}=await done('command');
  assert.deepEqual(version?.files,['tasks.txt']);if(warning)warnings.push(warning)}
 assert.equal(warnings.length,1);assert.match(warnings[0],/watch\.txt/);assert.doesNotMatch(warnings[0],/ignored/);assert.equal(p.versions.length,10)
});
test('a branch round trip preserves a clean rewind but a different result still conflicts',async t=>{
 const {store,id,put,a}=await project(t);await put('task','old');
 const v=await store.apply(id,[{path:'task',content:'edited'}],'Edit task',{chatId:a.id,turnId:'turn'});
 const preview=async()=> (await store.planRestore(id,[v],'test',{owner:{chatId:a.id}})).files[0];
 const change=async(text,branch)=>{const done=await store.beginUndo(id);await put('task',text);await done('Switched to '+branch)};
 await change('old branch','other');assert.equal((await preview()).conflict,true);
 await change('edited','main');assert.equal((await preview()).conflict,false);
 await put('task','outside');assert.equal((await preview()).conflict,true)
});
test('case-only renames check the current revision and never overwrite a distinct file',async t=>{
 const {store,id,put,read,dir}=await project(t);await put('a.txt','original');
 await assert.rejects(store.moveFile(id,'a.txt','A.txt',revision('stale')),/changed/);
 await store.moveFile(id,'a.txt','A.txt',revision('original'));
 assert.deepEqual(await fs.readdir(dir),['A.txt']);assert.equal(String(await read('A.txt')),'original');
 await store.moveFile(id,'A.txt','a.txt',revision('original'));await put('b.txt','different');
 await assert.rejects(store.moveFile(id,'a.txt','b.txt',revision('original')),/already exists/);assert.equal(String(await read('b.txt')),'different')
});
test('a time-only update during inventory does not produce an undo warning',async t=>{
 const {store,id,dir,put}=await project(t);await put('clock.txt','same');await put('work.txt','one');
 const list=store.listFiles.bind(store);let n=1;
 t.mock.method(store,'listFiles',async(...args)=>{const names=await list(...args);await fs.utimes(path.join(dir,'clock.txt'),n,++n);return names});
 const done=await store.beginUndo(id);await put('work.txt','two');
 const r=await done('command');assert.equal(r.warning,'');assert.deepEqual(r.version.files,['work.txt'])
});
test('a late open-handle save is recoverable after exit before the one-second check',async t=>{
 const {store,id,put,dir}=await project(t);await put('note.txt','original');
 const code=`import {open} from 'node:fs/promises';
 import {Workspace} from ${JSON.stringify(new URL('./workspace.mjs',import.meta.url).href)};
 const [,root,id,target]=process.argv,s=await new Workspace(root).init(),old=await open(target,'r+');
 await s.apply(id,[{path:'note.txt',content:'new'}],'Edit note.txt');
 await old.truncate(0);await old.writeFile('editor saved');await old.sync();await old.close();process.exit(0)`;
 const {execFileSync}=await import('node:child_process');
 execFileSync(process.execPath,['--input-type=module','-e',code,store.root,id,path.join(dir,'note.txt')]);
 const opened=await new Workspace(store.root).init();assert.equal(await opened.read(id,'note.txt'),'new');
 assert.equal(await opened.previous(opened.project(id).versions[0].id,'note.txt'),'editor saved')
});
test('restart does not mark a successful prior save incomplete after a second save',async t=>{
 const {store,id,put}=await project(t);await put('note.txt','original');
 const code=`import {Workspace} from ${JSON.stringify(new URL('./workspace.mjs',import.meta.url).href)};
 const [,root,id]=process.argv,s=await new Workspace(root).init();
 for(const content of ['first','second'])await s.apply(id,[{path:'note.txt',content}],content);
 process.exit(0)`;
 const {execFileSync}=await import('node:child_process');
 execFileSync(process.execPath,['--input-type=module','-e',code,store.root,id]);
 const reopened=await new Workspace(store.root).init();assert.equal(await reopened.read(id,'note.txt'),'second');
 assert.deepEqual(reopened.project(id).versions.map(v=>!!v.incomplete),[false,false])
});
test('after one second the next save and the ten-second check both find old editor handles',async t=>{
 const {store,id,put,p,dir}=await project(t);const handles=[];
 for(const name of ['next.txt','timer.txt']){
  await put(name,'initial');handles.push(await fs.open(path.join(dir,name),'r+'));
  await store.apply(id,[{path:name,content:'new'}],'Edit '+name)}
 await new Promise(r=>setTimeout(r,1350));
 for(const handle of handles){await handle.truncate(0);await handle.writeFile('late editor');await handle.close()}
 await store.apply(id,[{path:'next.txt',content:'newer'}],'Edit next.txt');
 const found=async name=>(await Promise.all(p.versions.filter(v=>v.files.includes(name)).map(v=>store.previous(v.id,name)))).includes('late editor');
 assert.ok(await found('next.txt'));for(let i=0;i<110&&!await found('timer.txt');i++)await new Promise(r=>setTimeout(r,100));
 assert.ok(await found('timer.txt'));assert.equal(await store.read(id,'timer.txt'),'new')
});
test('a stop halfway through undo is marked incomplete and every newer value can be recovered',async t=>{
 const {store,id,put,dir}=await project(t);await put('a','before');await put('b','before');
 const v=await store.change(id,['a','b'].map(path=>({path,content:'after'})),'two files');
 const code=`import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
 import {Workspace} from ${JSON.stringify(new URL('./workspace.mjs',import.meta.url).href)};
 const [,root,id,target,v]=process.argv,s=await new Workspace(root).init(),rename=fs.renameSync;
 fs.renameSync=(a,b)=>{rename(a,b);if(b===target)process.exit(31)};syncBuiltinESMExports();
 await s.restore(id,v)`;
 const {execFileSync}=await import('node:child_process');
 assert.throws(()=>execFileSync(process.execPath,['--input-type=module','-e',code,store.root,id,path.join(dir,'a'),v.id]),e=>e.status===31);
 const next=await new Workspace(store.root).init(),undo=next.versionList(id).versions[0];assert.equal(undo.incomplete,true);
 assert.equal(await next.read(id,'a'),'before');assert.equal(await next.read(id,'b'),'after');await next.restore(id,undo.id);
 for(const n of ['a','b'])assert.equal(await next.read(id,n),'after')
});
test('undo of a command puts unmentioned editor saves last and unticks them',async t=>{
 const {store,id,p,put,read}=await project(t);await put('a.txt','old');await put('z.txt','old');
 const finish=await store.beginUndo(id);await put('a.txt','editor');await put('z.txt','command');await put('note.txt','output');
 const {version:v}=await finish('Changed while this command ran','echo updated > z.txt\nwrote note.txt');
 const plan=await store.planRestore(id,[v],v.id);assert.equal(p.versions[0].label,'Changed while this command ran');
 assert.deepEqual(plan.files.map(x=>[x.path,x.selected!==false]),[['note.txt',true],['z.txt',true],['a.txt',false]]);
 await store.applyPlan(id,plan,{token:plan.token,paths:plan.files.filter(x=>x.selected!==false).map(x=>x.path)},'Undo',()=>{});
 assert.equal(String(await read('a.txt')),'editor');assert.equal(String(await read('z.txt')),'old');await assert.rejects(read('note.txt'),/ENOENT/)
});
test('search reuses only a matching snapshot and follows exclusions even after a cached read',async t=>{
 const {id,store,put}=await project(t);await put('index.md','first');await put('note.txt','private');
 await store.snapshot(id);await put('index.md','other');await put('.gitignore','note.txt\n');
 assert.deepEqual(await Array.fromAsync(store.searchFiles(id)),[['index.md','other']])
});
