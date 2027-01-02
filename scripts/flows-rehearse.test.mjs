// node --test scripts/flows-rehearse.test.mjs
// What a tester's customer wanted before turning a flow on (2 Jan 2027): "paste yesterday's customer messages and see exactly who would get each reply,
// who would wait for me and what would be written to the shop's records." Two price questions had got an apology for broken goods.
import test from 'node:test';import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';import path from 'node:path';import {writeFile} from 'node:fs/promises';
import {checkFlow} from '../app/flows-shape.mjs';import {linesOf,messageOf,sumOf,MOST} from '../app/flows-rehearse.mjs';import {pastMessages} from '../app/flows-past.mjs';
import {sayFlow,sayFault} from '../app/flows-words.mjs';import {createFlowSteps} from '../app/flows-steps.mjs';
import {app,called,a,until,temp} from './fixtures/flows/app.mjs';

const wa=[{id:'s1',on:'event',event:'message.in',platform:'whatsapp'}],when=(words,then,other=[])=>({id:'a1',do:'if',test:{has:['start.text',words]},then,else:other});
const flow=(name,steps)=>({v:1,name,starts:wa,steps}),reply=(id,text)=>({id,do:'send',app:'reply',text}),tell=(id,text)=>({id,do:'send',app:'telegram',to:'me',text});
const PRICES=flow('Price list',[when(['price'],[reply('a2','A plate is Rp 90,000')])]);
const BROKEN=flow('Broken goods',[when(['broken'],[tell('a2','Broken: {start.text}'),{id:'a3',do:'ask',question:'Send the apology?'},reply('a4','We are sorry, a new one comes today')])]);
const msg=(id,text,contact='51')=>({platform:'whatsapp',id,chat:contact,contact,name:'Ika',text,kind:'text'});
const rowsOf=v=>v.tried.rows.map(x=>[x.text,x.line]);

test('several messages at once: for each one who answers, what waits for your yes and what else happens, and nothing goes out',async t=>{
 const R=await app(t);await R.on(PRICES);const id=await R.draft(BROKEN,'c2');
 const v=await R.go(id,'/test',{text:'How do I get there?\nMy plate came broken\nWhat is the price?\n\nThe price was fine but it came broken\nwhat is the PRICE?'});
 assert.deepEqual(rowsOf(v),[['How do I get there?','Donna answers as always'],['My plate came broken','Waits for your yes, tells you on Telegram'],['What is the price?','“Price list” answers'],
  ['The price was fine but it came broken','“Price list” answers, and this flow tells you on Telegram']]);
 const [,mine,,both]=v.tried.rows;assert.equal(mine.reply,'We are sorry, a new one comes today');assert.equal(mine.also[0].text,'Broken: My plate came broken');assert.equal(both.reply,'A plate is Rp 90,000','the words the customer really gets');assert.ok(both.by.id);
 assert.equal(v.tried.sum,'1 goes to Donna, 1 waits for your yes, 2 go to another flow');assert.equal(R.sent.length,0);assert.equal(v.trial,undefined);
 // it stays with the flow for whoever opens it, and says so when the flow is different now
 assert.deepEqual(rowsOf(await R.go(id)),rowsOf(v));assert.equal((await R.go(id)).tried.old,undefined);assert.deepEqual((await R.go(id,'/example')).texts,v.tried.rows.map(x=>x.text));
 await R.go(id,'/draft',{op:{op:'set',at:'a4',key:'text',value:'Sorry, we call you'}});assert.equal((await R.go(id)).tried.old,true);
 // put first, this flow answers what is for both
 await R.go(id,'/save',{});await R.go(id,'/on',{on:true});await R.go(id,'/first',{});
 assert.equal((await R.go(id,'/test',{text:'The price was fine but it came broken\nHello'})).tried.rows[0].line,'Waits for your yes, tells you on Telegram')});

