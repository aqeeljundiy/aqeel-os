// aqeelOS desktop app (Windows and Mac). Opens your aqeelOS in its own window and runs Code's engine on this
// computer. In Code's browser area it places a real browser: one native Chromium view per tab, drawn by the app
// (sharp, real cookies, history and sign-ins, kept per project in the project's .aqeelos/browser folder). Code's
// engine drives those tabs over the DevTools protocol, the same way it drives any Chrome, through a small control
// channel on 127.0.0.1 that only it knows the key to.
const {app,BrowserWindow,WebContentsView,session,ipcMain,shell,dialog,Tray,Menu,nativeTheme,powerMonitor}=require('electron');
const path=require('node:path'),fs=require('node:fs'),http=require('node:http'),crypto=require('node:crypto'),{spawn}=require('node:child_process');

// a connection that is dropped just as a request is written must not end the app (Node 24 on a Mac, see code/platform.mjs)
{const P=require('node:net').Socket.prototype,set=P.setTypeOfService;if(set)P.setTypeOfService=function(v){try{return set.call(this,v)}catch{return this}}}
const CODE_PORT=Number(process.env.CBA_PORT||4321);
const DEV=!app.isPackaged;
// a test run of a built app (AQEELOS_TEST_PROFILE=<folder>): its own settings folder, and it never registers itself to
// start at login or to open aqeelos:// links, so the app installed on that computer stays as it is
const TEST=process.env.AQEELOS_TEST_PROFILE||'';if(TEST)app.setPath('userData',path.resolve(TEST));
// Code's files: the repo (while developing) or a writable copy of the bundled files (so Code can update itself)
const BUNDLED=DEV?path.resolve(__dirname,'..'):path.join(process.resourcesPath,'code');
const CODE_DIR=DEV?BUNDLED:path.join(app.getPath('userData'),'code');
const read=(f,d)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'))}catch{return d}};
// the aqeelOS this app opens: nothing built in. First launch asks for it (setup.html); an app already paired keeps its address
const addr=require('./address.cjs');
const SETTINGS=path.join(app.getPath('userData'),'settings.json');
let HOME_URL=addr.savedAddress({settingsFile:SETTINGS,codeDir:CODE_DIR,bundled:BUNDLED});
if(HOME_URL&&!read(SETTINGS,{}).address)try{addr.saveSettings(SETTINGS,{address:HOME_URL})}catch{}
let brand=read(SETTINGS,{}).brand||{name:'aqeelOS',logo:'',owner:null};
const appName=()=>brand.name||'aqeelOS';

// one window only
if(!app.requestSingleInstanceLock()){app.quit()}
// the DevTools port Code's engine uses to drive the browser tabs (this computer only)
const DEBUG_PORT=9400+Math.floor(Math.random()*400);
app.commandLine.appendSwitch('remote-debugging-port',String(DEBUG_PORT));
app.commandLine.appendSwitch('remote-allow-origins','http://127.0.0.1:'+DEBUG_PORT);

let win=null,server=null;
const CTL_KEY=crypto.randomBytes(24).toString('hex');

// ---------- Code's engine ----------
// the bundled copy goes in on first run and after the app itself was updated (the mark holds the app version it
// came with); between those, Code updates itself and the mark stays
const MARK=path.join(CODE_DIR,'.app-version');
const stale=()=>!DEV&&!(fs.existsSync(path.join(CODE_DIR,'server.mjs'))&&(()=>{try{return fs.readFileSync(MARK,'utf8').trim()===app.getVersion()}catch{return false}})());
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// file by file, so a file the system still holds (antivirus, an engine just closing) is retried instead of ending the copy;
// the data folder is Code's own and never overwritten. The mark is written only when every file went in.
async function copyBundled(){fs.mkdirSync(CODE_DIR,{recursive:true});const failed=[];
 const walk=async rel=>{for(const e of fs.readdirSync(path.join(BUNDLED,rel),{withFileTypes:true})){const r=path.join(rel,e.name);if(/(^|[\\/])data([\\/]|$)/.test(r))continue;
  if(e.isDirectory()){fs.mkdirSync(path.join(CODE_DIR,r),{recursive:true});await walk(r);continue}if(!e.isFile())continue;
  for(let i=0;;i++){try{fs.copyFileSync(path.join(BUNDLED,r),path.join(CODE_DIR,r));break}catch(er){if(i>=8||!/EBUSY|EPERM|EACCES|ETXTBSY/.test(er.code||'')){failed.push(r+': '+er.message);break}await wait(250*(i+1))}}}};
 await walk('');if(failed.length){console.warn('Code copy left '+failed.length+' file(s) old; trying again next start:',failed.slice(0,5).join(' | '));return false}
 fs.writeFileSync(MARK,app.getVersion());return true}
