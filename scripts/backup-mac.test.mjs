// Audit triage spot checks (5 Dec 2026): backups were encrypted with openssl enc (AES-256-CBC), which has no integrity check, so a
// backup changed in Google Drive still decrypted and tar unpacked what came out. Each backup now carries an HMAC-SHA256 of its
// encrypted bytes (appProperties.mac, keyed from the backup key); the restore test and Prepare check it before openssl sees the file.
// An older backup without one still opens; a new one with its mac taken off does not.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';import path from 'node:path';
import {createBackups,macFile,macCheck,nameAt} from '../app/backup.mjs';
const TOOLS=spawnSync('bash',['-c','tar --version && openssl version && gzip --version'],{stdio:'ignore'}).status===0;
const fwd=p=>p.split(path.sep).join('/');

test('the check code is keyed by the backup key; a file without one is judged by its name\'s date',async()=>{
 const d=mkdtempSync(path.join(tmpdir(),'aq-mac-'));
 try{const f=path.join(d,'x.enc');writeFileSync(f,'encrypted bytes');const mac=await macFile(f,'k1');assert.match(mac,/^[0-9a-f]{64}$/);
  assert.notEqual(await macFile(f,'k2'),mac,'another key, another code');
  assert.equal(await macCheck({file:f,key:'k1',mac,name:'aqeelos-2026-12-06-03-00.tar.gz.enc'}),true);
  writeFileSync(f,'encrypted byteS');await assert.rejects(()=>macCheck({file:f,key:'k1',mac}),/does not match its check code/);
  await assert.rejects(()=>macCheck({file:f,key:'k1',mac:'zz'}),/does not match/);
  assert.equal(nameAt('aqeelos-2026-12-06-03-00.tar.gz.enc'),Date.UTC(2026,11,5,20,0),'names are in WIB');
  const since=Date.UTC(2026,11,5,20,0,30);   // the first backup with a code: aqeelos-2026-12-06-03-00
  assert.equal(await macCheck({file:f,key:'k1',name:'aqeelos-2026-12-05-03-00.tar.gz.enc',since}),false,'older than the codes: opens');
  assert.equal(await macCheck({file:f,key:'k1',name:'aqeelos-2026-12-07-03-00.tar.gz.enc'}),false,'no code made here yet: opens');
  for(const name of ['aqeelos-2026-12-06-03-00.tar.gz.enc','aqeelos-2026-12-07-03-00.tar.gz.enc','renamed.enc'])
   await assert.rejects(()=>macCheck({file:f,key:'k1',name,since}),/has no check code/,name)}
 finally{rmSync(d,{recursive:true,force:true})}});

/* a Google Drive that keeps what it is given (as in backup-media.test.mjs) */
function fakeDrive(){const files=new Map(),folders=new Map(),up=new Map();let n=0;
 const json=(o,status=200)=>new Response(JSON.stringify(o),{status,headers:{'content-type':'application/json'}});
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
   if(s.got>=s.total){const f={id:s.id,name:s.name,parents:s.parents,appProperties:s.appProperties,data:Buffer.concat(s.chunks),at:Date.now()+files.size};files.set(f.id,f);return json({id:f.id,name:f.name,size:String(f.data.length)})}
   return new Response('',{status:308,headers:{range:'bytes=0-'+(s.got-1)}})}
  if(m==='PATCH'){const f=files.get(u.split('/files/')[1]);if(f&&JSON.parse(o.body).trashed)f.trashed=true;return json({})}
  if(u.includes('alt=media')){const f=files.get(u.split('/files/')[1].split('?')[0]),[a,b]=/bytes=(\d+)-(\d+)/.exec(o.headers.range).slice(1).map(Number);return new Response(f.data.subarray(a,b+1),{status:206})}
  if(/\/files\/[^?]+\?fields=/.test(u))return json(meta(files.get(u.split('/files/')[1].split('?')[0])));
  throw Error('unexpected '+m+' '+u)};
 return {fetchImpl,files}}

test('a backup changed in Google Drive, or stripped of its code, is not opened by the restore test or Prepare',{skip:!TOOLS&&'needs bash, tar, gzip and openssl'},async()=>{
 const T=fwd(mkdtempSync(path.join(tmpdir(),'aq-mac-box-'))),HOME=T+'/home',H=HOME+'/.hermes',DATA=HOME+'/apps/hermes-ui-data',TMP=T+'/tmp';
 try{for(const d of [H,DATA,TMP])mkdirSync(d,{recursive:true});
  writeFileSync(H+'/config.yaml','x: 1\n'.repeat(50));writeFileSync(H+'/.env','K=v\n'.repeat(10));writeFileSync(HOME+'/apps/hermes-ui.env','A=1\n');writeFileSync(DATA+'/users.json','{}'.repeat(40));
  writeFileSync(H+'/google_token.json',JSON.stringify({account:'a@b.test',refresh_token:'r',client_id:'c',client_secret:'s',scopes:['https://www.googleapis.com/auth/drive']}));
  const g=fakeDrive(),bk=createBackups({DATA,HOME,HERMES_HOME:H,TMP,MIN:1,tz:()=>'UTC',fetchImpl:g.fetchImpl,disk:async()=>({free:1e12,dev:'d'}),mem:async()=>20e9,PIECE:1<<20});
  const state=()=>JSON.parse(readFileSync(DATA+'/backups.json','utf8'));
  const last=await bk.run('by hand');const f=[...g.files.values()].find(x=>x.name===last.name);
  assert.match(f.appProperties?.mac||'',/^[0-9a-f]{64}$/,'the upload carries its check code');assert.equal(state().macSince,last.at);
  assert.equal((await bk.test()).ok,true,'an untouched backup passes');
  const good=Buffer.from(f.data);f.data[f.data.length-20]^=1;
  await assert.rejects(()=>bk.test(),/does not match its check code/);
  await bk.prepare(f.id);await bk.settled();assert.notEqual(state().restore?.phase,'ready');assert.match(JSON.stringify(state().restore),/does not match its check code/);
  f.data=good;delete f.appProperties.mac;await assert.rejects(()=>bk.test(),/has no check code/,'taking the code off does not get around it');
  f.name='aqeelos-2026-01-01-03-00.tar.gz.enc';assert.equal((await bk.test()).ok,true,'a backup from before the codes still opens')}
 finally{rmSync(T,{recursive:true,force:true})}});
