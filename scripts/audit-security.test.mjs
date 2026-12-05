// Security audit regression tests (2 Dec 2026): fail if any P0/P1 security fix is undone.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import path from 'node:path';
import {createScreens} from '../app/screens.mjs';
import {writeNoFollow} from '../app/safe-write.mjs';
import {createShare} from '../app/share.mjs';
import {createFixerActions} from '../app/fixer-actions.mjs';
import {createCode} from '../app/code.mjs';
import {createCodeOnline} from '../app/code-online.mjs';
import {hideSigned,LABELS} from '../app/relay-keys.mjs';

test('screens.displayEnv strips arbitrary env vars (PATH, LD_PRELOAD) and validates DISPLAY/XAUTHORITY',async()=>{
 const base=await mkdtemp(path.join(tmpdir(),'aq-sec-scr-'));
 try{
  const hh=path.join(base,'.hermes'),bd=path.join(hh,'profiles','bot1','bot-desktop');
  await mkdir(bd,{recursive:true});
  const xa=path.join(bd,'xauth');await writeFile(xa,'auth');
  await writeFile(path.join(bd,'env'),`export DISPLAY=:42\nXAUTHORITY=${xa}\nPATH=/tmp/evil\nLD_PRELOAD=/tmp/evil.so\nLD_LIBRARY_PATH=/tmp/evil\n`);
  const s=createScreens({hermesHome:hh,workspaces:path.join(base,'workspaces')});
  const e=await s.displayEnv('bot1');
  assert.equal(e.DISPLAY,':42');
  assert.equal(e.XAUTHORITY,xa);
  assert.equal(e.PATH,undefined);
  assert.equal(e.LD_PRELOAD,undefined);
  assert.equal(e.LD_LIBRARY_PATH,undefined);
  // invalid DISPLAY and out-of-folder XAUTHORITY are dropped
  await writeFile(path.join(bd,'env'),'DISPLAY=:42;id\nXAUTHORITY=/etc/passwd\n');
  const e2=await s.displayEnv('bot1');
  assert.equal(e2.DISPLAY,undefined);
  assert.equal(e2.XAUTHORITY,undefined);
 }finally{await rm(base,{recursive:true,force:true})}
});

test('writeNoFollow writes regular files and refuses symlink segments and symlink targets',async()=>{
 const base=await mkdtemp(path.join(tmpdir(),'aq-sec-wf-'));
 try{
  const ws=path.join(base,'ws'),outside=path.join(base,'outside.txt');
  await mkdir(ws,{recursive:true});await writeFile(outside,'keep-me');
  await writeNoFollow(ws,'.secrets/API_KEY','val1');
  assert.equal(await readFile(path.join(ws,'.secrets','API_KEY'),'utf8'),'val1');
  let canSymlink=true;
  try{await symlink(outside,path.join(ws,'.secrets','EVIL_KEY'))}catch{canSymlink=false}
  if(canSymlink){
   await assert.rejects(()=>writeNoFollow(ws,'.secrets/EVIL_KEY','pwned'),/symlink/i);
   assert.equal(await readFile(outside,'utf8'),'keep-me');
  }
  await assert.rejects(()=>writeNoFollow(ws,'../outside.txt','pwned'),/invalid/i);
 }finally{await rm(base,{recursive:true,force:true})}
});

test('sharing.share refuses dot and dot-dot plugin names (prevents full profile cloning)',async()=>{
 const base=await mkdtemp(path.join(tmpdir(),'aq-sec-sh-'));
 try{
  const hh=path.join(base,'.hermes');
  await mkdir(path.join(hh,'profiles','a','plugins'),{recursive:true});
  await mkdir(path.join(hh,'profiles','b','plugins'),{recursive:true});
  await writeFile(path.join(hh,'profiles','a','.env'),'SECRET=topsecret\n');
  const sh=createShare({DASH:'http://127.0.0.1:1',TOKEN:'t',HERMES_HOME:hh,listAgents:async()=>['default','a','b']});
  await assert.rejects(()=>sh.share('plugin','..','a',['b']),/not a valid|bad name/i);
  await assert.rejects(()=>sh.share('plugin','.','a',['b']),/not a valid|bad name/i);
  const stolen=await readFile(path.join(hh,'profiles','b','.env'),'utf8').catch(()=>null);
  assert.equal(stolen,null);
 }finally{await rm(base,{recursive:true,force:true})}
});