const up=()=>new Promise(r=>{const q=http.get({host:'127.0.0.1',port:CODE_PORT,path:'/api/status?quick',timeout:1500},res=>{res.resume();r(res.statusCode===200)});q.on('error',()=>r(false));q.on('timeout',()=>{q.destroy();r(false)})});
const run=(cmd,args)=>new Promise(r=>require('node:child_process').execFile(cmd,args,{windowsHide:true,timeout:15000},(e,out)=>r(String(out||''))));
// the engine answering on CODE_PORT, when it runs from this app's Code folder (never some other program on that port)
async function enginePid(){const dir=CODE_DIR.toLowerCase();
 if(process.platform==='win32'){const out=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',`Get-NetTCPConnection -LocalPort ${CODE_PORT} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { "$_" + [char]9 + (Get-CimInstance Win32_Process -Filter "ProcessId=$_").CommandLine }`]);
  for(const l of out.split(/\r?\n/)){const [pid,cmd='']=l.split('\t');if(Number(pid)&&cmd.toLowerCase().includes(dir))return Number(pid)}return 0}
 for(const pid of (await run('lsof',['-nP','-iTCP:'+CODE_PORT,'-sTCP:LISTEN','-t'])).split(/\s+/).map(Number).filter(Boolean))if((await run('ps',['-o','command=','-p',String(pid)])).toLowerCase().includes(dir))return pid;
 return 0}
// an engine from the old version keeps its files open; it has no exit route of its own (its update route waits until idle), so it is ended
async function stopEngine(){if(server){const s=server;server=null;try{s.kill()}catch{}}
 else{const pid=await enginePid();if(!pid){console.warn('Code is running on port '+CODE_PORT+' but not from '+CODE_DIR+'; leaving it');return false}try{process.kill(pid)}catch(e){console.warn('could not stop the old Code:',e.message)}}
 for(let i=0;i<40&&await up();i++)await wait(250);await wait(500);return !(await up())}
let updating=false;
async function startCode(){const old=stale();if(await up()){if(!old)return;updating=true;try{if(!await stopEngine())return}finally{updating=false}}
 // right after an install the new files can still be held for a moment: a copy that did not finish is tried again 20 s later
 if(old){updating=true;let ok=false;try{ok=await copyBundled()}finally{updating=false}if(!ok)setTimeout(async()=>{if(!stale()||app.isQuitting)return;updating=true;try{await stopEngine()}finally{updating=false}startCode().then(attach).catch(()=>{})},20000)}
 server=spawn(process.execPath,[path.join(CODE_DIR,'server.mjs')],{cwd:CODE_DIR,env:{...process.env,ELECTRON_RUN_AS_NODE:'1',HUB_PORT:String(CODE_PORT),CBA_DESKTOP:'1',AQEELOS_ORIGINS:[process.env.AQEELOS_ORIGINS,HOME_URL].filter(Boolean).join(',')},stdio:'ignore',windowsHide:true});
 const me=server;me.on('exit',code=>{if(server===me)server=null;if(!app.isQuitting&&!updating&&!server)setTimeout(()=>startCode().then(attach).catch(()=>{}),code===0?500:3000)});   // updates exit with 0: start the new version
 for(let i=0;i<60&&!(await up());i++)await new Promise(r=>setTimeout(r,250))}
// tell Code's engine where the app's browser is (it then uses these tabs instead of a Chrome of its own)
async function attach(){try{const s=await getJson('/api/session');await postJson('/api/workspace/desktop-attach',{ctl:'http://127.0.0.1:'+ctlPort+'/'+CTL_KEY,debugPort:DEBUG_PORT},s.token)}catch(e){console.warn('attach:',e.message)}}
const getJson=p=>new Promise((res,rej)=>http.get({host:'127.0.0.1',port:CODE_PORT,path:p},r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>{try{res(JSON.parse(b))}catch(e){rej(e)}})}).on('error',rej));
const postJson=(p,body,token)=>new Promise((res,rej)=>{const q=http.request({host:'127.0.0.1',port:CODE_PORT,path:p,method:'POST',headers:{'content-type':'application/json','x-local-token':token}},r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>r.statusCode<300?res(b):rej(Error(b)))});q.on('error',rej);q.end(JSON.stringify(body))});

