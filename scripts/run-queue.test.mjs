// Busy-aware run queue (3 Dec 2026): background work waits for room in the engine, in rank order, one start at a time,
// and goes ahead after its longest wait; the load is the live `claude` processes of this user.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,utimesSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRunQueue,countModelProcs,roomLimit,RUN_ROOM} from '../app/run-queue.mjs';

// a fake clock: sleep moves time on
function clock(){let t=1e6;return {now:()=>t,sleep:async ms=>{t+=ms;await new Promise(r=>setImmediate(r))}}}

test('countModelProcs: only processes named claude, only this user; no /proc means 0',()=>{
 const P=mkdtempSync(path.join(tmpdir(),'proc-'));const mk=(pid,comm,uid)=>{mkdirSync(path.join(P,pid));writeFileSync(path.join(P,pid,'comm'),comm+'\n');writeFileSync(path.join(P,pid,'status'),'Name:\t'+comm+'\nUid:\t'+uid+'\t'+uid+'\n')};
 try{mk('10','claude',1000);mk('11','claude',1000);mk('12','claude',2000);mk('13','node',1000);mkdirSync(path.join(P,'self'));
  assert.equal(countModelProcs({proc:P,uid:1000}),2);assert.equal(countModelProcs({proc:P,uid:null}),3);
  assert.equal(countModelProcs({proc:path.join(P,'none')}),0)}finally{rmSync(P,{recursive:true,force:true})}});

// 13 Dec 2026: 16 "runs" were counted with no model call going on, so schedules waited 20 min for room and were dropped
test('countModelProcs: a standby nobody used for 2 minutes is no run; one just used, one that works and any other claude process are',()=>{
 const P=mkdtempSync(path.join(tmpdir(),'proc-')),now=Date.now();
 const mk=(pid,args,usedAgo)=>{const d=path.join(P,pid);mkdirSync(d);writeFileSync(path.join(d,'comm'),'claude\n');writeFileSync(path.join(d,'status'),'Uid:\t1000\t1000\n');
  if(args===null)return;const dir=P+'/claude-directsdk-'+pid;mkdirSync(dir);writeFileSync(path.join(d,'cmdline'),args==='plugin'?['claude','-p','--system-prompt-file',dir+'/system.md','--settings',dir+'/settings.json',''].join('\0'):args);
  if(usedAgo!=null){const f=path.join(dir,'standby');writeFileSync(f,'');utimesSync(f,new Date(now-usedAgo),new Date(now-usedAgo))}};
 const n=()=>countModelProcs({proc:P,uid:1000,now});
 try{mk('10','plugin',60*60e3);mk('11','plugin',RUN_ROOM.sparesMs+5e3);assert.equal(n(),0,'left over from chats that ended');
  mk('12','plugin',30e3);assert.equal(n(),1,'its run may be between two calls');
  mk('13','plugin');assert.equal(n(),2,'no mark: it works, or the engine has not loaded the new plugin yet');
  mk('14','claude\0-p\0fix it\0');assert.equal(n(),3,'a fixer or Code run');mk('15',null);assert.equal(n(),4,'no command line to read: counted');
  mk('16','claude\0'+P+'/claude-directsdk-10/notes.txt\0');assert.equal(n(),5,'names a file in a standby folder, but is not that standby')}finally{rmSync(P,{recursive:true,force:true})}});
test('the mark is the one the plugin writes',()=>{const py=readFileSync(new URL('../engine/claude-subscription-directsdk-experimental/directsdk.py',import.meta.url),'utf8');
 assert.match(py,/^STANDBY_MARK = 'standby'$/m);assert.match(readFileSync(new URL('../app/run-queue.mjs',import.meta.url),'utf8'),/^const STANDBY='standby';$/m);assert.match(py,/mkdtemp\(prefix='claude-directsdk-'\)/);assert.match(py,/'--system-prompt-file', str\(root \/ 'system\.md'\)/)});

test('roomLimit: the default, the env override, nonsense ignored',()=>{
 assert.equal(roomLimit({}),RUN_ROOM.limit);assert.equal(roomLimit({AQEELOS_MAX_MODEL_RUNS:'6'}),6);assert.equal(roomLimit({AQEELOS_MAX_MODEL_RUNS:'x'}),RUN_ROOM.limit);assert.equal(roomLimit({AQEELOS_MAX_MODEL_RUNS:'1'}),RUN_ROOM.limit)});

test('room: a schedule starts at once under the limit; the fixer needs more room; a start just let through counts until it shows',async()=>{
 const c=clock();let n=7;const q=createRunQueue({count:()=>n,limit:()=>10,...c});
 assert.equal(q.room('schedule'),true);assert.equal(q.room('fixer'),true);
 n=8;await c.sleep(RUN_ROOM.cacheMs);assert.equal(q.room('schedule'),true);assert.equal(q.room('fixer'),false,'the fixer leaves room');
 assert.deepEqual(await q.slot('schedule'),{waitedMs:0,forced:false});assert.equal(q.load(),9,'counted before it is a process');
 assert.equal(q.take('schedule'),true);assert.equal(q.room('schedule'),false,'two let through: full');
 await c.sleep(RUN_ROOM.startMs);assert.equal(q.room('schedule'),true,'the started ones are processes by now (or done)')});

test('a full engine: schedules wait in line, the first in starts first when there is room, the fixer does not jump the line',async()=>{
 const c=clock();let n=12;const q=createRunQueue({count:()=>n,limit:()=>10,...c});const order=[];
 const a=q.slot('schedule',{label:'a'}).then(r=>{order.push('a');return r}),b=q.slot('schedule',{label:'b'}).then(()=>order.push('b'));
 await c.sleep(10e3);assert.deepEqual(order,[]);assert.deepEqual(q.status().waiting,['schedule','schedule']);
 n=3;assert.equal(q.take('fixer'),false,'schedules are waiting');
 await a;await b;assert.deepEqual(order,['a','b']);assert.ok((await a).waitedMs>=10e3)});

// 8 Dec 2026, 06:26-09:15 WIB: schedules that had waited 20 min started anyway at 10-13 runs and Randy's customer chat never got the gateway
test('a still-full engine after the longest wait: the schedule does not start, it runs at its next time',async()=>{
 const c=clock();const logs=[];const q=createRunQueue({count:()=>13,limit:()=>10,log:m=>logs.push(m),...c});
 const r=await q.slot('schedule',{maxWait:60e3,label:'threads'});assert.equal(r.skipped,true);assert.ok(!r.forced);assert.equal(q.load(),13,'nothing counted as started');
 assert.match(logs.join('\n'),/threads waited 1 min; not started, the engine is still full \(13 runs\)/)});

test('customers first: while a Kirimdev line waits for the engine no background work starts, even with room; it ends after 10 min or when cleared',async()=>{
 const c=clock();const logs=[];const q=createRunQueue({count:()=>2,limit:()=>10,log:m=>logs.push(m),...c});
 q.customersWaiting();assert.equal(q.room('schedule'),false);assert.equal(q.take('fixer'),false);assert.equal(q.status().customers,true);
 const r=await q.slot('schedule',{maxWait:60e3,label:'sync'});assert.equal(r.skipped,true);assert.match(logs.join('\n'),/sync waited 1 min; not started, customers are waiting/);
 await c.sleep(RUN_ROOM.customersMs);assert.equal(q.room('schedule'),true,'over after 10 min');
 q.customersWaiting();assert.equal(q.room('schedule'),false);q.customersWaiting(0);assert.equal(q.room('schedule'),true,'the first good answer ends it')});
