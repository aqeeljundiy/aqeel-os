import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,symlink,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {inside,createBridge} from './bridge.mjs';
import {AgentRun} from './agent.mjs';

// the code bridge on this computer: paths stay in the project, only a run that is going on here is served, Plan only reads
test('code bridge: paths stay inside the project, runs and modes are kept',async()=>{const base=await mkdtemp(path.join(os.tmpdir(),'cba-bridge-')),proj=path.join(base,'proj');
 try{await mkdir(path.join(proj,'src'),{recursive:true});await writeFile(path.join(proj,'a.txt'),'one\ntwo\n');await writeFile(path.join(base,'secret.txt'),'no');await symlink(base,path.join(proj,'out'),'junction');   // junction: Windows refuses a plain link without admin rights, so the check was never made there

  assert.ok((await inside(proj,'src/new/file.js')).endsWith(path.join('src','new','file.js')));assert.ok((await inside(proj,path.join(proj,'a.txt'))).endsWith('a.txt'));
  for(const bad of ['../secret.txt',path.join(base,'secret.txt'),'out/secret.txt','out/new.txt','src/../../secret.txt'])await assert.rejects(inside(proj,bad),/outside the project/,bad);
  const b=createBridge(),run=new AgentRun({mode:'full'});run.projectDir=proj;const id=b.open(run);
  assert.match((await b.job({run:id,tool:'project_read',args:{path:'a.txt'}})).text,/1\tone/);
  assert.equal((await b.job({run:id,tool:'project_write',args:{path:'src/b.txt',content:'hi'}})).state,'done');assert.equal(await readFile(path.join(proj,'src','b.txt'),'utf8'),'hi');
  assert.equal((await b.job({run:'nope',tool:'project_read',args:{path:'a.txt'}})).state,'failed');
  run.mode='plan';const w=await b.job({run:id,tool:'project_write',args:{path:'c.txt',content:'x'}});assert.equal(w.state,'failed');assert.match(w.text,/Plan only/);
  b.close(id);assert.equal((await b.job({run:id,tool:'project_read',args:{path:'a.txt'}})).state,'failed')}
 finally{await rm(base,{recursive:true,force:true})}});

test('source keeps ordinary assignments and line numbers, and a masked read cannot overwrite a value',async t=>{
 const projectDir=await mkdtemp(path.join(os.tmpdir(),'code-source-'));t.after(()=>rm(projectDir,{recursive:true,force:true}));
 const bridge=createBridge(),run=bridge.open(new AgentRun({mode:'full',projectDir}));
 const file='app.js',target=path.join(projectDir,file),source='const token = readCookie(req);\n-----BEGIN PRIVATE KEY-----\nEXAMPLE\n-----END PRIVATE KEY-----\ntheme = light\n';
 await writeFile(target,source);
 const call=(tool,args={})=>bridge.job({run,tool:'project_'+tool,args:{path:file,...args}});
 const read=await call('read');assert.match(read.text,/token = readCookie\(req\)/);assert.match(read.text,/5\ttheme/);
 assert.match(read.text,/hidden.*project_edit.*$/);assert.equal(read.hidden,true);
 const search=await call('search',{regex:true,pattern:'token|theme|hidden'});assert.match(search.text,/app.js:5: theme/);
 assert.equal(search.hidden,true);assert.match(search.text,/hidden.*project_edit.*$/);
 const content=read.text.split('\n').filter(l=>/^ *\d+\t/.test(l)).map(l=>l.split('\t')[1]).join('\n').replace('light','dark');
 const write=await call('write',{content});assert.equal(write.state,'failed');assert.match(write.text,/Line 2 .*project_edit/);
 assert.equal((await call('edit',{old_text:'light',new_text:'[hidden]'})).state,'failed');assert.equal(await readFile(target,'utf8'),source);
 assert.equal((await call('edit',{old_text:'light',new_text:'dark'})).state,'done');assert.equal(await readFile(target,'utf8'),source.replace('light','dark'));
 bridge.close(run)});
