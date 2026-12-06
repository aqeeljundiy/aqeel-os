// The schedule review (app/schedule-review.mjs, 5 Dec 2026): what it finds with no AI, that it asks once a day per agent and only about what is
// new, that a "no" holds until the facts behind it change, and what a yes does. Plus the pieces it stands on: the gate's quiet streak and the
// skip after an early run (run-gates.mjs), watches and early (design-guard.mjs), a pause that says why (agent-versions.mjs), and the wiring.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {findings,earlyOnes,createScheduleReview,live,fmtDay,MONITOR,QUIET_DAYS,MIN_CHECKS,EARLY_LEAD} from '../app/schedule-review.mjs';
import {createRunGates} from '../app/run-gates.mjs';
import {PAUSE_RULE_LINES,TOOL_PROPS} from '../app/design-guard.mjs';
import {personNeed} from '../app/bottlenecks.mjs';
import {src} from './lib/source.mjs';

const T=Date.parse('2026-12-05T03:00:00Z'),D=864e5;
const job=(id,name,o={})=>({id,name,prompt:'Write one post about '+name+' for the account and post it with the browser.',enabled:true,state:'scheduled',deliver:'local',created_at:'2026-11-01T00:00:00Z',...o});
const off=o=>({enabled:false,state:'paused',paused_at:'2026-11-29T05:00:00Z',...o});
const kinds=l=>l.map(f=>f.kind+':'+f.job);

test('watching something that is off: explicit watches, and the folder fallback only where it is safe',()=>{
 // the 29 Nov case once the writers are paused: the watchdog in the same folder keeps going
 const jobs=[job('w1','[Threads] Writer 1',off()),job('w2','[Threads] Writer 2',off()),job('h','[Threads] Health check',{no_agent:true,script:'aq-script-1.sh'})];
 const f=findings({agent:'ct',jobs,now:T,fmt:fmtDay});assert.deepEqual(kinds(f),['watch:h']);
 assert.match(f[0].ask,/^“\[Threads\] Health check” keeps watching “\[Threads\] Writer 1” and “\[Threads\] Writer 2”, which are both paused since 29 Nov\. Pause it too\?$/);
 assert.deepEqual(f[0].options.map(o=>o.key),['pause','keep']);assert.equal(f[0].options[0].primary,true);
 // one writer still live: nothing to ask
 assert.deepEqual(findings({agent:'ct',jobs:[job('w1','[Threads] Writer 1',off()),job('w2','[Threads] Writer 2'),jobs[2]],now:T}),[]);
 // the fallback needs 2+ others in a real folder, and a monitor's name
 assert.deepEqual(findings({agent:'ct',jobs:[job('w1','[Threads] Writer 1',off()),jobs[2]],now:T}),[],'one other schedule is not enough');
 assert.deepEqual(findings({agent:'ct',jobs:[job('w1','[General] A',off()),job('w2','[General] B',off()),job('h','[General] Health check')],now:T}),[],'never General');
 assert.deepEqual(findings({agent:'ct',jobs:[job('w1','[Threads] Writer 1',off()),job('w2','[Threads] Writer 2',off()),job('r','[Threads] Daily recap')],now:T}),[],'not a monitor by name');
 // explicit watches win over the folder, by id or exact name
 const ex=findings({agent:'ct',jobs:[job('w1','Writer 1',off()),job('w2','Writer 2'),job('x','Pinger')],marks:{watches:{'ct/x':['w1','writer 2']}},now:T});assert.deepEqual(ex,[]);
 const ex2=findings({agent:'ct',jobs:[job('w1','Writer 1',off()),job('w2','Writer 2',off()),job('x','Pinger')],marks:{watches:{'ct/x':['w1','writer 2']}},now:T});assert.deepEqual(kinds(ex2),['watch:x']);
 assert.ok(MONITOR.test('Threads watchdog')&&!MONITOR.test('Writer'));assert.equal(live(job('a','a',off())),false)});

