// The failure cases below touch only an isolated copy. A stale receipt or backup is never authority to send.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readdir,readFile,writeFile,rm,mkdir,unlink} from 'node:fs/promises';import path from 'node:path';import {tmpdir} from 'node:os';
import {createFlowStore} from '../app/flows-store.mjs';import {createFlowRunner} from '../app/flows-run.mjs';
import {PAID,ROWS} from './fixtures/flows/flows.mjs';import {clock,world,lead} from './fixtures/flows/fakes.mjs';
const DAY=864e5,by={by:'owner'},id=PAID.id;
async function rig(t){
 const DATA=await mkdtemp(path.join(tmpdir(),'flow-store-'));t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:3}));
 const now=clock(),logs=[],log=x=>logs.push(x),make=()=>createFlowStore({DATA,now,log}),s=make(),steps=world(DATA);
 const file=async dir=>{const d=path.join(DATA,'flows',dir);return path.join(d,(await readdir(d)).find(n=>n.endsWith('.json')))};
 const run=(key,n=key)=>({flow:id,id:'run_'+n,version:1,at:now(),state:'waiting',keys:[key],steps:{},start:{text:'hello'},tokens:0});
 await s.create({flow:PAID,...by});await s.publish(id,by);await s.setOn(id,true,by);
 return {s,make,now,run,logs,steps,file,runner:store=>createFlowRunner({store,steps,now,log})}}

test('a torn or unreadable open file is reported, left alone and never treated as a new start',async t=>{
 for(const damage of ['short','unreadable']){
  const {s,make,file,runner,logs,steps}=await rig(t),a=runner(s);
  const first=await a.start(id,lead(1)),p=await file('open'),good=await readFile(p);
  if(damage==='short')await writeFile(p,good.subarray(0,Math.floor(good.length/2)));
  else{await unlink(p);await mkdir(p)}
  const other=make(),b=runner(other);
  await b.resume();assert.ok(logs.some(x=>x.includes(path.basename(p))));
  assert.equal((await b.start(id,lead(1))).dropped,'same');assert.ok((await b.start(id,lead(2))).run);
  await b.idle();assert.equal(steps.sends().length,2);assert.ok(steps.sends().every(x=>x.run!==first.run.id));
  if(damage==='short')assert.deepEqual(await readFile(p),good.subarray(0,Math.floor(good.length/2)));
  else await rm(p,{recursive:true});
  await writeFile(p,good);const repaired=make();await runner(repaired).resume();assert.equal(steps.sends().length,4);
  assert.equal((await repaired.getRun(id,first.run.id)).state,'done')}});

test('two handles, one claim, joined keys and a stale writer cannot replace a receipt',async t=>{
 const {s,make,run,now}=await rig(t),other=make(),a=run('delivery',1),b=run('delivery',2);
 assert.deepEqual(await Promise.all([s.claim(a),other.claim(b)]),[true,false]);
 const old=await s.getRun(id,a.id);a.keys.push('joined');a.steps.a1={state:'sent',at:now(),ref:'one',app:'google'};await other.putRun(a);
 await assert.rejects(s.putRun(old),e=>e.status===409);a.state='done';await s.endRun(a);
 now.add(7*DAY-1);const restart=make();assert.equal(await restart.sentBefore('google','one'),true);
 now.add(1);assert.equal(await restart.sentBefore('google','one'),false);
 now.add(7*DAY-1);assert.equal(await restart.claim(run('delivery',3)),false);assert.equal(await restart.claim(run('joined',4)),false);
 now.add(1);assert.equal(await restart.claim(run('joined',4)),true);assert.equal(await restart.claim(run('delivery',3)),true);
 assert.equal(await make().claim(run('delivery',5)),false)});

test('a copy read before a step was written down cannot write over it',async t=>{
 const {s,run,now}=await rig(t),a=run('stale');await s.claim(a);const old=await s.getRun(id,a.id);a.steps.a1={state:'sent',at:now()};await s.putRun(a);
 old.steps={};await assert.rejects(s.putRun(old),e=>e.status===409);assert.equal((await s.getRun(id,a.id)).steps.a1.state,'sent')});

