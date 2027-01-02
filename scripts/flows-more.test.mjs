// node --test scripts/flows-more.test.mjs
// Four things people asked for in their own words: a reminder before an appointment, only once per person, nobody answers on purpose, and a yes to
// the whole message instead of a part of it. And what a failed run does once its flow was put right.
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {checkFlow,momentOf,editFlow,risksOf,ready,checkTest} from '../app/flows-shape.mjs';
import {createFlowStore} from '../app/flows-store.mjs';import {createFlowRunner} from '../app/flows-run.mjs';
import {answers,waitsFor,createFlowTurn} from '../app/flows-turn.mjs';import {sayFlow} from '../app/flows-words.mjs';import {replay} from '../app/flows-replay.mjs';import {exampleStart} from '../app/flows-example.mjs';
import {world,clock} from './fixtures/flows/fakes.mjs';
const DAY=864e5,H=36e5,names={agent:x=>x==='donna'?'Donna':x,app:x=>({whatsapp:'WhatsApp',google:'Google Sheets'})[x]||x};
const msg=(id,steps)=>({v:1,agent:'donna',name:id,starts:[{id:'s1',on:'event',event:'message.in',platform:'whatsapp'}],steps});
const hook=steps=>({v:1,agent:'donna',name:'Bookings',starts:[{id:'s1',on:'webhook',app:'calendly'}],steps});
const reply=(id,text='Hello')=>({id,do:'send',app:'reply',text}),flat=l=>[...l.parts,...l.sub?[{t:' · '},...l.sub]:[]].map(p=>p.t??p.text).join('');
async function rig(t,o={}){const DATA=await mkdtemp(path.join(tmpdir(),'flow-more-'));t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:3}));
 const now=clock(),W=world(DATA,o),store=createFlowStore({DATA,now}),runner=createFlowRunner({store,steps:W,now}),turns=createFlowTurn({store,runner,now,limit:200,long:300});let n=0;
 const live=async f=>{const c=checkFlow(f);assert.deepEqual(c.errors,[]);const {id}=await store.create({flow:c.flow,by:'You'});await store.publish(id,{by:'You'});await store.setOn(id,true,{by:'You'});return id};
 const start=async(id,x={})=>{const key='k'+(++n),r=await runner.start(id,{sid:'s1',kind:'event',id:key,key,at:now(),contact:'+62 800 0000 0001',name:'Ayu',text:'Hi',data:{platform:'whatsapp'},...x});await runner.idle();return r.run&&store.getRun(id,r.run.id)};
 const later=async ms=>{now.add(ms);await runner.tick();await runner.idle()};
 return {DATA,now,W,store,runner,turns,live,start,later,sends:()=>W.sends().map(s=>s.text)}}

test('a moment is read as people write it, on the clock of the flow',()=>{const at=(v,tz='Asia/Jakarta')=>{const x=momentOf(v,tz);return x&&new Date(x).toISOString().slice(0,16)};
 for(const [v,want] of [['2027-01-31 14:00','2027-01-31T07:00'],['2027-01-31T14:00','2027-01-31T07:00'],['31/01/2027 14.00','2027-01-31T07:00'],['31 Jan 2027 2:30 pm','2027-01-31T07:30'],['2027-01-31T14:00:00+08:00','2027-01-31T06:00'],['2027-01-31T06:00:00Z','2027-01-31T06:00'],[1800000000,'2027-01-15T08:00'],['31/01/2027','2027-01-31T02:00']])assert.equal(at(v),want,String(v));
 assert.equal(at('2027-07-01 09:00','Europe/Oslo'),'2027-07-01T07:00');assert.equal(at('2027-01-01 09:00','Europe/Oslo'),'2027-01-01T08:00');for(const v of ['soon','',null,'2027-01-31 25:00','32/01/2027'])assert.equal(momentOf(v,'Asia/Jakarta'),null,String(v))});

