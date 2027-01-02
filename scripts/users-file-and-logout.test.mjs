// Audit triage spot checks (5 Dec 2026): users.json (the password hashes) was saved readable by every user on the box (0644), and
// /auth/logout answered any POST, so a form on another site could sign a person out. users.json and its last good copy are the box
// user's only now; logout needs the page's own x-hui header, which a form or link elsewhere cannot send.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm,stat,writeFile,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {createUsers} from '../app/users.mjs';
import {startApp} from './lib/app-rig.mjs';
const linux=process.platform==='linux';

test('users.json is written 0600, and one left 0644 by an older version is closed at start',{skip:!linux&&'file modes: Linux only'},async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'aq-umode-'));
 try{const u=createUsers(DATA,{deliver:async()=>{}},{ownerCheck:()=>false});await u.createOwner('Ola','ola@example.com','longpassword1');
  const F=path.join(DATA,'users.json');assert.equal((await stat(F)).mode&0o777,0o600);
  await writeFile(F,await readFile(F,'utf8'),{mode:0o644});const {chmod}=await import('node:fs/promises');await chmod(F,0o644);
  const u2=createUsers(DATA,{deliver:async()=>{}},{ownerCheck:()=>false});await u2.needsOwner();await new Promise(r=>setTimeout(r,50));
  assert.equal((await stat(F)).mode&0o777,0o600)}
 finally{await rm(DATA,{recursive:true,force:true})}});

test('sign-out needs the page\'s own header: a POST from another site signs nobody out',async()=>{
 const rig=await startApp();
 try{const bare=await rig.http('POST','/auth/logout',{cookie:rig.owner,headers:{'x-hui':''}});assert.equal(bare.status,403);   // '': the rig sends x-hui by default
  assert.equal((await rig.http('GET','/ui/me',{cookie:rig.owner})).status,200,'still signed in');
  const ok=await rig.http('POST','/auth/logout',{cookie:rig.owner,headers:{'x-hui':'1'}});assert.equal(ok.status,200)}
 finally{await rig.stop()}});

test('the page sends the header when it signs out',async()=>{
 const s=await readFile(new URL('../app/core.js',import.meta.url),'utf8');assert.match(s,/fetch\('\/auth\/logout',\{method:'POST',headers:\{'x-hui':'1'\}\}\)/)});

test('an account-bound request rejects a changed cookie and signing out everywhere requires the app header',async()=>{
 const rig=await startApp();
 try{
  const get=async id=>rig.http('GET','/ui/me',{cookie:rig.owner,headers:{'x-hui-account':id}});
  assert.equal((await get('other')).status,401);assert.equal((await get('owner')).status,200);
  const exit=async v=>rig.http('POST','/auth/logout-all',{cookie:rig.owner,headers:{'x-hui':v}});
  assert.equal((await exit('')).status,403);assert.equal((await get('owner')).status,200);
  assert.equal((await exit('1')).status,200);assert.equal((await get('owner')).status,401);
 }finally{await rig.stop()}
});
