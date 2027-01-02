// node --test scripts/flows-judge.test.mjs
// What a fresh customer tripped over on 2 Jan 2027: a list of words where somebody's meaning was asked for, a mail that could be listed and not read,
// a failed test that was forgotten at Turn On, a "Yes" that could be read both ways, and a "you" that nobody could check.
import test from 'node:test';import assert from 'node:assert/strict';
import {checkFlow,checkTest,mayPlace} from '../app/flows-shape.mjs';
import {createFlowSteps} from '../app/flows-steps.mjs';import {sayFlow,sayRun} from '../app/flows-words.mjs';
import {app,called,a} from './fixtures/flows/app.mjs';

const names={agent:()=>'Donna',app:x=>({telegram:'Telegram',whatsapp:'WhatsApp'})[x]||x},flat=l=>l.parts.map(p=>p.t??p.text).join('');
const wrote={on:'event',event:'message.in',platform:'whatsapp'},asked=words=>({name:'Prices',starts:[wrote],steps:[
 {id:'a1',do:'if',test:{has:['start.text',words]},then:[],else:[{id:'a2',do:'stop',why:'not about a price'}]},
 {id:'a3',do:'agent',job:'Write a short answer.',reads:['start.text'],gives:{reply:{type:'text',max:400}}},
 {id:'a4',do:'ask',question:'Send this?',show:'a3.reply',edit:true},{id:'a5',do:'send',app:'reply',text:'{a4.text}'}]});
const mail={app:'google',tool:'google_gmail'},inbox={...mail,on:'rows',key:'id',every:5,args:{action:'search',query:'is:unread'}},read=id=>({do:'look',reads:[{...mail,args:{action:'read',id},as:'mail'}]});
const tell=(text,to='me',on='telegram')=>({do:'send',app:on,to,text}),ids=steps=>steps.map((s,i)=>({id:'a'+(i+1),...s}));

test('a guessed list of words is sent back once, the words a person named pass, and before Turn On it says what goes past the yes',async t=>{
 const R=await app(t),draft=f=>R.F.say.call(a,{action:'draft',flow:f},{chat:'c1',by:'Donna'}),many=asked(['how much','price','cost','harga']);
 const no=await draft(many);assert.equal(no.isError,true);assert.match(no.text,/list of words misses people/);assert.match(no.text,/yesno/);assert.equal((await R.store.list()).length,0);
 const again=await draft(many);assert.equal(again.isError,false,again.text);
 const v=await R.go(JSON.parse(again.text).flow),x=v.risks.find(x=>x.kind==='words');assert.equal(x.at,'a1');assert.match(x.text,/“how much”, “price”, “cost” and 1 more.*Donna answers it$/);
 assert.equal((await draft(asked(['price']))).isError,false,'one word is what somebody said');
 // without a yes in the flow nothing goes past it
 const free=await R.draft({...asked(['price']),steps:ids([{do:'if',test:{has:['start.text','price']},then:[{id:'a2',do:'send',app:'reply',text:'See our list'}],else:[]}])});
 assert.ok(!(await R.go(free)).risks.some(x=>x.kind==='words'))});