test('gone quiet: every check found nothing for days; the question says what it does when on',()=>{
 const jobs=[job('w','Writer 2')],meta={'ct|w':{summary:'Writes and posts two Threads posts a day.'}};
 const g=(o)=>({jobs:{'ct/w':{quietSince:T-4*D,quietN:41,...o}}});
 const f=findings({agent:'ct',jobs,gates:g(),meta,now:T});assert.deepEqual(kinds(f),['quiet:w']);
 assert.equal(f[0].ask,'“Writer 2” found nothing to do on all 41 checks since 1 Dec. Pause it? Switched back on, it does this: Writes and posts two Threads posts a day.');
 assert.deepEqual(findings({agent:'ct',jobs,gates:g({quietSince:T-(QUIET_DAYS-1)*D}),now:T}),[],'not long enough');
 assert.deepEqual(findings({agent:'ct',jobs,gates:g({quietN:MIN_CHECKS-1}),now:T}),[],'too few checks');
 assert.deepEqual(findings({agent:'ct',jobs,gates:g({lastRunAt:T-D}),now:T}),[],'it ran since');
 assert.deepEqual(findings({agent:'ct',jobs:[job('w','Writer 2',off())],gates:g(),now:T}),[],'a paused one is meant to be off: never asked');
 // the "no" holds for this streak only: a new streak is a new question
 assert.notEqual(f[0].sig,findings({agent:'ct',jobs,gates:g({quietSince:T-5*D}),now:T})[0].sig)});

test('conflicts: two live copies, a paused input, a reader that is paused',()=>{
 const p='Collect yesterday\'s orders from the shop and send the sales recap to the team.';
 const tw=findings({agent:'a',jobs:[job('o','Sales recap',{prompt:p}),job('n','Sales recap (2)',{prompt:p+'  ',created_at:'2026-11-20T00:00:00Z'})],now:T});
 assert.deepEqual(kinds(tw),['twin:n']);assert.match(tw[0].ask,/“Sales recap” and “Sales recap \(2\)” do the same job \(the same instructions\)\. Pause “Sales recap \(2\)”\?/);
 assert.deepEqual(findings({agent:'a',jobs:[job('o','A',{prompt:p}),job('n','B',{prompt:p,deliver:'telegram:1'})],now:T}),[],'different delivery is not the same job');
 assert.deepEqual(kinds(findings({agent:'a',jobs:[job('o','A',{no_agent:true,script:'aq-script-9.sh'}),job('n','B',{no_agent:true,script:'aq-script-9.sh',created_at:'2026-11-02T00:00:00Z'})],now:T})),['twin:n']);
 // input: context_from, or a chain after it; output: its only reader is paused and it sends nowhere else
 const st1=job('s1','Stage 1',off()),st2=job('s2','Stage 2',{context_from:'s1'});
 assert.deepEqual(kinds(findings({agent:'a',jobs:[st1,st2],now:T})),['input:s2']);
 assert.match(findings({agent:'a',jobs:[st1,st2],now:T})[0].ask,/“Stage 2” works on the result of “Stage 1”, which is paused since 29 Nov\. Pause it too\?/);
 assert.deepEqual(kinds(findings({agent:'a',jobs:[st1,job('s2','Stage 2')],chains:[{event:'schedule.finished',after:'s1',job:'s2'}],now:T})),['input:s2']);
 assert.match(findings({agent:'a',jobs:[job('s2','Stage 2',{context_from:'gone'})],now:T})[0].ask,/a schedule that no longer exists/);
 assert.deepEqual(kinds(findings({agent:'a',jobs:[job('s1','Stage 1'),job('s2','Stage 2',off({context_from:'s1'}))],now:T})),['output:s1']);
 assert.deepEqual(findings({agent:'a',jobs:[job('s1','Stage 1',{deliver:'telegram:1'}),job('s2','Stage 2',off({context_from:'s1'}))],now:T}),[],'it also delivers somewhere: keep');
 assert.deepEqual(findings({agent:'a',jobs:[st1,job('s2','Stage 2')],now:T}),[],'no link: nothing')});

