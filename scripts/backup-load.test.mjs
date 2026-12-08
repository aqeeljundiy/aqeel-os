// A lighter nightly backup (9 Dec 2026): the backup ran 03:12 past 04:00 next to the engine in the same capped container, gzip at tar's
// default level 6 its busiest process, and the engine froze and Telegram dropped. Now the detached job runs at nice 19 (every child with it)
// and the nightly archive is gzip level 1. Here: both hold, and the archive still opens and unpacks the way a restore does it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,chmodSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createBackups} from '../app/backup.mjs';

const TOOLS=spawnSync('bash',['-c','tar --version && openssl version && gzip --version'],{stdio:'ignore'}).status===0;
function scene(x={}){const T=mkdtempSync(path.join(tmpdir(),'aq-bkload-')).split(path.sep).join('/'),HOME=T+'/home',H=HOME+'/.hermes',DATA=T+'/data',TMP=T+'/tmp';
 for(const d of [H,DATA,TMP,HOME+'/workspaces/a'])mkdirSync(d,{recursive:true});writeFileSync(H+'/config.yaml','x: 1\n'.repeat(5000));writeFileSync(HOME+'/workspaces/a/notes.txt','hello');
 const b=createBackups({DATA,HOME,HERMES_HOME:H,TMP,MIN:1,tz:()=>'UTC',fetchImpl:async()=>{throw Error('no network in tests')},disk:async()=>({free:1e12,dev:'d'}),jobPoll:40,...x});
 const LOCALDIR=HOME+'/aqeelos-local-backups',file=()=>LOCALDIR+'/'+readdirSync(LOCALDIR).find(f=>f.endsWith('.enc'));
 return {T,HOME,DATA,b,file,key:()=>readFileSync(DATA+'/backup-key','utf8').trim(),done:()=>rmSync(T,{recursive:true,force:true})}}

test('the nightly archive is gzip level 1, and it still decrypts and unpacks as a restore does',{skip:!TOOLS&&'needs bash, tar, gzip and openssl'},async()=>{const s=scene();try{
 const last=await s.b.run('by hand');assert.equal(last.ok,true);assert.equal(last.local,true);
 const env={...process.env,AQ_BK:s.key(),F:s.file()};
 // the gzip header's XFL byte (offset 8): 4 = level 1, 0 = the default level 6
 const head=spawnSync('bash',['-c','openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:AQ_BK -in "$F" | head -c 16'],{env}).stdout;
 assert.equal(head[0],0x1f);assert.equal(head[1],0x8b);assert.equal(head[8],4,'gzip level 1 (XFL 4), not tar\'s default level 6');
 // the same command a restore uses (RESTORE.md, prepare, the restore test)
 const out=s.T+'/out';mkdirSync(out);const r=spawnSync('bash',['-c','set -o pipefail; openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:AQ_BK -in "$F" | tar -xzf - -C "$O"'],{env:{...env,O:out}});
 assert.equal(r.status,0,String(r.stderr));assert.equal(readFileSync(out+'/.hermes/config.yaml','utf8'),'x: 1\n'.repeat(5000));assert.equal(readFileSync(out+'/workspaces/a/notes.txt','utf8'),'hello')}finally{s.done()}});

test('the detached backup job, and the tar and gzip it starts, run at nice 19',{skip:(!TOOLS||process.platform==='win32')&&'needs bash, tar, openssl and nice'},async()=>{const s=scene({detach:true});const PATH0=process.env.PATH;try{
 // a tar that writes down its own niceness (nice with no command prints it), then runs the real tar
 mkdirSync(s.T+'/shim');writeFileSync(s.T+'/shim/tar','#!/bin/bash\nnice >>'+JSON.stringify(s.T+'/nice.txt')+'\nreal=$(PATH="${PATH#*:}" command -v tar)\nexec "$real" "$@"\n');chmodSync(s.T+'/shim/tar',0o755);
 process.env.PATH=s.T+'/shim:'+PATH0;
 const last=await s.b.run('by hand');assert.equal(last.ok,true);
 const seen=readFileSync(s.T+'/nice.txt','utf8').trim().split('\n');assert.ok(seen.length>=1);for(const n of seen)assert.equal(n,'19','tar runs at nice 19')}finally{process.env.PATH=PATH0;s.done()}});
