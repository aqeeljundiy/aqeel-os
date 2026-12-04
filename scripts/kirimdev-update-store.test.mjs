// Audit triage row 14 (4 Dec 2026): kirimdev.json and the webhook secrets were read, changed and written back as separate steps
// (setMode, setPause, saving a line, delivery, disconnect, secrets), so two changes at once could undo each other: an admin's mode
// change lost to a quiet-time save made at the same moment. Each change is now one step in the file's queue (store.mjs updateStore).
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {createKirimdev} from '../app/kirimdev.mjs';
import {flushStores} from '../app/store.mjs';

const rig=async(fn,{apiKey=async()=>'k'}={})=>{const DATA=await mkdtemp(path.join(tmpdir(),'aq-kd-upd-'));
 try{await writeFile(path.join(DATA,'kirimdev.json'),JSON.stringify({lines:{'cove-support':{phoneNumberId:'111111',mode:'test',persona:'Cove'},'other':{phoneNumberId:'222222',mode:'test'}}}));
  const accounts={data:['111111','222222','333333'].map(id=>({phone_number_id:id,phone_number:'62'+id,status:'connected'}))};
  const fetchImpl=async u=>({ok:true,status:200,text:async()=>JSON.stringify(/\/accounts$/.test(u)?accounts:{data:[]}),json:async()=>(/\/accounts$/.test(u)?accounts:{data:[]})});
  const k=createKirimdev({DATA,WORK:DATA,apiKey,setTimer:()=>0,clearTimer:()=>{},wait:async()=>{},log:()=>{},fetchImpl});
  await fn(k,async()=>{await flushStores();return JSON.parse(await readFile(path.join(DATA,'kirimdev.json'),'utf8'))})}
 finally{await flushStores();await rm(DATA,{recursive:true,force:true,maxRetries:5}).catch(()=>{})}};   // a new line's first check may still be writing

test('a mode change, a quiet time and a line save made at the same moment all stay',()=>rig(async(k,conf)=>{
 for(let i=0;i<5;i++){const mode=['draft','live','test','draft','live'][i];
  await Promise.all([k.setMode('cove-support',mode,'Ari'),k.setPause('cove-support',30+i),k.saveLine('cove-support',{phoneNumberId:'111111',quietSec:40+i,maxWaitSec:120}),k.setPause('other',60+i)]);
  const c=await conf(),l=c.lines['cove-support'];
  assert.equal(l.mode,mode,'round '+i+': the mode');assert.equal(l.pauseMin,30+i,'round '+i+': the quiet time');assert.equal(l.quietSec,40+i,'round '+i+': the line save');
  assert.equal(c.lines.other.pauseMin,60+i,'round '+i+': the other line')}}));

test('a new line saved while Kirimdev is asked does not put back a change made meanwhile',async()=>{
 let open,asked;const gate=new Promise(r=>open=r),waiting=new Promise(r=>asked=r);let held=true;
 await rig(async(k,conf)=>{
  // the new line reads kirimdev.json, then asks Kirimdev for its numbers (held here); meanwhile an admin sets a quiet time
  const save=k.saveLine('third',{phoneNumberId:'333333',persona:'Tia'});await waiting;
  await k.setPause('cove-support',45);await k.setMode('other','draft','Ari');held=false;open();await save;
  const c=await conf();assert.equal(c.lines.third.phoneNumberId,'333333');assert.equal(c.lines.third.mode,'test');
  assert.equal(c.lines['cove-support'].pauseMin,45,'the quiet time set meanwhile stays');assert.equal(c.lines.other.mode,'draft','the mode set meanwhile stays');
  await assert.rejects(k.saveLine('fourth',{phoneNumberId:'222222'}),/already answered by other/)},
 {apiKey:async()=>{if(held){asked();await gate}return 'k'}})});

test('no read-then-write of kirimdev.json or the secrets is left',async()=>{
 const s=await readFile(new URL('../app/kirimdev.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(s,/put\((CONF|SEC),/);assert.match(s,/const change=\(f,fallback,fn,mode=0o600\)=>updateStore\(f,fallback,fn,\{mode\}\)/)});
