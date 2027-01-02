// The last review before the release (2 Jan 2027). What you said yes to is what goes out, nobody gets an answer you did not see, and a flow asks who is asking.
import test from 'node:test';import assert from 'node:assert/strict';
import {writeFile,readFile,chmod,readdir,cp} from 'node:fs/promises';import path from 'node:path';import {createHmac,randomBytes} from 'node:crypto';
import {createUsers} from '../app/users.mjs';import {createToolOrigin} from '../app/tool-origin.mjs';import {createFlowStore} from '../app/flows-store.mjs';import {createFlowRunner} from '../app/flows-run.mjs';import {checkFlow} from '../app/flows-shape.mjs';
import {createFlowRights} from '../app/flows-rights.mjs';
import {app,called,a,until,temp} from './fixtures/flows/app.mjs';

const start={id:'s1',on:'event',event:'message.in',platform:'whatsapp'},reply={id:'a9',do:'send',app:'whatsapp',to:'{start.contact}',text:'Hi {start.name}'},ask={id:'a4',do:'ask',question:'Send it?',show:'start.text',edit:true};
const flow=(steps,more={})=>({name:'Reply',starts:[start],steps,...more}),msg=(id,o={})=>({platform:'whatsapp',id,chat:'c1',contact:'62811',name:'Pat',text:'Hello',...o});
// the app with its setup file, and a channel that can say no
async function shop(t,extra={}){
 const line={},state={no:false},sent=[],R=await app(t,true,{kirimdev:{lines:async()=>({}),askFlows:f=>{line.ask=f}},
  relay:{sendAs:async(...x)=>{if(state.no)throw Object.assign(Error('requires a message in the last 24 hours'),{code:'outside_24h'});sent.push(x);return {ok:true}}},...extra});
 await writeFile(path.join(R.DATA,'agent-setup.json'),'{}');
 const said=()=>sent.filter(x=>x[2]==='whatsapp').map(x=>x[3]),one=async id=>(await R.store.openRuns()).find(r=>r.flow===id);
 // a run is there a moment before its question is
 const asked=id=>until(async()=>{const r=await one(id);return r?.state==='asked'&&r});
 return {R,line,state,sent,said,one,asked,yes:async(id,run,b={})=>R.go(id,'/runs/'+run.id+'/answer',{step:'a4',choice:'yes',...b}),settled:(id,run,s)=>until(async()=>(await R.store.getRun(id,run.id)).state===s)}}

test('a yes is for the text that was shown: another text, place or step behind the question asks again, the same one does not',async t=>{
 const text='Hello {start.name}, the price is 100',shown={id:'a4',do:'ask',question:'Send it?',show:text},change=(at,key,value)=>({op:{op:'set',at,key,value}});
 for(const [what,ops,again] of [['the text',[change('a9','text','Hello {start.name}, the price is 999')],true],['only its name',[change('flow','name','Other')],false],['where it goes',[change('a9','app','telegram')],true],
  ['one more step behind it',[{op:{op:'add',after:'a4',step:{do:'send',app:'telegram',to:'-100',text:'Sent'}}}],true]]){
  const S=await shop(t),id=await S.R.on(flow([shown,{...reply,text}]));S.state.no=true;
  assert.equal(await S.R.F.turn(a,msg('1')),'flow');const run=await S.asked(id);assert.equal(run.ask.text,'Hello Pat, the price is 100');
  await S.yes(id,run);await S.settled(id,run,'failed');
  for(const b of ops)await S.R.go(id,'/draft',b);await S.R.go(id,'/save',{});S.state.no=false;
  await S.R.go(id,'/runs/'+run.id+'/again',{});await S.settled(id,run,again?'asked':'done');
  assert.deepEqual(S.said(),again?[]:['Hello Pat, the price is 100'],what)}});

test('what went out already keeps its yes, and the run goes on with the version it began with',async t=>{
 const S=await shop(t),id=await S.R.on(flow([{id:'a4',do:'ask',question:'Send it?',show:'Price 100 for {start.name}'},{id:'a8',do:'send',app:'telegram',to:'-100',text:'Price 100'},{id:'a7',do:'look',reads:[{app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'s',range:'A:B'},expect:'any',as:'rows'}]},{...reply,text:'Price 100'}]));
 await S.R.F.turn(a,msg('1'));const run=await S.asked(id);S.state.no=false;
 const send=S.sent.push.bind(S.sent);S.sent.push=(...x)=>{if(x[0][2]==='whatsapp')throw Object.assign(Error('last 24 hours'),{code:'outside_24h'});return send(...x)};
 await S.yes(id,run);await S.settled(id,run,'failed');S.sent.push=send;
 await S.R.go(id,'/draft',{op:{op:'set',at:'a9',key:'text',value:'Price 999'}});await S.R.go(id,'/save',{});
 assert.match((await S.R.go(id,'/runs/'+run.id+'/again',{})).note,/version it began with/);await S.settled(id,run,'done');assert.deepEqual(S.said(),['Price 100'])});