// ---------- the browser tabs ----------
const tabs=new Map();   // targetId -> {view, wc}
let active=null,profile=null,ses=null,downloads=null,frameRect=null,stageRect=null,shown=false;
function sessionFor(dir){let s;try{s=session.fromPath?session.fromPath(dir):null}catch{}if(!s)s=session.fromPartition('persist:code-'+crypto.createHash('sha1').update(dir).digest('hex').slice(0,16));
 // a plain Chrome to sites (Electron's own name left out of the user agent)
 s.setUserAgent(s.getUserAgent().replace(/\s(Electron|aqeelOS|aqeelos-desktop)\/\S+/gi,''));
 // microphone, camera, location and notifications: Code asks the person first in its own bar (see browser.mjs) and
 // remembers the answer per site in the project's browser-permissions.json; only a site the person said yes to gets
 // them here, everything else (and reading the clipboard) is refused, never granted silently
 s.setPermissionRequestHandler((wc,perm,cb,d)=>cb(sitePermit(wc,perm,d||{})));
 s.setPermissionCheckHandler((wc,perm,origin,d)=>sitePermit(wc,perm,{...(d||{}),requestingUrl:(d&&d.requestingUrl)||origin,mediaTypes:d&&d.mediaType?[d.mediaType]:undefined}));
 s.on('will-download',countDownload);
 s.on('will-download',(e,item)=>{if(!downloads)return;fs.mkdirSync(downloads,{recursive:true});let to=path.join(downloads,item.getFilename()),n=2;while(fs.existsSync(to)){const x=path.parse(item.getFilename());to=path.join(downloads,x.name+' ('+(n++)+')'+x.ext)}item.setSavePath(to)});
 return s}
function sitePermit(wc,perm,d){if(perm==='fullscreen'||perm==='clipboard-sanitized-write')return true;
 const kinds=perm==='media'?((d.mediaTypes&&d.mediaTypes.length?d.mediaTypes:['audio','video']).map(t=>t==='audio'?'audioCapture':t==='video'?'videoCapture':'').filter(Boolean)):perm==='geolocation'?['geolocation']:perm==='notifications'?['notifications']:null;
 if(!kinds||!kinds.length||!profile)return false;let origin='';try{origin=new URL(d.requestingUrl||(wc&&wc.getURL())||'').origin}catch{return false}
 const saved=read(path.join(path.dirname(profile),'browser-permissions.json'),{})[origin]||{};return kinds.every(k=>saved[k]==='granted')}
async function targetOf(wc){wc.debugger.attach('1.3');try{return (await wc.debugger.sendCommand('Target.getTargetInfo')).targetInfo.targetId}finally{try{wc.debugger.detach()}catch{}}}
async function newTab(url){if(!ses)ses=sessionFor(profile||path.join(app.getPath('userData'),'browser'));
 const view=new WebContentsView({webPreferences:{session:ses,contextIsolation:true,sandbox:true}});const wc=view.webContents;
 // links that would open a new window open in this tab (one view per tab, like Code's browser)
 wc.setWindowOpenHandler(({url:u})=>{wc.loadURL(u).catch(()=>{});return {action:'deny'}});
 win.contentView.addChildView(view);view.setVisible(false);const id=await targetOf(wc),t={view,wc,typed:0};tabs.set(id,t);
 wc.on('before-input-event',(e,i)=>{if(i.type==='keyDown')t.typed=Date.now()});wc.on('did-navigate',()=>{t.typed=0});   // words in a page's form: an update waits (update.cjs)

 await wc.loadURL(url&&url!=='about:blank'?url:'about:blank').catch(()=>{});if(!active)show(id);return id}
