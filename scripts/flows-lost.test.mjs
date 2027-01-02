// node --test scripts/flows-lost.test.mjs
// What got lost, or went out unseen, when a tester tried to break it on 2 Jan 2027: the eleventh mail of a busy hour, the rows after the limit of the day,
// a reply that broke while twenty others wrote, and the people a second check lets past you. The mailbox here is Google's own tool on a fake Gmail.
import test from 'node:test';import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';import path from 'node:path';
import {createGoogleTools} from '../app/google-tools.mjs';import {checkFlow} from '../app/flows-shape.mjs';import {pastYou,leaves} from '../app/flows-turn.mjs';
import {changesOf,pastText} from '../app/flows-words.mjs';import {nameOf} from '../app/flows-values.mjs';
import {app,called,a,until,temp} from './fixtures/flows/app.mjs';

const MIN=60e3,HOUR=60*MIN,T0=Date.parse('2027-01-02T10:00:00Z'),wrote=(platform='whatsapp')=>({on:'event',event:'message.in',platform});
const ids=steps=>{let n=0;const go=l=>l.map(s=>{const x={id:'a'+(++n),...s};if(s.do==='if'){x.then=go(s.then||[]);x.else=go(s.else||[])}return x});return go(steps)};
const tell=[{do:'send',app:'telegram',to:'me',text:'{start.id}'}],rows={on:'rows',app:'google',tool:'google_sheets',key:'Order',every:5,args:{action:'read',spreadsheet:'orders',range:'Orders!A:B'}};
const ask={do:'ask',question:'Send this?'},reply={do:'send',app:'reply',text:'Yes'},stop={do:'stop',why:'done'},yes=[ask,reply],when=(w,then,other=[])=>({do:'if',test:{has:['start.text',w]},then,else:other});
// a limit is the owner's to set, so it is set the way the owner does
const told=x=>x.includes('/#/automations/flows/');   // the message to the owner, flows-tell.mjs
const turnOn=async(R,f,perDay)=>{const id=await R.draft(f);if(perDay)await R.go(id,'/draft',{op:{op:'set',at:'flow',key:'limits.startsPerDay',value:perDay}});await R.go(id,'/save',{});await R.go(id,'/on',{on:true});return id};
const flowOf=(steps,starts=[wrote()])=>{const c=checkFlow({v:1,agent:a,name:'Prices',starts:starts.map((s,i)=>({id:'s'+(i+1),...s})),steps:ids(steps)});assert.deepEqual(c.errors,[]);return c.flow};

// query: what the search finds besides the time, by mail. Gmail itself: newest first, a page at a time, after: and before: in seconds.
async function mailbox(t,o={}){
 const clock={at:T0},now=()=>clock.at,home=await temp(t),box=[],state={out:false,reads:0};
 await writeFile(path.join(home,'google_token.json'),JSON.stringify({token:'x',account:'team@example.com',expiry:'2030-01-01T00:00:00Z'}));
 const googleTools=createGoogleTools({HERMES_HOME:home,homeOf:()=>home,now,fetchImpl:async url=>{
  const u=new URL(url),id=u.pathname.split('/').pop(),json=x=>({ok:true,status:200,json:async()=>x,text:async()=>JSON.stringify(x)});state.reads++;
  if(id!=='messages')return json({id,snippet:'Hello',payload:{headers:[{name:'From',value:'"Ayu" <ayu@example.com>'},{name:'Subject',value:'Mail '+id},{name:'Date',value:'Sat'}]}});
  const q=u.searchParams.get('q'),n=+u.searchParams.get('maxResults'),num=k=>+(new RegExp(k+':(\\d+)').exec(q)?.[1]??NaN)*1000,from=num('after')||0,to=num('before')||Infinity;
  const l=box.filter(m=>m.at>=from&&m.at<to&&(!/is:unread/.test(q)||!m.read)&&(!/label:paid/.test(q)||m.label)).sort((x,y)=>y.at-x.at);
  return json({messages:l.slice(0,n).map(({id})=>({id})),...(l.length>n?{nextPageToken:'2'}:{})})}});
 const call=async(x,q)=>{if(state.out)return {status:502,json:{ok:false,error:'invalid_grant: sign in again'}};if(q.server!=='google')return called('ok');const r=await googleTools.call(x,q.tool,q.arguments,{full:true});return {status:200,json:{ok:true,isError:!!r.isError,text:r.text,structured:null}}};
 const R=await app(t,true,{now,googleTools,agentOps:{tools:{call}}}),start=(query,more={})=>({on:'rows',app:'google',tool:'google_gmail',key:'id',every:5,args:{action:'search',query,...more}});
 const go=async(n=5)=>{clock.at+=n*MIN;await R.F.tick();await new Promise(r=>setTimeout(r,15))},got=()=>R.sent.map(x=>x[3]).filter(x=>!told(x));
 const done=async n=>{for(let i=0;got().length<n&&i<40;i++)await go(5);return got()};
 return {...R,R,box,clock,state,go,got,done,start,add:(id,at=clock.at,x={})=>box.push({id,at,...x}),boot:R.boot}}

