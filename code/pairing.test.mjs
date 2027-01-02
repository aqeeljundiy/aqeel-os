import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createAqeelos} from './aqeelos.mjs';

test('same site, same agent names, new pairing never inherits cached or late notes',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'code-notes-')),base='https://fixture.invalid';
 t.after(()=>rm(root,{recursive:true,force:true}));
 await writeFile(path.join(root,'aqeelos.json'),JSON.stringify({aqeelos:{base}}));
 const aq=createAqeelos({root}),later=Promise.withResolvers(),started=Promise.withResolvers();
 t.mock.method(globalThis,'fetch',async(url,{headers})=>{
  const person=headers.authorization.at(-1);
  if(url.endsWith('whoami'))return Response.json({protocol:7,name:'same',liveDomain:'example.invalid'});
  if(url.includes('slow')){started.resolve();await later.promise}
  return Response.json({agents:[{id:'demo',name:'name-'+person,memory:'private-'+person}]})});
 await aq.pair(base,'fixtureA');
 assert.equal((await aq.agents())[0].name,'name-A');assert.equal((await aq.intros(['demo']))[0].memory,'private-A');
 const stale=aq.intros(['slow']);await started.promise;await aq.pair(base,'fixtureB');later.resolve();
 assert.equal((await aq.agents())[0].name,'name-B');assert.equal((await aq.intros(['demo']))[0].memory,'private-B');
 assert.deepEqual(await stale,[]);assert.equal((await aq.intros(['slow']))[0].memory,'private-B')});

test('the team picker gets people for the current account only',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'code-people-')),base='https://fixture.invalid';
 t.after(()=>rm(root,{recursive:true,force:true}));
 await writeFile(path.join(root,'aqeelos.json'),JSON.stringify({aqeelos:{base}}));
 const aq=createAqeelos({root});
 t.mock.method(globalThis,'fetch',async(url,{headers})=>Response.json(url.endsWith('whoami')?{protocol:7,name:'same',liveDomain:'example.invalid'}:{people:[headers.authorization.at(-1)]}));
 await aq.pair(base,'fixtureA');assert.deepEqual(await aq.people(),['A']);
 await aq.pair(base,'fixtureB');assert.deepEqual(await aq.people(),['B'])});

import {osCatalog} from './models.mjs';
test('the model picker distinguishes a missing reply from a reachable empty or denied list',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'code-list-')),base='https://fixture.invalid';
 t.after(()=>rm(root,{recursive:true,force:true}));
 await writeFile(path.join(root,'aqeelos.json'),JSON.stringify({aqeelos:{base}}));
 const aq=createAqeelos({root});
 t.mock.method(globalThis,'fetch',async url=>{
  if(url.endsWith('whoami'))return Response.json({protocol:7,name:'example',liveDomain:'example.invalid'});
  if(url.endsWith('empty'))return Response.json({engine:true,engineModels:[]});
  if(url.endsWith('denied'))return Response.json({error:'unavailable'},{status:403});
  throw TypeError('Offline')});
 await aq.pair(base,'fixture');
 for(const agent of ['offline','empty','denied']){
  const view=osCatalog(await aq.agentModel(agent));
  assert.deepEqual(view.ready,[]);assert.equal(view.catalogOffline,agent==='offline');
  if(agent==='denied')assert.equal(view.restricted,true)}
});

test('a fresh catalogue reply for a replaced pairing says reconnect, never retry offline',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'code-catalog-')),base='https://fixture.invalid';
 t.after(()=>rm(root,{recursive:true,force:true}));
 await writeFile(path.join(root,'aqeelos.json'),JSON.stringify({aqeelos:{base}}));
 const aq=createAqeelos({root});
 t.mock.method(globalThis,'fetch',async url=>{
  if(url.endsWith('whoami'))return Response.json({protocol:7,name:'example',liveDomain:'example.invalid'});
  await aq.pair(base,'fixtureB');
  return Response.json({engine:true,engineModels:[]})});
 await aq.pair(base,'fixtureA');
 await assert.rejects(aq.agentModel('demo','',{fresh:true}),/Reconnect the same account/)});

test('a newer helper holds a shared link to an older server and accepts a solo install',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'helper-')),base='https://fixture.invalid';
 t.after(()=>rm(root,{recursive:true,force:true}));
 await writeFile(path.join(root,'aqeelos.json'),JSON.stringify({aqeelos:{base,version:"next"}}));
 const aq=createAqeelos({root}),people=[{id:'owner'},{id:'second'}];
 t.mock.method(globalThis,'fetch',async(url,{headers})=>{
  assert.equal(headers['x-code-protocol'],'7');return Response.json(url.endsWith('whoami')?{user:'owner'}:url.endsWith('version')?{version:'previous'}:{people})});
 await assert.rejects(aq.pair(base,'test'),{status:426,code:'update_server'});
 people.pop();assert.equal((await aq.pair(base,'test')).paired,true);
 people.push({id:'joined'});await assert.rejects(aq.work('sync',{}),{code:'update_server'});
 await assert.rejects(aq.engine('approval',{}),{code:'update_server'});
 const disabled=process.env.CBA_NO_UPDATE;
 try{delete process.env.CBA_NO_UPDATE;await assert.rejects(aq.checkUpdate(),{code:'update_server'})}
 finally{if(disabled!==undefined)process.env.CBA_NO_UPDATE=disabled}
 await writeFile(path.join(root,'data','aqeelos.json'),JSON.stringify({base,token:'test',userId:'owner',protocol:7}));
 await assert.rejects(createAqeelos({root}).work('sync',{}),{code:'update_server'});
});
