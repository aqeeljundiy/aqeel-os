// node --test scripts/flows-trust.test.mjs
// What a fresh customer would not pay for on 2 Jan 2027: a mail that got lost between two looks, "nothing goes out until you say yes" that was not true
// for a second question, a change nobody could see, and a page that said two things at once.
import test from 'node:test';import assert from 'node:assert/strict';
import {checkFlow} from '../app/flows-shape.mjs';import {pastYou,createFlowTurn} from '../app/flows-turn.mjs';import {pastText} from '../app/flows-words.mjs';
import {createFlowApps} from '../app/flows-apps.mjs';
import {app,called,a,until} from './fixtures/flows/app.mjs';

const MIN=60e3,wrote={on:'event',event:'message.in',platform:'whatsapp'},mail={app:'google',tool:'google_gmail'};
const inbox={...mail,on:'rows',key:'id',every:5,args:{action:'search',query:'in:inbox'}},ids=steps=>steps.map((s,i)=>({id:'a'+(i+1),...s}));
const answer=[{id:'a7',do:'agent',job:'Write a short answer.',reads:['start.text'],gives:{reply:{type:'text',max:400}}},{id:'a8',do:'ask',question:'Send this?',show:'a7.reply',edit:true},{id:'a9',do:'send',app:'reply',text:'{a8.text}'}];
const careful=(test,then=[],other=[{id:'a2',do:'stop',why:'not for the flow'}],more={})=>({name:'Prices',starts:[wrote],steps:[{id:'a1',do:'if',test,then,else:other},...then.length?[]:answer],...more});
const flat=l=>[...l.parts,...l.sub||[]].map(p=>p.t??p.text).join('');

test('a mail that comes in a second after Turn On, or just before the interval is changed, starts the flow',async t=>{
 let box=[],time=Date.parse('2027-01-02T10:00:30Z'),looks=0;const came=new Map([['old',time-9*MIN]]);
 const call=async(_,q)=>{const x=q.arguments||{};if(x.action!=='search')return called('ok');looks++;
  const from=Number(/after:(\d+)/.exec(x.query)?.[1]||0)*1000,list=box.filter(m=>{if(!came.has(m))came.set(m,time);return came.get(m)>=from});
  return called(list.length?list.length+' messages in team@example.com:\n'+list.map(m=>'- id '+m+' · Today · from '+m+'@example.com · Subject '+m+' · unread\n  Hello').join('\n'):'No messages match "in:inbox" in team@example.com.')};
 const R=await app(t,true,{now:()=>time,agentOps:{tools:{call}}}),tick=async min=>{time+=min*MIN;await R.F.tick();await new Promise(r=>setTimeout(r,20))};
 box=['old'];const id=await R.draft({name:'New mail',starts:[inbox],steps:ids([{do:'send',app:'telegram',to:'me',text:'Mail: {start.data.subject}'}])});
 await R.go(id,'/save',{});const before=looks;await R.go(id,'/on',{on:true});assert.ok(looks>before,'it is on once it knows what is there');
 box=['first',...box];await R.F.tick();await tick(5);await until(()=>R.sent.length);
 assert.match(JSON.stringify(R.sent),/Subject first/);assert.equal(R.sent.length,1);
 // the mail is there, the next look is not due yet, and somebody makes it look more often
 box=['second',...box];time+=MIN;await R.go(id,'/draft',{op:{op:'set',at:'s1',key:'every',value:1}});await R.go(id,'/save',{});
 await until(()=>R.sent.length>1);await tick(1);await tick(1);assert.equal(R.sent.length,2);assert.match(JSON.stringify(R.sent[1]),/Subject second/)});

test('who gets an answer without your yes is found at the check that decides it, and only there',()=>{
 const past=(...x)=>{const c=checkFlow({v:1,agent:a,...careful(...x)});assert.deepEqual(c.errors,[]);return pastYou(c.flow).map(x=>({...x}))};
 const stop=[{id:'a2',do:'stop',why:'no'}],free=[{id:'a2',do:'send',app:'reply',text:'See our list'}];
 assert.deepEqual(past({has:['start.text',['price']]}),[{at:'a1',kind:'words',words:['price']}]);
 assert.deepEqual(past({first:['start.contact',30]}),[{at:'a1',kind:'first',days:30,later:true}]);
 assert.deepEqual(past({and:[{first:['start.contact',30]},{has:['start.text','price']}]}).map(x=>x.kind),['first','words']);
 assert.deepEqual(past({hours:['09:00','18:00']}),[{at:'a2',kind:'rest',stop:true}]);assert.deepEqual(past({hours:['09:00','18:00']},answer,[]),[{at:'a1',kind:'rest',stop:false}]);
 // "has spam, stop": the word itself goes past, as it was asked for, so that is no list that misses somebody
 assert.deepEqual(past({not:{has:['start.text',['spam']]}}),[{at:'a2',kind:'rest',stop:true}]);
 // the other side writes back by itself, or says that nobody answers: nothing is left for the agent
 assert.deepEqual(past({has:['start.text',['price']]},[],free),[]);assert.deepEqual(past({has:['start.text',['price']]},[],[{...stop[0],silent:true}]),[]);
 // no yes anywhere in the flow: nothing goes past it
 const open=checkFlow({v:1,agent:a,name:'x',starts:[wrote],steps:[{id:'a1',do:'if',test:{first:['start.contact',30]},then:free,else:[]}]});assert.deepEqual(pastYou(open.flow),[]);
 // a check in a side that never reaches you says nothing either
 const deep=checkFlow({v:1,agent:a,...careful({has:['start.text',['price']]},[],[{id:'a3',do:'if',test:{first:['start.contact',7]},then:[{id:'a4',do:'send',app:'telegram',to:'me',text:'New'}],else:[]},stop[0]])});
 assert.deepEqual(deep.errors,[]);assert.deepEqual(pastYou(deep.flow).map(x=>x.at),['a1']);
 assert.match(pastText({kind:'first',days:30,later:true},'Donna').text,/^Only the first one of each person in 30 days comes to you\. Donna answers the next ones/)});