test('ready early: only a schedule marked early, far enough ahead, whose check found work',()=>{
 const m=job('m','Month report',{next_run_at:new Date(T+2*D).toISOString(),last_run_at:new Date(T-30*D).toISOString()}),marks={early:{'a/m':{at:1}}};
 assert.deepEqual(earlyOnes('a',[m],marks,T).map(j=>j.id),['m']);assert.deepEqual(earlyOnes('a',[m],{},T),[],'not marked');
 assert.deepEqual(earlyOnes('a',[{...m,next_run_at:new Date(T+EARLY_LEAD-1).toISOString()}],marks,T),[],'due soon anyway');
 assert.deepEqual(earlyOnes('a',[{...m,last_run_at:new Date(T+2*D-3600e3).toISOString()}],marks,T),[],'runs hourly');
 const f=findings({agent:'a',jobs:[m],marks,ready:new Set(['m']),now:T});assert.deepEqual(kinds(f),['early:m']);
 assert.equal(f[0].ask,'“Month report” is set for 7 Dec, and its check already finds work to do. Run it now?');assert.deepEqual(f[0].options.map(o=>o.label),['Run it now','Wait for 7 Dec']);assert.equal(f[0].due,T+2*D)});

async function rig({now=T}={}){const DATA=await mkdtemp(path.join(tmpdir(),'sreview-'));let t=now,hour=10,date='2026-12-05';const sent=[],paused=[],ran=[];
 const jobs={ct:[job('w1','[Threads] Writer 1'),job('w2','[Threads] Writer 2'),job('h','[Threads] Health check')],other:[job('x','Fine')]};
 const R=createScheduleReview({DATA,homes:async()=>Object.keys(jobs),jobs:async a=>jobs[a],send:async m=>{sent.push(m)},names:a=>a==='ct'?'Continue Threads':a,now:()=>t,local:()=>({date,hour}),runCheck:async()=>true,
  pause:async(a,id,why,by)=>{paused.push([a,id,why,by]);Object.assign(jobs[a].find(j=>j.id===id),off())},runNow:async(a,id,due)=>{ran.push([a,id,due])},log:()=>{}});
 return {R,DATA,jobs,sent,paused,ran,set:o=>{if(o.t!=null)t=o.t;if(o.hour!=null)hour=o.hour;if(o.date)date=o.date}}}

test('once a day per agent, one grouped message, only about what is new; the item only shrinks later that day',async()=>{const r=await rig();
 // writers paused by the agent: the health check is the question
 Object.assign(r.jobs.ct[0],off());Object.assign(r.jobs.ct[1],off());
 r.set({hour:8});await r.R.tick();assert.equal(r.sent.length,0,'not before fromHour');
 r.set({hour:10});await r.R.tick();assert.equal(r.sent.length,1);
 assert.match(r.sent[0],/^Schedule review · Continue Threads: one schedule may no longer make sense\.\n1\. “\[Threads\] Health check” keeps watching .*Pause it too\?\nAnswer under Needs you/);
 const n=await r.R.needs(true);assert.equal(n.length,1);assert.equal(n[0].kind,'review');assert.equal(n[0].id,'review|ct');assert.equal(n[0].jobs[0].fid,'ct/h/watch');
 assert.deepEqual(await r.R.needs(false),[],'members are not asked');
 assert.ok(personNeed(n[0]),'Needs you shows it (forPopup drops a kind personNeed does not know)');
 await r.R.tick();assert.equal(r.sent.length,1,'the same day: no second message');
 // a writer back on the same day: the question leaves, and nothing new is sent
 Object.assign(r.jobs.ct[0],{enabled:true,state:'scheduled'});await r.R.tick();assert.deepEqual(await r.R.needs(true),[]);assert.equal(r.sent.length,1);
 Object.assign(r.jobs.ct[0],off());await r.R.tick();assert.deepEqual(await r.R.needs(true),[],'later that day the item only shrinks');
 r.set({date:'2026-12-06',t:T+D});await r.R.tick();assert.equal((await r.R.needs(true)).length,1,'asked again the next day');assert.equal(r.sent.length,2);
 r.set({date:'2026-12-07',t:T+2*D});await r.R.tick();assert.equal(r.sent.length,2,'still open, nothing new: no message')});

