import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createCodeWork} from '../app/code-work.mjs';
import {createCodeDeviceRoutes} from '../app/code-device-routes.mjs';
import {accountHooks} from '../app/accounts.mjs';
const dev={key:'abc',id:'pc',user:'one'},projects=[{id:'p',chats:[{id:'c'}]}];
async function setup(t){
 const DATA=await mkdtemp(path.join(tmpdir(),'wait-states-'));t.after(()=>rm(DATA,{recursive:true,force:true}));
 const code={own:async u=>u==='one'?[dev]:[],seen:()=>0},open=()=>createCodeWork({DATA,code}),work=open();
 const batch={helperId:'first',sendVersion:1,claimVersion:1,startVersion:1,projects};
 const item={sendId:'text',projectId:'p',chatId:'c',prompt:'draft',helperId:'first'};
 return {open,work,batch,item,async queue(){await work.sync(dev,batch);await work.wait('one','pc',item)}}}
test('a waiting text stays readable and deletable by its author with phone access off',async t=>{
 const {queue,work,batch}=await setup(t);await queue();await work.sync(dev,{off:true});
 const list=(await work.overview('one')).computers[0];assert.deepEqual(list.projects,[]);
 assert.equal(list.waiting[0].prompt,'draft');assert.equal(list.waiting[0].error,'Not sent. Phone access is off');
 assert.deepEqual((await work.overview('two')).computers,[]);
 const get=async id=>{let out;await work.user({method:'GET'},{setHeader(){}},'/ui/code/work/text',new URL('https://example.invalid/?pc=pc&item=text'),{id},{send:(_,status,b)=>{out=[status,b.text]}});return out};
 assert.deepEqual(await get('one'),[200,'draft']);assert.equal((await get('two'))[0],404);
 assert.deepEqual((await work.sync(dev,batch)).waiting,[]);assert.deepEqual(await work.cancel('one','pc','text'),{ok:true})});
for(const start of [false,true])test('a claim lost over an update stays cancellable until helper start = '+start,async t=>{
 const {open,queue,work,batch}=await setup(t);await queue();
 const claim={id:'text',sendId:'text',prepare:true};assert.equal((await work.sync(dev,{claim})).claimed,true);
 const fresh=open(),r=await fresh.sync(dev,{...batch,helperId:'next'});assert.equal(r.waiting[0].sendId,'text');assert.equal(r.waiting[0].helperId,'next');
 if(start){assert.ok((await fresh.sync(dev,{start:claim})).started);await assert.rejects(fresh.cancel('one','pc','text'),/started/i)}
 else{assert.deepEqual(await fresh.cancel('one','pc','text'),{ok:true});assert.equal((await fresh.sync(dev,{start:claim})).started,false)}});
test('older helper gets no offer for a busy chat and cannot race a cancellation when it later gets one',async t=>{
 const {work}=await setup(t),busy={projects:[{id:'p',chats:[{id:'c',busy:'running'}]}]};
 await work.sync(dev,busy);
 const queue=()=>work.wait('one','pc',{projectId:'p',chatId:'c',prompt:'draft'});
 const first=await queue();assert.deepEqual((await work.sync(dev,busy)).waiting,[]);
 assert.ok((await work.cancel('one','pc',first.id)).ok);const second=await queue();
 assert.equal((await work.sync(dev,{projects})).waiting.length,1);await assert.rejects(work.cancel('one','pc',second.id),/confirm/i)});
test('unavailable model service returns 503 and an allowed empty catalog returns 200',async t=>{
 const old=accountHooks.options;t.after(()=>{accountHooks.options=old});let result;
 const route=createCodeDeviceRoutes({code:{who:async()=>dev},users:{byId:id=>({id}),mayUse:()=>true,allowedModels:()=>null},listAgents:async()=>['shared'],agentModel:async()=>null,
  accountsApi:{codeRoute:async()=>null},send:(_,s,b)=>{result={s,b}}});
 const read=()=>route({method:'GET',headers:{authorization:'Bearer aqc_example'}},{},'/ui/code/agent-model',new URL('https://example.invalid/?agent=shared'));
 accountHooks.options=async()=>{throw Error('service unavailable')};await read();assert.equal(result.s,503);assert.equal(result.b.code,'catalog_offline');
 accountHooks.options=async()=>({providers:[]});await read();assert.equal(result.s,200);assert.deepEqual(result.b.engineModels,[])});