test('the agent hears it while it writes the flow, you read it at the line and before Turn On',async t=>{
 const R=await app(t),r=await R.F.say.call(a,{action:'draft',flow:careful({first:['start.contact',30]})},{chat:'c1',by:'Donna'});assert.equal(r.isError,false,r.text);
 assert.match(r.text,/never that nothing goes out without their yes: “Only the first one of each person in 30 days comes to you\. Donna answers the next ones/);
 const v=await R.go(JSON.parse(r.text).flow);assert.deepEqual(v.risks.map(x=>[x.at,x.kind]),[['a1','first']]);assert.match(v.risks[0].text,/Donna answers the next ones without asking you$/);
 const plain=await R.F.say.call(a,{action:'draft',flow:{name:'x',starts:[wrote],steps:ids([{do:'send',app:'telegram',to:'me',text:'Hi'}])}},{chat:'c1',by:'Donna'});assert.doesNotMatch(plain.text,/without their yes/)});

test('how long it waits for more messages stands in the line, can be changed there, and shows what it was',async t=>{
 const R=await app(t),id=await R.draft({...careful({has:['start.text','price']}),group:{waitSec:60}});assert.match(flat((await R.go(id)).starts[0]),/Waits 60 seconds for more of their messages/);
 await R.go(id,'/save',{});const p=await R.go(id,'/pick?at=flow&key=group.waitSec');assert.deepEqual([p.kind,p.value,p.min,p.max],['number',60,1,600]);
 let v=await R.go(id,'/draft',{op:{op:'set',at:'flow',key:'group.waitSec',value:10}});const part=v.starts[0].sub.find(p=>p.key==='group.waitSec');
 assert.deepEqual([part.text,part.was],['10 seconds','60 seconds']);assert.ok(v.starts[0].changed);assert.deepEqual(v.changes.map(c=>c.at),['s1']);
 await R.go(id,'/undo',{});v=await R.go(id,'/draft',{op:{op:'set',at:'flow',key:'limits.startsPerDay',value:5}});assert.deepEqual(v.changes.map(c=>c.at),['flow']);assert.match(v.changes[0].text,/5/)});

test('a test shows the row with the names of its columns, an empty one too',async t=>{
 const call=async(_,q)=>{const x=q.arguments||{};return x.action==='read'?called('| Name | Phone | Asked for | Status |\n| --- | --- | --- | --- |\n| Ayu | 0812 | Table | New |',{values:[['Name','Phone','Asked for','Status'],['Ayu','0812','Table','New']]}):called('ok')};
 const R=await app(t,true,{agentOps:{tools:{call}}}),id=await R.draft({name:'Leads',starts:[wrote],steps:ids([{do:'send',app:'google',tool:'google_sheets',args:{action:'append',spreadsheet:'s',range:'Leads!A:D',values:[['{start.name}','','{start.text}','Inbox']]}}])});
 const [x]=(await R.go(id,'/test',{})).trial.sends;assert.equal(x.tab,'Leads');assert.equal(x.cells.length,4);assert.equal(x.cells[1].text,'');assert.equal(x.cells[3].text,'Inbox');assert.equal(x.row,undefined)});

test('nobody "waits for an answer" while the flow is at work on it',async()=>{
 const flow=checkFlow({v:1,agent:a,...careful({has:['start.text','price']})}).flow,run=state=>({id:'r',flow:'f',version:1,turn:'held',state,start:{contact:'1',id:'m',data:{platform:'whatsapp'}},steps:{a1:{state:'done',out:{took:'then'}},a7:{state:'done',out:{reply:'x'}},a8:{state:'done',out:{text:'x'}},a9:{state:state==='paused'?'paused':'sending'}}});
 const T=createFlowTurn({store:{flowAt:async()=>flow,markTurn:async()=>{}},runner:{on:()=>()=>{}},now:()=>0});
 assert.equal(await T.waiting(run('running')),null);assert.ok(await T.waiting({...run('paused')}))});

test('an app that was signed in again a moment ago is not called signed out for half a minute',async()=>{
 let time=0,signed=false,asked=0;const A=createFlowApps({now:()=>time,rows:async()=>{asked++;return [{kind:'google',id:'google',status:signed?'connected':'signin',users:[{id:a,level:'full',signed}]}]},channels:async()=>[],catalog:async()=>[],called:async()=>false});
 const f={agent:a,starts:[],steps:ids([{do:'send',app:'google',tool:'google_sheets',args:{}}])},state=async()=>(await A.needs(f))[0].state;
 assert.equal(await state(),'signin');signed=true;time+=1000;assert.equal(await state(),'signin');assert.equal(asked,1);time+=4000;assert.equal(await state(),'connected');
 time+=20000;await state();assert.equal(asked,2,'one that is fine is asked every half minute')});
