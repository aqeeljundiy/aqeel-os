// One agent's model options are read from the gateway once per OPTIONS_TTL and once at a time (app/accounts.mjs, 9 Dec 2026, Elkiya
// audit: 19,993 reads in 48 h, 0.2-2.9 s each inside the one gateway process that serves every agent). Run: node --test scripts/accounts-options-cache.test.mjs
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';import http from 'node:http';

const hits=[];let fail=false;
const srv=http.createServer((req,res)=>{hits.push(req.url);setTimeout(()=>{if(fail){res.writeHead(500);res.end();return}res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({providers:[{slug:'x',authenticated:true,models:['m1']}]}))},30)});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const HOME=await mkdtemp(path.join(tmpdir(),'acco-'));
process.env.HOME=HOME;process.env.USERPROFILE=HOME;process.env.HERMES_HOME=path.join(HOME,'.hermes');process.env.CLAUDE_BIN=path.join(HOME,'no-claude');process.env.HERMES_API='http://127.0.0.1:'+srv.address().port;
await mkdir(process.env.HERMES_HOME,{recursive:true});const DATA=path.join(HOME,'data');await mkdir(DATA,{recursive:true});
const {createAccounts,accountHooks,OPTIONS_TTL,QUICK_TTL}=await import('../app/accounts.mjs');createAccounts(DATA);
test.after(()=>srv.close());

test('one read per agent at a time, reused by every caller, a copy each time',async()=>{
 const [a,b,c]=await Promise.all([accountHooks.options('ops'),accountHooks.options('ops'),accountHooks.options('ops')]);
 assert.equal(hits.filter(u=>u==='/p/ops/api/model/options').length,1,'three callers at once: one read');
 a.providers[0].slug='changed';assert.equal(b.providers[0].slug,'x','a caller changing its answer does not change the others');
 await accountHooks.options('ops');assert.equal(hits.length,1,'within '+OPTIONS_TTL/60e3+' min: no new read');
 await accountHooks.options('default');assert.deepEqual(hits.at(-1),'/api/model/options','another agent is read on its own');
 assert.equal(OPTIONS_TTL,4*60e3)});

test('a failed read keeps the last good answer for the next try and does not cache the failure',async()=>{
 fail=true;const n=hits.length;await assert.rejects(accountHooks.options('sesa'));await assert.rejects(accountHooks.options('sesa'));
 assert.equal(hits.length,n+2,'a failure is not reused');fail=false;assert.equal((await accountHooks.options('sesa')).providers[0].slug,'x')});
// 28 Dec 2026: every Code message waited 1 to 3 s for a new list before it started
test('somebody waiting gets the kept list at once; an old one is read again behind it',async t=>{
 await accountHooks.options('quick');let n=hits.length;t.mock.timers.enable({apis:['Date'],now:Date.now()+OPTIONS_TTL+1000});
 const v=await accountHooks.options('quick',{quick:true});assert.equal(v.providers[0].slug,'x');assert.equal(hits.length,n,'not waited for');
 for(let i=0;i<50&&hits.length===n;i++)await new Promise(r=>setTimeout(r,10));assert.equal(hits.length,n+1,'read behind it');await accountHooks.options('quick');assert.equal(hits.length,n+1,'and kept for the next one');
 t.mock.timers.setTime(Date.now()+QUICK_TTL+1000);n=hits.length;await accountHooks.options('quick',{quick:true});assert.equal(hits.length,n+1,'over an hour old: read first')});
