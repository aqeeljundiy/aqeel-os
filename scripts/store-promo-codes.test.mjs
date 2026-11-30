// A promo code the price list does not have is checked with the line's store (29 Nov 2026: SYLVIA5 is valid in the Continue store, the
// list knew only IG5, AMRI5 and THREADS5, the reply was held 20 minutes). Run: node --test scripts/store-promo-codes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createCustomerTools} from '../app/customer-tools.mjs';
import {createCatalog,cleanCatalog} from '../app/price-catalog.mjs';
import {catalogRows,catalogFromRows} from '../app/kirimdev-settings.mjs';

const A='continue-support',FORM='Nama: Ani Wijaya\nNomor HP: 08123456789\nAlamat Lengkap: Jl. Merdeka 10, Bandung 40111\nPesanan: 1x Reta 10mg\nVoucher: SYLVIA5\nTotal Pembayaran: *Rp3.040.000*';
// a voucher as the Continue store keeps it (continue-storefront vouchers.mjs saveVoucher)
const V=o=>({id:'v-'+o.code,type:'percent',value:5,minimum:0,limit:null,starts:'',ends:'',active:true,combinable:true,products:[],oncePerCustomer:false,currency:'IDR',...o});
async function line({vouchers=[V({code:'IG5'}),V({code:'SYLVIA5'})],store=true}={}){
 const W=await mkdtemp(path.join(tmpdir(),'spc-')),D=path.join(W,'data');await mkdir(path.join(W,A,'.secrets'),{recursive:true});await mkdir(path.join(W,A,'.tools'),{recursive:true});
 await writeFile(path.join(W,A,'.secrets','STORE_PW'),'pw\n');await writeFile(path.join(W,A,'.tools','qris'),'x');
 const cat=createCatalog({DATA:D,log:()=>{}});await cat.set(A,{currency:'Rp',products:{'reta-10mg':{name:'Reta 10mg',price:3200000}},discounts:{IG5:{percent:5}}});
 const s={t:Date.parse('2026-11-29T05:00:00Z'),asked:0,vouchers,down:false,ran:[]};
 const fetchFn=async u=>{if(s.down)throw new Error('connect ECONNREFUSED');if(u.endsWith('/api/login'))return {ok:true,status:200,headers:{getSetCookie:()=>['sess=1; Path=/']}};
  assert.equal(u,'https://store.example/api/admin/business?days=1');s.asked++;return {ok:true,status:200,json:async()=>({vouchers:s.vouchers})}};
 const C=createCustomerTools({WORK:W,DATA:D,catalogOf:a=>cat.of(a),saveDiscount:cat.addDiscount,fetchFn,formRules:async()=>store?{baseUrl:'https://store.example',username:'randy',secret:'STORE_PW'}:null,
  payRules:async()=>({currency:'Rp',min:10000,max:5000000}),googleCall:async()=>({}),chatFind:async()=>({}),history:async()=>'',log:()=>{},now:()=>s.t,
  runAsAgent:async(a,tool,argv)=>{s.ran.push(argv[0]);return {ok:true,out:'[FOTO: qris-1.png] | Rp'+argv[0]}}});
 // a new run each call: a run's key ends after 15 minutes and these tests move the clock by days
 const run=(name,args)=>C.call(A,C.begin({agent:A,line:'1',conversation:'c1',phone:'6281234567890',mode:'live'}),name,args);
 const q=code=>run('quote_order',{items:[{id:'reta-10mg'}],discount_code:code});
 const saved=async()=>JSON.parse(await readFile(cat.file,'utf8'))[A].discounts;
 return {run,q,s,cat,saved}}

test('a code the store has is used, kept in the list for a day, then checked again; a code a person entered is never touched',async()=>{const t=await line();
 const x=await t.q('sylvia5');assert.ok(!x.isError,x.text);assert.match(x.text,/Discount SYLVIA5 \(5%\): -Rp160\.000[\s\S]*TOTAL: Rp3\.040\.000/);assert.equal(t.s.asked,1);
 assert.deepEqual((await t.saved()).SYLVIA5,{percent:5,source:'store',checkedAt:'2026-11-29T05:00:00.000Z'});assert.deepEqual((await t.saved()).IG5,{percent:5});
 assert.match((await t.q('SYLVIA5')).text,/TOTAL: Rp3\.040\.000/);assert.equal(t.s.asked,1);   // from the list, the store is not asked again
 assert.match((await t.q('IG5')).text,/TOTAL: Rp3\.040\.000/);assert.equal(t.s.asked,1);   // a code a person entered never asks the store
 t.s.t+=25*3600e3;t.s.vouchers=[V({code:'IG5',value:50}),V({code:'SYLVIA5',value:10})];assert.match((await t.q('SYLVIA5')).text,/SYLVIA5 \(10%\)/);assert.equal(t.s.asked,2);
 // gone from the store: the store's copy goes, the code a person entered stays even though the store has another value for it
 t.s.t+=25*3600e3;t.s.vouchers=[V({code:'IG5',value:50})];const z=await t.q('SYLVIA5');assert.equal(z.isError,true);assert.match(z.text,/"SYLVIA5" is not a promo code of the price list/);
 assert.deepEqual(await t.saved(),{IG5:{percent:5}});assert.match((await t.q('IG5')).text,/TOTAL: Rp3\.040\.000/);
 // the store never removes or overwrites a code a person entered
 await t.cat.addDiscount(A,'IG5',null);await t.cat.addDiscount(A,'IG5',{percent:50,source:'store',checkedAt:'2026-11-29T05:00:00.000Z'});assert.deepEqual(await t.saved(),{IG5:{percent:5}})});