function show(id){if(!tabs.has(id))return;active=id;for(const [k,t] of tabs)t.view.setVisible(k===id&&shown);place()}
function close(id){const t=tabs.get(id);if(!t)return;tabs.delete(id);win.contentView.removeChildView(t.view);try{t.wc.close()}catch{}if(active===id){active=null;const next=[...tabs.keys()][0];if(next)show(next)}}
function closeAll(){for(const id of [...tabs.keys()])close(id)}
// where the tab goes: Code's browser area, inside Code's frame, inside aqeelOS
function place(){const t=active&&tabs.get(active);if(!t)return;if(!shown||!stageRect||!frameRect){t.view.setVisible(false);return}
 // DOM rectangles and overlays are CSS pixels. WebContentsView uses window units even after Cmd +/-.
 const fx=frameRect.x,fy=frameRect.y,b={x:fx+stageRect.x,y:fy+stageRect.y,width:stageRect.width,height:stageRect.height};
 const hit=o=>o.width>0&&o.height>0&&o.x<b.x+b.width&&o.x+o.width>b.x&&o.y<b.y+b.height&&o.y+o.height>b.y;
 const covered=(frameRect.overlays||[]).some(hit)||(stageRect.overlays||[]).some(o=>hit({...o,x:o.x+fx,y:o.y+fy}));
 const px=n=>Math.round(n*win.webContents.getZoomFactor()),radius=px(stageRect.radius||0);
 if(t.radius!==radius){t.radius=radius;try{t.view.setBorderRadius(radius)}catch{}}
 t.view.setVisible(!covered);move(t,{x:px(b.x),y:px(b.y),width:px(b.x+b.width)-px(b.x),height:px(b.y+b.height)-px(b.y)})}
// a size switch (Desktop, Tablet, Mobile…) glides to the new bounds; small changes (dragging the window) follow at once
function move(t,b){const from=t.bounds,same=from&&from.x===b.x&&from.y===b.y&&from.width===b.width&&from.height===b.height;if(same)return;
 const big=from&&(Math.abs(from.width-b.width)>from.width*.08||Math.abs(from.height-b.height)>from.height*.08);clearTimeout(t.tween);t.bounds=b;
 if(!big||!t.view.getVisible?.()){t.view.setBounds(b);return}
 const start=Date.now(),cur=t.view.getBounds(),ease=k=>1-Math.pow(1-k,3),lerp=(a,z,k)=>Math.round(a+(z-a)*k);
 const step=()=>{const k=Math.min(1,(Date.now()-start)/240),e=ease(k);t.view.setBounds({x:lerp(cur.x,b.x,e),y:lerp(cur.y,b.y,e),width:lerp(cur.width,b.width,e),height:lerp(cur.height,b.height,e)});if(k<1)t.tween=setTimeout(step,12)};step()}
ipcMain.on('aq:frame',(e,r)=>{frameRect=r&&r.visible?r:null;if(!frameRect){for(const t of tabs.values())t.view.setVisible(false);return}place()});                       // aqeelOS: where Code's frame is in the window
ipcMain.on('aq:stage',(e,r)=>{stageRect=r&&r.width>0?r:null;shown=Boolean(r&&r.visible);for(const [k,t] of tabs)t.view.setVisible(k===active&&shown);place()});   // Code: its browser area
ipcMain.handle('aq:info',()=>({desktop:true,platform:process.platform,version:app.getVersion()}));

// the control channel for Code's engine: profile, tabs (127.0.0.1, with the key)
let ctlPort=0;
const ctl=http.createServer(async(req,res)=>{const send=(c,o)=>{res.writeHead(c,{'content-type':'application/json'});res.end(JSON.stringify(o))};
 if(!req.url.startsWith('/'+CTL_KEY+'/'))return send(403,{error:'no'});const route=req.url.slice(CTL_KEY.length+2);let b='';for await(const c of req)b+=c;let d={};try{d=JSON.parse(b||'{}')}catch{}
 try{if(route==='info')return send(200,{port:DEBUG_PORT,tabs:[...tabs.keys()],active});
  if(route==='debug'){const t=active&&tabs.get(active);return send(200,{shown,stageRect,frameRect,active,bounds:t?.view.getBounds(),visible:t?.view.getVisible?.(),url:t?.wc.getURL()})}
  if(route==='profile'){downloads=d.downloads||downloads;if(d.dir&&d.dir!==profile){closeAll();profile=d.dir;fs.mkdirSync(profile,{recursive:true});ses=sessionFor(profile)}return send(200,{ok:true})}
  if(route==='new'){const id=await newTab(d.url);return send(200,{id})}
  if(route==='show'){show(d.id);return send(200,{ok:true})}
  if(route==='close'){close(d.id);return send(200,{ok:true})}
  return send(404,{error:'Unknown.'})}catch(e){return send(500,{error:e.message})}});

