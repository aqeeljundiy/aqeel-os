// Starts against an in-memory runner and a real private store. No clock or network of the box.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createFlowStarts} from '../app/flows-starts.mjs';
import {FlowFault} from '../app/flows-shape.mjs';
import {clock} from './fixtures/flows/fakes.mjs';

const MIN=60000;
async function rig(t,s,o={}){
 const DATA=await mkdtemp(path.join(tmpdir(),'flow-begin-'));t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:3}));
 const now=clock(Date.parse('2027-01-01T00:09:59Z')),live={id:'fl_test1',agent:'donna',tz:'UTC',starts:[{id:'s1',...s}]};
 const rec={id:live.id,agent:live.agent,on:true,version:1,live},got=[],seen=new Set(),bad=[],closed=[],logs=[];
 const R={rec,DATA,now,got,logs,bad,closed,on:true,ticks:0};
 const runner={start:async(id,ev)=>{
  if(seen.has(ev.key)||R.drop)return {dropped:'same'};
  got.push(ev);seen.add(ev.key);return {run:{id:'run_1'}}},tick:async()=>{R.ticks++}};
 R.boot=()=>R.S=createFlowStarts({DATA,now,runner,origin:()=> 'https://test.example/',log:x=>logs.push(x),
  store:{get:async id=>id===live.id?rec:null,list:async()=>[rec]},enabled:()=>R.on,
  trouble:{open:x=>bad.push(x),close:(...x)=>closed.push(x)},...o});
 R.boot();
 R.go=async(n=1)=>{now.add(n*MIN);await R.S.tick()};
 return R}

test('same incoming id in two chats is two starts, a rejected or paused start never wakes the runner',async t=>{
 const R=await rig(t,{on:'event',event:'message.in',platform:'telegram'});
 const send=(agent='donna',chat='11',id='1')=>R.S.event(agent,{type:'message.in',data:{id,chat,platform:'telegram',contact:'21',text:'Hi'}});
 assert.equal(await send('hanna'),false);assert.equal(await send(),true);assert.equal(R.ticks,1);
 assert.equal(await send(),false);assert.equal(await send('donna','12'),true);
 R.drop=true;assert.equal(await send('donna','13'),false);R.drop=false;
 R.on=false;assert.equal(await send('donna','14'),false);
 R.on=true;R.rec.on=false;assert.equal(await send('donna','15'),false);
 assert.deepEqual(R.got.map(x=>x.data.chat),['11','12']);assert.equal(R.ticks,2)});
test('watch just the named schedule of this agent',async t=>{
 const R=await rig(t,{on:'event',event:'schedule.finished',after:'sales'});
 for(const job of ['not-this','sales'])await R.S.event('donna',{type:'schedule.finished',data:{job,status:'ok'}});
 assert.deepEqual(R.got.map(x=>x.data.job),['sales'])});

test('a hook is secret, revocable, limited by bytes, and its sample hides secrets even inside a form or array',async t=>{
 const R=await rig(t,{on:'webhook',app:'unknown'}),id=R.rec.id;
 const address=()=>R.S.address(id,'s1'),a=await address(),token=a.split('/').at(-1);
 assert.match(a,/^https:\/\/test\.example\/hooks\/flow\/fl_test1\/s1\/[\w-]{43}$/);
 assert.equal((await stat(path.join(R.DATA,'flows','hooks.json'))).mode&0o777,0o600);
 const hook=(k,b,form=false)=>R.S.hook(id,'s1',k,{headers:{'content-type':form?'application/x-www-form-urlencoded':'application/json'},raw:Buffer.from(b)});
 await hook(token,JSON.stringify({id:'1',text:'x'.repeat(999999)}));await hook('bad',JSON.stringify({id:'2'}));
 assert.equal(R.ticks,0);assert.equal(await R.S.sample(id,'s1'),null);
 const payload=JSON.stringify({id:'one',text:token,nested:[{secret:'mine',access_token:'mine',password:'mine',key:'mine'}]});
 await hook(token,payload);assert.equal(R.ticks,1);
 const sample=()=>R.S.sample(id,'s1');
 assert.doesNotMatch(JSON.stringify([R.got,await sample(),R.logs]),new RegExp(token+'|mine'));
 R.rec.on=false;await hook(token,'id=two&text=hello',true);assert.equal(R.ticks,1);assert.equal((await sample()).text,'hello');
 const b=await R.S.address(id,'s1',{rotate:true});assert.notEqual(a,b);assert.equal(await sample(),null);
 R.boot();assert.equal(await address(),b);R.rec.on=true;
 await hook(token,JSON.stringify({id:'three'}));assert.equal(R.ticks,1);assert.equal(await sample(),null);
 const secret=b.split('/').at(-1);
 await hook(secret,'id=four&text='+[...secret].map(c=>'%'+c.charCodeAt(0).toString(16)).join(''),true);
 assert.equal(R.ticks,2);assert.ok(!JSON.stringify(await sample()).includes(secret));
 R.now.add(31*864e5);assert.equal(await sample(),null)});