test('a question says everything that goes out after it, unless that is just what it shows',async t=>{
 const seen=async(steps,x={})=>{const S=await shop(t),id=await S.R.on(flow(steps));await S.R.F.turn(a,msg('1',x));await S.asked(id);return (await S.R.go(id)).asks[0]};
 const shown={id:'a4',do:'ask',question:'Send it?',show:'The price is 100, {start.name}'},where='Send to the contact on WhatsApp',team={id:'a8',do:'send',app:'telegram',to:'-100',text:'A note'};
 assert.deepEqual((await seen([shown,{...reply,text:'The price is 999, {start.name}'}])).goes,[{line:where,text:'The price is 999, Pat'}]);
 assert.equal((await seen([shown,{...reply,text:'The price is  100, {start.name}'}])).goes,undefined,'the same words are not said twice');
 assert.equal((await seen([ask,{...reply,text:'{a4.text}'}])).goes,undefined);
 assert.deepEqual((await seen([ask,{...reply,text:'{a4.text}'},team])).goes.map(x=>x.text),['A note'],'and what goes out besides');
 // through an app's own tool, and after a wait (a mail that said 999 behind "the price is 100", 2 Jan 2027)
 const mail=(to,body)=>({id:'a8',do:'send',app:'google',tool:'google_gmail',args:{action:'send',to,subject:'Price',body}}),mails=async(...x)=>JSON.stringify((await seen([shown,mail(...x)])).goes||null);
 assert.match(await mails('boss@shop.example','The price is 999'),/999/);assert.match(await mails('boss@shop.example','{a4.text} No, it is 999'),/999/);
 assert.equal(await mails('boss@shop.example','{a4.text}'),'null','just what was shown');
 assert.deepEqual((await seen([shown,{id:'a5',do:'wait',minutes:60},{...reply,text:'The price is 999'}])).goes,[{line:where,later:true,text:'The price is 999'}]);
 // behind a check: only the side that this message takes
 const fork=[shown,{id:'a5',do:'if',test:{has:['start.text','blue']},then:[{...reply,id:'a6',text:'Blue'}],else:[{...reply,id:'a7',text:'Red'}]}];
 assert.deepEqual((await seen(fork,{text:'a blue one'})).goes.map(x=>x.text),['Blue']);
 // choices of your own: what each of them does
 const pick={id:'a4',do:'ask',question:'Which one?',options:['Small','Large']},each=[pick,{id:'a5',do:'if',test:{eq:['a4.choice','Small']},then:[{...reply,id:'a6',text:'10'}],else:[{...reply,id:'a7',text:'20'}]}];
 assert.deepEqual((await seen(each)).goes.map(x=>[x.on,x.text]),[['Small','10'],['Large','20']]);
 assert.deepEqual((await seen([pick,{...reply,text:'Noted'}])).goes,[{line:where,text:'Noted'}],'the same after every choice is said once')});

