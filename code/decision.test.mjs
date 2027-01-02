import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {AgentRun} from './agent.mjs';
import {createBridge} from './bridge.mjs';
import {mayStill} from './engine.mjs';
import {setTimeout as sleep} from 'node:timers/promises';
test('a waiting edit asks once at approval and never writes if access cannot be confirmed',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'check-edit-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'demo.txt');await writeFile(file,'before');
 const bridge=createBridge(),run=new AgentRun({mode:'ask',projectDir:dir}),id=bridge.open(run);let checks=0;
 run.checkAccess=async()=>{checks++;throw Error('Access changed. This action was not carried out.')};
 await bridge.job({run:id,tool:'project_read',args:{path:'demo.txt'}});
 const job=bridge.job({run:id,tool:'project_edit',args:{path:'demo.txt',old_text:'before',new_text:'after'}});
 for(let i=0;i<200&&!run.pending.size;i++)await sleep(5);
 assert.equal(checks,0);const [key]=run.pending.keys();assert.ok(key);
 await assert.rejects(async()=>run.decide(key,'accept',{}),/not carried out/);
 assert.equal(checks,1);const answer=await job;assert.equal(answer.state,'failed');assert.match(answer.text,/Access changed/);assert.equal(await readFile(file,'utf8'),'before');
 assert.equal(run.pending.size,0);await bridge.close(id);
});
test('the last question before a waiting action: a short break in the connection is no refusal, a no is, an older server goes on as before',async()=>{
 const answers=list=>async()=>{const x=list.shift();if(x)throw x},yes=()=>true,off=()=>new TypeError('fetch failed');
 assert.equal(await mayStill(answers([]),yes,1),true);
 assert.equal(await mayStill(answers([off(),off()]),yes,1),true);
 assert.equal(await mayStill(answers([off(),off(),off()]),yes,1),false);
 assert.equal(await mayStill(answers([Error('You can’t use that agent.')]),yes,1),false);
 assert.equal(await mayStill(answers([Error('That run has already finished.')]),yes,1),false);
 assert.equal(await mayStill(answers([Error('Not found')]),yes,1),true);
 assert.equal(await mayStill(answers([]),()=>false,1),false);
});

test('an unavailable access check leaves the proposal open and a later yes applies it once',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'retry-edit-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const bridge=createBridge(),run=new AgentRun({mode:'ask',projectDir:dir}),id=bridge.open(run);let checks=0;
 run.checkAccess=async()=>{if(++checks===1)throw Object.assign(Error('Unavailable'),{status:503})};
 const job=bridge.job({run:id,tool:'project_write',args:{path:'note.txt',content:'once'}});
 for(let i=0;i<200&&!run.pending.size;i++)await sleep(5);
 const [key]=run.pending.keys();
 await assert.rejects(run.decide(key,'accept'),{code:'check_failed'});
 assert.equal(run.view().pending[0].reason,'check_failed');assert.equal(run.view().pending[0].status,'pending');
 await assert.rejects(readFile(path.join(dir,'note.txt')),{code:'ENOENT'});
 await run.decide(key,'accept');assert.equal((await job).state,'done');assert.equal(checks,2);
 assert.equal(await readFile(path.join(dir,'note.txt'),'utf8'),'once');assert.equal(run.pending.size,0);await bridge.close(id);
});
test('the card records who declined, expiry and an access change separately',async()=>{
 const run=new AgentRun({});
 const ask=()=>run.ask('command','Review','',()=>{}, {timeout:60000});
 const declined=ask();run.decide(declined.key,'decline');assert.equal(declined.reason,'declined');
 const expired=ask();run.expire(expired.key);assert.equal(expired.reason,'expired');
 assert.throws(()=>run.decide(expired.key,'accept'),{code:'expired'});
 const lost=ask();run.revoked=true;run.denyAll();assert.equal(lost.reason,'access_changed');
 assert.throws(()=>run.decide(lost.key,'accept'),{code:'access_changed'});
});
test('project tools hear the same reason the person sees when a decision ends',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'final-decision-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 for(const reason of ['declined','expired','access_changed','check_failed']){
  const bridge=createBridge(),run=new AgentRun({mode:'ask',projectDir:dir}),id=bridge.open(run);
  run.checkAccess=async()=>{};
  const reply=bridge.job({run:id,tool:'project_write',args:{path:'note.txt',content:'proposal'}});
  for(let i=0;i<200&&!run.pending.size;i++)await sleep(5);
  const [{event}]=run.pending.values();
  if(reason==='declined')run.decide(event.key,'decline');else run.expire(event.key,reason);
  const result=await reply;assert.equal(result.state,'failed');assert.equal(result.text,event.error);
  assert.equal(event.reason,reason);assert.equal(run.pending.size,0);
  await assert.rejects(readFile(path.join(dir,'note.txt')),{code:'ENOENT'});await bridge.close(id);
 }
});
test('each automatic change and command checks its own dispatched job, never a neighbouring run or read',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'late-job-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'note.txt');await writeFile(file,'before');
 const bridge=createBridge(),run=new AgentRun({mode:'full',projectDir:dir}),id=bridge.open(run),jobs=[];
 run.checkAccess=async job=>{jobs.push(job);throw Error('Stopped.')};
 const ask=(tool,args)=>bridge.job({id:tool,run:id,tool,args:{path:'note.txt',...args}});
 assert.equal((await ask('project_read')).state,'done');
 const results=await Promise.all([ask('project_edit',{old_text:'before',new_text:'after'}),ask('project_write',{content:'after'}),ask('project_run',{command:'echo wrong'})]);
 assert.deepEqual(jobs.sort(),['project_edit','project_run','project_write']);
 for(const r of results)assert.deepEqual(r,{state:'failed',text:'Stopped.'});
 assert.equal(await readFile(file,'utf8'),'before');await bridge.close(id)
});
