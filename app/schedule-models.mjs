// Routine schedules on a light model (9 Dec 2026). Elkiya audit: Donna's schedules ran on Opus with the 1M window (147 cron runs in
// 48 h), and on 8 Dec at 16:27 UTC every Claude account reached 100%, so aqeelOS moved the whole fleet, customer support included, to
// another provider. The owner chose "Sonnet for routine". A plain model pin on a schedule would not follow those moves: pinned to
// Claude, it fails while the agent is moved off Claude. So the pin is kept in step with the agent: a schedule marked routine runs
// on the light model of its agent's current provider (Claude: Sonnet), and on the agent's own model when its provider has none listed.
// Marked in DATA/schedule-models.json {"jobs": {"<agent>/<job id>": "routine"}, "light": {"<provider>": "<model>"}}; what aqeelOS set is
// remembered there ("set"), so a pin a person put on a schedule is never overwritten. Runs when jobs or configs change and every 10 min.
import {readStore,writeStore} from './store.mjs';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';

export const LIGHT={'claude-subscription-directsdk-experimental':'claude-sonnet-5-5'};
// the agent's main provider and model from its config.yaml (the same reading as accounts.mjs agentRoute)
export function routeOf(yaml){const y=String(yaml||''),k=key=>((new RegExp('^model:[\\s\\S]*?\\n\\s+'+key+':\\s*(\\S+)','m').exec(y)||[])[1]||'').replace(/^["']|["']$/g,'');
 return {provider:k('provider'),model:k('default')}}
// what a routine schedule's pin should be now: {model,provider}, '' for both = follow the agent
export function wantFor(route,light=LIGHT){const m=light[route.provider];return m&&m!==route.model?{model:m,provider:route.provider}:{model:'',provider:''}}

export function createScheduleModels({DATA,HERMES_HOME,listAgents,update,log=m=>console.log(m)}){
 const FILE=path.join(DATA,'schedule-models.json'),home=a=>a==='default'?HERMES_HOME:path.join(HERMES_HOME,'profiles',a);
 let running=null;
 async function tick(){if(running)return running;running=(async()=>{const db=await readStore(FILE);db.jobs||={};db.set||={};const light={...LIGHT,...(db.light||{})},out=[];
  const marked=Object.entries(db.jobs).filter(([,v])=>v==='routine');if(!marked.length)return out;
  const agents=new Set(await listAgents().catch(()=>[]));const byAgent={};for(const [k] of marked){const a=k.split('/')[0];(byAgent[a]||=[]).push(k.slice(a.length+1))}
  for(const [a,ids] of Object.entries(byAgent)){if(!agents.has(a))continue;
   const route=routeOf(await readFile(path.join(home(a),'config.yaml'),'utf8').catch(()=>''));if(!route.provider)continue;
   let jobs=[];try{const d=JSON.parse(await readFile(path.join(home(a),'cron','jobs.json'),'utf8'));jobs=Array.isArray(d)?d:d.jobs||[]}catch{continue}
   const want=wantFor(route,light);
   for(const id of ids){const j=jobs.find(x=>x.id===id),k=a+'/'+id;if(!j||j.no_agent)continue;const cur={model:j.model||'',provider:j.provider||''},mine=db.set[k];
    if(cur.model===want.model&&cur.provider===want.provider)continue;
    // a pin aqeelOS did not set is the person's: left alone
    if(cur.model&&!(mine&&mine.model===cur.model&&mine.provider===cur.provider)){if(!db.set[k]?.told){log('schedule-models: '+k+' has a pin of its own ('+cur.model+'), left alone');db.set[k]={...(mine||{}),told:true}}continue}
    try{await update(a,id,{model:want.model,provider:want.provider});db.set[k]=want.model?{...want}:null;if(!want.model)delete db.set[k];out.push({agent:a,id,...want});
     log('schedule-models: '+k+(want.model?' runs on '+want.model:' follows its agent ('+route.model+')'))}catch(e){log('schedule-models: '+k+' not changed: '+e.message)}}}
  await mkdir(DATA,{recursive:true});await writeStore(FILE,JSON.stringify(db,null,1));return out})().finally(()=>{running=null});return running}
 return {tick}}
