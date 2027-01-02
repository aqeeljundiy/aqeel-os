import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createCodeWork} from '../app/code-work.mjs';
import {createFromBrowser} from '../code/from-browser.mjs';

for(const cancelled of [true,false])test(cancelled?'a held phone batch cannot start after cancellation':'a phone cannot report cancellation after delivery started',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'code-order-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const dev={id:'pc',key:'fixture'},code={own:async()=>[dev],seen:()=>0},server=createCodeWork({DATA:root,code});
 const projects=[{id:'p',name:'Demo',chats:[{id:'c',messages:[]}]}],item={projectId:'p',chatId:'c',prompt:'Only once',sendId:'test'};
 await server.sync(dev,{projects,sendVersion:1});await server.wait('one',dev.id,item);
 const hold=Promise.withResolvers(),ready=Promise.withResolvers(),starts=[];
 const aqeelos={state:async()=>({paired:true,user:'one'}),work:async(route,b)=>{
  const r=structuredClone(await server[route](dev,b));if(cancelled&&r.waiting?.length){ready.resolve();await hold.promise}return r}};
 const client=createFromBrowser({root,store:{state:{projects}},agents:new Map(),aqeelos,appUrl:()=> 'https://fixture.invalid',token:'demo'});
 t.mock.method(globalThis,'fetch',async(url,opt)=>{starts.push(JSON.parse(opt.body));ready.resolve();await hold.promise;return Response.json({sendId:'test',chatId:'c',turnId:'turn'})});
 const syncing=client.sync();await ready.promise;
 try{
  const cancel=server.cancel('one',dev.id,item.sendId);
  if(cancelled)assert.deepEqual(await cancel,{ok:true});else await assert.rejects(cancel,/delivery|delivering|starting/i);
 }finally{hold.resolve();await syncing}
 await client.sync();assert.equal(starts.length,cancelled?0:1);
 const again=await server.wait('one',dev.id,item);assert.equal(cancelled?again.cancelled:again.done,true);
});

test('a waiting message is masked in copies and only its owner can fetch the original without caching',async t=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'code-exact-'));t.after(()=>rm(DATA,{recursive:true,force:true}));
 const dev={id:'pc',key:'fixture'},code={own:async user=>user==='one'?[dev]:[],seen:()=>0},server=createCodeWork({DATA,code});
 const prompt='Keep sk-ant-EXAMPLE'+'1'.repeat(25);
 await server.sync(dev,{projects:[{id:'p',chats:[]}],sendVersion:1});
 await server.wait('one','pc',{projectId:'p',sendId:'draft',prompt});
 const copy=(await server.overview('one')).computers[0].waiting[0];assert.ok(copy.hidden);assert.ok(!copy.prompt.includes(prompt));
 const get=async id=>{let result,cache;const res={setHeader:(k,v)=>{if(k.toLowerCase()==='cache-control')cache=v}};
  await server.user({method:'GET'},res,'/ui/code/work/text',new URL('https://fixture.invalid/?pc=pc&item=draft'),{id},{send:(r,status,json)=>result={status,json,cache}});return result};
 assert.equal((await get('other')).status,404);const show=await get('one');assert.match(show.cache,/no-store/);assert.equal(show.json.text,prompt)});

test('an offer without a claim cannot silently pass to a different helper version',async t=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'code-rollback-'));t.after(()=>rm(DATA,{recursive:true,force:true}));
 const dev={id:'pc',key:'fixture'},server=createCodeWork({DATA,code:{own:async()=>[dev],seen:()=>0}});
 const sync=helperId=>server.sync(dev,{helperId,sendVersion:1,claimVersion:1,projects:[{id:'p',chats:[]}]});
 await sync('current');
 await server.wait('one','pc',{projectId:'p',prompt:'First',sendId:'first',helperId:'current'});
 assert.equal((await sync('current')).waiting.length,1);
 for(const version of ['previous',undefined]){
  assert.deepEqual((await sync(version)).waiting,[]);
  assert.match((await server.overview('one')).computers[0].waiting[0].error,/may already have run/)}
 assert.equal((await sync('current')).waiting.length,1)});

test('a temporary catalogue outage releases the phone message for retry or cancellation',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'code-retry-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const dev={id:'pc',key:'fixture'},code={own:async()=>[dev],seen:()=>0},server=createCodeWork({DATA:root,code});
 const projects=[{id:'p',name:'Demo',chats:[{id:'c',messages:[]}]}],item={projectId:'p',chatId:'c',prompt:'Only once',sendId:'one'};
 await server.sync(dev,{projects,sendVersion:1});await server.wait('one',dev.id,item);
 const aqeelos={state:async()=>({paired:true,user:'one'}),work:(route,b)=>server[route](dev,b)};
 const client=createFromBrowser({root,store:{state:{projects}},agents:new Map(),aqeelos,appUrl:()=> 'https://fixture.invalid',token:'demo'});
 let attempts=0;t.mock.method(globalThis,'fetch',async()=>++attempts===1?Response.json({code:'catalog_offline'},{status:503}):Response.json({sendId:'one',chatId:'c',turnId:'turn'}));
 await client.sync();const row=(await server.overview('one')).computers[0].waiting[0];assert.ok(!row.delivering&&!row.error);
 await client.sync();await client.sync();assert.equal(attempts,2);assert.equal((await server.wait('one',dev.id,item)).done,true)});
