// A try-out without an earlier start: a real row that fits, or an invented person who gets past the checks. Never a real customer by accident, and always said.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {exampleStart} from '../app/flows-example.mjs';
import {createFlowStarts} from '../app/flows-starts.mjs';
import {checkFlow,checkTest,walk,refsIn,valueOf} from '../app/flows-shape.mjs';
import {FLOWS,ROWS} from './fixtures/flows/flows.mjs';
const AT=Date.parse('2027-01-02T03:00:00Z'),flowOf=(starts,steps)=>checkFlow({v:1,agent:'donna',name:'X',starts,steps}).flow;
const say={do:'send',app:'slack',to:'#a',text:'x'},event={id:'s1',on:'event',event:'message.in',platform:'whatsapp'},call={id:'s1',on:'webhook',app:'form'};

test('every field a flow mentions gets a value, for every kind of start',()=>{
 for(const f of FLOWS)for(const s of f.starts){if(s.on==='hand'||s.on==='time')continue;   // these bring nothing, and a test must not pretend they do
  const x=exampleStart(f,s,AT);assert.equal(x.sid,s.id);assert.equal(x.kind,s.on);
  for(const r of refsIn(JSON.stringify(f.steps)).filter(r=>r.startsWith('start.')))assert.ok(String(valueOf(r,{start:x})??'')!=='',f.name+' '+r);
  for(const {step} of walk(f.steps))if(step.do==='if'&&/"start\./.test(JSON.stringify(step.test)))assert.doesNotThrow(()=>{try{checkTest(step.test,{start:x})}catch(e){if(!/a\d/.test(JSON.stringify(step.test)))throw e}})}});

test('the values lead to the side that does something, whatever the check is',()=>{
 for(const [t,both] of [[{gte:['start.data.Total',500]},1],[{gt:['start.data.Total',500]},1],[{lte:['start.data.Left',5]},1],[{lt:['start.data.Left',5]},1],[{eq:['start.data.Status','Ready']},1],[{eq:['start.data.Count',3]},1],
  [{eq:['start.data.vip',true]},1],[{has:['start.text',['price','cost']]},1],[{older:['start.data.Sent',3]},1],[{newer:['start.data.Sent',3]},1],[{empty:'start.data.Note'},0],[{not:{eq:['start.data.Status','Paid']}},1],
  [{and:[{gte:['start.data.a',5]},{eq:['start.data.b','x']}]},1],[{or:[{lt:['start.data.a',5]},{eq:['start.data.b','x']}]},1]]){
  const go=(a,b)=>{const f=flowOf([JSON.stringify(t).includes('start.data')?call:event],[{id:'a1',do:'if',test:t,then:a,else:b}]);return checkTest(t,{start:exampleStart(f,f.starts[0],AT)})};
  const send=[{...say,id:'a2'}],stop=[{id:'a3',do:'stop',why:'no'}];
  assert.equal(go(send,stop),true,JSON.stringify(t));if(both)assert.equal(go(stop,send),false,'the other side: '+JSON.stringify(t))}});

test('a check that only stops is not where a try-out wants to go, also when the work stands below it',()=>{
 const paid={id:'s1',on:'event',event:'payment.paid'},f=flowOf([paid],[{id:'a1',do:'if',test:{eq:['start.data.test',true]},then:[{id:'a2',do:'stop',why:'test payment'}],else:[]},{...say,id:'a3'}]);
 assert.equal(exampleStart(f,f.starts[0],AT,{}).data.test,false,'a customer tried out the payment flow and saw nothing at all');
 const g=flowOf([call],[{id:'a1',do:'if',test:{has:['start.text',['price']]},then:[],else:[{id:'a2',do:'stop',why:'no question'}]},{...say,id:'a3'}]);
 assert.match(exampleStart(g,g.starts[0],AT).text,/price/i)});

test('an example can never reach a real person or change the page it comes from',()=>{
 const f=flowOf([call],[{...say,id:'a1',text:'{start.data.a.b} {start.data.__proto__.x} {start.data.constructor}'}]);
 const x=exampleStart(f||{steps:[{text:'{start.data.__proto__.x}'}]},call,AT);
 assert.equal(({}).x,undefined);assert.match(x.contact,/^\+62 800 0000 0000$/);assert.match(x.link,/example\.com/)});

test('rows: the first that fits, else the first, else an example, and it says which',async t=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'flow-ex-'));t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:3}));
 let rows;const starts=createFlowStarts({DATA,store:{},runner:{},now:()=>AT,log(){},read:async()=>{if(rows instanceof Error)throw rows;return rows}});
 const f=checkFlow(ROWS).flow,s=f.starts[0],head=[...new Set([s.key,...Object.values(s.map||{}),'Status','Sent'])];
 const g={...f,starts:[{...s,where:{eq:['start.data.Status','open']}}]},row=(id,status)=>head.map(h=>h===s.key?id:h==='Status'?status:h==='Sent'?'2026-12-20':h+' '+id);
 rows=[head,row('Q1','done'),row('Q2','open')];
 let r=await starts.example(g);assert.equal(r.input.id,'Q2');assert.equal(r.input.data.Status,'open');assert.match(r.note,/first row that fits/);
 rows=[head,row('Q1','done')];r=await starts.example(g);assert.equal(r.input.id,'Q1');assert.match(r.note,/No row fits now/);
 rows=[head];r=await starts.example(g);assert.equal(r.input.name,'Example Customer');assert.match(r.note,/list is empty/);
 rows=Error('signed out');r=await starts.example(g);assert.equal(r.input.data.Status,'open');assert.match(r.note,/could not be read/);
 r=await starts.example(flowOf([{id:'s1',on:'time',at:['08:00']}],[{...say,id:'a1'}]));assert.deepEqual(r,{input:{sid:'s1',kind:'time',at:AT,data:{}}});
 r=await starts.example(flowOf([event],[{...say,id:'a1'}]));assert.match(r.note,/example message/)});
