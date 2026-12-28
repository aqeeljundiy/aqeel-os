// Code from any browser (app/code-work.mjs): a person's own computers in one list, a copy that can be read while a computer
// is off, messages that wait for it, and requests passed on while it is on. Nobody reaches another person's computer.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {createCode} from '../app/code.mjs';

const project=(mark='m1')=>({id:'p1',name:'lunch-poll',path:'C:/x',chats:[{id:'c1',title:'Vote page',at:5,n:2,mark}],settings:{model:'m'}});
const setup=async()=>{const D=await mkdtemp(path.join(tmpdir(),'cw-')),code=createCode({DATA:D,SRC:D,PUBLIC_URL:'https://x.example',ROOT:D});
 const dev=await code.who(await code.pair('ana','PC')),other=await code.who(await code.pair('ben','Mac'));return {D,code,dev,other,id:(await code.devices('ana'))[0].id}};

test('a copy is read by its own person only, and only what changed is asked for',async()=>{const {D,code,dev,id}=await setup();try{const w=code.work;
 assert.deepEqual((await w.sync(dev,{os:'win32',projects:[project()]})).need,['c1']);await w.chats(dev,{chats:[{id:'c1',project:'p1',title:'Vote page',mark:'m1',messages:[{role:'user',text:'hi'}]},{id:'zz',mark:'x',messages:[]}]});
 assert.deepEqual((await w.sync(dev,{projects:[project()]})).need,[],'nothing changed');assert.deepEqual((await w.sync(dev,{projects:[project('m2')]})).need,['c1']);
 const o=await w.overview('ana');assert.equal(o.computers.length,1);assert.equal(o.computers[0].on,false);assert.equal(o.computers[0].projects[0].name,'lunch-poll');assert.ok(!('key' in o.computers[0]));
 assert.equal((await w.chat('ana',id,'c1')).messages[0].text,'hi');await assert.rejects(w.chat('ben',id,'c1'),/not found/);await assert.rejects(w.chat('ana',id,'../../people'),/not found/);
 assert.deepEqual((await readdir(path.join(D,'code-work',dev.key))).filter(f=>!f.endsWith('.last-good')),['c1.json'],'a chat the list does not have is not kept');
 await w.sync(dev,{projects:[]});assert.deepEqual(await readdir(path.join(D,'code-work',dev.key)),[],'a deleted chat goes here too')}finally{await rm(D,{recursive:true,force:true,maxRetries:5,retryDelay:100})}});

test('a message waits for a computer that is off, goes once it answers, and stays with its reason when it could not start',async()=>{const {D,code,dev,id}=await setup();try{const w=code.work;await w.sync(dev,{projects:[project()]});
 const a=await w.wait('ana',id,{projectId:'p1',chatId:'c1',prompt:' Go on '}),b=await w.wait('ana',id,{projectId:'p1',prompt:'New one',mode:'nope'});assert.equal(a.prompt,'Go on');assert.equal(b.mode,'ask');
 await assert.rejects(w.wait('ben',id,{projectId:'p1',prompt:'x'}),/not found/);await assert.rejects(w.wait('ana',id,{projectId:'other',prompt:'x'}),/not found/);
 assert.equal((await w.chat('ana',id,'c1')).waiting.length,1);assert.deepEqual((await w.sync(dev,{projects:[project()]})).waiting.map(x=>x.id),[a.id,b.id]);
 assert.deepEqual((await w.sync(dev,{projects:[project()],answered:[{id:a.id,ok:true},{id:b.id,ok:false,error:'No such model'}]})).waiting,[]);
 assert.equal(await w.due(dev),null,'nothing waits without a reason');const left=(await w.overview('ana')).computers[0].waiting;assert.equal(left.length,1);assert.equal(left[0].error,'No such model');assert.deepEqual(await w.cancel('ana',id,b.id),{ok:true});assert.equal((await w.overview('ana')).computers[0].waiting.length,0)}finally{await rm(D,{recursive:true,force:true,maxRetries:5,retryDelay:100})}});

test('a request goes to the computer that is on and its answer comes back; another computer cannot answer it',async()=>{const {D,code,dev,other,id}=await setup();try{const w=code.work;
 await assert.rejects(w.relay(dev.key,'PC',{route:'/api/workspace/list'}),/off/);
 await w.sync(dev,{projects:[project()]});await w.wait('ana',id,{projectId:'p1',prompt:'Later'});assert.equal((await w.due(dev)).kind,'sync','a computer that asks for work hears that a message waits');assert.equal(await w.due(dev),null,'and not again right away');
 const poll=code.poll(dev),ask=w.relay(dev.key,'PC',{route:'/api/workspace/list'}),job=await poll;assert.equal(job.kind,'api');assert.equal(job.route,'/api/workspace/list');
 assert.equal(w.done(other,{id:job.id,status:200,json:{}}),false);assert.equal(w.done(dev,{id:job.id,status:200,json:{projects:[]}}),true);assert.deepEqual((await ask).json,{projects:[]});assert.equal((await w.overview('ana')).computers[0].on,true);
 assert.equal((await w.overview('ana')).computers[0].id,id);
 // its long-poll drops: off after some seconds, not after 75
 const t=Date.now,p2=code.poll(dev);code.left(dev);await p2;try{Date.now=()=>t()+9000;assert.equal((await w.overview('ana')).computers[0].on,false)}finally{Date.now=t}code.poll(dev);assert.equal((await w.overview('ana')).computers[0].on,true);code.left(dev)}finally{await rm(D,{recursive:true,force:true,maxRetries:5,retryDelay:100})}});

test('turning it off on the computer, or removing the computer, deletes the copy',async()=>{const {D,code,dev,id}=await setup();try{const w=code.work;await w.sync(dev,{projects:[project()]});await w.chats(dev,{chats:[{id:'c1',mark:'m1',messages:[]}]});
 await w.sync(dev,{off:true});const o=(await w.overview('ana')).computers[0];assert.equal(o.off,true);assert.deepEqual(o.projects,[]);await assert.rejects(w.wait('ana',id,{projectId:'p1',prompt:'x'}),/turned off/);assert.ok(!(await readdir(path.join(D,'code-work'))).includes(dev.key));
 await w.sync(dev,{projects:[project()]});assert.equal((await w.overview('ana')).computers[0].off,false);assert.equal(await code.unpair('ana',id),1);assert.ok(!(await readdir(path.join(D,'code-work'))).some(f=>f.startsWith(dev.key)))}finally{await rm(D,{recursive:true,force:true,maxRetries:5,retryDelay:100})}});
