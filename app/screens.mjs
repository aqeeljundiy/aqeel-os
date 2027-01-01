// One screen per agent. Each Hermes agent (profile) gets its own "Bot Desktop": a virtual display that
// Hermes starts the first time the agent opens a browser and stops again after it sits idle.
// Agents that browse through AdsPower (browser.cdp_url → the bridge on :9333) stay on the shared :99 screen.
// This module reports each agent's screen, starts/stops it on request, keeps every agent's settings right,
// and connects the viewer's WebSocket to the right screen's private Unix socket (app/screen-link.mjs).
import {execFile} from 'node:child_process';
import {readFile,readdir,mkdir,stat,lstat,realpath,utimes} from 'node:fs/promises';
import {connect} from 'node:net';
import {homedir} from 'node:os';
import path from 'node:path';
import {acceptWs,pipeWs} from './screen-link.mjs';
import {setKey,agentNames,LIVE_APP} from './agentops.mjs';

const HOME=homedir();
const HERMES_HOME=process.env.HERMES_HOME||path.join(HOME,'.hermes');
const AGENT_SRC=path.join(HERMES_HOME,'hermes-agent');
const WORKSPACES=path.join(HOME,'workspaces');
const SHARED={host:'127.0.0.1',port:5900};   // x11vnc of the shared :99 screen (AdsPower), behind the box's local firewall
const NAME=/^[a-z0-9][a-z0-9_-]{0,63}$/;
const run=(cmd,args,env={},timeout=60000)=>new Promise(res=>execFile(cmd,args,{env:{...process.env,...env},timeout,maxBuffer:4e6,cwd:HOME},(err,stdout,stderr)=>res({ok:!err,out:String(stdout||''),err:String(stderr||err?.message||'')})));

