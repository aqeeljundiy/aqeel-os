// When the app puts a new version of itself in place, and how (28 Dec 2026, owner: "Make sure the app can auto update too").
// Until 1.0.9 it only asked: "Later" kept it silent until the next start, the app hardly ever starts anew because closing its
// window hides it, and on a Mac the new app had to be dragged in by hand. Now it goes in by itself when nobody would notice.
// main.cjs downloads and checks the installer; here is the moment (step), and the commands for each system.
const path=require('node:path'),fs=require('node:fs'),{execFile,spawn}=require('node:child_process'),{once}=require('node:events'),{setTimeout:wait}=require('node:timers/promises');
// Electron's fs takes the app.asar inside an app for a folder and cannot delete it: the old Mac app stayed behind, and would have stopped the
// next update (28 Dec 2026). original-fs is the plain one, and is there only inside Electron
const bare=(()=>{try{return require('original-fs')}catch{return fs}})(),clear=d=>bare.rmSync(d,{recursive:true,force:true});
// After an update Windows can still hold the installer for a moment, and one try left its 140 MB behind (seen on GitHub, 28 Dec 2026): so several
// tries over about a minute. done() forgets the update and comes only once the files are gone, so otherwise the next start tries again.
// still(): asked before every try, false once a newer version is being put there, which must stay. Gives back why the files stay, or ''
async function tidy({dir,still,done,remove=clear,waits=[0,2e3,5e3,10e3,20e3,30e3]}){let why='';for(const ms of waits){if(ms)await wait(ms);if(!still())return '';
 try{remove(dir);done();return ''}catch(e){why=e.message}}return why}
// ms, idle in seconds: how often it asks and looks, how long the computer must be untouched while the window is open, when it asks the person
const T={first:90e3,every:3*3600e3,look:60e3,idle:15*60,ask:24*3600e3,typed:3600e3,tries:2};

// 'install', 'ask' or 'wait'. s: page (true: aqeelOS says a restart loses nothing there, app/v3/fresh.js), shown (the window), idle (s),
// busy (Code runs something, true also while that is not known), tabs [{typed (when, or 0), sound}], downloads, tries, since, asked, now
function step(s){
 const quiet=s.page===true&&s.busy===false&&!s.downloads&&!(s.tabs||[]).some(t=>t.sound||t.typed&&s.now-t.typed<T.typed)&&(!s.shown||s.idle>=T.idle);
 if(quiet&&s.tries<T.tries)return 'install';
 // no quiet moment for a day, or it did not work twice: the person decides, once a day, and only while the window is there to see it
 return s.shown&&s.now-Math.max(s.asked||0,s.tries<T.tries?s.since:0)>=T.ask?'ask':'wait'}

// a command that outlives this app. On Windows a detached PowerShell does nothing at all (it gets no console, seen on 28 Dec 2026), and one
// that is not detached ends with the app: so cmd, with a console nobody sees, starts it and closes; what `start` started stays
async function launch(c){const p=spawn(c.cmd,c.args,{stdio:'ignore',windowsHide:true,...c.opts,env:{...process.env,...c.env}});
 if(c.opts.detached){await once(p,'spawn');return p.unref()}const [code]=await once(p,'exit');if(code)throw new Error(c.cmd+' ended with '+code)}
// Windows: the installer closes with the old version still in place when it fails, so this small waiter opens the app again either way.
// Names go in as environment variables: nothing in a path can become a command
const winBack=({pid,app,hidden})=>({cmd:'cmd.exe',opts:{windowsVerbatimArguments:true},args:['/d','/s','/c','"start "" /b powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -Command "'
 +'Wait-Process -Id $env:AQ_SETUP_PID -ErrorAction SilentlyContinue; if($env:AQ_HIDDEN){Start-Process -FilePath $env:AQ_APP -ArgumentList $env:AQ_HIDDEN}else{Start-Process -FilePath $env:AQ_APP}""'],
 env:{AQ_SETUP_PID:String(pid),AQ_APP:app,AQ_HIDDEN:hidden?'--background':''}});

// Mac: the app this program runs from, when it can be replaced where it is ('' for one opened from the disk image or moved aside by macOS)
const macApp=exe=>{const m=/^(.*?\.app)\/Contents\/MacOS\//.exec(exe);return m&&!/^\/Volumes\/|\/AppTranslocation\//.test(m[1])?m[1]:''};
const run=(cmd,args)=>new Promise((ok,no)=>execFile(cmd,args,{timeout:300000},(e,out,err)=>e?no(new Error(path.basename(cmd)+': '+String(err||e.message).trim().slice(0,200))):ok(String(out).trim())));
// the new app out of the disk image, whole and the version it should be, before the old one is touched
async function macUnpack({dmg,dir,version}){const mnt=path.join(dir,'disk'),neu=path.join(dir,'new.app');for(const f of [neu,path.join(dir,'old.app')])clear(f);fs.mkdirSync(mnt,{recursive:true});
 await run('/usr/bin/hdiutil',['attach','-nobrowse','-readonly','-noautoopen','-mountpoint',mnt,dmg]);
 try{const name=fs.readdirSync(mnt).find(f=>f.endsWith('.app'));if(!name)throw new Error('the disk image holds no app');await run('/usr/bin/ditto',[path.join(mnt,name),neu])}finally{await run('/usr/bin/hdiutil',['detach','-force',mnt]).catch(()=>{})}
 await run('/usr/bin/codesign',['--verify','--deep',neu]);
 const v=await run('/usr/bin/plutil',['-extract','CFBundleShortVersionString','raw','-o','-',path.join(neu,'Contents','Info.plist')]);
 if(v!==version)throw new Error('the disk image holds version '+v);return neu}
// once this program has ended: the old app aside, the new one in its place, or the old one back; then it opens again
const macSwap=({pid,app,neu,old,hidden,profile})=>({cmd:'/bin/sh',opts:{detached:true},args:['-c',
 'n=0; while kill -0 "$1" 2>/dev/null && [ $n -lt 120 ]; do sleep 0.5; n=$((n+1)); done\n'
 +'mv "$2" "$4" && { mv "$3" "$2" || mv "$4" "$2"; }\n'
 +'set -- "$2" "$5" "$6"\n'
 +'if [ -n "$3" ]; then open -n "$1" --env "AQEELOS_TEST_PROFILE=$3" --args ${2:+"$2"}; elif [ -n "$2" ]; then open -g "$1" --args "$2"; else open "$1"; fi',
 'aqeelos-update',String(pid),app,neu,old,hidden?'--background':'',profile||'']});
module.exports={T,step,clear,tidy,launch,winBack,macApp,macUnpack,macSwap};
