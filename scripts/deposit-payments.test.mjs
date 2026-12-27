// DP and pelunasan (27 Dec 2026, Amri): the DP comes from the line's rule, the pelunasan is the total minus the paid DP.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {createCustomerTools} from '../app/customer-tools.mjs';
import {createCatalog} from '../app/price-catalog.mjs';
const A='continue-support';
const form=t=>'Nama: Ani Wijaya\nNomor HP: 08123456789\nAlamat Lengkap: Jl. Merdeka 10, Bandung 40111\nPesanan: 1x Reta 10mg\nTotal Pembayaran: *Rp'+t.toLocaleString('id-ID')+'*';
async function line(deposit){
 const W=await mkdtemp(path.join(tmpdir(),'dp-')),D=path.join(W,'data');await mkdir(path.join(W,A,'.tools'),{recursive:true});await writeFile(path.join(W,A,'.tools','qris'),'x');
 const cat=createCatalog({DATA:D,log:()=>{}});await cat.set(A,{currency:'Rp',products:{'reta-10mg':{name:'Reta 10mg',price:3825000}}});
 const s={t:Date.parse('2026-12-27T05:00:00Z'),ran:[]};
 const C=createCustomerTools({WORK:W,DATA:D,catalogOf:a=>cat.of(a),saveDiscount:cat.addDiscount,fetchFn:async()=>{throw Error('no')},formRules:async()=>null,
  payRules:async()=>({currency:'Rp',min:10000,max:5000000,...(deposit?{deposit}:{})}),googleCall:async()=>({}),chatFind:async()=>({}),history:async()=>'',log:()=>{},now:()=>s.t,
  runAsAgent:async(a,tool,argv)=>{s.ran.push(argv.filter(x=>/^\d{1,9}$/.test(x)).join('+'));return {ok:true,out:'[FOTO: qris-1.png] | Rp'+argv[0]}}});
 const run=(name,args)=>C.call(A,C.begin({agent:A,line:'1',conversation:'c1',phone:'6281234567890',mode:'live'}),name,args);
 const pays=async()=>(await readFile(path.join(D,'payments.jsonl'),'utf8')).trim().split('\n').map(l=>JSON.parse(l));
 const markPaid=async p=>{const f=path.join(D,'paid-labels.json');let db={done:{}};try{db=JSON.parse(await readFile(f,'utf8'))}catch{}db.done[p.agent+'|'+p.at+'|'+p.total]={paid:true};await writeFile(f,JSON.stringify(db))};
 return {run,s,pays,markPaid}}
const order={name:'Ani',items:[{id:'reta-10mg',qty:1}],order_form:form(3825000)};

test('dp charges the exact 10% from the line rule, pelunasan the rest after the DP is paid',async()=>{
 const t=await line({percent:10});
 const d=await t.run('create_payment',{...order,stage:'dp'});assert.ok(!d.isError,d.text);assert.deepEqual(t.s.ran,['382500']);
 const [p]=await t.pays();assert.equal(p.stage,'dp');assert.equal(p.total,382500);assert.equal(p.orderTotal,3825000);
 const early=await t.run('create_payment',{...order,stage:'pelunasan'});assert.ok(early.isError);assert.match(early.text,/not confirmed paid/);
 await t.markPaid(p);t.s.t+=86400e3;
 const l=await t.run('create_payment',{...order,stage:'pelunasan'});assert.ok(!l.isError,l.text);assert.deepEqual(t.s.ran,['382500','3442500']);
 const q=(await t.pays())[1];assert.equal(q.stage,'pelunasan');assert.equal(q.total,3442500);assert.equal(q.dpAt,p.at);assert.equal(q.paidBefore,382500);
 await t.markPaid(q);t.s.t+=3600e3;
 const again=await t.run('create_payment',{...order,stage:'pelunasan'});assert.ok(again.isError);assert.match(again.text,/already paid in full/);
});
test('flat DP and the agent cannot set the DP amount',async()=>{
 const t=await line({amount:500000});
 const bad=await t.run('create_payment',{...order,stage:'dp',amounts:[300000]});assert.ok(bad.isError);
 const d=await t.run('create_payment',{...order,stage:'dp'});assert.ok(!d.isError,d.text);assert.deepEqual(t.s.ran,['500000']);
});
test('no DP rule on the line: refused; full stays as before',async()=>{
 const t=await line(null);
 const d=await t.run('create_payment',{...order,stage:'dp'});assert.ok(d.isError);assert.match(d.text,/no DP rule/);
 const f=await t.run('create_payment',order);assert.ok(!f.isError,f.text);assert.deepEqual(t.s.ran,['3825000']);
});
test('a pelunasan with no DP is refused',async()=>{
 const t=await line({percent:10});const l=await t.run('create_payment',{...order,stage:'pelunasan'});assert.ok(l.isError);assert.match(l.text,/No paid DP/);
});
