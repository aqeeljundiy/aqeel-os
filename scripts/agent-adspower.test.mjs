// Tests for every agent's own AdsPower (app/agent-adspower.mjs) and its tool's guard (scripts/adspower-mcp-guard.mjs).
// Run: node --test scripts/agent-adspower.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createAgentAdspower,restStep,REST_MIN,assignPorts,launchLine,stopLine,marker,baseOf,BASE_PORT,parseListen,apiCandidates} from '../app/agent-adspower.mjs';
import {guardReply,NOT_SIGNED_IN,wakeResting} from './adspower-mcp-guard.mjs';

import {homedir as __hd} from 'node:os';const H=__hd();
test('ports: the main agent first, each agent keeps its port, a new one never gets a port used before',()=>{
 let r=assignPorts({},['sela','default','cove-threads','default--whatsapp-2']);
 assert.deepEqual(r.db.ports,{default:BASE_PORT,'cove-threads':BASE_PORT+1,sela:BASE_PORT+2});assert.ok(r.changed);
 const again=assignPorts(r.db,['cove-threads','sela','default']);assert.equal(again.changed,false);assert.deepEqual(again.db.ports,r.db.ports);
 // an agent removed and a new one added: the new one gets a fresh port, not the removed one's
 const {sela,...rest}=r.db.ports;r=assignPorts({...r.db,ports:rest},['default','cove-threads','zeta']);
 assert.equal(r.db.ports.zeta,BASE_PORT+3);assert.equal(r.db.ports['cove-threads'],BASE_PORT+1);
 // a counter lost from an old file: still past every kept port
 assert.equal(assignPorts({ports:{default:BASE_PORT+7}},['default','new']).db.ports.new,BASE_PORT+8);
 assert.equal(baseOf('default--whatsapp-3'),'default')});

test('launch line: own home, own screen, own port, a restart loop with a marker',()=>{
 const l=launchLine({bin:`${H}/workspaces/.aqeelos-adspower/adspower_global`,home:`${H}/workspaces/sela`,envFile:`${H}/workspaces/sela/.screen/env`,port:50402});
 for(const want of ['P=50402',`HOME=${H}/workspaces/sela`,'--no-sandbox --disable-dev-shm-usage --api-port=$P',`. ${H}/workspaces/sela/.screen/env`,'setsid nohup bash -c','aqeelos-adspower-$P','while :;','sleep 5'])assert.ok(l.includes(want),want);
 // the stop patterns must not match the line that runs them (it would kill itself)
 for(const p of [marker(50402),'--api-port=50402',`${H}/workspaces/sela/.config/adspower_global`])assert.ok(!l.includes(p),p);
 for(const bad of [{port:0},{port:'1;rm'},{home:"/x';rm -rf /;'"},{envFile:'rel/env'}])assert.throws(()=>launchLine({bin:'/b',home:'/h',envFile:'/e',port:1,...bad}));
 // it is valid shell
 execFileSync('bash',['-n','-c',l]);execFileSync('bash',['-n','-c',stopLine({home:'/h',port:50400})])});

test('stop patterns match the running copy and nothing else',()=>{const s=stopLine({home:`${H}/workspaces/sela`,port:50402});
 const pats=[...s.matchAll(/-f (?:-- )?'([^']+)'/g)].map(m=>new RegExp(m[1]));assert.equal(pats.length,7);   // three with TERM, one wait, three with KILL
 assert.ok(pats[0].test('bash -c ... aqeelos-adspower-50402'));assert.ok(!pats[0].test('aqeelos-adspower-50403'));
 assert.ok(pats[1].test('/x/adspower_global --no-sandbox --api-port=50402'));
 assert.ok(!pats.some(p=>p.test(s)),'never its own line');assert.ok(!pats.some(p=>p.test(`${H}/apps/adspower/opt/adspower-global/adspower_global --no-sandbox --disable-dev-shm-usage`)),'never the shared :99 copy')});