test('a body without an id straddles a clock boundary, survives restart and can arrive again after ten minutes',async t=>{
 const R=await rig(t,{on:'webhook',app:'unknown'}),id=R.rec.id,k=(await R.S.address(id,'s1')).split('/').at(-1);
 const take=()=>R.S.hook(id,'s1',k,{raw:Buffer.from('{"text":"hello"}')});
 await Promise.all([take(),take()]);R.now.add(2000);R.boot();await take();R.now.add(9*MIN);await take();
 assert.equal(R.got.length,1);R.now.add(MIN);await take();assert.equal(R.ticks,2)});

const start={on:'rows',app:'google',tool:'google_gmail',key:'id',every:5,map:{name:'from',text:'subject'}};
test('new objects after an empty baseline, persistent 16-character ids, no repeated writes, a changed old row can qualify once',async t=>{
 let data=[];
 const R=await rig(t,{...start,where:{eq:['start.data.state','ok']}},{read:async()=>data});
 await R.go(0);data=[{id:'mail-1',state:'wait'},{id:'mail-2',from:'First',subject:'Subject',state:'ok'}];await R.go(5);
 assert.deepEqual(R.got.map(x=>[x.id,x.text,x.name]),[['mail-2','Subject','First']]);
 const file=path.join(R.DATA,'flows','starts','fl_test1-s1.json'),kept=await readFile(file,'utf8');
 assert.match(JSON.parse(kept).seen[0],/^[0-9a-f]{16}$/);assert.doesNotMatch(kept,/mail-|Subject/);
 const before=await stat(file);await R.go(5);assert.equal((await stat(file)).ino,before.ino);assert.equal(await readFile(file,'utf8'),kept);
 R.boot();data[0].state='ok';await R.go(5);data[0].state='wait';await R.go(5);data[0].state='ok';await R.go(5);
 assert.deepEqual(R.got.map(x=>x.id),['mail-2','mail-1'])});
test('a failed list never seeds or erases the cursor, opens one cause through restart and closes it once',async t=>{
 let data=null;
 const R=await rig(t,start,{read:async()=>{if(!data)throw new FlowFault('Sign in again.',{app:'google',reason:'signin'});return data}});
 await R.go();R.boot();await R.go(5);assert.equal(R.bad.length,1);assert.equal(R.closed.length,0);
 data=[{id:1}];await R.go(5);assert.equal(R.got.length,0);assert.deepEqual(R.closed,[[R.bad[0].cause,R.rec.id,'s1']]);
 data=[{wrong:'bad'}];await R.go(5);assert.equal(R.bad.length,2);
 data=[{id:1},{id:2}];await R.go(5);assert.deepEqual(R.got.map(x=>x.id),['2']);assert.equal(R.closed.length,2)});
test('a slow read cannot overlap or release a start after an edit, a pause or a switch off',async t=>{
 for(const stop of [r=>r.rec.version++,r=>r.on=false,r=>r.rec.on=false]){
  let calls=0;const reading=Promise.withResolvers(),done=Promise.withResolvers();
  const R=await rig(t,start,{read:async()=>{if(++calls===1)return [];reading.resolve();return done.promise}});
  await R.go();const p=R.go(5);await reading.promise;const p2=R.S.tick();await new Promise(r=>setImmediate(r));
  stop(R);done.resolve([{id:1}]);await Promise.all([p,p2]);assert.equal(calls,2);assert.equal(R.ticks,0)}});