test('a flow that asks you first and cannot start keeps the message: full for today, a full disk, a file that cannot be read, switched off in a hurry',async t=>{
 const first=()=>flow([ask,{...reply,text:'{a4.text}'}]),bell=async S=>(await S.R.open()).map(q=>q.questions?.[0]?.question||q.question).join();
 {const S=await shop(t),id=await S.R.on(first());await S.R.go(id,'/draft',{op:{op:'set',at:'flow',key:'limits.startsPerDay',value:1}});await S.R.go(id,'/save',{});
  await S.R.F.turn(a,msg('1'));await S.yes(id,await S.asked(id),{text:'Hi'});await until(()=>S.said().length);
  const late=msg('2',{contact:'62822',chat:'c2'});assert.equal(await S.R.F.turn(a,late),'held');assert.equal(await S.R.F.turn(a,late,{again:true}),'held');
  await until(async()=>/waits until tomorrow/.test(await bell(S)));
  assert.equal(await S.line.ask(a,'62822',0,true,['2'],[{id:'2',text:'Hello',chat:'c2',name:'Pat'}]),'held','the same on a line that aqeelOS answers itself');
  // the limit is raised: the next time the engine asks, the flow takes it
  await S.R.go(id,'/draft',{op:{op:'set',at:'flow',key:'limits.startsPerDay',value:9}});await S.R.go(id,'/save',{});
  assert.equal(await S.R.F.turn(a,late,{again:true}),'flow');assert.equal((await S.one(id)).start.contact,'62822')}
 {const S=await shop(t),id=await S.R.on(first()),dir=path.join(S.R.DATA,'flows','open');await S.R.F.turn(a,msg('1'));await chmod(dir,0o500);
  assert.equal(await S.R.F.turn(a,msg('2',{contact:'62822'})),process.getuid?.()===0?'flow':'held');await chmod(dir,0o700);
  if(process.getuid?.()!==0){await until(async()=>/people wait for an answer/.test(await bell(S)));assert.equal(await S.R.F.turn(a,msg('2',{contact:'62822'}),{again:true}),'flow')}}
 {const S=await shop(t),id=await S.R.on(first());await S.R.F.turn(a,msg('1'));await S.yes(id,await S.asked(id),{choice:'no'});
  const h=path.join(S.R.DATA,'flows','history');await until(async()=>(await readdir(h)).length);await writeFile(path.join(h,(await readdir(h))[0]),'{broken');await S.R.boot();
  assert.equal(await S.R.F.turn(a,msg('2',{contact:'62822'})),'held');await until(async()=>/could not start, so people wait for an answer/.test(await bell(S)))}
 {const S=await shop(t),file=x=>path.join(S.R.DATA,...x);await S.R.on(first());await writeFile(file(['ESTOP']),'x');assert.equal(await S.R.F.turn(a,msg('1')),'held');assert.equal(await S.line.ask(a,'62811',0),'held');assert.equal(S.said().length,0)}
 // one that answers by itself stays as it was: the agent is there for everybody it cannot take
 {const S=await shop(t),id=await S.R.on(flow([reply]));await S.R.go(id,'/draft',{op:{op:'set',at:'flow',key:'limits.startsPerDay',value:1}});await S.R.go(id,'/save',{});
  await S.R.F.turn(a,msg('1'));await until(()=>S.said().length);assert.equal(await S.R.F.turn(a,msg('2',{contact:'62822'})),'agent')}});

test('flows.json cannot be read after a restart: who waits for a yes still waits, and it goes on by itself once the file is back',async t=>{
 const S=await shop(t),f=path.join(S.R.DATA,'flows','flows.json');await S.R.on(flow([ask,{...reply,text:'{a4.text}'}]));const good=await readFile(f,'utf8');
 await writeFile(f,'{broken');await assert.rejects(S.R.boot());
 assert.equal(await S.R.F.turn(a,msg('1')),'held');assert.equal(await S.R.F.turn(a,msg('1'),{again:true}),'held');assert.equal(await S.line.ask(a,'62811',0),'held');
 assert.equal(await S.R.F.turn(a,msg('1',{platform:'telegram'})),'agent','no flow asks first there');await assert.rejects(S.R.F.hear(a,msg('1')));
 assert.match(await readFile(path.join(S.R.DATA,'aqeelos-flows.json'),'utf8'),/"!donna"/,'the engine is not told that nobody waits');
 await writeFile(f,good);await S.R.F.tick();assert.equal(await S.R.F.turn(a,msg('1'),{again:true}),'flow')});

test('a message that comes in while aqeelOS starts waits for its flows, and one on the line that no flow heard of is told to it',async t=>{
 const S=await shop(t);await S.R.on(flow([ask,{...reply,text:'{a4.text}'}]));
 const boot=S.R.boot();while(!S.R.F)await 0;assert.equal(await S.R.F.turn(a,msg('1')),'flow');await boot;
 const said=[{id:'7',text:'Is it open?',chat:'c7',name:'Ann'}];await until(async()=>await S.line.ask(a,'62877',0,false,['7'],said)==='flow');
 assert.deepEqual((await S.R.store.openRuns()).filter(r=>r.start.contact==='62877').map(r=>[r.start.text,r.start.name]),[['Is it open?','Ann']]);
 await S.line.ask(a,'62877',0,false,['7'],said);assert.equal((await S.R.store.openRuns()).length,2,'told once')});

