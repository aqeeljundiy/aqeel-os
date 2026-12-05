// Backend reliability, storage, concurrency & feature bug regression tests (2 Dec 2026 audit).
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import path from 'node:path';
import {readStore,updateStore,flushStores,_reset} from '../app/store.mjs';
import {swr} from '../app/swr.mjs';
import {singleFlight} from '../app/loop-guard.mjs';
import {tailSync} from '../app/shutdown.mjs';
import {plan} from '../app/memwatch.mjs';

test('store.updateStore reads fresh inside the queue without stale r.reading lost updates and flushStores drains',async()=>{
 _reset();
 const dir=await mkdtemp(path.join(tmpdir(),'aq-st-race-'));
 try{
  const f=path.join(dir,'counter.json');
  await writeFile(f,JSON.stringify({n:0}));
  const p1=updateStore(f,{n:0},async d=>{await new Promise(r=>setTimeout(r,20));d.n+=1});
  const rMid=readStore(f,{n:0});
  const p2=updateStore(f,{n:0},d=>{d.n+=10});
  await Promise.all([p1,rMid,p2]);
  await flushStores();
  const final=JSON.parse(await readFile(f,'utf8'));
  assert.equal(final.n,11);
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('swr enforces maxEntries LRU cap and clears gen on full drop',async()=>{
 const c=swr({fresh:60000,maxEntries:3});
 await c.get('k1',()=>1);
 await c.get('k2',()=>2);
 await c.get('k3',()=>3);
 await c.get('k4',()=>4);
 assert.equal(c.peek('k1'),undefined,'oldest entry evicted');
 assert.equal(c.peek('k4')?.v,4);
 c.drop();
 assert.equal(c.peek('k4'),undefined);
});

test('singleFlight prevents overlapping async executions',async()=>{
 let active=0,maxActive=0,runs=0;
 const fn=singleFlight(async()=>{active++;maxActive=Math.max(maxActive,active);runs++;await new Promise(r=>setTimeout(r,30));active--});
 await Promise.all([fn(),fn(),fn()]);
 assert.equal(maxActive,1);
 assert.equal(runs,1);
 await fn();
 assert.equal(runs,2);
});

test('tailSync reads only the trailing bytes of a large file',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'aq-tail-'));
 try{
  const f=path.join(dir,'big.log');
  await writeFile(f,'A'.repeat(10000)+'END-MARKER');
  const t=tailSync(f,20);
  assert.equal(t.length,20);
  assert.ok(t.endsWith('END-MARKER'));
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('memwatch plan cycles back to step 0 after step 2 so newly idle screens can still sleep',()=>{
 const GB=1024**3;
 const t0=1e12;
 // pass 1: step 0 -> 1 (nothing idle, falls through to step 1 -> 2 -> step 0)
 const busyAgent={name:'a1',busy:true,idleMin:0,asleep:false,canSleep:true,chrome:2*GB,ads:0};
 const r1=plan({free:0.05,used:26*GB,limit:28*GB,agents:[busyAgent],engine:{bytes:1*GB,restarting:false},apps:[]},{},t0);
 assert.equal(r1.st.spell.step,0,'cycled cleanly back to step 0');
 // pass 2 (after 10 min): agent is now idle and should be put to sleep!
 const idleAgent={...busyAgent,busy:false,idleMin:20};
 const r2=plan({free:0.05,used:26*GB,limit:28*GB,agents:[idleAgent],engine:{bytes:1*GB,restarting:false},apps:[]},r1.st,t0+10*60e3);
 assert.ok(r2.actions.some(a=>a.kind==='sleep'&&a.agent==='a1'),'newly idle agent gets slept');
});

test('usage incremental read uses Math.max (not inverted Math.min) and backup-models uses outage|<slug>',async()=>{
 const u=await readFile(new URL('../app/usage.mjs',import.meta.url),'utf8');
 assert.match(u,/stop=warm\?Math\.max\(since,hit\.t\/1000-120\):since/);
 assert.match(u,/ownerOf\(s\.id,s\)===uid/);
 const bm=await readFile(new URL('../app/backup-models.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(bm,/outage\|'\+p\.provider/);
 assert.match(bm,/topic:'outage\|'\+slug/);
 assert.match(bm,/resolve:'outage\|'\+slug/);
 assert.match(bm,/k\.slice\(2\)\.split\('#'\)\[0\]/);
 const acc=await readFile(new URL('../app/accounts.mjs',import.meta.url),'utf8');
 assert.match(acc,/p:\[a-z0-9_\.-]\+\(\?:#\[a-z0-9_-]\+\)\?/);
 const kd=await readFile(new URL('../app/kirimdev.mjs',import.meta.url),'utf8');
 assert.match(kd,/'provider','prices','protocol'/);
 const asp=await readFile(new URL('../scripts/apply-skill-patches.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(asp,/console\.log\('MISFIT engine-fix/);
});