test('removing the key deletes the computer copy but leaves unsent text only for its writer',async t=>{
 const {createCode}=await import('../app/code.mjs');
 const DATA=await mkdtemp(path.join(tmpdir(),'removed-pc-'));t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:3}));
 const code=createCode({DATA}),d=await code.who(await code.pair('first','computer')),id=d.key.slice(0,12);
 await code.work.sync(d,{projects,sendVersion:1});await code.work.wait('first',id,{projectId:'p',prompt:'private draft'});
 await code.unpair('first',id);
 const fresh=createCode({DATA});await fresh.pair('second','computer');
 const [gone]=(await fresh.work.overview('first')).computers;
 assert.equal(gone.off,true);assert.deepEqual(gone.projects,[]);assert.equal(gone.waiting[0].prompt,'private draft');
 const item=gone.waiting[0].id;assert.equal(gone.waiting[0].paused,true);
 assert.deepEqual((await fresh.work.overview('second')).computers[0].waiting,[]);
 await assert.rejects(fresh.work.cancel('second',gone.id,item),{status:404});
 const next=await fresh.who(await fresh.pair('first','computer'));
 assert.deepEqual((await fresh.work.sync(next,{projects})).waiting,[]);
 assert.deepEqual(await fresh.work.cancel('first',gone.id,item),{ok:true});
 assert.equal((await fresh.work.overview('first')).computers.length,1)
});

test('a lost start reply survives phone off, key removal and restart, without replay on a new key',async t=>{
 const {createCode}=await import('../app/code.mjs');
 const DATA=await mkdtemp(path.join(tmpdir(),'receipt-'));t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:3}));
 const code=createCode({DATA}),d=await code.who(await code.pair('first','desk')),id=d.key.slice(0,12);
 const sync={projects,sendVersion:1,claimVersion:1};
 await code.work.sync(d,sync);
 await code.work.wait('first',id,{projectId:'p',prompt:'keep me',sendId:'lost'});
 const claim={id:'lost',sendId:'lost',prepare:true};await code.work.sync(d,{claim});
 assert.equal((await code.work.sync(d,{start:claim})).started,true);
 await code.work.sync(d,{off:true});await code.work.sync(d,sync);
 assert.equal((await code.work.overview('first')).computers[0].waiting[0].unconfirmed,true);
 await code.unpair('first',id);
 const fresh=createCode({DATA}),next=await fresh.who(await fresh.pair('first','desk'));
 assert.deepEqual((await fresh.work.sync(next,sync)).waiting,[]);
 const saved=(await fresh.work.overview('first')).computers.find(c=>c.id==='drafts');
 assert.equal(saved.waiting[0].error,'Delivery not confirmed');assert.equal(saved.waiting[0].prompt,'keep me');
 assert.deepEqual((await fresh.work.overview('second')).computers,[]);
 assert.ok((await fresh.work.cancel('first','drafts',saved.waiting[0].id,true)).ok);
});
test('only a never offered send to the unchanged chat follows a helper update',async t=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'waiting-'));t.after(()=>rm(DATA,{recursive:true,force:true}));
 const dev={id:'pc',key:'fixture'},open=()=>createCodeWork({DATA,code:{own:async()=>[dev],seen:()=>0}});
 const sync=(helperId,historyId='c')=>open().sync(dev,{helperId,sendVersion:1,claimVersion:1,projects:[{id:'p',chats:[{id:'c',historyId}]}]});
 await sync('first');
 await open().wait('one','pc',{sendId:'item',projectId:'p',chatId:'c',prompt:'once',helperId:'first'});
 assert.deepEqual((await sync('next','new-history')).waiting,[]);
 const [w]=(await sync('next')).waiting;assert.equal(w.helperId,'next');assert.ok(w.offered);
 assert.deepEqual((await sync('later')).waiting,[])
});
test('upgrade recognizes legacy saves after the last sync and holds ambiguous or older rows',async t=>{
 const {mkdir,writeFile}=await import('node:fs/promises');
 const DATA=await mkdtemp(path.join(tmpdir(),'offer-'));t.after(()=>rm(DATA,{recursive:true,force:true}));
 await mkdir(path.join(DATA,'code-work'));
 const waiting=[9,10,11].map(at=>({at,id:'item'+at,sendId:'item'+at,helperId:'before',projectId:'p',chatId:'c',historyId:'c',prompt:'test'}));
 await writeFile(path.join(DATA,'code-work',dev.key+'.json'),JSON.stringify({at:10,projects,waiting}));
 const s=createCodeWork({DATA,code:{own:async()=>[dev],seen:()=>0}});
 const batch=await s.sync(dev,{projects,helperId:'after',sendVersion:1,claimVersion:1});
 assert.deepEqual(batch.waiting.map(x=>x.id),['item11'])
});
