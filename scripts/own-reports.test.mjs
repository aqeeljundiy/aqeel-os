// An agent closes its own outdated reports, and opens the chat Health flagged for it (9 Dec 2026). P&P: Wood Origins filed two reports
// asking a person to clear its own outdated ones ("There is no agent action exposed to close that historical blocker"); Elkiya:
// Customer Care Support could not open the chat its Health item was about. Run: node --test scripts/own-reports.test.mjs
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {createBottlenecks} from '../app/bottlenecks.mjs';
import {createNotifyToolsRoutes} from '../app/notify-tools-routes.mjs';
import {createAgentVersions} from '../app/agent-versions.mjs';
import {src} from './lib/source.mjs';

const bottlenecks=async()=>{const DATA=await mkdtemp(path.join(tmpdir(),'own-'));const bn=createBottlenecks({DATA,dash:async()=>[],listAgents:async()=>[],names:a=>a});
 const mine=await bn.report('wood',{what:'Forward the weekly PDF',missing:'The original weekly PDF or a link to it'});
 const sys=await bn.report('wood',{what:'Clear the obsolete maps warning',missing:'Health still reports an old script path',system:true});
 const theirs=await bn.report('pixel',{what:'Post the reel',missing:'A sign-in to the posting app'});
 await bn.event('skill','The skill maps points to a file that is not there','Missing: x.py',{topic:'health|wood|skill|maps|x.py',agent:'wood'});return {bn,mine,sys,theirs}};
const shown=async bn=>(await bn.list({admin:true,mayUse:()=>true})).map(x=>x.id);

test('an agent closes its own report, fixed or obsolete, with why; never another agent\'s, nor what aqeelOS checks itself',async()=>{
 const {bn,mine,sys,theirs}=await bottlenecks();
 await assert.rejects(bn.closeOwn('wood',mine.id,{state:'obsolete',why:'  '}),/why/,'a reason is needed');
 await assert.rejects(bn.closeOwn('wood',theirs.id,{why:'done'}),/You have no report/,'another agent\'s reads as not there');
 const ev=(await bn.list({admin:true,mayUse:()=>true})).find(x=>x.kind==='skill').id;await assert.rejects(bn.closeOwn('wood',ev,{why:'done'}),/You have no report/,'a Health event is no report');
 const x=await bn.closeOwn('wood','report|'+mine.id,{state:'obsolete',why:'The file was found and checked.'});
 assert.equal(x.r.closedBy,'agent');assert.equal(x.r.closeState,'obsolete');assert.equal(x.r.closeWhy,'The file was found and checked.');assert.ok(x.r.fixed>0,'the same mark as an admin\'s Done');
 assert.equal((await bn.closeOwn('wood',sys.id,{why:'Health no longer shows it'})).r.closeState,'fixed','its own system report too');
 const ids=await shown(bn);assert.ok(!ids.includes('report|'+mine.id)&&!ids.includes('report|'+sys.id),'gone from Health');assert.ok(ids.includes('report|'+theirs.id));assert.ok(ids.includes(ev),'the event stays');
 assert.equal((await bn.closeOwn('wood',mine.id,{why:'again'})).already,true);assert.equal(await bn.find('report|'+mine.id),null)});

const call=async(deps,agent,name,args)=>{const res={},handle=createNotifyToolsRoutes({NAMES:{},relayKeys:{ok:()=>true},adminTier:()=>false,lockedAgent:()=>false,users:{agentMayManage:()=>false},send:(r,status,body)=>{r.out={status,body}},
 readBody:async()=>JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}),...deps});
 assert.equal(await handle({method:'POST',socket:{remoteAddress:'127.0.0.1'}},res,'/mcp/notify/'+agent+'/sig'),true);const r=res.out.body.result;return {text:r.content[0].text,isError:!!r.isError}};

test('close_my_report closes the calling agent\'s own report only (a copy of the agent counts as the agent)',async()=>{
 const {bn,mine,theirs}=await bottlenecks();
 const no=await call({bottlenecks:bn},'wood','close_my_report',{id:theirs.id,why:'not mine'});assert.equal(no.isError,true);assert.match(no.text,/You have no report/);
 const ok=await call({bottlenecks:bn},'wood--chat2','close_my_report',{id:mine.id,state:'obsolete',why:'found it'});assert.equal(ok.isError,false,ok.text);assert.match(ok.text,/Closed your report .* as obsolete/);
 assert.ok(!(await shown(bn)).includes('report|'+mine.id));assert.ok((await shown(bn)).includes('report|'+theirs.id));
 assert.ok(src('app/server.mjs').includes("{name:'close_my_report'"),'offered in the tool list')});

test('my_flagged_chat is the agent\'s own: the call goes to its own name with the chat it gave',async()=>{const got=[];
 const r=await call({versions:{myFlaggedChat:async(a,A)=>{got.push([a,A.chat]);return {text:'the chat'}}}},'bio--chat2','my_flagged_chat',{chat:'c0123456789'});
 assert.equal(r.text,'the chat');assert.deepEqual(got,[['bio','c0123456789']])});

test('my_health names the agent\'s own reports with the id close_my_report takes',async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'own-'));const {bn,mine}=await bottlenecks();
 const v=createAgentVersions({DATA,HERMES_HOME:DATA,DASH:'http://127.0.0.1:1',DASH_TOKEN:'x',listAgents:async()=>['wood'],nameOf:a=>a,readConfig:async()=>({}),setKey:async()=>({ok:true}),pick:()=>undefined,
  health:{view:async()=>({agents:[{agent:'wood',problems:(await bn.list({admin:true,mayUse:()=>true})).filter(x=>x.agent==='wood')}]})}});
 const t=(await v.myHealth('wood')).text;assert.ok(t.includes('Your report '+mine.id+' (close_my_report'),t);assert.match(t,/The original weekly PDF or a link to it/);
 assert.match(t,/Missing: x\.py/,'other problems read as before')});