test('sixty mails between two looks, and eighty while Google was signed out: each starts once, the oldest first',async t=>{
 const M=await mailbox(t);for(let i=0;i<30;i++)M.add('old'+i,T0-(i+1)*HOUR);
 const id=await turnOn(M.R,{name:'Mail',starts:[M.start('in:inbox')],steps:ids(tell)},1000);
 for(let i=0;i<60;i++)M.add('a'+i,T0+1000+i*4000);
 let got=await M.done(60);assert.equal(got.length,60);assert.equal(new Set(got).size,60);assert.deepEqual(got.filter(x=>x.startsWith('old')),[]);assert.equal(got[0],'a0');
 M.state.out=true;await M.go(5);for(let i=0;i<80;i++)M.add('b'+i,M.clock.at+i*10*MIN);await M.go(80*10);assert.equal(M.got().length,60);assert.equal((await M.R.go(id)).state.tone,'bad');
 M.state.out=false;M.boot&&await M.boot();got=await M.done(140);assert.equal(got.length,140);assert.equal(new Set(got).size,140);
 const reads=M.state.reads;await M.go(5);await M.go(5);assert.equal(M.got().length,140);assert.ok(M.state.reads-reads<80,'a quiet look is a small one: '+(M.state.reads-reads))});

test('reading a mail does not make an older one new, and a label that somebody puts on an old mail does start it',async t=>{
 const M=await mailbox(t);for(let i=0;i<40;i++)M.add('old'+i,T0-(i+1)*HOUR);
 await M.R.on({name:'Unread',starts:[M.start('is:unread')],steps:ids(tell)});for(const m of M.box.slice(0,30))m.read=true;
 await M.go();await M.go();assert.deepEqual(M.got(),[]);M.add('new');await M.go();assert.deepEqual(M.got(),['new']);
 const L=await mailbox(t);for(let i=0;i<5;i++)L.add('old'+i,T0-(i+1)*24*HOUR,{label:i>2});
 await L.R.on({name:'Paid',starts:[L.start('label:paid')],steps:ids(tell)});await L.go();assert.deepEqual(L.got(),[]);
 L.box[0].label=true;await L.go();assert.deepEqual(L.got(),['old0'])});

test('another search is saved: what came in for the old one since the last look still starts',async t=>{
 const M=await mailbox(t),id=await M.R.on({name:'Mail',starts:[M.start('in:inbox')],steps:ids(tell)});await M.go();
 M.clock.at+=MIN;M.add('between');M.clock.at+=MIN;await M.R.go(id,'/draft',{op:{op:'set',at:'s1',key:'args.query',value:'is:unread'}});await M.R.go(id,'/save',{});
 await until(()=>M.got().length);M.add('after',M.clock.at+1000);await M.go();await M.go();assert.deepEqual(M.got(),['between','after'])});

// a list with the rows of `list`, one flow on it
async function table(t,flow,list,perDay){
 const clock={at:T0},R=await app(t,true,{now:()=>clock.at,agentOps:{tools:{call:async(_,q)=>called('rows',q.arguments?.action==='read'?{values:[['Order','State'],...list()]}:null)}}});
 const id=await turnOn(R,{name:'Orders',steps:ids(tell),...flow},perDay),got=()=>R.sent.map(x=>x[3]).filter(x=>!told(x));
 return {R,id,got,clock,go:async(n=5)=>{clock.at+=n*MIN;await R.F.tick();await new Promise(r=>setTimeout(r,15))},save:async(key,value)=>{await R.go(id,'/draft',{op:{op:'set',at:'s1',key,value}});await R.go(id,'/save',{})}}}

