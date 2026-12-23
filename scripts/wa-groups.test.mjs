// "The group is ready" may only be said when WhatsApp's running process lets the group in (app/wa-groups.mjs). 22 Dec 2026:
// it was said from the list on disk, while the process still had an older list and refused every message.
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {createWaGroups} from '../app/wa-groups.mjs';import {createAgentHealth} from '../app/agent-health.mjs';import {createBottlenecks,personNeed} from '../app/bottlenecks.mjs';
const G1='1200000000001@g.us',G2='1200000000002@g.us',NAME={[G1]:'Team',[G2]:'Family'};
/* list: the groups in .env; open: the ones the running process lets in (changed by `after` the nth sleep); old: a bridge
   without /allowed, which was started with `run` */
function rig({list=[G1,G2],open=[G1],old=false,run=null,bridge=true,policy='allowlist',after={},down=false}={}){let let_in=new Set(open),slept=0;const asked=[];
 const W=createWaGroups({envOf:async()=>({WHATSAPP_GROUP_POLICY:policy,WHATSAPP_GROUP_ALLOWED_USERS:list.join(',')}),
  bridgeOf:async()=>bridge?{port:3007,run,pending:true}:null,sleep:async()=>{const n=after[++slept];if(n)let_in=new Set(n)},
  ask:async({port},p)=>{assert.equal(port,3007);asked.push(p);const id=decodeURIComponent(p.split('/')[2]);if(p.startsWith('/chat/'))return {status:200,body:{name:NAME[id]||id}};
   if(down)return {status:500,body:null};return old?{status:404,body:null}:{status:200,body:{allowed:let_in.has(id)}}}});
 return {W,asked,slept:()=>slept,set:o=>{let_in=new Set(o)}}}

test('on the list but still refused: never called ready',async()=>{
 const {text,isError}=await rig().W.answer('main');assert.ok(!isError);
 assert.match(text,/^Open now[^\n]*"Team"\./);assert.doesNotMatch(text.split('\n')[0],/Family/);assert.match(text,/NOT open: "Family"[^\n]*does not work yet/);assert.doesNotMatch(text,/@g\.us|\d{6}/,'no ids')});

test('a change takes a few seconds: the answer waits for it, and stops waiting once every group is open',async()=>{
 const r=rig({after:{3:[G1,G2]}});const {text}=await r.W.answer('main');assert.match(text,/^Open now[^\n]*"Team", "Family"\./);assert.doesNotMatch(text,/NOT open/);assert.equal(r.slept(),3);
 const none=rig({open:[G1,G2]});await none.W.answer('main');assert.equal(none.slept(),0)});

test('a bridge from before the live lists: the list it was started with decides, and it says a restart is needed',async()=>{
 const r=rig({old:true,run:{WHATSAPP_GROUP_ALLOWED_USERS:'1200000000001'}});const {text}=await r.W.answer('main');
 assert.match(text,/^Open now[^\n]*"Team"\./);assert.match(text,/NOT open: "Family"[^\n]*when the agents restart/);assert.equal(r.slept(),0,'waiting would not help')});

test('no WhatsApp running, or groups not on a list: nothing is called ready',async()=>{
 for(const o of [{bridge:false},{policy:'open'}]){const r=rig(o);assert.equal((await r.W.answer('main')).isError,true);assert.equal(await r.W.has('main'),false);assert.deepEqual(await r.W.problems('main'),[])}
 assert.equal(await rig().W.has('main'),true);await assert.rejects(rig({down:true}).W.answer('main'),/did not say/)});

test('a bridge that asks for its key gets it (the engine from v0.23.3 on), on this machine only',async()=>{
 const seen=[],real=globalThis.fetch;globalThis.fetch=async(u,o)=>{seen.push([u,o.headers?.authorization]);return {status:200,json:async()=>({allowed:true,name:'Team'})}};
 try{for(const key of ['k1',''])await createWaGroups({envOf:async()=>({WHATSAPP_GROUP_POLICY:'allowlist',WHATSAPP_GROUP_ALLOWED_USERS:G1}),bridgeOf:async()=>({port:3007,key})}).answer('main')}finally{globalThis.fetch=real}
 assert.equal(seen.length,4);assert.ok(seen.every(([u])=>u.startsWith('http://127.0.0.1:3007/')));assert.deepEqual(seen.map(x=>x[1]),['Bearer k1','Bearer k1',undefined,undefined])});

test('Health tells the owner about an allowed group that stays blocked, and takes it away once it is open',async()=>{
 const DATA=await mkdtemp(path.join(os.tmpdir(),'wa-groups-')),HOME=path.join(DATA,'hermes');await mkdir(path.join(HOME,'logs'),{recursive:true});await writeFile(path.join(HOME,'logs','x'),'');
 const bn=createBottlenecks({DATA,dash:async()=>[],listAgents:async()=>[],names:a=>a}),r=rig();const all=()=>bn.list({admin:true,mayUse:()=>true}),mine=async()=>(await all()).filter(x=>x.kind==='wagroup');
 const h=createAgentHealth({DATA,HERMES_HOME:HOME,bottlenecks:bn,waGroups:r.W,python:async()=>null,link:'L',listAgents:async()=>['default'],nameOf:a=>a,engineUp:async()=>true,botToken:async()=>null,ps:async()=>[],memInfo:async()=>({used:1,max:10,load1:0,cpus:1}),items:all});
 await h.tick();const [x,...more]=await mine();assert.equal(more.length,0);assert.match(x.title+' '+x.text,/still blocks an allowed group: Family/);assert.match(personNeed(x),/Reconnect WhatsApp/);
 r.set([G1,G2]);await h.tick();assert.deepEqual(await mine(),[])});

test('the agents get the tool, and are told that a new group needs no reconnect',async()=>{
 const s=await readFile(new URL('../app/notify-tools-routes.mjs',import.meta.url),'utf8');
 assert.match(s,/name===WA_GROUPS_TOOL\.name/);assert.match(s,/await waGroups\.has\(mn\[1\]\)\)\)out\.body\.result\.tools\.push\(WA_GROUPS_TOOL\)/);
 assert.match(s,/NOT for a person or group added to or taken off WHATSAPP_ALLOWED_USERS/)});
