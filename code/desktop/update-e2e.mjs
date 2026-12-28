// A whole update on a real computer: installs one version of the app, lets it find a newer one at a stand-in aqeelOS, keeps it "in use"
// for a while, then lets go, and waits for the new version to come back by itself, hidden as it was. Run by GitHub on Windows and Mac
// (.github/workflows/desktop-update.yml): node update-e2e.mjs <old installer> <new installer> <new version>
// It installs for real, over an aqeelOS that is already there: never on a computer somebody uses, so only with CI set.
import http from 'node:http';import {createHash} from 'node:crypto';import {spawn,execFileSync} from 'node:child_process';import {setTimeout as wait} from 'node:timers/promises';
import {createReadStream,existsSync,mkdirSync,mkdtempSync,readFileSync,statSync,writeFileSync} from 'node:fs';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
if(!process.env.CI)throw Error('This replaces the aqeelOS app of the computer it runs on. It is for GitHub’s machines only.');
const [oldOne,newOne,V]=process.argv.slice(2).map((a,i)=>i<2?path.resolve(a):a),MAC=process.platform==='darwin',t0=Date.now();
const say=m=>console.log('['+Math.round((Date.now()-t0)/1000)+'s] '+m),seen=[];let quiet=false,sent=0,refused=0;
const until=async(what,f,s)=>{for(const end=Date.now()+s*1000;;){const v=await f();if(v)return v;if(Date.now()>end)throw Error('waited '+s+' s for '+what);await wait(1000)}};

// the stand-in aqeelOS: the version and the download only for a signed-in window (a cookie), and the download is elsewhere, as on GitHub.
// A real one gives a download without Electron in its name to a browser, and that can be another app (app/named-app.mjs)
const srv=http.createServer((q,r)=>{const p=new URL(q.url,'http://x').pathname,mine=/sid=1/.test(q.headers.cookie||''),js=(o,c=200)=>{r.writeHead(c,{'content-type':'application/json'});r.end(JSON.stringify(o))};
 if(p==='/'){seen.push(/aqeelos[\w-]*\/(\d+\.\d+\.\d+)/i.exec(q.headers['user-agent']||'')?.[1]||'?');r.writeHead(200,{'content-type':'text/html','set-cookie':'sid=1; Path=/; HttpOnly'});
  return r.end('<!doctype html><title>aqeelOS</title><script>let ok=false;window.aqQuiet=()=>ok;setInterval(()=>fetch("/quiet").then(r=>r.json()).then(j=>{ok=j.quiet}),500)</script>')}
 if(p==='/quiet')return js({quiet});if(p==='/install-ping')return js({id:'e2e'});
 if(p==='/ui/code/app-version')return mine?js({mac:V,windows:V}):js({},401);
 if(/^\/ui\/code\/download\/(mac|windows)$/.test(p)){if(!mine||!/\bElectron\//.test(q.headers['user-agent']||'')){refused++;return js({},401)}r.writeHead(302,{location:'/file'});return r.end()}
 if(p==='/file'){r.writeHead(200,{'content-type':'application/octet-stream','content-length':statSync(newOne).size});return createReadStream(newOne).on('end',()=>sent++).pipe(r)}
 js({},404)});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));

const profile=mkdtempSync(path.join(os.tmpdir(),'aq-e2e-')),sha=createHash('sha256').update(readFileSync(newOne)).digest('hex'),read=f=>existsSync(path.join(profile,f))?readFileSync(path.join(profile,f),'utf8'):'';
writeFileSync(path.join(profile,'settings.json'),JSON.stringify({address:'http://127.0.0.1:'+srv.address().port}));writeFileSync(path.join(profile,'SHA256SUMS'),sha+'  '+(MAC?'aqeelOS.dmg':'aqeelOS-Setup.exe')+'\n');
const app=MAC?'/Applications/aqeelOS.app':path.join(process.env.LOCALAPPDATA,'Programs','aqeelos-desktop','aqeelOS.exe'),exe=MAC?app+'/Contents/MacOS/aqeelOS':app;
const version=()=>MAC?execFileSync('plutil',['-extract','CFBundleShortVersionString','raw','-o','-',app+'/Contents/Info.plist'],{encoding:'utf8'}).trim()
 :execFileSync('powershell',['-NoProfile','-Command','(Get-Item $env:F).VersionInfo.FileVersion'],{encoding:'utf8',env:{...process.env,F:app}}).trim();
// the app's own processes (not its helpers, not Code), with what they were started with
const lines=()=>(MAC?execFileSync('ps',['-axo','command='],{encoding:'utf8'}):execFileSync('powershell',['-NoProfile','-Command','Get-CimInstance Win32_Process -Filter "Name=\'aqeelOS.exe\'" | % CommandLine'],{encoding:'utf8'})).split(/\r?\n/).filter(l=>l.includes(exe)&&!l.includes('--type=')&&!l.includes('server.mjs'));

say('installing the old version');
if(MAC){const mnt=mkdtempSync(path.join(os.tmpdir(),'aq-mnt-'));execFileSync('hdiutil',['attach','-nobrowse','-readonly','-mountpoint',mnt,oldOne]);execFileSync('ditto',[mnt+'/aqeelOS.app',app]);execFileSync('hdiutil',['detach',mnt])}
else execFileSync(oldOne,['/S'],{timeout:300000});
const had=version();assert.notEqual(had,V);say('installed '+had);
mkdirSync(path.join(profile,'logs'),{recursive:true});
const child=spawn(exe,['--background'],{env:{...process.env,AQEELOS_TEST_PROFILE:profile},detached:true,stdio:['ignore','inherit','inherit']});child.unref();
try{
 await until('the old version to open its aqeelOS',()=>seen.includes(had),120);say('the old version is open, hidden');
 await until('the new version to be downloaded and checked',()=>sent&&existsSync(path.join(profile,'updates'))&&!existsSync(path.join(profile,'updates',(MAC?'aqeelOS.dmg':'aqeelOS-Setup.exe')+'.part')),240);say('downloaded');
 await wait(20000);assert.equal(version(),had,'somebody is using it: nothing may be installed');assert.ok(!seen.includes(V));say('still '+had+' while it is in use');
 quiet=true;await until('the new version to come back by itself',()=>seen.includes(V),180);say('the new version came back');
 assert.equal(version(),V);assert.ok(lines().some(l=>l.includes('--background')),'it was hidden, so it comes back hidden: '+lines().join(' | '));
 await until('Code to be the new one too',()=>read('code/.app-version').trim()===V,120);
 await until('the updates folder to be cleared',()=>!existsSync(path.join(profile,'updates'))&&!('update' in JSON.parse(read('settings.json')||'{"update":1}')),120);   // longer than all tries of tidy (update.cjs)
 assert.equal(sent,1,'downloaded once');assert.equal(refused,0);say('all good: '+had+' became '+V+' by itself')}
catch(e){console.error('seen',seen,'sent',sent,'refused',refused,'version',version(),'\n'+lines().join('\n')+'\nsettings '+read('settings.json'));console.error(e);process.exitCode=1}
finally{srv.closeAllConnections();srv.close();for(const _ of [1,2])try{if(MAC)execFileSync('pkill',['-f',exe]);else execFileSync('taskkill',['/F','/IM','aqeelOS.exe'])}catch{}setTimeout(()=>process.exit(),2000)}