test('rows over the limit of the day go on tomorrow, and the bell says so',async t=>{
 let list=[];const X=await table(t,{starts:[rows]},()=>list,20);list=Array.from({length:50},(_,i)=>['N'+i,'open']);
 for(let i=0;i<4;i++)await X.go();assert.equal(X.got().length,20);assert.match((await X.R.open()).map(q=>q.questions?.[0]?.question||q.question).join(),/reached its limit, the rest goes on tomorrow/);
 for(let day=0;day<2;day++){await X.go(24*60);for(let i=0;i<4;i++)await X.go()}assert.equal(X.got().length,50);assert.equal(new Set(X.got()).size,50)});

test('a shop that gets more messages than the limit still asks you first: a message that nothing went out for does not count',async t=>{
 const sold=[],R=await app(t,true,{wireOptions:{exists:async()=>true,config:async()=>({mcp_servers:{}}),schemas:async()=>[],turn:{limit:3000}}}),write=(id,text)=>R.F.turn(a,{id,chat:'c'+id,contact:'62811'+id,platform:'whatsapp',text});
 const id=await turnOn(R,{name:'Prices',starts:[wrote()],steps:ids([when('price',yes,[stop])])},5);
 for(let i=0;i<12;i++)sold.push(await write('1'+i,'hello'));assert.deepEqual([...new Set(sold)],['agent']);
 assert.equal(await write('99','what is the price'),'flow');assert.equal((await R.go(id)).asks.length,1)});

test('a reply that broke is still yours after thirty other messages and a restart, and you see who waits',async t=>{
 const R=await app(t,true,{agentOps:{tools:{call:async()=>{throw Error('model failed')}}},wireOptions:{exists:async()=>true,config:async()=>({mcp_servers:{}}),schemas:async()=>[],turn:{limit:3000}}});
 const msg=(id,text)=>({id,chat:'c'+id,contact:'62811'+id,platform:'whatsapp',name:'Nia',text}),first=msg('1','price?');
 const id=await R.on({name:'Prices',starts:[wrote()],steps:ids([when('price',[{do:'agent',job:'Write a reply',reads:['start.text'],gives:{text:{type:'text',max:100}}},ask,{do:'send',app:'reply',text:'{a2.text}'}],[stop])])});
 assert.equal(await R.F.turn(a,first),'held');await until(async()=>(await R.store.runs(id,{state:'failed'}))[0]);
 for(let i=0;i<30;i++)assert.equal(await R.F.turn(a,msg('5'+i,'hello')),'agent');
 assert.equal(await R.F.turn(a,first,{again:true}),'held');assert.equal((await R.go(id)).held?.[0]?.name,'Nia');
 await R.boot();assert.equal(await R.F.turn(a,first,{again:true}),'held');assert.equal(R.sent.length,0)});

test('who gets an answer without your yes: also behind a second check, on a second channel, and when the word comes from somewhere else',async t=>{
 const at=(...x)=>pastYou(flowOf(...x)).map(x=>x.at);
 assert.deepEqual(at([when('price',[...yes,stop]),when('order',yes)]),['a5'],'neither of the two');
 assert.deepEqual(at([when('price',[...yes,stop]),when('order',[...yes,stop]),when('open',[reply],[{...stop,silent:true}])]),[],'the last check answers everybody');
 assert.deepEqual(at([when('price',yes,[when('order',[reply],[])])]),['a4'],'an answer by itself on one side, none on the other');
 const two=[when('price',yes,[{do:'send',app:'telegram',to:'{start.contact}',text:'Our list'}])];for(const l of [['telegram','whatsapp'],['whatsapp','telegram']])assert.deepEqual(at(two,l.map(wrote)),['a1']);
 const ref=flowOf([when({ref:'start.name'},yes)]);assert.deepEqual(pastYou(ref).map(x=>x.kind),['rest']);assert.ok(pastText(pastYou(ref)[0],'Donna').text);
 const R=await app(t),id=await R.draft({name:'x',starts:[wrote()],steps:ids([when({ref:'start.name'},yes)])});assert.ok((await R.go(id)).lines.length)});

test('another column, "only once" or a save in the middle does not start rows a second time',async t=>{
 let list=[['A1','open'],['A2','open']];const head=[['Order','State','Second']];
 const clock={at:T0},R=await app(t,true,{now:()=>clock.at,agentOps:{tools:{call:async()=>called('rows',{values:[...head,...list]})}}}),go=async()=>{clock.at+=5*MIN;await R.F.tick();await new Promise(r=>setTimeout(r,15))};
 list=list.map(r=>[...r,'ready']);const id=await R.on({name:'Orders',starts:[{...rows,map:{text:'State'},where:{eq:['start.text','ready']}}],steps:ids(tell)});
 await R.go(id,'/draft',{op:{op:'set',at:'s1',key:'map.text',value:'Second'}});await R.go(id,'/save',{});await go();await go();assert.equal(R.sent.length,0,'they stood there before')});