test('a reminder goes out a day before the appointment, at once when that is less than a day away, and never when it is over',async t=>{const R=await rig(t),f=hook([{id:'a1',do:'wait',days:1,before:'start.data.start_time'},{id:'a2',do:'send',app:'whatsapp',to:'{start.contact}',text:'See you soon, {start.name}'}]);
 assert.match(flat(sayFlow(f,{names}).lines[0]),/^Wait until 1 day before start time$/);const id=await R.live(f),iso=ms=>new Date(R.now()+ms).toISOString(),go=(ms,name)=>R.start(id,{kind:'webhook',name,data:{start_time:typeof ms==='number'?iso(ms):ms}});
 const r=await go(3*DAY,'Ayu');assert.equal(r.state,'waiting');await R.later(DAY+23*H);assert.deepEqual(R.sends(),[]);await R.later(H+6e4);assert.deepEqual(R.sends(),['See you soon, Ayu']);
 await go(5*H,'Budi');assert.equal(R.sends().length,2);const past=await go(-H,'Sari');assert.equal(past.state,'silent');assert.match(past.why,/already over/);assert.equal(R.sends().length,2);
 const bad=await go('soon','Made');assert.equal(bad.state,'failed');assert.equal(bad.steps.a1.need,'start.data.start_time');assert.equal(bad.steps.a1.want,'date');
 const dry=await R.runner.test({...f,id},exampleStart(f,f.starts[0],R.now()),{yes:true});assert.equal(dry.state,'done',dry.why);
 assert.match(checkFlow(hook([{id:'a1',do:'wait',before:'start.data.x',until:'09:00'},reply('a2')])).errors.map(e=>e.text).join(),/not both/)});

test('only once per person: the second message in seven days does not, another person and the eighth day do, and nothing readable is kept',async t=>{const R=await rig(t),f=msg('Welcome',[{id:'a1',do:'if',test:{first:['start.contact',7]},then:[reply('a2','Welcome!')],else:[]}]);
 assert.equal(flat(sayFlow(f,{names}).lines[0]),'If it is the first time in 7 days for the contact');assert.equal(flat(sayFlow(msg('x',[{id:'a1',do:'if',test:{not:f.steps[0].test},then:[{id:'a2',do:'stop',why:'known'}],else:[]},reply('a3')]),{names}).lines[0]),'If the contact was already here in the last 7 days, let Donna answer: known');
 const id=await R.live(f);await R.runner.test({...f,id},{sid:'s1',contact:'+62 800 0000 0001',text:'Hi',data:{platform:'whatsapp'}},{yes:true});
 await R.start(id);await R.start(id);await R.start(id,{contact:'0800 0000 0001'});assert.equal(R.sends().length,1,'a try-out does not count, and one number written two ways is one person');
 await R.start(id,{contact:'+62 800 0000 0002'});assert.equal(R.sends().length,2);await R.later(8*DAY);await R.start(id);assert.equal(R.sends().length,3);
 const kept=await readFile(path.join(R.DATA,'flows','usage.json'),'utf8');assert.ok(!/0000 ?0001|800/.test(kept.replace(/\d{13}|[0-9a-f]{64}|run_[0-9a-f]{24}/g,'')),kept.slice(0,200));
 const both=await rig(t),two=await both.live(f);await Promise.all([1,2,3].map(()=>both.start(two)));assert.equal(both.sends().length,1,'three at the same moment are one first time')});

test('somebody who is stopped by another part of the check is still the first one next time',async t=>{const R=await rig(t),id=await R.live(msg('Price',[{id:'a1',do:'if',test:{and:[{first:['start.contact',7]},{has:['start.text',['price']]}]},then:[reply('a2','Here it is')],else:[]}]));
 await R.start(id,{text:'Hello'});await R.start(id,{text:'What is the price?'});await R.start(id,{text:'The price again?'});assert.deepEqual(R.sends(),['Here it is']);
 assert.match(checkFlow({...hook([reply('a1')]),starts:[{id:'s1',on:'rows',app:'google',tool:'google_sheets',args:{action:'read',spreadsheet:'x',range:'A!A:B'},key:'Id',at:['09:00'],where:{first:['start.contact',7]}}]}).errors.map(e=>e.text).join(),/goes in an "if" step/)});

test('an old run keeps the answer it had: who was here before cannot be asked again later',()=>{const f=msg('Once',[{id:'a1',do:'if',test:{first:['start.contact',7]},then:[reply('a2')],else:[]}]),more=structuredClone(f);more.steps.push({id:'a3',do:'stop',why:'done'});
 const run={id:'r',at:1,start:{sid:'s1',contact:'1',at:1},steps:{a1:{out:{took:'then'}}}};assert.deepEqual(replay(more,[run],{from:f}).at.a1,{yes:1,no:0,of:1});const other=structuredClone(f);other.steps[0].test.first[1]=30;assert.equal(replay(other,[run],{from:f}).unknown,1);
 assert.throws(()=>checkTest({first:['start.contact',7]},{start:{contact:'1'}}),/not known now/)});

