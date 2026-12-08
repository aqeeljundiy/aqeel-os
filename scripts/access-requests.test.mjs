// Tests for asking for access (app/access-requests.mjs). Run: node --test scripts/access-requests.test.mjs
// Temp folder and made-up agents only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createAccessRequests} from '../app/access-requests.mjs';

async function setup(){const DATA=await mkdtemp(path.join(tmpdir(),'ar-'));const granted=[];
 const access={list:async kind=>({items:kind==='google'?[{id:'me@example.com',label:'me@example.com',owner:'main',ownerName:'Main',users:[{id:'main'}]}]:[]}),grant:async(k,id,to)=>granted.push([k,id,to])};
 const ar=createAccessRequests({DATA,access,names:a=>a,listAgents:async()=>['main','sdr']});return {ar,granted}}

// 1 Dec 2026 (P&P): Bottlenecks hides an item by its id after "Not now" or "Done"; a request asked again kept its id and
// never showed again, though the agent said it would
test('asked again: a new id, so a hidden Bottlenecks item shows again',async()=>{const {ar}=await setup();
 const a=await ar.ask({kind:'google',id:'me@example.com',to:'sdr'});const first=a.rid;
 const b=await ar.ask({kind:'google',id:'me@example.com',to:'sdr',why:'write the leads sheet'});
 assert.notEqual(b.rid,first);assert.equal(b.count,2);
 const open=await ar.open();assert.equal(open.length,1);assert.equal(open[0].id,'access|'+b.rid)});

test('the old id still decides it (a dialog opened before the new ask)',async()=>{const {ar,granted}=await setup();
 const {rid:old}=await ar.ask({kind:'google',id:'me@example.com',to:'sdr'});await ar.ask({kind:'google',id:'me@example.com',to:'sdr'});
 const r=await ar.decide(old,true,'admin');assert.equal(r.ok,true);assert.deepEqual(granted,[['google','me@example.com','sdr']]);
 assert.equal((await ar.open()).length,0);await assert.rejects(ar.decide(old,true,'admin'),/already answered/)});