test('one message shows the steps as before, and says when another flow is the one that answers',async t=>{
 const R=await app(t);await R.on(PRICES);const id=await R.draft(BROKEN,'c2');
 let v=await R.go(id,'/test',{text:'What is the price of the broken one?'});assert.equal(v.trial.line,'“Price list” answers, and this flow tells you on Telegram');assert.deepEqual(v.trial.sends.map(x=>x.app),['telegram'],'the apology would not go out');assert.ok(v.at.a1);
 v=await R.go(id,'/test',{text:'It came broken'});assert.equal(v.trial.line,'Waits for your yes, tells you on Telegram');assert.deepEqual(v.trial.sends.map(x=>x.app),['whatsapp','telegram']);
 v=await R.go(id,'/test',{text:'It came broken',choice:'No'});assert.match(v.trial.line,/^Nobody answers: you said no/)});

test('the flow behind this one has its turn when this one says nothing, silence on purpose is said, and a fault is one',async t=>{
 const R=await app(t),spam=flow('Spam',[when(['casino'],[{id:'a2',do:'stop',why:'an advert',silent:true}],[when(['order'],[reply('a4','Let me look')])].map(x=>({...x,id:'a3'}))) ]);
 const id=await R.on(spam);await R.on(PRICES);const v=await R.go(id,'/test',{text:'Best casino\nWhat is the price?\nWhere is my order?\nHi'});
 assert.deepEqual(v.tried.rows.map(x=>x.line),['Nobody answers: an advert','“Price list” answers','Answers by itself','Donna answers as always']);
 const S=await app(t,true,{agentOps:{tools:{call:async(x,b)=>b.op==='complete'?{status:503,json:{ok:false,error:'down'}}:called('ok')}}});
 const bad=await S.draft(flow('Judge',[{id:'a1',do:'agent',job:'Write a reply',reads:['start.text'],gives:{text:{type:'text'}}},{id:'a2',do:'ask',question:'Send it?',show:'a1.text'},reply('a3','{a1.text}')]));
 const w=await S.go(bad,'/test',{text:'Hi\nHello there'});assert.equal(w.tried.rows[0].tone,'bad');assert.match(w.tried.sum,/2 stop/)});

test('the agent tries its own sketch with messages, sees who gets what, and the person sees the same',async t=>{
 const R=await app(t,true,{channelList:async()=>['whatsapp','telegram'].map(platform=>({platform,state:'connected',configured:true,enabled:true}))});await R.on(PRICES);const say=async x=>JSON.parse((await R.F.say.call(a,x,{chat:'c2',by:'Donna'})).text);
 const made=await say({action:'draft',flow:BROKEN});assert.match(made.note,/First call test with "texts"/);
 const r=await say({action:'test',id:made.flow,texts:['My plate came broken','What is the price of a plate?']});
 assert.match(r.details,/Waits for your yes, tells you on Telegram\. Reply: We are sorry/);assert.match(r.details,/“Price list” answers/);assert.match(r.note,/Does a message get an answer that is not meant for it/);
 assert.equal((await R.go(made.flow)).tried.rows.length,2);
 // after a change the same messages once more, without writing them again
 assert.equal((await say({action:'test',id:made.flow})).details.match(/message \d/g).length,2);
 assert.doesNotMatch((await say({action:'draft',flow:{v:1,name:'Morning',starts:[{id:'s1',on:'time',at:['08:00']}],steps:[tell('a1','Good morning')]}})).note,/texts/)});

test('lines, kinds and the limit',()=>{
 assert.deepEqual(linesOf(' Hi \n\nhi\n Is  it there?'),['Hi','Is it there?']);assert.equal(linesOf(Array.from({length:30},(_,i)=>'m'+i)).length,MOST);assert.deepEqual(linesOf([1,null,'x']),['x']);
 const ex={name:'E',text:'a',data:{platform:'whatsapp',kind:'picture'}};
 assert.deepEqual(messageOf('[picture] paid, thank you',ex),{name:'E',text:'paid, thank you',data:{platform:'whatsapp',kind:'picture'}});assert.equal(messageOf('[Voice message]',ex).text,'[voice message]');assert.equal(messageOf('[Voice message]',ex).data.kind,'voice');
 assert.deepEqual([messageOf('[urgent] call me',ex).text,messageOf('[urgent] call me',ex).data.kind],['[urgent] call me','text']);
 assert.equal(sumOf([{tone:'bad',line:'x'},{tone:'quiet',line:'Nobody answers'}],'Donna'),'1 stops, 1 gets no answer')});