test('what came in since the last look still starts after the interval, a column or the check was changed, once, also through a restart',async t=>{
 const mail=(id,o={})=>({id,from:'F'+id,subject:'S'+id,...o}),change=(R,o)=>{R.rec.version++;R.rec.live={...R.rec.live,starts:[{...R.rec.live.starts[0],...o}]}};
 let data=[mail('1')];const R=await rig(t,start,{read:async()=>data}),ids=()=>R.got.map(x=>x.id);
 await R.go(0);assert.deepEqual(ids(),[]);
 data=[mail('2'),...data];await R.go(1);assert.deepEqual(ids(),[],'not its turn yet');
 change(R,{every:1});await R.go(0);assert.deepEqual(ids(),['2'],'it looks at once, and the mail in between is not lost');await R.go(3);R.boot();await R.go(3);assert.deepEqual(ids(),['2']);
 data=[mail('3'),...data];change(R,{map:{name:'subject'}});R.boot();await R.go(1);assert.deepEqual(ids(),['2','3']);assert.equal(R.got[1].name,'S3');
 // another check: what it alone lets through lay there already. Under no check everything was told, so the new one only holds back.
 data=[mail('4',{kind:'bill'}),mail('5',{kind:'ad'}),...data];change(R,{where:{eq:['start.data.kind','bill']}});await R.go(1);assert.deepEqual(ids(),['2','3','4']);
 change(R,{where:{eq:['start.data.kind','ad']}});await R.go(1);assert.deepEqual(ids(),['2','3','4'],'an older ad is not news because the check changed');
 data=[mail('6',{kind:'ad'}),...data];await R.go(1);assert.deepEqual(ids(),['2','3','4','6']);
 // another list, or a flow that was off, begins anew
 data=[mail('7',{kind:'ad'}),...data];change(R,{args:{query:'x'}});await R.go(1);data=[mail('8',{kind:'ad'}),...data];await R.go(1);assert.deepEqual(ids(),['2','3','4','6','8']);
 R.rec.on=false;await R.go(1);data=[mail('9',{kind:'ad'}),...data];await R.go(1);R.rec.on=true;await R.go(1);data=[mail('10',{kind:'ad'}),...data];await R.go(1);assert.deepEqual(ids(),['2','3','4','6','8','10'])});
test('a row that fits, leaves and fits again starts again after the flow was off and on',async t=>{
 let state='ok';const R=await rig(t,{...start,every:1,again:true,where:{eq:['start.data.state','ok']}},{read:async()=>[{id:'a',state}]});
 const turn=async()=>{state='wait';await R.go(1);state='ok';await R.go(1)};
 await R.go(0);await turn();assert.equal(R.got.length,1);R.rec.on=false;await R.go(1);R.rec.on=true;await R.go(1);assert.equal(R.got.length,1);await turn();assert.equal(R.got.length,2)});
test('a list at a time that could not be read is still done that day when the start is repaired',async t=>{
 const R=await rig(t,{...start,every:undefined,at:['00:12']},{read:async(a,{args})=>{if(args?.tab!=='Orders')throw new FlowFault('No such tab.',{app:'google',reason:'value'});return [{id:1},{id:2}]}});
 await R.go(0);await R.go(3);assert.equal(R.bad.length,1);assert.equal(R.got.length,0);
 R.rec.version++;R.rec.live={...R.rec.live,starts:[{...R.rec.live.starts[0],args:{tab:'Orders'}}]};await R.go(1);assert.deepEqual(R.got.map(x=>x.id),['1','2']);assert.equal(R.closed.length,1);
 await R.go(5);assert.equal(R.got.length,2)});
test('next follows local time across a missing hour and skips the repeated time',async t=>{
 const R=await rig(t,{on:'time',at:['02:30']}),f=R.rec.live;f.tz='America/New_York';
 R.now.add(Date.parse('2027-03-14T06:59Z')-R.now());assert.deepEqual(R.S.next(f,1),[Date.parse('2027-03-14T07:00Z')]);
 R.now.add(Date.parse('2027-11-07T05:29Z')-R.now());f.starts[0].at=['01:30'];
 assert.deepEqual(R.S.next(f,2),['2027-11-07T05:30Z','2027-11-08T06:30Z'].map(Date.parse));
 f.starts[0].at={todo:'When?'};assert.deepEqual(R.S.next(f,1),[])});
