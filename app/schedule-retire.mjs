// Self-retiring schedules (9 Dec 2026). Owner's ask after the Elkiya 48 h audit (40 engine freezes under background load, schedules
// that ran for weeks without finding anything): "the AI needs to auto turn off a schedule if it finds it not relevant anymore, or
// forward it to us", for every install. Once an hour aqeelOS looks at every agent's schedules and pauses one that
//  a) starts the AI every day or more often (no day-of-month or month limit: a month-close chain that is quiet mid-month is not dead),
//     and has found nothing for QUIET_DAYS days over at least QUIET_RUNS AI runs ("[SILENT]" in the engine's cron/output files), or
//  b) failed FAIL_STREAK times in a row for a reason of its own (engine restarts, "Gateway starting", rate limits and interrupted
//     runs are the engine's trouble, never the schedule's).
// Pausing is the engine's own pause (nothing is deleted). Each pause is one bell item and one message from the main agent's channel
// with the reason and the link; resuming it there or in Schedules marks the schedule "keep", and it is never paused by this again.
// Nothing happens while the engine itself is in trouble. install.json "retireSchedules": false turns it off.
// State: DATA/schedule-retire.json {jobs:{"<agent>/<id>":{since,lastWork,quiet,scanned,keep}}, retired:{"<agent>/<id>":{at,why,name}}}.
import {readStore,writeStore} from './store.mjs';
import {readFile,readdir,open,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {homeOf as agentHome} from './agentops.mjs';
import {runKind} from './run-gates.mjs';

export const QUIET_DAYS=7,QUIET_RUNS=5,FAIL_STREAK=3;
const DAY=24*3600e3;
// failures that are the engine's, not the schedule's (seen on Elkiya 7-9 Dec 2026)
export const ENGINE_FAIL=/gateway (?:starting|unavailable|stopp)|GatewayUnavailable|did not answer|deadline|rate.?limit|overloaded|holding outbound|admission|interrupted|restart|timed? ?out waiting/i;
// does a schedule start every day or more often (so a quiet week means something)
export function daily(s){if(!s)return false;if(s.kind==='interval'||s.kind==='every')return true;if(s.kind!=='cron'||typeof s.expr!=='string')return false;
 const f=s.expr.trim().split(/\s+/);return f.length===5&&f[2]==='*'&&f[3]==='*'}
// output file name 2026-12-09_04-37-15.md → ms (UTC, as the engine names them)
export function fileTime(n){const m=/^(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)/.exec(n);return m?Date.UTC(+m[1],m[2]-1,+m[3],+m[4],+m[5],+m[6]):null}
// why a schedule should be paused now, or null. r = its stored row (after this scan)
export function retireWhy(job,r,now){if(!job||job.enabled===false||/^(paused|completed)$/.test(job.state||'')||r.keep)return null;
 const err=String(job.last_error||job.last_failure?.detail||'');
 if((job.failure_streak||0)>=FAIL_STREAK&&job.last_status==='error'&&!ENGINE_FAIL.test(err))return {kind:'failing',text:'it failed '+job.failure_streak+' times in a row ('+err.replace(/\s+/g,' ').slice(0,160)+')'};
 if(!job.no_agent&&daily(job.schedule)&&r.quiet>=QUIET_RUNS&&now-Math.max(r.lastWork||0,r.since||now)>=QUIET_DAYS*DAY)
  return {kind:'quiet',text:'its last '+r.quiet+' runs over '+Math.floor((now-Math.max(r.lastWork||0,r.since))/DAY)+' days found nothing to do'};
 return null}

export function createScheduleRetire({DATA,homeOf=agentHome,listAgents,pause,engineOk=async()=>true,on=async()=>true,skipAgent=async()=>false,bell=async()=>{},tellOwner=async()=>{},link='',names=a=>a,now=()=>Date.now(),log=m=>console.log(m)}){
 // every hook may be plain or async: server.mjs passes on as a plain function, and on().catch threw on every tick, so nothing was
 // ever paused on Elkiya after the 9 Dec 2026 deploy ("reconcile schedule retire: on(...).catch is not a function")
 const call=(f,...a)=>Promise.resolve().then(()=>f(...a));
 const FILE=path.join(DATA,'schedule-retire.json'),home=homeOf;
 let running=null;
 const tail=async f=>{const h=await open(f,'r').catch(()=>null);if(!h)return '';try{const {size}=await h.stat(),n=Math.min(size,4096),b=Buffer.alloc(n);await h.read(b,0,n,size-n);return b.toString('utf8')}finally{await h.close()}};
 // reads the output files newer than the last scan into the row: quiet = AI runs in a row that found nothing, lastWork = the last that did
 async function scan(a,id,r){const dir=path.join(home(a),'cron','output',id);let fs=[];try{fs=(await readdir(dir)).filter(f=>f.endsWith('.md')).sort()}catch{return}
  if(r.since==null){const t=fileTime(fs[0]||'');r.since=t!=null?Math.min(t,now()):now()}
  for(const f of fs.filter(f=>!r.scanned||f>r.scanned)){const k=runKind(await tail(path.join(dir,f)));
   if(k==='s')r.quiet=(r.quiet||0)+1;else if(k==='w'){r.quiet=0;r.lastWork=fileTime(f)??now()}}
  if(fs.length)r.scanned=fs.at(-1)}
 async function tick({dry=false}={}){if(running)return running;running=(async()=>{const out=[];
  if(!dry&&(!await call(on).catch(()=>true)||!await call(engineOk).catch(()=>false)))return out;
  const db=await readStore(FILE);db.jobs||={};db.retired||={};const seen=new Set();
  for(const a of await listAgents()){if(await call(skipAgent,a).catch(()=>false))continue;let jobs=[];
   try{const d=JSON.parse(await readFile(path.join(home(a),'cron','jobs.json'),'utf8'));jobs=Array.isArray(d)?d:d.jobs||[]}catch{continue}
   for(const j of jobs){if(!j?.id)continue;const k=a+'/'+j.id,r=db.jobs[k]||={};seen.add(k);
    const onNow=j.enabled!==false&&!/^(paused|completed)$/.test(j.state||'');
    if(db.retired[k]){if(onNow){r.keep={at:now(),by:'resumed'};delete db.retired[k];log('schedule-retire: '+k+' was turned back on, kept from now on')}continue}
    await scan(a,j.id,r);const why=retireWhy(j,r,now());if(!why)continue;
    out.push({agent:a,id:j.id,name:j.name,...why});if(dry)continue;
    try{await pause(a,j.id)}catch(e){log('schedule-retire: could not pause '+k+': '+e.message);continue}
    db.retired[k]={at:now(),why:why.kind,name:j.name};log('schedule-retire: paused '+k+' ('+why.kind+')');
    const title=names(a)+': paused "'+(j.name||j.id)+'"',text='aqeelOS paused the schedule "'+(j.name||j.id)+'" of '+names(a)+': '+why.text+'. Nothing was deleted. '+
     'Resume it in Schedules if it is still needed (it is then kept and never paused by this again), or delete it there.'+(link?' '+link:'');
    await call(bell,title,text,{topic:'retired|'+k}).catch(()=>{});await call(tellOwner,text).catch(e=>log('schedule-retire: owner not told: '+e.message))}}
  if(!dry){for(const k of Object.keys(db.jobs))if(!seen.has(k))delete db.jobs[k];for(const k of Object.keys(db.retired))if(!seen.has(k))delete db.retired[k];
   await mkdir(DATA,{recursive:true});await writeStore(FILE,JSON.stringify(db,null,1))}
  return out})().finally(()=>{running=null});return running}
 return {tick}}