// ---------- the window ----------
// started at login with --background: the window is made but stays hidden until you open aqeelOS (Start menu, Dock or tray)
const BACKGROUND=process.argv.includes('--background');
async function open(){win=new BrowserWindow({width:1440,height:920,show:!BACKGROUND&&!!HOME_URL,minWidth:900,minHeight:600,title:appName(),backgroundColor:!HOME_URL&&nativeTheme.shouldUseDarkColors?'#0e1015':'#ffffff',autoHideMenuBar:true,
  icon:path.join(BUNDLED,'assets',process.platform==='win32'?'icon.ico':'icon-512.png'),
  webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegrationInSubFrames:false,sandbox:true,additionalArguments:['--cba-port='+CODE_PORT]}});
 win.webContents.setWindowOpenHandler(({url})=>{if(/^https?:/.test(url))shell.openExternal(url);return {action:'deny'}});
 win.on('resize',place);
 win.webContents.on('did-start-navigation',(e,url,inPlace,main)=>{if(main&&!inPlace){frameRect=stageRect=null;shown=false;place()}});
 // closing the window keeps aqeelOS running in the background (Code keeps working for agents and other browsers); Quit is in the tray
 win.on('close',e=>{if(!app.isQuitting){e.preventDefault();win.hide()}});
 // the saved aqeelOS does not answer (moved, typo, offline at first start): the address screen says so
 win.webContents.on('did-fail-load',(e,code,desc,url,main)=>{if(main&&code!==-3&&HOME_URL&&String(url).startsWith(HOME_URL))showSetup({why:'Could not open '+HOME_URL+'. Check the address or your connection.'})});
 win.webContents.on('did-finish-load',()=>{if(HOME_URL&&win.webContents.getURL().startsWith(HOME_URL))refreshBrand()});
 win.webContents.on('page-title-updated',e=>{e.preventDefault();win.setTitle(appName())});
 if(HOME_URL)await win.loadURL(HOME_URL+'/#/code/code').catch(()=>{});else await showSetup()}

// ---------- your aqeelOS address ----------
let setupWhy='',setupFrom='';
async function showSetup({why='',change=false}={}){if(!win)return;setupWhy=why;setupFrom=change?(win.webContents.getURL()||''):'';
 await win.loadFile(path.join(__dirname,'setup.html')).catch(()=>{});if(!BACKGROUND||change||why)showWin()}
// the install's name and logo, kept for the next start (window title, tray, the address screen)
async function refreshBrand(){if(!HOME_URL)return;const b=await addr.brandOf(HOME_URL);brand=b;try{addr.saveSettings(SETTINGS,{brand:b})}catch{}
 if(win)win.setTitle(appName());if(tray){tray.setToolTip(appName());tray.setContextMenu(trayMenu())}}
ipcMain.handle('aq:setup-state',()=>({current:setupFrom?HOME_URL:'',brand:setupFrom?brand:null,why:setupWhy}));
ipcMain.handle('aq:setup-check',(e,u)=>addr.checkAddress(u));
ipcMain.handle('aq:setup-cancel',async()=>{if(HOME_URL)await win.loadURL(setupFrom&&setupFrom.startsWith(HOME_URL)?setupFrom:HOME_URL+'/#/code/code').catch(()=>{})});
ipcMain.handle('aq:setup-use',async(e,u)=>{const r=await addr.checkAddress(u);if(!r.ok)return {error:r.why};
 const changed=r.url!==HOME_URL;HOME_URL=r.url;brand=r.brand||brand;addr.saveSettings(SETTINGS,{address:HOME_URL,brand});
 // Code's key belongs to the old aqeelOS: it is unpaired and started again so it accepts the new address; the page pairs it again
 if(changed){addr.forgetLink(CODE_DIR);updating=true;try{await stopEngine()}finally{updating=false}startCode().then(attach).catch(er=>console.warn('Code:',er.message))}
 setupFrom='';setupWhy='';win.setTitle(appName());if(tray){tray.setToolTip(appName());tray.setContextMenu(trayMenu())}
 await win.loadURL(HOME_URL+'/#/code/code').catch(()=>{});return {ok:true}});
const changeAddress=()=>showSetup({change:true});

