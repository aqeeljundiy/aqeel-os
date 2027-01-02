import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';import path from 'node:path';import {tmpdir} from 'node:os';
import {createFlowStore} from '../app/flows-store.mjs';import {createFlowRunner} from '../app/flows-run.mjs';import {FlowFault} from '../app/flows-shape.mjs';
import {LEADS,PAID,QUOTES,MORNING,NIGHT,DOWN} from './fixtures/flows/flows.mjs';import {clock,world,lead} from './fixtures/flows/fakes.mjs';
const MIN=60e3,DAY=864e5,owner={by:'owner'};
async function rig(t,flow=PAID,options={}){
 const DATA=await mkdtemp(path.join(tmpdir(),'flow-run-'));t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:3}));
 const now=clock(),logs=[],notes=[],opened=[],closed=[],log=x=>logs.push(x),steps=world(DATA,options);
 const make=()=>createFlowStore({DATA,now,log}),s=make(),id=flow.id;
 await s.create({flow,...owner});await s.publish(id,owner);await s.setOn(id,true,owner);
 const runner=(store=s,more={})=>createFlowRunner({store,steps,now,log,notify:n=>notes.push(n),trouble:{open:x=>opened.push(x),close:x=>closed.push(x)},...more});
 return {id,steps,now,logs,notes,opened,closed,make,runner,s,a:runner(),get:r=>s.getRun(id,r.id)}}

test('two runners, simultaneous answers and overlapping ticks give one reply and the name of the winner',async t=>{
 const {id,a,runner,make,steps,get}=await rig(t,LEADS,{delay:1}),b=runner(make());
 const {run}=await a.start(id,lead());await Promise.all([a.tick(),b.resume(),b.tick()]);
 const votes=await Promise.allSettled([a.answer(id,run.id,{choice:'yes',text:'Edited'},'First'),b.answer(id,run.id,{choice:'yes'},'Second')]);
 assert.equal(votes[0].status,'fulfilled');assert.equal(votes[1].reason.status,409);assert.match(votes[1].reason.message,/First/);
 await Promise.all([a.tick(),b.tick(),a.idle()]);assert.equal((await get(run)).state,'done');
 assert.equal(steps.sends().length,2);assert.equal(steps.sends()[1].text,'Edited');
 await assert.rejects(b.answer(id,run.id,{choice:'yes'},'Third'),/First/);await assert.rejects(b.again(id,run.id,{},'First'),e=>e.status===409)});

test('removing a flow stops both a timed wait and an open question, even after restart and restore',async t=>{
 for(const f of [LEADS,QUOTES]){
  const {a,id,s,make,runner,get,steps,now}=await rig(t,f);
  const {run}=await a.start(id,lead());await a.tick();await s.remove(id,owner);
  now.add(3*DAY);const b=runner(make());await b.resume();assert.equal((await get(run)).state,'stopped');
  await s.restore(id,owner);await s.setOn(id,true,owner);await b.tick();assert.equal(steps.sends().length,1);
  await assert.rejects(b.answer(id,run.id,{choice:'yes'},'First'),e=>e.status===409)}});

test('new arrivals join the end of the released queue, including after restart. Once it drains ordinary concurrency returns',async t=>{
 const {id,a,steps,now,opened,closed,make,runner,s}=await rig(t,{...PAID,limits:{atOnce:1}});
 const cause='google:hanna:signin';steps.fail=x=>x.app==='google'?{reason:'signin',app:x.app,agent:'hanna'}:null;
 const ids=[];const add=async(n,r=a)=>{ids.push((await r.start(id,lead(n))).run.id)};
 await add(1);await a.tick();await add(2);await a.tick();steps.fail=()=>null;
 await Promise.all([a.release(cause),add(3)]);await a.idle();await add(4);
 now.add(1999);const b=runner(make());await b.resume();assert.equal(steps.sends().length,2);
 for(const ms of [1,2000,2000]){now.add(ms);await b.tick()}
 assert.deepEqual(steps.sends().filter(x=>x.app==='google').map(x=>x.run),ids);
 assert.equal(opened.length,1);assert.deepEqual(closed,[cause]);assert.equal((await s.openRuns()).length,0);
 now.add(MIN);await add(5,b);await add(6,b);await b.tick();assert.equal((await s.openRuns()).length,0)});

