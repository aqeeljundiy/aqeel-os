import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createFlowApps} from '../app/flows-apps.mjs';
import {clock} from './fixtures/flows/fakes.mjs';
import {LEADS,DOWN} from './fixtures/flows/flows.mjs';
import {STATES} from './fixtures/flows/api.mjs';

const user=(id,props={})=>({id,level:'full',signed:true,...props});
const row=(id,users=[user('shop')],status='connected')=>({id,kind:'mcp',users,status});
const by=(l,id)=>l.find(x=>x.app===id);
const names={app:a=>a.toUpperCase()};
const states=list=>Object.fromEntries(list.map(x=>[x.app,x.state]));
test('only app and channel names, not credentials, owners or account identities, reach the caller',async()=>{
 const calls=[],rows=[row('notes'),row('orders',[user('other')]),row('old',[user('shop',{off:true})]),row('paused',undefined,'paused'),
  row('disabled',[user('shop',{level:'off'})]),row('expired',[user('shop',{signed:false})]),row('revoked',undefined,'signin'),
  row('shared',[user('shop'),user('other',{signed:false})],'signin'),{...row('person@example.com'),kind:'google',name:'private'},
  {kind:'key',id:'private'},{kind:'skill',id:'private'},{kind:'plugin',id:'private'},row('aqeelos-notify')];
 const channels=[{agent:'other',id:'private',state:'connected'},{agent:'shop',id:'telegram',state:'connected',account:'private',note:'private'},
  {id:'whatsapp',paused:true,state:'connected'},{platform:'signal',state:'connected',enabled:false},{id:'email',needs_link:true},
  {id:'matrix',configured:false,enabled:false},{id:'webhook',state:'connected'},{id:'api_server',state:'connected'}];
 const A=createFlowApps({rows:async()=>({rows}),channels:async()=>({channels}),catalog:()=>({catalog:[{name:'books',entry:{token:'private'}},{name:'old'},{name:'orders'}]}),
  tools:(a,id)=>{calls.push([a,id]);return ['search','search',{name:'get_record',description:'private'},null,'bad name']},names});
 const l=await A.list('shop');
 assert.deepEqual(states(l),{notes:'connected',orders:'access',old:'off',paused:'off',disabled:'off',expired:'signin',revoked:'signin',shared:'connected',
  google:'connected',books:'connect',telegram:'connected',whatsapp:'off',signal:'off',email:'signin',matrix:'connect',web:'connected'});
 assert.deepEqual(calls,[['shop','notes'],['shop','shared']]);
 assert.deepEqual(by(l,'notes').tools,['search','get_record']);assert.equal(by(l,'telegram').channel,true);
 for(const x of l)if(x.state!=='connected')assert.deepEqual(x.tools,[]);
 assert.ok(by(l,'google').tools.includes('google_sheets'));assert.deepEqual(by(l,'web').tools,['get','post']);
 assert.doesNotMatch(JSON.stringify(l),/private|@example|other|aqeelos-notify/);
 assert.equal((await A.needs({...DOWN,agent:'shop'})).find(x=>x.app==='web').state,'connected')});

test('tool names come from the caller’s cache only, with the same excludes, includes and sharing levels',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'flows-tools-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3}));
 await mkdir(path.join(dir,'cache'));
 const tools=['search','get_page','list_users','create_page'].map(name=>({name,inputSchema:{secret:'private'}}));
 const file=path.join(dir,'cache','mcp_schema_cache.json');
 await writeFile(file,JSON.stringify({notion:{tools},custom:{tools},disabled:{tools},local:{tools},other:{tools},gone:{tools}}));
 const now=clock(),homes=[],configs=[];
 const A=createFlowApps({now,names,homeOf:a=>{homes.push(a);return dir},readConfig:async a=>{configs.push(a);return {mcp_servers:{
  notion:{tools:{exclude:['list_users']}},custom:{tools:{include:['list_users','get_page'],exclude:['get_page']}},disabled:{enabled:false},
  local:{url:'http://127.0.0.1/'},newapp:{}}}},
  rows:()=>[row('notion',[user('shop',{level:'read'})]),...['custom','disabled','local','newapp','gone'].map(id=>row(id)),row('other',[user('other')])]});
 const l=await A.list('shop');assert.deepEqual(homes,['shop']);assert.deepEqual(configs,['shop']);
 assert.deepEqual(by(l,'notion').tools,['search','get_page']);assert.deepEqual(by(l,'custom').tools,['list_users']);
 for(const k of ['disabled','local','newapp','other','gone'])assert.deepEqual(by(l,k).tools,[],k);
 assert.equal(by(l,'disabled').state,'off');assert.doesNotMatch(JSON.stringify(l),/private/);
 await writeFile(file,'{');now.add(30000);const after=await A.list('shop');
 assert.deepEqual(by(after,'notion').tools,[]);assert.equal(by(after,'custom').state,'connected');
 assert.deepEqual(await A.list('../other'),[]);assert.deepEqual(homes,['shop','shop'])});

