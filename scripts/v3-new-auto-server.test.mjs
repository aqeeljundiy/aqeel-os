// aqeelOS, the new version (23 Dec 2026), Automations and Channels: the server work behind the new buttons. The real app answers, over HTTP, with a
// stub engine: Pause Posting makes and removes the pause file and nothing else. Made-up names only.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,stat,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startApp} from './lib/app-rig.mjs';

let rig,member,box,engine=()=>undefined;
const there=f=>stat(path.join(box,'workspaces',f)).then(()=>true,()=>false);
before(async()=>{
 box=await mkdtemp(path.join(tmpdir(),'aq-auto-'));await mkdir(path.join(box,'workspaces','agent-a'),{recursive:true});
 rig=await startApp({agents:['agent-a','agent-b'],env:{HOME:box,USERPROFILE:box},engine:r=>engine(r)});
 const inv=await rig.http('POST','/ui/people/invite',{cookie:rig.owner,body:{name:'mem',role:'member',agents:{'agent-a':'chat'},noLead:true}});assert.equal(inv.status,200,inv.text);
 const code=(await rig.http('GET','/ui/people',{cookie:rig.owner})).json.invites.find(i=>i.name==='mem').code;
 const acc=await rig.http('POST','/auth/accept',{body:{code,name:'mem',username:'mem',email:'mem@example.com',password:'Rig-test-pw-2'}});member=acc.cookie;assert.ok(member,'the member is signed in: '+acc.status);
});
after(async()=>{await rig?.stop();await rm(box,{recursive:true,force:true}).catch(()=>{})});

test('Pause Posting makes the pause file, Start Posting Again removes it, and the page reads the truth',async()=>{
 const on=await rig.http('POST','/ui/run-rules/pause',{cookie:rig.owner,body:{agent:'agent-a',on:true}});
 assert.equal(on.status,200,on.text);assert.equal(on.json.stopped,true);assert.equal(on.json.rules.stopFile,'.tools/PAUSE_POSTS');assert.ok(await there('agent-a/.tools/PAUSE_POSTS'));
 const again=await rig.http('POST','/ui/run-rules/pause',{cookie:rig.owner,body:{agent:'agent-a',on:true}});assert.equal(again.json.stopped,true,'pausing twice is fine');
 const off=await rig.http('POST','/ui/run-rules/pause',{cookie:rig.owner,body:{agent:'agent-a',on:false}});
 assert.equal(off.json.stopped,false);assert.ok(!await there('agent-a/.tools/PAUSE_POSTS'));
});
test('Pause Posting: admins only, only for an agent that exists, and only with a clear yes or no',async()=>{
 const t=(cookie,body)=>rig.http('POST','/ui/run-rules/pause',{cookie,body}).then(r=>r.status);
 assert.equal(await t(member,{agent:'agent-a',on:true}),403);assert.ok(!await there('agent-a/.tools/PAUSE_POSTS'),'a member paused nothing');
 assert.equal(await t(undefined,{agent:'agent-a',on:true}),401);
 assert.equal(await t(rig.owner,{agent:'no-such',on:true}),404);assert.equal(await t(rig.owner,{agent:'agent-a'}),400);
});
test('Start Posting Again never deletes a file that holds something, and an agent without a folder is told so',async()=>{
 await writeFile(path.join(box,'workspaces','agent-a','notes.txt'),'x'.repeat(5000));
 assert.equal((await rig.http('PUT','/ui/run-rules',{cookie:rig.owner,body:{agent:'agent-a',rules:{stopFile:'notes.txt'}}})).status,200);
 const r=await rig.http('POST','/ui/run-rules/pause',{cookie:rig.owner,body:{agent:'agent-a',on:false}});assert.equal(r.status,400);assert.match(r.json.error,/does not delete it/);
 assert.equal((await readFile(path.join(box,'workspaces','agent-a','notes.txt'),'utf8')).length,5000);
 const b=await rig.http('POST','/ui/run-rules/pause',{cookie:rig.owner,body:{agent:'agent-b',on:true}});assert.equal(b.status,400);assert.match(b.json.error,/no folder/);
});