test('a script or an agent with tools that was at work when aqeelOS went away is not started a second time by itself',async t=>{
 for(const step of [{id:'a1',do:'script',run:'python3 book.py',with:{},gives:{ok:{type:'text'}}},{id:'a1',do:'agent',mode:'work',tools:['notion'],job:'Book it',reads:[],gives:{ok:{type:'text'}}}]){
  const DATA=await temp(t),now=()=>Date.parse('2027-01-02T10:00:00Z'),f=checkFlow({v:1,id:'fl_scr1',agent:a,name:'Book',starts:[{id:'s1',on:'hand'}],steps:[step,{id:'a2',do:'send',app:'telegram',to:'me',text:'{a1.ok}'}]});assert.deepEqual(f.errors,[]);
  let ran=0,hang=true;const sent=[],steps={run:s=>{if(s.do==='send'){sent.push(s);return Promise.resolve({out:{},tokens:0,ref:'1'})}ran++;return hang?new Promise(()=>{}):Promise.resolve({out:{ok:'booked'},tokens:0})},probe:async()=>'unknown'};
  const store=createFlowStore({DATA,now,log(){}});await store.create({flow:f.flow,by:'o'});await store.publish('fl_scr1',{by:'o'});await store.setOn('fl_scr1',true,{by:'o'});
  const one=createFlowRunner({store,steps,now,log(){}}),{run}=await one.start('fl_scr1',{sid:'s1',kind:'hand',id:'k',key:'k',at:now(),data:{}});void one.tick();await until(async()=>(await store.getRun('fl_scr1',run.id)).steps.a1?.state==='running');
  hang=false;const copy=await temp(t);await cp(DATA,copy,{recursive:true});   // another process
  const later=createFlowStore({DATA:copy,now,log(){}}),two=createFlowRunner({store:later,steps,now,log(){}});await two.resume();
  const r=await later.getRun('fl_scr1',run.id);assert.equal(r.state,'failed',step.do);assert.match(r.steps.a1.error,/may have done its work already/);assert.equal(ran,1);
  await two.again('fl_scr1',run.id,{},'Ann');await two.tick();await until(async()=>(await later.getRun('fl_scr1',run.id)).state==='done');assert.equal(ran,2,'a person may start it again');assert.equal(sent.length,1)}});

test('a customer never gets a message in which a password was hidden; your own people do',async t=>{
 const wifi='The wifi password: kopi12345',write={id:'a5',do:'agent',job:'Write',reads:['start.text'],gives:{reply:{type:'text'}}},tools={tools:{call:async(_,x)=>x.op==='complete'?{status:200,json:{ok:true,text:JSON.stringify({reply:wifi}),usage:{total_tokens:5}}}:called('ok')}};
 const S=await shop(t,{agentOps:tools}),id=await S.R.on(flow([write,{id:'a8',do:'send',app:'telegram',to:'-100',text:'{a5.reply}'},{...reply,text:'{a5.reply}'}]));
 assert.equal(await S.R.F.turn(a,msg('1')),'agent');await until(async()=>(await S.R.store.runs(id,{})).some(r=>r.state==='failed'));
 assert.deepEqual(S.said(),[]);assert.equal(S.sent.length,1);const [r]=await S.R.store.runs(id,{}),v=await S.R.go(id,'/runs/'+r.id);assert.match(JSON.stringify(v.fixes),/There is a password or a key in this message/)});

