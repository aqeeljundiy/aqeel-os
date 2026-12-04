// Audit triage row 5 (4 Dec 2026): connect_mcp_tool with key_name sends a saved secret as the Bearer key to an MCP address the agent
// names. It asked for the "use" level, which a viewer has, so a secret shared to be typed without being seen could be sent to any
// public address. Sending it along now needs "attach": its owner or a manager.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {createSharing,createSecretAccess,NEEDS} from '../app/sharing.mjs';

async function rig(){const DATA=await mkdtemp(path.join(tmpdir(),'share-att-')),W=await mkdtemp(path.join(tmpdir(),'work-att-'));
 const secretDir=b=>path.join(W,b,'.secrets');for(const a of ['alpha','beta'])await mkdir(secretDir(a),{recursive:true});
 await writeFile(path.join(secretDir('beta'),'BETA_TOKEN'),'s3cret');const s=createSharing({DATA,env:{}});await s.setEnabled(true,'test');
 const sa=createSecretAccess({sharing:s,secretDir,exists:async f=>!!(await readFile(f).catch(()=>null))});await sa.saved('beta','BETA_TOKEN');return {s,sa}}

test('a viewer or editor may use a shared secret, not send it to a new address; a manager and the owner may',async()=>{const {s,sa}=await rig();
 assert.equal(NEEDS.attach,'manager');
 assert.equal((await sa.resolve('beta','BETA_TOKEN','attach')).ok,true,'its owner');
 for(const lvl of ['viewer','editor']){await s.share('secret','beta/BETA_TOKEN','beta','alpha',lvl);
  assert.equal((await sa.resolve('alpha','BETA_TOKEN','use')).ok,true,lvl+' uses');
  const no=await sa.resolve('alpha','BETA_TOKEN','attach');assert.equal(no.ok,false,lvl+' attaches');assert.match(no.why,new RegExp(lvl+'; this needs manager'))}
 await s.share('secret','beta/BETA_TOKEN','beta','alpha','manager');assert.equal((await sa.resolve('alpha','BETA_TOKEN','attach')).ok,true,'manager')});

test('connect_mcp_tool asks for attach, not use',async()=>{const src=await readFile(new URL('../app/server.mjs',import.meta.url),'utf8');
 const fn=src.slice(src.indexOf('async function addMcpByUrl('),src.indexOf('async function addMcpByUrl(')+2500);
 assert.match(fn,/secretAccess\.resolve\(ag,kn,'attach'\)/);assert.doesNotMatch(fn,/secretAccess\.resolve\(ag,kn,'use'\)/)});
