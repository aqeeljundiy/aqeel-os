// Free shipping over a product-subtotal threshold (issue i177ae8fe): kept by the settings rows and charged by create_payment.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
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

test('shipping price rows retain and edit a free-shipping subtotal threshold',()=>{
 const old=cleanCatalog({currency:'Rp',products:{reta:{name:'Reta 10mg',price:2500000}},shipping:{
  premium:{name:'Premium Cold Shipping',price:100000,freeOver:5000000},jogja:{name:'Jogja Shipping',price:50000}
 }});
 const rows=catalogRows(old);
 assert.equal(rows.shipping.find(s=>s.id==='premium').freeOver,5000000);
 rows.shipping.find(s=>s.id==='premium').freeOver='6000000';
 rows.shipping.find(s=>s.id==='jogja').freeOver='';
 const saved=catalogFromRows(old,{products:[{id:'reta',name:'Reta 10mg',price:'2500000'}],shipping:rows.shipping});
 assert.equal(saved.shipping.premium.freeOver,6000000);
 assert.equal(saved.shipping.jogja.freeOver,undefined);
});

test('create_payment charges free shipping at product subtotal threshold before repeat discount',async()=>{
 const t=await line({store:false});await t.cat.set(A,{currency:'Rp',products:{'reta-10mg':{name:'Reta 10mg',price:2500000}},shipping:{premium:{name:'Premium Cold Shipping',price:100000,freeOver:5000000}},discounts:{REPEAT5:{percent:5}}});
 const form='Nama: Ani Wijaya\nNomor HP: 08123456789\nAlamat Lengkap: Jl. Merdeka 10, Bandung 40111\nPesanan: 2x Reta 10mg\nTotal Pembayaran: *Rp4.750.000*';
 const p=await t.run('create_payment',{name:'Ani',items:[{id:'reta-10mg',qty:2}],shipping:'premium',discount_code:'REPEAT5',order_form:form});
 assert.ok(!p.isError,p.text);assert.deepEqual(t.s.ran,['4750000']);
});
