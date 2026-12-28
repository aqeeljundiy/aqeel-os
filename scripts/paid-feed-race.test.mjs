// node --test scripts/paid-feed-race.test.mjs
// A script that runs on payment.paid or order.posted sees that order as handled, however long the labels take (28 Dec 2026). The events go out
// before the labels (a restart during the labels must not lose them), so a recap that counts "state": "labelled" could run first and say
// "0 paid order(s)": scripts/proof-events.test.mjs failed now and then for that. Here the label step waits until the test lets it go, so the
// order of things is the same every time. The real paid-labels and event-hooks; the script is a stand-in that counts what the feed folder holds.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {createPaidLabels} from '../app/paid-labels.mjs';
import {createEventHooks} from '../app/event-hooks.mjs';

const S='shop-support',PHONE='628000000001',NOW=Date.parse('2026-11-08T05:00:00Z');
async function scene(states={T0001:'PAID'}){const DATA=await mkdtemp(path.join(tmpdir(),'aq-race-')),WORK=path.join(DATA,'ws'),refs=Object.keys(states);await mkdir(path.join(WORK,S),{recursive:true});
 await writeFile(path.join(DATA,'payments.jsonl'),JSON.stringify({agent:S,at:new Date(NOW-60e3).toISOString(),ok:true,kind:'qris',total:150000,amounts:refs.map(()=>150000/refs.length),phone:PHONE,name:'Test Buyer',conversation:'cnv_1',refs,products:['S-Kit'],form:'Order form: 1 kit'})+'\n');
 await writeFile(path.join(DATA,'event-hooks.json'),JSON.stringify({[S]:[{id:'recap',on:['payment.paid','order.posted'],run:'bash recap.sh',deliver:'telegram:-1001000000001:7',feed:'feed',minGapSec:60}]}));
 const s={DATA,events:[],recaps:[],posts:0,labels:0,late:[]};
 s.record=async()=>Object.values(JSON.parse(await readFile(path.join(DATA,'paid-labels.json'),'utf8')).done)[0];
 // one start of aqeelOS: a second call is aqeelOS after a restart, on the same data
 s.start=label=>{const hooks=createEventHooks({DATA,WORK,log:()=>{},setTimer:fn=>s.late.push(fn),deliver:async()=>{},
   runAs:async()=>{const n=((await readFile(path.join(WORK,S,'feed','paid-labels.json'),'utf8')).match(/"state": "labelled"/g)||[]).length;s.recaps.push(n);return {ok:true,out:n+' paid order(s)',err:'',code:0}}});
  const P=createPaidLabels({DATA,WORK,log:()=>{},now:()=>NOW,keyOf:async()=>'k',fetchImpl:async u=>({ok:true,json:async()=>({success:true,data:{status:states[new URL(u).searchParams.get('reference')]}})}),
   orders:async()=>({chatId:-1001000000001,threadId:9,persona:'Shop',currency:'Rp'}),post:async()=>{s.posts++;return 501},label:async()=>{s.labels++;return label()},onEvent:(a,e)=>{s.events.push(e.type);return hooks.fire(a,e)}});
  return {P,hooks}};
 s.until=async(f,what)=>{for(let i=0;i<500;i++){if(f())return;await new Promise(r=>setTimeout(r,10))}assert.fail('waited 5 s for: '+what)};
 return s}
const gate=()=>{let open;const wait=new Promise(r=>{open=r});return {wait,open}};

test('the labels are still being set when the recap runs: the paid order is counted, and counted the same afterwards',async()=>{const s=await scene(),g=gate();
 const {P,hooks}=s.start(async()=>{await g.wait;return {set:true,changed:[]}}),tick=P.tick();
 await s.until(()=>s.recaps.length===1,'the recap, while the label step waits');assert.equal(s.labels,1);assert.deepEqual(s.recaps,[1],'1 paid order, not 0');
 assert.equal((await s.record()).state,undefined,'aqeelOS\'s own record does not say labelled before it is true: a restart now must set the labels again');
 g.open();await tick;assert.equal((await s.record()).state,'labelled');
 assert.equal(s.late.length,1,'order.posted waits for the gap');await s.late[0]();await hooks.idle();assert.deepEqual(s.recaps,[1,1]);
 assert.deepEqual(s.events,['payment.paid','order.posted']);assert.equal(s.posts,1)});

test('aqeelOS restarts during the labels: the recap had counted the order, the labels are set after the restart, nothing is told or posted twice',async()=>{const s=await scene();
 s.start(()=>new Promise(()=>{})).P.tick();await s.until(()=>s.recaps.length===1,'the recap before the restart');assert.deepEqual(s.recaps,[1]);
 const {P,hooks}=s.start(async()=>({set:true,changed:[]}));await P.tick();await P.tick();await hooks.idle();
 assert.equal((await s.record()).state,'labelled');assert.equal(s.labels,2,'tried again after the restart, then done');assert.equal(s.posts,1);assert.deepEqual(s.events,['payment.paid','order.posted']);assert.deepEqual(s.recaps,[1])});

test('the label service is down: the recap counts the paid order on the first run',async()=>{const s=await scene(),{P}=s.start(async()=>{throw Error('answered 503')});
 await P.tick();await s.until(()=>s.recaps.length===1,'the recap');assert.deepEqual(s.recaps,[1]);const r=await s.record();assert.equal(r.tries,1);assert.equal(r.state,undefined)});

test('the agent posts the order itself (post_order) before the minute check: that recap counts it too',async()=>{const s=await scene(),{P}=s.start(async()=>({set:true,changed:[]}));
 assert.deepEqual(await P.postOrder(S,PHONE,'Order form: 1 kit'),{posted:true});await s.until(()=>s.recaps.length===1,'the recap on order.posted');assert.deepEqual(s.events,['order.posted']);assert.deepEqual(s.recaps,[1])});

test('only a fully paid order counts: not an unpaid one, not a split payment with one part paid',async()=>{
 for(const states of [{T0001:'UNPAID'},{T0001:'PAID',T0002:'EXPIRED'}]){const s=await scene(states),{P,hooks}=s.start(async()=>({set:true}));await P.tick();assert.equal(await hooks.runNow(S,'recap'),null);
  assert.deepEqual(s.recaps,[0],JSON.stringify(states));assert.deepEqual(s.events,[]);assert.equal(s.labels,0)}});
