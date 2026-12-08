// The pace of app/run-gates.mjs (9 Dec 2026, Elkiya: the engine froze 40 times in 48 h under background load while some AI schedules
// ended "[SILENT]" run after run): a schedule whose last AI runs found nothing starts less often until one finds something.
// Run: node --test scripts/run-gates-pace.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRunGates,runKind,paceMin,PACE_MAX_MIN} from '../app/run-gates.mjs';

const T=Date.parse('2026-12-09T10:00:00Z'),MIN=60e3;
const job=(id,o={})=>({id,name:'Finish admin to-do list',prompt:'Work through the admin to-do list',script:null,no_agent:false,enabled:true,state:'scheduled',schedule:{kind:'cron',expr:'0 * * * *',display:'0 * * * *'},...o});
const silent='# Cron Job: x\n\n## Prompt\n\nIf nothing, say [SILENT]\n\n## Response\n\n[SILENT]\n',gate='# Cron Job: x\n\nScript gate returned `wakeAgent=false` — agent skipped.\n',work='# Cron Job: x\n\n## Response\n\nDone: 2 items closed.\n';
async function make(jobs,files){const root=await mkdtemp(path.join(tmpdir(),'pace-'));const H=path.join(root,'hermes'),DATA=path.join(root,'data');let now=T;
 await mkdir(path.join(H,'cron'),{recursive:true});await writeFile(path.join(H,'cron','jobs.json'),JSON.stringify({jobs}));
 const out=path.join(H,'cron','output',jobs[0].id);await mkdir(out,{recursive:true});let i=0;const add=async t=>writeFile(path.join(out,'2026-12-09_0'+(i++)+'-00-00.md'),t);for(const f of files)await add(f);
 const G=createRunGates({HERMES_HOME:H,DATA,WORK:path.join(root,'w'),PORT:4400,sig:a=>'s-'+a,now:()=>now,log:()=>{}});return {G,add,at:m=>{now=T+m*MIN}}}
const go=t=>t.trim().split('\n').pop()==='{"wakeAgent": true}';

test('an output file tells a quiet run, real work, a gate skip and a script run apart',()=>{
 assert.equal(runKind(silent),'s');assert.equal(runKind(work),'w');assert.equal(runKind(gate),'g');assert.equal(runKind('**Mode:** no_agent (script)'),'x');
 assert.equal(runKind('## Prompt\n\nsay [SILENT] if nothing\n\n## Response\n\nFound 3 leads'),'w','the word in the prompt is not the answer');
 assert.equal(paceMin(60,2),null);assert.equal(paceMin(60,3),120);assert.equal(paceMin(60,4),240);assert.equal(paceMin(60,9),PACE_MAX_MIN);assert.equal(paceMin(PACE_MAX_MIN,9),null,'6-hourly and slower are never paced')});

test('after 3 quiet runs an hourly schedule starts every 2 hours; the first run that finds something sets it back',async()=>{
 const {G,add,at}=await make([job('j1')],[silent,gate,silent,gate,silent]);
 assert.ok(go(await G.check('default','j1')),'the first start goes');
 at(60);const t=await G.check('default','j1');assert.ok(!go(t));assert.match(t,/last 3 runs of this schedule found nothing to do.*once every 2 h/);
 at(120);assert.ok(go(await G.check('default','j1')),'2 hours later it starts');
 await add(work);at(180);assert.ok(go(await G.check('default','j1')),'it found something: back to every hour')});

test('not paced: Run now and event starts, schedules that answer people, schedules the person kept',async()=>{
 const {G,at}=await make([job('j1'),job('dm',{prompt:'Answer waiting DMs and replies'})],[silent,silent,silent]);
 assert.ok(go(await G.check('default','j1')));at(30);G.noteManual('default','j1');assert.ok(go(await G.check('default','j1')),'Run now');
 const {G:G2,at:at2}=await make([job('dm',{prompt:'Answer waiting DMs and replies'})],[silent,silent,silent,silent]);
 assert.ok(go(await G2.check('default','dm')));at2(60);assert.ok(go(await G2.check('default','dm')),'a customer never waits hours: it needs a check instead');
 const {G:G3,at:at3}=await make([job('k')],[silent,silent,silent]);await G3.check('default','k');await G3.decide('default','k','keep').catch(()=>{});
 at3(60);assert.ok(go(await G3.check('default','k')),'kept as it is')});
