import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createFromBrowser,relayAllows} from './from-browser.mjs';
import {lightList,lightChat} from './light.mjs';

test('another browser reaches chats, files and changes, never the terminal, secrets, sign-ins, settings or the switch',()=>{
 for(const [m,r] of [['GET','/api/workspace/sent?projectId=p&id=send'],['GET','/api/workspace/list'],['GET','/api/workspace/chat?projectId=a&chatId=b'],['POST','/api/workspace/agent'],['POST','/api/workspace/agent/decide'],['GET','/api/models?agent='],['POST','/api/workspace/git/run']])assert.ok(relayAllows(m,r),m+' '+r);
 for(const [m,r] of [['POST','/api/workspace/terminal/open'],['GET','/api/workspace/terminal/read?id=1'],['POST','/api/workspace/command'],['GET','/api/workspace/secrets'],['POST','/api/workspace/secret'],['GET','/api/workspace/settings'],['POST','/api/workspace/settings'],['GET','/api/workspace/from-browser'],['POST','/api/workspace/from-browser'],['POST','/api/workspace/project/open'],['POST','/api/workspace/reveal'],['GET','/api/workspace/folders'],['GET','/api/status'],['GET','/api/session'],['POST','/api/login/start'],['POST','/api/accounts'],['POST','/api/aqeelos/pair'],['POST','/api/workspace/app-tool'],['POST','/api/workspace/desktop/click'],['GET','/api/workspace/../session'],['GET','//evil.example/api/workspace/list'],['GET','http://evil.example/api/workspace/list'],['POST','/api/workspace/list'],['DELETE','/api/workspace/chat']])assert.ok(!relayAllows(m,r),m+' '+r)});

const chat=(id,text,more={})=>({id,title:'Chat '+id,messages:[{role:'user',text:'hello',time:1},{role:'assistant',text,time:2,commands:[{command:'x'}],billing:'b'}],...more});
test('the list has no messages, and a copy hides keys',()=>{const l=lightList([{id:'p',name:'P',createdAt:1,versions:[],chats:[chat('c','hi')]}],[{id:'r',chatId:'c',state:'waiting'}]);
 assert.equal(l[0].chats[0].busy,'waiting');assert.equal(l[0].chats[0].run,'r');assert.equal(l[0].chats[0].unread,true);assert.ok(!JSON.stringify(l).includes('hello'));
 const c=lightChat(chat('c','key sk-ant-abcdefghijklmnop here'),{copy:true});assert.match(c.messages[1].text,/\[hidden\]/);assert.ok(!c.messages[1].commands&&!c.messages[1].billing);assert.equal(c.messages[1].i,1)});

test('a change is copied, a waiting message starts once, and the switch deletes the copy',async()=>{const root=await mkdtemp(path.join(os.tmpdir(),'cba-fb-')),calls=[],asked=[];
 const srv=http.createServer(async(q,s)=>{let b='';for await(const c of q)b+=c;asked.push([q.method,q.url,b?JSON.parse(b):null,q.headers['x-local-token']]);s.setHeader('content-type','application/json');s.end(JSON.stringify(q.url.endsWith('/chat')?{id:'new'}:{ok:1}))}).listen(0,'127.0.0.1');await new Promise(r=>srv.once('listening',r));
 try{const store={state:{projects:[{id:'p',name:'P',chats:[chat('c','hi'),chat('t','secret talk',{temporary:true})],versions:[]}]}};let waiting=[{id:'w1',projectId:'p',chatId:'',prompt:'Do it',provider:'aqeelos'}];
  const aqeelos={state:async()=>({paired:true}),work:async(route,body)=>{calls.push([route,structuredClone(body)]);return route==='sync'?{need:['c'],waiting}:{ok:true}}};
  const fb=createFromBrowser({root,store,agents:new Map(),aqeelos,appUrl:()=>'http://127.0.0.1:'+srv.address().port,token:'T'});
  await fb.sync();assert.deepEqual(calls.map(c=>c[0]),['sync','chats']);assert.ok(!JSON.stringify(calls).includes('secret talk'),'a temporary chat stays here');assert.equal(calls[1][1].chats[0].id,'c');
  assert.deepEqual(asked.map(a=>a[1]),['/api/workspace/chat','/api/workspace/agent']);assert.equal(asked[1][2].chatId,'new');assert.equal(asked[1][2].prompt,'Do it');assert.equal(asked[1][3],'T');
  await fb.sync();assert.equal(asked.length,2,'the same waiting message never starts twice');assert.ok(calls.filter(c=>c[0]==='sync').at(-1)[1].answered.some(a=>a.id==='w1'&&a.ok));
  assert.equal((await fb.job({route:'/api/workspace/list'})).status,200);assert.equal((await fb.job({route:'/api/workspace/secrets'})).status,403);
  // a browser never says where a new project goes, however the address is written
  for(const route of ['/api/workspace/project','/api/workspace/./project','/api/workspace/x/../project?a=1']){await fb.job({route,body:{name:'New',place:'/somewhere/else'}});const [,url,body]=asked.at(-1);assert.equal(url.split('?')[0],'/api/workspace/project');assert.deepEqual(body,{name:'New'},route)}
  waiting=[];assert.deepEqual(await fb.set(false),{on:false});assert.deepEqual(calls.at(-1),['sync',{off:true}]);assert.equal((await fb.job({route:'/api/workspace/list'})).status,403);
  assert.equal(JSON.parse(await readFile(path.join(root,'data','from-browser.json'),'utf8')).on,false)}
 finally{srv.close();await rm(root,{recursive:true,force:true})}});