export function createScreens({keepOn=()=>false,wake=async()=>false,tickets=null,recheckMs=60000,hermesHome=HERMES_HOME,workspaces=WORKSPACES}={}){   // keepOn(agent): something runs on its screen (its own AdsPower), so it is never stopped as idle
 const homeOf=a=>a==='default'?hermesHome:path.join(hermesHome,'profiles',a);
 const sockOf=a=>path.join(homeOf(a),'bot-desktop','rfb.sock');
 const agents=async()=>(await agentNames()).filter(n=>NAME.test(n));
 async function valid(a){if(!NAME.test(a||''))return false;try{return (await stat(homeOf(a))).isDirectory()}catch{return false}}
 const config=a=>readFile(path.join(homeOf(a),'config.yaml'),'utf8').catch(()=>'');
 const shared=async a=>/cdp_url:\s*['"]?http:\/\/127\.0\.0\.1:9333/.test(await config(a));
 // an agent with its own Linux user: the box's root startup keeps its screen running (aqeelOS only watches it)
 const ownUser=async a=>/ssh_user:\s*['"]?ag-/.test(await config(a));
 // Running = the launcher process is alive and the socket exists. Never probe the socket itself: Xvnc counts
 // every connect-and-close as a failed login and soon blacklists the screen for all viewers.
 // an agent with its own Linux user runs its screen as that user: asking about its process then says "not yours" (EPERM), which still means it runs
 async function alive(a){try{const pid=parseInt(await readFile(path.join(homeOf(a),'bot-desktop','launcher.pid'),'utf8'));if(!pid)return false;try{process.kill(pid,0)}catch(e){if(e.code!=='EPERM')return false}await stat(sockOf(a));return true}catch{return false}}

 // Hermes' own Python (the gateway's venv), found from the running gateway so a Hermes update keeps working.
 let py=null;
 async function python(){
  if(py)return py;
  try{for(const pid of await readdir('/proc')){if(!/^\d+$/.test(pid))continue;const maps=await readFile(`/proc/${pid}/maps`,'utf8').catch(()=>'');const m=/\/\S+\/venv\/lib\/python[\d.]+\/site-packages/.exec(maps);if(m&&m[0].startsWith(HERMES_HOME)){py=m[0].replace(/\/lib\/python[\d.]+\/site-packages$/,'/bin/python');return py}}}catch{}
  return null}
 async function runtime(a,call){
  const bin=await python();if(!bin)throw new Error('The aqeelOS engine is not running on the box.');
  const code=`import sys,json,dataclasses;sys.path.insert(0,${JSON.stringify(AGENT_SRC)})\nfrom tools.bot_desktop import runtime\nr=runtime.${call}\nprint(json.dumps(dataclasses.asdict(r) if dataclasses.is_dataclass(r) else r))`;
  const r=await run(bin,['-c',code],{HERMES_HOME:homeOf(a)},60000);
  const last=r.out.trim().split('\n').pop();try{return JSON.parse(last)}catch{throw new Error((r.err.trim().split('\n').pop())||'The screen did not respond.')}}

 // Until the desktop packages are on the box (Xvnc + Xfce), every agent stays on the shared screen.
 let pk={t:0,ok:false};
 async function desktopsReady(){if(Date.now()-pk.t<60000)return pk.ok;const r=await run('sh',['-c','command -v Xvnc && (command -v xfdesktop || command -v fluxbox)'],{},5000);pk={t:Date.now(),ok:r.ok};return pk.ok}
 async function status(a){
  if(await shared(a))return {agent:a,kind:'shared',running:true,note:'Browses through AdsPower on the shared screen.'};
  if(!await desktopsReady())return {agent:a,kind:'shared',running:true,note:'Own screens need the desktop packages on the box.'};
  const running=await alive(a);let idle=null;
  try{idle=Math.round((Date.now()-(await stat(path.join(homeOf(a),'bot-desktop','activity'))).mtimeMs)/60000)}catch{}
  const own=await ownUser(a),asleep=own&&!running&&!!await stat(path.join(homeOf(a),'bot-desktop','asleep')).catch(()=>null);
  // a wake in progress (scripts/agent-users.sh writes bot-desktop/waking when it is asked, removes it when Chrome answers): the view shows 'Waking the browser…'
  const wk=own?await stat(path.join(homeOf(a),'bot-desktop','waking')).catch(()=>null):null,waking=!!wk&&Date.now()-wk.mtimeMs<120000;
  return {agent:a,kind:'desktop',running,idle_minutes:running?idle:null,...(own?{managed:true,asleep,waking,note:waking?'Waking the browser…':asleep?'Asleep after sitting unused; it wakes when the agent browses or someone opens it.':'Runs as this agent’s own user; it sleeps after sitting unused.'}:{})}}

 // Every agent: its screen starts itself when it browses and stops after 15 idle minutes, and its
 // terminal starts in its own folder (~/workspaces/<agent>). Only fills in what is not set yet.
 const busy=new Map();
 const ensure=a=>{if(!busy.has(a))busy.set(a,ensureNow(a).finally(()=>busy.delete(a)));return busy.get(a)};
 async function ensureNow(a){
  const c=await config(a);if(!c)return;const set=async(k,v)=>{const r=await setKey(a,k,String(v));if(!r.ok)throw new Error(k+': '+r.err)};
  if(!/^bot_desktop:/m.test(c)){await set('bot_desktop.auto_start','true');await set('bot_desktop.idle_stop_minutes','15')}
  const dir=path.join(WORKSPACES,a);await mkdir(dir,{recursive:true}).catch(()=>{});
  const cwd=(/^terminal:[\s\S]*?\n\s+cwd:\s*['"]?([^'"\n#]+)/m.exec(c)||[])[1]?.trim();
  if(!cwd||cwd==='.'||(cwd.startsWith(WORKSPACES+'/')&&cwd!==dir))await set('terminal.cwd',dir)}  // a clone keeps the source's folder otherwise
 const ensureAll=async()=>{for(const a of await agents())await ensure(a).catch(()=>{})};

 /* ---------- the viewer's connection: the app itself, straight to the screen's private socket (app/screen-link.mjs, AUD-15) ---------- */
 // 13 Nov 2026: no websockify any more. It listened on 127.0.0.1:<random port> with no password, so while anyone watched (and a
 // minute after) every user on the box could open that agent's screen through it. Watching counts as using the screen, so it is
 // not stopped as idle while someone has it open.
 const watching=new Map(),controls=new Set();   // a control connection suppresses automatic focus until Done or disconnect
 // Test browsers and copies of another install can have the same directory suffix. Only our own profiles count.
 async function ownsProfile(agent,dir){
  if(!NAME.test(agent))return false;
  const expected=[path.join(workspaces,agent,'.browser'),path.join(homeOf(agent),'bot-desktop','browser-profile')];
  if(expected.includes(dir))return true;
  const actual=await realpath(dir).catch(()=>null);
  return !!actual&&(await Promise.all(expected.map(d=>realpath(d).catch(()=>null)))).includes(actual)}
 async function mayFollow(agent){
  if(!NAME.test(agent)||[...controls].some(c=>c.agent===agent))return false;
  try{return JSON.parse(await readFile(path.join(homeOf(agent),'bot-desktop','lease.json'),'utf8')).holder!=='human'}
  catch(e){return e.code==='ENOENT'}}
 // an own-user agent's screen that sleeps (OPS-4, 11 Nov 2026) is woken and waited for (up to 30 s)
 async function woken(a){if(await alive(a))return true;if(!await ownUser(a)||!await wake(a))return false;for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,500));if(await alive(a))return true}return false}
 // still(): the viewer's rights, looked at again every minute (false closes the connection)
 async function upgrade(req,sock,headBuf,agent,isAdmin=false,still=async()=>true){
  let target=SHARED,own=false;
  if(agent&&await valid(agent)&&!await shared(agent)&&await desktopsReady()){if(!await woken(agent)){sock.end('HTTP/1.1 503 Service Unavailable\r\n\r\n');return}target={path:sockOf(agent)};own=true}
  // the shared screen (AdsPower, and agents that use it) is for admins only, whichever agent was asked for
  if(!own&&!isAdmin){sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');return}
  if(sock.destroyed||!acceptWs(req,sock))return;
  if(own)watching.set(agent,(watching.get(agent)||0)+1);
  const viewer={agent};
  if(own&&new URL(req.url,'http://local').searchParams.get('control')==='1')controls.add(viewer);
  const act=path.join(homeOf(agent||'default'),'bot-desktop','activity');
  const tick=setInterval(async()=>{if(own){const t=new Date();utimes(act,t,t).catch(()=>{})}if(!await still().catch(()=>false))end(1008)},recheckMs);
  const end=pipeWs(sock,connect(target),headBuf,()=>{clearInterval(tick);controls.delete(viewer);if(own)watching.set(agent,Math.max(0,(watching.get(agent)||1)-1))})}

 // DISPLAY and XAUTHORITY of a running agent screen, strictly validated so an agent-writable env file cannot inject PATH/LD_PRELOAD (P0-1).
 const dispOnly=e=>({...(e?.DISPLAY?{DISPLAY:e.DISPLAY}:{}),...(e?.XAUTHORITY?{XAUTHORITY:e.XAUTHORITY}:{})});
 async function displayEnv(a){const t=await readFile(path.join(homeOf(a),'bot-desktop','env'),'utf8').catch(()=>'');const e={};
  const roots=[path.join(homeOf(a),'bot-desktop'),path.join(workspaces,a,'.screen')];
  for(const l of t.split('\n')){const m=/^(?:export\s+)?(DISPLAY|XAUTHORITY)=['"]?(.*?)['"]?$/.exec(l.trim());if(!m)continue;
   const [,k,v]=m;
   if(k==='DISPLAY'){if(/^:\d+(?:\.\d+)?$/.test(v))e.DISPLAY=v}
   else if(k==='XAUTHORITY'&&v&&!v.includes('\0')&&path.isAbsolute(v)&&!v.split(/[\\/]/).includes('..')){
    const st=await lstat(v).catch(()=>null);if(!st||!st.isFile()||st.isSymbolicLink())continue;
    const rv=await realpath(v).catch(()=>null);if(!rv)continue;
    for(const r of roots){const rr=await realpath(r).catch(()=>path.resolve(r));const rel=path.relative(rr,rv);if(rel&&!rel.startsWith('..')&&!path.isAbsolute(rel)){e.XAUTHORITY=rv;break}}}}
  return e}

 // A secret goes only into a sign-in field: a password, user name, email or code box on a page. Never a search box,
 // the address bar or any other field (21 Oct 2026: a password typed while a Google search box had focus became a search).
 // Agents with their own Chrome are checked through it; otherwise the window's title is the (weaker) check.
 const SIGNIN=/pass|user|login|log-in|sign.?in|email|e-mail|account|otp|one.?time|code|pin|phone|auth|2fa|verif|token|secret/i;
 // The DevTools ports of the browser an agent's browser tool drives, only those that answer (11 Nov 2026: Donna's browser
 // runs on the engine's own Bot Desktop with a random port, so type_secret found no port, fell back to typing on a screen
 // that was not running, and refused twice on the KirimDev sign-in). In order: the config's cdp_url (an agent with its
 // own Chrome), the port the engine's Chromium wrote to bot-desktop/browser-profile/DevToolsActivePort, else a running
 // Chrome whose profile folder is the agent's own. Never the AdsPower bridge (9333).
 async function cdpPorts(a){const out=[];const add=p=>{p=String(p||'').trim();if(/^\d{2,5}$/.test(p)&&p!=='9333'&&!out.includes(p))out.push(p)};
  add((/cdp_url:\s*['"]?http:\/\/127\.0\.0\.1:(\d+)/.exec(await config(a))||[])[1]);
  add((await readFile(path.join(homeOf(a),'bot-desktop','browser-profile','DevToolsActivePort'),'utf8').catch(()=>'')).split('\n')[0]);
  if(!out.length){try{const mine=[homeOf(a)+'/',path.join(WORKSPACES,a)+'/'],others=path.join(HERMES_HOME,'profiles')+'/';
   for(const pid of await readdir('/proc')){if(!/^\d+$/.test(pid))continue;const c=(await readFile('/proc/'+pid+'/cmdline','utf8').catch(()=>'')).split('\0');if(c.some(x=>x.startsWith('--type=')))continue;
    const ud=(c.find(x=>x.startsWith('--user-data-dir='))||'').slice(16);if(!ud||!mine.some(m=>ud.startsWith(m))||a==='default'&&ud.startsWith(others))continue;
    add((c.find(x=>x.startsWith('--remote-debugging-port='))||'').slice(24))}}catch{}}
  const ok=[];for(const p of out)if(await fetch('http://127.0.0.1:'+p+'/json/version',{headers:{'x-aqeel-poll':'1'},signal:AbortSignal.timeout(1500)}).then(r=>r.ok,()=>false))ok.push(p);return ok}
 // one DevTools call on a page, answered or null within 3 s; the same socket can carry several calls in order
 function cdpCall(ws,calls){return new Promise(res=>{let s,n=0;const out=[];const done=v=>{try{s.close()}catch{}res(v)};const t=setTimeout(()=>done(null),4000);
  try{s=new WebSocket(ws);s.onerror=()=>{clearTimeout(t);done(null)};const next=()=>{if(n>=calls.length){clearTimeout(t);return done(out)}const c=typeof calls[n]==='function'?calls[n](out):calls[n];if(c===false){clearTimeout(t);return done(null)}s.send(JSON.stringify({id:n+1,...c}))};
   s.onopen=next;s.onmessage=m=>{const j=JSON.parse(m.data);if(j.id!==n+1)return;out.push(j.result);n++;next()}}catch{clearTimeout(t);done(null)}})}
 const PROBE=`(()=>{const foc=document.hasFocus(),vis=document.visibilityState==='visible';let e=document.activeElement;while(e&&e.shadowRoot&&e.shadowRoot.activeElement)e=e.shadowRoot.activeElement;
   if(!e||e===document.body||e===document.documentElement)return {kind:'none',url:location.host,foc,vis};const at=k=>String(e.getAttribute&&e.getAttribute(k)||'');
   return {kind:e.tagName.toLowerCase(),type:String(e.type||'').toLowerCase(),role:at('role').toLowerCase(),words:[e.name,e.id,at('autocomplete'),at('placeholder'),at('aria-label'),at('inputmode')].join(' '),url:location.host,foc,vis}})()`;
 const evalProbe={method:'Runtime.evaluate',params:{expression:PROBE,returnByValue:true}};
 // the focused field in the agent's browser, with the page it is on (ws): the page that has focus; else, when the browser
 // tool focused a field by script and no window has focus, the one visible page whose focused element is an input box
 async function focusedField(a){const ports=await cdpPorts(a);if(!ports.length)return null;const found=[];
  for(const port of ports){const pages=await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(4000)}).then(r=>r.json()).catch(()=>null);if(!Array.isArray(pages))continue;
   for(const p of pages.filter(p=>p.type==='page'&&p.webSocketDebuggerUrl)){const r=await cdpCall(p.webSocketDebuggerUrl,[evalProbe]);const v=r?.[0]?.result?.value;if(v)found.push({...v,ws:p.webSocketDebuggerUrl})}}
  const f=found.filter(x=>x.foc);if(f.length)return f.find(x=>x.kind!=='none')||f[0];
  const v=found.filter(x=>x.vis&&x.kind==='input');if(v.length===1)return v[0];if(v.length>1)return {kind:'many'};
  return {kind:'none'}}
 // the secret goes in through the page itself (Input.insertText fires the input events forms listen to), after checking the
 // same field still has focus; never through a script and never logged. True when it went in.
 async function typeViaCdp(f,text,enter){const same=v=>v&&v.kind===f.kind&&v.type===f.type&&v.words===f.words&&v.url===f.url;
  const key=t=>({method:'Input.dispatchKeyEvent',params:{type:t,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,...(t==='keyDown'?{text:'\r'}:{})}});
  const r=await cdpCall(f.ws,[evalProbe,o=>same(o[0]?.result?.value)?{method:'Input.insertText',params:{text:String(text)}}:false,...(enter?[key('keyDown'),key('keyUp')]:[])]);
  return !!r}
 async function secretFieldOk(a,env,f){if(f===undefined)f=await focusedField(a);
  if(f){if(f.kind==='many')throw new Error('More than one page has a box in focus, so it is not clear where to type. Close the other sign-in tabs, click the password or user name box, then try again. Nothing was typed.');
   if(f.kind==='none')throw new Error('No sign-in field has focus on the screen (the address bar, another window or nothing is focused). Click the password or user name box on the sign-in page, then try again. Nothing was typed.');
   const search=f.type==='search'||/search|combobox/.test(f.role)||/(^|\s)(q|query|search)(\s|$)/i.test(f.words);
   const ok=f.kind==='input'&&!search&&(f.type==='password'||['email','tel','number','text',''].includes(f.type)&&SIGNIN.test(f.words));
   if(!ok)throw new Error('The focused box on '+(f.url||'the page')+' is not a sign-in field'+(search?' (it is a search box)':'')+'. Click the password or user name box, then try again. Nothing was typed.');return}
  const w=await run('xdotool',['getactivewindow','getwindowname'],dispOnly(env),5000);const name=String(w.out||'').trim();
  if(/search|google search|bing|duckduckgo|new tab|youtube/i.test(name)&&!/sign.?in|log.?in|account/i.test(name))throw new Error('The window in front ("'+name.slice(0,60)+'") looks like a search page, not a sign-in page. Open the sign-in page and click its password box, then try again. Nothing was typed.')}
 // Typing into a screen: text from the person goes straight to the focused field there. Never logged.
 async function typeInto(a,text,{enter=false,ads=false,secret=false}={}){
  // a secret goes in through the browser the agent's browser tool drives, whichever screen it is on (11 Nov 2026); the
  // keyboard on a screen stays the way for the person typing into a screen they watch, and for AdsPower
  if(secret&&!ads&&!await shared(a)){const f=await focusedField(a).catch(()=>null);
   if(f){await secretFieldOk(a,{},f);if(f.ws){if(!await typeViaCdp(f,text,enter))throw new Error('The sign-in field changed or the page did not answer, so nothing was typed. Click the field again and retry.');
     await utimes(path.join(homeOf(a),'bot-desktop','activity'),new Date(),new Date()).catch(()=>{});return true}}}
  const onShared=ads||await shared(a)||!await desktopsReady();const env=onShared?{DISPLAY:':99'}:await displayEnv(a);
  if(secret)await secretFieldOk(a,env);
  if(!onShared&&!await woken(a))throw new Error('This agent’s screen is not running. Open it (or let the agent open its browser) first.');
  if(!env.DISPLAY)throw new Error('The screen is not running.');
  const safe=dispOnly(env);
  const r=await run('xdotool',['type','--clearmodifiers','--delay','12','--',String(text)],safe,90000);if(!r.ok)throw new Error('Could not type into the screen.');
  if(enter)await run('xdotool',['key','--clearmodifiers','Return'],safe,10000);
  if(!onShared){const t=new Date();await utimes(path.join(homeOf(a),'bot-desktop','activity'),t,t).catch(()=>{})}
  return true}
 const readJson=req=>new Promise(ok=>{let d='';req.on('data',c=>{d+=c;if(d.length>40000)req.destroy()});req.on('end',()=>{try{ok(JSON.parse(d||'{}'))}catch{ok({})}});req.on('error',()=>ok({}))});
 async function handle(req,res,p,send){
  if(p==='/ui/screens'&&req.method==='GET'){await ensureAll();return send(res,200,{screens:await Promise.all((await agents()).map(status))})}
  const m=/^\/ui\/screens\/([^/]+)(?:\/(start|stop|type|ticket))?$/.exec(p);if(!m)return send(res,404,{error:'Not found'});
  const a=decodeURIComponent(m[1]);if(!await valid(a))return send(res,404,{error:'Unknown agent'});
  // a ticket for one connection of the viewer to this screen, for this sign-in, for 30 s (app/screen-link.mjs)
  if(m[2]==='ticket'){if(req.method!=='POST')return send(res,405,{error:'POST only'});const t=tickets?.issue(req,a,{ads:new URL(req.url,'http://x').searchParams.get('screen')==='ads'});return t?send(res,200,{ticket:t}):send(res,401,{error:'Sign in first.'})}
  ensure(a).catch(()=>{});
  if(!m[2]&&req.method==='GET')return send(res,200,await status(a));
  if(m[2]==='type'){if(req.method!=='POST')return send(res,405,{error:'POST only'});const b=await readJson(req);const text=String(b.text||'');if(!text||text.length>8000)return send(res,400,{error:'Nothing to type.'});
   try{await typeInto(a,text,{enter:!!b.enter,ads:new URL(req.url,'http://x').searchParams.get('screen')==='ads'});return send(res,200,{ok:true,chars:text.length})}catch(e){return send(res,409,{error:e.message})}}
  if(req.method!=='POST'||await shared(a))return send(res,400,{error:'This agent uses the shared screen.'});
  if(await ownUser(a)){if(m[2]==='start')await woken(a);return send(res,200,await status(a))}
  try{const r=await runtime(a,m[2]==='start'?'start()':'stop()');
   if(m[2]==='start'&&r&&r.running===false)return send(res,409,{error:r.blocker||('Missing on the box: '+(r.missing||[]).join(', '))});
   return send(res,200,await status(a))}catch(e){return send(res,500,{error:e.message})}}

 // Idle stop. Hermes' own watcher only runs inside its desktop app's backend, which this box doesn't run,
 // so aqeelOS does it: a screen nobody used (agent browsing or a viewer watching) for
 // bot_desktop.idle_stop_minutes is turned off. Hermes turns it back on the next time the agent browses.
 async function reap(){
  for(const a of await agents()){
   if(!await alive(a)||await shared(a)||await ownUser(a)||(watching.get(a)>0)||keepOn(a))continue;
   const mins=Number((/^bot_desktop:[\s\S]*?\n\s+idle_stop_minutes:\s*([\d.]+)/m.exec(await config(a))||[])[1]??15);if(!(mins>0))continue;
   let last=0;for(const f of ['activity','env'])try{last=Math.max(last,(await stat(path.join(homeOf(a),'bot-desktop',f))).mtimeMs)}catch{}
   // logged (11 Nov 2026: Donna's screen vanished between 08:58 and 13:04 with no trace of who stopped it)
   if(last&&Date.now()-last>mins*60000){console.log('screens: '+a+'’s screen idle for '+Math.round((Date.now()-last)/60000)+' min; stopping it');await runtime(a,'stop_if_idle()').catch(e=>console.warn('screens: stopping '+a+': '+e.message))}}}
 if(LIVE_APP){setInterval(()=>reap().catch(()=>{}),60000).unref();setTimeout(()=>ensureAll().catch(()=>{}),5000)}
 // viewer bridges an earlier version of the app left running are stopped: this one starts none (AUD-15), and any port of theirs
 // still open is a screen without a password for every user on the box
 if(LIVE_APP)run('bash',['-c',"ps -u \"$(id -u)\" -o pid=,args= | awk '/websockify 127[.]0[.]0[.]1:[0-9]+ --unix-target=/ {print $1}' | xargs -r kill"],{},10000).catch(()=>{});
 // turns an engine screen on (an agent's own AdsPower needs it); an own-user agent's screen is kept on by the box itself
 async function start(a){if(await shared(a)||await ownUser(a)||await alive(a))return status(a);const r=await runtime(a,'start()');if(r&&r.running===false)throw new Error(r.blocker||('Missing on the box: '+(r.missing||[]).join(', ')));return status(a)}
 // "Open a browser" on an agent's screen (server.mjs openBrowser). The app runs as the box owner, so it never starts Chrome on a profile
 // an agent's user can write (audit triage row 2, 4 Dec 2026: the profile under .screen is the agent's own, and a Chrome run as the
 // owner on it reads the agent's NativeMessagingHosts, Preferences and extensions). An agent with its own user: wake its screen,
 // its own Chrome (run as that user, kept open by its watcher) is the browser. Otherwise only a real folder of the owner's own.
 async function browserPlan(a){if(await ownUser(a))return {wake:true};
  const e=await displayEnv(a);if(!e.DISPLAY)return {error:"This agent's screen is off. Start it first."};
  const bd=path.join(homeOf(a),'bot-desktop'),udd=path.join(bd,'browser-profile'),uid=typeof process.getuid==='function'?process.getuid():null;
  for(const p of [bd,udd]){const st=await lstat(p).catch(()=>null);if(!st)continue;if(st.isSymbolicLink()||!st.isDirectory()||uid!=null&&st.uid!==uid)return {error:"This agent's browser profile is not the app's own, so it is not opened from here. Use the agent's own browser."}}
  return {env:e,udd}}
 return {handle,upgrade,status,displayEnv,ownsProfile,mayFollow,homeOf,valid,shared,ensure,typeInto,start,alive,browserPlan,woken,watched:a=>watching.get(a)||0};
}