test('stopping on either side of the move to history cannot lose a run or count it twice',async t=>{
 const {s,make,run,file,now}=await rig(t),a=run('finished');await s.claim(a);a.steps.a1={state:'sent',at:now()};a.state='done';await s.putRun(a);
 const p=await file('open'),bytes=await readFile(p);await make().maintain();await writeFile(p,bytes,{mode:0o600});
 const restart=make();await restart.maintain();assert.equal((await restart.runs(id)).length,1);assert.equal((await restart.openRuns()).length,0);
 assert.equal((await restart.used(id)).starts,1);assert.equal(await restart.claim(run('finished','other')),false);
 const bucket=await file('history'),copy=await readFile(bucket);await writeFile(bucket,'[');
 await assert.rejects(make().claim(run('new')),e=>e.status===503);assert.equal(await readFile(bucket,'utf8'),'[');
 await writeFile(bucket,copy);assert.equal((await make().runs(id))[0].id,a.id)});

test('aged history retains times and counts across another restart and removes all text from disk',async t=>{
 const {s,make,now,run,file}=await rig(t),a=run('private-key-id',1);await s.claim(a);a.state='silent';a.tokens=555;a.charges={[a.day]:555};
 a.steps.a1={state:'done',at:now(),ms:20,out:{name:'private data'},tokens:555};a.why='private reason';await s.endRun(a);
 const p=await file('history');now.add(31*DAY);await s.maintain();const back=make(),result=await back.getRun(id,a.id);
 assert.equal(result.state,'silent');assert.equal(result.steps.a1.ms,20);assert.equal(result.tokens,555);assert.doesNotMatch(await readFile(p+'.counts','utf8'),/private|hello/);
 assert.deepEqual(await back.used(id,a.day),{starts:1,tokens:555,silent:1,did:0})});

test('a draft, a caller, nested tool arguments and results all keep their secrets out of the saved copy',async t=>{
 const {s,run}=await rig(t),f=structuredClone(ROWS);f.starts[0].args.deep=[{apiKey:'sensitive',PASSWORD:'sensitive',access_token:'sensitive'}];
 const x=await s.create({flow:f,by:'password=sensitive',chat:{authorization:'sensitive'}});
 assert.equal(x.draft.starts[0].key,'Quote');assert.doesNotMatch(JSON.stringify(await s.get(x.id)),/sensitive/);
 const a=run('token=sensitive',1);a.start.data={privateKey:'sensitive',key:'sensitive',secret:'sensitive',sessionToken:'sensitive'};
 await s.claim(a);a.steps.a1={state:'done',out:{list:[{authorization:'sensitive'}]}};await s.putRun(a);
 assert.doesNotMatch(JSON.stringify(await s.getRun(id,a.id)),/sensitive/);assert.equal(await s.claim(run('token=sensitive',2)),false)});

test('an old version stays available to its open run, even after it falls out of the last thirty saves',async t=>{
 const {s,make,run}=await rig(t);await s.claim(run('wait'));
 for(let i=0;i<31;i++){await s.setDraft(id,{...PAID,name:'Save '+i},by);await s.publish(id,by)}
 const next=make();assert.equal((await next.get(id)).versions.length,30);assert.equal((await next.flowAt(id,1)).name,PAID.name);
 const rec=await next.restore(id,{...by,version:3});assert.equal(rec.version,33);assert.equal(rec.live.name,'Save 1');
 await assert.rejects(next.setDraft(id,PAID,{...by,base:1}),e=>e.status===409);
 const copy=await next.get(id);copy.live.steps.length=0;assert.equal((await s.get(id)).live.steps.length,2)});

test('extra counts and receipts are durable and receipts expire even when there are no new ones',async t=>{
 const {s,now,make}=await rig(t);
 await Promise.all([s.addUsed(id,{starts:1}),s.addUsed(id,{tokens:55,silent:1}),s.noteSent('slack','receipt')]);
 const next=make();assert.deepEqual(await next.used(id),{starts:1,tokens:55,silent:1,did:0});
 assert.equal(await next.sentBefore('slack','receipt'),true);assert.equal(await next.sentBefore('google','receipt'),false);
 now.add(7*DAY);assert.equal(await next.sentBefore('slack','receipt'),false);assert.equal((await next.used(id)).starts,0)});
