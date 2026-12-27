// The main agent's browser (scripts/agent-chrome.sh): which Chrome runs, on which port, and that a profile is never opened by
// the wrong one. A made-up Chrome prints what it was started with.
import test from 'node:test';import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
const S=fileURLToPath(new URL('./agent-chrome.sh',import.meta.url)).replace(/\\/g,'/');
function rig(fn){const h=mkdtempSync(path.join(tmpdir(),'aq-main-chrome-')).replace(/\\/g,'/');
 const p=h+'/.hermes/bot-desktop/browser-profile',tools=h+'/.hermes/tools/chromium-1/chrome-linux64';mkdirSync(p,{recursive:true});mkdirSync(tools,{recursive:true});
 for(const [f,n] of [[tools+'/chrome','old'],[h+'/regular','regular']])writeFileSync(f,`#!/bin/sh\necho ${n} "$@"\n`,{mode:0o755});
 const run=(args,env={})=>{const r=spawnSync('bash',[S,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe'],env:{...process.env,AQEELOS_HOME:h,AQ_REGULAR:h+'/regular',...env}});return {code:r.status,out:r.stdout.trim(),err:r.stderr.trim()}};
 try{fn({h,p,run,mine:'--user-data-dir='+p})}finally{rmSync(h,{recursive:true,force:true})}}
const list=(h,t)=>writeFileSync(h+'/.aqeelos-agent-chrome',t);

test('not on the list: the engine\'s own Chrome, on the fixed port on the agent\'s profile, untouched on any other',()=>rig(({run,mine})=>{
 assert.equal(run([mine,'--remote-debugging-port=0','x y']).out,'old --remote-debugging-address=127.0.0.1 --remote-debugging-port=9599 '+mine+' x y');
 assert.equal(run(['--user-data-dir=/tmp/other','--remote-debugging-port=0']).out,'old --user-data-dir=/tmp/other --remote-debugging-port=0')}));

test('on the list: regular Chrome, only on a profile that was copied first',()=>rig(({h,p,run,mine})=>{
 list(h,'sesa\ndefault\n');const no=run([mine]);assert.equal(no.code,1);assert.match(no.err,/before-regular first/);
 writeFileSync(p+'/.aq-regular','');assert.match(run([mine]).out,/^regular .*--remote-debugging-port=9599/);
 assert.match(run([mine],{AQ_REGULAR:h+'/none'}).err,/not installed yet/)}));

test('taken off the list: the older Chrome never opens the profile regular Chrome used',()=>rig(({h,p,run,mine})=>{
 list(h,'sesa\n');writeFileSync(p+'/.aq-regular','');const r=run([mine]);assert.equal(r.code,1);assert.match(r.err,/put .* back first/)}));