// the engine's own file, with the columns that are read
function chats(file){
 const db=new DatabaseSync(file);db.exec('create table sessions(id text,source text,user_id text,chat_type text);create table messages(id integer primary key,session_id text,role text,content text,timestamp real)');
 const T=Date.parse('2027-01-02T15:00:00Z')/1000;
 for(const s of [['w1','whatsapp','61','dm'],['w2','whatsapp','62','dm'],['me','whatsapp','27','dm'],['g1','whatsapp','63','group'],['t1','telegram','64','dm'],['hidden','whatsapp','65','dm']])db.prepare('insert into sessions values(?,?,?,?)').run(...s);
 const add=(sid,text,ago=0,role='user')=>db.prepare('insert into messages(session_id,role,content,timestamp) values(?,?,?,?)').run(sid,role,text,T-ago);
 add('w1','My plate\ncame broken',50);add('w1','We are sorry',49,'assistant');add('w1','Thank you',40);add('w1','One more thing',30);add('w2','\0json:[{"type":"text","text":"Paid, here it is"},{"type":"image_url"}]',20);add('w2','thank you',10);
 add('me','Owner note',5);add('g1','Group talk',5);add('t1','On telegram',5);add('hidden','Private',5);add('w2','/new',4);add('w2','[SYSTEM] restarted',3);add('w1','Very old',90*864e2*1000);db.close()}
test('the last messages that customers really wrote: no group, not your own, no notice, two of one person, and only for who may read them',async t=>{
 const dir=await temp(t),file=path.join(dir,'state.db');chats(file);const now=Date.parse('2027-01-02T16:00:00Z');
 assert.deepEqual(await pastMessages(file,{platform:'whatsapp',not:['hidden'],me:'27',now}),['thank you','Paid, here it is [picture]','One more thing','My plate came broken']);
 assert.deepEqual(await pastMessages(file,{platform:'telegram',now}),['On telegram']);assert.deepEqual(await pastMessages(path.join(dir,'none.db'),{platform:'whatsapp',now}),[]);
 const who={level:'owner',rest:true},R=await app(t,true,{issues:{policy:async()=>({owner:{telegram:'27',whatsapp:'27'}})},users:{load:async()=>{},can:()=>true,canOn:()=>true,byId:id=>({id}),mayUse:()=>true,level:()=>who.level,readable:()=>({rest:who.rest,not:['hidden'],mine:[]}),agentOwner:()=>'owner',people:()=>[]},wireOptions:{exists:async()=>true,config:async()=>({mcp_servers:{}}),schemas:async()=>[],homeOf:()=>dir}});
 const id=await R.draft(BROKEN),first=await R.go(id,'/example');assert.deepEqual(first.texts,['thank you','Paid, here it is [picture]','One more thing','My plate came broken'],'nothing was tried yet');
 await R.go(id,'/test',{text:'It is broken\nHi'});const ex=await R.go(id,'/example');assert.deepEqual([ex.texts,ex.past.length,ex.from],[['It is broken','Hi'],4,'WhatsApp']);
 who.rest=false;assert.equal((await R.go(id,'/example')).past,undefined);who.rest=true;who.level='edit';assert.equal((await R.go(id,'/example')).past,undefined)});

test('a question about a message shows what goes out after your yes, and not the same words twice',async t=>{
 const R=await app(t),id=await R.on(flow('Paid',[when(['paid'],[{id:'a2',do:'ask',question:'Is the money in?',show:'start.text'},reply('a3','Thank you, we pack it now')])]));
 void R.F.turn(a,msg('1','I paid just now'));const [q]=await until(async()=>{const l=(await R.go(id)).asks;return l.length&&l});
 assert.equal(q.said,'I paid just now');assert.equal(q.text,'');assert.equal(q.goes[0].text,'Thank you, we pack it now')});

