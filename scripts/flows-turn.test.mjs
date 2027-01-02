// Who answers a message: the flow or the agent, never both and never nobody. The whole app is real here, only the apps outside are fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createFlows} from '../app/flows-wire.mjs';
import {answers,waitsFor,carefulFor,replyAhead,onlyForReply} from '../app/flows-turn.mjs';
import {checkFlow} from '../app/flows-shape.mjs';
import {createHooksRoutes} from '../app/hooks-routes.mjs';
import {createQuestions} from '../app/questions.mjs';
import {createFlowStore} from '../app/flows-store.mjs';
import {GOOGLE_TOOLS} from '../app/google-tools.mjs';
const a='donna',until=async fn=>{for(let i=0;i<300;i++){const r=await fn();if(r)return r;await delay(10)}assert.fail('Timed out')};
const start={id:'s1',on:'event',event:'message.in',platform:'whatsapp'},reply={id:'a9',do:'send',app:'whatsapp',to:'{start.contact}',text:'Hi {start.name}'},team={id:'a8',do:'send',app:'telegram',to:'me',text:'{start.name} wrote'};
const look={id:'a1',do:'look',reads:[{app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'s',range:'A:B'},as:'sheet'}]},known={id:'a2',do:'if',test:{found:['start.contact','sheet']},then:[{id:'a3',do:'stop',why:'known'}],else:[]};
const ask={id:'a4',do:'ask',question:'Send it?',show:'start.text',edit:true},write={id:'a5',do:'agent',job:'Write',reads:['start.text'],gives:{reply:{type:'text'}}};
const flow=(steps,starts=[start])=>({name:'Reply',starts,steps}),shaped=(...x)=>{const c=checkFlow({v:1,agent:a,...flow(...x)});assert.deepEqual(c.errors,[]);return c.flow};
const msg=(id,o={})=>({platform:'whatsapp',id,chat:'c1',contact:'62811',name:'Pat',text:'Hello',...o});

test('the rule: only a reply that exists is an answer, a doubt is the agent’s',()=>{
 // f asks you first ("careful"), g does not: what broke is the agent's in g, and nobody's in f
 const f=shaped([look,known,write,ask,reply]),g=shaped([look,known,write,reply]),of=(f,steps,state,want,x={})=>assert.equal(answers(f,{state,steps,start:{name:'Pat',data:{platform:'whatsapp'}},...x}),want,JSON.stringify([steps,state])),is=(...x)=>of(f,...x);
 const done={state:'done',out:{reply:'Hi'}},no={state:'done',out:{took:'else'}},looked={a1:done,a2:no};
 is({},'waiting','maybe');is({a1:{state:'running'}},'running','maybe');is(looked,'running','soon');is({...looked,a5:done},'running','maybe');is({...looked,a5:done,a4:done},'running','ready');of(g,{...looked,a5:done},'running','no',{start:{data:{platform:'whatsapp'}}});is({...looked,a5:done,a4:done},'running','held',{start:{data:{platform:'whatsapp'}}});is({...looked,a5:done,a4:done,a9:{state:'sending'}},'running','ready');is({...looked,a5:done,a4:{state:'asked'}},'asked','yes');
 is({a1:done,a2:{state:'done',out:{took:'then'}}},'running','no');
 for(const [x,want,no] of [[g,'no','no'],[f,'held','yes']]){of(x,{a1:{state:'paused'}},'paused',want);of(x,{...looked,a5:{state:'paused'}},'paused',want);of(x,{...looked,a5:{state:'failed'}},'failed',want);of(x,{...looked,a5:done,a4:done,a9:{state:'failed'}},'failed',want);of(x,{...looked,a5:done,a4:done,a9:{state:'paused'}},'paused',want);of(x,{},'stopped',no)}
 is({...looked,a5:done,a4:{state:'skipped'}},'skipped','yes');   // you said no: nobody answers
 is({...looked,a5:done,a4:done,a9:{state:'sent'}},'done','yes');is({...looked,a5:done,a4:done,a9:{state:'unsure'}},'unsure','yes');
 assert.deepEqual([carefulFor(f),carefulFor(g),carefulFor(shaped([look,ask,team]))],[['whatsapp'],[],[]]);
 is({...looked,a5:done},'running','no',{turn:'agent'});
 const days=shaped([{id:'a1',do:'wait',days:2},reply]);assert.equal(answers(days,{state:'running',steps:{},start:{data:{platform:'whatsapp'}}}),'no','a follow-up after days is no answer');
 assert.deepEqual([waitsFor(f),waitsFor(days),waitsFor(shaped([look,team])),waitsFor(shaped([reply],[{id:'s1',on:'event',event:'message.in'}]))],[['whatsapp'],[],[],['*']]);
 assert.deepEqual(waitsFor(shaped([reply],[{...start,platform:'telegram'}])),[],'a reply on another channel is not an answer here');
 assert.equal(replyAhead([{do:'send',app:'kirimdev',tool:'x',args:{to:'{start.contact}'}}],'whatsapp'),true)});

