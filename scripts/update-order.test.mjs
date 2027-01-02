// iba65fb4d: a detail settled after the payment was made reaches every topic the order goes to, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,appendFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createPaidLabels} from '../app/paid-labels.mjs';
import {createCustomerTools,TOOLS} from '../app/customer-tools.mjs';
const A='cove-support',PHONE='628000000001';
const CTX={title:'Buyer details',missing:'not asked',fields:[{key:'past_use',label:'Past use',ask:'Before'},{key:'setup',label:'Setup',ask:'How'}]};
async function make(answer=()=>77){const W=await mkdtemp(path.join(tmpdir(),'uo-')),D=path.join(W,'data');await mkdir(path.join(W,A,'.secrets'),{recursive:true});await mkdir(D);await writeFile(path.join(W,A,'.secrets','TRIPAY_API_KEY'),'k');
 const posts=[],alerts=[],state={v:'UNPAID'},t=Date.parse('2027-01-02T07:30:00Z');
 const P=createPaidLabels({DATA:D,WORK:W,log:()=>{},now:()=>t,failed:async(...a)=>{alerts.push(a)},label:async()=>({set:true,changed:[]}),
  fetchImpl:async()=>({ok:true,json:async()=>({success:true,data:{status:state.v}})}),
  orders:async()=>({chatId:-1001,threadId:1,persona:'Sam',currency:'Rp',context:CTX,forward:[{chatId:-1002,threadId:3}]}),
  post:async(a,o,text)=>{const r=answer(o,text);if(r)posts.push([o.threadId,text]);return r}});
 await appendFile(path.join(D,'payments.jsonl'),JSON.stringify({at:new Date(t-60e3).toISOString(),agent:A,line:'1',conversation:'cnv_1',phone:PHONE,mode:'live',kind:'qris',amounts:[100],total:100,products:[],refs:['T1000000000001ABCDE'],orders:[],name:'Nadia',form:'Nama: Nadia\nSetup: not asked',context:{past_use:'Never',setup:'not asked'},ok:true})+'\n');
 return {P,posts,alerts,state,up:(setup,c='cnv_1')=>P.updateOrder(A,PHONE,c,{setup})}}

test('settled before the order is posted: it goes out with the order, in every topic',async()=>{const s=await make();
 assert.equal((await s.up('premix')).waiting,true);assert.equal(s.posts.length,0);
 s.state.v='PAID';await s.P.tick();await s.P.tick();assert.deepEqual(s.posts.map(x=>x[0]).sort(),[1,3]);
 for(const [,x] of s.posts){assert.match(x,/CHANGED AFTER THE FORM BELOW\n- Setup: premix/);assert.match(x,/- Past use: Never\n- Setup: premix/)}});
test('settled after the order was posted: one correction per topic, the same answer only once',async()=>{const s=await make();
 s.state.v='PAID';await s.P.tick();assert.equal(s.posts.length,2);assert.doesNotMatch(s.posts[0][1],/CHANGED/);
 assert.equal((await s.up('premix')).posted,true);assert.equal(s.posts.length,4);assert.match(s.posts[2][1],/ORDER CHANGED[\s\S]*Setup: premix[\s\S]*not a new order/);
 assert.equal((await s.up('premix')).already,true);await s.P.tick();assert.equal(s.posts.length,4);
 assert.equal((await s.up('self-mix')).posted,true);assert.equal(s.posts.length,6)});
test('another conversation changes nothing',async()=>{const s=await make();assert.equal((await s.up('premix','cnv_2')).ok,false);assert.equal(s.posts.length,0)});
test('a refused post can be tried again; a missed copy is put on Health',async()=>{let main=77,copy=77;const s=await make(o=>o.threadId===1?main:copy);s.state.v='PAID';await s.P.tick();
 main=false;assert.equal((await s.up('premix')).ok,false);main=77;copy=false;const r=await s.up('premix');assert.equal(r.posted,true);assert.equal(r.missed,1);
 assert.ok(s.alerts.some(a=>String(a[1]).startsWith('order-check|update|')))});
test('the tool is offered where the line has order details, and passes this chat only',async()=>{
 const names=pr=>TOOLS('pay',pr,{},false,true).map(x=>x.name);assert.ok(names({orderContext:CTX}).includes('update_order'));assert.ok(!names({}).includes('update_order'));
 const W=await mkdtemp(path.join(tmpdir(),'ut-')),got=[];const C=createCustomerTools({WORK:W,DATA:W,payRules:async()=>({orderContext:CTX}),googleCall:async()=>({}),chatFind:async()=>({}),history:async()=>'',log:()=>{},runAsAgent:async()=>({}),payments:{updateOrder:async(...a)=>{got.push(a);return {ok:true,posted:true}}}});
 const tok=C.begin({agent:A,line:'1',conversation:'cnv_1',phone:PHONE,mode:'live'});
 assert.match((await C.call(A,tok,'update_order',{setup:'premix'})).text,/Posted/);assert.deepEqual(got[0].slice(0,3),[A,PHONE,'cnv_1']);assert.equal(got[0][3].setup,'premix');
 assert.ok((await C.call(A,tok,'update_order',{})).isError)});
