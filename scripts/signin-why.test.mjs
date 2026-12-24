// 24 Dec 2026: Health said Slack needed a new sign-in while every token worked; the engine's test had only run out of time (app/signin-why.mjs)
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {signinWhy} from '../app/signin-why.mjs';
const dir=await mkdtemp(path.join(tmpdir(),'sw-')),file=path.join(dir,'slack.json');await writeFile(file,JSON.stringify({access_token:'tok-1'}));
const LATE={ok:false,error:"Connecting to MCP server 'slack' timed out after 30s (bounded by connect_timeout; an OAuth login also by oauth.timeout)"},url='https://mcp.example.test/mcp';
const says=(status,seen=[])=>async(u,o)=>{seen.push([u,o.headers.authorization]);return {status,ok:status<300}};
test('a test that ran out of time is no expired sign-in: the app itself is asked',async()=>{const seen=[];
 assert.equal(await signinWhy(LATE,{url,file,ask:says(200,seen)}),'');assert.deepEqual(seen,[[url,'Bearer tok-1']]);
 assert.equal(await signinWhy(LATE,{url,file,ask:says(401)}),'the sign-in ran out')});
test('no clear answer from the app keeps what was known',async()=>{
 for(const ask of [says(503),async()=>{throw Error('no route')}]){assert.equal(await signinWhy(LATE,{url,file,ask}),'');assert.equal(await signinWhy(LATE,{url,file,ask,known:'the sign-in ran out'}),'the sign-in ran out')}
 assert.equal(await signinWhy(LATE,{url,file:path.join(dir,'none.json'),ask:async()=>assert.fail('never asked without a token')}),'');
 assert.equal(await signinWhy(LATE,{url:'http://plain.test',file,ask:async()=>assert.fail('a token never goes out unencrypted')}),'')});
test('a real refusal still counts, and a good test clears it',async()=>{const ask=async()=>assert.fail('not asked');
 for(const error of ['HTTP 401 Unauthorized','invalid_grant','OAuth login required'])assert.equal(await signinWhy({ok:false,error},{url,file,ask}),'the sign-in ran out');
 assert.equal(await signinWhy({ok:true},{url,file,ask,known:'the sign-in ran out'}),'');assert.equal(await signinWhy({ok:false,error:'tool list is empty'},{url,file,ask}),'')});
