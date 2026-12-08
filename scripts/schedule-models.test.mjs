// Routine schedules on a light model that follows their agent's provider (app/schedule-models.mjs, 9 Dec 2026: Donna's schedules on Opus
// 1M, every Claude account at 100% on 8 Dec and the fleet moved off Claude). Run: node --test scripts/schedule-models.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createScheduleModels,routeOf,wantFor,LIGHT} from '../app/schedule-models.mjs';

const CL='claude-subscription-directsdk-experimental',cfg=(p,m)=>'model:\n  default: '+m+'\n  provider: '+p+'\nkanban:\n  x: 1\n';
async function make(jobs,route){const root=await mkdtemp(path.join(tmpdir(),'smod-')),H=path.join(root,'h'),DATA=path.join(root,'d');await mkdir(path.join(H,'cron'),{recursive:true});await mkdir(DATA,{recursive:true});
 const jf=path.join(H,'cron','jobs.json');await writeFile(jf,JSON.stringify({jobs}));await writeFile(path.join(H,'config.yaml'),cfg(...route));
 const calls=[];const M=createScheduleModels({DATA,homeOf:a=>a==='default'?H:path.join(H,'profiles',a),listAgents:async()=>['default'],log:()=>{},
  update:async(a,id,u)=>{calls.push([id,u.model,u.provider]);const d=JSON.parse(await readFile(jf,'utf8'));for(const j of d.jobs)if(j.id===id){j.model=u.model||null;j.provider=u.provider||null}await writeFile(jf,JSON.stringify(d))}});
 return {M,calls,mark:async m=>writeFile(path.join(DATA,'schedule-models.json'),JSON.stringify({jobs:m})),route:async r=>writeFile(path.join(H,'config.yaml'),cfg(...r))}}
const job=(id,o={})=>({id,name:id,no_agent:false,model:null,provider:null,...o});

test('the agent\'s route is read from its config; Claude gets Sonnet, any other provider follows the agent',()=>{
 assert.deepEqual(routeOf(cfg(CL,'claude-opus-5-5[1m]')),{provider:CL,model:'claude-opus-5-5[1m]'});
 assert.deepEqual(wantFor({provider:CL,model:'claude-opus-5-5[1m]'}),{model:LIGHT[CL],provider:CL});
 assert.deepEqual(wantFor({provider:'openai-codex',model:'gpt-6-luna'}),{model:'',provider:''});
 assert.deepEqual(wantFor({provider:CL,model:'claude-sonnet-5-5'}),{model:'',provider:''},'already on the light model: no pin needed')});

test('a routine schedule follows its agent across a move off Claude and back; others and a person\'s pin are left alone',async()=>{
 const {M,calls,mark,route}=await make([job('brief'),job('close'),job('own',{model:'gpt-6.2-sol',provider:'openai-codex'})],[CL,'claude-opus-5-5[1m]']);
 await mark({'default/brief':'routine','default/own':'routine'});
 await M.tick();assert.deepEqual(calls,[['brief','claude-sonnet-5-5',CL]],'on Claude: Sonnet; "close" is not marked; "own" has a person\'s pin');
 await M.tick();assert.equal(calls.length,1,'nothing again');
 await route(['openai-codex','gpt-6-luna']);await M.tick();assert.deepEqual(calls.at(-1),['brief','',''],'moved off Claude: the pin goes, it follows the agent');
 await route([CL,'claude-opus-5-5[1m]']);await M.tick();assert.deepEqual(calls.at(-1),['brief','claude-sonnet-5-5',CL],'back on Claude: Sonnet again');
 assert.ok(!calls.some(c=>c[0]==='own'||c[0]==='close'))});
