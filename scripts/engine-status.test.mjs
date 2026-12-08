// One engine status signal (app/engine-status.mjs, 7 Dec 2026): the engine's own records say when it was restarting, frozen,
// stopping or busy, and a schedule the engine cut off is listed as such, never sent to the fixer. Run: node --test scripts/engine-status.test.mjs
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {engineSpans,troubleIn,createEngineStatus,engineText,ENGINE_UNREACHABLE} from '../app/engine-status.mjs';
import {createBottlenecks,engineCut} from '../app/bottlenecks.mjs';
import {forLadder} from '../app/agent-health.mjs';

const T=s=>Date.parse(s),MIN=60e3;
// the shapes the box writes (gateway-exit-diag.log, gateway-shutdown-watchdog.log, gateway-loop.jsonl, ui.log)
const diag=['{"ts": "2026-12-06T17:24:32.310386+00:00", "tag": "asyncio.run.returned", "success": true}',
 '{"ts": "2026-12-06T17:24:32.310669+00:00", "tag": "gateway.exit_clean"}',
 '{"ts": "2026-12-06T17:24:40.715190+00:00", "tag": "gateway.start", "pid": 2479224}',
 '{"ts": "2026-12-06T20:00:00.000000+00:00", "tag": "gateway.start", "pid": 2500000}',
 '{"ts": "2026-12-06T20:00:01.000000+00:00", "tag": "gateway.previous_unclean_exit"}'].join('\n');
const watchdog=['Thread 0x7f (most recent call first):','{"event": "loop_liveness_watchdog_fired", "pid": 1, "fired_at": "2026-12-06T06:35:10.000000+00:00"}',
 '{"event": "shutdown_watchdog_fired", "pid": 1, "delay_s": 60.0, "fired_at": "2026-12-06T10:00:00.000000+00:00", "snapshot": {"draining": true}}'].join('\n');
const loop=['{"at": '+T('2026-12-07T07:10:00Z')+', "pid": 9, "samples": 305, "busyThreadsAvg": 12.1, "heartbeat": {"n": 72, "p50Ms": 2449, "p95Ms": 18616, "maxMs": 26684, "stalls": 44}, "top": [["a | b", 1]]}',
 '{"at": '+T('2026-12-07T09:00:00Z')+', "pid": 9, "heartbeat": {"n": 300, "p50Ms": 3, "p95Ms": 40, "maxMs": 900, "stalls": 0}}'].join('\n');
const app='2026-12-06 16:28:14 gateway restart: engine stopped after 5 s (clean)\n2026-12-06 16:30:00 usage report sesa fetch failed';

test('the engine\'s own records become spans: restarts (its own and aqeelOS\'s), a freeze, a hung stop, a slow loop',()=>{
 const s=engineSpans({diag,watchdog,loop,app}),of=k=>s.filter(x=>x.kind===k);
 assert.equal(of('restart').length,4,'two engine starts, one unclean exit, one aqeelOS restart line');
 const r=of('restart').find(x=>x.to===T('2026-12-06T17:24:40.715Z')+3*MIN);assert.ok(r,'starting for 3 minutes after it is back');
 assert.equal(r.from,T('2026-12-06T17:24:32.310Z'),'down from its own stop line');
 assert.deepEqual(of('frozen').map(x=>[x.from,x.to]),[[T('2026-12-06T06:30:10Z'),T('2026-12-06T06:36:10Z')]]);
 assert.equal(of('stopping')[0].from,T('2026-12-06T09:59:00Z'));
 assert.deepEqual(of('busy').map(x=>x.why),['the engine answered 19 s late'],'a loop line with a p95 under 5 s is no trouble');
 assert.equal(of('restart').filter(x=>x.why==='aqeelOS restarted the engine').length,1)});

test('trouble near a time: busy counts unless busy:false; nothing outside the window',()=>{const s=engineSpans({diag,watchdog,loop,app});
 assert.equal(troubleIn(s,T('2026-12-06T06:34:00Z'))?.kind,'frozen');
 assert.equal(troubleIn(s,T('2026-12-07T07:08:00Z'))?.kind,'busy');assert.equal(troubleIn(s,T('2026-12-07T07:08:00Z'),{busy:false}),null);
 assert.equal(troubleIn(s,T('2026-12-06T13:00:00Z')),null,'a quiet afternoon');
 assert.equal(troubleIn(s,T('2026-12-06T17:20:00Z'),{before:0,after:5*MIN})?.kind,'restart','a failure just before a restart');
 assert.equal(troubleIn(s,T('2026-12-06T17:20:00Z'),{before:0,after:0}),null)});