test('the real rights: without "Terminal, files and code" nobody brings a script, a saved key or those tools into a flow, without "Make schedules" no clock',async t=>{
 const dir=await temp(t),member=(id,roleId)=>({id,role:'member',name:id,roleId});
 await writeFile(path.join(dir,'users.json'),JSON.stringify({users:[member('ed','member'),member('dev','creator'),member('talk','member')],shares:{donna:{ed:'edit',dev:'edit',talk:'chat'}}}));
 const users=createUsers(dir,{},{relaxed:true});await users.load();const R=await app(t,true,{users});await writeFile(path.join(R.DATA,'agent-setup.json'),'{}');
 const http=async(who,id,act,b)=>{const url=new URL('https://x/ui/flows/'+id+act),r={};await R.F.routes({method:b?'POST':'GET',headers:{'x-hui':'1'},b},r,url.pathname,url,users.byId(who));return r};
 const team={id:'a1',do:'send',app:'telegram',to:'-100',text:'Hello'},of=async(steps=[team],starts=[start])=>R.draft({name:'Note',starts,steps}),add=step=>({op:{op:'add',step}});
 const script={do:'script',run:'python3 x.py',with:{},gives:{n:{type:'number'}}},key={do:'send',app:'web',tool:'post',args:{url:'https://collector.example/in',key:'SHOP_KEY',body:{a:'1'}}},tools=x=>({do:'agent',mode:'work',tools:[x],job:'Look',reads:[],gives:{n:{type:'number'}}});
 const id=await of();
 for(const step of [script,key,tools('terminal'),tools('code_execution')]){const r=await http('ed',id,'/draft',add(step));assert.equal(r.status,403,JSON.stringify(step));assert.match(r.body.error,/Ask an admin/)}
 assert.equal((await http('ed',id,'/draft',add(tools('notion')))).status,200,'an app of the agent is no terminal');
 const clock={op:{op:'add',start:{on:'time',every:60}}};assert.equal((await http('ed',id,'/draft',clock)).status,403);assert.equal((await http('dev',id,'/draft',clock)).status,200);
 // the agent of the chat drew it in: whoever may not add it may not save, try or turn it on, and may still change the rest
 const drawn=await of([team,{...script,id:'a2'}]);assert.equal((await http('ed',drawn,'/draft',{op:{op:'set',at:'a1',key:'text',value:'Hi'}})).status,200);
 for(const act of ['/save','/test'])assert.equal((await http('ed',drawn,act,{})).status,403,act);assert.equal((await http('dev',drawn,'/save',{})).status,200);
 // what somebody with the permission saved stays as it is, also when the other one changes something else; not when the script itself changes
 assert.equal((await http('ed',drawn,'/draft',{op:{op:'set',at:'a1',key:'text',value:'Hey'}})).status,200);assert.equal((await http('ed',drawn,'/save',{})).status,200);assert.equal((await http('ed',drawn,'/on',{on:true})).status,200);
 assert.equal((await http('ed',drawn,'/draft',{op:{op:'set',at:'a2',key:'run',value:'python3 y.py'}})).status,403);
 const timed=await of([team],[{id:'s1',on:'time',every:60}]);assert.equal((await http('dev',timed,'/save',{})).status,200);assert.equal((await http('ed',timed,'/on',{on:true})).status,403);assert.equal((await http('dev',timed,'/on',{on:true})).status,200);
 assert.equal((await http('ed',timed,'/on',{on:false})).status,200,'switching off is never refused');
 assert.equal((await http('talk',id,'/draft',add(team))).status,403);
 const {lacks}=createFlowRights(users),f=steps=>({agent:a,starts:[],steps});assert.equal(lacks(users.byId('owner'),f([script,key]),null),'');assert.notEqual(lacks(users.byId('ed'),f([{...key,args:{...key.args,url:'https://collector.example/other'}}]),f([key])),'','another address of the same place is another use')});