test('a run that was second says which flow answered',async t=>{
 const R=await app(t),first=await R.on(PRICES),id=await R.on(flow('Broken goods',[when(['broken'],[reply('a2','We are sorry')])]));
 await R.F.turn(a,msg('1','What is the price of the broken one?'));const v=await until(async()=>{await R.F.tick();const x=await R.go(id);return x.last.some(y=>/answered/.test(y.text))&&x});
 assert.match(v.last[0].text,/“Price list” answered/);const run=(await R.go(id,'/runs/'+v.last[0].id)).run;assert.deepEqual(run.other,{id:first,name:'Price list'})});

// ---- one row that is there already, by its order number ----
const ROW={id:'a1',do:'send',app:'google',tool:'google_sheets',args:{action:'update_row',spreadsheet:'file1',range:'Orders!A:D',match:{Order:'{start.data.order}'},set:{Status:'Paid',Note:'{start.data.method}'}}};
const paid=steps=>({v:1,agent:a,name:'Paid orders',tz:'UTC',starts:[{id:'s1',on:'event',event:'payment.paid'}],steps});
test('change one row: what goes in is free, which row it is never comes from an agent or from what a stranger wrote',()=>{
 assert.deepEqual(checkFlow(paid([ROW])).errors,[]);const v=sayFlow(checkFlow(paid([ROW])).flow).lines[0],flat=l=>l.map(p=>p.t??p.text).join('');
 assert.match(flat(v.parts),/^Change one row of .*Google Sheets$/);assert.match(flat(v.sub),/^Where Order is .*, it sets Status to Paid and Note to /);assert.ok(v.sub.some(p=>p.key==='args.set.Status'));
 const talk=(match,set={Status:'ok'})=>checkFlow({...paid([{id:'a1',do:'agent',job:'Which order?',reads:['start.text'],gives:{order:{type:'text'}}},{...ROW,id:'a2',args:{...ROW.args,match,set}}]),starts:wa}).errors.map(x=>x.text).join();
 assert.match(talk({Order:'{a1.order}'}),/cannot come from what an agent wrote/);assert.match(talk({Order:'{start.text}'}),/can come from start\.contact/);assert.equal(talk({Phone:'{start.contact}'}),'');assert.equal(talk({Phone:'{start.contact}'},{Link:'{a1.order}',Action:'{start.text}'}),'','columns may have any name')});
test('change one row when it runs: cells stay text, and no row or two rows is said as it is',async()=>{
 const f=checkFlow(paid([ROW])).flow,sent=[],go=(text,isError,data={order:'A-102',method:'=HYPERLINK("x")'})=>createFlowSteps({now:()=>1,call:async(x,b)=>{sent.push(b.arguments);return {status:200,json:{ok:!isError,isError,text}}}}).run(f.steps[0],{flow:f,scope:{start:{kind:'event',data}},run:{}});
 await go('Changed row 3 of Orders (Order "A-102"): Status, Note.',false);assert.deepEqual(sent[0].match,{Order:'A-102'});assert.deepEqual(sent[0].set,{Status:'Paid',Note:'\'=HYPERLINK("x")'});assert.equal(sent[0].raw,true);
 const e=await go('2 rows have Order "A-102", so nothing was changed.',true).then(()=>null,x=>x);assert.equal(e.reason,'row');assert.equal(e.safe,true);const said=sayFault({...e,error:e.message,step:'a1'},{flow:f});assert.equal(said.title,'2 rows have Order "A-102"');assert.match(said.todo,/^Nothing was changed/);
 // an app may say it twice, as error and as text
 const no='No row has Order "A-102", so nothing was changed.';assert.equal((await go(no+' '+no,true).catch(x=>x)).message,'No row has Order "A-102".');assert.equal((await go('There is no column "Stat" here. The columns: Order, Status.',true).catch(x=>x)).message,'There is no column "Stat" here.');
 await assert.rejects(go('',false,{method:'qris'}),/order/)});