test('a stop says who has the message now, in the line, the picture and the run',async t=>{
 const f=flowOf([{do:'if',test:{has:['start.text','spam']},then:[stop],else:[]},when('price',[...yes,stop],[{...stop,silent:true}])]);assert.deepEqual([...leaves(f)],['a2']);
 assert.equal(leaves(flowOf([{...tell[0]},stop])).size,0,'a flow that never answers changes nothing for the agent');
 const R=await app(t,true,{wireOptions:{exists:async()=>true,config:async()=>({mcp_servers:{}}),schemas:async()=>[],turn:{limit:3000}}}),id=await R.on({name:'Prices',starts:[wrote()],steps:ids([when('price',yes,[{...stop,why:'not a price'}])])});
 assert.equal(await R.F.turn(a,{id:'1',chat:'c',contact:'628111',platform:'whatsapp',name:'Sari',text:'hello'}),'agent');await until(async()=>(await R.store.runs(id))[0]);
 const v=await R.go(id),line=v.lines.at(-1);assert.equal(line.parts.map(p=>p.t??p.text).join(''),'Let Donna answer: not a price');assert.match(v.last[0].text,/^Not a price, Donna answers/);
 assert.ok(JSON.stringify(v.picture).includes('"Donna answers"'))});

test('a run has a name that a person knows, and a changed step shows its old and new words',()=>{
 assert.equal(nameOf({kind:'rows',id:'18f2a9c0d1e2f3a4',data:{subject:'Dining bench QUOTE for 6',from:'"Mo Ali" <mo@example.com>'}}),'Dining bench QUOTE for 6, Mo Ali');
 assert.equal(nameOf({kind:'rows',id:'A-210',name:'Ayu',data:{}}),'A-210, Ayu');assert.equal(nameOf({kind:'rows',id:'1f0e2d3c-4b5a-6978-8796-a5b4c3d2e1f0',data:{Title:'Oak chair'}}),'Oak chair');
 assert.equal(nameOf({kind:'event',name:'Ayu',data:{order:'A-1'}}),'A-1, Ayu');assert.equal(nameOf({kind:'time'}),'');
 const job=x=>({...flowOf([{do:'agent',job:'Be friendly and short. '+x+' Write in their language.',reads:['start.text'],gives:{text:{type:'text',max:100}}},{do:'send',app:'reply',text:'{a1.text}'}]),version:1});
 const [c]=changesOf(job('Say how many are left.'),job('Sign as Maya at Oak Lane.'));assert.deepEqual(c.diff,[{key:'job',label:'Instructions',was:'Say how many are left.',now:'Sign as Maya at Oak Lane.'}])});

test('a check that is new says what went on without it, and a week says what it cost',async t=>{
 let list=[];const complete=()=>({status:200,json:{ok:true,text:'{"text":"Hi"}',structured:{text:'Hi'},model:'claude-sonnet-5-6',usage:{prompt_tokens:1000,completion_tokens:100,total_tokens:1100}}});
 const clock={at:T0},R=await app(t,true,{now:()=>clock.at,agentOps:{tools:{call:async(_,q)=>q.op==='complete'?complete():called('rows',{values:[['Order','State'],...list]})}}}),go=async()=>{clock.at+=5*MIN;await R.F.tick();await new Promise(r=>setTimeout(r,40))};
 const agent={do:'agent',job:'Write a note',reads:['start.data.State'],gives:{text:{type:'text',max:100}}},id=await R.on({name:'Orders',starts:[rows],steps:ids([agent,...tell])});
 list=[['Q1','quote'],['Q2','delivery'],['Q3','repair']];await go();await until(async()=>(await R.store.runs(id,{state:'done'})).length===3);
 const v=await R.go(id);assert.match(v.week,/^7 days: 3 runs, 3\.3k tokens/);assert.ok(Math.abs(v.weekUsd-3*(1000*2+100*10)/1e6)<1e-9,String(v.weekUsd));
 const f=(await R.store.get(id)).live;await R.store.setDraft(id,{...f,steps:[f.steps[0],{id:'a9',do:'if',test:{has:['start.data.State','quote']},then:[f.steps[1]],else:[]}]},{by:'owner'});
 assert.equal((await R.go(id)).replay.text,'1 of the last 3 would pass, without this check all 3 went on')});

