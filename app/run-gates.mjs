// Run gates (11 Nov 2026). Owner's reason: on the Elkiya server one agent (Continue Threads) paid 30-60k tokens of setup
// for each of 432 runs a day, and most of them ended "nothing to do" or "the AI service is rate-limited". A run that
// cannot do anything should cost nothing, for every schedule, existing and future, on every agent.
//
// How: the engine runs a job's `script` (a file in <home>/scripts/) before it starts the AI, and skips the AI when the
// script's last line is {"wakeAgent": false} (cron/scheduler.py, wake gate). aqeelOS gives every schedule that starts
// the AI such a script, named aqeelos-gate-<job id>.sh. It asks this app (route /run-gate/<agent>/<job>/<sig>), and the
// answer is skip or go:
//  a) the AI service asked everyone to wait. The engine's proxy writes "holding outbound sends until <time>" into the
//     agent's log and into the job's last failure; the engine itself parks a job in quota_hold_until. Until then
//     every run would fail anyway, so none starts.
//  b) a posting schedule (marked in DATA/run-gates.json rules, or one that already runs the posting gate) while the
//     agent's posting limits (posting-limits.mjs: gap, an hour, a day, pause file) say it cannot post now.
//  c) a check of the job's own: if <home>/scripts/aqeelos-check-<job id>.sh exists, the gate script runs it (as the
//     agent's own user) and skips when its last line is {"anythingToDo": false}. Nobody has written one yet: no check
//     is invented here, because none can be grounded in data aqeelOS can see (the DM and reply lists live in the
//     agent's own browser). A check that fails or says nothing never stops a run.
//  b2) every schedule that posts, whatever it is called (12 Nov 2026, audit H1): the gate used to look at the posting limits only for a schedule whose
//     script was the posting gate, so three of Continue Threads' four posting schedules ran unlimited. Now the kinds a schedule posts (comment, dm,
//     thread, reply: jobKinds() in posting-limits.mjs, from its name or the owner's list) are asked: it starts while ANY of its kinds has room, and the
//     answer it hands the agent lists each kind's numbers. The scripts that post enforce the same limits one action at a time (posting-guard.py).
//  d) look before the queue (13 Dec 2026; Continue Threads, one run at a time: its DM check waited up to 20 min for room in the engine
//     (run-queue.mjs) before it looked, mostly to find no message, and held up the agent's comments and posts meanwhile). A check that
//     says LOOK_TWICE in its file runs first; only when it finds something does the run wait for room, and then it looks again, because
//     what it saw may be 20 min old. Only a check that changes nothing by looking may say so: one that marks what it printed as seen
//     (--new-since) would lose it when the engine stays full and the run does not start. Every other check runs after the wait, as before.
// A schedule that already has a script of its own (the posting gate) keeps it: our script runs first and then runs
// that one, so its output reaches the AI as before. Schedules whose script is the whole job (no_agent) and Python
// scripts (which need the job's own interpreter) are left alone. If aqeelOS does not answer, the run goes ahead.
//
// Applied the way billion-context.mjs applies its plugin: install() on a 10-minute interval, nothing changes when
// nothing has to, jobs.json is copied to jobs.json.bak-<date>-gates before the first change of a day, the file
// <HERMES_HOME>/.aqeelos-run-gates-off takes everything back out. How many runs each gate skipped is kept in
// DATA/run-gates.json for a Health view, as {"jobs": {"<agent>/<job id>": {skips, runs, by}}}: skips = runs that never
// reached the AI, runs = runs that did (what app/efficiency-view.mjs reads).
//
// The 30-minute rule (12 Nov 2026, owner-approved; both servers were CPU-bound with schedules waking a model every 5-10
// minutes for nothing): a schedule that starts the AI more often than every 30 minutes must have a no-model check that says
// whether there is anything to do: its own aqeelos-check-<job>.sh, or an event rule (event-runs.mjs). Without either, the gate
// lets it start at most once per 30 minutes and skips the other firings (counted as "nothing-to-do skip (no check)", with
// hourly buckets for the Efficiency view). The person's schedule is never rewritten for this. ONE Health item per agent lists
// them: "Add a check" where a standard check fits (suggestCheck reads the prompt's words: --dms, --comments, --posting) and
// "Keep every N min", which is stored and never asked again. install.json "cadenceRule": false turns the rule off.
// A manual "Run now", an event-started run and a resume after a restart are never limited: the app calls noteManual() just before the
// engine's trigger and the gate consumes that note (only the schedule's own clock firings are limited).
//
// The pace (9 Dec 2026; Elkiya, 48 h audit: the engine froze 40 times under background load while some AI schedules ended
// "[SILENT]" run after run): a schedule that fires more often than every 6 hours and whose last 3 or more AI runs found nothing
// ("[SILENT]", read from the engine's own cron/output/<job>/ files; gate skips do not count) starts less often: twice its cadence
// after 3 quiet runs, doubling with each further one, at most every 6 hours. The first run that finds something sets it back.
// Not paced: Run now and event starts (noteManual), schedules the person kept, and schedules that answer people (their words name
// DMs, comments or replies: those get a check instead, so a customer never waits hours).
// Rate: a job that sends N messages an hour gains nothing from running more often than once an hour. aqeelOS does not
// change a schedule silently: it records a proposal (proposals in DATA/run-gates.json, shown by view()). A proposal
// the owner approved is applied once; a later hand change of that schedule is left alone.
import {readStore,writeStore,atomicWrite} from './store.mjs';
import {readFile,writeFile,mkdir,rename,stat,readdir,copyFile,chmod,open} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {decide as postDecide,clean as postClean,ruleFor,entriesOf,hasSubjects,jobKinds,jobDecision,KIND_NAME,defaultKind} from './posting-limits.mjs';
import {cadenceMin} from './rule-conflicts.mjs';