app.whenReady().then(async()=>{await new Promise(r=>ctl.listen(0,'127.0.0.1',()=>{ctlPort=ctl.address().port;if(DEV)console.log('control: http://127.0.0.1:'+ctlPort+'/'+CTL_KEY+'/');r()}));
 if(!DEV&&!TEST)app.setLoginItemSettings({openAtLogin:true,args:['--background']});makeTray();
 // A saved address lets the local engine start while the remote window loads. Keep first-time setup in order.
 const engine=async()=>{try{await startCode();await attach()}catch(e){dialog.showErrorBox(appName(),'Code could not start: '+e.message)}};
 if(HOME_URL)await Promise.all([open(),engine()]);else{await open();await engine()}});
const showWin=()=>{if(!win)return;if(win.isMinimized())win.restore();win.show();win.focus()};
// aqeelos://code links (from the website when Code is opened in a normal browser) bring this app forward on Code
if(!DEV&&!TEST)app.setAsDefaultProtocolClient('aqeelos');
const openLink=u=>{showWin();if(win&&/^aqeelos:\/\/code/i.test(String(u||'')))win.webContents.executeJavaScript("location.hash='#/code/code'").catch(()=>{})};
app.on('second-instance',(e,argv)=>openLink(argv.find(x=>/^aqeelos:/i.test(x))));app.on('open-url',(e,u)=>{e.preventDefault();openLink(u)});app.on('activate',showWin);
let tray=null;
const trayMenu=()=>Menu.buildFromTemplate([{label:'Open '+appName(),click:showWin},...(process.platform==='darwin'?[]:[{label:'Change aqeelOS address…',click:changeAddress}]),{type:'separator'},{label:appName()+' '+app.getVersion(),enabled:false},{label:'Check for updates',click:checkNow},{type:'separator'},{label:'Quit '+appName(),click:()=>{app.isQuitting=true;app.quit()}}]);
function makeTray(){try{tray=new Tray(path.join(BUNDLED,'assets',process.platform==='win32'?'icon.ico':process.platform==='darwin'?'trayTemplate.png':'icon-180.png'));tray.setToolTip(appName());
 tray.setContextMenu(trayMenu());tray.on('click',showWin)}catch(e){console.warn('tray:',e.message)}}
app.on('before-quit',()=>{app.isQuitting=true;try{server?.kill()}catch{}});
app.on('window-all-closed',()=>app.quit());

// ---------- the basics of a desktop app: keyboard shortcuts and a right-click menu ----------
app.whenReady().then(()=>{
 Menu.setApplicationMenu(Menu.buildFromTemplate([
  ...(process.platform==='darwin'?[{label:app.name,submenu:[{role:'about'},{label:'Check for updates…',click:()=>checkNow()},{type:'separator'},{label:'Change aqeelOS address…',click:()=>changeAddress()},{type:'separator'},{role:'hide'},{role:'hideOthers'},{role:'unhide'},{type:'separator'},{role:'quit'}]}]
   :[{label:'File',submenu:[{label:'Change aqeelOS address…',click:()=>changeAddress()},{label:'Check for updates…',click:()=>checkNow()},{type:'separator'},{label:'Quit',click:()=>{app.isQuitting=true;app.quit()}}]}]),
  {label:'Edit',submenu:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'pasteAndMatchStyle'},{role:'selectAll'}]},
  {label:'View',submenu:[{role:'reload'},...(process.platform==='darwin'?[]:[{role:'forceReload'}]),{type:'separator'},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{type:'separator'},{role:'togglefullscreen'},...(process.platform==='darwin'?[]:[{role:'toggleDevTools'}])]},
  {role:'windowMenu'}]));
 const menuFor=(wc,p,inTab)=>{const items=[];
  if(p.linkURL&&/^https?:\/\//i.test(p.linkURL)){items.push({label:'Open link in your browser',click:()=>shell.openExternal(p.linkURL)},{label:'Copy link',click:()=>require('electron').clipboard.writeText(p.linkURL)},{type:'separator'})}
  if(p.isEditable)items.push({role:'undo',enabled:p.editFlags.canUndo},{role:'redo',enabled:p.editFlags.canRedo},{type:'separator'},{role:'cut',enabled:p.editFlags.canCut},{role:'copy',enabled:p.editFlags.canCopy},{role:'paste',enabled:p.editFlags.canPaste},{role:'selectAll'});
  else if(p.selectionText)items.push({role:'copy'},{role:'selectAll'});
  if(inTab){if(items.length)items.push({type:'separator'});items.push({label:'Back',enabled:wc.navigationHistory.canGoBack(),click:()=>wc.navigationHistory.goBack()},{label:'Forward',enabled:wc.navigationHistory.canGoForward(),click:()=>wc.navigationHistory.goForward()},{label:'Reload',click:()=>wc.reload()})}
  if(items.length)Menu.buildFromTemplate(items).popup()};
 app.on('web-contents-created',(e,wc)=>wc.on('context-menu',(ev,p)=>menuFor(wc,p,[...tabs.values()].some(t=>t.wc===wc))));
});

