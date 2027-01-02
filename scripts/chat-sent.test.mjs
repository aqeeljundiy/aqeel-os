import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {createChatSent} from '../app/chat-sent.mjs';
import {createChatExtras} from '../app/chat-extras.mjs';

async function fixture(t){
 const DATA=await mkdtemp(join(tmpdir(),'sent-')),LIVE=new Map(),clock={at:Date.now()};
 const sent=createChatSent(DATA,LIVE,()=>clock.at);
 t.after(async()=>{sent.close();await rm(DATA,{recursive:true,force:true})});
 const id=randomUUID(),key='a|s',live={user:'one',key};
 return {DATA,LIVE,clock,sent,id,key,live}
}
test('only one simultaneous request gets through and both receipt states survive a restart',async t=>{
 const {DATA,LIVE,sent,clock,live,key,id}=await fixture(t);
 const [one,two]=await Promise.all([{...live},{...live}].map(async r=>sent.claim(r,id)));
 assert.equal(one,undefined);assert.deepEqual(two,[409,{code:'already_started',running:false}]);
 sent.close();assert.deepEqual(sent.lookup('one',key,id),{state:'handed',running:false});
 assert.equal(sent.lookup('two',key,id).state,'unknown');
 assert.equal(sent.lookup('one','a|other',id).state,'unknown');
 const next=randomUUID();sent.claim(live,next);live.answer(200,true);sent.close();
 LIVE.set(key,{user:'one',sendId:next});
 assert.deepEqual(sent.lookup('one',key,next),{state:'started',running:true});
 assert.deepEqual(sent.claim(live,next),[409,{code:'already_started',running:true}]);
 LIVE.get(key).done=true;assert.equal(sent.lookup('one',key,next).running,false);
 const db=new DatabaseSync(join(DATA,'resume','sent.db'));
 try{db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<1999)
  INSERT INTO sent SELECT 'one','a|s',i,${clock.at},'started' FROM n`)}finally{db.close()}
 sent.claim({...live,user:'two'},next);sent.claim(live,randomUUID());
 assert.equal(sent.lookup('one',key,next).state,'started');
 assert.deepEqual(sent.claim(live,next),[409,{code:'already_started',running:false}]);
 assert.equal(sent.lookup('two',key,next).state,'handed');
 const at=clock.at;clock.at+=7*86400e3;
 assert.deepEqual(sent.lookup('two',key,next),{state:'unknown',running:false,since:at});
 clock.at+=1;sent.close();
 assert.deepEqual(sent.lookup('one',key,next),{state:'unknown',running:false,since:at+1});
 assert.equal(sent.claim({...live},randomUUID()),undefined);
 clock.at=at;assert.equal(sent.lookup('one',key,next).since,at+1)
});
test('damaged receipts are put aside: messages can be sent, and nothing from before counts as proven',async t=>{
 const {DATA,sent,clock,live,key,id}=await fixture(t),file=join(DATA,'resume','sent.db');t.mock.method(console,'warn',()=>{});
 sent.claim(live,id);sent.close();await writeFile(file,'this is not a database, a full disk cut it off');clock.at+=1000;
 const next=randomUUID();assert.equal(sent.claim({...live},next),undefined);assert.equal(sent.lookup('one',key,next).state,'handed');
 const old=sent.lookup('one',key,id);assert.equal(old.state,'unknown');assert.equal(old.since,clock.at,'so an older send is never called refused');
 assert.equal(await readFile(file+'.damaged','utf8'),'this is not a database, a full disk cut it off')
});
test('receipt GET requires both access and authorship, even for an admin',async t=>{
 const {LIVE,sent,live,id}=await fixture(t);sent.claim(live,id);
 let allowed=true;
 const users={ownerOf:()=>live.user,mayRead:()=>allowed,isAdmin:()=>true};
 const handle=createChatExtras({LIVE,sent,users,send:(res,status,data)=>Object.assign(res,{status,data})});
 const get=async user=>{const out={},url=new URL('https://example.invalid/ui/chat/sent?agent=a&sid=s&id='+id);
  await handle({method:'GET'},out,url.pathname,url,{id:user});return out};
 assert.equal((await get('one')).data.state,'handed');
 assert.equal((await get('admin')).status,403);allowed=false;assert.equal((await get('one')).status,403)
});
test('proxy strips the id, confirms only streams and forgets only clear refusals',async t=>{
 const {sent,live,key}=await fixture(t),source=await readFile(new URL('../app/server.mjs',import.meta.url),'utf8');
 const i=source.indexOf('function proxy(req,res'),body=source.slice(i,source.indexOf('\n}',i)+2);
 for(const [answer,state] of [[200,'started'],[202,'handed'],[429,'unknown'],['ECONNREFUSED','unknown'],['ECONNRESET','handed']]){
  const id=randomUUID();sent.claim(live,id);delete live.started;
  const http=(opts,cb)=>Object.assign(new EventEmitter(),{end(){
   assert.ok(!Object.hasOwn(opts.headers,'x-aq-send'));
   if(typeof answer==='string')this.emit('error',{code:answer});
   else cb(Object.assign(new EventEmitter(),{statusCode:answer,headers:{'content-type':answer===200?'text/event-stream':'application/json'},pipe(){}}))}});
  const proxy=Function('httpRequest','security','liveStart','users','send',body+';return proxy')(http,{},()=>({}),{watchChat(){}},()=>{});
  proxy(Object.assign(new EventEmitter(),{url:'/gapi/api/sessions/s/chat/stream',method:'POST',headers:{'x-aq-send':id}}),Object.assign(new EventEmitter(),{writeHead(){}}),new URL('https://engine.invalid'),'/gapi',{},{live,body:Buffer.from('{}')});
  assert.equal(sent.lookup('one',key,id).state,state);
  if(state==='unknown')assert.equal(sent.claim(live,id),undefined)
 }
});

test('a truncated stream warns both the sender and observers once, and a terminal event never does',async()=>{
 const {liveRecord}=await import('../app/live-record.mjs');
 const source=await readFile(new URL('../app/server.mjs',import.meta.url),'utf8');
 const i=source.indexOf('function proxy(req,res'),body=source.slice(i,source.indexOf('\n}',i)+2);
 for(const end of ['error','end','close','idle','completed','failed','cancelled','interrupted']){
  const rec=liveRecord('one',0),stream=Object.assign(new EventEmitter(),{statusCode:200,headers:{'content-type':'text/event-stream','content-length':'1'}});
  const http=(_,cb)=>Object.assign(new EventEmitter(),{end(){cb(stream)}});
  const proxy=Function('httpRequest','security','liveStart','liveEnd','users','runOwner',body+';return proxy')(
   http,{},()=>rec,()=>{rec.done=true;for(const sub of rec.subs)sub.end()},{watchChat(){}},new Map());
  const window=()=>Object.assign(new EventEmitter(),{writableLength:0,content:'',writeHead(_,headers){assert.equal(headers['content-length'],undefined)},
   write(c){assert.ok(!this.writableEnded);this.content+=c},end(){this.writableEnded=true}});
  const sender=window(),observer=window();rec.subs.add(observer);
  proxy(Object.assign(new EventEmitter(),{url:'/gapi/api/sessions/s/chat/stream',method:'POST',headers:{}}),
   sender,new URL('https://engine.invalid'),'/gapi',{},{live:{key:'a|s',user:'one'},body:Buffer.from('{}')});
  const bytes=s=>stream.emit('data',Buffer.from(s));
  bytes('data: {"type":"run.started","run_id":"test"}\n\ndata: {"type":"assistant.delta","delta":"part"}\n\n');
  const cut=['error','end','close','idle'].includes(end);
  if(!cut){bytes('event: ru');bytes('n.'+end+'\r\ndata: {}\r\n\r\n')}
  else bytes('data: {"type":');
  if(end==='idle')rec.expire();else stream.emit(cut?end:'end');
  stream.emit('close');
  assert.ok(sender.writableEnded&&observer.writableEnded);
  assert.equal(sender.content,observer.content);assert.equal(Buffer.concat(rec.chunks).toString(),sender.content);
  assert.match(sender.content,/part/);assert.equal(sender.content.split('event: aqeelos.cut').length,cut?2:1,end)
 }
});

test('the absence boundary survives a restart and covers a new refusal but never a missing older send',async t=>{
 const {DATA,LIVE,clock,sent,live,key,id}=await fixture(t);
 const installed=clock.at;clock.at+=10;sent.claim(live,id);live.answer(503,false);sent.close();
 clock.at+=100;const back=createChatSent(DATA,LIVE,()=>clock.at);
 try{assert.deepEqual(back.lookup('one',key,id),{state:'unknown',running:false,since:installed})}finally{back.close()}
});
