// How many agents are at work (app/engine-work.mjs), against a stand-in for the engine's control socket. Run: node --test scripts/engine-work.test.mjs
import {test} from 'node:test';import assert from 'node:assert/strict';import net from 'node:net';import path from 'node:path';import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';import {createEngineWork} from '../app/engine-work.mjs';
const skip=process.platform==='win32'&&'the engine listens on a socket file on Linux and Mac only';
const old=n=>{const f=async()=>{f.asked++;return n};f.asked=0;return f};
// answer: what the engine writes back (a string as it is), or null to say nothing; it can be changed while it runs
async function engine(answer,{name='gateway.sock'}={}){const home=mkdtempSync(path.join(tmpdir(),'aq-work-')),open=new Set(),e={home,asked:[],answer};
 const srv=net.createServer(c=>{open.add(c);c.on('error',()=>{});c.on('data',d=>{e.asked.push(JSON.parse(String(d)));if(e.answer===null)return;c.end(typeof e.answer==='string'?e.answer:JSON.stringify(e.answer)+'\n')})});
 await new Promise(r=>srv.listen(path.join(home,name),r));
 e.end=()=>{for(const c of open)c.destroy();srv.close();rmSync(home,{recursive:true,force:true})};return e}
const work=(n,units=[])=>({ok:true,protocol:1,id:1,result:{active_agents:n,active_work:units,pid:42}});

test('the engine says 0 while the old number still says 2: nobody is waited for',{skip},async()=>{const e=await engine(work(0)),o=old(2);try{
 const w=createEngineWork({home:e.home,old:o});assert.equal(await w.count(),0);assert.equal(o.asked,0);assert.equal(e.asked[0].verb,'active-work');assert.equal(w.last(),0)}finally{e.end()}});

test('a schedule runs while the old number says 0: it is counted, also in the status people see',{skip},async()=>{const e=await engine(work(1,[{kind:'cron',job_id:'x'}]));try{
 const w=createEngineWork({home:e.home,old:old(0)});assert.equal(await w.count(),1);
 assert.deepEqual(await w.status({gateway_pid:42,active_agents:0}),{gateway_pid:42,active_agents:1});
 const own={gateway_pid:77,active_agents:0};assert.equal(await w.status(own),own,'an agent with an engine process of its own keeps its own number')}finally{e.end()}});

test('asked once for callers at the same moment, and again only after a few seconds',{skip},async()=>{const e=await engine(work(3));let t=1000;try{
 const w=createEngineWork({home:e.home,old:old(0),now:()=>t});assert.deepEqual(await Promise.all([w.count(),w.count(),w.count()]),[3,3,3]);t+=3000;await w.count();assert.equal(e.asked.length,1);
 t+=1500;await w.count();assert.equal(e.asked.length,2)}finally{e.end()}});

test('an answer that cannot be used: the old number, and the status stays as it came',{skip},async()=>{
 for(const a of [{ok:false,error:"unknown verb: 'active-work'"},{ok:false,code:'response_too_large'},work(null),work(-1),work('2'),'not json\n','']){const e=await engine(a);try{
  const w=createEngineWork({home:e.home,old:old(4)});assert.equal(await w.count(),4,JSON.stringify(a));assert.equal((await w.status({gateway_pid:42,active_agents:4})).active_agents,4)}finally{e.end()}}});

test('an engine that pauses: its last answer counts for a minute, so the schedule it runs is not cut off, then the old number',{skip},async()=>{const e=await engine(work(1));let t=1000;try{
 const o=old(0),w=createEngineWork({home:e.home,old:o,ms:150,now:()=>t});assert.equal(await w.count(),1);e.answer=null;const a=Date.now();
 t+=5000;assert.equal(await w.count(),1);assert.equal(o.asked,0);t+=61e3;assert.equal(await w.count(),0);assert.equal(o.asked,1);assert.ok(Date.now()-a<3000,'given up on in time');
 e.answer=work(2);t+=5000;assert.equal(await w.count(),2)}finally{e.end()}});

test('an engine that went away is not waited for, whatever it said last',{skip},async()=>{const e=await engine(work(3));let t=1000;const w=createEngineWork({home:e.home,old:old(0),now:()=>t});
 try{assert.equal(await w.count(),3)}finally{e.end()}t+=5000;assert.equal(await w.count(),0)});

test('a long folder name: the address comes from the file next to it',{skip},async()=>{const e=await engine(work(5),{name:'s'});try{
 writeFileSync(path.join(e.home,'gateway.sock.path'),path.join(e.home,'s')+'\n');assert.equal(await createEngineWork({home:e.home,old:old(0)}).count(),5)}finally{e.end()}});

test('no engine at all: the old number, and 0 when that does not answer either, so a restart is never blocked',async()=>{const home=mkdtempSync(path.join(tmpdir(),'aq-work-'));try{
 assert.equal(await createEngineWork({home,old:old(2)}).count(),2);assert.equal(await createEngineWork({home,old:async()=>{throw Error('down')}}).count(),0);
 assert.equal(await createEngineWork({home,old:old(undefined)}).count(),0);assert.equal(await createEngineWork({home,old:old(1)}).status(null),null)}finally{rmSync(home,{recursive:true,force:true})}});

test('the restart waits on this number; /healthz, the automations guard and the status use it too',()=>{const s=readFileSync(new URL('../app/server.mjs',import.meta.url),'utf8');
 assert.match(s,/liveCount\(\)>0\|\|await engineWork\.count\(\)>0/);assert.match(s,/engine:\(void engineWork\.count\(\),engineWork\.last\(\)\)/);
 assert.match(s,/busy:\(\)=>liveCount\(\)\+\(void engineWork\.count\(\),engineWork\.last\(\)\)/);assert.match(s,/r\.json\(\)\.then\(engineWork\.status\)/);assert.doesNotMatch(s,/engAgents|engineAgents/)});