test('silent on purpose: the agent waits for that word and does not answer either, for everybody else it does',async t=>{const R=await rig(t),f=msg('Suppliers',[{id:'a1',do:'if',test:{has:['start.text',['invoice']]},then:[{id:'a2',do:'stop',why:'a supplier',silent:true}],else:[]}]);f.steps.push({id:'a3',do:'send',app:'slack',to:'#team',text:'{start.text}'});
 const c=checkFlow(f);assert.deepEqual(c.errors,[]);assert.deepEqual(waitsFor(c.flow),['whatsapp']);assert.match(flat(sayFlow(f,{names}).lines[0]),/, stop: a supplier · Donna stays silent too$/);
 for(const [text,want] of [['Your invoice','yes'],['How much?','no']])assert.equal(answers(c.flow,{state:'running',start:{text,data:{platform:'whatsapp'}},steps:{}}),want,'the words alone decide, before anything ran');const id=await R.live(f);
 const who=async text=>{let run;const p=R.turns.decide('+62 800 0000 0009',async took=>{const r=await R.runner.start(id,{sid:'s1',kind:'event',id:text,key:text,at:R.now(),contact:'+62 800 0000 0009',text,data:{platform:'whatsapp'}});run=r.run;took(run);void R.runner.idle();return true});return p};
 assert.equal(await who('Your invoice'),'flow');assert.equal(await who('How much?'),'agent');
 const plain=structuredClone(f);delete plain.steps[0].then[0].silent;assert.deepEqual(waitsFor(checkFlow(plain).flow),[],'an ordinary stop leaves the message to the agent');
 assert.equal(checkFlow(hook([{id:'a1',do:'if',test:{empty:'start.contact'},then:[{id:'a2',do:'stop',why:'x',silent:true}],else:[]},{id:'a3',do:'send',app:'slack',to:'#a',text:'b'}])).flow.steps[0].then[0].silent,undefined,'nobody answers there anyway')});

test('a yes to the whole message: you see it as it goes out, with what you changed, and the part before that can never go out instead',async t=>{const R=await rig(t,{answers:{a1:{reply:'We have it.'}}}),steps=[{id:'a1',do:'agent',job:'Write a reply.',reads:['start.text'],gives:{reply:{type:'text'}}},{id:'a2',do:'ask',question:'Send this?',show:'Hi {start.name}, {a1.reply}',edit:true},reply('a3','{a2.text}')];
 const f=msg('Answer',steps),c=checkFlow(f);assert.ok(ready(c),JSON.stringify(c.errors));assert.deepEqual(risksOf(c.flow),[]);assert.match(flat(sayFlow(f,{names}).lines[1]),/You see “Hi \[name\], \[reply\]” and can change it/);
 const id=await R.live(f),r=await R.start(id);assert.equal(r.state,'asked');assert.match(r.ask.text,/^Hi Ayu, \S/);await R.runner.answer(id,r.id,{step:'a2',choice:'yes',text:'Hi Ayu, come by.'},'You');await R.later(1e3);assert.deepEqual(R.sends(),['Hi Ayu, come by.']);
 const nobody=await R.start(id,{name:'',contact:'1000000001'});assert.match(nobody.ask.text,/^Hi, \S/,'a number is no name');
 const wrong=structuredClone(f);wrong.steps[2].text='{a1.reply}';assert.match(checkFlow(wrong).errors.map(e=>e.text).join(),/Send \{a2\.text\}/);assert.equal(checkFlow(msg('b',[steps[0],{...steps[1],show:'{a1.reply}'},steps[2]])).flow.steps[1].show,'a1.reply');
 const asked=editFlow(msg('c',[steps[0],reply('a3','Hi {start.name}, {a1.reply}')]),{op:'ask',at:'a3'});assert.equal(asked.steps[1].show,'Hi {start.name}, {a1.reply}');assert.equal(asked.steps[2].text,'{'+asked.steps[1].id+'.text}')});