async function app(t,{google=async()=>'No values in A:B.',turn={},complete=async()=>'{"reply":"Hi"}'}={}){
 const DATA=await mkdtemp(path.join(tmpdir(),'flow-turn-'));t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:3}));
 const sent=[],told=[],questions=createQuestions({DATA,log(){}}),store=createFlowStore({DATA,log(){}}),clock={add:0},now=()=>Date.now()+clock.add;
 const make=()=>createFlows({DATA,HERMES_HOME:DATA,live:R.live,now,log(){},questions,issues:{policy:async()=>({owner:{telegram:'27'}})},lockedAgent:()=>false,agentName:()=>'Donna',
  agentOps:{tools:{call:async(_,x)=>{if(x.op==='complete')return {status:200,json:{ok:true,text:await complete(),usage:{total_tokens:5}}};
   const r=await google();return typeof r==='string'?{status:200,json:{ok:true,text:r,structured:null}}:r}}},googleTools:{TOOLS:GOOGLE_TOOLS},
  users:{load:async()=>{},can:()=>true,canOn:()=>true,byId:id=>({id}),mayUse:()=>true,level:()=>'owner',readable:()=>({rest:true,not:[]}),agentOwner:()=>'owner',people:()=>[]},listAgents:async()=>[a],connections:{list:async()=>[]},channelList:async()=>[],connectors:{plan:async()=>[]},
  origin:()=>'https://app.example',tz:()=>'UTC',readBody:async r=>JSON.stringify(r.b),send:(r,status,body)=>Object.assign(r,{status,body}),relay:{sendAs:async(...x)=>{(/#\/automations\/flows\//.test(x[3])?told:sent).push(x);return {ok:true}}},kirimdev:{lines:async()=>({}),askFlows:f=>{R.line=f}},
  wireOptions:{exists:async()=>true,config:async()=>({}),schemas:async()=>[],turn}});
 await writeFile(path.join(DATA,'agent-setup.json'),'{}');
 // told: what the owner hears about a flow that needs something (flows-tell.mjs), which is only sent by day
 const R={DATA,sent,told,store,clock,live:true,boot:async()=>{R.F=make();await R.F.resume()},replies:()=>sent.filter(x=>x[2]==='whatsapp').length,
  bell:async()=>(await questions.list()).filter(q=>q.state==='open').map(q=>q.question),
  view:async id=>(await R.call('GET','/ui/flows/'+id)).body,post:(p,b={})=>R.call('POST',p,b),call:async(method,p,b)=>{const url=new URL(p,'https://x'),x={};await R.F.routes({method,headers:{'x-hui':'1'},b},x,url.pathname,url,{id:'owner'});return x},
  // who waits; "~agent" in the same file only says where a flow hears what is written (see hears)
  file:async()=>JSON.parse(await readFile(path.join(DATA,'aqeelos-flows.json'),'utf8')),held:async()=>Object.fromEntries(Object.entries(await R.file()).filter(([k])=>!k.startsWith('~'))),
  on:async f=>{const r=JSON.parse((await R.F.say.call(a,{action:'draft',flow:f},{chat:'c'})).text);assert.ok(r.flow,JSON.stringify(r));
   for(const [p,b] of [['/save',{}],['/on',{on:true}]]){const url=new URL('/ui/flows/'+r.flow+p,'https://x'),x={};await R.F.routes({method:'POST',headers:{'x-hui':'1'},b},x,url.pathname,url,{id:'owner'});assert.equal(x.status,200,JSON.stringify(x.body))}return r.flow},
  off:async id=>{const url=new URL('/ui/flows/'+id+'/on','https://x'),x={};await R.F.routes({method:'POST',headers:{'x-hui':'1'},b:{on:false}},x,url.pathname,url,{id:'owner'})}};
 R.F=make();return R}

test('the flow replies and the agent is silent, or the flow stops and the agent answers, decided by the plain check',async t=>{
 const R=await app(t,{google:async()=>'A:B (2 rows):\n[["Name","Phone"],["Ann","62899"]]'});await R.on(flow([look,known,reply]));
 assert.deepEqual(await R.held(),{donna:['whatsapp']});
 assert.equal(await R.F.turn(a,msg('1')),'flow');await until(()=>R.replies()===1);
 assert.equal(await R.F.turn(a,msg('2',{contact:'62899',name:'Ann'})),'agent');
 assert.equal(await R.F.turn(a,msg('1')),'agent','the same message again is not answered by the flow a second time');
 await R.F.tick();assert.equal(R.replies(),1)});

test('an agent without such a flow never waits: the file names nobody, and no answer is needed',async t=>{
 const R=await app(t);await R.F.resume();await assert.rejects(stat(path.join(R.DATA,'aqeelos-flows.json')));
 const id=await R.on(flow([look,team]));assert.deepEqual(await R.file(),{'~donna':['whatsapp']});
 assert.equal(await R.F.turn(a,msg('1')),'agent');await until(()=>R.sent.length===1);
 const second=await R.on(flow([reply]));assert.deepEqual(await R.held(),{donna:['whatsapp']});await R.off(second);assert.deepEqual(await R.held(),{});
 for(const bad of [null,{},msg(''),{...msg('5'),contact:7}])assert.equal(await R.F.turn(a,bad),'agent');
 await writeFile(path.join(R.DATA,'ESTOP'),'');await R.off(id);assert.equal(await R.F.turn(a,msg('6')),'agent')});

test('one line in the settings switches all flows off: nobody waits for them, a message that was kept is the agent\'s, and they go on when the line is gone',async t=>{
 let out=true;const R=await app(t,{google:async()=>out?{status:401,json:{ok:false,error:'Sign in again'}}:'No values in A:B.'});
 await R.on(flow([look,ask,reply]));assert.deepEqual(await R.held(),{donna:['whatsapp'],'!donna':['whatsapp']});
 assert.equal(await R.F.turn(a,msg('1')),'held');
 R.live=false;await R.boot();assert.deepEqual(await R.held(),{});assert.equal(await R.F.turn(a,msg('1'),{again:true}),'agent');assert.equal(await R.F.turn(a,msg('2')),'agent');
 await R.F.tick();assert.equal(R.sent.length,0);
 out=false;R.live=true;await R.boot();assert.deepEqual(await R.held(),{donna:['whatsapp'],'!donna':['whatsapp']})});

test('the sheet is signed out: the agent answers at once, and days later the row is made without a late reply or a question about one',async t=>{
 let out=true;const R=await app(t,{google:async()=>out?{status:401,json:{ok:false,error:'Sign in again'}}:'No values in A:B.'});
 await R.on(flow([look,known,team,reply]));assert.deepEqual(await R.held(),{donna:['whatsapp']});
 const t0=Date.now();assert.equal(await R.F.turn(a,msg('1')),'agent');assert.ok(Date.now()-t0<3000);
 assert.equal(R.sent.length,0);out=false;R.clock.add=6*60e3;await R.F.tick();await R.F.tick();await until(()=>R.sent.length===1);
 await until(async()=>!(await R.store.openRuns()).length);assert.equal(R.replies(),0);assert.equal(R.sent[0][2],'telegram')});

// A tester's customer (2 Jan 2027): "let me see every price before it goes out", Google signed out, and the agent answered her by itself.
test('a flow that asks you first is never passed over: the message is held, goes on after the sign-in, and is the agent’s only when it is not for the flow or you say so',async t=>{
 let out=true;const price={id:'a6',do:'if',test:{has:['start.text','price']},then:[ask,reply],else:[]},google=async()=>out?{status:401,json:{ok:false,error:'Sign in again'}}:'A:B (2 rows):\n[["Name","Phone"],["Ann","62899"]]';
 const R=await app(t,{google}),id=await R.on(flow([look,known,price])),again=m=>R.F.turn(a,m,{again:true});
 assert.deepEqual(await R.held(),{donna:['whatsapp'],'!donna':['whatsapp']});
 const [pat,ann,sue,tom]=[msg('1',{text:'What is the price?'}),msg('2',{contact:'62899',name:'Ann',text:'price please'}),msg('3',{contact:'62855',name:'Sue',text:'Where is my order?'}),msg('4',{contact:'62877',name:'Tom',text:'price of a bed'})];
 const t0=Date.now();assert.equal(await R.F.turn(a,pat),'held');assert.equal(await R.F.turn(a,ann),'held');assert.equal(await R.F.turn(a,tom),'held');
 assert.equal(await R.F.turn(a,sue),'agent','her words already say that the flow is not for her, so she does not wait for a sheet');assert.ok(Date.now()-t0<5000);
 assert.equal(await again(pat),'held');
 const v=await R.view(id);assert.deepEqual(v.held.map(x=>[x.name,x.from,x.said,x.give]),[['Pat','+62811','What is the price?',true],['Ann','+62899','price please',true],['Tom','+62877','price of a bed',true]].map(x=>[x[0],undefined,x[2],x[3]]),'short numbers of a test are no phone numbers');
 // you let the agent have Tom
 assert.equal((await R.post('/ui/flows/'+id+'/runs/'+v.held[2].run+'/give')).status,200);assert.equal(await again(tom),'agent');
 out=false;R.clock.add=6*60e3;await until(async()=>{await R.F.tick();return (await R.store.openRuns()).some(r=>r.state==='asked')});
 assert.equal(await again(pat),'flow');await until(async()=>{R.clock.add+=500;await R.F.tick();return await again(ann)==='agent'});assert.equal(R.replies(),0);
 const w=await R.view(id);assert.equal(w.held,undefined);assert.deepEqual(w.asks.map(x=>[x.name,x.said]),[['Pat','What is the price?']]);
 assert.equal((await R.post('/ui/flows/'+id+'/runs/'+w.asks[0].run+'/answer',{choice:'yes',text:'Two million',step:w.asks[0].step})).status,200);
 await until(async()=>{R.clock.add+=500;await R.F.tick();return R.replies()===1});await until(async()=>{R.clock.add+=500;await R.F.tick();return !(await R.store.openRuns()).length});assert.deepEqual(R.sent.filter(x=>x[2]==='whatsapp').map(x=>x[4]),['62811'])});

test('a held message survives a restart, also one that came while aqeelOS was away, and one that broke can be given to the agent for good',async t=>{
 let out=true;const R=await app(t,{google:async()=>out?{status:401,json:{ok:false,error:'Sign in again'}}:'No values in A:B.'}),id=await R.on(flow([look,ask,reply])),again=m=>R.F.turn(a,m,{again:true});
 assert.equal(await R.F.turn(a,msg('1')),'held');await R.boot();assert.equal((await R.store.openRuns())[0].turn,'held');assert.equal(await again(msg('1')),'held');
 // the engine asks about one we never heard of: its flow starts now
 assert.equal(await again(msg('2',{contact:'62822'})),'held');assert.equal((await R.store.openRuns()).length,2);
 out=false;R.clock.add=6*60e3;await until(async()=>{await R.F.tick();return (await R.store.openRuns()).filter(r=>r.state==='asked').length===2});assert.equal(await again(msg('2',{contact:'62822'})),'flow');
 const S=await app(t,{complete:async()=>{throw Error('model')}}),two=await S.on(flow([write,{...ask,show:'a5.reply'},{...reply,text:'{a4.text}'}])),ask2=()=>S.F.turn(a,msg('1'),{again:true});
 assert.equal(await S.F.turn(a,msg('1')),'held');await until(async()=>(await S.store.runs(two,{limit:1}))[0]?.state==='failed');assert.equal(await ask2(),'held');
 const run=(await S.view(two)).held[0].run;assert.equal((await S.post('/ui/flows/'+two+'/runs/'+run+'/give')).status,200);assert.equal(await ask2(),'agent');
 assert.equal((await S.view(two)).held,undefined);assert.equal((await S.store.getRun(two,run)).turn,'agent','also when it is tried again later, there is no second answer')});

test('when the engine no longer has a message that was not for the flow, you hear that nobody answered',async t=>{
 let out=true;const R=await app(t,{google:async()=>out?{status:401,json:{ok:false,error:'Sign in again'}}:'A:B (2 rows):\n[["Name","Phone"],["Ann","62811"]]'}),id=await R.on(flow([look,known,ask,reply]));
 assert.equal(await R.F.turn(a,msg('1')),'held');assert.equal((await R.view(id)).held[0].give,true);
 out=false;R.clock.add=6*60e3;assert.equal((await R.view(id)).held[0].give,false);const run=(await R.view(id)).held[0].run;assert.equal((await R.post('/ui/flows/'+id+'/runs/'+run+'/give')).status,409);
 await until(async()=>{await R.F.tick();return (await R.bell()).some(q=>/A message has no answer yet/.test(q))});assert.equal(R.sent.length,0);assert.ok(R.told.every(x=>x[2]==='telegram'&&x[4]==='27'),'only you hear that the sheet is signed out')});

test('a flow that says nobody answers keeps the agent silent, also while its sheet is signed out',async t=>{
 let out=false;const R=await app(t,{google:async()=>out?{status:401,json:{ok:false,error:'Sign in again'}}:'No values in A:B.'}),row={id:'a7',do:'send',app:'google',tool:'google_sheets',args:{action:'append',spreadsheet:'s',range:'Leads!A:B',values:[['{start.name}','{start.text}']]}};
 await R.on(flow([{id:'a6',do:'if',test:{has:['start.text','measure']},then:[row,{id:'a8',do:'stop',why:'noted',silent:true}],else:[]}]));
 out=true;assert.equal(await R.F.turn(a,msg('1',{text:'Please measure my room'})),'flow');assert.equal(await R.F.turn(a,msg('2',{text:'Hello',contact:'62822'})),'agent')});

test('a reply that is no longer needed is not written either, unless something else reads it',async t=>{
 const said={...reply,text:'{a5.reply}'},asks={...ask,show:'a5.reply'},yes={...reply,text:'{a4.text}'},tell={...team,text:'Donna would say: {a5.reply}'},f=(...x)=>shaped(x),i=1;
 for(const [x,want] of [[f(look,write,said),true],[f(look,write,asks,yes),true],[f(look,write,tell,said),false],[f(look,write,{id:'a7',do:'if',test:{has:['a5.reply','Hi']},then:[said],else:[]}),false],
  [f(look,write,asks,{...team,text:'{a4.text}'}),false],[f(look,write,{id:'a7',do:'if',test:{has:['start.text','x']},then:[said],else:[]}),true]])assert.equal(onlyForReply(x.steps,i,x,'whatsapp'),want,JSON.stringify(x.steps.map(s=>s.id)));
 let out=true,wrote=0;const R=await app(t,{google:async()=>out?{status:401,json:{ok:false,error:'Sign in again'}}:'No values in A:B.',complete:async()=>{wrote++;return '{"reply":"Hi"}'}});
 const one=await R.on(flow([look,write,asks,yes]));assert.equal(await R.F.turn(a,msg('1')),'held');assert.equal((await R.post('/ui/flows/'+one+'/runs/'+(await R.view(one)).held[0].run+'/give')).status,200);
 out=false;R.clock.add=6*60e3;await R.F.tick();await R.F.tick();await until(async()=>!(await R.store.openRuns()).length);
 assert.equal(wrote,0);assert.equal(R.replies(),0);const run=(await R.store.runs(one,{limit:1}))[0];assert.equal(run.state,'skipped');assert.equal(run.tokens,0);assert.equal(run.why,'The agent answered, so this flow did not write back.')});

test('a slow sheet: after the limit the agent answers, the rest of the flow goes on, also through a restart',async t=>{
 const gate=Promise.withResolvers(),R=await app(t,{google:async()=>{await gate.promise;return 'No values in A:B.'},turn:{limit:150,long:300}});
 await R.on(flow([look,known,team,reply]));
 const t0=Date.now();assert.equal(await R.F.turn(a,msg('1')),'agent');assert.ok(Date.now()-t0>=140&&Date.now()-t0<3000);
 assert.equal((await R.store.openRuns())[0].turn,'agent','kept on disk');gate.resolve();await until(()=>R.sent.length===1);
 await until(async()=>!(await R.store.openRuns()).length);assert.equal(R.replies(),0)});

test('an agent step may take longer than a look, and a model that fails leaves the message to the agent',async t=>{
 let fail=false;const R=await app(t,{turn:{limit:80,long:2000},complete:async()=>{await delay(250);if(fail)throw Error('model');return '{"reply":"Hi"}'}});
 await R.on(flow([write,{...reply,text:'{a5.reply}'}]));
 assert.equal(await R.F.turn(a,msg('1')),'flow');await until(()=>R.replies()===1);
 fail=true;assert.equal(await R.F.turn(a,msg('2')),'agent')});

test('aqeelOS stops in the middle: what was not decided is the agent’s, what you were asked about stays yours',async t=>{
 const gate=Promise.withResolvers(),R=await app(t,{google:()=>gate.promise}),there={platform:'telegram'};t.after(()=>gate.resolve('No values in A:B.'));const slow=await R.on(flow([look,reply])),asked=await R.on(flow([ask,{...reply,app:'telegram'}],[{...start,...there}]));
 void R.F.turn(a,msg('1'));void R.F.turn(a,msg('1',there));await until(async()=>(await R.store.openRuns()).some(r=>r.state==='asked'));
 const S=createFlowStore({DATA:R.DATA,now:Date.now,log(){}});void R.boot();   // it goes on with the slow sheet, so it is not waited for
 const runs=await until(async()=>{const l=await S.openRuns();return l.some(r=>r.turn)&&l});assert.equal(runs.find(r=>r.flow===slow).turn,'agent');assert.equal(runs.find(r=>r.flow===asked).turn,undefined)});

test('a customer line asks without waiting, for this customer and this message only',async t=>{
 const gate=Promise.withResolvers(),R=await app(t,{google:async()=>{await gate.promise;return 'No values in A:B.'}}),ask=(contact,since,last)=>R.line(a,contact,since,last);
 const t0=Date.now()-50;assert.equal(await ask('62811',t0),'agent');await R.on(flow([look,known,reply]));
 await R.F.event(a,{type:'message.in',data:msg('1')});assert.equal(await ask('62811',t0),'wait');assert.equal(await ask('62899',t0),'agent');assert.equal(await ask('62811',Date.now()+5000),'agent');
 gate.resolve();await until(()=>R.replies()===1);assert.equal(await ask('62811',t0),'flow','also when the run has ended');
 const slow=Promise.withResolvers(),S=await app(t,{google:()=>slow.promise});t.after(()=>slow.resolve('No values in A:B.'));await S.on(flow([look,reply]));await S.F.event(a,{type:'message.in',data:msg('1')});
 assert.equal(await S.F.lineTurn(a,'62811',t0,true),'agent');assert.equal((await S.store.openRuns())[0].turn,'agent')});

test('a group message starts only a flow that names the group',async t=>{
 const R=await app(t);await R.on(flow([team]));await R.on(flow([{...team,text:'in the group'}],[{...start,chat:'g1'}]));
 await R.F.message(a,msg('1',{chat:'g1',group:true}));await until(()=>R.sent.length);await R.F.tick();assert.deepEqual(R.sent.map(x=>x[3]),['in the group']);
 await R.F.message(a,msg('2',{chat:'g2',group:true}));await R.F.tick();assert.equal(R.sent.length,1)});

test('the local address: with hold the answer, without it what it always said, and never for a stranger',async()=>{
 const seen=[],flows={turn:async(...x)=>{seen.push(['turn',...x]);return 'flow'},hear:async(...x)=>{seen.push(['hear',...x]);return true}};
 const handle=createHooksRoutes({flows,agentLive:{keyOk:async k=>k==='good',homes:async()=>[a]},readBody:async r=>JSON.stringify(r.b),send:(r,s,b)=>Object.assign(r,{s,b})});
 const call=async(b,ip='127.0.0.1')=>{const r={};await handle({method:'POST',headers:{},socket:{remoteAddress:ip},b},r,'/agent-live/flow',new URL('http://x/agent-live/flow'));return r};
 assert.deepEqual((await call({key:'good',agent:a,hold:true,data:{id:'1'}})).b,{answer:'flow'});
 assert.deepEqual((await call({key:'good',agent:a,data:{id:'1'}})).b,{taken:true});
 assert.equal((await call({key:'bad',agent:a,hold:true})).s,403);assert.equal((await call({key:'good',agent:a,hold:true},'10.0.0.9')).s,403);assert.equal(seen.length,2)});

test('one flow answers on every channel, where the person wrote, and the agent is silent there',async t=>{
 const R=await app(t);await R.on({name:'Night',starts:[{id:'s1',on:'event',event:'message.in'}],steps:[{id:'a1',do:'send',app:'reply',text:'We open at nine, {start.name}'}]});
 assert.deepEqual(await R.held(),{donna:['*']});
 for(const [i,platform] of ['whatsapp','telegram','instagram'].entries()){
  assert.equal(await R.F.turn(a,msg('r'+i,{platform})),'flow',platform);await until(()=>R.sent.length===i+1);assert.equal(R.sent[i][2],platform);assert.equal(R.sent[i][3],'We open at nine, Pat')}
 await until(async()=>!(await R.store.openRuns()).length);
 const runs=await R.store.runs((await R.store.list())[0].id,{limit:3});assert.deepEqual(runs.map(r=>r.steps.a1.app).sort(),['instagram','telegram','whatsapp'])});

test('of two flows that could answer, the one that goes first does, however slow it is, and the order is yours',async t=>{
 const gate={p:Promise.withResolvers()},row='A:B (2 rows):\n[["Name","Phone"],["Ann","62899"]]';let wrote=0;
 const R=await app(t,{google:async()=>{await gate.p.promise;return row},complete:async()=>{wrote++;return '{"reply":"Price"}'}}),said=()=>R.sent.map(x=>x[3]),ended=()=>until(async()=>!(await R.store.openRuns()).length);
 const slow=await R.on({...flow([look,known,{...reply,text:'Sorry {start.name}'}]),name:'Complaints'}),quick=await R.on({...flow([{...team,text:'seen'},write,{...reply,text:'{a5.reply}'}]),name:'Prices'});
 const orders=async id=>(await R.view(id)).risks.filter(x=>['double','order'].includes(x.kind)).map(x=>x.label);
 assert.deepEqual([await orders(slow),await orders(quick)],[['Goes first here, before “Prices”'],['“Complaints” goes first here']]);
 // the quick one does the rest of its work, and spends nothing on a reply that may not be needed
 const one=R.F.turn(a,msg('1'));await until(()=>said().includes('seen'));void R.F.tick();await delay(60);assert.deepEqual([said(),wrote],[['seen'],0]);
 const [waits]=(await R.store.openRuns()).filter(r=>r.flow===quick);assert.match(waits.why,/^It waits for “Complaints”, which goes first/);
 gate.p.resolve();assert.equal(await one,'flow');await ended();assert.deepEqual([said(),wrote],[['seen','Sorry Pat'],0]);assert.match((await R.store.runs(quick,{limit:1}))[0].why,/Another flow answered/);
 // what the first one has nothing to say to goes to the next
 assert.equal(await R.F.turn(a,msg('2',{contact:'62899',name:'Ann'})),'flow');await ended();assert.deepEqual([said().slice(2),wrote],[['seen','Price'],1]);
 // put first, the quick one answers everybody
 assert.equal((await R.post('/ui/flows/'+quick+'/first')).status,200);assert.deepEqual([await orders(slow),await orders(quick)],[['“Prices” goes first here'],['Goes first here, before “Complaints”']]);
 assert.equal(await R.F.turn(a,msg('3')),'flow');await ended();assert.deepEqual(said().slice(4),['seen','Price'])});

test('a flow that goes first and is slow loses its turn, one that asks you first does not',async t=>{
 for(const careful of [false,true]){
  const gate=Promise.withResolvers(),R=await app(t,{google:async()=>{await gate.promise;return 'No values in A:B.'},turn:{limit:60,long:80}}),said=()=>R.sent.filter(x=>x[2]==='whatsapp').map(x=>x[3]);
  const first=await R.on({...flow(careful?[look,ask,{...reply,text:'{a4.text}'}]:[look,{...reply,text:'Slow'}]),name:'First'});await R.on({...flow([{...reply,text:'Quick'}]),name:'Second'});
  const got=await R.F.turn(a,msg('1'));R.clock.add=121e3;void R.F.tick();
  if(!careful){assert.equal(got,'flow');await until(()=>said().length);gate.resolve();await until(async()=>!(await R.store.openRuns()).length);assert.deepEqual(said(),['Quick']);continue}
  await delay(80);assert.equal(got,'held');assert.deepEqual(said(),[]);gate.resolve();
  const q=await until(async()=>(await R.view(first)).asks[0]);assert.equal(said().length,0);
  await R.post('/ui/flows/'+first+'/runs/'+q.run+'/answer',{step:q.step,choice:'yes',text:'Yours'});await until(async()=>!(await R.store.openRuns()).length);assert.deepEqual(said(),['Yours'])}});

test('you let the agent answer: the flow that stood in line behind does not answer as well, also after a restart',async t=>{
 for(const again of [false,true]){
  const R=await app(t,{google:async()=>({status:401,json:{ok:false,error:'Sign in again'}})}),first=await R.on({...flow([look,ask,{...reply,text:'{a4.text}'}]),name:'First'}),second=await R.on({...flow([{...reply,text:'Quick'}]),name:'Second'});
  assert.equal(await R.F.turn(a,msg('1')),'held');if(again){await R.boot();assert.equal(await R.F.turn(a,msg('1'),{again:true}),'held')}
  await R.F.tick();assert.equal(R.replies(),0);const [x]=(await R.view(first)).held;assert.equal((await R.post('/ui/flows/'+first+'/runs/'+x.run+'/give')).status,200);
  assert.equal(await R.F.turn(a,msg('1'),{again:true}),'agent');await R.F.tick();await until(async()=>!(await R.store.openRuns()).some(r=>r.flow===second));assert.equal(R.replies(),0)}});

test('turning on a second flow that answers the same people says so first',async t=>{
 const R=await app(t),view=async id=>{const url=new URL('/ui/flows/'+id,'https://x'),x={};await R.F.routes({method:'GET',headers:{'x-hui':'1'}},x,url.pathname,url,{id:'owner'});assert.equal(x.status,200);return x.body.risks};
 const draft=async f=>JSON.parse((await R.F.say.call(a,{action:'draft',flow:f},{chat:'c'})).text).flow;
 const one=await R.on({...flow([reply]),name:'Prices'});assert.deepEqual((await view(one)).filter(x=>x.kind==='double'),[]);
 const two=await draft({...flow([reply]),name:'Night'}),hit=(await view(two)).find(x=>/Prices/.test(x.text));
 assert.deepEqual([hit.at,hit.kind],['s1','double']);assert.equal(hit.first,true);assert.match(hit.text,/^“Prices” also answers here and goes first\. This flow writes back only to messages that one does not answer$/);
 const every=await draft({name:'All',starts:[{id:'s1',on:'event',event:'message.in'}],steps:[{id:'a1',do:'send',app:'reply',text:'Hi'}]});assert.ok((await view(every)).some(x=>/Prices/.test(x.text)));
 for(const other of [flow([{...reply,app:'telegram'}],[{...start,platform:'telegram'}]),flow([look,team]),flow([reply],[{...start,chat:'g1'}])])assert.ok(!(await view(await draft(other))).some(x=>/Prices/.test(x.text)));
 await R.off(one);assert.ok(!(await view(two)).some(x=>/Prices/.test(x.text)))});

test('the counts stay with the step when a flow is written again with other numbers',async t=>{
 const R=await app(t),view=async id=>{const url=new URL('/ui/flows/'+id,'https://x'),x={};await R.F.routes({method:'GET',headers:{'x-hui':'1'}},x,url.pathname,url,{id:'owner'});return x.body.at};
 const id=await R.on(flow([look,reply]));for(const n of ['1','2']){assert.equal(await R.F.turn(a,msg(n,{contact:'6281'+n})),'flow')}
 await until(()=>R.replies()===2);await until(async()=>!(await R.store.openRuns()).length);assert.deepEqual(await view(id),{s1:{text:'2 times'},a1:{text:'2 times'},a9:{text:'2 times'}});
 const again=await R.F.say.call(a,{action:'draft',id,flow:flow([look,{...team,id:'a9'},{...reply,id:'a2'}])},{chat:'c'});assert.equal(again.isError,false,again.text);
 assert.deepEqual(await view(id),{s1:{text:'2 times'},a1:{text:'2 times'},a2:{text:'2 times'}})});

test('one step that decides and writes: another message ends quietly and the agent answers it, and an empty reply is never shown to you',async t=>{
 let out;const R=await app(t,{complete:async()=>JSON.stringify(out)}),both={...write,gives:{kind:{type:'choice',options:['price','other']},reply:{type:'text'}}},when={id:'a6',do:'if',test:{eq:['a5.kind','price']},then:[{...ask,show:'a5.reply'},{...reply,text:'{a4.text}'}],else:[{id:'a7',do:'stop',why:'something else'}]};
 const id=await R.on(flow([both,when])),last=()=>R.store.runs(id,{limit:1}).then(l=>l[0]);
 out={kind:'other',reply:''};assert.notEqual((await R.F.turn(a,msg('1',{text:'Thanks!'})))?.answer,'flow');await until(async()=>(await last())?.state==='silent');
 // a price question without a reply: no question without its text, and it says which value
 out={kind:'price',reply:''};await R.F.turn(a,msg('2',{chat:'c2',contact:'62812',text:'Price?'}));await until(async()=>['failed','asked'].includes((await last())?.state)||(await R.store.openRuns()).some(r=>r.state==='asked'));
 const r=await last();assert.equal(r.state,'failed');assert.match(r.steps.a4.error,/not complete/);assert.equal(R.sent.length,0)});