test('a fixed amount, its minimum and end date come over from the store; create_payment charges the discounted total',async()=>{
 const t=await line({vouchers:[V({code:'IG5'}),V({code:'AMRI50K',type:'fixed',value:50000,minimum:1000000,ends:'2026-12-31'}),V({code:'SYLVIA5'})]});
 assert.match((await t.q('AMRI50K')).text,/Discount AMRI50K: -Rp50\.000[\s\S]*TOTAL: Rp3\.150\.000/);
 assert.deepEqual((await t.saved()).AMRI50K,{amount:50000,until:'2026-12-31',min:1000000,source:'store',checkedAt:'2026-11-29T05:00:00.000Z'});
 const p=await t.run('create_payment',{name:'Ani',items:[{id:'reta-10mg'}],discount_code:'SYLVIA5',order_form:FORM});assert.ok(!p.isError,p.text);assert.deepEqual(t.s.ran,['3040000'])});

test('a code the store does not have, has switched off, has not started or has ended is refused as before',async()=>{
 const t=await line({vouchers:[V({code:'IG5'}),V({code:'OFF5',active:false}),V({code:'OLD5',ends:'2026-11-28'}),V({code:'SOON5',starts:'2026-12-01'}),V({code:'GONE5',archived:true})]});
 for(const c of ['NOPE5','OFF5','OLD5','SOON5','GONE5']){const x=await t.q(c);assert.equal(x.isError,true,c);assert.match(x.text,new RegExp('"'+c+'" is not a promo code of the price list \\(IG5\\)'))}
 assert.deepEqual(await t.saved(),{IG5:{percent:5}});
 const n=await line({store:false});assert.match((await n.q('SYLVIA5')).text,/"SYLVIA5" is not a promo code of the price list/);assert.equal(n.s.asked,0)});

test('a store code with a condition aqeelOS cannot apply is refused with the reason',async()=>{
 const t=await line({vouchers:[V({code:'IG5'}),V({code:'PEN5',products:[{id:'p1',title:'Premium Pen',skus:['PEN']}]}),V({code:'FIRST5',oncePerCustomer:true}),V({code:'FEW5',limit:10})]});
 assert.match((await t.q('PEN5')).text,/PEN5 is valid in the store, but it only applies to some products \(Premium Pen\), which aqeelOS cannot check/);
 assert.match((await t.q('FIRST5')).text,/can be used once per customer only/);assert.match((await t.q('FEW5')).text,/can be used on 10 orders only/);
 assert.deepEqual(await t.saved(),{IG5:{percent:5}});
 // a code taken earlier that the store has since limited leaves the list
 t.s.vouchers.push(V({code:'SYLVIA5'}));assert.ok(!(await t.q('SYLVIA5')).isError);t.s.t+=25*3600e3;t.s.vouchers.at(-1).limit=5;
 assert.match((await t.q('SYLVIA5')).text,/can be used on 5 orders only/);assert.deepEqual(await t.saved(),{IG5:{percent:5}})});

test('a store that cannot be asked never lets a code through',async()=>{const t=await line();t.s.down=true;
 const x=await t.q('SYLVIA5');assert.equal(x.isError,true);assert.match(x.text,/SYLVIA5 is not on the price list and the store could not be checked just now \(connect ECONNREFUSED\)/);
 const p=await t.run('create_payment',{name:'Ani',items:[{id:'reta-10mg'}],discount_code:'SYLVIA5',order_form:FORM});assert.equal(p.isError,true);assert.match(p.text,/could not be checked/);assert.deepEqual(t.s.ran,[]);
 t.s.down=false;t.s.vouchers=[];assert.match((await t.q('SYLVIA5')).text,/could not be checked just now \(the store login sees no vouchers\)/);   // a login without the vouchers right
 // a code taken more than a day ago is not used while the store cannot be asked
 t.s.vouchers=[V({code:'SYLVIA5'})];assert.ok(!(await t.q('SYLVIA5')).isError);t.s.t+=25*3600e3;t.s.down=true;assert.match((await t.q('SYLVIA5')).text,/could not be checked/);
 assert.equal((await t.q('IG5')).isError,undefined);assert.deepEqual(await t.saved(),{IG5:{percent:5},SYLVIA5:{percent:5,source:'store',checkedAt:'2026-11-29T05:00:00.000Z'}})});

test('saving the price list page keeps a store code the store\'s while it is unchanged; a person\'s change makes it theirs',()=>{
 const prev=cleanCatalog({currency:'Rp',products:{a:{name:'A',price:1000}},discounts:{IG5:{percent:5},SYLVIA5:{percent:5,source:'store',checkedAt:'2026-11-29T05:00:00.000Z'}}});
 const rows=catalogRows(prev);assert.deepEqual(catalogFromRows(prev,rows).discounts,prev.discounts);
 rows.discounts.find(r=>r.code==='SYLVIA5').percent=7;assert.deepEqual(catalogFromRows(prev,rows).discounts.SYLVIA5,{percent:7})});
