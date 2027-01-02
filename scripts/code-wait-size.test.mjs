import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createCodeWork} from '../app/code-work.mjs';
test('a phone instruction fits in full or stays out of the waiting list',async t=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'code-limit-'));t.after(()=>rm(DATA,{recursive:true,force:true}));
 const dev={id:'pc',key:'fixture'},w=createCodeWork({DATA,code:{own:async()=>[dev],seen:()=>0}});
 await w.sync(dev,{projects:[{id:'demo',chats:[]}]});
 const send=prompt=>w.wait('one','pc',{projectId:'demo',sendId:'draft',prompt});
 const prompt='x'.repeat(12000);
 await assert.rejects(send(prompt+' important restriction'),/12,000/);
 assert.deepEqual((await w.overview('one')).computers[0].waiting,[]);
 assert.equal((await send(prompt)).prompt,prompt)});

test('waiting entries without a send id still deliver the entire instruction',async t=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'code-legacy-'));t.after(()=>rm(DATA,{recursive:true,force:true}));
 const dev={id:'pc',key:'fixture'},w=createCodeWork({DATA,code:{own:async()=>[dev],seen:()=>0}});
 const projects=[{id:'demo',chats:[]}],prompt='  Preserve indentation\n';
 await w.sync(dev,{projects});
 await w.wait('one','pc',{projectId:'demo',prompt});
 assert.equal((await w.sync(dev,{projects})).waiting[0].prompt,prompt)});