test('no clock from the machine: start checks keep the original time, usage and token pauses reset at local midnight',async t=>{
 const f={...MORNING,tz:'Asia/Kathmandu',limits:{startsPerDay:2,tokensPerDay:1000}};
 const {a,s,id,steps,now,notes,make,runner}=await rig(t,f);now.t=Date.UTC(2027,0,4,18,14,59);
 await Promise.all([1,2,3].map(n=>a.start(id,lead(n))));await a.idle();assert.equal(steps.tokens,1200);
 assert.equal((await s.openRuns())[0].state,'paused');assert.equal(notes.filter(x=>x.kind==='limit').length,2);
 now.add(1000);const b=runner(make());await b.resume();assert.equal(steps.tokens,2400);assert.equal((await s.openRuns()).length,0);
 assert.deepEqual(await s.used(id),{starts:0,tokens:1200,silent:0,did:0});assert.equal((await s.used(id,'2027-01-04')).starts,2);
 const Q=await rig(t,NIGHT);Q.now.t=Date.UTC(2027,0,4,11);
 const {run}=await Q.a.start(Q.id,lead(1,{at:undefined}));assert.equal(run.start.at,Q.now());Q.now.add(15*60*MIN);
 await Q.a.tick();assert.equal((await Q.get(run)).state,'done');assert.equal(Q.steps.sends().length,1)});

test('failed thinking counts tokens and cannot be charged again on a retry before midnight',async t=>{
 const {id,a,steps,s,now,get}=await rig(t,{...MORNING,limits:{tokensPerDay:500}});
 steps.fail=x=>x.do==='agent'?Object.assign(new FlowFault('Bad reply',{reason:'value'}),{tokens:500}):null;
 const {run}=await a.start(id,lead());await a.tick();assert.equal((await get(run)).state,'failed');assert.equal((await s.used(id)).tokens,500);
 steps.fail=()=>null;await a.again(id,run.id,{},'First');await a.tick();assert.equal((await get(run)).state,'paused');
 now.add(DAY);await a.tick();assert.equal((await get(run)).tokens,1700);assert.equal((await s.used(id)).tokens,1200)});

test('a plain Error from a read is safe, a plain Error after a send is unsafe and a broken probe cannot repeat it',async t=>{
 const {id,a,steps,get,notes}=await rig(t,LEADS);
 steps.fail=()=>Error('bad read');const {run}=await a.start(id,lead());await a.tick();let r=await get(run);
 assert.equal(r.state,'failed');assert.equal(r.steps.a1.safe,true);assert.equal(steps.sends().length,0);
 steps.fail=()=>null;steps.after=()=>{throw Error('dropped connection')};steps.probe=async()=>{throw Error('unavailable')};
 await a.again(id,run.id,{},'First');await a.tick();await a.resume();r=await get(run);
 assert.equal(r.state,'unsure');assert.equal(r.steps.a6.safe,false);assert.equal(steps.sends().length,1);
 assert.equal(notes.filter(x=>x.kind==='unsure').length,1);await assert.rejects(a.again(id,run.id,{},'First'),e=>e.status===400)});

test('a full disk just after a successful send leaves sending on disk. A restart probes it and sends no duplicates',async t=>{
 for(const idStep of ['a1','a2']){
  const {id,s,runner,make,steps,get}=await rig(t);let fail=true;
  const a=runner({...s,putRun:async r=>{if(fail&&r.steps[idStep]?.state==='sent'){fail=false;throw Error('disk full')}return s.putRun(r)}});
  const {run}=await a.start(id,lead());await a.tick();assert.equal((await get(run)).steps[idStep].state,'sending');
  const b=runner(make());await b.resume();await b.tick();assert.equal((await get(run)).state,idStep==='a1'?'done':'unsure');
  assert.deepEqual(steps.sends().map(x=>x.at),['a1','a2'])}});

