// Audit triage spot checks (5 Dec 2026): about 40 places wrote JSON with a bare writeFile, some straight over the file (a crash or a
// second write mid-way leaves it cut off) and some through a temp name shared by every write of the process. They go through
// app/store.mjs now: atomicWrite (own temp name, fsync, rename) for files nothing reads back as state, writeStore with readStore for
// state, so one unreadable read no longer writes an empty list over the real one (the agents' trust list, the channel notes).
import test from 'node:test';import assert from 'node:assert/strict';
import {readdirSync,readFileSync,writeFileSync,mkdtempSync,rmSync,mkdirSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {createAgentDefaults} from '../app/agent-defaults.mjs';
import {_reset} from '../app/store.mjs';
import {startApp} from './lib/app-rig.mjs';
const APP=new URL('../app/',import.meta.url);

// the JSON writes left as they are, each for a reason
const LEFT={
 'fixer-actions.mjs':'its own random temp name and the file\'s mode, already atomic',
 'google-shares.mjs':'opens the temp file to the group (0660) in shared work folders before the rename',
 'google-tools.mjs':'chmods the temp file to the old mode (beyond the umask) before the rename',
 'relay-keys.mjs':'synchronous, during start-up',
 'resume.mjs':'synchronous, from an exit handler',
 'relay.mjs':'writes a Python script, not JSON state'};

test('no app module writes JSON with a bare writeFile, apart from the ones named here',()=>{
 const bare=[];for(const f of readdirSync(APP).filter(x=>x.endsWith('.mjs'))){const s=readFileSync(new URL(f,APP),'utf8');
  for(const m of s.matchAll(/\bwriteFile(Sync)?\((?=[^;\n]{0,160}?JSON\.stringify)/g))if(!LEFT[f])bare.push(f+':'+s.slice(0,m.index).split('\n').length)}
 assert.deepEqual(bare,[])});

test('an unreadable trust list is left alone, not replaced with an empty one',async()=>{
 const DATA=mkdtempSync(path.join(tmpdir(),'aq-trust-'));_reset();
 try{const F=path.join(DATA,'agent-trust.json');writeFileSync(F,'{"trusted":["shop-a'); // cut off mid-write
  const d=createAgentDefaults({DATA,giveSkills:async()=>0,log:()=>{}});
  assert.deepEqual([...await d.trusted()],['default'],'works with what it can be sure of');
  assert.equal(readFileSync(F,'utf8'),'{"trusted":["shop-a','the file is as it was');
  writeFileSync(F,JSON.stringify({trusted:['shop-a']}));assert.deepEqual([...await d.trusted()].sort(),['default','shop-a'],'repaired: read again')}
 finally{rmSync(DATA,{recursive:true,force:true})}});

test('a channel note is not saved over an unreadable notes file',async()=>{
 const rig=await startApp();
 try{const F=path.join(rig.data,'channel-notes.json');mkdirSync(rig.data,{recursive:true});writeFileSync(F,'{"agent-a|telegram":"orders');
  const r=await rig.http('PUT','/ui/channels/note',{cookie:rig.owner,body:{agent:'agent-a',platform:'slack',note:'team'}});
  assert.notEqual(r.status,200);assert.equal(readFileSync(F,'utf8'),'{"agent-a|telegram":"orders','the other notes are still there');
  writeFileSync(F,JSON.stringify({'agent-a|telegram':'orders'}));
  assert.equal((await rig.http('PUT','/ui/channels/note',{cookie:rig.owner,body:{agent:'agent-a',platform:'slack',note:'team'}})).status,200);
  assert.deepEqual(JSON.parse(readFileSync(F,'utf8')),{'agent-a|telegram':'orders','agent-a|slack':'team'})}
 finally{await rig.stop()}});