test('nobody looks at the bell: one message with a link to who decides, never the words of a customer, two an hour at most, none at night',async t=>{
 const clock={at:T0},R=await app(t,true,{now:()=>clock.at,wireOptions:{exists:async()=>true,config:async()=>({mcp_servers:{}}),schemas:async()=>[],turn:{limit:3000}}});
 const min=async n=>{clock.at+=n*MIN;await R.F.tick()},mine=()=>R.sent.filter(x=>told(x[3])).map(x=>x.slice(2));
 const id=await R.on({name:'Price reply',starts:[wrote()],steps:ids([{do:'ask',question:'Answer {start.name}? See https://evil.example/x'},reply])});
 const write=async(n,name)=>{const who=await R.F.turn(a,{id:'m'+n,chat:'c'+n,contact:'62811'+n,platform:'whatsapp',name,text:'My secret order'});await min(1);return who};
 assert.equal(await write(1,'Rudi'),'flow');await min(3);assert.deepEqual(mine(),[],'five minutes first');await min(3);
 const link='https://app.example/#/automations/flows/'+id;assert.deepEqual(mine().map(x=>x.slice(0,2).concat(x[2])),[['telegram','Price reply: Answer Rudi? See [link]\n'+link,'27']]);
 await min(40);assert.equal(mine().length,1,'nothing new waits');await R.boot();await min(1);assert.equal(mine().length,1,'nor after a restart');
 await write(2,'Nia');await min(6);assert.equal(mine().length,2);assert.equal(mine()[1][1],'Price reply: 2 questions wait for your answer\n'+link);
 await write(3,'Budi');await min(6);assert.equal(mine().length,2,'not within half an hour');await min(25);assert.equal(mine().length,3);
 clock.at=Date.parse('2027-01-02T23:10:00Z');await write(4,'Ayu');await min(10);assert.equal(mine().length,3,'the night of the flow is in UTC here');clock.at=Date.parse('2027-01-03T07:01:00Z');await min(1);assert.equal(mine().length,4);
 assert.doesNotMatch(JSON.stringify(mine()),/secret/)});

test('answered in time, nobody linked, or another wait: no message that nobody needs',async t=>{
 const clock={at:T0},more={now:()=>clock.at,wireOptions:{exists:async()=>true,config:async()=>({mcp_servers:{}}),schemas:async()=>[],turn:{limit:3000}}},R=await app(t,true,more),min=async n=>{clock.at+=n*MIN;await R.F.tick()},mine=()=>R.sent.filter(x=>told(x[3]));
 const write=async n=>{await R.F.turn(a,{id:'m'+n,chat:'c'+n,contact:'62811'+n,platform:'whatsapp',name:'Rudi',text:'Hello'});await min(1)};
 const id=await R.draft({name:'Price reply',starts:[wrote()],steps:ids([{...ask,show:'start.text',edit:true},reply])}),sub=async()=>(await R.go(id)).lines[0].sub.map(p=>p.t??p.text).join('');
 assert.equal(await sub(),'You see the text and can change it, reminded after 5 minutes');const pick=await R.go(id,'/pick?at=flow&key=approver.remindAfterMin');assert.deepEqual([pick.kind,pick.min,pick.max],['number',5,1439]);
 await R.go(id,'/draft',{op:{op:'set',at:'flow',key:'approver.remindAfterMin',value:60}});assert.match(await sub(),/reminded after 1 hour$/);await R.go(id,'/save',{});await R.go(id,'/on',{on:true});
 await write(1);await min(30);assert.equal(mine().length,0);const q=(await R.go(id)).asks[0];await R.go(id,'/runs/'+q.run+'/answer',{choice:'yes',text:q.text,step:q.step});await min(40);assert.equal(mine().length,0,'it was answered');
 const X=await app(t,true,{...more,issues:{policy:async()=>({owner:{}})}}),other=await X.on({name:'Price reply',starts:[wrote()],steps:ids([ask,reply])});
 assert.equal(await X.F.turn(a,{id:'1',chat:'c',contact:'628111',platform:'whatsapp',name:'Rudi',text:'Hello'}),'flow');for(let i=0;i<3;i++){clock.at+=10*MIN;await X.F.tick()}assert.equal(X.sent.length,0);assert.equal((await X.go(other)).asks.length,1)});