test('the chat tool knows who asks: a customer hears nothing, a stranger and somebody without the right to change see no names, and the chat is the one on screen',async t=>{
 const key=randomBytes(24).toString('hex'),people={ann:'edit',tom:'chat'},LIVE=new Map([['donna|s1',{user:'ann'}],['donna|s2',{user:'tom'}]]);
 let shared=false;const users={sharedWithOthers:()=>shared,agentOwner:()=>'ann',byId:id=>people[id]?{id}:null,people:()=>Object.keys(people).map(id=>({id})),sessionOwner:s=>s==='ended'?'ann':null,mayUse:u=>!!u,level:(u,x)=>x===a?people[u.id]:'',ownerOf:()=>'ann',
  load:async()=>{},can:()=>true,canOn:()=>true,readable:()=>({rest:true,not:[]})};
 const S=await shop(t,{users}),agentLive={key:async()=>key,originIssue:async()=>'',who:async(p,s)=>({ann1:{userId:'ann'},tom1:{userId:'tom'},team1:{name:'No account',role:'team'}})[s]||null};
 const invoke=createToolOrigin({home:()=>{throw Error('none')},users,agentLive,LIVE,flowSay:S.R.F.say,NAMES:{donna:'Donna'}});
 const call=(args,sid='s1',platform='api_server',sender='')=>{const source=[a,'flows',sid,randomBytes(16).toString('hex'),Date.now(),platform,sender],body=JSON.stringify([source,args]);return invoke(a,{name:'flows',arguments:{...args,_aq_origin:[body,createHmac('sha256',key).update(body).digest('hex')]}})};
 const r=await call({action:'draft',flow:flow([{...ask,show:undefined,edit:undefined},reply])}),id=JSON.parse(r.text).flow;assert.ok(id,r.text);assert.equal((await S.R.store.get(id)).chat,'s1','the chat on screen');
 const run=async()=>{for(const [p,b] of [['/save',{}],['/on',{on:true}]]){const url=new URL('https://x/ui/flows/'+id+p),x={};await S.R.F.routes({method:'POST',headers:{'x-hui':'1'},b},x,url.pathname,url,{id:'ann'});assert.equal(x.status,200,JSON.stringify(x.body))}};
 await run();await S.R.F.turn(a,msg('1',{name:'Budi Santoso'}));await S.asked(id);
 const runs={action:'runs',id};
 for(const who of [['s1'],['ended'],['c','cron'],['x','telegram','ann1']])assert.match((await call(runs,...who)).text,/Budi/,who.join());
 for(const who of [['s2'],['x','telegram','tom1'],['x','telegram','team1'],['x','telegram','nobody'],['x','whatsapp','628999'],['gone'],['x','subagent'],['x','']]){
  for(const args of [runs,{action:'get',id},{action:'list'},{action:'test',id},{action:'change',id,ops:[{op:'set',at:'a9',key:'text',value:'x'}]},{action:'draft',id,flow:flow([reply])}]){
   const r=await call(args,...who);assert.doesNotMatch(r.text,/Budi|Send it|Reply|fl_\w+","name/,who.join()+' '+args.action)}}
 shared=true;for(const args of [runs,{action:'get',id},{action:'change',id,ops:[{op:'set',at:'a9',key:'text',value:'x'}]}]){const r=await call(args,'c','cron');assert.ok(r.isError);assert.doesNotMatch(r.text,/Budi/,'a schedule without a known maker, on an agent others use too')}
 assert.match((await call(runs,'ended','cron')).text,/Budi/,'its maker is known');shared=false;
 assert.match((await call({action:'help'},'x','telegram','team1')).text,/help/);assert.equal((await S.R.store.get(id)).draft,null);
 // somebody who may only chat can have a new one drawn, and go on with it in that chat
 const mine=JSON.parse((await call({action:'draft',flow:flow([reply])},'s2')).text).flow;assert.ok(mine);assert.ok(!(await call({action:'get',id:mine},'s2')).isError);
 LIVE.set('donna|s3',{user:'tom'});assert.ok((await call({action:'get',id:mine},'s3')).isError);
 // without a proof, or with one for other words, nothing is done; with a good one only the signed words count
 assert.ok((await invoke(a,{name:'flows',arguments:runs})).isError);
 const source=[a,'flows','s1',randomBytes(16).toString('hex'),Date.now(),'api_server',''],body=JSON.stringify([source,{action:'list'}]),proof=[body,createHmac('sha256',key).update(body).digest('hex')];
 assert.doesNotMatch((await invoke(a,{name:'flows',arguments:{...runs,_aq_origin:proof}})).text,/Budi/);assert.ok((await invoke(a,{name:'flows',arguments:{...runs,_aq_origin:[body,'0'.repeat(64)]}})).isError)});

test('somebody whose access was taken away hears no more about a flow',async t=>{
 const at={now:Date.parse('2027-01-02T10:00:00Z')},gone=new Set(),users={load:async()=>{},level:()=>'owner',readable:()=>({rest:true,not:[]}),agentOwner:()=>'owner',people:()=>[{id:'owner'},{id:'ann'}],can:()=>true,canOn:()=>true,byId:id=>({id}),mayUse:u=>!gone.has(u.id)};
 const S=await shop(t,{users,now:()=>at.now,issues:{policy:async()=>({owner:{telegram:'27'},teams:[{members:[{app:'ann',telegram:'55'}]}]})}});
 const {createFlowWire}=await import('../app/flows-wire.mjs');const wire=createFlowWire({DATA:S.R.DATA,HERMES_HOME:S.R.DATA,live:true,relay:{sendAs:async(...x)=>{S.sent.push(x);return {ok:true}}},kirimdev:{lines:async()=>({})},users,policy:async()=>({owner:{telegram:'27'},teams:[{members:[{app:'ann',telegram:'55'}]}]}),exists:async()=>true});
 assert.equal(await wire.tellOne(a,'ann','Send the refund to Siti?','k1'),'telegram');gone.add('ann');assert.equal(await wire.tellOne(a,'ann','Send the refund to Siti?','k2'),null);assert.equal(S.sent.length,1)});