const sheetThen=(text,more={})=>({v:1,agent:'donna',name:'Orders',starts:[{id:'s1',on:'webhook',app:'shop'}],steps:[{id:'a1',do:'send',app:'slack',to:'#team',text:'New order'},{id:'a2',do:'send',app:'whatsapp',to:'{start.contact}',text,...more}]});
test('a failed run goes on with the version that was put right, and what went out already never goes out twice',async t=>{let broken=true;const R=await rig(t,{fail:s=>broken&&s.id==='a2'?{text:'no total',reason:'value',need:'start.data.amount'}:null});
 const id=await R.live(sheetThen('{start.data.amount} paid')),r=await R.start(id,{kind:'webhook',data:{total:5}});assert.equal(r.state,'failed');assert.equal(R.sends().filter(x=>x==='New order').length,1);
 broken=false;await R.store.setDraft(id,sheetThen('{start.data.total} paid'),{by:'You'});await R.store.publish(id,{by:'You'});const got=await R.runner.again(id,r.id,{},'You');assert.equal(got.old,false);await R.later(1e3);
 const end=await R.store.getRun(id,r.id);assert.equal(end.state,'done');assert.equal(end.version,2);assert.deepEqual(R.sends(),['New order','5 paid'])});
test('a send that changed after it went out keeps the run on its own version, and says so',async t=>{let broken=true;const R=await rig(t,{fail:s=>broken&&s.id==='a2'?{text:'x',reason:'value',need:'start.data.total'}:null});
 const id=await R.live(sheetThen('{start.data.total} paid')),r=await R.start(id,{kind:'webhook',data:{total:5}});broken=false;
 const f=sheetThen('Now: {start.data.total}');f.steps[0].to='#other';await R.store.setDraft(id,f,{by:'You'});await R.store.publish(id,{by:'You'});
 const got=await R.runner.again(id,r.id,{},'You');assert.equal(got.old,true);await R.later(1e3);const end=await R.store.getRun(id,r.id);assert.equal(end.version,1);assert.equal(end.state,'done');assert.deepEqual(R.sends(),['New order','5 paid'])});

test('a flow whose only work is to keep quiet is a flow: thanks and ok get no answer, everything else goes to the agent',async t=>{
 const f=msg('Quiet',[{id:'a1',do:'agent',agent:'Donna',job:'Is this only a thank you?',reads:['start.text'],gives:{thanks:{type:'yesno'}},maxTokens:100},{id:'a2',do:'if',test:{eq:['a1.thanks',true]},then:[{id:'a3',do:'stop',why:'only thanks',silent:true}],else:[]}]);
 const c=checkFlow(f);assert.deepEqual(c.errors,[]);assert.equal(c.flow.steps[0].agent,'donna');assert.equal(c.flow.steps[0].maxTokens,500);assert.deepEqual(waitsFor(c.flow),['whatsapp']);
 assert.match(checkFlow(msg('Nothing',[{id:'a1',do:'if',test:{has:['start.text',['ok']]},then:[{id:'a2',do:'stop',why:'x'}],else:[]}])).errors.map(e=>e.text).join(),/does not do anything/);
 assert.match(checkFlow({...f,steps:[{...f.steps[0],maxTokens:'many'},f.steps[1]]}).errors[0].text,/^Say a whole number from 500 to 500000/);
 for(const thanks of [true,false]){const Q=await rig(t,{answers:{a1:{thanks}}}),id=await Q.live(f),who=await Q.turns.decide('+62 800 0000 0009',async took=>{const r=await Q.runner.start(id,{sid:'s1',kind:'event',id:'m',key:'m',at:Q.now(),contact:'+62 800 0000 0009',text:'ok',data:{platform:'whatsapp'}});took(r.run);void Q.runner.idle();return true});
  assert.equal(who,thanks?'flow':'agent',thanks?'nobody writes':'the agent answers as always');await Q.runner.idle();assert.deepEqual(Q.sends(),[])}})

test('a question is never part of a message, and a comment is not answered through a channel that cannot reach the person',()=>{
 const why=(starts,steps)=>checkFlow({v:1,agent:'donna',name:'Price',starts,steps}).errors.map(e=>e.at+' '+e.key+' '+e.text).join(),comment=[{id:'s1',on:'event',event:'comment.created',platform:'instagram'}],send=x=>[{id:'a1',do:'send',...x}];
 for(const text of ['Here it is: {"todo":"Paste the link","options":[]}','Here it is: {todo: which link?}'])assert.match(why([{id:'s1',on:'event',event:'message.in'}],send({app:'reply',text})),/^a1 text A question cannot stand inside a text/);
 for(const to of ['{start.contact}','{start.data.id}'])assert.match(why(comment,send({app:'instagram',to,text:'Hi'})),/^a1 to This start brings a user name/);
 assert.equal(why(comment,send({app:'telegram',to:'me',text:'{start.name} asks: {start.text}'})),'');assert.equal(why(comment,send({app:'tebar',tool:'reply_comment',args:{id:'{start.data.id}',text:'Hi'}})),'')});
