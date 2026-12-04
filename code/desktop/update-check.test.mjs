// Audit triage row 10 (4 Dec 2026): the desktop app ran the installer its aqeelOS handed it (silently on Windows) without checking
// it. Now it must match the SHA256SUMS of that version's GitHub release, read from GitHub.
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url);const {sumsUrl,sumFor,verifyUpdate}=require('./update-check.cjs');

test('the checksum list comes from that version\'s GitHub release; only a plain version is asked for',()=>{
 assert.equal(sumsUrl('1.4.2'),'https://github.com/aqeeljundiy/aqeel-os/releases/download/desktop-v1.4.2/SHA256SUMS');
 for(const v of ['1.4','1.4.2/../x','',undefined,'1.4.2?x'])assert.equal(sumsUrl(v),null,String(v))});

test('a sha256sum listing is read line by line, name for name',()=>{const a='a'.repeat(64),b='B'.repeat(64);
 const t=`${a}  aqeelOS.dmg\r\n${b} *aqeelOS-Setup.exe\nnot a line\n`;
 assert.equal(sumFor(t,'aqeelOS.dmg'),a);assert.equal(sumFor(t,'aqeelOS-Setup.exe'),b.toLowerCase());assert.equal(sumFor(t,'other.exe'),null)});

test('only a download that matches the release is run',async()=>{const d=await mkdtemp(path.join(tmpdir(),'aq-upd-'));
 try{const f=path.join(d,'aqeelOS-Setup.exe');await writeFile(f,'the real installer');const good=createHash('sha256').update('the real installer').digest('hex');
  const asked=[];const get=t=>async u=>{asked.push(u);if(t instanceof Error)throw t;return t};
  assert.deepEqual(await verifyUpdate({file:f,name:'aqeelOS-Setup.exe',version:'1.4.2',get:get(good+'  aqeelOS-Setup.exe\n')}),{ok:true});
  assert.equal(asked[0],'https://github.com/aqeeljundiy/aqeel-os/releases/download/desktop-v1.4.2/SHA256SUMS');
  const bad=await verifyUpdate({file:f,name:'aqeelOS-Setup.exe',version:'1.4.2',get:get('0'.repeat(64)+'  aqeelOS-Setup.exe\n')});assert.equal(bad.ok,false);assert.match(bad.why,/does not match/);
  assert.equal((await verifyUpdate({file:f,name:'aqeelOS-Setup.exe',version:'1.4.2',get:get(new Error('HTTP 404'))})).ok,false,'no list');
  assert.equal((await verifyUpdate({file:f,name:'aqeelOS-Setup.exe',version:'1.4.2',get:get(good+'  aqeelOS.dmg\n')})).ok,false,'not listed')}
 finally{await rm(d,{recursive:true,force:true})}});

test('main.cjs runs the installer only after verifyUpdate said ok; the release publishes SHA256SUMS; the file is packaged',async()=>{
 const m=await readFile(new URL('./main.cjs',import.meta.url),'utf8'),i=m.indexOf('async function checkAppUpdate'),fn=m.slice(i,m.indexOf('setTimeout(checkAppUpdate',i));
 const v=fn.indexOf('verifyUpdate('),sp=fn.indexOf("spawn(to,['/S'"),op=fn.indexOf('shell.openPath(to)');assert.ok(v>0&&sp>v&&op>v,'verify before run');assert.match(fn,/if\(!chk\.ok\)\{fs\.rm\(to,.*?;return\}/);
 const wf=await readFile(new URL('../../.github/workflows/desktop-app.yml',import.meta.url),'utf8');assert.match(wf,/sha256sum aqeelOS\.dmg aqeelOS-Setup\.exe > SHA256SUMS/);
 assert.ok(JSON.parse(await readFile(new URL('./package.json',import.meta.url),'utf8')).build.files.includes('update-check.cjs'))});
