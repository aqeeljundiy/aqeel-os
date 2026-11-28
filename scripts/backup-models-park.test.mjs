// Fallback models: a provider the engine does not know, or knows signed out, is not asked again (29 Nov 2026: one install kept an
// "outage" of antigravity-subscription open from 11 Nov with nobody moved and probed it ~290 times a day, 4,784 "tried Gemini (no
// answer)" lines, although the engine logged "Unknown provider" and Health asked for a sign-in). Run: node --test scripts/backup-models-park.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {parkWhy,createBackupModels,RULES} from '../app/backup-models.mjs';

const G='antigravity-subscription',min=60e3;
const offer=(...ps)=>({providers:ps.map(([slug,authenticated])=>({slug,authenticated,models:authenticated?['m-1']:[]}))});

test('parkWhy: unknown to the engine, signed out, usable, or nothing known',()=>{
 assert.equal(parkWhy(offer(['openai-codex',true]),G),'unknown');
 assert.equal(parkWhy(offer([G,false]),G),'signin');
 assert.equal(parkWhy(offer([G,true]),G),null);
 assert.equal(parkWhy(null,G),null,'the gateway did not answer: nothing is known, probing goes on');
 assert.equal(parkWhy({},G),null)});

async function setup(p,opts){const DATA=await mkdtemp(path.join(tmpdir(),'bm-park-'));
 await writeFile(path.join(DATA,'backup-models.json'),JSON.stringify({offsets:{},p:{[G]:p},wrote:{},lists:{},told:{},history:[]}));
 const st={opts,probes:0,told:[]};
 const acc={load:async()=>({}),all:()=>[],details:async()=>null,options:async()=>{if(st.opts==='down')throw Error('options 502');return st.opts},entryOf:async()=>null,
  agentRoute:async()=>({provider:'openai-codex',model:'m-1'}),useEntry:async()=>{throw Error('nobody should move')},keyStatus:()=>({})};
 const bm=createBackupModels({DATA,HERMES_HOME:path.join(DATA,'home'),live:false,agents:async()=>['default'],acc,readConfig:async()=>({}),setKey:async()=>({ok:true}),
  probe:async()=>{st.probes++;return false},tell:async(...a)=>{st.told.push(a)}});
 return {bm,st,DATA}}
const outage=(t0,extra={})=>({ev:[],on:true,ends:[],since:t0-18*864e5,moved:{},lastProbe:t0-6*min,why:'8 dropped connections in 10 minutes',model:'gemini-4-argon-high',brand:'Gemini',pinned:[],probes:[],jobs:{},...extra});

test('an outage with nobody moved on a provider the engine does not know: it ends, quietly, and the provider is not asked again until the engine offers it',async()=>{
 const t0=Date.now(),{bm,st,DATA}=await setup(outage(t0),offer(['openai-codex',true]));
 try{await bm.tick(t0);let db=await bm._db();
  assert.equal(st.probes,0,'no one-word question to a provider the engine cannot use');assert.equal(db.p[G].on,false,'the outage ended');
  assert.equal(db.p[G].parked.why,'unknown');assert.equal(st.told.length,0,'nobody moved: no message');
  for(let i=1;i<=12;i++)await bm.tick(t0+i*RULES.probeEvery);   // an hour of ticks
  db=await bm._db();assert.equal(st.probes,0);assert.equal(db.p[G].on,false);assert.ok(db.p[G].parked);
  // the engine offers it signed in again: watched as before (and probed only if it starts failing again)
  st.opts=offer([G,true]);await bm.tick(t0+20*RULES.probeEvery);db=await bm._db();assert.equal(db.p[G].parked,undefined,'resumes once the engine offers it signed in')}
 finally{await rm(DATA,{recursive:true,force:true})}});

test('needs a sign-in: parked the same way; still signed out keeps it parked',async()=>{
 const t0=Date.now(),{bm,st,DATA}=await setup(outage(t0),offer([G,false]));
 try{await bm.tick(t0);for(let i=1;i<=3;i++)await bm.tick(t0+i*RULES.probeEvery);const db=await bm._db();
  assert.equal(st.probes,0);assert.equal(db.p[G].on,false);assert.equal(db.p[G].parked.why,'signin')}
 finally{await rm(DATA,{recursive:true,force:true})}});

test('someone was moved, or the engine did not answer, or the provider is usable: probing goes on as before',async()=>{
 const t0=Date.now();
 for(const [name,p,opts] of [['moved',outage(t0,{moved:{sesa:{from:'p:'+G,to:'p:openai-codex',at:t0-min}}}),offer(['openai-codex',true])],
  ['schedule moved',outage(t0,{jobs:{'sesa|j1':{agent:'sesa',id:'j1',from:{provider:G},to:{provider:'openai-codex'}}}}),offer(['openai-codex',true])],
  ['gateway down',outage(t0),'down'],['usable',outage(t0),offer([G,true])]]){
  const {bm,st,DATA}=await setup(p,opts);
  try{await bm.tick(t0);const db=await bm._db();assert.equal(st.probes,1,name+': asked as before');assert.equal(db.p[G].on,true,name);assert.equal(db.p[G].parked,undefined,name)}
  finally{await rm(DATA,{recursive:true,force:true})}}});
