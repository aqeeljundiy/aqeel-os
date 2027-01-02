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

test('pending requests survive a long completion list and clear on the next authorized sync',async()=>{
 const {D,code,dev}=await setup();
 try{
  const w=code.work,p=project(),at=Date.now(),waiting={id:'wait',busy:'waiting',waitReason:'question',since:at-60000,at:at-500000};
  p.chats=[...Array.from({length:45},(_,i)=>({id:'done'+i,at,unread:true})),waiting,waiting,{...waiting,id:'hidden',archived:true}];
  const poll=code.poll(dev);
  await w.sync(dev,{projects:[p]});
  const list=(await w.now('ana')).chats;
  assert.equal(list.length,41);assert.equal(list[0].waitReason,'question');assert.equal(list[0].since,waiting.since);
  assert.deepEqual((await w.now('ben')).chats,[]);
  waiting.busy='running';await w.sync(dev,{projects:[p]});
  assert.ok(!(await w.now('ana')).chats.some(c=>c.state==='you'));
  code.left(dev);await poll;
 }finally{code.left(dev);await rm(D,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
});

test('the relay keeps search words out of errors and refuses late excerpts after access changes',async()=>{
 const {D,code,dev,id}=await setup(),w=code.work;
 const phrase='a private line',route='/api/workspace/chat/search';
 const search=async user=>{
  const res={setHeader(){}};
  await w.user({method:'POST'},res,'/ui/code/work/ask',new URL('http://example.invalid/'),{id:user},{
   readBody:async()=>JSON.stringify({pc:id,route,body:{q:phrase}}),send:(r,status,json)=>Object.assign(r,{status,json})});
  return res;
 };
 try{
  await w.sync(dev,{projects:[project()]});
  assert.equal((await search('ben')).status,404);
  const first=code.poll(dev),pending=search('ana'),job=await first;
  assert.equal(job.route,route);assert.equal(job.body.q,phrase);
  w.done(dev,{id:job.id,state:'failed',text:phrase});
  const failed=await pending;assert.equal(failed.status,502);assert.ok(!JSON.stringify(failed).includes(phrase));
  const poll=code.poll(dev),later=search('ana'),next=await poll;
  await w.sync(dev,{off:true});
  w.done(dev,{id:next.id,status:200,json:{hits:[{snippet:phrase}]}});
  const gone=await later;assert.equal(gone.status,403);assert.ok(!JSON.stringify(gone).includes(phrase));
 }finally{code.left(dev);await rm(D,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
});

import {readFile,writeFile} from 'node:fs/promises';
test('the two standalone packages ship the same redactor and clean legacy copies on read',async t=>{
 const file=p=>readFile(new URL('../'+p+'/redact.mjs',import.meta.url),'utf8');
 assert.equal(await file('app'),await file('code'));
 const {D,code,dev,id}=await setup();t.after(()=>rm(D,{recursive:true,force:true,maxRetries:5}));
 const title='Rose password=EXAMPLE',p=project();p.chats[0].title=title;
 await code.work.sync(dev,{projects:[p]});
 await code.work.chats(dev,{chats:[{id:'c1',project:'p1',title,messages:[{text:title}]}]});
 const f=path.join(D,'code-work',dev.key,'c1.json');
 assert.doesNotMatch(await readFile(f,'utf8'),/EXAMPLE/);
 await writeFile(f,JSON.stringify({id:'c1',title,messages:[{text:title}]}));
 assert.doesNotMatch(JSON.stringify(await code.work.chat('ana',id,'c1')),/EXAMPLE/);
 assert.doesNotMatch(JSON.stringify(await code.work.overview('ana')),/EXAMPLE/);
});

test('two phones retry one send, and only a matching turn can remove it from the waiting list',async t=>{
 const {D,code,dev,id}=await setup();t.after(()=>rm(D,{recursive:true,force:true,maxRetries:5}));
 const w=code.work,sync=(answered=[],sendVersion=1)=>w.sync(dev,{projects:[project()],sendVersion,answered});
 await sync();const send=()=>w.wait('ana',id,{projectId:'p1',chatId:'c1',prompt:'Once',sendId:'same'});
 const a=await Promise.all([send(),send()]);assert.equal(a[0].id,a[1].id);assert.equal(a.filter(x=>x.repeated).length,1);
 assert.equal((await sync()).waiting.length,1);assert.equal((await sync([{id:'same',ok:true}])).waiting.length,1);
 assert.equal((await sync([{id:'same',ok:true,turnId:'turn',sendId:'different',chatId:'c1'}])).waiting.length,1);
 const old=await sync([],0);assert.deepEqual(old.waiting,[]);assert.match((await w.overview('ana')).computers[0].waiting[0].error,/Update Code/);
 assert.equal((await sync()).waiting[0].sendId,'same');
 assert.equal((await sync([{id:'same',ok:true,turnId:'turn',sendId:'same',chatId:'c1'}])).waiting.length,0);
 assert.equal((await send()).done,true);assert.deepEqual((await sync()).waiting,[])});

test('an older helper can still deny a file or approve a visible command, and search names the update',async t=>{
 const {D,code,dev,id}=await setup(),w=code.work;t.after(async()=>{code.left(dev);await rm(D,{recursive:true,force:true,maxRetries:5})});
 await w.sync(dev,{projects:[project()]});
 const request=async(route,body)=>{let result;await w.user({method:'POST'},{setHeader(){}},'/ui/code/work/ask',new URL('https://example.invalid'),{id:'ana'},{
  readBody:async()=>JSON.stringify({pc:id,route:'/api/workspace/'+route,body}),send:(res,status,json)=>{result={status,json}}});return result};
 const answer=async(poll,route,json,status=200)=>{const job=await poll;assert.equal(job.route,'/api/workspace/'+route);w.done(dev,{id:job.id,status,json})};
 const decide=decision=>request('agent/decide',{id:'r',decision,approval:3}),old=kind=>({provider:'aqeelos',events:[{type:'approval',key:3,kind}]});
 let poll=code.poll(dev),r=decide('accept');await answer(poll,'agent?id=r',old('file'));assert.match((await r).json.error,/Update Code on the project computer/);
 poll=code.poll(dev);r=decide('decline');await answer(poll,'agent/decide',{ok:true});assert.equal((await r).status,200);
 poll=code.poll(dev);r=decide('accept');await answer(poll,'agent?id=r',old('command'));await answer(code.poll(dev),'agent/decide',{ok:true});assert.equal((await r).status,200);
 poll=code.poll(dev);r=request('chat/search',{q:'private'});await answer(poll,'chat/search',{},404);assert.match((await r).json.error,/Update Code on the project computer/);
 await w.sync(dev,{projects:[project()],reviewVersion:1});assert.equal((await w.overview('ana')).computers[0].reviewVersion,1);
 poll=code.poll(dev);r=decide('accept');await answer(poll,'agent/decide',{ok:true});assert.equal((await r).status,200)});

test('a capable helper claims old phone entries by their saved id and receipts survive server restart',async t=>{
 const {D,code,dev,id}=await setup();t.after(()=>rm(D,{recursive:true,force:true,maxRetries:5}));
 const reopen=()=>createCode({DATA:D,SRC:D,PUBLIC_URL:'https://x.example',ROOT:D}).work;
 let w=code.work;const sync=(answered=[],sendVersion=1)=>w.sync(dev,{projects:[project()],answered,sendVersion});
 await sync([],0);const entry=await w.wait('ana',id,{projectId:'p1',chatId:'c1',prompt:'Older request'});
 assert.equal((await sync()).waiting[0].sendId,entry.id);
 w=reopen();assert.equal((await sync([{id:entry.id,ok:true}])).waiting.length,1);
 assert.equal((await sync([],0)).waiting.length,0);
 const receipt={id:entry.id,sendId:entry.id,ok:true,chatId:'c1',turnId:'saved'};
 assert.equal((await sync([receipt])).waiting.length,0);w=reopen();
 const answer=await w.wait('ana',id,{projectId:'p1',chatId:'c1',prompt:'Older request',sendId:entry.id});
 assert.equal(answer.turnId,'saved');assert.equal(answer.done,true);assert.equal(answer.repeated,true);assert.deepEqual((await sync()).waiting,[])});

test('a shared desk withdraws an earlier chat from its retiring phone key, even across a late sync',async()=>{
 const {D,code,dev,id}=await setup();
 try{
  const w=code.work,projects=[project(),{id:'kept',name:'Kept',chats:[]}];
  await w.sync(dev,{projects});await w.chats(dev,{chats:[{id:'c1',project:'p1',messages:[{role:'user',text:'earlier'}]}]});
  assert.equal((await w.chat('ana',id,'c1')).messages[0].text,'earlier');
  const draft=await w.wait('ana',id,{projectId:'p1',chatId:'c1',prompt:'my draft'});
  assert.deepEqual(await w.chats(dev,{withdraw:['p1']}),{withdrawn:true});
  const reopened=createCode({DATA:D}).work;
  assert.deepEqual((await reopened.sync(dev,{projects})).waiting,[]);
  await reopened.chats(dev,{chats:[{id:'c1',project:'p1',messages:[{text:'stale'}]}]});
  await assert.rejects(reopened.chat('ana',id,'c1'),/not found/);
  const view=(await reopened.overview('ana')).computers[0];
  assert.deepEqual(view.projects.map(p=>p.name),['Kept']);assert.equal(view.waiting[0].id,draft.id);
  assert.equal(view.waiting[0].prompt,'my draft');assert.deepEqual(await readdir(path.join(D,'code-work',dev.key)),[])
 }finally{await rm(D,{recursive:true,force:true,maxRetries:4})}
});

test('a handover retires earlier copies under every old account while preserving drafts, unrelated projects and the recovered copy',async t=>{
 const {D,code,dev,other,id}=await setup();t.after(()=>rm(D,{recursive:true,force:true,maxRetries:4}));
 const next=await code.who(await code.pair('new','Desk')),w=code.work;
 const projects=[project(),{id:'kept',name:'Private',chats:[]}],chats=[{id:'c1',messages:[{text:'Old chat'}]}];
 for(const d of [dev,other,next]){await w.sync(d,{projects});await w.chats(d,{chats})}
 const otherId=other.key.slice(0,12),nextId=next.key.slice(0,12);
 await w.wait('ana',id,{projectId:'p1',chatId:'c1',prompt:'my words'});
 await w.wait('ben',otherId,{projectId:'p1',chatId:'c1',prompt:'other words'});
 const request={retire:['p1']};
 assert.deepEqual(await w.chats(next,request),{retired:true});
 assert.equal((await w.chat('new',nextId,'c1')).messages[0].text,'Old chat');
 const reopened=createCode({DATA:D}).work;
 for(const [d,user,pc,text] of [[dev,'ana',id,'my words'],[other,'ben',otherId,'other words']]){
  assert.deepEqual((await reopened.sync(d,{projects})).waiting,[]);
  await reopened.chats(d,{chats});
  await assert.rejects(reopened.chat(user,pc,'c1'),/not found/);
  const view=(await reopened.overview(user)).computers[0];
  assert.deepEqual(view.projects.map(p=>p.id),['kept']);assert.deepEqual(view.waiting.map(item=>item.prompt),[text]);
  assert.equal(view.waiting[0].paused,true)
 }
 assert.deepEqual((await reopened.sync(dev,{projects,recovered:['p1']})).need,['c1']);
 await reopened.chats(dev,{chats});await reopened.chats(next,request);
 assert.equal((await reopened.chat('ana',id,'c1')).messages[0].text,'Old chat');
 await reopened.chats(next,{...request,leaving:true});
 await assert.rejects(reopened.chat('new',nextId,'c1'),/not found/)
});

test('an older helper withdrawing from its own key also closes the link under a previous pairing',async t=>{
 const {D,code,dev,other,id}=await setup();t.after(()=>rm(D,{recursive:true,force:true,maxRetries:4}));
 const w=code.work,projects=[project()],chats=[{id:'c1',messages:[{text:'earlier'}]}];
 for(const d of [dev,other]){await w.sync(d,{projects});await w.chats(d,{chats})}
 const saved=()=>w.chat('ben',other.key.slice(0,12),'c1');
 assert.equal((await saved()).messages[0].text,'earlier');
 assert.deepEqual(await w.chats(dev,{withdraw:['p1']}),{withdrawn:true});
 await assert.rejects(w.chat('ana',id,'c1'),/not found/);
 await assert.rejects(saved(),/not found/)
});
