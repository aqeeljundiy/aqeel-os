// Audit triage row 10 (4 Dec 2026): the desktop app ran the installer its aqeelOS handed it (silently on Windows) without checking
// it. Now it must match the SHA256SUMS of that version's release, read from where the releases live (stamped in at build time).
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url);const {sumsUrl,sumFor,verifyUpdate}=require('./update-check.cjs');
const REL='https://github.com/example/aqeel-os/releases/download';

test('the checksum list comes from that version\'s release; only a plain version and an https address are used',()=>{
 assert.equal(sumsUrl('1.4.2',REL),REL+'/desktop-v1.4.2/SHA256SUMS');assert.equal(sumsUrl('1.4.2',REL+'/'),REL+'/desktop-v1.4.2/SHA256SUMS');
 for(const v of ['1.4','1.4.2/../x','',undefined,'1.4.2?x'])assert.equal(sumsUrl(v,REL),null,String(v));
 for(const r of ['','http://github.com/x/releases/download',undefined,'https://x/y?z'])assert.equal(sumsUrl('1.4.2',r),null,String(r))});

test('a sha256sum listing is read line by line, name for name',()=>{const a='a'.repeat(64),b='B'.repeat(64);
 const t=`${a}  aqeelOS.dmg\r\n${b} *aqeelOS-Setup.exe\nnot a line\n`;
 assert.equal(sumFor(t,'aqeelOS.dmg'),a);assert.equal(sumFor(t,'aqeelOS-Setup.exe'),b.toLowerCase());assert.equal(sumFor(t,'other.exe'),null)});

test('only a download that matches the release is run',async()=>{const d=await mkdtemp(path.join(tmpdir(),'aq-upd-'));
 try{const f=path.join(d,'aqeelOS-Setup.exe');await writeFile(f,'the real installer');const good=createHash('sha256').update('the real installer').digest('hex');
  const asked=[];const get=t=>async u=>{asked.push(u);if(t instanceof Error)throw t;return t};const o={file:f,name:'aqeelOS-Setup.exe',version:'1.4.2',releases:REL};
  assert.deepEqual(await verifyUpdate({...o,get:get(good+'  aqeelOS-Setup.exe\n')}),{ok:true});assert.equal(asked[0],REL+'/desktop-v1.4.2/SHA256SUMS');
  const bad=await verifyUpdate({...o,get:get('0'.repeat(64)+'  aqeelOS-Setup.exe\n')});assert.equal(bad.ok,false);assert.match(bad.why,/does not match/);
  assert.equal((await verifyUpdate({...o,get:get(new Error('HTTP 404'))})).ok,false,'no list');
  assert.equal((await verifyUpdate({...o,get:get(good+'  aqeelOS.dmg\n')})).ok,false,'not listed');
  const none=await verifyUpdate({...o,releases:'',get:get(good+'  aqeelOS-Setup.exe\n')});assert.equal(none.ok,false,'a build without a releases address installs nothing');assert.match(none.why,/releases/)}
 finally{await rm(d,{recursive:true,force:true})}});

test('main.cjs runs the installer only after verifyUpdate said ok; the build stamps where releases live; the release publishes SHA256SUMS',async()=>{
 const m=await readFile(new URL('./main.cjs',import.meta.url),'utf8'),i=m.indexOf('async function checkAppUpdate'),fn=m.slice(i,m.indexOf('setTimeout(checkAppUpdate',i));
 const v=fn.indexOf('verifyUpdate('),sp=fn.indexOf("spawn(to,['/S'"),op=fn.indexOf('shell.openPath(to)');assert.ok(v>0&&sp>v&&op>v,'verify before run');assert.match(fn,/if\(!chk\.ok\)\{fs\.rm\(to,.*?;return\}/);
 assert.match(fn,/releases:stamped\(\)\.releases/);assert.match(m,/const stamped=\(\)=>\{try\{return JSON\.parse\(fs\.readFileSync\(path\.join\(BUNDLED,'aqeelos\.json'\)/);
 const b=await readFile(new URL('./build.mjs',import.meta.url),'utf8');assert.match(b,/process\.env\.AQ_RELEASES\|\|cfg\.releases/);assert.match(b,/\.\.\.\(releases\?\{releases\}:\{\}\)/);
 const wf=await readFile(new URL('../../.github/workflows/desktop-app.yml',import.meta.url),'utf8');assert.match(wf,/sha256sum aqeelOS\.dmg aqeelOS-Setup\.exe > SHA256SUMS/);
 assert.match(wf,/AQ_RELEASES: \$\{\{ github\.server_url \}\}\/\$\{\{ github\.repository \}\}\/releases\/download/);
 assert.ok(JSON.parse(await readFile(new URL('./package.json',import.meta.url),'utf8')).build.files.includes('update-check.cjs'))});