test('each new mail is read by its id, and where something goes is judged the same when a flow is written and when it runs',async()=>{
 const starts={rows:{id:'s1',...inbox},event:{id:'s1',...wrote},webhook:{id:'s1',on:'webhook',app:'shop'},hand:{id:'s1',on:'hand'}};
 const refs=['start.contact','start.id','start.link','start.text','start.name','start.data.order_id','start.data.orderId','start.data.to','start.data.from'],keys=['to','id','page_id','url','channel','action','query','sql','title'];
 const S=createFlowSteps({call:async()=>called('ok',{id:'1'})}),start={contact:'a@example.com',id:'m1',link:'A-7',text:'hello',name:'Ayu',data:{order_id:'7',orderId:'7',to:'x@example.com',from:'y@example.com'}};
 let yes=0,no=0;
 for(const [kind,s] of Object.entries(starts))for(const r of refs)for(const k of keys)for(const look of [false,true]){
  const args={[k]:'{'+r+'}'},step=look?{id:'a1',do:'look',reads:[{app:'google',tool:'google_drive',args:{action:'search',...args},as:'found'}]}:{id:'a1',do:'send',app:'notion',tool:'update_page',args};
  const c=checkFlow({v:1,agent:a,name:'x',starts:[s],steps:look?[step,{id:'a2',do:'send',app:'telegram',to:'me',text:'{found}'}]:[step]}),ok=!c.errors.length;
  let ran=true;if(k!=='action'||!look)try{await S.run(step,{flow:{...c.flow,agent:a,steps:[step]},scope:{start:{...start,kind}},key:'k'})}catch(e){if(/single address|fixed action|plain word/.test(e.message))ran=false;else throw e}else ran=ok;
  assert.equal(ok,ran,[kind,r,k,look?'look':'send',c.errors.map(e=>e.text)].join(' · '));ok?yes++:no++}
 assert.ok(yes>100&&no>100,yes+' '+no);
 assert.ok(mayPlace('start.data.from','to','rows')&&!mayPlace('start.data.from','to','webhook')&&!mayPlace('start.data.order_id','to','event'));
 // a word in a search is a word there, never a part of the search language
 const find=v=>S.run({id:'a1',do:'look',reads:[{...mail,args:{action:'search',query:'from:{start.contact}'},as:'mails'}]},{flow:{agent:a,steps:[]},scope:{start:{kind:'event',contact:v}},key:'k'});
 await find('a@example.com');for(const bad of ['x OR subject:salary','a@example.com -in:spam','"a"','is:starred'])await assert.rejects(find(bad),/plain word/,bad)});

test('a test reads the real mail, leaves an invented one out, and what it stopped at stays until it is put right',async t=>{
 let box=[],broken=false;
 const call=async(_,q)=>{const x=q.arguments||{};
  if(x.action==='search')return called(box.length?box.length+' message'+(box.length>1?'s':'')+' in team@example.com:\n'+box.map(m=>'- id '+m+' · Today · from Supplier · Invoice '+m+' · unread\n  Hello').join('\n'):'No messages match "is:unread" in team@example.com.');
  if(x.action==='read')return box.includes(x.id)&&!broken?called('Invoice, 40 dollars'):{status:400,json:{ok:false,error:'Google said 400: Invalid id value'}};
  return called('ok')};
 const R=await app(t,true,{agentOps:{tools:{call}}}),id=await R.draft({name:'Invoices',starts:[inbox],steps:ids([read('{start.id}'),tell('New invoice: {mail}')])});
 const made=await R.go(id,'/test',{});assert.equal(made.state.title,'Test finished',JSON.stringify(made.state));assert.match(made.state.text,/example cannot be looked up/);assert.equal(made.at.a1.text,'An example value instead');
 box=['m1'];const real=await R.go(id,'/test',{});assert.equal(real.state.title,'Test finished');assert.match(real.trial.sends[0].text,/40 dollars/);assert.ok(!(await R.go(id)).risks.some(x=>x.kind==='failed'));
 broken=true;const bad=await R.go(id,'/test',{});assert.equal(bad.state.tone,'bad');
 const v=await R.go(id);assert.match(v.state.text,/^The last test stopped: /);assert.deepEqual(v.risks.map(x=>[x.at,x.kind]),[['a1','failed']]);
 const other=await R.go(id,'/draft',{op:{op:'set',at:'a2',key:'text',value:'A new invoice'}});assert.ok(!other.risks.some(x=>x.kind==='failed'),'another content, another test');
 broken=false;await R.go(id,'/draft',{op:{op:'set',at:'a2',key:'text',value:'New invoice: {mail}'}});assert.ok((await R.go(id)).risks.length);await R.go(id,'/test',{});assert.deepEqual((await R.go(id)).risks,[])});

test('"you" is a number that can be recognised, and a flow that cannot reach you is not turned on',async t=>{
 const R=await app(t,true,{issues:{policy:async()=>({owner:{telegram:'1000000027'}})}}),f=on=>({name:'Tell me',starts:[{on:'hand'}],steps:ids([tell('Hello','me',on)])});
 const id=await R.draft(f('telegram')),v=await R.go(id,'/test',{});assert.equal(v.trial.sends[0].to,'you, ending in 0027');
 await R.go(id,'/save',{});await R.go(id,'/on',{on:true});
 const none=await R.draft(f('slack'));assert.match((await R.go(none,'/test',{})).state.title,/Slack/);await R.go(none,'/save',{});assert.equal((await R.http(none,'/on',{on:true})).status,400)});

