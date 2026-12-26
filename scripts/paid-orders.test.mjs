// Fixer batch, 8 Nov 2026: one stray note no longer holds a reply, a VA can go to its own limit, check_payment answers from the provider,
// a paid order is posted once to the Orders topic, and a customer's photo reaches the run as a description.
// Run: node --test scripts/paid-orders.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,appendFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createCustomerTools as _createCustomerTools,TOOLS,DEFAULT_VA_MAX,vaMaxOf} from '../app/customer-tools.mjs';
// The amount charged is the total line of the confirmed order form (audit 12 Nov 2026, C2). These tests are about limits, repeats and
// logging on a line without a price list ("prices: form"), so the harness writes the form's total line from the test's order_total.
const createCustomerTools=o=>{const C=_createCustomerTools({...o,payRules:async a=>({prices:'form',...(o.payRules?await o.payRules(a):{})})}),call=C.call;
 C.call=(a,t,n,args)=>call(a,t,n,n==='create_payment'&&args?.order_form&&args.order_total!=null&&!/^total/im.test(args.order_form)?{...args,order_form:args.order_form+'\nTotal Pembayaran: Rp'+args.order_total}:args);return C};

import {orderContextOf} from '../app/paid-labels.mjs';
import {createPaidLabels} from '../app/paid-labels.mjs';
import {splitReply,guardReply} from '../app/kirimdev.mjs';
import {cleanImageText,createImageReader} from '../app/kirimdev-agent.mjs';

const A='cove-support',REF='T1000000000001ABCDE',PHONE='628000000001';
const CTX={title:'Buyer details',missing:'not asked',fields:[{key:'past_use',label:'Past use',ask:'What they used before'},{key:'setup',label:'Setup',ask:'How they will use it'}]};
const tripay=state=>async()=>({ok:true,json:async()=>({success:true,data:{status:state.v}})});
async function make({orders={chatId:-100123,threadId:101,persona:'Sam',currency:'Rp',context:CTX},post=null}={}){
 const W=await mkdtemp(path.join(tmpdir(),'po-')),D=path.join(W,'data');await mkdir(path.join(W,A,'.secrets'),{recursive:true});await mkdir(D,{recursive:true});await writeFile(path.join(W,A,'.secrets','TRIPAY_API_KEY'),'k');
 const posts=[],labels=[],alerts=[],state={v:'UNPAID'};let t=Date.parse('2026-11-08T05:00:00Z');
 const P=createPaidLabels({DATA:D,WORK:W,log:()=>{},failed:async(...a)=>{alerts.push(a)},now:()=>t,fetchImpl:tripay(state),orders:async()=>orders,post:post||(async(a,o,text)=>{posts.push([a,o,text]);return 77}),label:async(a,o)=>{labels.push([a,o]);return {set:true,changed:['+Customer']}}});
 const pay=(o={})=>appendFile(path.join(D,'payments.jsonl'),JSON.stringify({at:new Date(t-60e3).toISOString(),agent:A,line:'1',conversation:'cnv_1',phone:PHONE,mode:'live',run:'r1',kind:'qris',amounts:[1187500],total:1187500,products:['S-MotsC'],refs:[REF],orders:[],name:'Nadia',form:'Nama: Nadia\nProduk: Widget',ok:true,...o})+'\n');
 return {W,D,P,posts,labels,alerts,state,pay,later:ms=>{t+=ms}}}

test('one bracketed note about a photo is dropped and the rest goes out (DRAFT #32)',()=>{
 const g=guardReply(splitReply('Ini paket kit-nya kak.\n[Send kit photo template nt_kit_basic and nt_kit_pen]\n[TEMPLATE: nt_kit_basic]\n[TEMPLATE: nt_kit_pen]'));
 assert.equal(g.hold,null);assert.deepEqual(g.parts,['Ini paket kit-nya kak.','[TEMPLATE: nt_kit_basic]','[TEMPLATE: nt_kit_pen]']);assert.equal(g.dropped.length,1)});
test('a reply of only notes is still shown to a person, and team notes in a sentence still hold it',()=>{
 const g=guardReply(['[Kirim foto kit]']);assert.ok(g.hold);assert.equal(g.removed.length,1);assert.deepEqual(g.parts,['[Kirim foto kit]']);
 assert.ok(guardReply(['Halo kak.\nCatatan untuk tim: cek stok']).hold)});

