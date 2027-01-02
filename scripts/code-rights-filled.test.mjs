import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {createUsers} from '../app/users.mjs';
import {createCode} from '../app/code.mjs';
import {createCodeDeviceRoutes} from '../app/code-device-routes.mjs';
import {createChatExtras} from '../app/chat-extras.mjs';
import {createCodeBridge} from '../app/code-bridge.mjs';
import {liveRecord} from '../app/live-record.mjs';
import {ownCard} from '../app/browser-ask.mjs';
import {chatSession} from '../app/tool-origin.mjs';
import {EventEmitter} from 'node:events';

async function fixture(t){
 const DATA=await mkdtemp(join(tmpdir(),'rights-'));t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:3}));
 await writeFile(join(DATA,'users.json'),JSON.stringify({users:['admin','reader','other'].map(id=>({id,role:id==='admin'?'admin':'member'})),shares:{shared:{reader:'chat',other:'chat'}},owners:{first:'reader',private:'owner'}}));
 const users=createUsers(DATA,{}),db=await users.load(),code=createCode({DATA}),token=await code.pair('reader','Desk'),dev=await code.who(token);
 const revoke=()=>{delete db.shares.shared.reader;users.hooks.accessChanged()};
 const send=(out,status,data)=>Object.assign(out,{status,data});
 return {users,DATA,code,token,dev,send,revoke};
}
test('who may edit an agent works with its files, but its saved keys stay with the admins',async t=>{
 const DATA=await mkdtemp(join(tmpdir(),'rights-'));t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:3}));
 await writeFile(join(DATA,'users.json'),JSON.stringify({users:['admin','editor','reader'].map(id=>({id,role:id==='admin'?'admin':'member'})),shares:{shared:{editor:'edit',reader:'chat'}}}));
 const users=createUsers(DATA,{});await users.load();const at=f=>join(homedir(),'workspaces','shared',f),may=(id,f,change)=>users.filePathOk(users.byId(id),at(f),change);
 for(const change of [false,true]){
  for(const f of ['notes/a.md','report.csv','.tools/x.py','env.md','secrets.md'])assert.deepEqual([may('admin',f,change),may('editor',f,change),may('reader',f,change)],[true,true,false],f);
  for(const f of ['.secrets','.secrets/SHOP_TOKEN','notes/../.secrets/SHOP_TOKEN','.env','.env.local','sub/.env','.Secrets/SHOP_TOKEN'])assert.deepEqual([may('admin',f,change),may('editor',f,change),may('reader',f,change)],[true,false,false],f)}
});
test('filled rights rows for progress, live subscriptions, now and the browser question',async t=>{
 const {users,send,revoke}=await fixture(t),reader=users.byId('reader');
 const rows=[{agent:'shared',by:'reader',u:'text',think:'notes'}];
 for(const id of ['owner','admin','reader','other']){
  const user=users.byId(id),can=users.mayRead(user,'shared','first');
  assert.deepEqual(await users.progress(user,'first',rows),can?[{u:'text',think:'notes'}]:[])}
 assert.deepEqual(await users.progress(users.byId('admin'),'private',[{...rows[0],by:'owner'}]),[]);
 const live=liveRecord('reader',1),LIVE=new Map([['shared|first',live]]);
 const chat=createChatExtras({users,LIVE,send}),now=async()=>{const res={},url=new URL('https://example.invalid/ui/chat/now');await chat({method:'GET'},res,url.pathname,url,reader);return res.data.chats};
 const source=await readFile(new URL('../app/server.mjs',import.meta.url),'utf8');
 const start=source.indexOf("if(p==='/ui/live'&&"),end=source.indexOf('if(await restartRoutes',start);
 assert.ok(start>0&&end>start);
 const listen=Function('users','u','LIVE','req','res','url','security','send',"const p='/ui/live';"+source.slice(start,end));
 const subscribe=()=>{const res=Object.assign(new EventEmitter(),{writeHead(){},write(){this.wrote=true},end(){this.ended=true}});
  listen(users,reader,LIVE,{method:'GET'},res,new URL('https://example.invalid/ui/live?agent=shared&session=first'),{},send);return res};
 const event=Buffer.from('data: {"type":"tool.started","tool_name":"choose_browser","args":{}}\n\n');
 live.chunks.push(event);
 const origin=chatSession(users,LIVE,'shared','first');assert.ok(ownCard(origin,'reader','first'));
 const tab=subscribe();assert.ok(tab.wrote);assert.equal((await now()).length,1);
 users.watchChat('shared|first',live,()=>{live.done=true});revoke();assert.ok(tab.ended);assert.ok(live.done);
 live.done=false;assert.deepEqual(subscribe().data,{});assert.deepEqual(await now(),[]);
 assert.deepEqual(await users.progress(reader,'first',rows),[]);assert.ok(!ownCard(origin,'reader','first'));
});
test('a late ask returns neither text nor files',async t=>{
 const {users,code,token,send,revoke}=await fixture(t);
 const handle=createCodeDeviceRoutes({users,code,send,codeAgents:{ticketAgents:()=>({agents:['shared']})},listAgents:async()=>['shared'],
  readBody:async()=>JSON.stringify({agent:'shared',task:'read'}),codeAsk:async()=>{revoke();return {text:'private',files:[{data:Buffer.from('file')}]}}});
 const res={};await handle({headers:{authorization:'Bearer '+token,'x-code-protocol':'7'},method:'POST'},res,'/ui/code/ask');
 assert.equal(res.status,403);assert.equal(res.data.files,undefined);assert.equal(res.data.text,undefined);
});
test('queued and already handed out browser and project work expire with the turn',async t=>{
 const {DATA,users,code,dev,send,revoke}=await fixture(t);
 createCodeDeviceRoutes({users,code});
 const active=()=>users.mayUse(users.byId('reader'),'shared');
 const poll=code.poll(dev),first=code.browse(['reader'],{},5000,dev.key,active),job=await poll;
 const later=code.browse(['reader'],{},5000,dev.key,active);
 const bridge=createCodeBridge({DATA,code,sign:()=> 'example',mayUse:active});
 const run=bridge.bind({bridge:'fixture',agent:'shared',user:'reader',dev:dev.key,mode:'ask',sid:'first',active});
 const args={run,path:'sample'},call=async()=>{const res={};bridge.event(run,'tool.started',{tool_name:'project_read',args});
  await bridge.handle({method:'POST',url:'/mcp/code/shared/example',socket:{remoteAddress:'127.0.0.1'}},res,{send,readBody:async()=>JSON.stringify({id:1,method:'tools/call',params:{name:'project_read',arguments:args}})});
  return res.data.result};
 const project=call();await new Promise(r=>setImmediate(r));revoke();
 assert.equal(code.done(dev,job.id,{text:'private'}),false);
 for(const answer of [await first,await later])assert.equal(answer.state,'failed');
 assert.ok((await project).isError);const next=code.poll(dev);code.left(dev);assert.equal(await next,null);
});

import {createAccessRequests} from '../app/access-requests.mjs';
test('requestable labels allow a request without disclosing account addresses or launch settings',async t=>{
 const {DATA}=await fixture(t);
 const access={list:async kind=>({items:[{id:kind==='google'?'example@fixture.invalid':'example',label:kind==='google'?'example@fixture.invalid':'example',owner:'elsewhere',users:[],detail:'hidden command'}]})};
 const ask=createAccessRequests({DATA,access,listAgents:async()=>['shared']});
 const rows=await ask.others('shared');assert.doesNotMatch(JSON.stringify(rows),/hidden|fixture|detail/);
 const item=rows.find(x=>x.kind==='google');assert.equal(item.label,'Google account');
 const saved=await ask.ask({kind:item.kind,id:item.id,to:'shared'});assert.equal(saved.id,'example@fixture.invalid');
 assert.equal(ask.alias(item.kind,saved.id),item.id);
});