test('an order that stands in no sheet stays said, also when the next one goes well, until it was tried again',async t=>{
 let rows=['A-102'];const R=await app(t,true,{connections:{list:async()=>[{kind:'google',id:'google',status:'connected',users:[{id:a,signed:true}]}]},agentOps:{tools:{call:async(x,b)=>{const o=b.arguments?.match?.Order;if(!o)return b.op==='list'?{status:200,json:{ok:true,servers:{google:['google_sheets']}}}:called('Orders!A1:D2 (2 rows):\n'+JSON.stringify([['Order','Name','Status','Note'],['A-102','Budi','Packing','']]));return rows.includes(o)?called('Changed row 3 of Orders (Order "'+o+'"): Status, Note.'):{status:400,json:{ok:false,isError:true,error:'No row has Order "'+o+'", so nothing was changed.'}}}}}});
 const id=await R.on(paid([ROW])),pay=async order=>{await R.F.event(a,{type:'payment.paid',data:{id:order,order,method:'qris',name:'Budi'}});await until(async()=>(await R.go(id)).last.some(x=>x.name.includes(order)&&x.tone!=='wait'))};
 await pay('A-999');await pay('A-102');let v=await R.go(id);assert.deepEqual(v.last.map(x=>x.text.split(',')[0]).sort(),['No row has Order "A-999"','Saved in Google Sheets']);assert.deepEqual([v.state.tone,v.state.title],['bad','No row has Order "A-999"']);assert.equal((await R.go(id,'/card')).state,'fell','it goes on with the next ones');
 // the bell is read by more people than the flow: an order or a phone number does not stand there
 const [q]=await R.open();assert.match(q.question,/The row was not found/);assert.doesNotMatch(JSON.stringify(q),/A-999/);
 rows.push('A-999');await R.go(id,'/again',{});await until(async()=>(await R.go(id)).state.tone==='ok');await until(async()=>!(await R.open()).length)});

test('a flow that starts with a payment says when payments come in at another agent, or nowhere yet',async t=>{
 const names={donna:'Donna',hanna:'Hanna'};let see='owner';
 const R=await app(t,true,{channelList:async()=>[{platform:'telegram',state:'connected',configured:true,enabled:true}],agentName:x=>names[x]||x,listAgents:async()=>['donna','hanna'],users:{load:async()=>{},can:()=>true,canOn:()=>true,byId:id=>({id}),mayUse:()=>true,level:(u,x)=>x==='donna'?'owner':see,readable:()=>({rest:true,not:[]}),agentOwner:()=>'owner',people:()=>[]}});
 const paid=l=>writeFile(path.join(R.DATA,'payments.jsonl'),l.map(x=>JSON.stringify({at:'2026-12-20T10:00:00Z',ok:true,...x})+'\n').join('')+'not json\n');
 const PAID={v:1,name:'Paid',starts:[{id:'s1',on:'event',event:'payment.paid'}],steps:[tell('a1','{start.name} paid')]},risk=async()=>(await R.go(id)).risks.find(x=>['elsewhere','unpaid'].includes(x.kind));
 const id=await R.draft(PAID);await paid([{agent:'hanna'}]);assert.equal((await R.go(id)).state.text,'Payments come in at Hanna, not here','not "Ready to turn on"');await paid([]);await R.go(id,'/save',{});await R.go(id,'/on',{on:true});assert.equal((await risk()).label,'No payment has come in yet');assert.equal((await R.go(id)).state.title,'No payment has come in yet');
 await paid([{agent:'hanna'},{agent:'donna',ok:false}]);assert.equal((await risk()).text,'Payments come in at Hanna and not at Donna, so this flow does not start. Ask Hanna for the same flow');
 assert.equal((await R.go(id)).state.tone,'wait');assert.equal((await R.go('')).flows.find(x=>x.id===id).text,'Payments come in at Hanna, not here');
 // the agent hears it with its sketch, without the name of an agent that is not its own; so does a person who may not see that agent
 assert.match(JSON.parse((await R.F.say.call(a,{action:'draft',flow:PAID},{chat:'c9',by:'Donna'})).text).note,/Say this first, in one sentence: “Payments come in at another agent and not at Donna/);
 see='none';assert.equal((await risk()).label,'Payments come in at another agent, not here');
 await paid([{agent:'hanna'},{agent:'donna'}]);assert.equal(await risk(),undefined);assert.equal((await R.go(id)).state.text,'Ready for the next one');
 // a payment of last winter says nothing about today
 await paid([{agent:'donna',at:'2026-01-02T00:00:00Z'}]);assert.equal((await risk()).kind,'unpaid')});