test('concurrent reads share 30 seconds of work per agent and return independent lists',async()=>{
 const now=clock(),calls=[],toolCalls=[],ch=[];
 let state='connected';
 const A=createFlowApps({now,names,rows:async()=>{calls.push(now());return [row('notes',[user('shop'),user('other')],state)]},
  tools:async(a,app)=>{toolCalls.push([a,app]);return [a+'_search']},channels:async a=>{ch.push(a);return [{platform:a,state:'connected'}]}});
 const [one,two]=await Promise.all([A.list('shop'),A.list('shop')]);
 by(one,'notes').tools.push('bad');by(one,'shop').state='none';
 assert.deepEqual(by(two,'notes').tools,['shop_search']);assert.equal(by(two,'shop').state,'connected');
 const other=await A.list('other');assert.deepEqual(by(other,'notes').tools,['other_search']);assert.ok(!by(other,'shop'));
 state='off';now.add(29999);assert.deepEqual(await A.list('shop'),two);assert.equal(calls.length,2);
 now.add(1);const fresh=await A.list('shop');assert.equal(by(fresh,'notes').state,'off');assert.deepEqual(by(fresh,'notes').tools,[]);
 assert.equal(calls.length,3);assert.deepEqual(ch,['shop','other','shop']);assert.deepEqual(toolCalls,[['shop','notes'],['other','notes']])});

test('each source may fail alone, including one schema read and one webhook check',async()=>{
 const broken=()=>{throw Error('private')};
 const sources={names,channels:async()=>[{platform:'whatsapp',state:'connected'}],rows:()=>[row('notion',[user('donna')]),row('slack',[user('donna')])],
  tools:async(a,id)=>id==='slack'?broken():['find'],catalog:async()=>[{name:'books'}],called:broken};
 for(const part of ['rows','channels','catalog','tools','called']){
  const A=createFlowApps({...sources,[part]:broken});
  const l=await A.list('donna'),needs=await A.needs(LEADS);assert.equal(needs.length,6);
  if(part!=='rows'){assert.equal(by(l,'slack').state,'connected');assert.deepEqual(by(l,'slack').tools,[]);assert.deepEqual(by(l,'notion').tools,part==='tools'?[]:['find'])}
  if(part!=='channels')assert.equal(by(needs,'whatsapp').state,'connected');
  if(part!=='catalog')assert.equal(by(l,'books').state,'connect');
  assert.equal(by(needs,'typeform').state,'waiting');assert.doesNotMatch(JSON.stringify([l,needs]),/private/)}});

test('all seven states match the screen contract exactly and only this webhook counts',async()=>{
 const seen=[],hits=new Set(),A=createFlowApps({names,called:async(f,id)=>{seen.push([f,id]);return hits.has(f+'/'+id)},
  channels:()=>[{platform:'whatsapp',state:'connected'},{platform:'telegram',state:'off'}],catalog:()=>[{name:'google'}],
  rows:()=>[row('notion',[user('donna',{signed:false})]),row('slack',[user('other')])]});
 const f=structuredClone(LEADS);f.starts.push({id:'s4',on:'webhook',app:'Typeform'},{id:'s5',on:'event',platform:'unlisted'});
 const needs=await A.needs(f);
 assert.deepEqual(states(needs),{typeform:'waiting',whatsapp:'connected',telegram:'off',google:'connect',notion:'signin',slack:'access',unlisted:'none'});
 for(const x of needs){const [label,tone,button]=STATES[x.state];assert.deepEqual(x,{app:x.app,name:x.app.toUpperCase(),label,state:x.state,tone,button:button?{label:button,act:x.state}:null})}
 assert.deepEqual(seen,[[f.id,'s1'],[f.id,'s4']]);hits.add(f.id+'/s1');assert.equal(by(await A.needs(f),'typeform').state,'waiting');
 hits.add(f.id+'/s4');assert.equal(by(await A.needs(f),'typeform').state,'connected');
 assert.equal(by(await A.needs({...f,id:'fl_other'}),'typeform').state,'waiting');
 f.starts.push({on:'webhook',id:'s6',app:'slack'});hits.add(f.id+'/s6');assert.equal(by(await A.needs(f),'slack').state,'access')});

test('a channel and a tool server with the same name do not lend one another access',async()=>{
 const A=createFlowApps({rows:()=>[row('slack',[user('other')])],channels:()=>[{platform:'slack',state:'connected'}]});
 const l=await A.list('shop');assert.equal(l.find(x=>x.channel&&x.app==='slack').state,'connected');assert.equal(l.find(x=>!x.channel&&x.app==='slack').state,'access');
 const f={agent:'shop',starts:[{id:'s1',on:'event',platform:'slack'}],steps:[{id:'a1',do:'send',app:'slack',text:'hi',to:'me'}]};
 assert.equal(by(await A.needs(f),'slack').state,'connected');
 f.steps.push({id:'a2',do:'look',reads:[{app:'slack',tool:'search'}]});assert.equal(by(await A.needs(f),'slack').state,'access')});