// ---------- the app updates itself: aqeelOS says which version is current; the installer comes with your sign-in ----------
const newer=(a,b)=>{const x=String(a).split('.').map(Number),y=String(b).split('.').map(Number);for(let i=0;i<3;i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)>(y[i]||0)}return false};
// what build.mjs stamped into the app (aqeelos.json next to the bundled Code): where its releases live
const stamped=()=>{try{return JSON.parse(fs.readFileSync(path.join(BUNDLED,'aqeelos.json'),'utf8')).aqeelos||{}}catch{return {}}};
// A new version is downloaded and checked at once and waits in the updates folder; it goes in when a restart loses nobody anything
// (update.cjs says when) and the app comes back the way it was, hidden or open. settings.json "update" remembers it over a restart.
const upd=require('./update.cjs'),{T}=upd,UPDATES=path.join(app.getPath('userData'),'updates'),PC=process.platform==='darwin'?'mac':'windows';
if(TEST)Object.assign(T,{first:3e3,look:2e3,idle:0});   // the test of a whole update (update-e2e.mjs)
const memo=p=>{const u={...read(SETTINGS,{}).update,...p};if(p)addr.saveSettings(SETTINGS,{update:u});return u};
let ready=null,fetching=false,asking=false,installing=false,asap=false,codeOff=0,downloading=0;
const countDownload=(e,item)=>{downloading++;item.once('done',()=>downloading--)};
async function wanted(){if(DEV||!win||!HOME_URL||!win.webContents.getURL().startsWith(HOME_URL))return '';
 const v=await win.webContents.executeJavaScript("fetch('/ui/code/app-version',{headers:{'x-hui':'1'},credentials:'same-origin'}).then(r=>r.ok?r.json():{}).catch(()=>({}))");return String(v?.[PC]||'')}