test('a "no" holds until the facts change; a yes pauses with the reason, or runs it now',async()=>{const r=await rig();
 Object.assign(r.jobs.ct[0],off());Object.assign(r.jobs.ct[1],off());await r.R.tick();
 await assert.rejects(r.R.decide('ct','ct/h/watch','run'),/Pick one of the buttons/);
 assert.match((await r.R.decide('ct','ct/h/watch','keep','Owner')).text,/Kept as it is/);assert.deepEqual(await r.R.needs(true),[]);
 r.set({date:'2026-12-06',t:T+D});await r.R.tick();assert.deepEqual(await r.R.needs(true),[],'not asked again');assert.equal(r.sent.length,1);
 // a writer is resumed and paused again: other facts, a new question
 Object.assign(r.jobs.ct[0],{enabled:true,state:'scheduled'});r.set({date:'2026-12-07',t:T+2*D});await r.R.tick();Object.assign(r.jobs.ct[0],off({paused_at:'2026-12-07T01:00:00Z'}));
 r.set({date:'2026-12-08',t:T+3*D});await r.R.tick();assert.equal((await r.R.needs(true)).length,1);
 const a=await r.R.decide('ct','ct/h/watch','pause','Owner');assert.match(a.text,/Paused “\[Threads\] Health check”/);
 assert.deepEqual(r.paused.map(p=>[p[0],p[1],p[3]]),[['ct','h','Owner']]);assert.match(r.paused[0][2],/^Paused by Owner from the schedule review: “\[Threads\] Health check” keeps watching/);
 await assert.rejects(r.R.decide('ct','ct/h/watch','pause'),/That question is gone/);
 const st=JSON.parse(await readFile(path.join(r.DATA,'schedule-review.json'),'utf8'));assert.equal(st.answers['ct/h/watch'].choice,'pause')});

test('ready early: the check runs once a day; Run it now starts it and hands the due time on',async()=>{const r=await rig();let checks=0;
 const m=job('m','Month report',{next_run_at:new Date(T+2*D).toISOString()});r.jobs.other.push(m);
 const DATA=r.DATA,R=createScheduleReview({DATA,homes:async()=>['other'],jobs:async()=>r.jobs.other,marks:async()=>({early:{'other/m':{at:1}}}),runCheck:async()=>{checks++;return true},now:()=>T,local:()=>({date:'2026-12-05',h:10}) /* the shape server.mjs localAt gives */,send:async m=>r.sent.push(m),runNow:async(...x)=>{if(down)throw Error('fetch failed');r.ran.push(x)},pause:async()=>{},log:()=>{}});let down=true;
 await R.tick();await R.tick();assert.equal(checks,1,'the check runs with the full review only');assert.equal((await R.needs(true))[0].jobs[0].kind,'early','kept open the rest of the day');
 await assert.rejects(R.decide('other','other/m/early','run'),/^Error: Could not start “Month report” \(fetch failed\)\. Nothing changed; the question stays\.$/);assert.equal((await R.needs(true))[0].jobs.length,1,'a failed start keeps the question');down=false;
 const a=await R.decide('other','other/m/early','run');assert.deepEqual(r.ran,[['other','m',T+2*D]]);assert.match(a.text,/skipped once/)});

