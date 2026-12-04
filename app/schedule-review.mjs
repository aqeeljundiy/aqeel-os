// Schedule review (5 Dec 2026). Owner's reason: on 29 Nov the owner switched Threads off for Continue Threads. The agent wrote that only into its
// own pace.json, so its 8 Threads schedules stayed on, the writers stood down at their gates on every run, and the no-AI watchdog told the
// owner's General topic every few hours for days that the writers had stopped (140+ hours). aqeelOS saw every one of those facts and asked
// nothing ("how can agents be proactive about it?"). Once a day per agent, with no AI, this reads its schedules and asks the owner about the
// ones that no longer make sense. Nothing changes without a yes. What it finds (findings(), pure):
//  watch   a watchdog or report whose watched schedules are all paused: its own `watches` (my_schedules, design-guard.mjs marks); without
//          one, only where it is safe: a health/monitor/watchdog schedule in a folder (not General) whose other schedules, 2 or more, are all paused
//  input   a live schedule that works on the result of a paused or removed one (its context_from, or a chain after it in event-runs.json)
//  output  a live schedule whose only readers are paused and that delivers nowhere else
//  twin    two live schedules of one agent with the same instructions (same prompt and delivery) or the same script
//  quiet   the run gate found nothing to do on every run for QUIET_DAYS+ days (run-gates.mjs quietSince/quietN); the question says what
//          it does once switched back on (its description, schedules.mjs). A private off switch (a flag file of the agent's own) shows up here.
//  early   a schedule marked early (its check only reads; my_schedules early) whose check already finds work 12 h+ before its time: "Run it now?"
// One question per schedule (the first that applies, in that order). A "no" is kept with a fingerprint of the facts behind it (sig) and
// asked again only once those facts change. One Needs you item per agent (kind review) and at most one grouped owner message per agent a
// day (the Alerts channel, server.mjs ownerSend); the full review runs once a local day from fromHour, and later that day the item only shrinks.
// DATA/schedule-review.json: {answers:{"<agent>/<job>/<kind>":{choice,sig,at,by}}, day:{"<agent>":"YYYY-MM-DD"}, open:{"<agent>":[finding]}}
import {readStore,saveStore} from './store.mjs';
import {readFile,mkdir} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {CHECK_PREFIX} from './run-gates.mjs';
import {homeOf} from './agentops.mjs';

const DAY=864e5;
export const QUIET_DAYS=3,MIN_CHECKS=6,EARLY_LEAD=12*3600e3;
export const MONITOR=/\b(?:health|watchdog|monitor(?:ing)?|heartbeat|stall(?:ed|s)?|alive|uptime)\b/i;
export const live=j=>!!j&&j.enabled!==false&&j.state!=='paused'&&j.state!=='completed';
export const fmtDay=ms=>new Date(ms).toLocaleDateString('en-GB',{day:'numeric',month:'short'});
const jobsOf=d=>Array.isArray(d)?d:d?.jobs||[];
const sha=s=>createHash('sha1').update(String(s)).digest('hex').slice(0,12);
const bracket=n=>(/^\s*\[([^\]]{1,40})\]/.exec(n||'')||[])[1]?.trim()||'';
const q=s=>'“'+String(s||'').replace(/\s+/g,' ').trim().slice(0,80)+'”';
const norm=s=>String(s||'').toLowerCase().replace(/\s+/g,' ').trim();
const ids=v=>[...new Set([].concat(v??[]).flatMap(x=>String(x).split(',')).map(s=>s.trim()).filter(Boolean))];
const t0=s=>{const t=Date.parse(s||'');return Number.isFinite(t)?t:null};
const and=l=>l.length>1?l.slice(0,-1).join(', ')+' and '+l.at(-1):l[0]||'';

// the schedules whose check may run now to see whether their work is ready: marked early, next run 12 h+ away, at most daily
export function earlyOnes(a,jobs,marks={},now=Date.now()){return jobs.filter(j=>{if(!live(j)||!marks.early?.[a+'/'+j.id]||!/^[\w-]{1,64}$/.test(String(j.id)))return false;
 const nx=t0(j.next_run_at),last=t0(j.last_run_at);return nx!=null&&nx-now>=EARLY_LEAD&&(last==null||nx-last>=20*3600e3)})}

