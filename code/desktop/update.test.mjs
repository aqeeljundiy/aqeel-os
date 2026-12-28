// The app puts a new version of itself in place without asking (28 Dec 2026, owner: "Make sure the app can auto update too"). It may
// never cut off work, words or a call, never try for ever, and always come back. The whole of it on a real Windows and a real Mac is
// update-e2e.mjs (.github/workflows/desktop-update.yml).
import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';import os from 'node:os';import path from 'node:path';
const {T,step,tidy,macApp,macSwap}=createRequire(import.meta.url)('./update.cjs');
const now=1e12,H=3600e3,S={page:true,busy:false,shown:false,idle:0,tabs:[],downloads:0,tries:0,since:now-H,asked:0,now};

test('it installs by itself when the window is away, or nobody touched the computer for a while',()=>{
 assert.equal(step(S),'install');assert.equal(step({...S,shown:true,idle:T.idle}),'install');
 assert.equal(step({...S,shown:true,idle:T.idle-1}),'wait','somebody is at the computer with the app open')});
test('never over work, words, a call or a download',()=>{
 for(const [why,x] of Object.entries({'words or an answer on the page':{page:false},'a page that cannot say':{page:null},'Code runs something':{busy:true},'Code did not say':{busy:undefined},'a download':{downloads:1},
  'words in a browser tab':{tabs:[{typed:now-T.typed+1}]},'sound or a call in a tab':{tabs:[{typed:0,sound:true}]}}))assert.equal(step({...S,...x}),'wait',why);
 assert.equal(step({...S,tabs:[{typed:now-T.typed,sound:false},{typed:0}]}),'install','a page nobody typed in for an hour does not hold it for ever')});
test('no quiet moment for a day: it asks once a day, and only when the window is there to see it',()=>{const b={...S,busy:true,shown:true,since:now-T.ask};
 assert.equal(step(b),'ask');assert.equal(step({...b,shown:false}),'wait');assert.equal(step({...b,since:now-T.ask+1}),'wait');
 assert.equal(step({...b,asked:now-H}),'wait','Later means later');assert.equal(step({...b,asked:now-T.ask}),'ask','and not never, as before')});
test('an update that did not work twice is not tried a third time by itself: the person is asked',()=>{
 assert.equal(step({...S,tries:1}),'install');assert.equal(step({...S,tries:T.tries}),'wait');assert.equal(step({...S,tries:T.tries,shown:true}),'ask');
 assert.equal(step({...S,tries:T.tries,shown:true,asked:now-H}),'wait')});

test('on a Mac only an app that stands in its own place is replaced',()=>{
 assert.equal(macApp('/Applications/aqeelOS.app/Contents/MacOS/aqeelOS'),'/Applications/aqeelOS.app');assert.equal(macApp('/Users/a b/Apps/aqeelOS.app/Contents/MacOS/aqeelOS'),'/Users/a b/Apps/aqeelOS.app');
 for(const p of ['/Volumes/aqeelOS/aqeelOS.app/Contents/MacOS/aqeelOS','/private/var/folders/x/AppTranslocation/1/d/aqeelOS.app/Contents/MacOS/aqeelOS','/usr/bin/aqeelOS'])assert.equal(macApp(p),'',p)});

// the real shell script, with a stand-in for macOS's `open`
test('the Mac swap waits for the app to end, puts the new one in place, or the old one back, and opens it again',{skip:process.platform==='win32'},async()=>{
 const d=mkdtempSync(path.join(os.tmpdir(),'aq swap '));try{const bin=path.join(d,'bin');mkdirSync(bin);writeFileSync(path.join(bin,'open'),'#!/bin/sh\nfor a in "$@"; do printf "%s|" "$a"; done >> "$OUT"\n',{mode:0o755});
 const go=async(k,{neu=true,...x}={})=>{const w=path.join(d,k),app=path.join(w,'aq OS.app'),n=path.join(w,'new.app'),old=path.join(w,'old.app'),out=path.join(w,'out');mkdirSync(app,{recursive:true});writeFileSync(path.join(app,'v'),'old');
  if(neu){mkdirSync(n);writeFileSync(path.join(n,'v'),'new')}const me=spawn('sleep',['1.2']),t=Date.now();const c=macSwap({pid:me.pid,app,neu:n,old,...x});
  const code=await new Promise(r=>spawn(c.cmd,c.args,{env:{...process.env,PATH:bin+':'+process.env.PATH,OUT:out}}).on('exit',r));assert.equal(code,0);
  return {v:readFileSync(path.join(app,'v'),'utf8'),out:readFileSync(out,'utf8').replace(app,'APP'),ms:Date.now()-t}};
 const a=await go('a',{hidden:true});assert.equal(a.v,'new');assert.equal(a.out,'-g|APP|--args|--background|');assert.ok(a.ms>=1000,'only after the app has ended');
 const b=await go('b',{hidden:false});assert.equal(b.v,'new');assert.equal(b.out,'APP|');
 const c=await go('c',{neu:false,hidden:false});assert.equal(c.v,'old','nothing to put there: the old app is back');assert.equal(c.out,'APP|')}
 finally{rmSync(d,{recursive:true,force:true})}});

