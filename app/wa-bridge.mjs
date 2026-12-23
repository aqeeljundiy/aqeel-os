/* WhatsApp's own process per agent (the engine's bridge.js): who runs one, is it out of date, stop it.
   The bridge reads its WHATSAPP_* settings once, when it starts, and an engine that starts again adopts a bridge that
   still runs. So an engine restart alone never applied a new allowed group: 22-23 Dec 2026, a group was on the list and
   the engine restarted three times, while a bridge from 6 Dec went on refusing every message in it. freshBridges() runs
   while the engine is stopped and closes the bridges whose settings changed; the engine then starts new ones. */
import {readFile,mkdir} from 'node:fs/promises';import {createHash} from 'node:crypto';import {execFile} from 'node:child_process';import path from 'node:path';
import {writeStore} from './store.mjs';
// the lists that decide who gets in. The engine hands them to the bridge only when they are not empty, so a bridge that has
// none of them is still out of date once the first person or group is added
const LISTS=['WHATSAPP_ALLOWED_USERS','WHATSAPP_GROUP_ALLOWED_USERS'];
// a list (allowed users, group lists) is the same list in another order or spacing: the engine reorders it when it starts the bridge
const norm=x=>String(x??'').split(/[,;\s]+/).filter(Boolean).sort().join(',');
/* run: the WHATSAPP_* settings the bridge started with; now: the ones in .env. Only keys the bridge was given count, and the
   lists above: the rest is read by the engine, so it never waits on the bridge. A bridge with WHATSAPP_ACCESS_FILE takes the
   lists live (23 Dec 2026, engine/patches/2026-12-23-whatsapp-live-access.patch), so they never wait on it either. */
export const settingsChanged=(run,now)=>Object.entries(now).some(([k,v])=>(LISTS.includes(k)?!run.WHATSAPP_ACCESS_FILE:k in run)&&norm(run[k])!==norm(v));
export function createWaBridge({DATA,homeOf,envParse,log=m=>console.log(m),
 ps=()=>new Promise(r=>execFile('ps',['-eo','pid=,etime=,args='],{maxBuffer:8e6},(e,o)=>r(String(o||'')))),
 environ=pid=>readFile('/proc/'+pid+'/environ','utf8').catch(()=>null),kill=(pid,sig)=>process.kill(pid,sig),wait=1500}){
 const FILE=path.join(DATA,'bridge-env.json');let seen=null,psHit=null;
 const mine=(l,agent)=>/whatsapp-bridge\/bridge\.js/.test(l)&&l.includes('--session '+path.join(homeOf(agent),'platforms','whatsapp','session'));
 // the process list, read once for everyone asking within 3 s: the channel list ran ps per WhatsApp channel, and every
 // check and the guard ran it again (lines: "pid etime args"). Killing something forgets it.
 function psList(){if(psHit&&Date.now()-psHit.t<3000)return psHit.p;const p=ps();psHit={t:Date.now(),p};return p}
 // every bridge.js using this agent's WhatsApp login (or only the pairing one)
 async function stopBridges(agent,{pairOnly=false}={}){
  const pids=(await ps()).split('\n').filter(l=>mine(l,agent)&&(!pairOnly||l.includes('--pair-only'))).map(l=>+l.trim().split(/\s+/)[0]).filter(Boolean);
  for(const pid of pids){try{kill(pid,'SIGTERM')}catch{}}if(pids.length)await new Promise(r=>setTimeout(r,wait));for(const pid of pids){try{kill(pid,'SIGKILL')}catch{}}if(pids.length)psHit=null;return pids.length}
 async function bridgeInfo(agent){
  const l=(await psList()).split('\n').find(l=>mine(l,agent)&&!l.includes('--pair-only'));const m=l&&/^\s*(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)\s/.exec(l);   // etime is [[dd-]hh:]mm:ss on Linux and macOS alike
  return m?{pid:+m[1],port:+(/ --port (\d+)/.exec(l)?.[1]||3000),start:Date.now()-((+(m[2]||0)*24+ +(m[3]||0))*60+ +m[4])*60000-(+m[5])*1000}:null}
 // the WHATSAPP_* settings a running bridge started with (Linux), or null
 async function runEnv(pid){const run={};for(const kv of String(await environ(pid)||'').split('\0')){const i=kv.indexOf('=');if(i>0&&kv.startsWith('WHATSAPP_'))run[kv.slice(0,i)]=kv.slice(i+1)}
  return Object.keys(run).length?run:null}
 // the bridge that runs for this agent, for wa-groups.mjs: where it listens, what it started with, and the key an engine from
 // v0.23.3 on gives its bridge (its own file beside the login), without which that bridge answers nobody
 async function bridgeOf(agent){const b=await bridgeInfo(agent);return b&&{port:b.port,run:await runEnv(b.pid),pending:await waSettingsPending(agent),
  key:(await readFile(path.join(homeOf(agent),'platforms','whatsapp','session','.bridge-token'),'utf8').catch(()=>'')).trim()}}
 /* Has this agent's WhatsApp setting changed since its bridge started? Most exact (Linux): the running bridge's own
    environment against the .env now. Otherwise a bridge seen for the first time takes the WHATSAPP_* lines as they are now
    as its baseline (other .env writes, such as a Slack or key sync, never count), and only a later change to those lines is
    pending until it restarts. Remembered per agent in bridge-env.json: the process and the hash of its settings (wa). */
 async function waSettingsPending(agent){try{
  const info=await bridgeInfo(agent);if(!info)return false;
  const text=await readFile(path.join(homeOf(agent),'.env'),'utf8').catch(()=>null);if(text==null)return false;
  const now=Object.fromEntries(Object.entries(envParse(text)).filter(([k])=>k.startsWith('WHATSAPP_')));
  const run=await runEnv(info.pid);if(run)return settingsChanged(run,now);
  const hash=createHash('sha1').update(Object.keys(now).sort().map(k=>k+'='+now[k]).join('\n')).digest('hex');
  seen||=await readFile(FILE,'utf8').then(JSON.parse).catch(()=>({}));const s=seen[agent];
  if(!s||s.pid!==info.pid||Math.abs(s.start-info.start)>5000||!s.wa){seen[agent]={pid:info.pid,start:info.start,wa:hash};await mkdir(DATA,{recursive:true});await writeStore(FILE,JSON.stringify(seen));return false}   // first sight (or a record from before this rule): its baseline
  return s.wa!==hash}catch{return false}}
 /* While the engine is stopped: close the bridges it must not adopt. all: every one (a channel was reconnected, a backup was
    restored); otherwise only those whose settings changed, so an ordinary restart keeps WhatsApp connected. */
 async function freshBridges(agents,{all=false}={}){psHit=null;const done=[];
  for(const a of agents){if(!all&&!await waSettingsPending(a))continue;if(await stopBridges(a).catch(()=>0))done.push(a)}
  if(done.length)log('gateway restart: WhatsApp starts fresh for '+done.join(', ')+(all?'':' (its settings changed)'));return done}
 return {psList,stopBridges,waSettingsPending,freshBridges,bridgeOf}}
