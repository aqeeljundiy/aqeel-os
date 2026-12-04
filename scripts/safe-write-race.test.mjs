// Audit triage row 8 (4 Dec 2026): writeNoFollow checked each folder with lstat, then opened the file by path, so an agent (who owns
// those folders) could swap a folder for a link in between; a FIFO planted as the target hung the app's write; a hard link as the
// target got the owner's file overwritten. On Linux the folders are now opened one inside the other and the target is opened
// non-blocking, without truncating, and only written when it is a plain file with one name.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink,link,rename} from 'node:fs/promises';import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';import path from 'node:path';
import {writeNoFollow,ensureDirNoFollow} from '../app/safe-write.mjs';
const linux=process.platform==='linux',skip=!linux&&'Linux only (FIFO, hard links, /proc)';
const rig=async fn=>{const b=await mkdtemp(path.join(tmpdir(),'aq-sw-'));try{await fn(b)}finally{await rm(b,{recursive:true,force:true})}};

test('a FIFO planted as the target is refused at once, not waited on',{skip,timeout:5000},()=>rig(async b=>{
 const ws=path.join(b,'ws');await mkdir(path.join(ws,'.secrets'),{recursive:true});execFileSync('mkfifo',[path.join(ws,'.secrets','KEY')]);
 await assert.rejects(writeNoFollow(ws,'.secrets/KEY','v'))}));

test('a hard link to another file is not overwritten',{skip},()=>rig(async b=>{
 const ws=path.join(b,'ws'),outside=path.join(b,'owner-file');await mkdir(ws,{recursive:true});await writeFile(outside,'keep');await link(outside,path.join(ws,'.bashrc'));
 await assert.rejects(writeNoFollow(ws,'.bashrc','x'),/hard link/);assert.equal(await readFile(outside,'utf8'),'keep')}));

test('a folder swapped for a link while writes run never sends a write outside',{skip,timeout:60000},()=>rig(async b=>{
 const ws=path.join(b,'ws'),out=path.join(b,'outside');await mkdir(path.join(ws,'feed'),{recursive:true});await mkdir(out);await writeFile(path.join(out,'x.json'),'keep');
 let stop=false;const swap=(async()=>{const d=path.join(ws,'feed'),real=path.join(ws,'feed.real'),l=path.join(ws,'feed.link');await symlink(out,l);
  while(!stop){await rename(d,real).catch(()=>{});await rename(l,d).catch(()=>{});await new Promise(r=>setImmediate(r));await rename(d,l).catch(()=>{});await rename(real,d).catch(()=>{})}})();
 for(let i=0;i<3000;i++)await writeNoFollow(ws,'feed/x.json','new'+i).catch(()=>{});
 stop=true;await swap;assert.equal(await readFile(path.join(out,'x.json'),'utf8'),'keep')}));

test('plain writes still work, links in the way are still refused',()=>rig(async b=>{
 const ws=path.join(b,'ws');await writeNoFollow(ws,'.secrets/API_KEY','v1');await writeNoFollow(ws,'.secrets/API_KEY','v2');
 assert.equal(await readFile(path.join(ws,'.secrets','API_KEY'),'utf8'),'v2');assert.equal(await ensureDirNoFollow(ws,'a/b'),path.join(path.resolve(ws),'a','b'));
 if(!linux)return;const out=path.join(b,'out');await mkdir(out);await symlink(out,path.join(ws,'lnk'));
 await assert.rejects(writeNoFollow(ws,'lnk/f','x'),/symlink/);await symlink(path.join(out,'t'),path.join(ws,'tf'));await assert.rejects(writeNoFollow(ws,'tf','x'),/symlink/)}));