// what no longer makes sense among one agent's schedules. jobs: its cron/jobs.json; gates: DATA/run-gates.json; meta: schedule-meta.json's
// jobs ("<agent>|<id>": {folder, summary}); marks: design-guard marks ({watches, early}); chains: its event-runs.json rules; ready: job ids whose
// check found work (earlyOnes, run by the caller)
export function findings({agent:a,jobs=[],gates={},meta={},marks={},chains=[],ready=new Set(),now=Date.now(),fmt=fmtDay,quietDays=QUIET_DAYS,minChecks=MIN_CHECKS}){
 const out=[],byId=new Map(jobs.map(j=>[j.id,j])),find=x=>byId.get(x)||jobs.find(j=>norm(j.name)===norm(x)),folder=j=>meta[a+'|'+j.id]?.folder||bracket(j.name);
 const since=l=>{const t=Math.max(0,...l.map(j=>t0(j?.paused_at)||0));return t?' since '+fmt(t):''};
 // why: the facts in one sentence; ask: the question; facts: what the sig is made of (a "no" holds until these change)
 const add=(j,kind,facts,why,ask,options,more='')=>{if(out.some(f=>f.job===j.id))return;out.push({fid:a+'/'+j.id+'/'+kind,agent:a,job:j.id,name:j.name||j.id,kind,sig:sha(JSON.stringify([kind,facts])),why,ask:why+' '+ask+(more?' '+more:''),options})};
 const PAUSE=(l='Pause it')=>[{key:'pause',label:l,primary:true},{key:'keep',label:'Keep it'}];
 const readers=new Map(),put=(k,v)=>(readers.get(k)||readers.set(k,[]).get(k)).push(v);
 for(const j of jobs)for(const x of ids(j.context_from))put(x,j);
 for(const r of chains)if(r&&r.after&&byId.has(r.job))put(String(r.after),byId.get(r.job));
 for(const j of jobs){if(!live(j))continue;
  const mk=ids(marks.watches?.[a+'/'+j.id]);let watched=[],byFolder=false;
  if(mk.length)watched=mk.map(find).filter(x=>x&&x.id!==j.id);
  else if(MONITOR.test(j.name||'')){const f=folder(j);if(f&&f.toLowerCase()!=='general'){const s=jobs.filter(x=>x.id!==j.id&&folder(x)===f&&!MONITOR.test(x.name||''));if(s.length>=2){watched=s;byFolder=true}}}
  if(watched.length&&watched.every(x=>!live(x)))add(j,'watch',watched.map(x=>[x.id,x.state||'',x.paused_at||null]),
   q(j.name)+' keeps watching '+(watched.length===1?q(watched[0].name)+', which is paused':watched.length===2?and(watched.map(x=>q(x.name)))+', which are both paused':'the '+watched.length+' '+(byFolder?q(folder(j))+' ':'')+'schedules it watches, which are all paused')+since(watched)+'.','Pause it too?',PAUSE('Pause it too'));
  const inputs=[...ids(j.context_from).map(id=>({id,chain:false})),...chains.filter(r=>r&&r.job===j.id&&r.after).map(r=>({id:String(r.after),chain:true}))];
  for(const x of inputs){const s=byId.get(x.id);if(live(s))continue;
   add(j,'input',[x.id,s?.state||'gone',s?.paused_at||null],q(j.name)+(x.chain?' runs after ':' works on the result of ')+(s?q(s.name)+', which is paused'+since([s]):'a schedule that no longer exists')+'.','Pause it too?',PAUSE('Pause it too'));break}
  const rd=[...new Set(readers.get(j.id)||[])];
  if(rd.length&&rd.every(r=>!live(r))&&/^(local|none|)$/i.test(String(j.deliver??'local').trim()))
   add(j,'output',rd.map(r=>[r.id,r.state||'']),q(j.name)+' only makes the input for '+and(rd.map(r=>q(r.name)))+', '+(rd.length>1?'which are paused':'which is paused')+', and sends its result nowhere else.','Pause it too?',PAUSE('Pause it too'))}
 const same=new Map();
 for(const j of jobs){if(!live(j))continue;const k=j.no_agent?(j.script?'script:'+j.script:''):norm(j.prompt).length>=40?'prompt:'+norm(j.prompt)+'|'+norm(j.deliver):'';if(k)(same.get(k)||same.set(k,[]).get(k)).push(j)}
 for(const [k,l] of same){if(l.length<2)continue;l.sort((x,y)=>(t0(x.created_at)||0)-(t0(y.created_at)||0));
  for(const j of l.slice(1))add(j,'twin',[sha(k),l[0].id],q(l[0].name)+' and '+q(j.name)+' do the same job (the same '+(k.startsWith('script:')?'script':'instructions')+').','Pause '+q(j.name)+'?',[{key:'pause',label:'Pause the copy',primary:true},{key:'keep',label:'Keep both'}])}
 for(const j of jobs){if(!live(j))continue;const g=(gates.jobs||{})[a+'/'+j.id]||{},qs=+g.quietSince||0;
  if(qs&&now-qs>=quietDays*DAY&&(g.quietN||0)>=minChecks&&!(g.lastRunAt>qs)){const what=String(meta[a+'|'+j.id]?.summary||'').replace(/\s+/g,' ').trim();
   add(j,'quiet',[qs],q(j.name)+' found nothing to do on all '+g.quietN+' checks since '+fmt(qs)+'.','Pause it?',PAUSE(),what?'Switched back on, it does this: '+what:'')}}
 for(const j of jobs){if(!live(j)||!ready.has(j.id))continue;const nx=t0(j.next_run_at);if(nx==null)continue;
  add(j,'early',[j.next_run_at],q(j.name)+' is set for '+fmt(nx)+', and its check already finds work to do.','Run it now?',[{key:'run',label:'Run it now',primary:true},{key:'keep',label:'Wait for '+fmt(nx)}]);
  const e=out.find(x=>x.job===j.id&&x.kind==='early');if(e)e.due=nx}
 return out}

