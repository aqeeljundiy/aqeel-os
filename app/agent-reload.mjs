// One agent, not the whole engine (owner, 16 Nov 2026: "restarting the whole OS for one agent is stupid ... why not restart the specific
// agent?"). Every agent is served by one engine process, so aqeelOS restarted all of them, cutting every channel for minutes, for a plugin
// switched on for one agent or a channel changed on one. The engine has verbs for a single agent (scripts/engine-agent.py): reload its
// plugins (an enable through the CLI already does this), or unserve and serve it again (its runtime and channels rebuilt in seconds, the
// other agents untouched; proved on aq-livetest: 7.9 s, same engine process). The main agent IS the engine process: for it, and whenever
// the engine does not answer a verb, the old way stays (a full restart, or one queued for the maintenance window).
import {execFile} from 'node:child_process';
import path from 'node:path';
import {readFile,stat} from 'node:fs/promises';import {homedir} from 'node:os';

export const isMain=a=>!a||a==='default';
// the CLI's own words after `hermes plugins enable`: the running engine loaded it, no restart needed
export const enableReloaded=out=>/Gateway reloaded plugins/i.test(String(out||''));

// Paused (25 Dec 2026, the owner paused six agents nobody uses): an engine from v0.23.3 on can leave one agent out (its own marker,
// gateway.parked in the agent's folder): no channels, schedules or background work, nothing deleted, kept over restarts and updates.
// aqeelOS leaves a paused agent alone: a reload does nothing (the engine refuses the verb, and that refusal used to restart the whole
// engine), its new settings are read when a person starts it again. Only a person starts it: Start in the app, never a repair.
export const PARK_FILE='gateway.parked';
export function createAgentReload({python,root,engine,HERMES_HOME,homeOf,restartGateway,restartLater,log=m=>console.log(m),run=null,bin=path.join(homedir(),'.local','bin','hermes'),cli=null}){
 const paused=async a=>!isMain(a)&&!!await stat(path.join(homeOf(a),PARK_FILE)).catch(()=>null);
 // read each time: an engine update can bring it, a roll back can take it away
 const canPause=async()=>(await readFile(path.join(String(engine||''),'hermes_cli','profiles.py'),'utf8').catch(()=>'')).includes(PARK_FILE);
 const hermes=cli||(args=>new Promise(res=>execFile(bin,args,{timeout:90000,maxBuffer:1e6},(e,o,er)=>res({ok:!e,out:(String(o||'')+'\n'+String(er||'')).trim()}))));
 async function pause(a,why){if(isMain(a))throw new Error('The main agent runs the engine, so it cannot be stopped on its own.');
  if(await paused(a))return {paused:true};if(!await canPause())throw new Error('This version of the engine cannot stop one agent on its own.');
  // without a yes for it the engine refuses while the agent works on something: that work is finished first
  const r=await hermes(['-p',a,'gateway','stop']);if(!await paused(a))throw new Error(/refusing to|interrupt/i.test(r.out)?'It is working on something right now. Try again when it has finished.':'The engine did not stop it: '+(r.out.split('\n').pop()||'no answer').slice(0,160));
  log('agent paused: '+a+' ('+why+')');return {paused:true}}
 async function resume(a,why){if(!await paused(a))return {started:false};const r=await hermes(['-p',a,'gateway','start']);
  if(await paused(a))throw new Error('The engine did not start it: '+(r.out.split('\n').pop()||'no answer').slice(0,160));log('agent started again: '+a+' ('+why+')');return {started:true}}
 const call=run||(async args=>{const py=await python();if(!py)return {ok:false,error:'no engine python'};
  return new Promise(res=>execFile(py,[path.join(root,'scripts','engine-agent.py'),engine,...args],{timeout:90000,maxBuffer:1e6,env:{...process.env,HERMES_HOME}},(e,o)=>{
   try{res(JSON.parse(String(o||'').trim().split('\n').pop()))}catch{res({ok:false,error:(e?.message||'no answer').slice(0,200)})}}))});
 // a plugin switched on, updated or shared for these agents: each reloads its own; one that cannot waits for the maintenance window
 async function plugins(agents,why){const left=[],list=[];for(const a of new Set(agents))if(!await paused(a))list.push(a);for(const a of list){const r=await call(['reload-plugins',HERMES_HOME,homeOf(a)]).catch(()=>({ok:false}));
   if(r?.ok)log('agent reload: '+a+' reloaded its plugins ('+why+')');else left.push(a)}
  if(left.length)await restartLater?.(why+' (the engine could not reload '+left.join(', ')+' by itself)');return {reloaded:list.filter(a=>!left.includes(a)),left}}
 // one agent's channels or settings changed, or someone asked to restart it: that agent alone; the main agent (the engine itself) restarts all
 // a whole restart is started, not waited for (it waits for replies in progress, up to an hour): the caller answers at once
 async function agent(a,why,{full=false,start=false}={}){if(isMain(a)||full){Promise.resolve(restartGateway(why)).catch(()=>{});return {whole:true}}
  if(await paused(a)){if(start){await resume(a,why);return {whole:false,agent:a,started:true}}
   log('agent reload: '+a+' is paused, left alone ('+why+')');return {whole:false,agent:a,paused:true}}
  const r=await call(['cycle',HERMES_HOME,a]).catch(()=>({ok:false}));
  if(r?.ok){log('agent reload: '+a+' restarted on its own ('+why+')');return {whole:false,agent:a}}
  log('agent reload: '+a+' could not be restarted on its own ('+String(r?.error||'no answer').slice(0,120)+'); restarting the engine');Promise.resolve(restartGateway(why)).catch(()=>{});return {whole:true}}
 return {plugins,agent,paused,canPause,pause,resume}}