async function checkAppUpdate(){if(fetching)return;fetching=true;let why='';try{
 const want=await wanted();if(!want||!newer(want,app.getVersion())||ready?.version===want)return;
 const name=PC==='mac'?'aqeelOS.dmg':'aqeelOS-Setup.exe',to=path.join(UPDATES,name);
 if(memo().version!==want){upd.clear(UPDATES);memo({version:want,since:Date.now(),tries:0,asked:0})}
 if(!fs.existsSync(to)){fs.mkdirSync(UPDATES,{recursive:true});const r=await win.webContents.session.fetch(HOME_URL+'/ui/code/download/'+PC);if(!r.ok||!r.body)throw new Error('the download answered '+r.status);
  await require('node:stream/promises').pipeline(require('node:stream').Readable.fromWeb(r.body),fs.createWriteStream(to+'.part'));fs.renameSync(to+'.part',to)}
 // run only what matches the release's own checksum, read from GitHub, not from the server (update-check.cjs)
 const check=require('./update-check.cjs'),chk=await check.verifyUpdate({file:to,name,version:want,releases:stamped().releases,get:async u=>{if(TEST)return fs.readFileSync(path.join(app.getPath('userData'),'SHA256SUMS'),'utf8');const r=await fetch(u,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('HTTP '+r.status);return r.text()}});
 if(!chk.ok){fs.rm(to,{force:true},()=>{});why=chk.why;return}
 ready={version:want,file:to,sha:await check.fileSha256(to)}}catch(e){why=e.message}
 finally{fetching=false;if(why)console.warn('app update:',why);if(asap){asap=false;if(ready)void askUpdate();else dialog.showErrorBox(appName(),'The update did not download: '+(why||'no answer')+'. Try again later.')}}}
// is Code working? true also for a Code too old to say so; one that gives no answer three times in a row runs nothing
async function codeBusy(){const s=await fetch('http://127.0.0.1:'+CODE_PORT+'/api/status?quick',{signal:AbortSignal.timeout(5000)}).then(r=>r.json()).catch(()=>null);codeOff=s?0:codeOff+1;return s?s.busy!==false:codeOff<3}
async function lookForAMoment(){if(!ready||asking||installing)return;const u=memo(),busy=await codeBusy(),page=await win.webContents.executeJavaScript('window.aqQuiet?window.aqQuiet():null').catch(()=>null);
 const what=upd.step({page,busy,shown:win.isVisible()&&!win.isMinimized(),idle:powerMonitor.getSystemIdleTime(),tabs:[...tabs.values()].map(t=>({typed:t.typed,sound:t.wc.isCurrentlyAudible()})),downloads:downloading,tries:PC==='mac'&&!upd.macApp(process.execPath)?T.tries:u.tries||0,since:u.since||0,asked:u.asked||0,now:Date.now()});
 if(what==='install')await install();else if(what==='ask')await askUpdate()}
async function install(byHand){if(!ready||installing)return '';installing=true;const {version,file:to,sha}=ready,hidden=!win.isVisible();memo({tries:(memo().tries||0)+1});
 try{if(await require('./update-check.cjs').fileSha256(to)!==sha)throw new Error('the download changed on this computer');
  if(process.platform==='win32'){const p=spawn(to,['/S','--updated'],{detached:true,stdio:'ignore'});await require('node:events').once(p,'spawn');p.unref();await upd.launch(upd.winBack({pid:p.pid,app:process.execPath,hidden}))}
  else if(byHand){await shell.openPath(to);installing=false;return ''}
  else{const neu=await upd.macUnpack({dmg:to,dir:UPDATES,version});await upd.launch(upd.macSwap({pid:process.pid,app:upd.macApp(process.execPath),neu,old:path.join(UPDATES,'old.app'),hidden,profile:TEST}))}
  app.isQuitting=true;app.quit();return ''}
 catch(e){console.warn('app update:',e.message);installing=false;ready=null;fs.rm(to,{force:true},()=>{});return e.message}}
async function askUpdate(){if(!ready||asking)return;asking=true;try{
 const byHand=PC==='mac'&&(!upd.macApp(process.execPath)||(memo().tries||0)>=T.tries),busy=await codeBusy();
 const r=await dialog.showMessageBox(win,{type:'info',buttons:[byHand?'Open the installer':'Restart and update','Later'],defaultId:0,cancelId:1,title:appName(),message:appName()+' '+ready.version+' is ready',
  detail:byHand?'Drag aqeelOS into Applications and replace the old one. Your projects and chats stay as they are.':(busy?'Code is still working, and a restart stops that. ':'')+'It takes about a minute. Your projects and chats stay as they are.'});
 memo({asked:Date.now()});if(r.response!==0)return;const why=await install(byHand);if(why)dialog.showErrorBox(appName(),'The update was not installed: '+why+'. Try again later.')}finally{asking=false}}
// "Check for updates" in the menus: always an answer
async function checkNow(){showWin();const v=app.getVersion(),want=await wanted().catch(()=>''),say=(message,detail)=>dialog.showMessageBox(win,{type:'info',buttons:['OK'],title:appName(),message,detail});
 if(!want&&!DEV)return say('Could not check for updates','Sign in to '+appName()+' first, then check again.');
 if(!want||!newer(want,v))return say(appName()+' '+v+' is the newest version');
 if(ready?.version===want)return askUpdate();
 asap=true;void checkAppUpdate();return say(appName()+' '+want+' is downloading','You can keep working. It asks to restart when it is ready.')}
app.whenReady().then(()=>{const u=memo();if(u.version&&!newer(u.version,app.getVersion()))void upd.tidy({dir:UPDATES,still:()=>memo().version===u.version,done:()=>addr.saveSettings(SETTINGS,{update:undefined})}).then(why=>why&&console.warn('app update: the old files stay until the next start:',why));
 session.defaultSession.on('will-download',countDownload);setInterval(()=>lookForAMoment().catch(e=>console.warn('app update:',e.message)),T.look)});
app.whenReady().then(()=>{setTimeout(checkAppUpdate,T.first);setInterval(checkAppUpdate,T.every)});
