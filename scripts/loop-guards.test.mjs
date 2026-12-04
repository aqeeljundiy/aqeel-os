// Audit triage row 12 (4 Dec 2026): background rounds that can take longer than their interval (the Google login round, the
// box tick, the picture-limit watch, the model-trial check, the sign-in check) were started again while the last one still
// ran, so two copies read and wrote the same files at once. Each now goes through singleFlight (app/loop-guard.mjs): while a
// round runs, the next start is skipped.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {singleFlight} from '../app/loop-guard.mjs';
const src=f=>readFileSync(new URL('../app/'+f,import.meta.url),'utf8');

test('a round started while the last still runs is skipped, and an error does not stop the next',async()=>{
 let runs=0,open;const errs=[];const g=singleFlight(async()=>{runs++;await new Promise(r=>open=r);throw new Error('x')},e=>errs.push(e.message));
 const tick=()=>new Promise(r=>setImmediate(r));
 const a=g();g();await tick();g();assert.equal(runs,1);open();await a;assert.deepEqual(errs,['x']);const b=g();await tick();assert.equal(runs,2);open();await b});

test('every timer in these modules starts a guarded round',()=>{
 const want={
  'connected-accounts.mjs':[/import \{singleFlight\} from '\.\/loop-guard\.mjs'/,/const tick=singleFlight\(async\(\)=>\{await patchGapi\(\)/,/setTimeout\(tick,8000\)/,/setInterval\(tick,2\*60e3\)/],
  'box-ops.mjs':[/import \{singleFlight\} from '\.\/loop-guard\.mjs'/,/const once=singleFlight\(tick\)/,/setTimeout\(once,30000\)/,/setInterval\(once,60000\)/],
  'accounts.mjs':[/import \{singleFlight as oneAtATime\} from '\.\/loop-guard\.mjs'/,/const pics=oneAtATime\(picsWatch\);setInterval\(pics,/,/const trials=oneAtATime\(trialTick,/,/autoTick\(\)\.catch\(\(\)=>\{\}\);trials\(\)/,/const signins=oneAtATime\(signinTick\);setInterval\(signins,/]};
 for(const [f,res] of Object.entries(want)){const s=src(f);for(const re of res)assert.match(s,re,f);
  // no timer left that calls one of these rounds directly
  assert.doesNotMatch(s,/set(Interval|Timeout)\(\(\)=>(tick|picsWatch|signinTick|trialTick)\(\)/,f);assert.doesNotMatch(s,/trialTick\(\)\.catch/,f)}});