// started as the app starts it, by a program that ends right after: the first version was only tried from one that stayed, and on a real
// Windows the app never came back. A small program is in the place of the app
test('on Windows the app is opened again after the installer, also when that failed, and hidden when it was hidden',{skip:process.platform!=='win32'},async()=>{
 const d=mkdtempSync(path.join(os.tmpdir(),'aq back ')),mod=JSON.stringify(path.resolve(import.meta.dirname,'update.cjs'));
 try{await Promise.all([true,false].map(async hidden=>{const w=path.join(d,String(hidden)),app=path.join(w,"the app's.cmd"),out=path.join(w,'out.txt');mkdirSync(w);writeFileSync(app,'@echo came %1> "%~dp0out.txt"\r\n');
  const setup=spawn(process.execPath,['-e','setTimeout(()=>process.exit(1),4000)']),t=Date.now();
  const me=spawn(process.execPath,['-e',`const u=require(${mod});u.launch(u.winBack(${JSON.stringify({pid:setup.pid,app,hidden})})).then(()=>process.exit(0),()=>process.exit(1))`]);
  assert.equal(await new Promise(r=>me.on('exit',r)),0);assert.ok(Date.now()-t<3500&&!existsSync(out),'the app has ended, the installer still runs');
  for(let i=0;i<150&&!existsSync(out);i++)await new Promise(r=>setTimeout(r,100));await new Promise(r=>setTimeout(r,200));assert.equal(readFileSync(out,'utf8').trim(),hidden?'came --background':'came')}))}
 finally{rmSync(d,{recursive:true,force:true})}});

test('main.cjs: the download is checked again right before it runs, the packaged app holds update.cjs, and the menus can ask for it',()=>{
 const m=readFileSync(new URL('./main.cjs',import.meta.url),'utf8'),fn=m.slice(m.indexOf('async function install('),m.indexOf('async function askUpdate('));
 assert.ok(fn.indexOf('fileSha256(to)!==sha')>0&&fn.indexOf('fileSha256(to)!==sha')<fn.indexOf('spawn(to,'),'checked before run');
 assert.equal((m.match(/label:'Check for updates/g)||[]).length,3,'tray, Mac menu, File menu');
 assert.ok(JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).build.files.includes('update.cjs'))});

// the app asks Code whether it works before it restarts; an agent's job in this computer's browser is work too
test('Code says whether it works: /api/status answers it, with runs, jobs from aqeelOS and its own update counted',()=>{const src=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
 assert.match(src('server.mjs'),/url\.pathname==='\/api\/status'\)return send\(200,\{online:[^}]*?,busy:aqeelos\.busy\(\)/);assert.match(src('aqeelos.mjs'),/busy:\(\)=>Boolean\(busyNow\(\)\|\|working\|\|updating\)/);
 assert.match(src('aqeelos.mjs'),/working\+\+;try\{out=await work\(job\)\}catch\(e\)\{[^}]*\}\}finally\{working--\}/)});
test('the files of a finished update go, also when the computer still holds them; the update is forgotten only then',async()=>{const waits=[0,5,5];
 const go=async(fails,o={})=>{let tried=0,done=0;const why=await tidy({dir:'x',waits,still:()=>true,done:()=>done++,remove:()=>{if(++tried<=fails)throw new Error('EBUSY')},...o});return [tried,done,why]};
 assert.deepEqual(await go(0),[1,1,'']);assert.deepEqual(await go(2),[3,1,''],'a later try');
 assert.deepEqual(await go(9),[3,0,'EBUSY'],'not forgotten: the next start tries again');
 let asked=0;assert.deepEqual(await go(9,{still:()=>++asked<2}),[1,0,''],'a newer update is being put there now: never deleted')});
// the real thing: Windows does not delete a program that runs
test('Windows: an installer that is still closing',{skip:process.platform!=='win32'},async()=>{const dir=mkdtempSync(path.join(os.tmpdir(),'aq-tidy-')),exe=path.join(dir,'setup.exe');
 writeFileSync(exe,readFileSync(path.join(process.env.SystemRoot,'System32','PING.EXE')));const p=spawn(exe,['-n','3','127.0.0.1'],{stdio:'ignore'});await new Promise(r=>p.once('spawn',r));
 let tried=0;assert.equal(await tidy({dir,waits:[0,...Array(20).fill(500)],still:()=>++tried,done:()=>assert.ok(!existsSync(dir))}),'');assert.ok(tried>1,'the first try cannot work');assert.ok(!existsSync(dir))});