test('the live reader: blame from words or records, the state right now, logs read once per ttl',async()=>{let t=T('2026-12-06T06:34:00Z'),reads=0;
 const files={'gateway-exit-diag.log':diag,'gateway-shutdown-watchdog.log':watchdog,'gateway-loop.jsonl':loop};
 const e=createEngineStatus({HERMES_HOME:'/h',appLog:'/ui.log',now:()=>t,read:f=>{reads++;return files[path.basename(f)]??(f==='/ui.log'?app:'')},live:async()=>({up:true,restarting:false})});
 assert.equal(e.blame('exit 1'),'the engine froze');assert.equal((await e.state()).state,'frozen');
 assert.equal(e.blame('Gateway connection failed (TimeoutError)',T('2026-12-06T13:00:00Z')),'aqeelOS could not reach the engine');
 assert.equal(e.blame('exit 1',T('2026-12-06T13:00:00Z')),'','a failure on a quiet afternoon is not the engine\'s');
 const n=reads;e.trouble();e.trouble();assert.equal(reads,n,'cached');t+=31e3;e.trouble();assert.equal(reads,n+4,'read again after ttl');
 t=T('2026-12-06T13:00:00Z');assert.deepEqual(await e.state(),{state:'up'});
 const down=createEngineStatus({HERMES_HOME:'/h',read:()=>'',live:async()=>({up:false})});assert.equal((await down.state()).state,'down');
 assert.ok(engineText('Gateway did not answer session.create')&&engineText('the agent stopped (SIGTERM)')&&!engineText('exit 1'));
 assert.ok(!ENGINE_UNREACHABLE.test('Gateway did not answer'),'did not answer may also be a broken change: only with records')});

test('a schedule the engine cut off is listed as such and never goes to the agent or the fixer; its own failure still does',async()=>{
 const e=createEngineStatus({HERMES_HOME:'/h',appLog:'/ui.log',now:()=>T('2026-12-07T08:00:00Z'),read:f=>path.basename(f)==='gateway-exit-diag.log'?diag:''});
 assert.equal(engineCut({status:'interrupted',error:'',at:'2026-12-06T17:20:00Z'},e),'the engine restarted');
 assert.equal(engineCut({status:'error',error:'GatewayUnavailableError: Gateway starting: deadline',at:'2026-12-06T13:00:00Z'},e),'aqeelOS could not reach the engine');
 assert.equal(engineCut({status:'error',error:'',at:'2026-12-06T17:20:00Z'},e),'the engine restarted','no error at all while the engine restarted');
 assert.equal(engineCut({status:'error',error:'Script exited with code 1\nstderr: unknown command --quiet',at:'2026-12-06T17:20:00Z'},e),'','a script\'s own error is its own');
 assert.equal(engineCut({status:'error',error:'',at:'2026-12-06T13:00:00Z'},e),'');
 const DATA=await mkdtemp(path.join(tmpdir(),'engst-'));
 const jobs=[{id:'j1',name:'Morning brief',enabled:true,last_status:'interrupted',last_error:'',last_run_at:'2026-12-06T17:20:00Z'},{id:'j2',name:'Payroll',enabled:true,last_status:'error',last_error:'Script exited with code 1',last_run_at:'2026-12-06T17:20:00Z'}];
 const bn=createBottlenecks({DATA,dash:async()=>jobs,listAgents:async()=>['bot'],names:a=>a,engine:e});const l=(await bn.list({admin:true,mayUse:()=>true})).filter(x=>x.kind==='schedule');
 const cut=l.find(x=>x.job.id==='j1'),own=l.find(x=>x.job.id==='j2');
 assert.equal(cut.title,'The engine cut off a schedule: Morning brief');assert.match(cut.text,/the engine restarted while it ran/);assert.equal(cut.engine,true);
 assert.equal(own.title,'A schedule failed: Payroll');assert.equal(own.engine,undefined);
 assert.equal(forLadder(cut),false,'not filed for the agent or the fixer');assert.equal(forLadder(own),true)});