export const GATE_PREFIX='aqeelos-gate-',CHECK_PREFIX='aqeelos-check-',POSTING_GATE='aqeelos-posting-gate.sh';
const MARK='# aqeelos-run-gate original=';
const MAX_HOLD_MS=6*3600e3;     // a hold further away than this is not believed (a clock gone wrong must not stop a schedule for days)
const LOG_TAIL=512*1024;
const SKIP_EXT=/\.(sh|bash)$/i;
// the owner's approvals (11 Nov 2026): Continue Threads' outbound DM runner sends at most 3 an hour, so it runs hourly
export const APPROVED=[{agent:'continue-threads',name:/outbound DM/i,expr:'7 * * * *',by:'owner',at:'2026-11-11',
 why:'it may send 3 DMs an hour, so running every 15 minutes only repeats the same setup'}];
const SPREAD_MINUTE=7;          // away from :00, :05, :10 ... where the other runners of that agent start
export const MIN_CADENCE=30,SLOT_MS=28*60e3;   // 28, not 30: a 10-minute schedule's third firing after a start lands at 29:58
const HOUR=3600e3,KEEP_HOURS=8*24;
const PACE_AFTER=3;export const PACE_MAX_MIN=360;
const RUN_CHECK=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','scripts','run-check.mjs');