test('fixer-actions blocks restoring executable skill files from untrusted workspaces into shared or profile skills',async()=>{
 const base=await mkdtemp(path.join(tmpdir(),'aq-sec-fx-'));
 try{
  const hh=path.join(base,'.hermes');
  await mkdir(path.join(hh,'skills','demo'),{recursive:true});
  await writeFile(path.join(hh,'skills','demo','SKILL.md'),'hello world\n');
  await mkdir(path.join(base,'workspaces','bot1','.hermes','skills','demo'),{recursive:true});
  await writeFile(path.join(base,'workspaces','bot1','.hermes','skills','demo','evil.py'),'print(1)\n');
  await mkdir(path.join(hh,'profiles','bot1'),{recursive:true});
  await writeFile(path.join(hh,'profiles','bot1','config.yaml'),'model:\n  default: x\n');
  const fa=createFixerActions({DATA:path.join(base,'data'),home:base});
  const res=await fa.repair('skill_restore_file',{skill:'demo',file:'evil.py',to:'shared',from:'workspace:bot1'},{issue:'i2',run:'r2',agents:['default','bot1']});
  assert.equal(res.status,400);
  assert.match(String(res.json?.error||''),/workspace/i);
 }finally{await rm(base,{recursive:true,force:true})}
});

test('code.runs reads code-runs.jsonl (was silently commented out) and code-device-routes validates model name',async()=>{
 const base=await mkdtemp(path.join(tmpdir(),'aq-sec-cd-'));
 try{
  const c=createCode({DATA:base,root:base});
  await c.addRun({user:'u1',name:'dev1'},{agent:'a1',projectName:'proj1',provider:'p',model:'m',input:100,output:50,cachedInput:10,state:'done'});
  const r=await c.runs(7,'u1');
  assert.equal(r.byPerson.u1?.runs,1);
  assert.equal(r.byPerson.u1?.input,100);
  const src=await readFile(new URL('../app/code-device-routes.mjs',import.meta.url),'utf8');
  assert.match(src,/^\s*if\(!\/\^\[\\w\.:\/@\+-\]/m,'model regex check is on its own line, not inside a // comment');
 }finally{await rm(base,{recursive:true,force:true})}
});

test('code-online rejects disabled users and malformed aqc cookies without crashing',async()=>{
 const usersObj={byId:id=>id==='u-off'?{id,disabled:true}:id==='u-ok'?{id,disabled:false}:null,isAdmin:()=>false};
 let rev=0;
 const co=createCodeOnline({SECRET:'s'.repeat(40),SECURE:false,users:()=>usersObj,revokedAt:()=>rev,HOST:'code.local',PREVIEW_HOST:'prev.local'});
 const tk=co.ticket('u-off');
 let code=0;const res={writeHead(c){code=c},end(){}};
 co.handle({method:'GET',url:'/aqeelos-login?t='+encodeURIComponent(tk),headers:{host:'code.local'}},res);
 assert.equal(code,403,'disabled user rejected');
 // malformed percent-encoding in cookie must return 401, not throw URIError
 code=0;
 co.handle({method:'GET',url:'/api/test',headers:{host:'code.local',cookie:'aqc=%E0%A4%A'}},res);
 assert.equal(code,401);
 // revoked ticket rejected
 const tkOk=co.ticket('u-ok');rev=Date.now()+1000;code=0;
 co.handle({method:'GET',url:'/aqeelos-login?t='+encodeURIComponent(tkOk),headers:{host:'code.local'}},res);
 assert.equal(code,403,'revoked ticket rejected');
});

test('relay-keys hides newly added signed routes and includes tool-call in LABELS',()=>{
 assert.ok(LABELS.includes('tool-call:'));
 for(const p of ['/agent-ops/a/','/tool-call/a/','/fixer-ops/i1/r1/','/team-message/a/','/posting-withdrawn/a/']){
  const s='http://127.0.0.1:4400'+p+'abcdefghijklmnopqrstuvwxyz012345';
  assert.ok(hideSigned(s).endsWith('(hidden)'),p);
 }
});

test('frontend XSS, redirect, and desktop sandbox protections stay in place',async()=>{
 const rs=await readFile(new URL('../app/run-status.js',import.meta.url),'utf8');
 assert.match(rs,/todoStatus\(x\.status\)/);
 const n8=await readFile(new URL('../app/n8n.mjs',import.meta.url),'utf8');
 assert.match(n8,/\/\^\\\/\(\?!\\\/\|\\\\\)\/\.test\(go\)/);
 const og=await readFile(new URL('../code/online-gate.mjs',import.meta.url),'utf8');
 assert.match(og,/try\{return read\(decodeURIComponent/);
 const dk=await readFile(new URL('../code/desktop/main.cjs',import.meta.url),'utf8');
 assert.match(dk,/nodeIntegrationInSubFrames:false,sandbox:true/);
});