test('only a person can repeat an uncertain send. A double click still allows only one new attempt',async t=>{
 const {a,id,steps,runner,make}=await rig(t);steps.fail=s=>s.app==='slack'?new Error('lost'):null;
 const {run}=await a.start(id,lead());await a.tick();steps.fail=()=>null;
 const b=runner(make());const v=await Promise.allSettled([a.again(id,run.id,{sure:'send'},'First'),b.again(id,run.id,{sure:'send'},'Second')]);
 assert.equal(v.filter(x=>x.status==='fulfilled').length,1);await Promise.all([a.tick(),b.tick()]);
 assert.deepEqual(steps.sends().map(x=>x.at),['a1','a2'])});

test('three safe retries and no more, with the same key and without repeating the other send',async t=>{
 const {a,id,steps,now,get}=await rig(t);const keys=[];
 steps.fail=(s,ctx)=>{if(s.app==='slack'){keys.push(ctx.key);return {reason:'busy',retry:true,safe:true}}};
 const {run}=await a.start(id,lead());for(const n of [0,1,5,15,30]){now.add(n*MIN);await a.tick()}
 assert.deepEqual(keys,Array(4).fill(run.id+':a2'));assert.equal((await get(run)).state,'failed');assert.equal(steps.sends().length,1)});

test('each committed change reaches observers. Failing observers, trouble and notifications cannot change a run',async t=>{
 const {s,runner,id,steps,logs,get}=await rig(t,LEADS),writes=[],events=[];
 const store={...s,putRun:async(...a)=>{await s.putRun(...a);writes.push(a[0].rev)}};
 const broken=()=>{throw Error('callback failed')};
 const a=runner(store,{notify:broken,trouble:{open:async()=>broken(),close:broken}});
 const off=a.on(r=>{events.push(r.rev);r.state='stopped'});a.on(broken);
 steps.fail=()=>new FlowFault('signed out',{reason:'signin',app:'notion',agent:'donna'});
 const {run}=await a.start(id,lead());await a.tick();steps.fail=()=>null;
 await a.release('notion:donna:signin');await a.tick();assert.equal((await get(run)).state,'asked');
 await a.answer(id,run.id,{choice:'yes'},'First');await a.tick();assert.equal((await get(run)).state,'done');
 assert.deepEqual(events,[1,...writes]);assert.ok(logs.length>=events.length+3);assert.equal(steps.sends().length,2);
 off();await a.start(id,lead(2));assert.equal(events.length,1+writes.length)});

test('a wait until a wall time skips a missing minute and observes the second occurrence of a repeated one',async t=>{
 for(const [at,until,expected] of [['2027-03-14T06:59Z','02:30','2027-03-15T06:30Z'],['2027-11-07T05:40Z','01:30','2027-11-07T06:30Z']]){
  const f=structuredClone(QUOTES);f.tz='America/New_York';f.steps[1]={id:'a2',do:'wait',until};
  const {a,now,id,get}=await rig(t,f);now.t=Date.parse(at);const {run}=await a.start(id,lead());await a.tick();
  assert.equal((await get(run)).steps.a2.until,Date.parse(expected))}});

test('once decisions are atomic across parallel starts, survive cleanup and reset only when the saved test changes',async t=>{
 const {id,a,s,steps,now,make,runner}=await rig(t,DOWN,{looks:{site:{ok:false}}});
 await Promise.all([1,2,3,4].map(n=>a.start(id,lead(n))));await a.tick();
 assert.equal(steps.sends().length,1);const same=(await s.runs(id)).filter(r=>r.state==='silent');assert.equal(same.length,3);assert.deepEqual(same[0].steps.a2.out,{took:'same'});
 now.add(31*DAY);const b=runner(make());await b.resume();
 const f=structuredClone(DOWN);f.name='New name';await s.setDraft(id,f,owner);await s.publish(id,owner);
 await b.start(id,lead(5));await b.tick();assert.equal(steps.sends().length,1);
 f.steps[1].test={not:{eq:['site.ok',true]}};await s.setDraft(id,f,owner);await s.publish(id,owner);
 await b.start(id,lead(6));await b.tick();assert.equal(steps.sends().length,2)});