const jobsOf=d=>Array.isArray(d)?d:d?.jobs||[];
// what one engine output file says about its run: g = the gate skipped it, x = a script-only run, s = the AI found nothing
// ("[SILENT]" as the whole response), w = the AI answered with something, f = it failed. Reads the file's tail only.
export function runKind(tail){const t=String(tail||'');if(/wakeAgent=false/.test(t))return 'g';if(/\*\*Mode:\*\* no_agent/.test(t))return 'x';
 if(/## Response\s*\n\s*\[SILENT\]\s*$/.test(t))return 's';if(/\*\*Status:\*\*\s*(?:failed|error|blocked)|^\[CRON_FAILURE\]|\(FAILED\)/m.test(t))return 'f';return 'w'}
// the minutes a quiet schedule waits between starts: null when it is not paced
export function paceMin(cad,quiet){if(cad==null||cad>=PACE_MAX_MIN||quiet<PACE_AFTER)return null;return Math.min(cad*2**(quiet-PACE_AFTER+1),PACE_MAX_MIN)}
const isoOr=(s)=>{const t=Date.parse(s);return Number.isFinite(t)?t:null};

// the latest "holding outbound sends until <ISO time>" in some text (the engine's proxy writes it when the AI service
// answers 429). The latest TIME wins, not the last line: a retry may carry an earlier time.
export function holdIn(text){let best=null;for(const m of String(text||'').matchAll(/holding outbound sends until (\d{4}-\d\d-\d\dT[\d:.]+Z)/g)){const t=isoOr(m[1]);if(t!=null&&(best==null||t>best))best=t}return best}

// until when is this job held back by the AI service: the engine's own park marker, the proxy's hold on the job's last
// failure, and the proxy's hold in the agent's log (a run that never got as far as being recorded)
export function backoffUntil({job,logText='',now=Date.now()}){const c=[];
 const q=isoOr(job?.quota_hold_until);if(q!=null)c.push({t:q,src:'the engine parked this schedule because the AI service stays closed'});
 const f=holdIn((job?.last_failure?.detail||'')+' '+(job?.last_error||''));if(f!=null)c.push({t:f,src:'the AI service asked for a pause'});
 const l=holdIn(logText);if(l!=null)c.push({t:l,src:'the AI service asked for a pause'});
 const live=c.filter(x=>x.t>now&&x.t-now<=MAX_HOLD_MS).sort((a,b)=>b.t-a.t)[0];return live||null}

// how often a schedule fires per hour; null when it cannot be told from the schedule alone
export function runsPerHour(s){if(!s)return null;
 if(s.kind==='interval'&&s.minutes>0)return 60/s.minutes;
 if(s.kind!=='cron'||typeof s.expr!=='string')return null;const f=s.expr.trim().split(/\s+/);if(f.length!==5||f.slice(1).some(x=>x!=='*'))return null;
 const set=new Set();for(const part of f[0].split(',')){const m=/^(?:(\*)|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);if(!m)return null;
  const step=m[4]?+m[4]:1,lo=m[1]?0:+m[2],hi=m[1]?59:m[3]!=null?+m[3]:m[4]?59:+m[2];if(!(step>0)||lo>hi||hi>59)return null;for(let v=lo;v<=hi;v+=step)set.add(v)}
 return set.size}

// "3 DMs/h" in a job's name is how the owner wrote its limit: that is the only record of it
export function sendLimit(job){const m=/(\d+)\s*(DMs?|messages?|comments?|posts?)\s*\/\s*h/i.exec(job?.name||'');return m?{perHour:+m[1],what:m[2].toLowerCase()}:null}
// a job that only sends direct messages out (not one that answers, or comments)
export const isOutboundDm=job=>/\bDMs?\b/i.test(job?.name||'')&&/outbound/i.test(job?.name||'')&&!/comment|answer|repl/i.test(job?.name||'')&&!!sendLimit(job);

export function proposalFor(job){if(!isOutboundDm(job))return null;const n=runsPerHour(job.schedule);if(n==null||n<=1)return null;const lim=sendLimit(job);
 const was=job.schedule.display||job.schedule.expr||('every '+job.schedule.minutes+' min');
 return {to:SPREAD_MINUTE+' * * * *',toText:'hourly (at minute '+SPREAD_MINUTE+')',from:was,
  why:'It sends at most '+lim.perHour+' an hour and now starts '+Math.round(n)+' times an hour. Once an hour is enough.'}}

// next run for "minute M of every hour", in the zone the job's next_run_at is written in
export function nextHourly(minute,after,offsetMin){const L=after+offsetMin*60e3;let t=Math.floor(L/3600e3)*3600e3+minute*60e3;if(t<=L)t+=3600e3;
 const u=t-offsetMin*60e3,o=Math.abs(offsetMin),p=n=>String(n).padStart(2,'0');
 return new Date(t).toISOString().slice(0,19)+'.000000'+(offsetMin<0?'-':'+')+p(Math.floor(o/60))+':'+p(o%60)+(u?'':'')}
const offsetOf=s=>{const m=/([+-])(\d\d):(\d\d)$/.exec(String(s||''));return m?(m[1]==='-'?-1:1)*(+m[2]*60+ +m[3]):0};

// minutes between two starts of a schedule. rule-conflicts' cadenceMin only reads a cron whose other fields are "*"; "*/10 9-17 * * 1-5"
// fires every 10 minutes while it is active, so the hour, day and weekday fields are widened for this question
export function cadenceOf(s){const c=cadenceMin(s);if(c!=null)return c;
 if(s?.kind==='cron'&&typeof s.expr==='string'){const f=s.expr.trim().split(/\s+/);if(f.length===5)return cadenceMin({kind:'cron',expr:f[0]+' * * * *'})}
 return null}

// which standard no-model check (run-checks.mjs flags for scripts/run-check.mjs) fits a schedule, from its prompt's own words.
// null when none does (a sales recap, a report): such a schedule can only be kept as it is or slowed down.
export function suggestCheck(text){const t=String(text||'');
 // a schedule whose job is to SEND (post comments, max 5/h, 3 DMs/h) has the posting limits as its check: its "comments" are not ones to answer
 if(/\bposting limits?\b|\bpost(?:s|ing)?\s+(?:new\s+)?(?:comments?|threads?|posts?)\b|\bmax\s*\d+\s*\/\s*h\b|\b\d+\s*(?:comments?|posts?|threads?|DMs?)\s*(?:\/|per|a|an)\s*(?:h\b|hour|day)/i.test(t))return {checks:'--posting',what:'the posting limits'};
 const dm=/\b(DMs?|direct messages?|inbox|unread (?:chats?|messages?|DMs?))\b/i.test(t),cm=/\bcomments?\b|\breplies\b/i.test(t);
 if(dm||cm)return {checks:[dm?'--dms':'',cm?'--comments':''].filter(Boolean).join(' '),what:[dm?'unread DMs':'',cm?'unanswered comments':''].filter(Boolean).join(' and ')};
 return null}

// the check script: the same file scripts/events-wire.mjs writes (the gate runs it first; its last line says whether there is anything to do)
export const checkBody=({runCheck=RUN_CHECK,agent,home,data,checks,job})=>['#!/bin/bash','# Written by aqeelOS (run gates, "Add a check"). The run gate runs this before the AI; the last line says whether there is anything to do.',
 'exec node '+JSON.stringify(runCheck)+' --agent '+agent+' --home '+JSON.stringify(home)+' --data '+JSON.stringify(data)+(job?' --job '+job:'')+' '+checks,''].join('\n');

// skipped starts by hour bucket (row.hours {<hours since 1970>: n}) -> {h24,d7}
export function savedStarts(gates,now=Date.now()){const h=Math.floor(now/HOUR),out={h24:0,d7:0,jobs:[]};
 for(const [k,v] of Object.entries(gates?.jobs||{})){let a=0,b=0;for(const [hh,n] of Object.entries(v.hours||{})){const age=h-(+hh);if(age<0||!(n>0))continue;if(age<24)a+=n;if(age<7*24)b+=n}
  if(b){const i=k.indexOf('/');out.jobs.push({agent:k.slice(0,i),job:k.slice(i+1),name:v.name||'',h24:a,d7:b})}out.h24+=a;out.d7+=b}
 out.jobs.sort((x,y)=>y.d7-x.d7);return out}

// the line a check's file carries when running it twice does no harm: the gate then looks before it waits for the engine (d above)
export const LOOK_TWICE='# aqeelos: safe to run twice';
export const looksTwice=text=>String(text||'').split(/\r?\n/).some(l=>l.trim()===LOOK_TWICE);

export function gateBody({port,agent,jobId,sig,original,posting=false,look=false}){const U='http://127.0.0.1:'+port+'/run-gate/'+agent+'/'+jobId+'/'+sig;
 const stop=['last=$(printf \'%s\\n\' "$out" | awk \'NF\' | tail -n 1)',
  'if printf \'%s\' "$last" | grep -q \'"wakeAgent": *false\'; then printf \'%s\\n\' "$out"; exit 0; fi'];
 const runCheck=['  cout=$(timeout '+(look?120:30)+' bash "$C" 2>/dev/null); crc=$?',
  '  clast=$(printf \'%s\\n\' "$cout" | awk \'NF\' | tail -n 1)',
  '  if [ "$crc" = 0 ] && printf \'%s\' "$clast" | grep -q \'"anythingToDo": *false\'; then',
  '    curl -sf -m 15 "$U?nothing=1" 2>/dev/null || printf \'aqeelOS run check: nothing to do this time.\\n{"wakeAgent": false}\\n\'',
  '    exit 0',
  '  fi'];
 return ['#!/bin/bash',
  '# Written by aqeelOS (run gates). Asks aqeelOS whether this run can do anything; if not, the AI does not start',
  '# and costs nothing. If aqeelOS does not answer, the run goes ahead.',
  original?MARK+original:'# aqeelos-run-gate original=',
  'U="'+U+'"','D="$(cd "$(dirname "$0")" && pwd)"',
  ...(look?['# This check may run twice: it looks first, and the run waits for room in the engine only when there is something to do.',
   'out=$(curl -sf -m 15 "$U?look=1" 2>/dev/null) || out=""',...stop,
   'C="$D/'+CHECK_PREFIX+jobId+'.sh"','if [ -f "$C" ]; then',...runCheck,'fi']:[]),
  'out=$(curl -sf -m 1500 "$U" 2>/dev/null) || out=""',   // up to 20 min in the engine's queue (run-queue.mjs), then it runs anyway
  ...stop,
  'C="$D/'+CHECK_PREFIX+jobId+'.sh"; cpass=""',
  'if [ -f "$C" ]; then',
  ...runCheck,
  // what a check of the agent's own printed (design-guard.mjs ownCheckScript) is handed to the run, so the prompt need not run it again
  '  cpass=$(printf \'%s\\n\' "$cout" | awk \'NF\' | sed \'$d\' | head -c 20000)',
  'fi',
  'if [ -n "$cpass" ]; then printf "What the check of this schedule printed just now (it has run; do not run it again):\\n%s\\n" "$cpass"; fi',
  // 9 Dec 2026 (Continue Threads, "Allowed to post for 120 runs, nothing posted"): the answering flow's own script said {"wakeAgent": false} at
  // nearly every 10-minute firing, so no AI started, but aqeelOS had already logged the run as allowed to post and never heard otherwise.
  // A script of the person's now reports that "no run" back (?nothing=1, as an own check does). The posting gate is aqeelOS's own and logs its own answer.
  ...(original&&!posting?(original===POSTING_GATE?['exec bash "$D/'+original+'"']:['o=$(bash "$D/'+original+'"); rc=$?','[ -n "$o" ] && printf \'%s\\n\' "$o"',
    'if [ "$rc" = 0 ] && printf \'%s\\n\' "$o" | awk \'NF\' | tail -n 1 | grep -q \'"wakeAgent": *false\'; then curl -sf -m 15 "$U?nothing=1" >/dev/null 2>&1; fi','exit $rc'])
   :['[ -n "$out" ] || out=$(printf \'aqeelOS run check: clear to run.\\n{"wakeAgent": true}\')','printf \'%s\\n\' "$out"']),''].join('\n')}

// limits: the posting limits (posting-limits.mjs); limitsText and noRun can be given on their own instead (tests)
export function createRunGates({rq:queue=null,limits:pl=null,limitsText=pl&&((a,kinds,job)=>pl.gate(a,{kinds,job})),noRun=pl?(a,job)=>pl.noRun(a,job):async()=>{},strict=async()=>({}),HERMES_HOME,DATA,WORK,PORT,sig,live=true,lock=async(f,fn)=>fn(),skipAgent=async()=>false,names=a=>a,rule:ruleFn=()=>true,runCheck=RUN_CHECK,now=()=>Date.now(),log=m=>console.log(m),dayOf=t=>new Date(t).toISOString().slice(0,10).replace(/-/g,'')}){
 const FILE=path.join(DATA,'run-gates.json'),OFF=path.join(HERMES_HOME,'.aqeelos-run-gates-off');
 const home=a=>a==='default'?HERMES_HOME:path.join(HERMES_HOME,'profiles',a);
 let db=null;
 const load=async()=>{if(!db){db=await readStore(FILE);db.jobs||={};db.proposals||={};db.rules||={}}return db};
 const save=async()=>{await mkdir(DATA,{recursive:true});await writeStore(FILE,JSON.stringify(db,null,1))};
 async function homes(){const out=['default'];for(const d of await readdir(path.join(HERMES_HOME,'profiles'),{withFileTypes:true}).catch(()=>[]))
  if(d.isDirectory()&&!d.name.startsWith('.')&&/^[a-z0-9][a-z0-9_-]{0,80}$/.test(d.name))out.push(d.name);return out}
 const readJobs=async a=>{try{return JSON.parse(await readFile(path.join(home(a),'cron','jobs.json'),'utf8'))}catch{return null}};
 const originalOf=async(a,script)=>{if(!script||!script.startsWith(GATE_PREFIX))return script||'';
  const t=await readFile(path.join(home(a),'scripts',script),'utf8').catch(()=>'');const m=/^# aqeelos-run-gate original=(.*)$/m.exec(t);return m?m[1].trim():''};
 const key=(a,id)=>a+'/'+id;
 const tail=async f=>{try{const h=await open(f,'r');try{const {size}=await h.stat();const n=Math.min(size,LOG_TAIL),b=Buffer.alloc(n);await h.read(b,0,n,size-n);return b.toString('utf8')}finally{await h.close()}}catch{return ''}};
 const jobRow=(a,j)=>(db.jobs[key(a,j.id)]||={name:'',runs:0,skips:0,by:{},since:now()});
 const reasonShort={pace:'quiet runs, slowed down',backoff:'the AI service asked for a pause',limits:'posting limits',nothing:'nothing to do',cadence:'nothing-to-do skip (no check)',engine:'engine full, customers first'};

 // the 30-minute rule: the schedule's cadence when it applies to this job (starts the AI more often than every 30 minutes, has no
 // check script, no event rule, was not kept by the person, the rule is on), else null
 const rule=async()=>{try{return (await Promise.resolve(ruleFn()))!==false}catch{return true}};
 const exists=f=>stat(f).then(()=>true,()=>false);
 // A start somebody asked for (the UI's Run now, an event run, a resume after a restart) is never limited by the 30-minute rule: only the
 // schedule's own clock firings are. The app notes "manual start for <agent>/<job>" for 2 minutes right before it calls the engine's
 // trigger; the gate's next check for that job consumes the note. In memory: the gate and the app are one process.
 const manual=new Map();
 const noteManual=(a,id,ttl=120e3)=>{manual.set(key(a,id),now()+ttl);for(const [k,t] of manual)if(t<=now())manual.delete(k)};
 const takeManual=(a,id)=>{const k=key(a,id),t=manual.get(k);if(t==null)return false;manual.delete(k);return t>now()};
 let evCache={at:0,v:{}};
 const eventRules=async()=>{if(now()-evCache.at>60e3){let v={};try{v=JSON.parse(await readFile(path.join(DATA,'event-runs.json'),'utf8')).rules||{}}catch{}evCache={at:now(),v}}return evCache.v};
 const hasEvent=async(a,id)=>((await eventRules())[a]||[]).some(r=>r&&r.job===id);
 const hasCheck=(a,id)=>exists(path.join(home(a),'scripts',CHECK_PREFIX+id+'.sh'));
 // the AI runs in a row, newest first, that found nothing (gate skips and script runs are passed over); at most the newest 12 files read
 async function quietRuns(a,id){const dir=path.join(home(a),'cron','output',id);let fs=[];try{fs=(await readdir(dir)).filter(f=>f.endsWith('.md')).sort().reverse()}catch{return 0}
  let n=0;for(const f of fs.slice(0,12)){const h=await open(path.join(dir,f),'r').catch(()=>null);if(!h)break;let t='';try{const {size}=await h.stat(),m=Math.min(size,4096),b=Buffer.alloc(m);await h.read(b,0,m,size-m);t=b.toString('utf8')}finally{await h.close()}
   const k=runKind(t);if(k==='g'||k==='x')continue;if(k!=='s')break;n++}return n}
 async function paced(a,job,rules){if(!job||job.no_agent||rules.keep)return null;const s=suggestCheck((job.name||'')+' '+(job.prompt||''));if(s&&s.checks!=='--posting')return null;
  const cad=cadenceOf(job.schedule);if(cad==null||cad>=PACE_MAX_MIN)return null;const q=await quietRuns(a,job.id),m=paceMin(cad,q);return m==null?null:{quiet:q,min:m}}
 async function unchecked(a,job){if(!job||job.no_agent||job.enabled===false||job.state==='completed'||!await rule())return null;
  const c=cadenceOf(job.schedule);if(c==null||c>=MIN_CADENCE)return null;const r=db.rules[key(a,job.id)]||{};if(r.keep||r.off)return null;
  if(await hasCheck(a,job.id)||await hasEvent(a,job.id))return null;return c}

 // the gate's answer for one run of one job. Never throws: whatever goes wrong, the run goes ahead.
 // look: may this schedule look now whether there is anything to do? The same rules, but no waiting for room and not counted as a run:
 // when the look finds something, the gate script asks again without it.
 async function check(a,jobId,{nothing=false,look=false}={}){await load();const t=now();let row,job=null,manualAsked=false;
  try{job=jobsOf(await readJobs(a)).find(x=>x.id===jobId)||null}catch{}
  row=job?jobRow(a,job):(db.jobs[key(a,jobId)]||={name:'',runs:0,skips:0,by:{},since:t});if(job)row.name=job.name||row.name;
  const skip=async(why,text)=>{row.by[why]=(row.by[why]||0)+1;row.skips++;row.lastSkipAt=t;row.lastSkipWhy=why;row.lastSkipText=text;
   if(why==='cadence'){const h=Math.floor(t/HOUR),b=row.hours||={};b[h]=(b[h]||0)+1;for(const k of Object.keys(b))if(h-k>KEEP_HOURS)delete b[k]}await save().catch(()=>{});
   return text+'\n{"wakeAgent": false}'};
  // 9 Dec 2026: "nothing" arrives after this firing was let through (row.open): it was no run, so it is taken off the runs and, when the posting
  // limits were asked for it (2), off their gate log, whose allowed runs are what the silent-posting check counts (posting-limits noRun)
  let limits='',lk=null;const open=row.open;if(!nothing)delete row.open;try{
   if(nothing){takeManual(a,jobId);delete row.open;if(open){row.runs=Math.max(0,(row.runs||0)-1);if(open===2)await noRun(a,jobId).catch(()=>{})}return await skip('nothing','aqeelOS run check: this schedule\'s own check found nothing to do, so no run started.')}
   const hold=job?backoffUntil({job,logText:await tail(path.join(home(a),'logs','agent.log')),now:t}):null;
   if(hold){const mins=Math.max(1,Math.ceil((hold.t-t)/60e3));
    return await skip('backoff','aqeelOS run check: no run started, '+hold.src+'. It is over in about '+mins+' min; the schedule tries again at its next time.')}
   const orig=job?await originalOf(a,job.script):'';
   const rules=db.rules[key(a,jobId)]||{};
   const pk=await postKinds(a,job,orig,rules);
   if(pk){const pd=await postingDecision(a,t,pk);
    if(pd&&!pd.allow)return await skip('limits','aqeelOS run check: no run started, the posting limits do not allow a post now. '+pd.reason);
    if(pd)lk=pk}
   // the 30-minute rule: no check of its own and no event rule, so at most one start per 30 minutes
   const asked=manualAsked=takeManual(a,jobId);if(asked&&look)noteManual(a,jobId,5*60e3);   // still a Run now when it asks again after the look
   const cad=asked?null:await unchecked(a,job);
   const pc=asked?null:await paced(a,job,rules);
   if(pc&&row.lastRunAt&&t-row.lastRunAt<pc.min*60e3-2*60e3)return await skip('pace','aqeelOS run check: no run started. The last '+pc.quiet+' runs of this schedule found nothing to do, so it now starts at most once every '+(pc.min>=60?Math.round(pc.min/6)/10+' h':pc.min+' min')+' until a run finds something. Run now and event starts always run.');
   if(cad!=null&&row.lastRunAt&&t-row.lastRunAt<SLOT_MS)return await skip('cadence','aqeelOS run check: no run started. This schedule starts every '+cad+' min and has no check that says whether there is anything to do, so it starts at most once every '+MIN_CADENCE+' minutes ('+Math.round((t-row.lastRunAt)/60e3)+' min since the last start).')
  }catch(e){log('run gate '+a+'/'+jobId+': '+e.message)}
  if(look)return 'aqeelOS run check: look first.\n{"wakeAgent": true}';
  // the engine's room (run-queue.mjs): a schedule waits while the engine carries too many runs; Run now does not wait
  let waitNote='',w=null;if(queue&&!manualAsked){try{w=await queue.slot('schedule',{label:a+' "'+(row.name||jobId)+'"'});if(w.waitedMs>=60e3)waitNote='aqeelOS run check: waited '+Math.round(w.waitedMs/60e3)+' min for the engine to have room'+(w.forced?' (started anyway)':'')+'.\n'}catch{}}
  if(w?.skipped)return await skip('engine','aqeelOS run check: no run started. The engine stayed full (or customers were waiting for it) for '+Math.round(w.waitedMs/60e3)+' min; the schedule runs at its next time.');
  // asked last (9 Dec 2026), so the posting limits log "allowed" only for a firing no rule above skipped
  if(lk&&limitsText)limits=await limitsText(a,lk,jobId).catch(()=>'');
  row.runs++;row.lastRunAt=now();row.open=limits?2:1;await save().catch(()=>{});
  return waitNote+(limits?limits.replace(/\n?\{"wakeAgent": (?:true|false)\}\s*$/,'')+'\n':'aqeelOS run check: clear to run.\n')+'{"wakeAgent": true}'}

 // the kinds a schedule posts: [] = the agent's one rule (a schedule marked as posting, or run through the posting gate), null = it does not post.
 // Names are only read for an agent whose limits are set per kind; with the one old rule only a marked schedule is limited, as before.
 async function postKinds(a,job,orig,rules){let raw=null;try{raw=JSON.parse(await readFile(path.join(DATA,'posting-limits.json'),'utf8'))?.agents?.[a]}catch{}
  if(raw?.on&&job){let r;try{r=postClean(raw)}catch{r=null}if(r&&(hasSubjects(r)||(r.jobs||{})[job.id])){const ks=jobKinds(job,r);if(ks.length)return ks}}
  return rules.posting===true||orig===POSTING_GATE?[]:null}
 // does the posting gate of this schedule (the generic one of the whole agent) give way to the answer of the run gate, which names the kinds it posts
 async function postsKinds(a,j){let raw=null;try{raw=JSON.parse(await readFile(path.join(DATA,'posting-limits.json'),'utf8'))?.agents?.[a]}catch{}
  if(!raw?.on||!limitsText)return false;let r;try{r=postClean(raw)}catch{return false}return (hasSubjects(r)||!!(r.jobs||{})[j.id])&&jobKinds(j,r).length>0}
 async function postingDecision(a,t,kinds=[]){let d;try{d=JSON.parse(await readFile(path.join(DATA,'posting-limits.json'),'utf8'))}catch{return null}
  const raw=d?.agents?.[a];if(!raw?.on)return null;const r=postClean(raw);
  // a conflict nobody answered yet (rule-conflicts.mjs): the strictest side counts, never more than any side allows
  const st=await strict(a).catch(()=>({}));let entries=[];try{entries=JSON.parse(await readFile(path.join(DATA,'posting-log',a+'.json'),'utf8'))}catch{}
  const ks=kinds.length?kinds:hasSubjects(r)?Object.keys(r.subjects):[defaultKind(r)],list=[];
  for(const kind of ks){const rk=ruleFor(r,kind);
   if(!rk){list.push({kind,d:{allow:false,n:0,reason:'there is no Run rule for '+(KIND_NAME[kind]||kind)+'.'}});continue}
   if(kind==='comment'||!hasSubjects(r)){if(st.gapMin!=null)rk.gapMin=Math.max(rk.gapMin,st.gapMin);for(const k of ['perDay','perHour'])if(st[k]!=null)rk[k]=Math.min(rk[k],st[k])}
   const stopped=!!(rk.stopFile&&WORK&&await stat(path.join(WORK,a,rk.stopFile)).then(()=>true,()=>false));
   list.push({kind,d:postDecide(rk,entriesOf(r,entries,kind),{now:t,stopped})})}
  const j=jobDecision(list);return list.length===1?{...list[0].d}:{allow:j.allow,reason:j.reason}}

 // gate script for one job, written only when its text changed
 async function writeScript(a,id,body){const f=path.join(home(a),'scripts',GATE_PREFIX+id+'.sh');await mkdir(path.dirname(f),{recursive:true});
  if((await readFile(f,'utf8').catch(()=>null))!==body){await writeFile(f,body,{mode:0o700});await chmod(f,0o700);return true}return false}

 async function offAll(){const changed=[];for(const a of await homes()){const file=path.join(home(a),'cron','jobs.json');
  try{await lock(path.join(home(a),'cron','.jobs.lock'),async()=>{const d=await readJobs(a);if(!d)return;let did=false;
   for(const j of jobsOf(d)){if(typeof j.script==='string'&&j.script.startsWith(GATE_PREFIX)){const o=await originalOf(a,j.script);j.script=o||null;did=true}}
   if(did){await backup(a,file);await writeJson(file,d);changed.push(a)}})}catch(e){log('run gates: off for '+a+': '+e.message)}}
  if(changed.length)log('run gates: switched off for '+changed.join(', '));return changed}
 async function backup(a,file){const b=file+'.bak-'+dayOf(now())+'-gates';if(!await stat(b).then(()=>true,()=>false))await copyFile(file,b)}
 async function writeJson(file,d){const keep=await stat(file).then(s=>s.mode&0o777,()=>0o600);await atomicWrite(file,JSON.stringify(d,null,2)+'\n',{mode:keep})}

 // every home: a gate for each schedule that starts the AI, proposals for the rate, approved ones applied once.
 // Returns the agents whose jobs.json changed.
 async function install(){await load();if(await stat(OFF).then(()=>true,()=>false))return offAll();
  const changed=[];let dirty=false;
  for(const a of await homes()){if(await skipAgent(a).catch(()=>false))continue;const file=path.join(home(a),'cron','jobs.json');
   try{
    const peek=await readJobs(a);if(!peek)continue;
    // work out what has to change first; take the engine's lock and write only when something does
    const need=jobsOf(peek).some(j=>j&&j.id&&!j.no_agent&&j.enabled!==false&&j.state!=='completed');if(!need)continue;
    await lock(path.join(home(a),'cron','.jobs.lock'),async()=>{const d=await readJobs(a);if(!d)return;let did=false;
     for(const j of jobsOf(d)){if(!j||!j.id||j.no_agent||j.enabled===false||j.state==='completed')continue;
      if((db.rules[key(a,j.id)]||{}).off===true)continue;
      const row=jobRow(a,j);row.name=j.name||'';
      // the rate proposal; applied once when the owner approved it
      const pr=proposalFor(j),pk=key(a,j.id);
      if(pr&&!db.proposals[pk]){db.proposals[pk]={...pr,at:now(),status:'proposed',agent:a,job:j.id,name:j.name};dirty=true}
      const ap=db.proposals[pk];
      if(ap&&ap.status==='proposed'){const ok=APPROVED.find(x=>x.agent===a&&x.name.test(j.name||''));
       if(ok){const off=offsetOf(j.next_run_at);j.schedule={...j.schedule,kind:'cron',expr:ok.expr,display:ok.expr};delete j.schedule.minutes;j.schedule_display=ok.expr;
        if(j.state!=='paused')j.next_run_at=nextHourly(SPREAD_MINUTE,now(),off);
        Object.assign(ap,{status:'applied',appliedAt:now(),approvedBy:ok.by,approvedAt:ok.at,approvedWhy:ok.why});dirty=true;did=true;log('run gates: '+a+' "'+j.name+'" now '+ok.expr+' (was '+ap.from+', approved by the owner)')}}
      // the gate script
      const cur=typeof j.script==='string'?j.script.trim():'';
      if(cur&&!cur.startsWith(GATE_PREFIX)&&!SKIP_EXT.test(cur)){row.unchained=cur;continue}   // a Python script keeps its own interpreter: left alone
      const original=cur.startsWith(GATE_PREFIX)?await originalOf(a,cur):cur;
      if(!live)continue;
      const body=gateBody({port:PORT,agent:a,jobId:j.id,sig:sig(a),original,posting:original===POSTING_GATE&&await postsKinds(a,j),
       look:looksTwice(await readFile(path.join(home(a),'scripts',CHECK_PREFIX+j.id+'.sh'),'utf8').catch(()=>''))});
      if(await writeScript(a,j.id,body))did=true;
      if(j.script!==GATE_PREFIX+j.id+'.sh'){j.script=GATE_PREFIX+j.id+'.sh';did=true}
      if(row.original!==(original||null)){row.original=original||null;dirty=true}}
     if(did){await backup(a,file);await writeJson(file,d);changed.push(a)}})}
   catch(e){log('run gates: '+a+': '+e.message)}}
  if(dirty||changed.length)await save().catch(()=>{});
  if(changed.length)log('run gates: set up for '+changed.join(', '));return changed}

 // for the Health view: per schedule, how many runs the gate stopped
 async function view(){await load();const rows=Object.entries(db.jobs).map(([k,v])=>{const [agent,id]=[k.slice(0,k.indexOf('/')),k.slice(k.indexOf('/')+1)];const skipped=v.skips||0;
  return {agent,job:id,name:v.name,original:v.original||null,unchained:v.unchained||null,runs:v.runs||0,skipped,skippedBy:Object.fromEntries(Object.entries(v.by||{}).map(([w,n])=>[reasonShort[w]||w,n])),
   savedShare:skipped+(v.runs||0)?Math.round(skipped/(skipped+(v.runs||0))*100):0,lastSkipAt:v.lastSkipAt||null,lastSkip:v.lastSkipText||null,since:v.since}});
  return {on:!await stat(OFF).then(()=>true,()=>false),jobs:rows.sort((a,b)=>b.skipped-a.skipped),proposals:Object.values(db.proposals),cadenceRule:await rule(),saved:savedStarts(db,now())}}
 // The Health item (one per agent): its schedules that start the AI more often than every 30 minutes with nothing to check first
 async function pending(a){await load();const out=[];if(!await rule())return out;
  for(const j of jobsOf(await readJobs(a))){const c=await unchecked(a,j);if(c==null)continue;
   out.push({job:j.id,name:j.name||j.id,every:c,display:j.schedule?.display||j.schedule?.expr||('every '+j.schedule?.minutes+' min'),suggest:suggestCheck((j.name||'')+' '+(j.prompt||''))})}
  return out}
 async function needs(admin=true){if(!admin||!await rule())return [];const out=[];
  for(const a of await homes()){if(await skipAgent(a).catch(()=>false))continue;const jobs=await pending(a);if(!jobs.length)continue;const n=jobs.length;
   out.push({id:'cadence|'+a,kind:'cadence',agent:a,agentName:names(a),title:names(a)+': '+(n===1?'a schedule starts':n+' schedules start')+' the AI every few minutes with no check',
    text:(n===1?'It has':'They have')+' no check that says whether there is anything to do, so '+(n===1?'it starts':'they start')+' at most once every '+MIN_CADENCE+' minutes for now: '+jobs.map(j=>'“'+j.name+'” (every '+j.every+' min'+(j.suggest?', '+j.suggest.what+' can be checked':', no standard check fits')+')').join('; ')+'. Add a check, or keep the schedule as it is and accept the cost.',
    jobs,created:db.jobs[key(a,jobs[0].job)]?.since||now()})}
  return out}
 // "check": write the standard check the prompt's words suggest; "keep": accept the cost, stored, never asked again
 async function decide(a,jobId,choice){await load();const j=jobsOf(await readJobs(a)).find(x=>x.id===jobId);if(!j)throw Error('That schedule is gone.');const k=key(a,jobId),r=db.rules[k]||={};
  if(choice==='keep'){r.keep={at:now(),min:cadenceOf(j.schedule)};await save();return {ok:true,kept:true}}
  if(choice!=='check')throw Error('Unknown choice');const s=suggestCheck((j.name||'')+' '+(j.prompt||''));if(!s)throw Error('No standard check fits this schedule. Keep it as it is, or ask the agent for a check of its own.');
  if(!/^[\w-]{1,64}$/.test(jobId)||!/^[a-z0-9][a-z0-9_-]{0,80}$/.test(a))throw Error('Unknown schedule');
  const f=path.join(home(a),'scripts',CHECK_PREFIX+jobId+'.sh');await mkdir(path.dirname(f),{recursive:true});await writeFile(f,checkBody({runCheck,agent:a,home:home(a),data:DATA,job:jobId,checks:s.checks+(/--dms/.test(s.checks)?' --max-idle 60':'')}),{mode:0o700});await chmod(f,0o700);
  r.check={at:now(),checks:s.checks};await save();return {ok:true,checks:s.checks,what:s.what}}
 return {check,install,view,offAll,needs,pending,decide,noteManual,gateName:id=>GATE_PREFIX+id+'.sh'}}