test('the gate keeps the quiet streak, and skips the clock run an early run replaced, once',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'sreview-g-'));const H=path.join(root,'h'),DATA=path.join(root,'d');await mkdir(path.join(H,'profiles','a','cron'),{recursive:true});
 await writeFile(path.join(H,'profiles','a','cron','jobs.json'),JSON.stringify({jobs:[job('j','Month report',{schedule:{kind:'cron',expr:'0 9 3 * *'}})]}));let t=T;
 const G=createRunGates({HERMES_HOME:H,DATA,WORK:root,PORT:4400,sig:()=>'s',now:()=>t,log:()=>{}});
 await G.check('a','j',{nothing:true});t+=3600e3;await G.check('a','j',{nothing:true});
 let row=JSON.parse(await readFile(path.join(DATA,'run-gates.json'),'utf8')).jobs['a/j'];assert.equal(row.quietSince,T);assert.equal(row.quietN,2);
 t+=3600e3;assert.match(await G.check('a','j'),/"wakeAgent": true/);row=JSON.parse(await readFile(path.join(DATA,'run-gates.json'),'utf8')).jobs['a/j'];assert.equal(row.quietSince,undefined,'a real run ends the streak');
 const due=t+D;await G.ranEarly('a','j',due);
 G.noteManual('a','j');assert.match(await G.check('a','j'),/"wakeAgent": true/,'the early run itself goes');
 t=due+60e3;assert.match(await G.check('a','j'),/took this one's place[\s\S]*"wakeAgent": false/,'the clock run it replaced is skipped');
 t+=3600e3;assert.match(await G.check('a','j'),/"wakeAgent": true/,'only once')});

test('agents are told to pause with a reason, and schedules can say what they watch and that their check may run early',()=>{
 const rule=PAUSE_RULE_LINES.join('\n');assert.match(src('app/server.mjs'),/\.\.\.DESIGN_RULE_LINES,\.\.\.PAUSE_RULE_LINES,/);assert.match(rule,/pause its schedules with my_schedules pause and say why: a flag file of your own is not enough/);assert.match(rule,/watches/);
 assert.equal(TOOL_PROPS.watches.type,'array');assert.equal(TOOL_PROPS.early.type,'boolean');
 const v=src('app/agent-versions.mjs');assert.match(v,/act==='pause'&&why\.length<10\)return \{isError:true,text:'Not paused: say in why/);assert.match(v,/G\.notePause\(a,id,why/);
 assert.match(v,/const design=\['script','checks','check_script','on_event','watches','early'\]/);
 const g=src('app/design-guard.mjs');assert.match(g,/async function before\(a,args=\{\},cur=null,opt=\{\}\)\{const r=await before0\(a,args,cur,opt\)/);assert.match(g,/return \{before,marks,mark,notePause,noteResume,/)});

test('wiring: Needs you, the answer route (admins only), the daily task, and paused schedules are not failures',()=>{
 const s=src('app/server.mjs');assert.match(s,/items\.push\(\.\.\.await scheduleReview\.needs\(admin\)/);assert.match(s,/rec\.add\('schedule review',\{run:\(\)=>scheduleReview\.tick\(\)/);
 assert.match(s,/createSchedulesRoutes\(\{[^)]*review:scheduleReview\}\)/);assert.match(s,/pause:async\(a,id,why,by\)=>\{const r=await versions\.mySchedules\(a,\{action:'pause',id,why\},\{by\}\)/);
 assert.match(s,/runNow:async\(a,id,due\)=>\{await jobTrigger\(a,id\);await runGates\.ranEarly\(a,id,due\)\}/);
 assert.match(src('app/schedules-routes.mjs'),/p==='\/ui\/schedules\/review'&&req\.method==='POST'\)\{if\(!users\.isAdmin\(u\)\)return send\(res,403/);
 assert.match(src('app/bottlenecks.js'),/x\.kind==='review'\)return x\.jobs\.flatMap[\s\S]{0,200}'\/ui\/schedules\/review'/);
 assert.match(src('app/bottlenecks.mjs'),/if\(j\.enabled===false\|\|j\.state==='paused'\)continue;/)});