test('a check says what decided and what came of it, never a yes under a line with a not',()=>{
 const line=(test,side)=>{const stop={id:'a9',do:'stop',why:'done'},f=checkFlow({v:1,agent:a,name:'x',starts:[{...wrote,id:'s1'}],steps:[{id:'a1',do:'agent',job:'Judge it.',reads:['start.text'],gives:{asks:{type:'yesno'},score:{type:'number',min:0,max:10}}},
   {id:'a2',do:'if',test,then:side==='then'?[stop]:side?[]:[{id:'a8',do:'send',app:'reply',text:'Hi'}],else:side==='else'?[stop]:[]},{id:'a3',do:'send',app:'reply',text:'Hello'}]});assert.deepEqual(f.errors,[]);
  return {say:flat(sayFlow(f.flow,{names}).lines.find(l=>l.id==='a2')),at:(took,out={},text='What is the price')=>sayRun(f.flow,{state:'done',start:{sid:'s1',text,data:{test:out.test}},steps:{a1:{state:'done',out},a2:{state:'done',out:{took}}}},{names}).at.a2.text}};
 const yesno=line({eq:['a1.asks',true]},'else');assert.equal(yesno.say,'If “asks” is no, let Donna answer: done');assert.equal(yesno.at('else',{asks:false}),'No, Donna answers');assert.equal(yesno.at('then',{asks:true}),'Yes, went on');
 const has=line({has:['start.text',['price','cost']]},'else');assert.equal(has.at('then'),'Found “price”, went on');assert.equal(has.at('else',{},'A quote'),'None of these words, Donna answers');
 const not=line({not:{has:['start.text',['spam']]}},'else');assert.match(not.say,/^If the text has "spam", let Donna answer/);assert.equal(not.at('else',{},'spam'),'Found “spam”, Donna answers');
 const score=line({lt:['a1.score',5]},'then');assert.equal(score.at('then',{score:3}),'3, Donna answers');assert.equal(score.at('else',{score:8}),'8, went on');assert.equal(line({gte:['a1.score',5]}).at('then',{score:8}),'8, so yes');
 const both=line({and:[{gte:['a1.score',5]},{eq:['a1.asks',true]}]},'else');assert.equal(both.at('else',{score:1}),'Donna answers');assert.equal(both.at('then',{score:9}),'Went on');
 const paid=checkFlow({v:1,agent:a,name:'x',starts:[{id:'s1',on:'event',event:'payment.paid'}],steps:[{id:'a1',do:'if',test:{eq:['start.data.test',true]},then:[{id:'a2',do:'stop',why:'only a test'}],else:[]},{id:'a3',...tell('Paid')}]}).flow;
 assert.equal(flat(sayFlow(paid,{names}).lines[0]),'If it is a test payment, stop: only a test')});

test('the choices under a word read as the line will read',async t=>{
 const R=await app(t),id=await R.draft({name:'Asks',starts:[wrote],steps:ids([{do:'agent',job:'Judge it.',reads:['start.text'],gives:{asks:{type:'yesno'}}},{do:'if',test:{eq:['a1.asks',true]},then:[],else:[{id:'a9',do:'stop',why:'no'}]},tell('Somebody asks')])});
 const line=async()=>flat((await R.go(id)).lines.find(l=>l.id==='a2')),pick=async()=>(await R.go(id,'/pick?at=a2&key=test.eq.1')).options;
 assert.match(await line(),/is no, stop/);const o=await pick();assert.deepEqual(o.map(x=>x.label),['Yes','No']);assert.equal(o[1].value,true,'what stands there now');
 await R.go(id,'/draft',{op:{op:'set',at:'a2',key:'test.eq.1',value:o[0].value}});assert.match(await line(),/is yes, stop/)});

test('"wait a moment for more messages" is understood where models write it, and capitals do not matter in a check',async t=>{
 const R=await app(t),id=await R.draft({name:'Stop',starts:[{...wrote,group:{waitSec:20}}],steps:ids([{do:'if',test:{eq:['start.text','STOP']},then:[{id:'a2',...tell('{start.name} wrote stop')}],else:[]}]).slice(0,1)});
 assert.deepEqual((await R.store.get(id)).draft.group,{waitSec:20});
 assert.ok(checkTest({eq:['start.text','STOP']},{start:{text:'stop '}}))});
