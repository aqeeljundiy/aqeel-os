// Self-retiring schedules (app/schedule-retire.mjs, 9 Dec 2026, owner's ask after the Elkiya audit): a schedule quiet for a week, or
// failing for its own reason, is paused with one bell item and one owner message; resuming it keeps it. Run: node --test scripts/schedule-retire.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createScheduleRetire,retireWhy,daily,fileTime,ENGINE_FAIL,QUIET_DAYS} from '../app/schedule-retire.mjs';

const DAY=24*3600e3,NOW=Date.UTC(2026,11,20,4,0,0);
const cron=expr=>({kind:'cron',expr});
const job=(id,o={})=>({id,name:'Job '+id,prompt:'x',no_agent:false,enabled:true,state:'scheduled',schedule:cron('*/30 * * * *'),last_status:'ok',failure_streak:0,...o});
const silent='## Prompt\n\nsay [SILENT]\n\n## Response\n\n[SILENT]\n',work='## Response\n\nDone: 3 rows.\n',gate='Script gate returned `wakeAgent=false` — agent skipped.\n';
const name=t=>new Date(t).toISOString().slice(0,19).replace('T','_').replace(/:/g,'-')+'.md';
async function make(jobs,outputs,hooks={}){const root=await mkdtemp(path.join(tmpdir(),'retire-')),H=path.join(root,'h'),DATA=path.join(root,'d');
 await mkdir(path.join(H,'cron'),{recursive:true});await writeFile(path.join(H,'cron','jobs.json'),JSON.stringify({jobs}));
 for(const [id,files] of Object.entries(outputs)){const d=path.join(H,'cron','output',id);await mkdir(d,{recursive:true});for(const [t,body] of files)await writeFile(path.join(d,name(t)),body)}
 const paused=[],bells=[],told=[];let up=true;
 const R=createScheduleRetire({DATA,homeOf:a=>a==='default'?H:path.join(H,'profiles',a),listAgents:async()=>['default'],pause:async(a,id)=>{paused.push(id);const f=path.join(H,'cron','jobs.json'),d=JSON.parse(await readFile(f,'utf8'));for(const j of d.jobs)if(j.id===id){j.enabled=false;j.state='paused'}await writeFile(f,JSON.stringify(d))},
  engineOk:async()=>up,bell:async(t,d)=>bells.push(t),tellOwner:async t=>told.push(t),now:()=>NOW,log:()=>{},...hooks});
 return {R,H,paused,bells,told,down:()=>{up=false},setJobs:async f=>{const p=path.join(H,'cron','jobs.json'),d=JSON.parse(await readFile(p,'utf8'));f(d.jobs);await writeFile(p,JSON.stringify(d))}}}

test('what counts: daily-or-more schedules, engine failures are not the schedule\'s, file names are times',()=>{
 assert.ok(daily(cron('0 9 * * 1-5'))&&daily({kind:'interval',minutes:15})&&!daily(cron('0 5 1-10 * *'))&&!daily(cron('0 9 * 12 *')));
 for(const e of ['GatewayUnavailableError: Gateway starting: deadline','interrupted','Cron admission missing: the owner never admitted this fire'])assert.ok(ENGINE_FAIL.test(e),e);
 assert.ok(!ENGINE_FAIL.test('Script exited with code 1 stdout: {"error": "KeyError: sheet"}'));
 assert.equal(fileTime('2026-12-09_04-37-15.md'),Date.UTC(2026,11,9,4,37,15));
 assert.equal(retireWhy(job('a'),{quiet:9,since:NOW-30*DAY,keep:{at:1}},NOW),null,'kept');
 assert.equal(retireWhy(job('a',{schedule:cron('0 5 1-10 * *')}),{quiet:9,since:NOW-30*DAY},NOW),null,'a month-close chain quiet mid-month is not dead')});

test('quiet for a week: paused once, one bell item and one message; still finding things: left alone',async()=>{
 const old=NOW-(QUIET_DAYS+1)*DAY;
 const {R,paused,bells,told}=await make([job('dead'),job('busy'),job('young')],{
  dead:[[old,work],...[6,5,4,3,2,1].map(d=>[NOW-d*DAY,silent]),[NOW-3600e3,gate]],
  busy:[[old,silent],...[6,5,4,3,2].map(d=>[NOW-d*DAY,silent]),[NOW-DAY,work]],
  young:[...[3,2,1].map(d=>[NOW-d*DAY,silent])]});
 const dry=await R.tick({dry:true});assert.deepEqual(dry.map(x=>x.id),['dead']);assert.equal(paused.length,0,'a dry run pauses nothing');
 const r=await R.tick();assert.deepEqual(r.map(x=>[x.id,x.kind]),[['dead','quiet']]);assert.deepEqual(paused,['dead']);
 assert.equal(bells.length,1);assert.equal(told.length,1);assert.match(told[0],/paused the schedule "Job dead".*last 6 runs over 8 days found nothing.*Nothing was deleted/);
 assert.deepEqual(await R.tick(),[],'not again');assert.equal(told.length,1)});

test('failing 3 times for its own reason is paused; failing because the engine restarted is not; nothing while the engine is in trouble',async()=>{
 const {R,paused,down}=await make([job('broken',{last_status:'error',failure_streak:3,last_error:'Script exited with code 1: KeyError: sheet'}),
  job('victim',{last_status:'error',failure_streak:5,last_error:'GatewayUnavailableError: Gateway starting: deadline'})],{});
 const {R:R2,paused:p2,down:down2}=await make([job('broken',{last_status:'error',failure_streak:3,last_error:'KeyError'})],{});
 down2();assert.deepEqual(await R2.tick(),[]);assert.equal(p2.length,0,'engine in trouble: nothing paused');
 assert.deepEqual((await R.tick()).map(x=>x.id),['broken']);assert.deepEqual(paused,['broken'])});

test('turned back on by a person: kept, never paused by this again',async()=>{
 const {R,paused,told,setJobs}=await make([job('b',{last_status:'error',failure_streak:4,last_error:'KeyError'})],{});
 await R.tick();assert.deepEqual(paused,['b']);
 await setJobs(js=>{js[0].enabled=true;js[0].state='scheduled'});await R.tick();await R.tick();
 assert.deepEqual(paused,['b'],'resumed: kept');assert.equal(told.length,1)});

test('hooks wired as server.mjs wires them (plain functions, not async) still pause, and the switch still turns it off',async()=>{
 const old=NOW-(QUIET_DAYS+1)*DAY,out={dead:[[old,work],...[6,5,4,3,2,1].map(d=>[NOW-d*DAY,silent])]};
 const told=[],bells=[];let on=true;
 const {R,paused}=await make([job('dead')],out,{on:()=>on,engineOk:()=>true,skipAgent:()=>false,names:a=>'Donna',bell:(t)=>{bells.push(t)},tellOwner:t=>{told.push(t)}});
 on=false;assert.deepEqual(await R.tick(),[],'retireSchedules false: nothing');assert.equal(paused.length,0);
 on=true;assert.deepEqual((await R.tick()).map(x=>x.id),['dead']);assert.deepEqual(paused,['dead']);
 assert.equal(bells.length,1);assert.match(told[0],/of Donna/)});
