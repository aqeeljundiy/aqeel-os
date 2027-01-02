// node --test scripts/flows-real.test.mjs
// The day of somebody who pays for this, through the whole of Flows: a payment as the app really reports it, a value that does not exist, the try-out
// with words of their own, a row in a sheet, and a flow that broke, was put right and goes on where it stopped. Every door to the outside is a fake.
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,mkdir,writeFile,appendFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {app,until,called,a} from './fixtures/flows/app.mjs';
import {createPaidLabels} from '../app/paid-labels.mjs';
const T=Date.parse('2027-01-02T16:00:00Z'),sheet=(args={})=>({id:'a1',do:'send',app:'google',tool:'google_sheets',args:{action:'append',spreadsheet:'orders',range:'Orders!A:E',values:[['{start.name}','{start.contact}','{start.data.total}']],...args}});
const paid=(steps,name='New order')=>({name,starts:[{id:'s1',on:'event',event:'payment.paid'}],steps});
const tell={id:'a2',do:'send',app:'telegram',to:'me',text:'{start.name} paid Rp {start.data.total} for {start.data.products}'};
const msg=(id,text='How much?',contact='22')=>({platform:'telegram',id,contact,chat:contact,name:'Pat',text}),hi={id:'a1',do:'send',app:'reply',text:'Hi {start.name}'};
const chat=(steps,name='Reply')=>({name,starts:[{id:'s1',on:'event',event:'message.in',platform:'telegram'}],steps});
const cells=(rows,tab='Orders')=>tab+'!A1:C'+rows.length+' ('+rows.length+' rows):\n'+JSON.stringify(rows);
// a fake Google that answers in the words of google-tools.mjs and keeps what was written. One tab: Orders
function google(head=['Name','Phone','Total']){const G={rows:[],out:false,tab:'Orders',call:async(_,x)=>{const q=x.arguments||{};
  if(G.out)return {status:401,json:{ok:false,error:'Sign in again'}};
  if(q.range&&!q.range.startsWith(G.tab+'!'))return {status:200,json:{ok:true,isError:true,text:'Google said 400: Unable to parse range: '+q.range,structured:null}};
  if(q.action==='append'){G.rows.push(...q.values);return called('Added '+q.values.length+' rows at Orders!A'+(G.rows.length+1)+':C'+(G.rows.length+1)+'.')}
  if(q.action==='read')return called(cells([head,...G.rows]));
  return called('1 tab:\n- '+G.tab+' · sheetId 0 · position 0 · 1000 rows × 26 columns')}};return G}

test('two payments in one minute are two starts, each with the name, the amount and the products of that customer',async t=>{
 const G=google(),R=await app(t,true,{agentOps:{tools:{call:G.call}}}),id=await R.on(paid([sheet(),tell]));
 // the payments file as the app writes it, read by the part that labels paid customers
 const W=await mkdtemp(path.join(tmpdir(),'flow-paid-'));t.after(()=>rm(W,{recursive:true,force:true,maxRetries:3}));const D=path.join(W,'data');await mkdir(path.join(W,a,'.secrets'),{recursive:true});await mkdir(D);await writeFile(path.join(W,a,'.secrets','TRIPAY_API_KEY'),'k');
 const pay=x=>appendFile(path.join(D,'payments.jsonl'),JSON.stringify({at:new Date(T-60e3).toISOString(),agent:a,line:'1',conversation:'c'+x.phone,mode:'live',run:'r',kind:'qris',amounts:[x.total],refs:['T'+x.total],orders:['BM-'+x.total],form:'Nama: '+x.name,ok:true,...x})+'\n');
 await pay({phone:'6280000000001',name:'Nadia',total:150000,products:['Tea','Honey']});await pay({phone:'6280000000002',name:'Sari',total:90000,products:['Oil']});
 const P=createPaidLabels({DATA:D,WORK:W,log(){},now:()=>T,failed:async()=>{},orders:async()=>null,label:async()=>({set:true}),onEvent:(who,e)=>{assert.ok(e.each.length);for(const d of e.each)void R.F.event(who,{type:e.type,data:{...e.data,...d}})},
  fetchImpl:async()=>({ok:true,status:200,json:async()=>({success:true,message:'PAID',data:{status:'PAID'}})})});
 await P.tick();await until(()=>R.sent.length===2);
 assert.deepEqual(G.rows.slice().sort(),[['Nadia','+6280000000001','150000'],['Sari','+6280000000002','90000']].map(r=>r.map(String)).sort());
 assert.deepEqual(R.sent.map(x=>x[3]).sort(),['Nadia paid Rp 150.000 for Tea, Honey','Sari paid Rp 90.000 for Oil']);
 await P.tick();await R.F.tick();assert.equal(R.sent.length,2,'the same payment is not told twice');assert.equal((await R.store.runs(id)).length,2)});

