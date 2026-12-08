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

/* One read of the archive before its upload (9 Dec 2026, Elkiya: the archive step took 111 minutes with the disk 68 % busy; after it the
   archive was read back whole twice more, for its check code and for Drive's checksum, about 7 GB a night). Both are now taken while it is
   written. Here: the archive file is read once in all (the upload), and the check code and checksum are exactly what reading it gives. */
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {createHash} from 'node:crypto';
import {macFile} from '../app/backup.mjs';
// a Google Drive that keeps what it is given and answers with its own md5 of it (as Drive does)
function fakeDrive(){const files=new Map(),folders=new Map(),up=new Map();let n=0;
 const json=o=>new Response(JSON.stringify(o),{status:200,headers:{'content-type':'application/json'}});
 const meta=f=>({id:f.id,name:f.name,size:String(f.data.length),appProperties:f.appProperties,parents:f.parents,createdTime:new Date(f.at).toISOString()});
 const fetchImpl=async(u,o={})=>{u=String(u);const m=o.method||'GET';
  if(u.includes('oauth2'))return json({access_token:'tok'});
  if(u.startsWith('https://www.googleapis.com/drive/v3/files?q=')){const q=decodeURIComponent(u.split('?q=')[1].split('&')[0]);let mm;
   if(mm=/^name='(.*)' and mimeType='application\/vnd\.google-apps\.folder'/.exec(q)){const f=[...folders.values()].find(x=>x.name===mm[1]);return json({files:f?[{id:f.id}]:[]})}
   if(mm=/^'(.*)' in parents and trashed=false/.exec(q))return json({files:[...files.values()].filter(f=>f.parents[0]===mm[1]&&!f.trashed).sort((a,b)=>b.at-a.at).map(meta)})}
  if(u==='https://www.googleapis.com/drive/v3/files'&&m==='POST'){const id='fold'+(++n);folders.set(id,{id,name:JSON.parse(o.body).name});return json({id})}
  if(u.startsWith('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable')){const b=JSON.parse(o.body),id='file'+(++n);up.set(id,{id,name:b.name,parents:b.parents,appProperties:b.appProperties,total:Number(o.headers['x-upload-content-length']),chunks:[],got:0});return new Response('',{status:200,headers:{location:'https://upload.test/'+id}})}
  if(u.startsWith('https://upload.test/')){const s=up.get(u.split('/').pop());
   if(o.body){const buf=Buffer.from(await new Response(o.body).arrayBuffer());s.chunks.push(buf);s.got+=buf.length}
   if(s.got>=s.total){const f={id:s.id,name:s.name,parents:s.parents,appProperties:s.appProperties,data:Buffer.concat(s.chunks),at:Date.now()+files.size};files.set(f.id,f);return json({id:f.id,name:f.name,size:String(f.data.length),md5Checksum:createHash('md5').update(f.data).digest('hex')})}
   return new Response('',{status:308,headers:{range:'bytes=0-'+(s.got-1)}})}
  if(m==='PATCH'){const f=files.get(u.split('/files/')[1]);if(f&&JSON.parse(o.body).trashed)f.trashed=true;return json({})}
  if(u.includes('alt=media')){const f=files.get(u.split('/files/')[1].split('?')[0]),[a,b]=/bytes=(\d+)-(\d+)/.exec(o.headers.range).slice(1).map(Number);return new Response(f.data.subarray(a,b+1),{status:206})}
  throw Error('unexpected '+m+' '+u)};
 return {fetchImpl,files}}

test('the archive is read once before Drive has it: its check code and checksum are taken while it is written, and are what reading it gives',{skip:!TOOLS&&'needs bash, tar, gzip and openssl'},async()=>{
 const g=fakeDrive(),s=scene({fetchImpl:g.fetchImpl,mem:async()=>20e9});const real=fs.createReadStream;let read=0;
 writeFileSync(s.HOME+'/.hermes/google_token.json',JSON.stringify({account:'a@b.test',refresh_token:'r',client_id:'c',client_secret:'s',scopes:['https://www.googleapis.com/auth/drive']}));
 // the files every restore must find (MUST in backup.mjs), as on a box, so the restore test at the end can pass
 mkdirSync(s.HOME+'/apps/hermes-ui-data',{recursive:true});writeFileSync(s.HOME+'/.hermes/.env','K=v\n');writeFileSync(s.HOME+'/apps/hermes-ui.env','A=1\n');writeFileSync(s.HOME+'/apps/hermes-ui-data/users.json','{}');
 // every byte read from the night's archive file (not the media packs, not a download), counted
 fs.createReadStream=function(p,o){const b=path.basename(String(p));if(/^aqeelos-\d{4}-[\d-]+\.tar\.gz\.enc$/.test(b))read+=o?.end!=null?o.end-(o.start||0)+1:fs.statSync(p).size;return real.apply(this,arguments)};syncBuiltinESMExports();
 try{const last=await s.b.run('by hand');assert.equal(last.ok,true);assert.equal(last.local,undefined,'it went to Drive');
  const f=[...g.files.values()].find(x=>x.name===last.name);assert.equal(f.data.length,last.size);
  assert.equal(read,last.size,'the archive was read once (the upload), not three times (check code, upload, checksum)');
  fs.createReadStream=real;syncBuiltinESMExports();
  // the same values as reading the file gives: the stored check code, and Drive's md5 matched (else the upload had failed)
  const fl=s.T+'/drive-copy.enc';writeFileSync(fl,f.data);assert.equal(f.appProperties.mac,await macFile(fl,s.key()),'the check code is the HMAC of the encrypted bytes, as before');
  // and the restore test, which checks that code and unpacks it, passes (Linux: on Windows its scratch path reaches bash with backslashes)
  if(process.platform!=='win32')assert.equal((await s.b.test()).ok,true)}
 finally{fs.createReadStream=real;syncBuiltinESMExports();s.done()}});

test('a backup file that cannot be written is said as itself, not as openssl\'s broken pipe',{skip:!TOOLS&&'needs bash, tar, gzip and openssl'},async()=>{
 const at=Date.parse('2026-12-09T20:00:00Z'),s=scene({now:()=>at});try{
  mkdirSync(s.HOME+'/aqeelos-local-backups/aqeelos-2026-12-10-03-00.tar.gz.enc.part',{recursive:true});   // where the archive would be written: a folder
  await assert.rejects(()=>s.b.run('by hand'),e=>/^Writing the backup to .* failed: /.test(e.message)&&!/openssl/.test(e.message),'the write is the cause')}finally{s.done()}});