test('reading a name with a leading space authorizes only that file, in that chat, while the bytes match',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'code-read-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const {Workspace}=await import('./workspace.mjs'),store=await new Workspace(dir).init(),p=store.state.projects[0],a=p.chats[0],b=await store.createChat(p.id),projectDir=await store.folder(p.id),bridge=createBridge(store);
 const name=' page.md',target=path.join(projectDir,name);await writeFile(target,'left');await writeFile(path.join(projectDir,'page.md'),'right');
 const open=c=>bridge.open(new AgentRun({projectId:p.id,chatId:c.id,projectDir,mode:'auto'}));
 const call=(run,tool,content,path=name)=>bridge.job({run,tool:'project_'+tool,args:{path,content,pattern:'left'}});
 let one=open(a),two=open(b);
 assert.match((await call(one,'search',null,'.')).text,/left/);assert.equal((await call(one,'write','bad')).state,'failed');
 assert.match((await call(one,'read')).text,/left/);assert.equal((await call(one,'write','bad','page.md')).state,'failed');
 assert.equal((await call(two,'write','bad')).state,'failed');await bridge.close(one);one=open(a);
 assert.equal((await call(one,'write','edited')).state,'done');await bridge.close(one);
 await call(two,'read');assert.equal((await call(two,'write','second')).state,'done');
 one=open(a);assert.match((await call(one,'write','stale')).text,/Read  page.md first.*changed/);
 assert.equal(await readFile(target,'utf8'),'second');assert.equal(await readFile(path.join(projectDir,'page.md'),'utf8'),'right');
 await bridge.close(one);await bridge.close(two)
});
test('a partial read or a matched edit alone cannot authorize replacing unseen text',async t=>{
 const projectDir=await mkdtemp(path.join(os.tmpdir(),'code-range-'));t.after(()=>rm(projectDir,{recursive:true,force:true}));
 const bridge=createBridge(),run=bridge.open(new AgentRun({mode:'auto',projectDir}));
 const file=path.join(projectDir,'article.md');await writeFile(file,'title\nunseen');
 const call=(tool,args)=>bridge.job({run,tool:'project_'+tool,args:{path:'article.md',...args}});
 assert.doesNotMatch((await call('read',{limit:1})).text,/unseen/);
 assert.equal((await call('write',{content:'only title'})).state,'failed');
 assert.equal((await call('edit',{old_text:'title',new_text:'new title'})).state,'done');
 assert.equal((await call('write',{content:'only title'})).state,'failed');
 assert.equal(await readFile(file,'utf8'),'new title\nunseen');await bridge.close(run)
});
test('whole replacements require all delivered lines from one revision, in any order and across clipping',async t=>{
 const projectDir=await mkdtemp(path.join(os.tmpdir(),'code-parts-'));t.after(()=>rm(projectDir,{recursive:true,force:true}));
 const bridge=createBridge(),run=bridge.open(new AgentRun({mode:'auto',projectDir})),file=path.join(projectDir,'article.md');
 const call=(tool,args)=>bridge.job({run,tool:'project_'+tool,args:{path:'article.md',...args}});
 const read=(offset,limit)=>call('read',{offset,limit}),write=()=>call('write',{content:'done'});
 await writeFile(file,'one\ntwo\nthree\nfour');await read(3,2);await read(1,1);await read(3,2);
 assert.equal((await write()).state,'failed');await writeFile(file,'new\ntwo\nthree\nfour');await read(1,2);
 assert.equal((await write()).state,'failed');await read(3,2);assert.equal((await write()).state,'done');
 await writeFile(file,Array.from({length:8000},(_,i)=>'ordinary content for clipping this line '+i).join('\n'));
 const first=await read(1);assert.match(first.text,/offset/);assert.equal((await write()).state,'failed');
 await read(4500);assert.equal((await write()).state,'done');assert.equal(await readFile(file,'utf8'),'done');
 await writeFile(file,'x'.repeat(260000));await read(1);assert.equal((await write()).state,'failed');await bridge.close(run)
});

test('automatic files check after the workspace queue and commands after undo preparation',async t=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'late-check-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const {Workspace}=await import('./workspace.mjs'),store=await new Workspace(root).init(),p=store.state.projects[0],dir=await store.folder(p.id);
 await writeFile(path.join(dir,'note'),'before');
 const bridge=createBridge(store),run=new AgentRun({mode:'full',projectDir:dir,projectId:p.id}),id=bridge.open(run);
 const checks=[];let allowed=true;
 run.checkAccess=async job=>{checks.push(job);if(!allowed)throw Error('Stopped.')};
 const queue=store.serialize.bind(store);store.serialize=fn=>queue(async()=>{allowed=false;await new Promise(done=>setTimeout(done,310));return fn()}); // longer than a yes lasts
 store.beginUndo=async()=>{allowed=false};
 for(const [tool,args] of [['write',{path:'new',content:'later'}],['edit',{path:'note',old_text:'before',new_text:'after'}],['run',{command:'echo ran > ran.txt'}]]){
  allowed=true;const r=await bridge.job({run:id,id:tool,tool:'project_'+tool,args});
  assert.equal(r.state,'failed');assert.match(r.text,/Stopped/)}
 assert.deepEqual(checks,['write','write','edit','edit','run']);assert.equal(await readFile(path.join(dir,'note'),'utf8'),'before');
 for(const file of ['new','ran.txt'])await assert.rejects(readFile(path.join(dir,file)),{code:'ENOENT'});
 await bridge.close(id)
});
test('asking a server that does not answer never holds up another save',async t=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'slow-check-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const {Workspace}=await import('./workspace.mjs'),store=await new Workspace(root).init(),p=store.state.projects[0],dir=await store.folder(p.id);
 const bridge=createBridge(store),run=new AgentRun({mode:'full',projectDir:dir,projectId:p.id}),id=bridge.open(run);
 let asked,answer;const asking=new Promise(done=>{asked=done});
 run.checkAccess=()=>new Promise((_,fail)=>{answer=fail;asked()});
 const job=bridge.job({run:id,id:'new',tool:'project_write',args:{path:'new',content:'later'}});await asking;
 await store.serialize(()=>store.apply(p.id,[{path:'mine',content:'saved'}],'Edit mine',{expected:null}));
 assert.equal(await readFile(path.join(dir,'mine'),'utf8'),'saved');
 answer(Error('No answer'));assert.equal((await job).state,'failed');await assert.rejects(readFile(path.join(dir,'new')),{code:'ENOENT'});await bridge.close(id)
});
test('a yes waiting in the workspace queue expires before the file is written',async t=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'old-check-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const {Workspace}=await import('./workspace.mjs'),store=await new Workspace(root).init(),p=store.state.projects[0],dir=await store.folder(p.id);
 const bridge=createBridge(store),run=new AgentRun({mode:'ask',projectDir:dir,projectId:p.id}),id=bridge.open(run);
 let calls=0;run.checkAccess=async()=>{if(++calls>1)throw Error('Access changed')};
 store.serialize=async fn=>{await new Promise(done=>setTimeout(done,350));return fn()};
 const job=bridge.job({run:id,id:'new',tool:'project_write',args:{path:'new',content:'later'}});
 for(let i=0;i<150&&!run.pending.size;i++)await new Promise(done=>setTimeout(done,10));
 await run.decide([...run.pending.keys()][0],'accept');assert.equal((await job).state,'failed');assert.equal(calls,2);
 await assert.rejects(readFile(path.join(dir,'new')),{code:'ENOENT'});await bridge.close(id)
});