test('a repeated yes skips both branches and goes on with the next step',async t=>{
 const f=structuredClone(DOWN);f.steps[1].else=[{...f.steps[1].then[0],id:'a4'}];f.steps.push({...f.steps[1].then[0],id:'a5'});
 const {id,a,steps}=await rig(t,f,{looks:{site:{ok:false}}});await a.start(id,lead(1));await a.tick();await a.start(id,lead(2));await a.tick();
 assert.deepEqual(steps.sends().map(x=>x.at),['a3','a5','a5'])});

test('a deleted flow cannot send an old follow-up even if removal and restore were between ticks',async t=>{
 const {a,s,id,get,now,steps}=await rig(t,QUOTES);const {run}=await a.start(id,lead());await a.tick();
 await s.remove(id,owner);await s.restore(id,owner);await s.setOn(id,true,owner);now.add(3*DAY);await a.tick();
 assert.equal((await get(run)).state,'stopped');assert.equal(steps.sends().length,1);
 await a.start(id,lead(2));await a.tick();assert.equal(steps.sends().length,2)});

test('an explicit negative probe permits the missing send, a failed probe never does',async t=>{
 const {a,id,get,steps}=await rig(t);let first=true;
 steps.fail=s=>{if(s.do==='send'&&first){first=false;return Error('lost response')}};
 const {run}=await a.start(id,lead());await a.tick();assert.equal((await get(run)).state,'done');
 assert.deepEqual(steps.sends().map(x=>x.at),['a1','a2']);assert.equal(steps.calls.filter(c=>c.at==='a1').length,2)});

test('two broken destinations open once each. Fixing just one never repeats its send',async t=>{
 const {a,id,get,steps,opened,closed}=await rig(t);const out=new Set(['google','slack']);
 steps.fail=s=>out.has(s.app)?{reason:'signin',app:s.app,agent:'hanna'}:null;
 const {run}=await a.start(id,lead());await a.tick();assert.equal(opened.length,2);
 for(const app of ['google','slack']){out.delete(app);await a.release(app+':hanna:signin');await a.tick()}
 assert.equal((await get(run)).state,'done');assert.deepEqual(closed,['google:hanna:signin','slack:hanna:signin']);
 assert.equal(opened.length,2);assert.deepEqual(steps.sends().map(s=>s.at),['a1','a2'])});

test('once survives an interruption after the decision but before the send, even while the test changes',async t=>{
 const {runner,make,s,id,steps,get}=await rig(t,DOWN,{looks:{site:{ok:false}}});let full=true;
 const a=runner({...s,putRun:r=>{if(full&&r.steps.a3?.state==='sending')throw Error('disk full');return s.putRun(r)}});
 const {run}=await a.start(id,lead());await a.tick();assert.equal((await get(run)).steps.a2.out.took,'then');assert.equal(steps.sends().length,0);
 const other=(await a.start(id,lead(2))).run;await a.tick();assert.equal((await get(other)).steps.a2.out.took,'same');
 const f=structuredClone(DOWN);f.steps[1].test={not:{eq:['site.ok',true]}};await s.setDraft(id,f,owner);await s.publish(id,owner);
 full=false;const b=runner(make());await b.start(id,lead(3));await b.resume();
 assert.equal(steps.sends().length,2);assert.equal((await get(run)).state,'done');assert.equal((await get(other)).state,'silent')});

test('an answer to a previous question cannot agree to a later one, and an expired question never sends',async t=>{
 const f=structuredClone(LEADS);f.steps[3].then.splice(2,0,{id:'a10',do:'ask',question:'Really?'});
 const {id,a,steps,now,get}=await rig(t,f);const {run}=await a.start(id,lead());await a.tick();
 await a.answer(id,run.id,{step:'a7',choice:'yes'},'First');await a.tick();assert.equal((await get(run)).ask.step,'a10');
 await assert.rejects(a.answer(id,run.id,{step:'a7',choice:'yes'},'Second'),e=>e.status===409&&/First/.test(e.message));
 now.add(DAY);await assert.rejects(a.answer(id,run.id,{step:'a10',choice:'yes'},'Second'),e=>e.status===409);
 await a.tick();assert.equal((await get(run)).state,'skipped');assert.equal(steps.sends().length,1)});