test('a computer that saves all the time still sends its list',async()=>{const root=await mkdtemp(path.join(os.tmpdir(),'cba-fb-'));let n=0;
 try{const fb=createFromBrowser({root,store:{state:{projects:[]}},agents:new Map(),aqeelos:{state:async()=>({paired:true}),work:async()=>{n++;return {need:[],waiting:[]}}},appUrl:()=>'',token:'T'});
  const busy=setInterval(()=>fb.changed(300),50);await new Promise(r=>setTimeout(r,900));clearInterval(busy);assert.equal(n,1,'sent once in the first second, and the next one waits its turn')}
 finally{await rm(root,{recursive:true,force:true})}});

test('a phone send interrupted before or after admission is reconciled by turn id after restart',async t=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'code-receipt-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const w={id:'wait',sendId:'same',chatId:'chat',projectId:'project',provider:'aqeelos',prompt:'Only once'},c={id:'chat',messages:[],receipts:[]};
 let attempts=0,waiting=[w];const answers=[];
 const make=()=>createFromBrowser({root,store:{state:{projects:[{id:'project',chats:[c]}]}},agents:new Map(),appUrl:()=> 'https://test.invalid',token:'test',
  aqeelos:{state:async()=>({paired:true}),work:async(k,b)=>{assert.equal(b.sendVersion,1);answers.push(...b.answered);if(answers.some(a=>a.ok))waiting=[];return {waiting}}}});
 t.mock.method(globalThis,'fetch',async(_,opt)=>{attempts++;const b=JSON.parse(opt.body);assert.equal(b.sendId,'same');
  if(attempts===1)throw Error('before admission');c.receipts.push({sendId:b.sendId,turnId:'turn',id:'run'});c.messages.push({role:'user',text:b.prompt,sendId:b.sendId,turnId:'turn'});throw Error('after admission')});
 await make().sync();await make().sync();const last=make();await last.sync();await last.sync();
 assert.equal(attempts,2);assert.equal(c.messages.length,1);assert.deepEqual(answers,[{id:'wait',sendId:'same',turnId:'turn',chatId:'chat',ok:true}]);assert.deepEqual(waiting,[])});

test('a legacy attempt without a recorded turn is never acknowledged as delivered',async t=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'code-attempt-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const {mkdir,writeFile}=await import('node:fs/promises');await mkdir(path.join(root,'data'));await writeFile(path.join(root,'data','from-browser.json'),JSON.stringify({started:['maybe']}));
 const answers=[],fb=createFromBrowser({root,store:{state:{projects:[]}},agents:new Map(),aqeelos:{state:async()=>({paired:true}),work:async(k,b)=>{
  answers.push(...b.answered);return {waiting:answers.length?[]:[{id:'maybe',provider:'aqeelos'}]}}}});
 await fb.sync();await fb.sync();assert.equal(answers[0].ok,false);assert.match(answers[0].error,/Check the chat/)});
