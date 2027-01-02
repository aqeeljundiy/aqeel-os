import {test} from 'node:test';
import assert from 'node:assert/strict';
import {searchChats,waitFields} from './chat-search.mjs';
import {AgentRun} from './agent.mjs';

test('a pending question has its own reason and clock and can be answered just once',()=>{
 const run=new AgentRun({}),responses=[];
 const q=run.askQuestions([{id:'color'}],a=>responses.push(a)),a=run.ask('run','Test','test',()=>{});
 assert.deepEqual(waitFields(run),{waitReason:'question',since:q.time});
 run.answer(q.key,{color:'blue'});
 assert.throws(()=>run.answer(q.key,{color:'red'}),/already answered|no longer open/i);
 assert.equal(responses.length,1);
 assert.deepEqual(waitFields(run),{waitReason:'approval',since:a.time});
 run.decide(a.key,'decline');
 assert.deepEqual(waitFields(run),{});
 assert.equal(waitFields({state:'waiting'}).waitReason,'unknown');
});
test('only authorized messages are searched, by word or exact phrase, with bounded redacted excerpts',async()=>{
 const trap={get messages(){throw Error('private')}};
 const project={id:'shop',chats:[{temporary:true,get messages(){throw Error('temporary')}},Object.assign(Object.create(trap),{archived:true}),
  {id:'first',messages:[{role:'user',text:'z'.repeat(400)+' Saffron blue '+ 'Bearer '+'X'.repeat(25)+'1',time:5},{role:'assistant',text:'blue saffron',time:6},{role:'tool',text:'saffron blue',time:7}]}]};
 const projects=[{denied:true,get chats(){throw Error('denied')}},project];
 const r=await searchChats(projects,'"saffron blue"');
 assert.equal(r.hits.length,1);
 assert.deepEqual([r.hits[0].i,r.hits[0].at],[0,5]);
 assert.match(r.hits[0].snippet,/Saffron blue Bearer \[hidden\]/);
 assert.ok(r.hits[0].snippet.length<=226);
 assert.equal((await searchChats(projects,'saffron blue')).hits[0].i,1);
 assert.deepEqual((await searchChats(projects,'XXXXXXXXXX')).hits,[]);
 project.chats.push({messages:[{role:'user',text:'x'.repeat(128001)}]});
 assert.equal((await searchChats(projects,'zebra')).partial,true);
});

import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {Workspace} from './workspace.mjs';
import {createWorkspaceAPI} from './workspace-api.mjs';
test('a second person cannot search the first person’s project or learn its title or count',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'search-'));
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5}));
 const store=await new Workspace(path.join(root,'data')).init(),p=store.state.projects[0];
 p.chats[0].messages=[{role:'user',text:'saffron glaze',time:1}];
 p.chats[0].title='Private cookbook';p.owner='first';await store.persist();
 assert.equal((await searchChats([p],'saffron',x=>x.owner==='first')).hits.length,1);
 const handler=await createWorkspaceAPI({root,token:'fixture',env:{},platform:{},appUrl:()=> 'http://test.invalid',findExecutable:async()=>null});
 const search=async user=>{
  const url='/api/workspace/chat/search',req=Object.assign(Readable.from([JSON.stringify({q:'saffron'})]),{headers:{'x-local-token':'fixture','x-aq-user':user},method:'POST',url});
  let result;await handler(req,new EventEmitter(),new URL(url,'http://test.invalid'),(status,body)=>{result={status,body}});return result};
 assert.deepEqual(await search('second'),{status:200,body:{hits:[],partial:false}});
 const old=process.env.CBA_ONLINE;
 try{process.env.CBA_ONLINE='1';const r=await search('second');assert.equal(r.status,403);assert.deepEqual(Object.keys(r.body),['error']);assert.doesNotMatch(r.body.error,/saffron|cookbook/i)}
 finally{if(old===undefined)delete process.env.CBA_ONLINE;else process.env.CBA_ONLINE=old}
});

import {lightList} from './light.mjs';
import {relayAllows} from './from-browser.mjs';
test('sync carries the oldest unanswered request without its text, even beside a running job',()=>{
 const r=new AgentRun({chatId:'a'});let changes=0;r.moved=()=>changes++;
 const q=r.askQuestions([{id:'private',question:'a private question'}],()=>{});r.ask('run','example','',()=>{});
 const list=()=>lightList([{id:'p',chats:[{id:'a',messages:[]}]}],[{state:'running',chatId:'a'},r])[0].chats[0];
 assert.equal(list().waitReason,'question');assert.equal(list().since,q.time);
 assert.doesNotMatch(JSON.stringify(list()),/private/);
 r.answer(q.key,{private:'yes'});assert.equal(list().waitReason,'approval');assert.ok(changes>=2);
 assert.throws(()=>r.answer(q.key,{}),/already answered or closed/);
 assert.ok(relayAllows('POST','/api/workspace/chat/search'));
 assert.ok(!relayAllows('GET','/api/workspace/chat/search'));
});
test('credentials in a message are neither matches nor part of the surrounding text',async()=>{
 const text='Orchids password=SAMPLE_NEEDLE https://demo:SAMPLE_NEEDLE@site.example/?token=SAMPLE_NEEDLE';
 const p=[{id:'garden',chats:[{id:'roses',messages:[{role:'user',text}]}]}];
 assert.deepEqual((await searchChats(p,'SAMPLE_NEEDLE')).hits,[]);
 const {hits}=await searchChats(p,'orchids');assert.equal(hits.length,1);assert.doesNotMatch(hits[0].snippet,/SAMPLE_NEEDLE/);
});