test('tool guard: a tool call while AdsPower is not signed in gets a plain answer; the rest passes through',()=>{
 const r=guardReply({jsonrpc:'2.0',id:7,method:'tools/call',params:{name:'get-browser-list'}},false);
 assert.equal(r.id,7);assert.equal(r.result.isError,true);assert.match(r.result.content[0].text,/is not signed in yet: open its screen and sign in/);
 assert.equal(guardReply({jsonrpc:'2.0',id:7,method:'tools/call'},true),null);assert.equal(guardReply({jsonrpc:'2.0',id:1,method:'tools/list'},false),null);
 assert.equal(guardReply({jsonrpc:'2.0',method:'notifications/initialized'},false),null);assert.match(NOT_SIGNED_IN('Sela'),/^AdsPower on Sela's screen/)});

test('launch line with the port shim: preloaded only for this copy, with its own port; checked like the rest',()=>{
 const v={bin:'/w/.aqeelos-adspower/adspower_global',home:'/w/sela',envFile:'/w/sela/.screen/env',port:50404};
 const l=launchLine({...v,shim:'/w/.aqeelos-adspower-port.so'});assert.ok(l.includes('LD_PRELOAD=/w/.aqeelos-adspower-port.so AQ_ADSPOWER_PORT=$P HOME=/w/sela /w/.aqeelos-adspower/adspower_global'));
 assert.ok(!launchLine(v).includes('LD_PRELOAD'),'no shim, no preload');assert.throws(()=>launchLine({...v,shim:"/x';rm -rf /;'"}));
 assert.ok(!l.includes(marker(50404))&&!l.includes('--api-port=50404'));execFileSync('bash',['-n','-c',l])});

// lines as /proc/net/tcp6 shows them on the box (1 Nov 2026): cove-threads (uid 2015) took 50325, sela (2004) has
// only its start page port, Dora (1001) other things
const NET=`  sl  local_address                         remote_address                        st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 00000000000000000000000000000000:C495 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000  2015        0 333300001 1 0000000000000000 100 0 0 10 0
   1: 00000000000000000000000000000000:5119 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000  2004        0 333300002 1 0000000000000000 100 0 0 10 0
   2: 00000000000000000000000000000000:C4E4 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000  2004        0 333300003 1 0000000000000000 100 0 0 10 0
   3: 00000000000000000000000000000000:C496 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000  1001        0 333300004 1 0000000000000000 100 0 0 10 0
   4: 0000000000000000FFFF00000100007F:C4F0 0000000000000000FFFF00000100007F:9A3C 01 00000000:00000000 00:00000000 00000000  1001        0 333300005 1 0000000000000000 100 0 0 10 0
   5: 00000000000000000000000000000000:0BB8 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000  1001        0 333300006 1 0000000000000000 100 0 0 10 0`;
test('port lookup: only listening sockets, the agent user\'s own, on its own port or AdsPower\'s range, its own first',()=>{
 const rows=parseListen(NET);assert.equal(rows.length,5,'the connected line is left out');assert.deepEqual(rows[0],{port:50325,uid:2015,inode:333300001});
 assert.deepEqual(apiCandidates(rows,{uid:2015,own:50402}),[50325],'cove-threads before the shim: on 50325');
 assert.deepEqual(apiCandidates(rows,{uid:2004,own:50404}),[50404],'sela with the shim: its own port, not its start page (20761)');
 assert.deepEqual(apiCandidates([...rows,{port:50325,uid:2004,inode:9}],{uid:2004,own:50404}),[50404,50325],'its own port first');
 // Dora and trusted agents share a user: only sockets of their own copy's processes count
 assert.deepEqual(apiCandidates(rows,{uid:1001,own:50400}),[50326]);assert.deepEqual(apiCandidates(rows,{uid:1001,own:50400,mine:r=>r.inode===1}),[]);
 assert.deepEqual(apiCandidates(parseListen(''),{uid:1,own:2}),[])});

// fresh install (6 Nov 2026): the AdsPower list read every agent's status at once; each saved through one FILE.tmp, so the
// second rename failed (ENOENT, unhandled) and /ui/adspower never answered
test('the list with several agents and no data file yet answers (saves never collide)',async()=>{
 const {mkdtemp,readFile}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const path=(await import('node:path')).default;
 const {createAgentAdspower}=await import('../app/agent-adspower.mjs');
 const DATA=await mkdtemp(path.join(tmpdir(),'ads-'));
 const ads=createAgentAdspower({DATA,HERMES_HOME:path.join(DATA,'hh'),screens:{},codeUser:async()=>null,agentNames:async()=>['default','alpha','beta','gamma'],
  readConfig:async()=>'',pick:()=>undefined,withAgent:async(a,f)=>f(),mcp:async()=>({ok:true}),log:()=>{},portsFile:path.join(DATA,'ports')});
 const out=[];const res={};const send=(r,s,b)=>out.push([s,b]);
 await Promise.all([1,2,3].map(()=>ads.handle({method:'GET'},res,'/ui/adspower',send,{admin:true})));
 assert.equal(out.length,3);for(const [s,b] of out){assert.equal(s,200);assert.equal(b.items.length,4)}
 const db=JSON.parse(await readFile(path.join(DATA,'agent-adspower.json'),'utf8'));assert.deepEqual(Object.keys(db.ports).sort(),['alpha','beta','default','gamma'])});

test('on demand: rests after 30 unused minutes, never while used, starts when asked',()=>{const m=60e3,t=1e12;
 assert.deepEqual(restStep({on:true,loop:true,used:false,last:0,now:t}),{last:t,what:''});                      // just seen: the clock starts now
 assert.deepEqual(restStep({on:true,loop:true,used:false,last:t-29*m,now:t}),{last:t-29*m,what:''});
 assert.deepEqual(restStep({on:true,loop:true,used:false,last:t-REST_MIN*m,now:t}),{last:0,what:'rest'});
 assert.deepEqual(restStep({on:true,loop:true,used:true,last:t-99*m,now:t}),{last:t,what:''});                  // a profile is open
 assert.deepEqual(restStep({on:true,loop:false,used:true,last:t-m,now:t}),{last:t,what:'start'});               // its loop was lost while in use
 assert.deepEqual(restStep({on:false,loop:false,used:false,last:0,now:t}),{last:0,what:''});                    // at rest: stays at rest
 assert.deepEqual(restStep({on:false,loop:false,used:false,asked:true,last:0,now:t}),{last:t,what:'start'});
 assert.deepEqual(restStep({on:true,loop:true,used:false,asked:true,last:t-99*m,now:t}),{last:t,what:''})});

test('tool guard: a resting AdsPower is asked to start and waited for; one that is not resting is left alone',async()=>{
 const d=await mkdtemp(path.join(tmpdir(),'aq-ask-'));try{const up=async()=>true,no=async()=>false,o={ms:60,step:10};
  assert.equal(await wakeResting(d,'thr',up,o),false);assert.equal(await stat(path.join(d,'thr.wake')).catch(()=>null),null);
  await writeFile(path.join(d,'thr.resting'),'');
  assert.equal(await wakeResting(d,'thr',up,o),true);assert.ok(await stat(path.join(d,'thr.wake')));
  assert.equal(await wakeResting(d,'thr',no,o),'waking');
  for(const bad of ['../x','',undefined])assert.equal(await wakeResting(d,bad,up,o),false);assert.equal(await wakeResting('','thr',up,o),false)
 }finally{await rm(d,{recursive:true,force:true})}});

// the whole round on a real Linux box: started, left alone, rested, asked for by the tool, started again; another agent's stays on
test('on demand: rests and wakes for real; an agent without the setting is never rested',{skip:process.platform!=='linux'},async()=>{
 const h=await mkdtemp(path.join(tmpdir(),'aq-ads-')),was=process.env.HOME;process.env.HOME=h;let ads;try{
  const src=path.join(h,'apps/adspower/opt/adspower-global'),D=path.join(h,'data'),HH=path.join(h,'.hermes');
  for(const x of [path.join(src,'resources'),D,HH,path.join(h,'workspaces/thr'),path.join(h,'workspaces/oth')])await mkdir(x,{recursive:true});
  await writeFile(path.join(src,'resources/app.asar'),'x');await writeFile(path.join(src,'adspower_global'),'#!/bin/bash\nexec sleep 300\n',{mode:0o755});
  for(const a of ['thr','oth']){const e=path.join(h,'screens',a,'bot-desktop');await mkdir(e,{recursive:true});await writeFile(path.join(e,'env'),'DISPLAY=:0\n')}
  // ports no agent ever has: the stop line goes by port, so with the usual ones this test would stop a live agent's AdsPower on a box
  await writeFile(path.join(D,'agent-adspower.json'),JSON.stringify({ports:{thr:59401,oth:59402},next:9100,off:{}}));
  // somebody watches its screen until the test says otherwise, so it cannot rest before that, however slow the machine is
  let eyes=1;const logs=[];ads=createAgentAdspower({DATA:D,HERMES_HOME:HH,screens:{homeOf:a=>path.join(h,'screens',a),status:async()=>({running:true}),start:async()=>{},watched:()=>eyes},codeUser:async()=>'',agentNames:async()=>['thr','oth'],
   readConfig:async()=>({}),pick:()=>undefined,withAgent:async(a,f)=>f(),mcp:async()=>{},onDemand:async a=>a==='thr',restMin:0.02,log:m=>logs.push(m)});
  const wait=async(a,s)=>{for(let i=0;i<40;i++){if((await ads.status(a)).state===s)return true;await new Promise(r=>setTimeout(r,250))}return false};
  // start() answers before its program is in the list of processes; on a busy machine the next tick then took it for one at rest
  const up=async a=>{for(let i=0;i<80;i++){if(!['resting','off','missing'].includes((await ads.status(a)).state))return true;await new Promise(r=>setTimeout(r,100))}return false};
  await ads.start('thr');assert.ok(await up('thr'),logs.join(' | '));await ads.tick();
  assert.notEqual((await ads.status('thr')).state,'resting',logs.join(' | '));assert.ok(await up('oth'),logs.join(' | '));
  eyes=0;await new Promise(r=>setTimeout(r,1500));await ads.tick();assert.ok(await wait('thr','resting'),logs.join(' | '));
  assert.notEqual((await ads.status('oth')).state,'off');assert.equal((await ads.status('oth')).kept,true);assert.equal(ads.keepOn('thr'),false);assert.equal(ads.keepOn('oth'),true);assert.equal(ads.hasOwn('thr'),true);
  await ads.tick();assert.equal((await ads.status('thr')).state,'resting');   // it stays at rest
  const ask=path.join(h,'.aqeelos-adspower-ask');assert.ok(await stat(path.join(ask,'thr.resting')));await writeFile(path.join(ask,'thr.wake'),'');
  await ads.tick();assert.ok(await up('thr'),logs.join(' | '));assert.equal(await stat(path.join(ask,'thr.resting')).catch(()=>null),null)
 }finally{for(const a of ['thr','oth'])await ads?.stop(a).catch(()=>{});process.env.HOME=was;await rm(h,{recursive:true,force:true})}});
