import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createFromBrowser} from './from-browser.mjs';

test('a phone draft, chat copy and receipt never follow a change of pairing',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'code-phone-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const sent=[],local=[],store={state:{projects:[{id:'p',name:'Demo',chats:[{id:'c',messages:[{text:'First account'}]}]}]}};
 let user='A',swap=true;
 const aqeelos={state:async()=>({base:'example',device:user,user,paired:true}),work:async(route,body)=>{
  sent.push({user,route,body});if(swap){swap=false;user='B'}
  return {need:['c'],waiting:[{id:'draft',chatId:'c',projectId:'p',provider:'aqeelos',prompt:'First account'}]}}};
 t.mock.method(globalThis,'fetch',async(url,args)=>{local.push(JSON.parse(args.body));return Response.json({ok:true,turnId:'t',sendId:'draft'})});
 const open=()=>createFromBrowser({root,store,agents:new Map(),aqeelos,appUrl:()=> 'https://fixture.invalid',token:'fixture'});
 const first=open();await first.sync();await first.sync();await open().sync();
 assert.deepEqual(local,[]);assert.deepEqual(sent.map(x=>x.user),['A']);
 assert.equal((await first.job({route:'/api/workspace/list'})).status,403);
 user='A';await first.sync();assert.equal(local.length,1);user='B';await first.sync();assert.ok(sent.every(x=>x.user==='A'));
});