const FORM='Nama: Nadia Putri\nAlamat: Jl. Melati No. 5, Jakarta Selatan\nNo HP: 0812xxxx\nProduk: Widget 10 x1\nTotal: Rp5.700.000';
test('a VA has its own limit, above the QRIS limit',async()=>{
 assert.equal(vaMaxOf({max:5000000}),DEFAULT_VA_MAX);assert.equal(vaMaxOf({vaMax:7000000,max:5000000}),7000000);
 const t=TOOLS('pay',{min:10000,max:5000000},{},false).find(x=>x.name==='create_payment');assert.equal(t.inputSchema.properties.amounts.items.maximum,DEFAULT_VA_MAX);
 const W=await mkdtemp(path.join(tmpdir(),'va-')),D=path.join(W,'d');await mkdir(path.join(W,A,'.tools'),{recursive:true});await writeFile(path.join(W,A,'.tools','pay'),'x');const ran=[];
 const C=createCustomerTools({WORK:W,DATA:D,payRules:async()=>({min:10000,max:5000000}),googleCall:async()=>({}),chatFind:async()=>({}),history:async()=>'',log:()=>{},runAsAgent:async(a,tool,argv)=>{ran.push(argv);return {ok:true,out:'sent'}}});
 const tok=C.begin({agent:A,line:'1',conversation:'cnv_1',phone:PHONE,mode:'test'});
 assert.equal((await C.call(A,tok,'create_payment',{kind:'va',bank:'BRI',amounts:[5700000],name:'N',order_total:5700000,order_form:FORM})).text,'sent');
 assert.ok((await C.call(A,tok,'create_payment',{kind:'qris',amounts:[5700000],name:'N',order_total:5700000,order_form:FORM})).isError);
 assert.ok((await C.call(A,tok,'create_payment',{kind:'va',bank:'BRI',amounts:[10000001],name:'N',order_total:10000001,order_form:FORM})).isError);
 assert.equal(ran.length,1);assert.match(await readFile(path.join(D,'payments.jsonl'),'utf8'),/"form":"Nama: Nadia Putri/)});

test('check_payment answers for this customer only, from the provider',async()=>{const s=await make();await s.pay();await s.pay({phone:'628111111111',total:999});
 assert.deepEqual((await s.P.statusFor(A,PHONE)).map(x=>[x.total,x.status]),[[1187500,'UNPAID']]);s.state.v='PAID';
 assert.equal((await s.P.statusFor(A,PHONE))[0].status,'PAID');assert.deepEqual(await s.P.statusFor(A,'620000000'),[]);
 const C=createCustomerTools({WORK:s.W,DATA:s.D,payments:s.P,googleCall:async()=>({}),chatFind:async()=>({}),history:async()=>'',log:()=>{},runAsAgent:async()=>({})});const tok=C.begin({agent:A,line:'1',conversation:'cnv_1',phone:PHONE,mode:'live'});
 assert.match((await C.call(A,tok,'check_payment',{})).text,/1,187,500: PAID/);for(let i=0;i<4;i++)await C.call(A,tok,'check_payment',{});assert.ok((await C.call(A,tok,'check_payment',{})).isError)});

test('payment checks never reuse an earlier conversation, reset or confirmed order (ie33cf6cd)',async()=>{
 const s=await make();s.state.v='PAID';await s.pay({line:'1'});
 const scope={line:'1',conversation:'cnv_1',since:'2026-11-08T04:00:00Z',run:'new-run'};
 assert.deepEqual(await s.P.statusFor(A,PHONE,{...scope,conversation:'other'}),[]);
 assert.deepEqual(await s.P.statusFor(A,PHONE,{...scope,since:'2026-11-08T05:00:00Z'}),[]);
 assert.equal((await s.P.statusFor(A,PHONE,scope))[0].status,'PAID');
 assert.deepEqual(await s.P.statusFor(A,PHONE,{...scope,run:'next-order'}),[]);
 assert.equal((await s.P.statusFor(A,PHONE,scope))[0].status,'PAID','same run can retry');
 await s.pay({line:'1',at:'2026-11-08T05:00:00Z',refs:[]});
 assert.equal((await s.P.statusFor(A,PHONE,{...scope,run:'next-order'}))[0].status,'UNKNOWN','never fall back to old PAID');
 const C=createCustomerTools({WORK:s.W,DATA:s.D,payments:s.P,log:()=>{}});
 const token=C.begin({agent:A,line:'1',conversation:'cnv_1',phone:PHONE,since:'2026-11-08T05:01:00Z'});
 const reply=await C.call(A,token,'check_payment');
 assert.match(reply.text,/No payment made for this order yet/);
 assert.doesNotMatch(reply.text,/: PAID/);
});

test('a paid order is posted once with its form, nothing before it is paid',async()=>{const s=await make();await s.pay();
 await s.P.tick();assert.equal(s.posts.length,0);s.state.v='PAID';await s.P.tick();await s.P.tick();
 assert.equal(s.posts.length,1);assert.deepEqual(s.posts[0][1].threadId,101);assert.match(s.posts[0][2],/PAID ORDER \(Sam, Nadia, \+628000000001\)/);assert.match(s.posts[0][2],/Produk: Widget/);assert.equal(s.labels.length,1);
 assert.equal((await s.P.postOrder(A,PHONE,'again')).already,true);assert.equal(s.posts.length,1)});
test('a paid bundle\'s post lists its parts with their share of the amount; an order with no bundle has no Items line (30 Nov 2026)',async()=>{
 const s=await make();await s.pay({lines:[{id:'kit',bundle:'Ready-to-Use Pen',name:'Retatrutide 10mg',qty:1,amount:3420000},{id:'kit',bundle:'Ready-to-Use Pen',name:'Add On Pen',qty:1,amount:950000}]});s.state.v='PAID';await s.P.tick();
 assert.match(s.posts[0][2],/Products: S-MotsC\nItems: 1x Retatrutide 10mg Rp 3,420,000, 1x Add On Pen Rp 950,000\n/);
 const n=await make();await n.pay({lines:[{id:'w',name:'Widget',qty:1,amount:1187500}]});n.state.v='PAID';await n.P.tick();assert.doesNotMatch(n.posts[0][2],/Items:/)});
test('a failed post is tried again without labelling twice; a line with no Orders topic posts nothing',async()=>{let fail=2,sent=0;const s=await make({post:async()=>{if(fail-->0)return false;sent++;return 5}});await s.pay();s.state.v='PAID';
 await s.P.tick();await s.P.tick();assert.equal(sent,0);await s.P.tick();await s.P.tick();assert.equal(sent,1);assert.equal(s.labels.length,1);
 const n=await make({orders:null});await n.pay();n.state.v='PAID';await n.P.tick();assert.equal(n.posts.length,0);assert.equal(n.labels.length,1);assert.match((await n.P.postOrder(A,PHONE,'x')).why,/No Orders topic/)});
test('payments labelled before this are not posted by themselves, and post_order needs a paid payment',async()=>{const s=await make();await s.pay();s.state.v='PAID';
 const at=JSON.parse((await readFile(path.join(s.D,'payments.jsonl'),'utf8')).trim()).at;await writeFile(path.join(s.D,'paid-labels.json'),JSON.stringify({done:{[A+'|'+at+'|1187500']:{state:'labelled',at:Date.now()}}}));
 await s.P.tick();assert.equal(s.posts.length,0);assert.equal((await s.P.postOrder(A,PHONE,'Nama: Nadia')).posted,true);assert.match(s.posts[0][2],/Nama: Nadia/);
 s.state.v='UNPAID';const u=await make();await u.pay();assert.match((await u.P.postOrder(A,PHONE,'x')).why,/PAID yet/)});

test('a photo is read with the customer tool set and no run key, and the session line is not kept',async()=>{let seen;const r=createImageReader({home:'/h',live:true,execute:(bin,args,opt,cb)=>{seen={args,env:opt.env};cb(null,'A BCA transfer receipt for Rp1.187.500.\n\nsession_id: local-abc\n')}});
 assert.equal(await r(A,'/d/x.jpeg'),'A BCA transfer receipt for Rp1.187.500.');assert.deepEqual(seen.args.slice(0,9),['-p',A,'chat','-Q','--source','tool','-t','aqeelos-customer','--image']);assert.equal(seen.env,undefined);assert.equal(cleanImageText('session_id: x'),'')});

test('buyer context: auto-post carries past_use and setup from the payment, or not asked with an alert',async()=>{const s=await make();await s.pay({past_use:'Widget once a day',setup:'Kit: ready made'});s.state.v='PAID';await s.P.tick();
 assert.match(s.posts[0][2],/Buyer details\*\n- Past use: Widget once a day\n- Setup: Kit: ready made/);assert.equal(s.alerts.length,0);
 const u=await make();await u.pay();u.state.v='PAID';await u.P.tick();assert.match(u.posts[0][2],/Past use: not asked\n- Setup: not asked/);assert.equal(u.alerts.length,1);assert.equal(u.alerts[0][0],A)});
test('post_order requires past_use and setup and posts them',async()=>{const s=await make();await s.pay();s.state.v='PAID';
 const at=JSON.parse((await readFile(path.join(s.D,'payments.jsonl'),'utf8')).trim()).at;await writeFile(path.join(s.D,'paid-labels.json'),JSON.stringify({done:{[A+'|'+at+'|1187500']:{state:'labelled',at:Date.now()}}}));
 const C=createCustomerTools({WORK:s.W,DATA:s.D,payments:s.P,payRules:async()=>({orderContext:CTX}),googleCall:async()=>({}),chatFind:async()=>({}),history:async()=>'',log:()=>{},runAsAgent:async()=>({})});const tok=C.begin({agent:A,line:'1',conversation:'cnv_1',phone:PHONE,mode:'live'});
 assert.ok((await C.call(A,tok,'post_order',{order_form:'Nama: Nadia',past_use:'Never'})).isError);assert.equal(s.posts.length,0);
 assert.equal((await C.call(A,tok,'post_order',{order_form:'Nama: Nadia',past_use:'Never',setup:'Kit: assisted'})).text,'Posted to the Orders topic.');
 assert.match(s.posts[0][2],/Past use: Never\n- Setup: Kit: assisted/);
 const po=TOOLS('pay',{min:1,max:9,orderContext:CTX},{},false,true);assert.deepEqual(po.find(x=>x.name==='post_order').inputSchema.required,['order_form','past_use','setup'])});
test('a line with no order details asks for none and posts no details block',async()=>{assert.deepEqual(TOOLS('pay',{min:1,max:9},{},false,true).find(x=>x.name==='post_order').inputSchema.required,['order_form']);
 const s=await make({orders:{chatId:-100123,threadId:101,persona:'Sam',currency:'Rp'}});await s.pay();s.state.v='PAID';await s.P.tick();assert.doesNotMatch(s.posts[0][2],/Buyer details/);assert.equal(s.alerts.length,0)});
test('a reserved or malformed key is not an order detail',()=>{assert.deepEqual(orderContextOf({orderContext:{fields:[{key:'amounts',label:'x'},{key:'Bad Key',label:'y'},{key:'ok',label:'z'}]}}).fields.map(f=>f.key),['ok'])});

test('check_payment marks a tester\'s test-amount QRIS as standing for the full order (i9530ba20)',async()=>{const s=await make();await s.pay({total:10000,amounts:[10000],testAmount:true,orderTotal:955000});s.state.v='PAID';
 const st=await s.P.statusFor(A,PHONE);assert.deepEqual(st.map(x=>[x.total,x.status,x.testAmount,x.orderTotal]),[[10000,'PAID',true,955000]]);
 const C=createCustomerTools({WORK:s.W,DATA:s.D,payments:s.P,googleCall:async()=>({}),chatFind:async()=>({}),history:async()=>'',log:()=>{},runAsAgent:async()=>({})});const tok=C.begin({agent:A,line:'1',conversation:'cnv_1',phone:PHONE,mode:'test',tester:true});
 const x=(await C.call(A,tok,'check_payment',{})).text;assert.match(x,/10,000: PAID \(TEST payment/);assert.match(x,/955,000/);assert.match(x,/send your payment-confirmed message right away/)});

// Audit H1 (12 Nov 2026): while labelling failed, the order was posted to the team again on every tick and payment.paid fired each time,
// because the record of the failed try had no time and the clean-up deleted it in the same tick.
test('labelling keeps failing: the order is posted once, payment.paid is told once, and it closes after five tries',async()=>{
 const W=await mkdtemp(path.join(tmpdir(),'h1-')),D=path.join(W,'data');await mkdir(path.join(W,A,'.secrets'),{recursive:true});await mkdir(D,{recursive:true});await writeFile(path.join(W,A,'.secrets','TRIPAY_API_KEY'),'k');
 let t=Date.parse('2026-11-08T05:00:00Z'),posts=0,labelTries=0;const events=[];
 const P=createPaidLabels({DATA:D,WORK:W,log:()=>{},now:()=>t,fetchImpl:tripay({v:'PAID'}),orders:async()=>({chatId:-100123,threadId:101,persona:'Sam',currency:'Rp'}),post:async()=>{posts++;return 77},
  onEvent:(a,e)=>events.push(e.type),label:async()=>{labelTries++;throw Error('Kirimdev answered 503')}});
 await appendFile(path.join(D,'payments.jsonl'),JSON.stringify({at:new Date(t-60e3).toISOString(),agent:A,line:'1',conversation:'cnv_1',phone:PHONE,mode:'live',run:'r1',kind:'qris',amounts:[100000],total:100000,products:[],refs:[REF],orders:[],name:'N',form:'f',ok:true})+'\n');
 const rec=async()=>Object.values(JSON.parse(await readFile(path.join(D,'paid-labels.json'),'utf8')).done)[0];
 for(let i=0;i<6;i++){await P.tick();await new Promise(r=>setImmediate(r));t+=60e3;
  if(i===0){const r=await rec();assert.equal(r.tries,1,'the failed try is remembered');assert.equal(typeof r.at,'number');assert.equal(r.paid,true);assert.equal(r.order.state,'posted')}}
 assert.equal(posts,1,'the order went to the team once');assert.deepEqual(events.filter(e=>e==='payment.paid'),['payment.paid']);assert.deepEqual(events.filter(e=>e==='order.posted'),['order.posted']);
 assert.equal(labelTries,5,'five tries, then it stops');const r=await rec();assert.equal(r.state,'closed');assert.match(r.why,/labels failed/);
 // and a later tick does nothing more
 await P.tick();assert.equal(posts,1);assert.equal(labelTries,5)});

test('a record written before records carried a time is kept (and stamped), not deleted and done again',async()=>{
 const W=await mkdtemp(path.join(tmpdir(),'h1b-')),D=path.join(W,'data');await mkdir(path.join(W,A,'.secrets'),{recursive:true});await mkdir(D,{recursive:true});await writeFile(path.join(W,A,'.secrets','TRIPAY_API_KEY'),'k');
 const t=Date.parse('2026-11-08T05:00:00Z'),at=new Date(t-60e3).toISOString();let posts=0,labels=0;
 await writeFile(path.join(D,'paid-labels.json'),JSON.stringify({done:{[A+'|'+at+'|100000']:{tries:2,paid:true,order:{state:'posted',at:t-30e3},refs:[REF]}}}));
 await appendFile(path.join(D,'payments.jsonl'),JSON.stringify({at,agent:A,line:'1',conversation:'cnv_1',phone:PHONE,mode:'live',run:'r1',kind:'qris',amounts:[100000],total:100000,products:[],refs:[REF],orders:[],ok:true})+'\n');
 const P=createPaidLabels({DATA:D,WORK:W,log:()=>{},now:()=>t,fetchImpl:tripay({v:'PAID'}),orders:async()=>({chatId:-1,threadId:1,persona:'S',currency:'Rp'}),post:async()=>{posts++;return 1},label:async()=>{labels++;return {set:true,changed:[]}}});
 await P.tick();assert.equal(posts,0,'already posted: not again');assert.equal(labels,1);
 const r=Object.values(JSON.parse(await readFile(path.join(D,'paid-labels.json'),'utf8')).done)[0];assert.equal(r.state,'labelled')});
// ---- audit 12 Nov 2026, H8b: a split payment that is only partly paid tells the team and stays open
test('a part-paid split payment: one team post and one Health line, no labels, not closed as unpaid, check_payment keeps saying PARTLY_PAID',async()=>{
 const W=await mkdtemp(path.join(tmpdir(),'pp-')),D=path.join(W,'data');await mkdir(D,{recursive:true});const posts=[],labels=[],alerts=[],asked=[];let t=Date.parse('2026-11-08T05:00:00Z');
 const states={T1000000000001AAAAA:'PAID',T1000000000002BBBBB:'EXPIRED'};
 const P=createPaidLabels({DATA:D,WORK:W,log:()=>{},now:()=>t,keyOf:async(a,n)=>{asked.push(n);return 'key-from-the-app'},failed:async(...a)=>{alerts.push(a)},orders:async()=>({chatId:-100123,threadId:101,persona:'Sam',currency:'Rp'}),
  post:async(a,o,text)=>{posts.push([a,o,text]);return 77},label:async(a,o)=>{labels.push([a,o]);return {set:true}},
  fetchImpl:async(url,o)=>{assert.equal(o.headers.authorization,'Bearer key-from-the-app');const ref=new URL(url).searchParams.get('reference');return {ok:true,json:async()=>({success:true,data:{status:states[ref]}})}}});
 await appendFile(path.join(D,'payments.jsonl'),JSON.stringify({at:new Date(t-60e3).toISOString(),agent:A,line:'1',conversation:'cnv_1',phone:PHONE,mode:'live',run:'r1',kind:'qris',amounts:[5000000,700000],total:5700000,products:['S-X'],refs:Object.keys(states),orders:[],name:'Nadia',form:'Nama: Nadia\nTotal Pembayaran: Rp5.700.000',ok:true})+'\n');
 await P.tick();await P.tick();t+=60e3;await P.tick();
 assert.equal(posts.length,1,'told once');assert.match(posts[0][2],/PARTLY PAID ORDER[\s\S]*Rp 5,000,000 of Rp 5,700,000 paid; the rest expired[\s\S]*stays open/i);assert.equal(posts[0][1].threadId,101);
 assert.equal(alerts.length,1);assert.equal(alerts[0][1].split('|')[0],'part-paid');assert.ok(!alerts[0].join(' ').includes(PHONE),'Health shows the last four digits only');
 assert.equal(labels.length,0,'no Customer or S- labels for a part payment');
 const db=JSON.parse(await readFile(path.join(D,'paid-labels.json'),'utf8'));assert.equal(Object.values(db.done)[0].state,'partly');assert.equal(Object.values(db.done)[0].paid,5000000);
 assert.equal((await P.statusFor(A,PHONE))[0].status,'PARTLY_PAID');assert.ok(asked.includes('TRIPAY_API_KEY'))});
test('every part expired or failed with nothing paid is still closed quietly',async()=>{const s=await make();s.state.v='EXPIRED';await s.pay();await s.P.tick();
 assert.equal(s.posts.length,0);assert.equal(s.alerts.length,0);assert.equal(Object.values(JSON.parse(await readFile(path.join(s.D,'paid-labels.json'),'utf8')).done)[0].state,'closed')});

// a forwarded order carries the customer's earlier orders and past-use answers (owner, 14 Nov 2026); "not asked" is a gap
test('the order post lists the customer\'s earlier orders; the line\'s own "not asked" counts as a gap',async()=>{const s=await make();
 await s.pay({past_use:'Widget once a day',setup:'Kit: ready made'});s.state.v='PAID';await s.P.tick();
 const u=await make();await writeFile(path.join(u.D,'payments.jsonl'),JSON.stringify({agent:A,phone:PHONE,ok:true,at:'2026-11-01T10:00:00Z',total:300000,products:['Kit A'],context:{past_use:'Widget twice a week'}})+'\n');
 await u.pay({past_use:'not asked',setup:'Kit: ready made'});u.state.v='PAID';await u.P.tick();
 assert.match(u.posts.at(-1)[2],/Earlier orders \(1\):\n- 2026-11-01, [^\n]*300,000, Kit A\n  Past use: Widget twice a week/);
 assert.ok(u.alerts.length>=1,'"not asked" raised the missing-context alert')});

// paid orders also go to the line's other topics (forwardPaidTo, 30 Nov 2026: the company group's Sales and Packing topics, copied by hand before)
const MAIN={chatId:-100123,threadId:101,persona:'Sam',currency:'Rp'},FWD=[{chatId:-100999,threadId:7},{chatId:-100999,threadId:8}];
const where=s=>s.posts.map(x=>[x[1].chatId,x[1].threadId]);
test('a paid order goes to the Orders topic, then once to each forward topic with the same text; a failed forward is on Health and changes nothing else',async()=>{
 const s=await make({orders:{...MAIN,forward:[...FWD,{chatId:-100777}]}});await s.pay();s.state.v='PAID';await s.P.tick();await s.P.tick();
 assert.deepEqual(where(s),[[-100123,101],[-100999,7],[-100999,8],[-100777,null]],'a target with no topic does not take the Orders topic');assert.ok(s.posts.every(x=>x[2]===s.posts[0][2]),'the same text');
 const sent=[],f=await make({orders:{...MAIN,forward:FWD},post:async(a,o)=>{sent.push(o.threadId);return o.threadId!==7}});await f.pay();f.state.v='PAID';await f.P.tick();f.later(60e3);await f.P.tick();
 assert.deepEqual(sent,[101,7,8],'no retry of the forward, no second main post');assert.equal(f.alerts.length,1);assert.match(f.alerts[0].join(' '),/^cove-support order-check\|copy\|.*not copied to every topic.*1 of 2 copies/);assert.equal(f.labels.length,1);
 assert.equal(Object.values(JSON.parse(await readFile(path.join(f.D,'paid-labels.json'),'utf8')).done)[0].order.state,'posted');
 const tried=[],m=await make({orders:{...MAIN,forward:FWD},post:async(a,o)=>{tried.push(o.threadId);return false}});await m.pay();m.state.v='PAID';await m.P.tick();assert.deepEqual(tried,[101],'no forward before the main post went through');
 assert.match(await readFile(new URL('../app/server.mjs',import.meta.url),'utf8'),/const lineOrders=[^\n]*forward:l\.forwardPaidTo/,'the line\'s forwardPaidTo reaches sendOrder')});
test('a Test-mode order goes to the Orders topic only, and to a forward target marked test:true',async()=>{
 const s=await make({orders:{...MAIN,forward:FWD}});await s.pay({mode:'test'});s.state.v='PAID';await s.P.tick();
 assert.deepEqual(where(s),[[-100123,101]]);assert.match(s.posts[0][2],/^🧪 TEST /);
 const t=await make({orders:{...MAIN,forward:[...FWD,{chatId:-100555,threadId:9,test:true}]}});await t.pay({mode:'test'});t.state.v='PAID';await t.P.tick();
 assert.deepEqual(where(t),[[-100123,101],[-100555,9]]);
 const l=await make({orders:{...MAIN,forward:[{chatId:-100555,threadId:9,test:true}]}});await l.pay();l.state.v='PAID';await l.P.tick();assert.deepEqual(where(l),[[-100123,101],[-100555,9]],'a test target gets live orders too')});

// "tes lunas" (4 Dec 2026, kirimdev.mjs): a tester's Test-mode payment taken as PAID with no provider call; the same path as a real one, once
test('simulate: a Test-mode payment goes through the paid path once with no provider call, marked simulated; never a live payment',async()=>{
 const s=await make({orders:{...MAIN,forward:[{chatId:-100999,threadId:7},{chatId:-100555,threadId:9,test:true}]}});let fetched=0;
 const evs=[],P=createPaidLabels({DATA:s.D,WORK:s.W,log:()=>{},now:()=>Date.parse('2026-11-08T05:00:00Z'),fetchImpl:async()=>{fetched++;throw Error('no provider in this test')},orders:async()=>({...MAIN,forward:[{chatId:-100999,threadId:7},{chatId:-100555,threadId:9,test:true}]}),
  post:async(a,o,text)=>{s.posts.push([a,o,text]);return 77},label:async(a,o)=>{s.labels.push([a,o]);return {set:true,changed:['+Customer']}},protocol:async()=>'sent',onEvent:(a,e)=>evs.push(e.type)});
 assert.deepEqual(await P.simulate(A,PHONE),{found:false},'no payment yet');
 const l=await make();await l.pay({mode:'live'});assert.deepEqual(await createPaidLabels({DATA:l.D,WORK:l.W,log:()=>{},now:()=>Date.parse('2026-11-08T05:00:00Z'),label:async()=>({})}).simulate(A,PHONE),{found:false},'a live payment is never simulated');
 await s.pay({mode:'test',at:new Date(Date.parse('2026-11-08T05:00:00Z')-30e3).toISOString()});
 assert.deepEqual(await P.simulate(A,PHONE),{found:true});await new Promise(r=>setImmediate(r));
 assert.equal(fetched,0,'the provider is never asked');assert.deepEqual(where(s),[[-100123,101],[-100555,9]],'Orders topic and the test:true forward only');
 assert.match(s.posts[0][2],/^🧪 TEST SIMULATED, NO MONEY RECEIVED 🧾 PAID ORDER/);assert.equal(s.labels.length,1);assert.deepEqual(s.labels[0][1].add,['Customer','S-MotsC']);
 const rec=Object.values(JSON.parse(await readFile(path.join(s.D,'paid-labels.json'),'utf8')).done)[0];assert.equal(rec.simulated,true);assert.equal(rec.state,'labelled');assert.equal(rec.protocol.n,0);
 assert.deepEqual(evs,['payment.paid','order.posted']);
 assert.deepEqual(await P.simulate(A,PHONE),{found:true,already:true});await P.tick();assert.equal(s.posts.length,2,'a second "tes lunas" or tick posts nothing more');
 assert.equal((await P.statusFor(A,PHONE))[0].status,'PAID','check_payment answers PAID for it, still with no provider call');assert.equal(fetched,0);
});

// ---- 27 Dec 2026: an order is never posted twice. Before, the record was saved only when the whole minute's work was done.
const recOf=async s=>Object.values(JSON.parse(await readFile(path.join(s.D,'paid-labels.json'),'utf8')).done)[0];
test('aqeelOS stops right after the post: the order is not posted again, the team is told to look, and the labels still follow',async()=>{
 let go;const cut=new Promise(r=>{go=r});let posts=0;const s=await make({post:async()=>{posts++;go();return new Promise(()=>{})}});await s.pay();s.state.v='PAID';
 s.P.tick();await cut;assert.equal((await recOf(s)).order.state,'sending','written down before the post leaves');
 const labels=[],alerts=[],evs=[],notes=[];const P=createPaidLabels({DATA:s.D,WORK:s.W,log:()=>{},now:()=>Date.parse('2026-11-08T05:01:00Z'),fetchImpl:tripay({v:'PAID'}),failed:async(...a)=>{alerts.push(a)},onEvent:(a,e)=>evs.push(e.type),
  orders:async()=>({chatId:-1,threadId:1,persona:'Sam',currency:'Rp',forward:[{chatId:-2,threadId:2}]}),post:async(a,t,text)=>{if(/PAID ORDER/.test(text))posts++;else notes.push([t.chatId,text]);return 1},label:async()=>{labels.push(1);return {set:true,changed:[]}}});
 await P.tick();await P.tick();assert.equal(posts,1,'one post, whatever happened');assert.equal(labels.length,1);assert.equal(alerts.length,1);assert.match(alerts[0].join(' '),/not sent again.*A person looks in the Orders topic and the other topics/);assert.equal(alerts[0][1].split('|')[0],'order-check','for people, never for the agent to "fix"');
 assert.deepEqual(notes.map(n=>n[0]),[-1,-2],'the people who pack read it where the order should be');assert.match(notes[0][1],/^⚠️ CHECK THIS ORDER .*\n.*If you do not see it above/);
 assert.ok(!alerts[0].join(' ').includes(PHONE));const r=await recOf(s);assert.equal(r.state,'labelled');assert.equal(r.order.state,'unsure');await new Promise(r=>setImmediate(r));assert.deepEqual(evs,[],'payment.paid was told before the cut, and an order nobody confirmed is not "posted"');
 const again=await P.postOrder(A,PHONE,'x');assert.equal(again.posted,false);assert.match(again.why,/Do not post it again/);assert.equal(posts,1)});
test('Telegram does not answer: not posted again, by the minute check or by the agent',async()=>{let posts=0;const s=await make({post:async(a,t,x)=>{if(/PAID ORDER/.test(x))posts++;return null}});await s.pay();s.state.v='PAID';
 for(let i=0;i<3;i++){await s.P.tick();s.later(60e3)}assert.equal(posts,1);assert.equal(s.alerts.length,1);assert.equal(s.labels.length,1);assert.match((await s.P.postOrder(A,PHONE,'x')).why,/not confirmed/);assert.equal(posts,1);
 let n=0;const u=await make({post:async(a,t,x)=>{if(/PAID ORDER/.test(x))n++;return null}});await u.pay();u.state.v='PAID';assert.match((await u.P.postOrder(A,PHONE,'x')).why,/not confirmed/);await u.P.tick();assert.equal(n,1,'the minute check leaves the agent\'s post alone')});
test('a part-paid order whose message was cut off by a restart: told once in the topic, and Health says to look',async()=>{
 let go;const cut=new Promise(r=>{go=r});let posts=0;const s=await make({post:async()=>{posts++;go();return new Promise(()=>{})}}),st={AAA:'PAID',BBB:'EXPIRED'};
 const f=async u=>({ok:true,json:async()=>({success:true,data:{status:st[new URL(u).searchParams.get('reference')]}})}),alerts=[];
 const mk=(post,t)=>createPaidLabels({DATA:s.D,WORK:s.W,log:()=>{},now:()=>Date.parse(t),fetchImpl:f,failed:async(...a)=>{alerts.push(a)},orders:async()=>({chatId:-1,persona:'Sam',currency:'Rp'}),post,label:async()=>({set:true})});
 await s.pay({refs:['AAA','BBB'],amounts:[1000000,187500]});mk(async()=>{posts++;go();return new Promise(()=>{})},'2026-11-08T05:00:00Z').tick();await cut;assert.equal((await recOf(s)).told,'sending');
 const P=mk(async()=>{posts++;return 1},'2026-11-08T05:01:00Z');await P.tick();await P.tick();assert.equal(posts,1);assert.equal(alerts.length,1);assert.match(alerts[0].join(' '),/look in the Orders topic/);assert.equal((await recOf(s)).state,'partly')});
test('the Orders topic gave no answer: the copies still go to the other topics, and only the Orders topic is asked to look',async()=>{const got=[];
 const s=await make({orders:{...MAIN,forward:FWD},post:async(a,t,x)=>{got.push([t.threadId,/PAID ORDER/.test(x)?'order':'check']);return t.threadId===101?null:5}});await s.pay();s.state.v='PAID';await s.P.tick();await s.P.tick();
 assert.deepEqual(got,[[101,'order'],[7,'order'],[8,'order'],[101,'check']]);assert.equal(s.alerts.length,1);assert.equal((await recOf(s)).order.state,'unsure')});
test('the events are told as soon as each state is saved: a restart during the labels loses none, and none comes twice',async()=>{const s=await make(),evs=[];let go;const cut=new Promise(r=>{go=r});
 const mk=label=>createPaidLabels({DATA:s.D,WORK:s.W,log:()=>{},now:()=>Date.parse('2026-11-08T05:00:00Z'),fetchImpl:tripay({v:'PAID'}),onEvent:(a,e)=>evs.push(e.type),orders:async()=>MAIN,post:async()=>7,label});
 await s.pay();mk(()=>{go();return new Promise(()=>{})}).tick();await cut;await new Promise(r=>setImmediate(r));assert.deepEqual(evs,['payment.paid','order.posted']);
 await mk(async()=>({set:true,changed:[]})).tick();await new Promise(r=>setImmediate(r));assert.deepEqual(evs,['payment.paid','order.posted']);assert.equal((await recOf(s)).state,'labelled')});