// homes: the agents; jobs(a): its schedules (default: its cron/jobs.json); marks(): design-guard marks; pause(a,id,why,by) and runNow(a,id,due):
// what a yes does (server.mjs: my_schedules pause, a version with undo; the gate's manual note, the early-run skip and the engine's trigger);
// send(text): the owner message; runCheck(a,id): true when the schedule's own check finds work
export function createScheduleReview({DATA,home=homeOf,homes,jobs=null,marks=async()=>({}),pause,runNow,send=async()=>{},names=a=>a,skipAgent=async()=>false,runCheck=null,now=()=>Date.now(),local=null,fmt=fmtDay,fromHour=9,log=m=>console.log(m)}){
 const FILE=path.join(DATA,'schedule-review.json');
 let db=null,busy=false;
 const load=async()=>{if(!db){db=await readStore(FILE);db.answers||={};db.day||={};db.open||={}}return db};
 const save=async()=>{await mkdir(DATA,{recursive:true});await saveStore(FILE,db)};
 const readJson=async f=>{try{return JSON.parse(await readFile(f,'utf8'))||{}}catch{return {}}};
 const jobsOf2=jobs||(async a=>jobsOf(await readJson(path.join(home(a),'cron','jobs.json'))));
 const today=()=>{if(local){const l=local(now());return {date:l.date,hour:l.hour??l.h}}const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now())).map(x=>[x.type,x.value]));return {date:p.year+'-'+p.month+'-'+p.day,hour:+p.hour%24}};
 // a schedule's own check (run-gates.mjs: aqeelos-check-<job>.sh), run once like the gate runs it: work = exit 0 and a last line anythingToDo true
 const check=runCheck||((a,id)=>new Promise(res=>execFile('bash',[path.join(home(a),'scripts',CHECK_PREFIX+id+'.sh')],{timeout:30000,maxBuffer:1e6},(e,o)=>res(!e&&/"anythingToDo":\s*true/.test(String(o||'').split('\n').filter(l=>l.trim()).pop()||'')))));
 async function scan(a,{full,openEarly=[]}){const [js,g,meta,mk,ev]=await Promise.all([jobsOf2(a),readJson(path.join(DATA,'run-gates.json')),readJson(path.join(DATA,'schedule-meta.json')),Promise.resolve(marks()).catch(()=>({})),readJson(path.join(DATA,'event-runs.json'))]);
  const ready=new Set();for(const j of earlyOnes(a,js,mk||{},now()))if(full?await check(a,j.id).catch(()=>false):openEarly.includes(j.id))ready.add(j.id);
  return findings({agent:a,jobs:js,gates:g,meta:meta.jobs||{},marks:mk||{},chains:(ev.rules||{})[a]||[],ready,now:now(),fmt})}
 const message=(a,l)=>'Schedule review · '+names(a)+': '+(l.length===1?'one schedule':l.length+' schedules')+' may no longer make sense.\n'+l.map((f,i)=>(i+1)+'. '+f.ask).join('\n')+'\nAnswer under Needs you on aqeelOS (System › Health). Nothing changes until you do.';
 // every agent: the full review once a local day (from fromHour), with one message when something is new; otherwise the open questions
 // are only checked again and the ones no longer true leave
 async function tick(){if(busy)return;busy=true;try{await load();const {date,hour}=today();
   for(const a of await homes()){if(await Promise.resolve(skipAgent(a)).catch(()=>false))continue;
    const was=db.open[a]||[],full=db.day[a]!==date&&hour>=fromHour;
    const cur=(await scan(a,{full,openEarly:was.filter(f=>f.kind==='early').map(f=>f.job)})).filter(f=>db.answers[f.fid]?.sig!==f.sig);
    if(!full){const keep=cur.filter(f=>was.some(w=>w.fid===f.fid&&w.sig===f.sig)).map(f=>({...f,at:was.find(w=>w.fid===f.fid).at}));
     if(JSON.stringify(keep)!==JSON.stringify(was)){if(keep.length)db.open[a]=keep;else delete db.open[a];await save()}continue}
    db.day[a]=date;const fresh=cur.filter(f=>!was.some(w=>w.fid===f.fid&&w.sig===f.sig));
    if(cur.length)db.open[a]=cur.map(f=>({...f,at:was.find(w=>w.fid===f.fid&&w.sig===f.sig)?.at||now()}));else delete db.open[a];await save();
    if(fresh.length){log('schedule review: '+a+': '+cur.map(f=>f.kind+' '+f.job).join(', '));await Promise.resolve(send(message(a,cur))).catch(e=>log('schedule review: message for '+a+' not sent: '+e.message))}}}
  catch(e){log('schedule review: '+e.message)}finally{busy=false}}
 // Health › Needs you: one item per agent, a question and buttons per schedule (bottlenecks.js)
 async function needs(admin=true){if(!admin)return [];await load();
  return Object.entries(db.open).filter(([,l])=>l?.length).map(([a,l])=>({id:'review|'+a,kind:'review',agent:a,agentName:names(a),title:names(a)+': '+(l.length===1?'a schedule':l.length+' schedules')+' may no longer make sense',
   text:l.map(f=>f.ask).join(' '),jobs:l.map(f=>({fid:f.fid,job:f.job,name:f.name,kind:f.kind,ask:f.ask,options:f.options})),created:Math.min(...l.map(f=>f.at||now()))}))}
 // the owner's answer: pause, run (it acts first; a failure changes nothing) or keep (the "no", kept until its facts change)
 async function decide(a,fid,choice,by='the owner'){await load();const f=(db.open[a]||[]).find(x=>x.fid===String(fid));if(!f)throw Error('That question is gone: the schedule changed, or it was answered already.');
  if(!f.options.some(o=>o.key===choice))throw Error('Pick one of the buttons.');let text='Kept as it is. It is not asked again unless something about it changes.';
  const act=async(go,what)=>{try{await go()}catch(e){throw Error('Could not '+what+' '+q(f.name)+' ('+String(e?.message||e).slice(0,120)+'). Nothing changed; the question stays.')}};
  if(choice==='pause'){await act(()=>pause(a,f.job,'Paused by '+by+' from the schedule review: '+f.why,by),'pause');text='Paused '+q(f.name)+'. Undo it in Edit agent › History, or resume it on Schedules.'}
  if(choice==='run'){await act(()=>runNow(a,f.job,f.due),'start');text='Started '+q(f.name)+'. Its run on '+fmt(f.due)+' is skipped once, since this one takes its place.'}
  db.answers[f.fid]={choice,sig:f.sig,at:now(),by:String(by).slice(0,80)};
  const old=Object.entries(db.answers).sort((x,y)=>y[1].at-x[1].at).slice(500);for(const [k] of old)delete db.answers[k];
  db.open[a]=(db.open[a]||[]).filter(x=>x.fid!==f.fid);if(!db.open[a].length)delete db.open[a];await save();log('schedule review: '+f.fid+' '+choice+' by '+by);return {ok:true,text}}
 return {tick,needs,decide,message,_db:load}}