test('a value a payment does not have is refused with the ones it has, when the agent writes it and when it was saved before',async t=>{
 const R=await app(t),bad=paid([{...tell,text:'{start.name} paid {start.data.amount}'}]),r=await R.F.say.call(a,{action:'draft',flow:bad},{chat:'c1',by:'Donna'});
 assert.equal(r.isError,true);assert.match(r.text,/A payment has no .*start\.data\.amount.*start\.data\.total/);assert.equal((await R.store.list()).length,0);
 const old=await R.store.create({flow:{...bad,agent:a},by:'Me'});await R.store.publish(old.id,{by:'Me',base:old.version});
 const on=await R.http(old.id,'/on',{on:true});assert.equal(on.status,400);assert.match(on.body.error,/A payment has no/);assert.doesNotMatch(on.body.error,/start\.|\{/,'no code on a screen')});

test('a flow that also starts by hand says which value is not there then, and one that uses none says nothing',async t=>{
 const R=await app(t),risk=async f=>(await R.go(await R.draft(f,'c'+Math.random()))).risks.find(x=>x.kind==='hand'),both=steps=>({...paid(steps),starts:[...paid([]).starts,{id:'s2',on:'hand'}]});
 const r=await risk(both([tell]));assert.equal(r.at,'s2');assert.match(r.label,/^By hand there is no “name”$/);assert.equal(await risk(both([{...tell,text:'Somebody paid'}])),undefined);assert.equal(await risk(paid([tell])),undefined)});

test('the values to pick from have names and examples, a row shows the columns of the sheet, and days are ticked',async t=>{
 const G=google(),R=await app(t,true,{agentOps:{tools:{call:G.call}}}),id=await R.draft(paid([sheet(),tell])),pick=(at,key,i=id)=>R.go(i,'/pick?at='+at+'&key='+encodeURIComponent(key));
 const row=await pick('a1','args.values');assert.equal(row.kind,'row');assert.deepEqual(row.columns.map(c=>c.name??c),['Name','Phone','Total']);
 const total=row.values.find(x=>x.ref==='start.data.total');assert.ok(total&&/total/i.test(total.label)&&total.example);assert.ok(row.values.every(x=>!/start\.|[{}_]/.test(x.label)),JSON.stringify(row.values.map(x=>x.label)));
 const text=await pick('a2','text');assert.deepEqual(text.values.map(x=>x.ref),row.values.map(x=>x.ref));
 const week=await R.draft({name:'Report',starts:[{id:'s1',on:'time',at:['08:00'],days:[1,2]}],steps:[{id:'a1',do:'send',app:'telegram',to:'me',text:'Hi'}]},'c2'),v=await R.go(week),key=v.starts[0].parts.find(p=>/^days/.test(p.key||''))?.key;
 const days=await pick('s1',key,week);assert.equal(days.multiple,true);assert.equal(days.options.length,7);
 // one cell changed by clicking, and the sentence says it with the names
 const d=await R.go(id,'/draft',{op:{op:'set',at:'a1',key:'args.values',value:[['{start.name}','{start.data.order}']]}});assert.match(JSON.stringify(d.lines),/order/i);assert.doesNotMatch(JSON.stringify(d.lines.map(l=>l.parts.map(p=>p.t??p.text))),/start\./)});

test('the words of a silent stop, a first time and a moment can all be clicked and changed',async t=>{
 const R=await app(t),pick=async(id,line)=>{const v=await R.go(id),l=v.lines.find(x=>x.id===line),out={};for(const p of [...l.parts,...l.sub||[]])if(p.key){const r=await R.http(id,'/pick?at='+(p.at||line)+'&key='+encodeURIComponent(p.key));assert.equal(r.status,200,p.key+' '+JSON.stringify(r.body));out[p.key]=r.body}return out};
 const id=await R.draft(chat([{id:'a1',do:'if',test:{first:['start.contact',7]},then:[hi.id==='a1'?{...hi,id:'a2'}:hi],else:[{id:'a3',do:'stop',why:'greeted before',silent:true}]}]));
 const first=await pick(id,'a1'),days=Object.entries(first).find(([k])=>/first\.1$/.test(k));assert.ok(days);assert.equal(days[1].title,'How many days');assert.equal(days[1].min,1);
 const silent=Object.values(await pick(id,'a3')).find(x=>x.options?.some(o=>o.value===true));assert.ok(silent);assert.deepEqual(silent.options.map(o=>o.label),['Yes','No, Donna answers']);
 const w=await R.draft({name:'Reminder',starts:[{id:'s1',on:'webhook',app:'calendly'}],steps:[{id:'a1',do:'wait',days:1,before:'start.data.start_time'},{id:'a2',do:'send',app:'telegram',to:'me',text:'Soon'}]},'c2');
 const when=await pick(w,'a1');assert.ok(Object.keys(when).includes('before'),Object.keys(when).join())});

test('test with your own words: nothing goes out, the answer shows what would, and only a flow that reads messages asks for them',async t=>{
 const R=await app(t),id=await R.draft(chat([{id:'a1',do:'if',test:{has:['start.text',['price']]},then:[{...hi,id:'a2',text:'It is Rp 50'}],else:[{...hi,id:'a3',text:'A colleague answers soon'}]}]));
 const ex=await R.go(id,'/example');assert.ok(ex.texts[0]);assert.equal(ex.message,true);
 for(const [text,want] of [['What is the price?','It is Rp 50'],['Where are you?','A colleague answers soon']]){const r=await R.go(id,'/test',{text}),out=JSON.stringify(r);assert.ok(out.includes(want),out.slice(0,600));assert.match(out,/your message from an example customer/)}
 assert.equal(R.sent.length,0);
 const other=await R.draft(paid([tell]),'c2');assert.deepEqual(await R.go(other,'/example'),{texts:[]})});

test('broken, put right, tried again: three customers wait, one tap writes the three rows with the repaired flow and nobody is answered twice',async t=>{
 const G=google(),R=await app(t,true,{agentOps:{tools:{call:G.call}}});
 const id=await R.on(chat([sheet({range:'Orders!A:C',values:[['{start.name}','{start.contact}','new']]}),{...hi,id:'a2'}]));
 G.tab='Orders 2027';   // somebody renamed the tab
 for(const n of ['1','2','3'])assert.equal(await R.F.turn(a,msg(n,'Hello','5'+n)),'flow');
 await until(async()=>(await R.store.runs(id)).filter(r=>r.state==='failed').length===3);assert.equal(R.sent.length,3,'the customer is not kept waiting by a list');
 let v=await R.go(id);assert.equal(v.failed,0,'nothing is put right yet');assert.match(JSON.stringify(v.fixes),/a1/);
 await R.go(id,'/draft',{op:{op:'set',at:'a1',key:'args.range',value:'Orders 2027!A:C'}});await R.go(id,'/save',{});v=await R.go(id);assert.equal(v.failed,3);
 const run=(await R.store.runs(id))[0];assert.equal((await R.go(id,'/runs/'+run.id)).run.newer,true);
 await R.go(id,'/again',{});await until(async()=>(await R.store.runs(id)).every(r=>r.state!=='failed'&&r.state!=='running'));
 assert.deepEqual(G.rows.map(r=>r[1]).sort(),['51','52','53']);assert.equal((await R.http(id,'/again',{})).status,409);await R.F.tick();assert.equal(R.sent.length,3,'nobody gets the reply twice');assert.equal((await R.go(id)).failed,0)});

test('the tab gets its old name back: as soon as one run went well the others can be tried again together',async t=>{
 let now=T;const G=google(),R=await app(t,true,{now:()=>now,agentOps:{tools:{call:G.call}}}),id=await R.on(chat([sheet({range:'Orders!A:C',values:[['{start.name}','{start.contact}','new']]}),{...hi,id:'a2'}]));
 const ended=async n=>{await until(async()=>{const l=await R.store.runs(id);return l.length===n&&l.every(r=>['failed','done'].includes(r.state))});return (await R.go(id)).failed};
 G.tab='Orders 2027';for(const n of ['1','2'])await R.F.turn(a,msg(n,'Hello','5'+n));assert.equal(await ended(2),0);
 now+=6e4;G.tab='Orders';await R.F.turn(a,msg('3','Hello','53'));assert.equal(await ended(3),2);
 await R.go(id,'/again',{});assert.equal(await ended(3),0);assert.deepEqual(G.rows.map(r=>r[1]).sort(),['51','52','53']);assert.equal(R.sent.length,3)});

test('a run shows the exact words that went out, and who they went to',async t=>{
 const R=await app(t),id=await R.on(paid([tell]));await R.F.event(a,{type:'payment.paid',data:{id:'1',name:'Nadia',contact:'+6280',total:5,products:'Tea',order:'B',method:'qris',form:'',test:false}});await until(()=>R.sent.length);
 const run=await until(async()=>(await R.store.runs(id)).find(r=>r.state==='done')),v=await R.go(id,'/runs/'+run.id);assert.equal(v.run.sends.length,1);assert.match(JSON.stringify(v.run.sends[0]),/Nadia paid Rp 5 for Tea/)});

test('an empty cell of a sheet is an empty value and not a broken flow',async t=>{
 let now=T,rows=[['Id','Name','Phone'],['1','Ayu','']];const R=await app(t,true,{now:()=>now,agentOps:{tools:{call:async(_,x)=>called((x.arguments||{}).action==='read'?cells(rows,'Leads'):'1 tab:\n- Leads · sheetId 0')}}});
 const id=await R.on({name:'Leads',starts:[{id:'s1',on:'rows',app:'google',tool:'google_sheets',args:{action:'read',range:'Leads!A:C',spreadsheet:'x'},key:'Id',every:5,map:{name:'Name',contact:'Phone'}}],steps:[{id:'a1',do:'send',app:'telegram',to:'me',text:'New lead {start.name}, phone {start.data.Phone}'}]});
 await R.F.tick();now+=6*6e4;rows=[...rows,['2','Budi']];await R.F.tick();await until(()=>R.sent.length);assert.equal(R.sent.length,1);assert.match(R.sent[0][3],/^New lead Budi, phone -$/);await until(async()=>(await R.store.runs(id))[0]?.state==='done')});

test('stock under its own reorder number: two columns are compared, each product is told once, and a product that fills up and runs low again is told again',async t=>{
 let now=T,rows=[['Product','In stock','Reorder below'],['Mug','14','10'],['Cup','25','10']];const R=await app(t,true,{now:()=>now,agentOps:{tools:{call:async(_,x)=>called((x.arguments||{}).action==='read'?cells(rows,'Stock'):'1 tab:\n- Stock · sheetId 0')}}});
 const id=await R.on({name:'Low stock',starts:[{id:'s1',on:'rows',app:'google',tool:'google_sheets',args:{action:'read',range:'Stock!A:C',spreadsheet:'x'},key:'Product',every:5,again:true,where:{lt:['start.data.In stock','start.data.Reorder below']}}],steps:[{id:'a1',do:'send',app:'telegram',to:'me',text:'Order {start.data.Product}, {start.data.In stock} left'}]});
 const look=async n=>{now+=6*6e4;rows=[rows[0],['Mug',String(n),'10'],rows[2]];await R.F.tick();await new Promise(r=>setTimeout(r,60));await until(async()=>!(await R.store.openRuns()).length);return R.sent.map(x=>x[3])};
 await R.F.tick();assert.deepEqual(await look(14),[]);assert.deepEqual(await look(4),['Order Mug, 4 left']);assert.deepEqual(await look(3),['Order Mug, 4 left']);await look(30);assert.deepEqual(await look(2),['Order Mug, 4 left','Order Mug, 2 left']);
 const words=(await R.go(id)).starts[0].parts.map(p=>p.t??p.text).join('');assert.match(words,/In stock is less than Reorder below/);
 const again=await R.go(id,'/pick?at=s1&key=again');assert.deepEqual([again.value,again.options.map(o=>o.label)],[true,['Once','Every time it becomes so']]);
 await R.boot();assert.deepEqual(await look(1),['Order Mug, 4 left','Order Mug, 2 left'],'a restart does not tell it twice');await look(40);await R.boot();assert.equal((await look(1)).length,3);
 // without it a row is told once, whatever happens to it later
 await R.go(id,'/draft',{op:{op:'set',at:'s1',key:'again',value:false}});await R.go(id,'/save',{});
 await look(40);assert.equal((await look(1)).length,3,'the mug was told already');rows[2]=['Cup','5','10'];assert.equal((await look(40)).at(-1),'Order Cup, 5 left');rows[2]=['Cup','25','10'];await look(40);rows[2]=['Cup','5','10'];assert.equal((await look(40)).length,4)});

test('which field holds the phone number may still be open: the flow is there, asks for it, and cannot be turned on before',async t=>{
 const R=await app(t),id=await R.draft({name:'Reminder',starts:[{id:'s1',on:'webhook',app:'calendly',map:{contact:{todo:'Which question asks for the phone number?'},name:'name'}}],steps:[{id:'a1',do:'send',app:'whatsapp',to:'{start.contact}',text:'Hi {start.name}'}]});
 const v=await R.go(id);assert.equal(v.gaps.length,1);assert.match(JSON.stringify(v.gaps),/phone number/);assert.notEqual((await R.http(id,'/on',{on:true})).status,200);assert.notEqual((await R.http(id,'/save',{})).status,500);
 await R.go(id,'/draft',{op:{op:'set',at:'s1',key:'map.contact',value:'answers.phone'}});assert.equal((await R.go(id)).gaps.length,0)});

test('another agent can do the thinking when it is shared with this one, otherwise the refusal says what to do, and a flow somebody else was put into is out of sight',async t=>{
 const flow=chat([{id:'a1',do:'agent',agent:'hanna',job:'Write a friendly answer.',reads:['start.text'],gives:{reply:{type:'text'}}},{id:'a2',do:'ask',question:'Send this?',show:'a1.reply',edit:true},{id:'a3',do:'send',app:'reply',text:'{a2.text}'}]);
 const levels={hanna:'editor',budi:'viewer'},R=await app(t,true,{agentAccess:{levelOn:async(_,b)=>levels[b]||'none'},listAgents:async()=>[a,'hanna','budi'],agentName:x=>({hanna:'Hanna',donna:'Donna'})[x]||x});
 await writeFile(path.join(R.DATA,'agent-setup.json'),'{}');
 const say=async args=>{const r=await R.F.say.call(a,args,{chat:'c1',by:'Donna'});return {bad:r.isError,...JSON.parse(r.text)}};
 assert.match((await say({action:'help'})).help,/"agent":"<that one>" in this step \(hanna \(Hanna\)\)/);
 const d=await say({action:'draft',flow});assert.equal(d.bad,false,d.error);assert.match(d.say.join(' '),/Hanna/);assert.equal((await say({action:'get',id:d.flow})).bad,false);
 const no=await say({action:'draft',flow:{...flow,steps:[{...flow.steps[0],agent:'budi'},...flow.steps.slice(1)]}});assert.equal(no.bad,true);assert.match(no.error,/budi.* is not shared with you/);
 levels.hanna='none';assert.equal((await say({action:'get',id:d.flow})).bad,true);assert.equal((await say({action:'test',id:d.flow})).bad,true);assert.deepEqual((await say({action:'list'})).flows,[]);
 // an agent locked to safe tools gives work to nobody
 levels.hanna='editor';await writeFile(path.join(R.DATA,'agent-setup.json'),JSON.stringify({[a]:{safe:true}}));assert.equal((await say({action:'get',id:d.flow})).bad,true)});
